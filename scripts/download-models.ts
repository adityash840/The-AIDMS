/**
 * Downloads the CC-BY bike models from Sketchfab, converts them to GLB and
 * compresses them (meshopt geometry + WebP textures, max 1024px) into
 * public/models/<id>.glb.
 *
 *   1. Get your API token: sketchfab.com → Settings → Password & API
 *   2. Put it in .env.local:  SKETCHFAB_API_TOKEN=xxxxxxxx
 *   3. npm run models:download            (core demo models)
 *      npm run models:download -- --all   (every model)
 *      npm run models:download -- r3 fz16 (specific ids)
 *      add --force to re-download existing files
 *
 * Downloads are treated as untrusted data: each goes into its own fresh
 * folder under .model-cache/, zip entries are path-checked, and nothing from
 * the archive is executed.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { unzipSync } from "fflate";
import { MODEL_CATALOG, modelUrl } from "../lib/model-catalog";

const ROOT = process.cwd();
const CACHE = path.join(ROOT, ".model-cache");
const OUT = path.join(ROOT, "public", "models");
const CLI = path.join(ROOT, "node_modules", "@gltf-transform", "cli", "bin", "cli.js");

function loadEnvLocal() {
  const f = path.join(ROOT, ".env.local");
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

async function main() {
  loadEnvLocal();
  const token = process.env.SKETCHFAB_API_TOKEN;
  if (!token) {
    console.error("Missing SKETCHFAB_API_TOKEN. Add it to .env.local (sketchfab.com → Settings → Password & API).");
    process.exit(1);
  }
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const ids = args.filter((a) => !a.startsWith("--"));
  const targets = ids.length
    ? MODEL_CATALOG.filter((m) => ids.includes(m.id))
    : args.includes("--all") ? MODEL_CATALOG : MODEL_CATALOG.filter((m) => m.core);
  if (!targets.length) throw new Error(`No matching model ids. Known: ${MODEL_CATALOG.map((m) => m.id).join(", ")}`);

  fs.mkdirSync(OUT, { recursive: true });
  const results: string[] = [];

  for (const m of targets) {
    const outFile = path.join(OUT, `${m.id}.glb`);
    if (fs.existsSync(outFile) && !force) {
      results.push(`= ${m.id.padEnd(14)} already present (${kb(outFile)})`);
      continue;
    }
    try {
      process.stdout.write(`↓ ${m.id} … `);
      const res = await fetch(`https://api.sketchfab.com/v3/models/${m.uid}/download`, {
        headers: { Authorization: `Token ${token}` },
      });
      if (!res.ok) throw new Error(`download API ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const info = (await res.json()) as Record<string, { url: string; size: number } | undefined>;

      // fresh, empty folder per model for the untrusted download
      const dir = path.join(CACHE, m.id);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });

      let input: string;
      if (info.glb?.url) {
        input = path.join(dir, "source.glb");
        fs.writeFileSync(input, Buffer.from(await (await fetch(info.glb.url)).arrayBuffer()));
      } else if (info.gltf?.url) {
        const zip = new Uint8Array(await (await fetch(info.gltf.url)).arrayBuffer());
        input = extractGltfZip(zip, dir);
      } else {
        throw new Error(`no glb/gltf archive offered (got: ${Object.keys(info).join(", ")})`);
      }

      const r = spawnSync(
        process.execPath,
        [CLI, "optimize", input, outFile, "--compress", "meshopt", "--texture-compress", "webp", "--texture-size", "1024", "--join", "false", "--simplify", "false"],
        { cwd: ROOT, encoding: "utf8" }
      );
      if (r.status !== 0) throw new Error(`gltf-transform failed:\n${(r.stderr || r.stdout).slice(-800)}`);
      console.log(`done (${kb(outFile)})`);
      results.push(`✓ ${m.id.padEnd(14)} ${kb(outFile).padStart(9)}  ${modelUrl(m)}`);
    } catch (e) {
      console.log("failed");
      results.push(`✗ ${m.id.padEnd(14)} ${(e as Error).message}`);
    }
  }

  console.log("\n" + results.join("\n"));
  console.log("\nRemember: credit each author (CC BY 4.0). Credits are stored in the model3d table.");
}

/** Extract a Sketchfab glTF zip safely; returns the path of the .gltf file. */
function extractGltfZip(zip: Uint8Array, dir: string): string {
  const files = unzipSync(zip);
  let gltf: string | undefined;
  for (const [name, data] of Object.entries(files)) {
    if (name.endsWith("/")) continue;
    const target = path.resolve(dir, name);
    if (!target.startsWith(path.resolve(dir) + path.sep)) throw new Error(`unsafe path in zip: ${name}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    if (name.toLowerCase().endsWith(".gltf") && (!gltf || name.length < gltf.length)) gltf = target;
  }
  if (!gltf) throw new Error("zip contained no .gltf file");
  return gltf;
}

const kb = (f: string) => `${(fs.statSync(f).size / 1024).toFixed(0)} KB`;

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
