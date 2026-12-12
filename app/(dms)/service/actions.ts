"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { get, run } from "@/lib/db";
import { analyseInspection, enrichInspection, type ChecklistEntry } from "@/lib/service/analyse";
import { currentQuote, fixLine } from "@/lib/service/quote";
import { addLine, deleteLine, ensureDraft, recordRevision, removeItem, updateLine, type LinePatch, type LineTarget, type NewLine } from "@/lib/service/quote-edit";

type Result = { ok: true } | { ok: false; error: string };
const attempt = (fn: () => void): Result => {
  try {
    fn();
    refresh();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
};

export async function analyseAction(visitId: string, checklist: ChecklistEntry[], notes: string) {
  try {
    const r = await analyseInspection(visitId, checklist, notes);
    // translations + accessory picks run after the response, off the advisor's wait
    after(() => enrichInspection(visitId).catch(() => {}));
    refresh();
    return { ok: true as const, ...r };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function fixLineAction(lineId: string) {
  fixLine(lineId);
  refresh();
}

/**
 * Send (or re-send) the quote. A draft is locked as SENT first; an already-sent quote
 * just returns the details again. The client opens WhatsApp / SMS / copies the link.
 */
export async function sendQuoteAction(visitId: string) {
  const q = currentQuote(visitId);
  if (!q) return { ok: false as const, error: "No quote to send" };
  if (q.status === "DRAFT") {
    // usually already finished in the background; if not, wait so the customer gets their language
    await enrichInspection(visitId).catch(() => {});
    run("UPDATE quotes SET status = 'SENT', valid_until = ? WHERE id = ?", new Date(Date.now() + 48 * 36e5).toISOString(), q.id);
    run("UPDATE service_visits SET status = 'AWAITING_APPROVAL' WHERE id = ?", visitId);
    recordRevision(q);
  }
  const v = get<{ approval_token: string; phone: string; language: string; name: string; model: string }>(
    `SELECT v.approval_token, c.phone, c.language, c.name, o.model FROM service_visits v JOIN owned_vehicles o ON o.id = v.owned_vehicle_id
     JOIN customers c ON c.id = o.customer_id WHERE v.id = ?`, visitId
  )!;
  refresh();
  return { ok: true as const, token: v.approval_token, phone: v.phone, language: v.language, firstName: v.name.split(" ")[0], model: v.model, revised: q.version > 1 };
}

// ---------------------------------------------------------------- quote editing

/** Start editing: existing draft, manual quote (no AI), or the next version of a sent quote. */
export async function editQuoteAction(visitId: string): Promise<Result> {
  return attempt(() => void ensureDraft(visitId));
}
export async function updateLineAction(lineId: string, patch: LinePatch): Promise<Result> {
  return attempt(() => updateLine(lineId, patch));
}
export async function deleteLineAction(lineId: string): Promise<Result> {
  return attempt(() => deleteLine(lineId));
}
export async function removeItemAction(quoteId: string, findingId: string): Promise<Result> {
  return attempt(() => removeItem(quoteId, findingId));
}
export async function addLineAction(quoteId: string, line: NewLine, target: LineTarget): Promise<Result> {
  return attempt(() => addLine(quoteId, line, target));
}

export async function reinspectAction(visitId: string) {
  // only before anything was sent: earlier versions still reference these findings
  if (get("SELECT 1 FROM quotes WHERE visit_id = ? AND status != 'DRAFT'", visitId)) return;
  run("DELETE FROM quote_lines WHERE quote_id IN (SELECT id FROM quotes WHERE visit_id = ? AND status = 'DRAFT')", visitId);
  run("DELETE FROM quotes WHERE visit_id = ? AND status = 'DRAFT'", visitId);
  run("DELETE FROM findings WHERE visit_id = ?", visitId);
  run("UPDATE service_visits SET status = 'INSPECTING', health_score = NULL WHERE id = ?", visitId);
  refresh();
}

export async function setVisitStatus(visitId: string, status: "IN_PROGRESS" | "READY" | "DELIVERED") {
  run("UPDATE service_visits SET status = ? WHERE id = ?", status, visitId);
  if (status === "READY") run("UPDATE job_cards SET status = 'DONE' WHERE visit_id = ?", visitId);
  if (status === "DELIVERED") run("UPDATE job_cards SET status = 'CLOSED' WHERE visit_id = ?", visitId);
  refresh();
}
