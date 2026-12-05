export type ScanCategory = "face" | "body" | "body_part" | "object";

export type BambuPrinterModel = "A1_MINI" | "A1" | "P1S" | "X1C" | "H2D";

export type PlinthShape = "none" | "circle" | "square" | "beveled";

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
  { id: "ivory", name: "Marfil Mate", hex: "#EFECE4", material: "PLA Matte" },
  { id: "orange", name: "Naranja Estudio", hex: "#FF551A", material: "PLA" },
  { id: "bambu-green", name: "Verde Bambu", hex: "#00AE42", material: "PLA" },
  { id: "charcoal", name: "Grafito Mate", hex: "#2A2B2E", material: "PLA Matte" },
  { id: "terracotta", name: "Terracota", hex: "#C86446", material: "PLA Matte" },
  { id: "cobalt", name: "Azul Cobalto", hex: "#2563EB", material: "PETG" },
  { id: "sun-yellow", name: "Amarillo Sol", hex: "#F5B800", material: "PLA" },
  { id: "silver", name: "Plata Seda", hex: "#B6BDC4", material: "PLA" },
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
    subtitle: "Vuelta a altura de ojos + giro elevado 45°",
    recommendedShots: 12,
    ringSectors: 6,
  },
  body: {
    label: "Persona / Cuerpo",
    subtitle: "2 vueltas completas manteniendo 1,5 m de distancia",
    recommendedShots: 16,
    ringSectors: 8,
  },
  body_part: {
    label: "Parte del cuerpo",
    subtitle: "Mano, oreja o pie desde todos los ángulos",
    recommendedShots: 12,
    ringSectors: 6,
  },
  object: {
    label: "Objeto o figura",
    subtitle: "8 fotos a ras y 8 fotos desde arriba (45°)",
    recommendedShots: 16,
    ringSectors: 8,
  },
};

export const DEFAULT_EDITOR_PARAMS: EditorParams = {
  clipBottomPct: 0,
  clipTopPct: 0,
  clipLeftPct: 0,
  clipRightPct: 0,
  clipBackPct: 0,
  rotXDeg: 0,
  rotYDeg: 0,
  rotZDeg: 0,
  posXMm: 0,
  posYMm: 0,
  posZMm: 0,
  targetHeightMm: 115,
  depthScaleMm: 22,
  detailBoost: 1.0,
  smoothingPasses: 2,
  plinthShape: "circle",
  plinthHeightMm: 10,
  baseColor: "#EFECE4",
  accentColor: "#FF551A",
  amsSlots: ["#EFECE4", "#FF551A", "#2A2B2E", "#00AE42"],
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
