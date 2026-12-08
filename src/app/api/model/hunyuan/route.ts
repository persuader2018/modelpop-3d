import { NextResponse } from "next/server";
import { Client, handle_file } from "@gradio/client";
import { generateModelWithProvider } from "@/lib/providers/meshProvider";
import { translateProviderError } from "@/lib/providers/pro3d";
import { CATEGORY_LABELS, type ScanCategory } from "@/types/project";

export const maxDuration = 60;

interface HunyuanRequest {
  imageDataUrl?: string;
  name?: string;
  category?: ScanCategory;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Formato de imagen no válido");
  }
  const buffer = Buffer.from(match[2], "base64");
  return new Blob([buffer], { type: match[1] });
}

function extractGlbUrlFromGradioData(data: unknown): string {
  if (!Array.isArray(data)) return "";
  for (const item of data) {
    if (typeof item === "string" && item.startsWith("http") && item.includes(".glb")) {
      return item;
    }
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      if (typeof rec.url === "string" && rec.url.startsWith("http")) {
        return rec.url;
      }
      if (rec.value && typeof rec.value === "object") {
        const val = rec.value as Record<string, unknown>;
        if (typeof val.url === "string" && val.url.startsWith("http")) {
          return val.url;
        }
      }
    }
  }
  return "";
}

/**
 * Runs free 360° reconstruction on Tencent's Hunyuan3D-2 Hugging Face Space.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as HunyuanRequest;
    const imageDataUrl = body.imageDataUrl || "";
    const category: ScanCategory =
      body.category && body.category in CATEGORY_LABELS ? body.category : "object";
    const name = (body.name || "Mi Escaneo 3D").slice(0, 80);

    if (!imageDataUrl) {
      return NextResponse.json(
        { error: "Falta la imagen frontal para generar el modelo 3D." },
        { status: 400 }
      );
    }

    const imageBlob = dataUrlToBlob(imageDataUrl);
    const hfToken = process.env.HF_TOKEN?.trim() as `hf_${string}` | undefined;

    const clientPromise = Client.connect(
      "tencent/Hunyuan3D-2",
      hfToken ? { token: hfToken } : undefined
    );

    const geminiMetaPromise = generateModelWithProvider({
      name,
      category,
      captures: [
        {
          id: "slot-front-0",
          dataUrl: imageDataUrl,
          source: "photo",
          angleHint: "Frontal",
          createdAt: Date.now(),
        },
      ],
    });

    const client = await clientPromise;
    let result: { data?: unknown } | null = null;

    try {
      result = (await client.predict("/shape_generation", {
        image: handle_file(imageBlob),
        steps: 25,
        guidance_scale: 5.5,
        seed: 42,
        octree_resolution: 256,
        check_box_rembg: true,
      })) as { data?: unknown };
    } catch {
      // Fallback to /generation_all if the Space exposes the combined endpoint
      result = (await client.predict("/generation_all", {
        image: handle_file(imageBlob),
        steps: 25,
        guidance_scale: 5.5,
        seed: 42,
        octree_resolution: 256,
        check_box_rembg: true,
      })) as { data?: unknown };
    }

    const modelUrl = extractGlbUrlFromGradioData(result?.data);
    if (!modelUrl) {
      throw new Error("Hunyuan3D-2 no devolvió ningún archivo .glb descargable.");
    }

    const geminiMeta = await geminiMetaPromise;

    return NextResponse.json({
      provider: "hunyuan_hf",
      status: "succeeded",
      modelUrl,
      aiSummary:
        "Modelo 3D de 360° generado gratis con Hunyuan3D-2 (Hugging Face).",
      aiMarketingCopy: geminiMeta.aiMarketingCopy,
      recommendedParams: geminiMeta.recommendedParams,
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err || "");
    return NextResponse.json(
      { error: translateProviderError("hunyuan_hf", raw) },
      { status: 502 }
    );
  }
}
