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
 * - Model: Claude Haiku 5.5 (fast, low-cost). Override with LLM_MODEL in .env.local
 *   (e.g. claude-opus-5-5) without code changes.
 * - Refusals: always checked via stop_reason. Models that support it (Opus/Sonnet/Fable)
 *   also get the server-side fallback; Haiku 5.5 has none, so it is not sent there.
 */
export const MODEL = process.env.LLM_MODEL || "claude-haiku-5-5";
const SERVER_FALLBACK = /^claude-(opus-5|sonnet-5-5|fable-5)/.test(MODEL);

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

  const request = {
    model: MODEL,
    max_tokens: opts.maxTokens ?? 16000,
    system: [{ type: "text" as const, text: opts.system, cache_control: { type: "ephemeral" as const } }],
    messages: [{ role: "user" as const, content: opts.prompt }],
    output_config: { effort: opts.effort ?? "medium", format: zodOutputFormat(opts.schema) },
  };
  const response = SERVER_FALLBACK
    ? await claude().beta.messages.parse({ ...request, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" })
    : await claude().beta.messages.parse(request);

  if (response.stop_reason === "refusal") {
    throw new LlmError(`Claude declined this request${response.stop_details?.category ? ` (${response.stop_details.category})` : ""}`);
  }
  if (response.stop_reason === "max_tokens") throw new LlmError("Response was cut off (max_tokens)");
  const out = response.parsed_output;
  if (out == null) throw new LlmError("Response did not match the expected schema");

  run("INSERT OR REPLACE INTO ai_cache (key, value, created_at) VALUES (?, ?, ?)", key, JSON.stringify(out), nowIso());
  usageLog.push({ model: response.model, input: response.usage.input_tokens, cacheRead: response.usage.cache_read_input_tokens ?? 0, output: response.usage.output_tokens });
  return out as z.infer<S>;
}

export class LlmError extends Error {}

/** Token usage of uncached calls in this process (used by timing scripts). */
export const usageLog: { model: string; input: number; cacheRead: number; output: number }[] = [];

/** True when an API key is configured (UI can show "AI offline" instead of failing). */
export const llmConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

function schemaFingerprint(schema: z.ZodType) {
  try {
    return JSON.stringify((schema as unknown as { toJSONSchema?: () => unknown }).toJSONSchema?.() ?? schema.def);
  } catch {
    return String(schema.def?.type ?? "");
  }
}
