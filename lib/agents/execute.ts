import { all, get, insert, newId, nowIso, parseJson, run, tx } from "@/lib/db";

/**
 * Human-approved execution of agent proposals. Each branch is the only place that
 * mutates business data for that action type.
 */
type Action = { id: string; agent: string; type: string; title: string; reason: string; priority: string; payload: string; status: string };

export function approve(actionId: string) {
  return tx(() => {
    const a = get<Action>("SELECT * FROM agent_actions WHERE id = ?", actionId);
    if (!a) throw new Error("Proposal not found");
    if (a.status !== "PROPOSED") return a.status;
    const p = parseJson<Record<string, any>>(a.payload, {}); // eslint-disable-line @typescript-eslint/no-explicit-any
    const createdBy = `agent:${a.agent}`;

    const addTask = (assigneeId: string, title: string, detail: string, type: string) =>
      insert("tasks", {
        id: newId(), assignee_id: assigneeId, title, detail, type, related_type: p.related?.type ?? null, related_id: p.related?.id ?? null,
        priority: a.priority, status: "OPEN", due_at: p.dueAt ?? null, created_by: createdBy, created_at: nowIso(),
      });

    switch (a.type) {
      case "ASSIGN_TASK":
        addTask(p.assigneeId, a.title, a.reason, p.taskType);
        break;
      case "ASSIGN_MECHANIC":
        run("UPDATE service_visits SET mechanic_id = ? WHERE id = ? AND mechanic_id IS NULL", p.mechanicId, p.visitId);
        addTask(p.mechanicId, a.title, a.reason, "ASSIGN_BAY");
        break;
      case "REASSIGN_LEAD":
        run("UPDATE leads SET assigned_to = ?, updated_at = ? WHERE id = ?", p.staffId, nowIso(), p.leadId);
        addTask(p.staffId, a.title, a.reason, "ASSIGN_LEAD");
        break;
      case "CREATE_PO":
        createPurchaseOrder(p, a.reason, createdBy);
        break;
      default:
        throw new Error(`Unknown action type ${a.type}`);
    }
    run("UPDATE agent_actions SET status = 'EXECUTED', decided_at = ? WHERE id = ?", nowIso(), a.id);
    return "EXECUTED";
  });
}

export function reject(actionId: string) {
  run("UPDATE agent_actions SET status = 'REJECTED', decided_at = ? WHERE id = ? AND status = 'PROPOSED'", nowIso(), actionId);
}

const BRAND_CODE: Record<string, string> = { Bajaj: "BJ", TVS: "TV", Yamaha: "YM", "Ola Electric": "OL", PARTS: "PT" };

function createPurchaseOrder(p: Record<string, any>, rationale: string, createdBy: string) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const brand: string = p.brand;
  const terms = get<{ lead_time_days: number }>("SELECT lead_time_days FROM oem_terms WHERE brand = ?", brand);
  const d = new Date();
  const prefix = `PO-${BRAND_CODE[brand] ?? "XX"}-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}`;
  const seq = (get<{ n: number }>("SELECT COUNT(*) AS n FROM purchase_orders WHERE number LIKE ?", `${prefix}%`)?.n ?? 0) + 1;
  const poId = newId();
  insert("purchase_orders", {
    id: poId, number: `${prefix}-${String(seq).padStart(2, "0")}`, brand: brand === "PARTS" ? "Parts distributor" : brand,
    kind: p.kind ?? "VEHICLE", status: "SENT", total: p.total ?? 0, ai_rationale: rationale, created_by: createdBy,
    created_at: nowIso(), eta: new Date(Date.now() + (terms?.lead_time_days ?? 5) * 864e5).toISOString(),
  });
  for (const l of p.lines ?? []) {
    insert("po_lines", {
      id: newId(), po_id: poId, item_type: p.kind === "PARTS" ? "PART" : "VEHICLE", model: l.model ?? null, variant: l.variant ?? null,
      color: l.color ?? null, part_no: l.partNo ?? null, qty: l.qty, unit_cost: l.unitCost, reason: l.reason ?? null,
    });
  }
  return poId;
}

/**
 * OEM truck arrived: in-transit bikes become stock, parts stock increases, and any
 * booking waiting on these bikes moves forward on the customer's tracker.
 */
export function receivePurchaseOrder(poId: string) {
  return tx(() => {
    const po = get<{ id: string; kind: string; status: string; brand: string; created_at: string }>("SELECT id, kind, status, brand, created_at FROM purchase_orders WHERE id = ?", poId);
    if (!po || po.status === "RECEIVED") return 0;
    const now = nowIso();
    if (po.kind === "PARTS") {
      for (const l of all<{ part_no: string; qty: number }>("SELECT part_no, qty FROM po_lines WHERE po_id = ?", poId))
        run("UPDATE parts SET stock = stock + ? WHERE part_no = ?", l.qty, l.part_no);
    } else {
      // Bikes ordered by the agent don't exist as stock rows yet; create them on arrival.
      const existing = get<{ n: number }>("SELECT COUNT(*) AS n FROM stock_vehicles WHERE po_id = ?", poId)?.n ?? 0;
      if (!existing) {
        for (const l of all<{ model: string; variant: string | null; color: string; qty: number; unit_cost: number }>("SELECT model, variant, color, qty, unit_cost FROM po_lines WHERE po_id = ?", poId)) {
          const ref = get<{ vehicle_type: string; fuel_type: string; engine_cc: number | null; price: number; model3d_id: string | null }>(
            "SELECT vehicle_type, fuel_type, engine_cc, price, model3d_id FROM stock_vehicles WHERE model = ? ORDER BY (color = ?) DESC LIMIT 1", l.model, l.color
          );
          for (let i = 0; i < l.qty; i++)
            insert("stock_vehicles", {
              id: newId(), vin: `${po.brand.slice(0, 2).toUpperCase()}${Math.random().toString(36).slice(2, 13).toUpperCase()}`, brand: po.brand, model: l.model,
              variant: l.variant, vehicle_type: ref?.vehicle_type ?? "MOTORCYCLE", fuel_type: ref?.fuel_type ?? "PETROL", color: l.color,
              engine_cc: ref?.engine_cc ?? null, price: ref?.price ?? Math.round(l.unit_cost / 0.92), cost: l.unit_cost, arrived_at: now,
              mfg_date: po.created_at.slice(0, 10), // built when the order went in
              status: "IN_STOCK", po_id: poId, model3d_id: ref?.model3d_id ?? null,
            });
        }
      } else {
        run("UPDATE stock_vehicles SET status = 'IN_STOCK', arrived_at = ? WHERE po_id = ? AND status = 'IN_TRANSIT'", now, poId);
      }
      // Bookings waiting on a bike from this PO → reserve it and advance their tracker
      const waiting = all<{ booking_id: string; vehicle_id: string }>(
        `SELECT b.id AS booking_id, s.id AS vehicle_id FROM bookings b JOIN stock_vehicles s ON s.id = b.stock_vehicle_id
         WHERE s.po_id = ? AND b.status = 'ACTIVE'`, poId
      );
      for (const w of waiting) {
        run("UPDATE stock_vehicles SET status = 'RESERVED' WHERE id = ?", w.vehicle_id);
        run("UPDATE booking_milestones SET status = 'DONE', done_at = ? WHERE booking_id = ? AND key IN ('ORDERED_FROM_OEM','VEHICLE_ALLOCATED')", now, w.booking_id);
        run("UPDATE booking_milestones SET status = 'IN_PROGRESS' WHERE booking_id = ? AND key = 'PDI_DONE' AND status = 'PENDING'", w.booking_id);
      }
    }
    run("UPDATE purchase_orders SET status = 'RECEIVED', received_at = ? WHERE id = ?", now, poId);
    return 1;
  });
}
