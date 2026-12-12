import { connection } from "next/server";
import { PageShell } from "@/components/layout/page-shell";
import { ModelGallery } from "@/components/three/model-gallery";
import { MODEL_CATALOG } from "@/lib/model-catalog";
import { model3dFor } from "@/lib/models3d";

export const metadata = { title: "3D models" };

export default function ModelsPage() {
  return (
    <PageShell title="3D models" description="Bike models used on the customer approval page, with every damage hotspot shown. All models are CC BY 4.0. Credits below.">
      <Models />
    </PageShell>
  );
}

async function Models() {
  await connection();
  const available = MODEL_CATALOG.flatMap((m) => {
    const c = model3dFor(m.id, m.vehicle_type);
    return c ? [{ id: m.id, name: `${m.brand} ${m.model_name}`, ...c }] : [];
  });
  const missing = MODEL_CATALOG.filter((m) => !available.some((a) => a.id === m.id));
  return (
    <div className="space-y-6">
      {available.length ? <ModelGallery models={available} /> : <p className="text-sm text-muted-foreground">No models downloaded yet. Run <code>npm run models:download</code>.</p>}
      <div className="rounded-xl border p-4 text-sm">
        <p className="mb-2 font-medium">Credits (CC BY 4.0)</p>
        <ul className="space-y-1 text-muted-foreground">
          {MODEL_CATALOG.map((m) => (
            <li key={m.id}>
              “{m.brand} {m.model_name}” by {m.author}, <a className="underline" href={`https://sketchfab.com/3d-models/${m.uid}`} target="_blank" rel="noreferrer">Sketchfab</a>
              {missing.some((x) => x.id === m.id) && <span className="ml-1 text-xs">({m.use3d === false ? "not used in 3D" : "not downloaded"}: 2D diagram used)</span>}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">Demo project, not affiliated with any OEM. Fan-made models are used for illustration only.</p>
      </div>
    </div>
  );
}
