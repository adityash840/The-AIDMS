"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { attachPhoto, draftClaimFor, submitClaim, writeClaim } from "@/lib/service/warranty";

export async function writeClaimAction(claimId: string) {
  try {
    const r = await writeClaim(claimId);
    refresh();
    return { ok: true as const, ...r };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function attachPhotoAction(claimId: string) {
  attachPhoto(claimId);
  refresh();
}

export async function submitClaimAction(claimId: string) {
  submitClaim(claimId);
  refresh();
}

/** From the visit page: create the claim and jump to the warranty desk. */
export async function draftClaimAction(findingId: string) {
  const id = draftClaimFor(findingId);
  redirect(`/warranty#${id}`);
}
