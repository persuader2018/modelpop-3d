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
  totalCaptures?: number;
  targetCaptures?: number;
  ring1Count?: number;
  ring2Count?: number;
  images?: Array<{ dataUrl: string; angleHint?: string }>;
}

function buildFallbackAnalysis(
  category: ScanCategory,
  totalCount: number,
  targetCount: number,
  ring1Count: number,
  ring2Count: number
): ScanAnalysisResult {
  const readyToBuild = totalCount >= Math.max(4, Math.floor(targetCount * 0.5));
  const score =
    totalCount === 0
      ? 0
      : Math.min(98, Math.round((totalCount / targetCount) * 88) + 10);

  const coveredAngles: string[] = [];
  if (ring1Count >= 1) coveredAngles.push(`Nivel medio (${ring1Count} tomas)`);
  if (ring2Count >= 1) coveredAngles.push(`Ángulo elevado 45° (${ring2Count} tomas)`);

  const missingAngles: string[] = [];
  const perRing = CATEGORY_LABELS[category].ringSectors;
  if (ring1Count < perRing) {
    missingAngles.push(`${perRing - ring1Count} tomas del giro principal`);
  }
  if (ring2Count < perRing) {
    missingAngles.push(`${perRing - ring2Count} tomas desde arriba (45°)`);
  }

  return {
    readyToBuild,
    score,
    coveredAngles,
    missingAngles,
    guidanceMessage:
      totalCount === 0
        ? "Activa la cámara y completa los sectores del anillo naranja girando despacio."
        : totalCount >= targetCount
        ? "¡Cobertura 360° completa! Ya tienes tomas suficientes y bien repartidas para crear el modelo 3D."
        : readyToBuild
        ? `Llevas ${totalCount} de ${targetCount} tomas. Ya puedes crear el modelo, o completar el anillo superior para máxima precisión.`
        : `Llevas ${totalCount} de ${targetCount} tomas. Haz al menos ${Math.max(
            4,
            Math.floor(targetCount * 0.5)
          )} tomas cubriendo frente, lados y ángulo superior.`,
    tips: [
      "Mantén siempre la misma distancia y evita mover el móvil rápido.",
      "Procura que el rostro u objeto quede dentro de la silueta guía.",
    ],
    source: "fallback",
  };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as AnalyzeRequestBody;
    const category: ScanCategory =
      body.category && body.category in CATEGORY_LABELS ? body.category : "object";
    const images = Array.isArray(body.images) ? body.images.slice(0, 8) : [];
    const targetCaptures = Math.max(
      8,
      Math.min(24, Number(body.targetCaptures) || CATEGORY_LABELS[category].recommendedShots)
    );
    const totalCaptures = Number(body.totalCaptures) || images.length;
    const ring1Count = Number(body.ring1Count) || Math.min(totalCaptures, targetCaptures / 2);
    const ring2Count = Number(body.ring2Count) || Math.max(0, totalCaptures - ring1Count);

    if (images.length === 0) {
      return NextResponse.json(
        buildFallbackAnalysis(category, 0, targetCaptures, 0, 0)
      );
    }

    const ai = getGeminiClient();
    if (!ai) {
      return NextResponse.json(
        buildFallbackAnalysis(category, totalCaptures, targetCaptures, ring1Count, ring2Count)
      );
    }

    const parts = images
      .map((img) => dataUrlToInlinePart(img.dataUrl))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));

    if (parts.length === 0) {
      return NextResponse.json(
        buildFallbackAnalysis(category, totalCaptures, targetCaptures, ring1Count, ring2Count)
      );
    }

    const catInfo = CATEGORY_LABELS[category];
    const prompt = `Eres el guía experto de escaneo 3D de ModelPop 3D. Habla en español de España, claro y directo, sin tecnicismos.
Categoría: ${catInfo.label} (${catInfo.subtitle}).
El usuario ha tomado ${totalCaptures} capturas de un objetivo recomendado de ${targetCaptures} (Nivel 1 altura media: ${ring1Count}, Nivel 2 picado 45°: ${ring2Count}).
Te muestro ${parts.length} muestras representativas.

Evalúa iluminación, nitidez, encuadre y cobertura 360° en 2 alturas.
Devuelve ÚNICAMENTE JSON válido:
{
  "readyToBuild": true,
  "score": 85,
  "coveredAngles": ["Frente y laterales (Nivel 1)", "Vista superior (Nivel 2)"],
  "missingAngles": ["Parte trasera izquierda"],
  "guidanceMessage": "Instrucción concreta de 1-2 frases diciendo si ya está perfecto para construir o qué ángulo exacto le falta fotografiar.",
  "tips": ["Consejo práctico 1", "Consejo práctico 2"]
}
Reglas:
- Si hay menos de 4 tomas o están muy borrosas/oscuras, pon readyToBuild: false.
- Si hay buena nitidez y cobertura suficiente, pon readyToBuild: true indicando en missingAngles si le vendría bien rematar el anillo superior o trasero.`;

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
      return NextResponse.json(
        buildFallbackAnalysis(category, totalCaptures, targetCaptures, ring1Count, ring2Count)
      );
    }

    return NextResponse.json({
      readyToBuild: Boolean(parsed.readyToBuild),
      score: Math.min(100, Math.max(10, Number(parsed.score) || 70)),
      coveredAngles: Array.isArray(parsed.coveredAngles) ? parsed.coveredAngles : [],
      missingAngles: Array.isArray(parsed.missingAngles) ? parsed.missingAngles : [],
      guidanceMessage: parsed.guidanceMessage,
      tips: Array.isArray(parsed.tips) ? parsed.tips.slice(0, 3) : [],
      source: "gemini",
    } satisfies ScanAnalysisResult);
  } catch {
    return NextResponse.json(buildFallbackAnalysis("object", 4, 16, 4, 0));
  }
}
