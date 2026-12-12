"use server";

import { refresh } from "next/cache";
import { claimMatch, findBuyers, type Match } from "@/lib/sales/matchmaking";

export async function findBuyersAction(stockId: string) {
  try {
    return { ok: true as const, ...(await findBuyers(stockId)) };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function claimMatchAction(stockId: string, m: Pick<Match, "kind" | "leadId" | "customerId" | "fit" | "offer" | "opener" | "language">) {
  const leadId = claimMatch(stockId, m);
  refresh();
  return leadId;
}
