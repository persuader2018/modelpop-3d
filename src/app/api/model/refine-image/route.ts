import { NextResponse } from "next/server";
import {
  GEMINI_IMAGE_MODEL,
  dataUrlToInlinePart,
  getGeminiClient,
} from "@/lib/gemini";

export const maxDuration = 45;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      imageDataUrl?: string;
      instruction?: string;
      name?: string;
      category?: string;
    };

    if (!body.imageDataUrl) {
      return NextResponse.json(
        { error: "Falta la imagen de referencia del modelo." },
        { status: 400 }
      );
    }

    const imagePart = dataUrlToInlinePart(body.imageDataUrl);
    if (!imagePart) {
      return NextResponse.json(
        { error: "Formato de imagen no válido." },
        { status: 400 }
      );
    }

    const ai = getGeminiClient();
    if (!ai) {
      return NextResponse.json(
        { error: "No se encontró GEMINI_API_KEY configurada." },
        { status: 503 }
      );
    }

    const instruction = (body.instruction || "").trim() ||
      "Corrige imperfecciones, limpia los bordes, suaviza la superficie y elimina artefactos o defectos visibles.";

    const prompt = [
      "Edita esta fotografía de estudio para mejorar un modelo 3D imprimible.",
      `Pieza: "${body.name || "Modelo"}" (categoría: ${body.category || "objeto"}).`,
      `Instrucción de mejora solicitada por el usuario: "${instruction}".`,
      "Reglas estrictas:",
      "1. Mantén el sujeto completo, centrado y con sus proporciones reales.",
      "2. Corrige fallos de captura, bordes mordidos, manchas, ruido, imperfecciones o zonas incompletas siguiendo exactamente la instrucción.",
      "3. Coloca el objeto completamente aislado sobre un fondo blanco puro uniforme (#FFFFFF), sin sombras en el suelo, sin soportes ni objetos extra.",
      "4. Iluminación limpia de estudio para reconstrucción 3D nítida.",
    ].join("\n");

    const response = await ai.models.generateContent({
      model: GEMINI_IMAGE_MODEL,
      contents: [
        {
          role: "user",
          parts: [imagePart, { text: prompt }],
        },
      ],
      config: {
        responseModalities: ["IMAGE", "TEXT"],
      },
    });

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      if (part.inlineData?.data) {
        const mimeType = part.inlineData.mimeType || "image/png";
        return NextResponse.json({
          refinedImageDataUrl: `data:${mimeType};base64,${part.inlineData.data}`,
          wasRefined: true,
        });
      }
    }

    return NextResponse.json(
      { error: "Gemini no devolvió una imagen perfeccionada." },
      { status: 502 }
    );
  } catch (err) {
    console.error("refine-image error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "No se pudo perfeccionar la imagen con Gemini.",
      },
      { status: 500 }
    );
  }
}
