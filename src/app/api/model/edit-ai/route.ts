import { NextResponse } from "next/server";
import {
  GEMINI_VISION_FALLBACK_MODEL,
  GEMINI_VISION_MODEL,
  dataUrlToInlinePart,
  getGeminiClient,
  parseGeminiJson,
} from "@/lib/gemini";
import {
  FILAMENT_SWATCHES,
  type BambuPrinterModel,
  type EditorParams,
  type MeshStyle,
  type PlinthShape,
  type ScanCategory,
} from "@/types/project";

interface EditAiRequest {
  instruction?: string;
  currentParams?: EditorParams;
  projectName?: string;
  category?: ScanCategory;
  viewportSnapshot?: string;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function sanitizePatch(raw: Record<string, unknown>): Partial<EditorParams> {
  const patch: Partial<EditorParams> = {};

  if (typeof raw.clipBottomPct === "number") patch.clipBottomPct = clamp(Math.round(raw.clipBottomPct), 0, 45);
  if (typeof raw.clipTopPct === "number") patch.clipTopPct = clamp(Math.round(raw.clipTopPct), 0, 40);
  if (typeof raw.clipLeftPct === "number") patch.clipLeftPct = clamp(Math.round(raw.clipLeftPct), 0, 35);
  if (typeof raw.clipRightPct === "number") patch.clipRightPct = clamp(Math.round(raw.clipRightPct), 0, 35);
  if (typeof raw.clipBackPct === "number") patch.clipBackPct = clamp(Math.round(raw.clipBackPct), 0, 75);
  if (typeof raw.bgThreshold === "number") patch.bgThreshold = clamp(Number(raw.bgThreshold.toFixed(2)), 0.08, 0.65);

  if (typeof raw.meshStyle === "string" && (raw.meshStyle === "isolated" || raw.meshStyle === "relief")) {
    patch.meshStyle = raw.meshStyle as MeshStyle;
  }

  if (typeof raw.rotXDeg === "number") patch.rotXDeg = clamp(Math.round(raw.rotXDeg), -180, 180);
  if (typeof raw.rotYDeg === "number") patch.rotYDeg = clamp(Math.round(raw.rotYDeg), -180, 180);
  if (typeof raw.rotZDeg === "number") patch.rotZDeg = clamp(Math.round(raw.rotZDeg), -180, 180);

  if (typeof raw.posXMm === "number") patch.posXMm = clamp(Math.round(raw.posXMm), -80, 80);
  if (typeof raw.posYMm === "number") patch.posYMm = clamp(Math.round(raw.posYMm), 0, 40);
  if (typeof raw.posZMm === "number") patch.posZMm = clamp(Math.round(raw.posZMm), -80, 80);

  if (typeof raw.targetHeightMm === "number") patch.targetHeightMm = clamp(Math.round(raw.targetHeightMm), 40, 240);
  if (typeof raw.depthScaleMm === "number") patch.depthScaleMm = clamp(Math.round(raw.depthScaleMm), 10, 42);
  if (typeof raw.detailBoost === "number") patch.detailBoost = clamp(Number(raw.detailBoost.toFixed(2)), 0.6, 1.6);
  if (typeof raw.smoothingPasses === "number") patch.smoothingPasses = clamp(Math.round(raw.smoothingPasses), 0, 8);
  if (typeof raw.removeIslands === "boolean") patch.removeIslands = raw.removeIslands;
  if (typeof raw.spikeFilter === "boolean") patch.spikeFilter = raw.spikeFilter;
  if (typeof raw.plinthHeightMm === "number") patch.plinthHeightMm = clamp(Math.round(raw.plinthHeightMm), 4, 24);
  if (typeof raw.invertedRelief === "boolean") patch.invertedRelief = raw.invertedRelief;

  const validPlinths = new Set(["none", "circle", "square", "beveled"]);
  if (typeof raw.plinthShape === "string" && validPlinths.has(raw.plinthShape)) {
    patch.plinthShape = raw.plinthShape as PlinthShape;
  }

  const validPrinters = new Set(["A1_MINI", "A1", "P1S", "X1C", "H2D"]);
  if (typeof raw.printerModel === "string" && validPrinters.has(raw.printerModel)) {
    patch.printerModel = raw.printerModel as BambuPrinterModel;
  }

  if (typeof raw.baseColor === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.baseColor)) {
    patch.baseColor = raw.baseColor.toUpperCase();
  }
  if (typeof raw.accentColor === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.accentColor)) {
    patch.accentColor = raw.accentColor.toUpperCase();
  }

  return patch;
}

function keywordFallbackEdit(instruction: string, current: EditorParams): {
  patch: Partial<EditorParams>;
  explanation: string;
} {
  const txt = instruction.toLowerCase();
  const patch: Partial<EditorParams> = {};
  const notes: string[] = [];

  if (
    txt.includes("fallo") ||
    txt.includes("imperfe") ||
    txt.includes("arregl") ||
    txt.includes("pico") ||
    txt.includes("limpi") ||
    txt.includes("suelt") ||
    txt.includes("repar")
  ) {
    patch.removeIslands = true;
    patch.spikeFilter = true;
    patch.smoothingPasses = clamp(Math.max(current.smoothingPasses || 2, 4), 2, 8);
    notes.push("malla reparada y fallos suavizados");
  }
  if (txt.includes("fondo") || txt.includes("solo") || txt.includes("sobr")) {
    patch.meshStyle = "isolated";
    patch.removeIslands = true;
    patch.bgThreshold = clamp((current.bgThreshold || 0.24) + 0.08, 0.08, 0.65);
    notes.push("recorte de fondo reforzado");
  }
  if (txt.includes("suav") || txt.includes("pul")) {
    patch.smoothingPasses = clamp((current.smoothingPasses || 2) + 2, 2, 8);
    notes.push("pulido y suavizado aumentados");
  }
  if (txt.includes("detall") || txt.includes("relieve") || txt.includes("profund")) {
    patch.depthScaleMm = clamp((current.depthScaleMm || 26) + 6, 10, 42);
    patch.detailBoost = 1.3;
    notes.push("relieve y detalle reforzados");
  }
  if (txt.includes("aplan") || txt.includes("base") || txt.includes("recort")) {
    patch.clipBottomPct = 10;
    patch.posYMm = 0;
    notes.push("base inferior recortada y apoyada");
  }
  if (txt.includes("centr")) {
    patch.posXMm = 0;
    patch.posYMm = 0;
    patch.posZMm = 0;
    notes.push("pieza centrada en la cama");
  }
  if (txt.includes("gira") || txt.includes("rot")) {
    patch.rotYDeg = ((current.rotYDeg || 0) + 45) % 180;
    notes.push("modelo girado");
  }
  if (txt.includes("peana") || txt.includes("bisel")) {
    patch.plinthShape = txt.includes("cuadr") ? "square" : txt.includes("sin") ? "none" : "beveled";
    notes.push("peana ajustada");
  }
  if (txt.includes("a1 mini") || txt.includes("peque")) {
    patch.printerModel = "A1_MINI";
    patch.targetHeightMm = 110;
    notes.push("ajustado a Bambu A1 mini");
  }
  for (const sw of FILAMENT_SWATCHES) {
    if (txt.includes(sw.name.toLowerCase().split(" ")[0])) {
      patch.baseColor = sw.hex;
      notes.push(`color ${sw.name}`);
      break;
    }
  }

  if (Object.keys(patch).length === 0) {
    patch.meshStyle = "isolated";
    patch.smoothingPasses = 3;
    patch.posXMm = 0;
    patch.posZMm = 0;
    notes.push("objeto aislado, suavizado equilibrado y centrado");
  }

  return {
    patch,
    explanation: `Ajustes aplicados: ${notes.join(", ")}.`,
  };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as EditAiRequest;
    const instruction = (body.instruction || "").trim();
    const currentParams = body.currentParams;

    if (!instruction || !currentParams) {
      return NextResponse.json(
        { error: "Escribe qué quieres mejorar o editar en tu modelo." },
        { status: 400 }
      );
    }

    const ai = getGeminiClient();
    if (!ai) {
      const fb = keywordFallbackEdit(instruction, currentParams);
      return NextResponse.json({ ...fb, source: "fallback" });
    }

    const snapshotPart = body.viewportSnapshot
      ? dataUrlToInlinePart(body.viewportSnapshot)
      : null;

    const paletteStr = FILAMENT_SWATCHES.map((s) => `${s.name}: ${s.hex}`).join(", ");
    const prompt = `Eres el asistente experto de reparación y edición 3D de ModelPop 3D. Habla siempre en español de España, claro y sin tecnicismos.
El usuario está editando un modelo 3D llamado "${body.projectName || "Pieza"}" (categoría: ${body.category || "object"}).
${
  snapshotPart
    ? "Se adjunta una captura actual de la vista 3D del modelo sobre la cama de impresión: obsérvala para detectar fallos de superficie, bultos, fragmentos sueltos, orientación, base o tamaño."
    : ""
}

Parámetros actuales JSON:
${JSON.stringify(currentParams)}

Colores disponibles de filamento: ${paletteStr}
Impresoras válidas: "A1_MINI", "A1", "P1S", "X1C", "H2D"
Peanas válidas: "none", "circle", "square", "beveled"
Estilos de malla: "isolated" (objeto 3D exento sin placa de fondo) | "relief" (con placa trasera)
Reparación real de malla 3D disponible:
- "removeIslands": true para borrar fragmentos sueltos o ruido flotante alrededor.
- "spikeFilter": true para eliminar picos o bultos erróneos de la malla.
- "smoothingPasses": 0..8 (4..7 pule y quita imperfecciones superficiales manteniendo el volumen).

Instrucción del usuario: "${instruction}"

Devuelve ÚNICAMENTE un JSON válido con las claves que deban cambiar dentro de "patch" (solo las necesarias) y una explicación corta en español:
{
  "patch": {
    "clipBottomPct": 0..45,
    "clipTopPct": 0..40,
    "clipLeftPct": 0..35,
    "clipRightPct": 0..35,
    "clipBackPct": 0..75,
    "bgThreshold": 0.08..0.65,
    "meshStyle": "isolated|relief",
    "rotXDeg": -180..180,
    "rotYDeg": -180..180,
    "rotZDeg": -180..180,
    "posXMm": -80..80,
    "posYMm": 0..40,
    "posZMm": -80..80,
    "targetHeightMm": 40..240,
    "depthScaleMm": 10..42,
    "detailBoost": 0.6..1.6,
    "smoothingPasses": 0..8,
    "removeIslands": true,
    "spikeFilter": true,
    "plinthShape": "none|circle|square|beveled",
    "plinthHeightMm": 4..24,
    "baseColor": "#HEX",
    "accentColor": "#HEX",
    "printerModel": "A1_MINI|A1|P1S|X1C|H2D",
    "invertedRelief": false
  },
  "explanation": "Explicación breve y amigable de 1 frase con lo que se ha reparado o modificado."
}`;

    const parts = snapshotPart
      ? [snapshotPart, { text: prompt }]
      : [{ text: prompt }];

    let rawText = "";
    try {
      const response = await ai.models.generateContent({
        model: GEMINI_VISION_MODEL,
        contents: [{ role: "user", parts }],
        config: {
          temperature: 0.2,
          responseMimeType: "application/json",
        },
      });
      rawText = response.text || "";
    } catch (primaryErr) {
      console.error("edit-ai primary Gemini model error:", primaryErr);
      try {
        const fallbackResp = await ai.models.generateContent({
          model: GEMINI_VISION_FALLBACK_MODEL,
          contents: [{ role: "user", parts }],
          config: {
            temperature: 0.2,
            responseMimeType: "application/json",
          },
        });
        rawText = fallbackResp.text || "";
      } catch (secondaryErr) {
        console.error("edit-ai fallback Gemini model error:", secondaryErr);
        const fb = keywordFallbackEdit(instruction, currentParams);
        return NextResponse.json({ ...fb, source: "fallback" });
      }
    }

    const parsed = parseGeminiJson<{
      patch?: Record<string, unknown>;
      explanation?: string;
    }>(rawText);

    if (!parsed || !parsed.patch) {
      const fb = keywordFallbackEdit(instruction, currentParams);
      return NextResponse.json({ ...fb, source: "fallback" });
    }

    const cleanPatch = sanitizePatch(parsed.patch);
    return NextResponse.json({
      patch: cleanPatch,
      explanation:
        parsed.explanation || "Cambios aplicados al modelo 3D según tu indicación.",
      source: "gemini",
    });
  } catch {
    return NextResponse.json(
      { error: "No se pudo aplicar la edición IA ahora mismo." },
      { status: 500 }
    );
  }
}
