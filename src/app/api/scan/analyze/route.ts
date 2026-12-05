import { NextResponse } from "next/server";
import {
  dataUrlToInlinePart,
  GEMINI_VISION_MODEL,
  getGeminiClient,
  parseGeminiJson,
} from "@/lib/gemini";
import {
  CATEGORY_LABELS,
  type ScanAnalysisResult,
  type ScanCategory,
} from "@/types/project";

interface AnalyzeRequestBody {
  category?: ScanCategory;
  images?: Array<{ dataUrl: string; angleHint?: string }>;
}

function buildFallbackAnalysis(
  category: ScanCategory,
  count: number
): ScanAnalysisResult {
  const recommended = CATEGORY_LABELS[category].recommendedShots;
  const readyToBuild = count >= 2;
  const score = Math.min(96, Math.round((count / recommended) * 85) + 10);
  const coveredAngles =
    count >= 4
      ? ["Frontal", "Perfil izquierdo", "Perfil derecho", "Detalle"]
      : count >= 2
      ? ["Frontal", "Ángulo lateral"]
      : ["Toma inicial"];
  const missingAngles =
    count >= recommended
      ? []
      : count === 0
      ? ["Frontal", "Perfil izquierdo", "Perfil derecho"]
      : ["Perfil contrario o vista superior"];

  return {
    readyToBuild,
    score: count === 0 ? 0 : score,
    coveredAngles,
    missingAngles,
    guidanceMessage:
      count === 0
        ? "Haz al menos 2 fotos o un vídeo corto girando alrededor del sujeto."
        : readyToBuild
        ? "Tienes suficientes capturas para construir un buen modelo 3D. Si quieres aún más detalle, añade otro ángulo lateral."
        : "Buena primera toma. Añade al menos 1 o 2 ángulos laterales más para evitar zonas planas.",
    tips: [
      "Mantén una luz suave y uniforme sin sombras muy duras.",
      "Evita mover la cámara demasiado rápido al grabar vídeo.",
    ],
    source: "fallback",
  };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as AnalyzeRequestBody;
    const category: ScanCategory =
      body.category && body.category in CATEGORY_LABELS ? body.category : "object";
    const images = Array.isArray(body.images) ? body.images.slice(0, 6) : [];

    if (images.length === 0) {
      return NextResponse.json(buildFallbackAnalysis(category, 0));
    }

    const ai = getGeminiClient();
    if (!ai) {
      return NextResponse.json(buildFallbackAnalysis(category, images.length));
    }

    const parts = images
      .map((img) => dataUrlToInlinePart(img.dataUrl))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));

    if (parts.length === 0) {
      return NextResponse.json(buildFallbackAnalysis(category, images.length));
    }

    const catInfo = CATEGORY_LABELS[category];
    const prompt = `Eres el asistente de escaneo 3D de ModelPop 3D. Habla siempre en español de España, claro, cercano y sin tecnicismos.
Categoría elegida: ${catInfo.label} (${catInfo.subtitle}).
El usuario ha capturado ${parts.length} imágenes hasta ahora.

Evalúa nitidez, iluminación, encuadre y qué ángulos cubren (Frontal, Lateral izquierdo, Lateral derecho, Trasera/Superior).
Devuelve ÚNICAMENTE un JSON válido con esta forma:
{
  "readyToBuild": true,
  "score": 82,
  "coveredAngles": ["Frontal", "Lateral izquierdo"],
  "missingAngles": ["Lateral derecho"],
  "guidanceMessage": "Mensaje claro diciendo si ya vale o qué foto/vídeo extra debe hacer ahora mismo.",
  "tips": ["Consejo breve 1", "Consejo breve 2"]
}
Reglas:
- Si solo hay 1 imagen o falta iluminación/nitidez grave, pon readyToBuild: false y pídele claramente qué toma hacer.
- Si hay 2 o más imágenes utilizables, puedes poner readyToBuild: true pero indicando en missingAngles si conviene añadir algún perfil más para mejor calidad.`;

    const response = await ai.models.generateContent({
      model: GEMINI_VISION_MODEL,
      contents: [{ role: "user", parts: [...parts, { text: prompt }] }],
      config: {
        temperature: 0.25,
        responseMimeType: "application/json",
      },
    });

    const parsed = parseGeminiJson<ScanAnalysisResult>(response.text || "");
    if (!parsed || typeof parsed.guidanceMessage !== "string") {
      return NextResponse.json(buildFallbackAnalysis(category, images.length));
    }

    return NextResponse.json({
      readyToBuild: Boolean(parsed.readyToBuild),
      score: Math.min(100, Math.max(10, Number(parsed.score) || 65)),
      coveredAngles: Array.isArray(parsed.coveredAngles) ? parsed.coveredAngles : [],
      missingAngles: Array.isArray(parsed.missingAngles) ? parsed.missingAngles : [],
      guidanceMessage: parsed.guidanceMessage,
      tips: Array.isArray(parsed.tips) ? parsed.tips.slice(0, 3) : [],
      source: "gemini",
    } satisfies ScanAnalysisResult);
  } catch {
    return NextResponse.json(buildFallbackAnalysis("object", 2));
  }
}
