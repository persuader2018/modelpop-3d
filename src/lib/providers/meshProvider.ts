import {
  dataUrlToInlinePart,
  GEMINI_VISION_MODEL,
  getGeminiClient,
  parseGeminiJson,
} from "@/lib/gemini";
import {
  CATEGORY_LABELS,
  type AiMarketingCopy,
  type CapturedMedia,
  type EditorParams,
  type ScanCategory,
} from "@/types/project";

export type MeshProviderId = "local_gemini" | "tripo3d" | "meshy" | "kiri";

export interface MeshGenerationRequest {
  name: string;
  category: ScanCategory;
  captures: CapturedMedia[];
}

export interface MeshGenerationOutput {
  providerUsed: MeshProviderId;
  bestImageIndex: number;
  recommendedParams: Partial<EditorParams>;
  aiSummary: string;
  aiMarketingCopy: AiMarketingCopy;
}

export function getActiveMeshProvider(): MeshProviderId {
  const raw = (process.env.MODEL3D_PROVIDER || "local_gemini").toLowerCase();
  if (raw === "tripo3d" && process.env.TRIPO_API_KEY) return "tripo3d";
  if (raw === "meshy" && process.env.MESHY_API_KEY) return "meshy";
  if (raw === "kiri" && process.env.KIRI_API_KEY) return "kiri";
  return "local_gemini";
}

function buildFallbackOutput(
  name: string,
  category: ScanCategory,
  providerUsed: MeshProviderId
): MeshGenerationOutput {
  const cat = CATEGORY_LABELS[category];
  return {
    providerUsed,
    bestImageIndex: 0,
    recommendedParams: {
      depthScaleMm: category === "face" ? 28 : 26,
      smoothingPasses: 2,
      plinthShape: "none",
      plinthHeightMm: 10,
      targetHeightMm: 115,
      meshStyle: "isolated",
      bgThreshold: 0.24,
    },
    aiSummary: `Escaneo de ${cat.label.toLowerCase()} analizado y preparado para impresión 3D con base plana y relieve optimizado.`,
    aiMarketingCopy: {
      headline: name.trim() || `${cat.label} — Edición Estudio`,
      tagline: "Modelo 3D optimizado con IA y listo para imprimir en Bambu Lab",
      description:
        "Pieza generada a partir de tus capturas con ajuste automático de volumen, suavizado de malla y base estable para lograr una primera capa limpia.",
      printTips: [
        "Altura de capa sugerida: 0,16 mm para equilibrar detalle y velocidad.",
        "Usa PLA Mate o PLA Basic con 12 % de relleno gyroid.",
        "Revisa la orientación en Bambu Studio antes de laminar.",
      ],
      materialSuggestion: "PLA Matte Marfil + detalle Naranja Estudio",
    },
  };
}

/**
 * Pluggable 3D generation orchestrator.
 * Currently uses Gemini + local watertight relief/bust reconstruction,
 * with clean extension points for Tripo3D, Meshy, or KIRI Engine.
 */
export async function generateModelWithProvider(
  req: MeshGenerationRequest
): Promise<MeshGenerationOutput> {
  const provider = getActiveMeshProvider();
  const fallback = buildFallbackOutput(req.name, req.category, provider);

  const ai = getGeminiClient();
  if (!ai || req.captures.length === 0) {
    return fallback;
  }

  const sampleCaptures = req.captures.slice(0, 6);
  const imageParts = sampleCaptures
    .map((c) => dataUrlToInlinePart(c.dataUrl))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  if (imageParts.length === 0) {
    return fallback;
  }

  const catInfo = CATEGORY_LABELS[req.category];
  const prompt = `Eres un experto en escaneo 3D e impresión en Bambu Lab.
El usuario quiere crear un modelo 3D imprimible llamado "${req.name}" de categoría "${catInfo.label}".
Te paso ${imageParts.length} capturas (índices 0 a ${imageParts.length - 1}).

Responde ÚNICAMENTE con JSON válido en español de España (sin texto extra) con esta estructura exacta:
{
  "bestImageIndex": 0,
  "recommendedDepthMm": 22,
  "recommendedSmoothing": 2,
  "recommendedPlinth": "none",
  "aiSummary": "Resumen corto de 1-2 frases explicando qué mejoras se han aplicado para imprimir bien.",
  "headline": "Título comercial atractivo corto (máx 6 palabras)",
  "tagline": "Subtítulo corto de catálogo (máx 12 palabras)",
  "description": "Descripción clara de 2 frases para la ficha previa a impresión.",
  "printTips": ["Consejo práctico 1", "Consejo práctico 2", "Consejo práctico 3"],
  "materialSuggestion": "Sugerencia de filamento PLA/PETG y colores"
}
Valores válidos para recommendedPlinth: "none", "circle", "square", "beveled".
recommendedDepthMm debe ser un número entre 14 y 34.
recommendedSmoothing debe ser un entero entre 1 y 4.`;

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_VISION_MODEL,
      contents: [{ role: "user", parts: [...imageParts, { text: prompt }] }],
      config: {
        temperature: 0.4,
        responseMimeType: "application/json",
      },
    });

    const parsed = parseGeminiJson<{
      bestImageIndex?: number;
      recommendedDepthMm?: number;
      recommendedSmoothing?: number;
      recommendedPlinth?: string;
      aiSummary?: string;
      headline?: string;
      tagline?: string;
      description?: string;
      printTips?: string[];
      materialSuggestion?: string;
    }>(response.text || "");

    if (!parsed) return fallback;

    const safeIndex =
      typeof parsed.bestImageIndex === "number" &&
      parsed.bestImageIndex >= 0 &&
      parsed.bestImageIndex < sampleCaptures.length
        ? Math.floor(parsed.bestImageIndex)
        : 0;

    const validPlinths = new Set(["none", "circle", "square", "beveled"]);
    const plinthShape = validPlinths.has(parsed.recommendedPlinth || "")
      ? (parsed.recommendedPlinth as EditorParams["plinthShape"])
      : fallback.recommendedParams.plinthShape;

    return {
      providerUsed: provider,
      bestImageIndex: safeIndex,
      recommendedParams: {
        depthScaleMm: Math.min(34, Math.max(14, Number(parsed.recommendedDepthMm) || 22)),
        smoothingPasses: Math.min(4, Math.max(1, Math.round(Number(parsed.recommendedSmoothing) || 2))),
        plinthShape,
        plinthHeightMm: 10,
        targetHeightMm: 115,
      },
      aiSummary: parsed.aiSummary || fallback.aiSummary,
      aiMarketingCopy: {
        headline: parsed.headline || fallback.aiMarketingCopy.headline,
        tagline: parsed.tagline || fallback.aiMarketingCopy.tagline,
        description: parsed.description || fallback.aiMarketingCopy.description,
        printTips:
          Array.isArray(parsed.printTips) && parsed.printTips.length > 0
            ? parsed.printTips.slice(0, 3)
            : fallback.aiMarketingCopy.printTips,
        materialSuggestion:
          parsed.materialSuggestion || fallback.aiMarketingCopy.materialSuggestion,
      },
    };
  } catch {
    return fallback;
  }
}
