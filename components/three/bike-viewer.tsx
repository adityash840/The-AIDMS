"use client";

import { Component, Suspense, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Html, Lightformer, OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { Check } from "lucide-react";
import { BikeDiagram, type Hotspot } from "@/components/approve/bike-diagram";
import { cn } from "@/lib/utils";

/**
 * Interactive 3D bike (react-three-fiber) with severity hotspots.
 *
 * Fan-made Sketchfab models differ in units and orientation, so each model is
 * normalised: long axis → X, length scaled to 2 units, sitting on y = 0, front at +X
 * (per-model `flip`). Hotspots are placed by *relative* position along the bike
 * (u: rear 0 → front 1, v: ground 0 → top 1, w: centre 0 → camera-side 1), so one
 * map works for every model. Falls back to the 2D diagram while loading, on error,
 * or without WebGL.
 */
export type ModelConfig = { glb: string; flip?: boolean; type: string };

const REL: Record<string, [number, number, number]> = {
  front_tyre: [0.93, 0.14, 0.6], front_brake: [0.86, 0.24, 0.75], rear_tyre: [0.07, 0.14, 0.6], rear_brake: [0.14, 0.24, 0.75],
  chain: [0.3, 0.2, 0.85], cvt: [0.3, 0.22, 0.85], engine: [0.5, 0.3, 0.7], air_filter: [0.43, 0.46, 0.6], controls: [0.76, 0.9, 0.8],
  battery: [0.38, 0.46, 0.6], headlight: [0.88, 0.6, 0.3], indicators: [0.07, 0.58, 0.4], forks: [0.83, 0.5, 0.7], rear_shock: [0.24, 0.42, 0.75],
  ev_battery: [0.5, 0.2, 0.6], ev_motor: [0.12, 0.16, 0.6],
};
const SCOOTER_REL: Partial<Record<string, [number, number, number]>> = {
  controls: [0.78, 0.95, 0.8], headlight: [0.82, 0.74, 0.3], indicators: [0.08, 0.52, 0.4], forks: [0.86, 0.45, 0.7], battery: [0.42, 0.5, 0.5], engine: [0.32, 0.28, 0.7],
};

export function BikeViewer({ model, hotspots, onSelect, className, autoRotate = false }: { model: ModelConfig | null; hotspots: Hotspot[]; onSelect?: (findingId: string) => void; className?: string; autoRotate?: boolean }) {
  const [webgl] = useState(() => typeof window !== "undefined" && !!document.createElement("canvas").getContext("webgl2"));
  const [ready, setReady] = useState(false);
  const fallback = <BikeDiagram type={model?.type ?? "MOTORCYCLE"} hotspots={hotspots} onSelect={onSelect} />;
  if (!model || !webgl) return fallback;
  return (
    <Boundary fallback={fallback}>
      <div className={cn("relative mx-auto aspect-[16/11] w-full max-w-md touch-none select-none", className)}>
        {/* HUD glow behind the bike so dark paintwork stands out */}
        <div className="pointer-events-none absolute inset-x-6 bottom-2 top-8 rounded-full bg-[radial-gradient(closest-side,oklch(0.86_0.15_195/0.18),transparent)]" aria-hidden />
        {/* 2D diagram shows while the model streams in, then fades out */}
        <div className={cn("pointer-events-none absolute inset-0 grid place-items-center transition-opacity duration-500", ready ? "opacity-0" : "opacity-100")} aria-hidden={ready}>
          <div className="w-full">{fallback}</div>
        </div>
        <Canvas frameloop="demand" dpr={[1, 1.5]} camera={{ position: [0.4, 0.72, 2.9], fov: 34 }} gl={{ antialias: true, alpha: true }} className={cn("transition-opacity duration-500", ready ? "opacity-100" : "opacity-0")}>
          <Suspense fallback={null}>
            <Scene model={model} hotspots={hotspots} onSelect={onSelect} onReady={() => setReady(true)} />
          </Suspense>
          <ambientLight intensity={0.5} />
          <directionalLight position={[3, 5, 4]} intensity={1.8} />
          <directionalLight position={[-3, 2, -4]} intensity={2.4} color="#5eead4" />
          <directionalLight position={[4, 1, -3]} intensity={1.4} color="#fb923c" />
          <Environment resolution={64} frames={1}>
            {/* local light panels: no HDR download needed on stage */}
            <Lightformer intensity={2.5} position={[0, 4, 2]} scale={[6, 2, 1]} />
            <Lightformer intensity={1.2} position={[-4, 1, -2]} rotation-y={Math.PI / 2} scale={[4, 2, 1]} />
            <Lightformer intensity={1.2} position={[4, 1, 3]} rotation-y={-Math.PI / 2} scale={[4, 2, 1]} />
          </Environment>
          <ContactShadows frames={1} position={[0, 0.001, 0]} opacity={0.45} scale={4} blur={2.4} far={1.5} resolution={256} />
          <OrbitControls makeDefault enablePan={false} minDistance={2} maxDistance={4.5} minPolarAngle={0.35} maxPolarAngle={Math.PI / 2.05} target={[0, 0.56, 0]} autoRotate={autoRotate} autoRotateSpeed={0.8} />
        </Canvas>
      </div>
    </Boundary>
  );
}

function Scene({ model, hotspots, onSelect, onReady }: { model: ModelConfig; hotspots: Hotspot[]; onSelect?: (id: string) => void; onReady?: () => void }) {
  const { scene } = useGLTF(model.glb);
  const root = useMemo(() => scene.clone(true), [scene]);
  const group = useRef<THREE.Group>(null);
  const [box, setBox] = useState<THREE.Box3 | null>(null);
  const invalidate = useThree((s) => s.invalidate);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;

  useLayoutEffect(() => {
    // some fan models ship edge-line meshes (wireframe look): hide non-surface geometry
    root.traverse((o) => {
      if ((o as THREE.Line).isLine || (o as THREE.Points).isPoints) o.visible = false;
    });
    // normalise orientation + scale + ground contact
    root.rotation.set(0, 0, 0);
    root.position.set(0, 0, 0);
    root.scale.setScalar(1);
    root.updateMatrixWorld(true);
    let b = new THREE.Box3().setFromObject(root);
    const size = b.getSize(new THREE.Vector3());
    if (size.z > size.x) root.rotation.y = Math.PI / 2; // long axis → X
    if (model.flip) root.rotation.y += Math.PI; // front → +X
    root.updateMatrixWorld(true);
    b = new THREE.Box3().setFromObject(root);
    const s = 2 / b.getSize(new THREE.Vector3()).x;
    root.scale.setScalar(s);
    root.updateMatrixWorld(true);
    b = new THREE.Box3().setFromObject(root);
    const c = b.getCenter(new THREE.Vector3());
    root.position.set(-c.x, -b.min.y, -c.z);
    root.updateMatrixWorld(true);
    setBox(new THREE.Box3().setFromObject(root));
    invalidate();
    readyRef.current?.();
  }, [root, model.flip, invalidate]);

  const scooter = model.type !== "MOTORCYCLE";
  return (
    <group ref={group}>
      <primitive object={root} />
      {box &&
        hotspots.map((h) => {
          const rel = (scooter && SCOOTER_REL[h.key]) || REL[h.key];
          if (!rel) return null;
          const [u, v, w] = rel;
          const p: [number, number, number] = [
            box.min.x + u * (box.max.x - box.min.x),
            box.min.y + v * (box.max.y - box.min.y),
            w * box.max.z,
          ];
          return (
            <Html key={h.findingId} position={p} center zIndexRange={[20, 0]}>
              <button type="button" title={h.label} aria-label={h.label} onClick={() => onSelect?.(h.findingId)} className="relative grid place-items-center">
                {!h.fixed && <span className="absolute size-5 animate-ping rounded-full opacity-60" style={{ background: h.color }} />}
                <span className={cn("relative grid size-5 place-items-center rounded-full border-2 border-white shadow-md transition-transform hover:scale-125", h.fixed && "bg-emerald-500")} style={h.fixed ? undefined : { background: h.color }}>
                  {h.fixed && <Check className="size-3 text-white" strokeWidth={3} />}
                </span>
              </button>
            </Html>
          );
        })}
    </group>
  );
}

class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
