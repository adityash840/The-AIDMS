/** 3D bike models (all CC BY 4.0 on Sketchfab). Shared by the seed + download scripts. */
export type ModelEntry = {
  id: string;
  brand: string;
  model_name: string;
  vehicle_type: "MOTORCYCLE" | "SCOOTER" | "EV_SCOOTER";
  author: string;
  uid: string;
  /** downloaded by default (the demo needs these) */
  core: boolean;
  /** rotate 180° so the front of the bike faces +X (set after checking on /models) */
  flip?: boolean;
  /** false = don't use in 3D (e.g. photogrammetry scan with ground baked in) → 2D diagram */
  use3d?: boolean;
};

export const MODEL_CATALOG: ModelEntry[] = [
  { id: "pulsar135ls", brand: "Bajaj", model_name: "Pulsar 135 LS", vehicle_type: "MOTORCYCLE", author: "e-restrepo1114", uid: "36d04d99171e4d59b540c25d8650dbd5", core: true, flip: true },
  { id: "pulsar150", brand: "Bajaj", model_name: "Pulsar 150", vehicle_type: "MOTORCYCLE", author: "@ShreyanshChaurasia_12", uid: "06fac75c72ed4780a19034447c81e72c", core: true, flip: true },
  { id: "avenger", brand: "Bajaj", model_name: "Avenger Street 160", vehicle_type: "MOTORCYCLE", author: "Chaitanya Krishnan", uid: "3969ae16e700478c8e1f87eaa93ee4dc", core: false },
  { id: "apache180", brand: "TVS", model_name: "Apache RTR 180", vehicle_type: "MOTORCYCLE", author: "@ShreyanshChaurasia_12", uid: "916198718ea84dd5932b324a1dc5fb61", core: true, flip: true },
  { id: "jupiter", brand: "TVS", model_name: "Jupiter", vehicle_type: "SCOOTER", author: "Shyam Barange", uid: "ec06d06938f24660bb244712ac82f1ad", core: true, use3d: false },
  { id: "fz16", brand: "Yamaha", model_name: "FZ-S FI", vehicle_type: "MOTORCYCLE", author: "Javier.Herrera", uid: "c522b1bae9c2425db12d435ecb5e8783", core: false },
  { id: "r3", brand: "Yamaha", model_name: "YZF-R3", vehicle_type: "MOTORCYCLE", author: "e-restrepo1114", uid: "e346487f74504cc780a4aa6b92c5ee24", core: false },
  { id: "ola_s1_white", brand: "Ola Electric", model_name: "S1 (White)", vehicle_type: "EV_SCOOTER", author: "neshallads", uid: "54a28e841f494f7496468f06aa36fbcb", core: false },
  { id: "ola_s1_black", brand: "Ola Electric", model_name: "S1 (Black)", vehicle_type: "EV_SCOOTER", author: "neshallads", uid: "7b0cac285c654c248cecec50f97d459a", core: false },
  { id: "ola_s1_red", brand: "Ola Electric", model_name: "S1 (Red)", vehicle_type: "EV_SCOOTER", author: "neshallads", uid: "9d9562bbef324044aec841b463d9570f", core: true },
];

export const modelEntry = (id: string | null | undefined) => MODEL_CATALOG.find((m) => m.id === id);

export const modelCredit = (m: ModelEntry) => `"${m.model_name}" 3D model by ${m.author} (Sketchfab), CC BY 4.0`;
export const modelUrl = (m: ModelEntry) => `https://sketchfab.com/3d-models/${m.uid}`;
