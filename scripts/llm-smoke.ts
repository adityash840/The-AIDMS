/**
 * Verifies the Claude key + structured output end to end.
 *   npm run llm:smoke
 */
import { z } from "zod";
import { MODEL, structured } from "../lib/llm";

const Out = z.object({ greeting_mr: z.string(), greeting_hi: z.string(), ok: z.boolean() });

const t0 = Date.now();
structured({
  system: "You are a test endpoint for a two-wheeler dealership app.",
  prompt: "Return a one-line welcome for a customer collecting a new scooter, in Marathi and Hindi, and ok=true.",
  schema: Out,
  effort: "low",
  maxTokens: 2000,
  cache: false,
})
  .then((r) => console.log(`✓ ${MODEL} responded in ${Date.now() - t0} ms\n`, r))
  .catch((e) => {
    console.error(`✗ ${MODEL} call failed:`, e?.status ?? "", e?.message ?? e);
    process.exit(1);
  });
