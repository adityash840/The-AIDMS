"use server";

import { refresh } from "next/cache";
import { resolveDispute, triageDispute, type Resolution } from "@/lib/service/disputes";

export async function resolveDisputeAction(disputeId: string, action: Resolution, reply: string) {
  resolveDispute(disputeId, action, reply);
  refresh();
}

export async function retriageAction(disputeId: string) {
  await triageDispute(disputeId);
  refresh();
}
