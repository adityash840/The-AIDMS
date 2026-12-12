"use server";

import { refresh } from "next/cache";
import { all } from "@/lib/db";
import { bookTestRide, extractVoiceLead, logInteraction, moveStage, saveVoiceLead, scoreLead, type Stage, type VoiceLeadT } from "@/lib/sales/leads";

export async function moveStageAction(leadId: string, stage: Stage, lostReason?: string) {
  moveStage(leadId, stage, lostReason);
  refresh();
}

export async function logNoteAction(leadId: string, type: "CALL" | "WHATSAPP" | "VISIT" | "NOTE" | "VOICE", content: string) {
  if (!content.trim()) return;
  logInteraction(leadId, type, content);
  refresh();
}

export async function bookTestRideAction(leadId: string, whenLocal: string, stockId: string | null) {
  bookTestRide(leadId, new Date(`${whenLocal}:00+05:30`).toISOString(), stockId);
  refresh();
}

export async function scoreLeadAction(leadId: string) {
  try {
    const r = await scoreLead(leadId);
    refresh();
    return { ok: true as const, ...r };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function extractVoiceAction(transcript: string) {
  if (transcript.trim().length < 8) return { ok: false as const, error: "Say a bit more about the customer" };
  try {
    return { ok: true as const, ...(await extractVoiceLead(transcript)) };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function saveVoiceAction(input: { lead: VoiceLeadT; transcript: string; staffId: string; existingCustomerId: string | null; stockId: string | null }) {
  const id = saveVoiceLead(input);
  refresh();
  return id;
}

export async function salesStaffAction() {
  return all<{ id: string; name: string; languages: string }>("SELECT id, name, languages FROM staff WHERE role IN ('SALES','MANAGER') AND active = 1 ORDER BY role DESC, name");
}
