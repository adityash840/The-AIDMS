import { connection } from "next/server";
import { PageShell } from "@/components/layout/page-shell";
import { LeadsBoard, type BoardLead } from "@/components/leads/leads-board";
import { all, parseJson } from "@/lib/db";
import type { Interest } from "@/lib/sales/leads";

export const metadata = { title: "Leads" };

const TYPE_LABEL: Record<string, string> = { EV_SCOOTER: "EV scooter", SCOOTER: "Scooter", MOTORCYCLE: "Motorcycle" };

export default function LeadsPage() {
  return (
    <PageShell title="Leads" description="Every enquiry from walk-in to delivery. Leads also arrive from voice notes, the service bay (EV upgrades) and Find buyers.">
      <Leads />
    </PageShell>
  );
}

async function Leads() {
  await connection();
  const rows = all<{ id: string; name: string; language: string; stage: string; source: string; temperature: string | null; score: number | null; budget: number | null; interest: string; assigned: string | null; assigned_to: string | null; updated_at: string; lost_reason: string | null; next_ride: string | null; stock_model: string | null; stock_color: string | null }>(
    `SELECT l.id, c.name, c.language, l.stage, l.source, l.temperature, l.score, l.budget, l.interest, s.name AS assigned, l.assigned_to, l.updated_at, l.lost_reason,
            (SELECT MIN(a.scheduled_at) FROM appointments a WHERE a.lead_id = l.id AND a.status = 'SCHEDULED' AND a.scheduled_at >= datetime('now', '-1 day')) AS next_ride,
            sv.model AS stock_model, sv.color AS stock_color
     FROM leads l JOIN customers c ON c.id = l.customer_id LEFT JOIN staff s ON s.id = l.assigned_to LEFT JOIN stock_vehicles sv ON sv.id = l.stock_vehicle_id
     ORDER BY l.updated_at DESC`
  );
  const leads: BoardLead[] = rows.map((r) => {
    const it = parseJson<Interest>(r.interest, {});
    return {
      id: r.id, name: r.name, language: r.language, stage: r.stage, source: r.source, temperature: r.temperature, score: r.score, budget: r.budget,
      model: r.stock_model ?? it.model ?? TYPE_LABEL[it.vehicleType ?? ""] ?? null, color: r.stock_color ?? it.colors?.[0] ?? null, assigned: r.assigned, assignedId: r.assigned_to,
      daysIdle: Math.floor((Date.now() - new Date(r.updated_at).getTime()) / 864e5), lostReason: r.lost_reason,
      nextRide: r.next_ride ? new Date(r.next_ride).toLocaleDateString("en-IN", { weekday: "short", day: "numeric" }) : null,
    };
  });
  const staff = all<{ id: string; name: string }>("SELECT id, name FROM staff WHERE role = 'SALES' AND active = 1 ORDER BY name");
  // remount when server data changes (new voice lead, agent reassignment, …)
  const version = `${leads.length}:${rows[0]?.updated_at ?? ""}`;
  return <LeadsBoard key={version} leads={leads} staff={staff} />;
}
