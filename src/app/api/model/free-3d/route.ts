import { NextResponse } from "next/server";
import { Client, handle_file } from "@gradio/client";
import { generateModelWithProvider } from "@/lib/providers/meshProvider";
import {
  CATEGORY_LABELS,
  type CapturedMedia,
  type Pro3DProvider,
  type ScanCategory,
  type ViewSlotKey,
} from "@/types/project";

export const maxDuration = 60;

interface Free3DRequestBody {
  engine?: Pro3DProvider;
  images?: string[];
  views?: Partial<Record<ViewSlotKey, string>>;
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

function findGlbUrl(node: unknown): string {
  if (!node) return "";
  if (typeof node === "string") {
    if (node.startsWith("http") && (node.includes(".glb") || node.includes("/file="))) {
      return node;
    }
    return "";
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findGlbUrl(item);
      if (found) return found;
    }
    return "";
  }
  if (typeof node === "object") {
    const rec = node as Record<string, unknown>;
    if (typeof rec.url === "string" && rec.url.startsWith("http")) {
      if (rec.url.includes(".glb") || rec.orig_name === "white_mesh.glb" || String(rec.orig_name || "").endsWith(".glb")) {
        return rec.url;
      }
    }
    for (const val of Object.values(rec)) {
      const found = findGlbUrl(val);
      if (found) return found;
    }
  }
  return "";
}

function friendlyGradioError(engineName: string, raw: string): string {
  const clean = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const lower = clean.toLowerCase();

  if (lower.includes("exceeded your zerogpu") || lower.includes("quota")) {
    return `${engineName} ha alcanzado el límite gratuito sin cuenta de Hugging Face en este momento. Puedes probar al instante con otro motor gratuito abajo (como Gemini Estudio), o añadir un HF_TOKEN gratuito en Vercel para tener mucha más cuota.`;
  }
  if (lower.includes("no gpu was available") || lower.includes("queue")) {
    return `Las GPUs gratuitas de ${engineName} están ocupadas ahora mismo. Pulsa otro motor gratuito abajo para intentarlo al instante sin perder tus fotos.`;
  }
  return `${engineName} no pudo completar la pieza ahora mismo (${clean.slice(0, 120)}). Prueba otro motor abajo sin perder tus fotos.`;
}

/**
 * Unified free-only 3D reconstruction endpoint supporting:
 * - hi3dgen (Stable-X/Hi3DGen, 1 photo)
 * - hunyuan_mv (tencent/Hunyuan3D-2mv, 1-4 views)
 * - trellis2 (microsoft/TRELLIS.2, 1 photo)
 * - trellis_mv (trellis-community/TRELLIS, 1-6 photos)
 * - local_gemini (instant Gemini + local isolated mesh)
 */
export async function POST(request: Request) {
  let engine: Pro3DProvider = "hi3dgen";
  try {
    const body = (await request.json()) as Free3DRequestBody;
    engine = body.engine || "hi3dgen";
    const category: ScanCategory =
      body.category && body.category in CATEGORY_LABELS ? body.category : "object";
    const name = (body.name || "Mi Escaneo 3D").slice(0, 80);

    const views = body.views || {};
    const imageList = Array.isArray(body.images)
      ? body.images.filter((s) => typeof s === "string" && s.startsWith("data:image"))
      : [];

    const frontDataUrl = views.front || imageList[0] || "";
    if (!frontDataUrl) {
      return NextResponse.json(
        { error: "Falta al menos una foto para crear el modelo 3D." },
        { status: 400 }
      );
    }

    const captures: CapturedMedia[] = (imageList.length > 0 ? imageList : [frontDataUrl]).map(
      (dataUrl, i) => ({
        id: `cap-${i}`,
        dataUrl,
        source: "photo",
        angleHint: `Vista ${i + 1}`,
        createdAt: i,
      })
    );

    const geminiMetaPromise = generateModelWithProvider({
      name,
      category,
      captures: captures.slice(0, 4),
    });

    if (engine === "local_gemini") {
      const geminiMeta = await geminiMetaPromise;
      return NextResponse.json({
        provider: "local_gemini",
        status: "local",
        aiSummary: geminiMeta.aiSummary,
        aiMarketingCopy: geminiMeta.aiMarketingCopy,
        recommendedParams: geminiMeta.recommendedParams,
      });
    }

    const hfToken = process.env.HF_TOKEN?.trim() as `hf_${string}` | undefined;
    const connectOpts = hfToken ? { token: hfToken } : undefined;
    const frontBlob = dataUrlToBlob(frontDataUrl);

    let modelUrl = "";
    let summaryText = "";

    if (engine === "hi3dgen") {
      const client = await Client.connect("Stable-X/Hi3DGen", connectOpts);
      const pre = (await client.predict("/preprocess_image", {
        image: handle_file(frontBlob),
      })) as { data: unknown[] };
      const res = (await client.predict("/generate_3d", {
        image: pre.data[0],
        seed: 0,
        ss_guidance_strength: 3,
        ss_sampling_steps: 25,
        slat_guidance_strength: 3,
        slat_sampling_steps: 10,
      })) as { data: unknown[] };
      modelUrl = findGlbUrl(res.data[2]) || findGlbUrl(res.data[3]) || findGlbUrl(res.data);
      summaryText = "Modelo 3D de alta definición generado gratis con Hi3DGen.";
    } else if (engine === "hunyuan_mv") {
      const client = await Client.connect("tencent/Hunyuan3D-2mv", connectOpts);
      const res = (await client.predict("/shape_generation", {
        caption: "",
        image: null,
        mv_image_front: handle_file(frontBlob),
        mv_image_back: views.back ? handle_file(dataUrlToBlob(views.back)) : null,
        mv_image_left: views.left ? handle_file(dataUrlToBlob(views.left)) : null,
        mv_image_right: views.right ? handle_file(dataUrlToBlob(views.right)) : null,
        steps: 20,
        guidance_scale: 5.5,
        seed: 42,
        octree_resolution: 192,
        check_box_rembg: true,
        num_chunks: 8000,
        randomize_seed: false,
      })) as { data: unknown[] };
      modelUrl = findGlbUrl(res.data);
      const usedViews = [views.front, views.left, views.right, views.back].filter(Boolean).length;
      summaryText = `Modelo 360° generado gratis con Hunyuan3D-2 Multivista (${usedViews} ${usedViews === 1 ? "vista" : "vistas"}).`;
    } else if (engine === "trellis2") {
      const client = await Client.connect("microsoft/TRELLIS.2", connectOpts);
      await client.predict("/start_session", {});
      const pre = (await client.predict("/preprocess_image", {
        input: handle_file(frontBlob),
      })) as { data: unknown[] };
      const res = (await client.predict("/generate_glb", {
        image: pre.data[0],
        seed: 0,
        resolution: "512",
        ss_guidance_strength: 7.5,
        ss_guidance_rescale: 0.7,
        ss_sampling_steps: 12,
        ss_rescale_t: 5.0,
        shape_slat_guidance_strength: 7.5,
        shape_slat_guidance_rescale: 0.5,
        shape_slat_sampling_steps: 12,
        shape_slat_rescale_t: 3.0,
        tex_slat_guidance_strength: 1.0,
        tex_slat_guidance_rescale: 0.0,
        tex_slat_sampling_steps: 12,
        tex_slat_rescale_t: 3.0,
        decimation_target: 50000,
        texture_size: 1024,
      })) as { data: unknown[] };
      modelUrl = findGlbUrl(res.data);
      summaryText = "Modelo 360° generado gratis con Microsoft TRELLIS.2.";
    } else if (engine === "trellis_mv") {
      const client = await Client.connect("trellis-community/TRELLIS", connectOpts);
      await client.predict("/start_session", {});
      const allBlobs = (imageList.length > 0 ? imageList : [frontDataUrl])
        .slice(0, 6)
        .map(dataUrlToBlob);

      let res: { data: unknown[] };
      if (allBlobs.length === 1) {
        const pre = (await client.predict("/preprocess_image", {
          image: handle_file(allBlobs[0]),
        })) as { data: unknown[] };
        res = (await client.predict("/generate_and_extract_glb", {
          image: pre.data[0],
          multiimages: [],
          seed: 0,
          ss_guidance_strength: 7.5,
          ss_sampling_steps: 12,
          slat_guidance_strength: 3.0,
          slat_sampling_steps: 12,
          multiimage_algo: "stochastic",
          mesh_simplify: 0.95,
          texture_size: 512,
        })) as { data: unknown[] };
      } else {
        const pre = (await client.predict("/preprocess_images", {
          images: allBlobs.map((b) => ({ image: handle_file(b), caption: null })),
        })) as { data: unknown[] };
        res = (await client.predict("/generate_and_extract_glb", {
          image: null,
          multiimages: pre.data[0],
          seed: 0,
          ss_guidance_strength: 7.5,
          ss_sampling_steps: 12,
          slat_guidance_strength: 3.0,
          slat_sampling_steps: 12,
          multiimage_algo: "stochastic",
          mesh_simplify: 0.95,
          texture_size: 512,
        })) as { data: unknown[] };
      }
      modelUrl = findGlbUrl(res.data[2]) || findGlbUrl(res.data[1]) || findGlbUrl(res.data);
      summaryText = `Modelo 360° generado gratis con TRELLIS Multivista (${allBlobs.length} fotos).`;
    }

    if (!modelUrl) {
      throw new Error("El servidor no devolvió ningún archivo .glb descargable.");
    }

    const geminiMeta = await geminiMetaPromise;
    return NextResponse.json({
      provider: engine,
      status: "succeeded",
      modelUrl,
      aiSummary: summaryText,
      aiMarketingCopy: geminiMeta.aiMarketingCopy,
      recommendedParams: geminiMeta.recommendedParams,
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err || "");
    const names: Record<Pro3DProvider, string> = {
      hi3dgen: "Hi3DGen",
      hunyuan_mv: "Hunyuan3D-2 Multivista",
      trellis2: "TRELLIS.2",
      trellis_mv: "TRELLIS Multivista",
      local_gemini: "Gemini Estudio",
    };
    return NextResponse.json(
      { error: friendlyGradioError(names[engine] || "El motor 3D", raw) },
      { status: 502 }
    );
  }
}
