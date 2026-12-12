import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { createHash } from "node:crypto";
import type { z } from "zod";
import { get, nowIso, run } from "@/lib/db";

/**
 * Single entry point for Claude. Server-only.
 *
 * - Credentials: ANTHROPIC_API_KEY from .env.local (Next loads it automatically;
 *   scripts run with `tsx --env-file=.env.local`).
 * - Structured output via Zod (`messages.parse` + `output_config.format`), so callers
 *   get typed objects, never free text to regex.
 * - Results are cached in the `ai_cache` table by a hash of the request, so a demo
 *   re-run is instant and still works if the network drops.
 * - Refusals: server-side fallback (`fallbacks: "default"`) re-runs a declined
 *   request on a suitable model inside the same call.
 */
export const MODEL = process.env.LLM_MODEL || "claude-opus-5-5";

let _client: Anthropic | undefined;
export const claude = () => (_client ??= new Anthropic());

export type Effort = "low" | "medium" | "high";

export async function structured<S extends z.ZodType>(opts: {
  /** stable instructions (cached prefix) */
  system: string;
  /** per-request data */
  prompt: string;
  schema: S;
  /** low for quick UI actions, medium (default) for agent reviews */
  effort?: Effort;
  maxTokens?: number;
  /** set false to force a fresh answer */
  cache?: boolean;
}): Promise<z.infer<S>> {
  const key = createHash("sha256")
    .update(JSON.stringify([MODEL, opts.system, opts.prompt, opts.effort ?? "medium", schemaFingerprint(opts.schema)]))
    .digest("hex");

  if (opts.cache !== false) {
    const hit = get<{ value: string }>("SELECT value FROM ai_cache WHERE key = ?", key);
    if (hit) return JSON.parse(hit.value) as z.infer<S>;
  }

  const response = await claude().beta.messages.parse({
    model: MODEL,
    max_tokens: opts.maxTokens ?? 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: opts.prompt }],
    output_config: { effort: opts.effort ?? "medium", format: zodOutputFormat(opts.schema) },
  });

  if (response.stop_reason === "refusal") {
    throw new LlmError(`Claude declined this request${response.stop_details?.category ? ` (${response.stop_details.category})` : ""}`);
  }
  if (response.stop_reason === "max_tokens") throw new LlmError("Response was cut off (max_tokens)");
  const out = response.parsed_output;
  if (out == null) throw new LlmError("Response did not match the expected schema");

  run("INSERT OR REPLACE INTO ai_cache (key, value, created_at) VALUES (?, ?, ?)", key, JSON.stringify(out), nowIso());
  return out as z.infer<S>;
}

export class LlmError extends Error {}

/** True when an API key is configured (UI can show "AI offline" instead of failing). */
export const llmConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

function schemaFingerprint(schema: z.ZodType) {
  try {
    return JSON.stringify((schema as unknown as { toJSONSchema?: () => unknown }).toJSONSchema?.() ?? schema.def);
  } catch {
    return String(schema.def?.type ?? "");
  }
}
