import { NextResponse } from "next/server";
import { dataUrlToInlinePart, getGeminiClient } from "@/lib/gemini";
import { CATEGORY_LABELS, type ScanCategory } from "@/types/project";

export const maxDuration = 45;

interface CleanImageRequest {
  imageDataUrl?: string;
  category?: ScanCategory;
}

const GEMINI_IMAGE_EDIT_MODEL = "gemini-2.5-flash-image";

/**
 * Uses Gemini image generation to isolate the scanned subject onto a pure white
 * studio background with even soft lighting before sending it to 3D engines.
 * Always falls back gracefully to the original image so scanning never blocks.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as CleanImageRequest;
    const imageDataUrl = body.imageDataUrl || "";
    const category: ScanCategory =
      body.category && body.category in CATEGORY_LABELS ? body.category : "object";

    if (!imageDataUrl) {
      return NextResponse.json({ cleanedImageDataUrl: "", wasCleaned: false });
    }

    const ai = getGeminiClient();
    const inlinePart = dataUrlToInlinePart(imageDataUrl);
    if (!ai || !inlinePart) {
      return NextResponse.json({
        cleanedImageDataUrl: imageDataUrl,
        wasCleaned: false,
      });
    }

    const catLabel = CATEGORY_LABELS[category].label;
    const prompt = `Isolate the main subject (${catLabel}) from this photo onto a solid pure white (#FFFFFF) studio background.
Keep the exact shape, proportions, pose, fingers, facial features, and natural colors of the subject unchanged.
Remove all background clutter, tables, walls, and harsh cast shadows, replacing them with clean even studio lighting ready for 3D reconstruction.`;

    const response = await ai.models.generateContent({
      model: GEMINI_IMAGE_EDIT_MODEL,
      contents: [{ role: "user", parts: [inlinePart, { text: prompt }] }],
      config: {
        responseModalities: ["IMAGE", "TEXT"],
      },
    });

    const candidates = response.candidates || [];
    for (const candidate of candidates) {
      const parts = candidate.content?.parts || [];
      for (const part of parts) {
        if (part.inlineData?.data && part.inlineData?.mimeType) {
          const cleaned = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
          return NextResponse.json({
            cleanedImageDataUrl: cleaned,
            wasCleaned: true,
          });
        }
      }
    }

    return NextResponse.json({
      cleanedImageDataUrl: imageDataUrl,
      wasCleaned: false,
    });
  } catch {
    // Graceful fallback: never block 3D generation if image cleanup fails
    return NextResponse.json({
      cleanedImageDataUrl: "",
      wasCleaned: false,
    });
  }
}
