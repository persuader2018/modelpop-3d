export type ScanCategory = "face" | "body" | "body_part" | "object";

export type ViewSlotKey = "front" | "left" | "right" | "back";

export type Pro3DProvider =
  | "hunyuan_hf"
  | "tripo3d"
  | "meshy"
  | "fal_trellis"
  | "local_gemini";

export interface EngineOptionMeta {
  id: Pro3DProvider;
  name: string;
  badge: string;
  description: string;
  requiresKeyEnv?: string;
}

export const ENGINE_OPTIONS: EngineOptionMeta[] = [
  {
    id: "hunyuan_hf",
    name: "Hunyuan3D-2",
    badge: "360° Gratis",
    description: "Reconstrucción 360° real sin coste vía Hugging Face",
  },
  {
    id: "local_gemini",
    name: "Gemini Estudio",
    badge: "Siempre listo",
    description: "Silueta limpia con IA local sin colas ni saldo externo",
  },
  {
    id: "tripo3d",
    name: "Tripo3D Pro",
    badge: "Multivista",
    description: "Hasta 4 ángulos simultáneos en 360° (requiere saldo API)",
    requiresKeyEnv: "TRIPO_API_KEY",
  },
  {
    id: "meshy",
    name: "Meshy Pro",
    badge: "Multivista",
    description: "Figuras y rostros 360° con hasta 4 vistas",
    requiresKeyEnv: "MESHY_API_KEY",
  },
  {
    id: "fal_trellis",
    name: "fal.ai Trellis",
    badge: "Pago por uso",
    description: "Modelo TRELLIS 360° rápido (~0,03 € por pieza)",
    requiresKeyEnv: "FAL_KEY",
  },
];

export type EngineAvailabilityMap = Record<
  Pro3DProvider,
  { available: boolean; note?: string }
>;

export type BambuPrinterModel = "A1_MINI" | "A1" | "P1S" | "X1C" | "H2D";

export type PlinthShape = "none" | "circle" | "square" | "beveled";

export type MeshStyle = "isolated" | "relief";

export interface BambuPrinterSpec {
  id: BambuPrinterModel;
  name: string;
  bedX: number;
  bedY: number;
  bedZ: number;
  tag: string;
}

export const BAMBU_PRINTERS: Record<BambuPrinterModel, BambuPrinterSpec> = {
  A1_MINI: { id: "A1_MINI", name: "Bambu Lab A1 mini", bedX: 180, bedY: 180, bedZ: 180, tag: "180×180×180 mm" },
  A1: { id: "A1", name: "Bambu Lab A1", bedX: 256, bedY: 256, bedZ: 256, tag: "256×256×256 mm" },
  P1S: { id: "P1S", name: "Bambu Lab P1S / P1P", bedX: 256, bedY: 256, bedZ: 256, tag: "256×256×256 mm" },
  X1C: { id: "X1C", name: "Bambu Lab X1 Carbon", bedX: 256, bedY: 256, bedZ: 256, tag: "256×256×256 mm" },
  H2D: { id: "H2D", name: "Bambu Lab H2D", bedX: 350, bedY: 320, bedZ: 325, tag: "350×320×325 mm" },
};

export interface FilamentSwatch {
  id: string;
  name: string;
  hex: string;
  material: "PLA" | "PETG" | "PLA Matte";
}

export const FILAMENT_SWATCHES: FilamentSwatch[] = [
  { id: "white", name: "Blanco Puro", hex: "#FFFFFF", material: "PLA" },
  { id: "black", name: "Negro Mate", hex: "#141416", material: "PLA Matte" },
  { id: "gray", name: "Gris Piedra", hex: "#8E949B", material: "PLA" },
  { id: "skin", name: "Beige Piel", hex: "#E8BE9E", material: "PLA Matte" },
  { id: "ivory", name: "Marfil Mate", hex: "#EFECE4", material: "PLA Matte" },
  { id: "red", name: "Rojo Vivo", hex: "#DC2626", material: "PLA" },
  { id: "orange", name: "Naranja Estudio", hex: "#FF551A", material: "PLA" },
  { id: "sun-yellow", name: "Amarillo Sol", hex: "#F5B800", material: "PLA" },
  { id: "bambu-green", name: "Verde Bambu", hex: "#00AE42", material: "PLA" },
  { id: "cobalt", name: "Azul Cobalto", hex: "#2563EB", material: "PETG" },
  { id: "purple", name: "Morado", hex: "#7C3AED", material: "PLA" },
  { id: "pink", name: "Rosa", hex: "#EC4899", material: "PLA" },
  { id: "terracotta", name: "Terracota", hex: "#C86446", material: "PLA Matte" },
  { id: "gold", name: "Dorado Seda", hex: "#D4AF37", material: "PLA" },
  { id: "silver", name: "Plata Seda", hex: "#C0C6CC", material: "PLA" },
  { id: "wood", name: "Marrón Madera", hex: "#7C4A2D", material: "PLA" },
];

export interface CapturedMedia {
  id: string;
  dataUrl: string;
  source: "photo" | "video_frame" | "upload";
  angleHint: string;
  ringLevel?: 1 | 2;
  sectorIndex?: number;
  sharpnessScore?: number;
  createdAt: number;
}

export interface ScanAnalysisResult {
  readyToBuild: boolean;
  score: number;
  coveredAngles: string[];
  missingAngles: string[];
  guidanceMessage: string;
  tips: string[];
  source?: "gemini" | "fallback";
}

export interface AiMarketingCopy {
  headline: string;
  tagline: string;
  description: string;
  printTips: string[];
  materialSuggestion: string;
}

export interface EditorParams {
  clipBottomPct: number;
  clipTopPct: number;
  clipLeftPct: number;
  clipRightPct: number;
  clipBackPct: number;
  bgThreshold: number;
  meshStyle: MeshStyle;
  rotXDeg: number;
  rotYDeg: number;
  rotZDeg: number;
  posXMm: number;
  posYMm: number;
  posZMm: number;
  targetHeightMm: number;
  depthScaleMm: number;
  detailBoost: number;
  smoothingPasses: number;
  plinthShape: PlinthShape;
  plinthHeightMm: number;
  baseColor: string;
  accentColor: string;
  amsSlots: string[];
  printerModel: BambuPrinterModel;
  invertedRelief: boolean;
}

export interface ModelProject {
  id: string;
  name: string;
  category: ScanCategory;
  createdAt: number;
  updatedAt: number;
  heroImageDataUrl: string | null;
  captures: CapturedMedia[];
  glbBlob?: Blob | null;
  isPro3D?: boolean;
  providerUsed: string;
  aiSummary: string;
  aiMarketingCopy: AiMarketingCopy;
  editorParams: EditorParams;
  isDemo?: boolean;
}

export const CATEGORY_LABELS: Record<
  ScanCategory,
  { label: string; subtitle: string; recommendedShots: number; ringSectors: number }
> = {
  face: {
    label: "Rostro / Busto",
    subtitle: "Gira despacio la cabeza o muévete alrededor",
    recommendedShots: 12,
    ringSectors: 6,
  },
  body: {
    label: "Persona / Cuerpo",
    subtitle: "Vuelta completa manteniendo la distancia",
    recommendedShots: 16,
    ringSectors: 8,
  },
  body_part: {
    label: "Parte del cuerpo",
    subtitle: "Apoya el móvil y gira tu mano delante",
    recommendedShots: 10,
    ringSectors: 5,
  },
  object: {
    label: "Objeto o figura",
    subtitle: "Gira el objeto o rodéalo con buena luz",
    recommendedShots: 12,
    ringSectors: 6,
  },
};

export const DEFAULT_EDITOR_PARAMS: EditorParams = {
  clipBottomPct: 0,
  clipTopPct: 0,
  clipLeftPct: 0,
  clipRightPct: 0,
  clipBackPct: 0,
  bgThreshold: 0.24,
  meshStyle: "isolated",
  rotXDeg: 0,
  rotYDeg: 0,
  rotZDeg: 0,
  posXMm: 0,
  posYMm: 0,
  posZMm: 0,
  targetHeightMm: 115,
  depthScaleMm: 26,
  detailBoost: 1.05,
  smoothingPasses: 2,
  plinthShape: "none",
  plinthHeightMm: 10,
  baseColor: "#FFFFFF",
  accentColor: "#FF551A",
  amsSlots: ["#FFFFFF", "#141416", "#FF551A", "#00AE42"],
  printerModel: "A1_MINI",
  invertedRelief: false,
};

/**
 * Ensures older saved projects receive safe defaults for newly introduced editor parameters.
 */
export function normalizeEditorParams(
  partial?: Partial<EditorParams> | null
): EditorParams {
  return {
    ...DEFAULT_EDITOR_PARAMS,
    ...(partial || {}),
  };
}
