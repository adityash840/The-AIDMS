import fs from "node:fs";
import path from "node:path";
import { modelEntry } from "./model-catalog";

/** 3D model for a vehicle, if its GLB has been downloaded (else null → 2D diagram). */
export function model3dFor(model3dId: string | null | undefined, vehicleType: string) {
  const m = modelEntry(model3dId);
  if (!m || m.use3d === false) return null;
  const file = path.join(process.cwd(), "public", "models", `${m.id}.glb`);
  if (!fs.existsSync(file)) return null;
  return { glb: `/models/${m.id}.glb`, flip: m.flip ?? false, type: vehicleType, credit: `"${m.model_name}" by ${m.author} (CC BY 4.0)`, url: `https://sketchfab.com/3d-models/${m.uid}` };
}
