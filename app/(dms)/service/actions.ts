"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { get, run } from "@/lib/db";
import { createUpgradeLead, upgradeFor, upgradePitch } from "@/lib/sales/ev-bridge";
import { analyseInspection, enrichInspection, type ChecklistEntry } from "@/lib/service/analyse";
import { currentQuote, fixLine } from "@/lib/service/quote";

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

/** Lock the draft and send the customer their approval link. */
export async function sendQuoteAction(visitId: string) {
  const q = currentQuote(visitId);
  if (!q) throw new Error("No quote to send");
  // usually already finished in the background; if not, wait so the customer gets their language
  await enrichInspection(visitId).catch(() => {});
  run("UPDATE quotes SET status = 'SENT', valid_until = ? WHERE id = ?", new Date(Date.now() + 48 * 36e5).toISOString(), q.id);
  run("UPDATE service_visits SET status = 'AWAITING_APPROVAL' WHERE id = ?", visitId);
  refresh();
  return get<{ approval_token: string }>("SELECT approval_token FROM service_visits WHERE id = ?", visitId)?.approval_token;
}

export async function reinspectAction(visitId: string) {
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

// ---------------------------------------------------------------- service → sales (EV upgrade)

export async function upgradePitchAction(visitId: string) {
  const u = upgradeFor(visitId);
  if (!u) return { ok: false as const, error: "Not an upgrade candidate" };
  try {
    return { ok: true as const, pitch: await upgradePitch(u) };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function createUpgradeLeadAction(visitId: string, note: string) {
  const u = upgradeFor(visitId);
  if (!u) return null;
  const id = createUpgradeLead(u, note || "Service advisor flagged an EV upgrade opportunity during service.");
  refresh();
  return id;
}
