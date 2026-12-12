"use server";

import { refresh } from "next/cache";
import { all, run } from "@/lib/db";
import { approve, receivePurchaseOrder, reject } from "@/lib/agents/execute";

export async function approveProposal(id: string) {
  approve(id);
  refresh();
}

export async function rejectProposal(id: string) {
  reject(id);
  refresh();
}

/** One-click: approve every open HIGH-priority proposal (optionally for one agent). */
export async function approveAllHigh(agent?: string) {
  const ids = all<{ id: string }>(
    `SELECT id FROM agent_actions WHERE status = 'PROPOSED' AND priority = 'HIGH' ${agent ? "AND agent = ?" : ""}`,
    ...(agent ? [agent] : [])
  ).map((r) => r.id);
  for (const id of ids) approve(id);
  refresh();
  return ids.length;
}

export async function markTaskDone(id: string) {
  run("UPDATE tasks SET status = 'DONE' WHERE id = ?", id);
  refresh();
}

export async function receivePo(id: string) {
  receivePurchaseOrder(id);
  refresh();
}
