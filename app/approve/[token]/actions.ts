"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { approveQuote } from "@/lib/service/approve";
import { createDispute, escalateDispute, triageDispute, type DisputeReason } from "@/lib/service/disputes";

/** Customer approves selected findings (+ accessories); see lib/service/approve.ts. */
export async function approveQuoteAction(token: string, findingIds: string[], accessoryIds: string[], ackDeclinedSafety: boolean) {
  const r = approveQuote(token, findingIds, accessoryIds, ackDeclinedSafety);
  if (r.ok) refresh();
  return r;
}

// ---------------------------------------------------------------- disputes

/** Customer questions an item; AI triage for the manager runs after the response is sent. */
export async function createDisputeAction(token: string, findingId: string, reason: DisputeReason, comment: string) {
  try {
    const id = createDispute(token, findingId, reason, comment);
    after(() => triageDispute(id));
    refresh();
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function escalateDisputeAction(disputeId: string) {
  escalateDispute(disputeId);
  refresh();
}
