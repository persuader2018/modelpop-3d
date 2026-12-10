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

type RemoteEngine = Exclude<Pro3DProvider, "local_gemini">;

const ENGINE_NAMES: Record<Pro3DProvider, string> = {
  sf3d: "Stable Fast 3D (SF3D)",
  hi3dgen: "Hi3DGen",
  hunyuan_mv: "Hunyuan3D-2 Multivista",
  trellis2: "TRELLIS.2",
  trellis_mv: "TRELLIS Multivista",
  local_gemini: "Gemini Estudio",
};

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
      if (
        rec.url.includes(".glb") ||
        rec.orig_name === "white_mesh.glb" ||
        String(rec.orig_name || "").endsWith(".glb")
      ) {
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

function isQuotaOrBusyError(raw: string): boolean {
  const lower = raw.toLowerCase();
  return (
    lower.includes("exceeded your zerogpu") ||
    lower.includes("quota") ||
    lower.includes("no gpu was available") ||
    lower.includes("queue") ||
    lower.includes("too many requests") ||
    lower.includes("429")
  );
}

function collectHfTokens(headerToken: string | null): Array<`hf_${string}`> {
  const rawList: string[] = [];
  if (headerToken) rawList.push(headerToken);
  if (process.env.HF_TOKENS) {
    rawList.push(...process.env.HF_TOKENS.split(/[\s,;]+/));
  }
  for (const k of [
    process.env.HF_TOKEN,
    process.env.HF_TOKEN_2,
    process.env.HF_TOKEN_3,
  ]) {
    if (k) rawList.push(k);
  }

  const seen = new Set<string>();
  const valid: Array<`hf_${string}`> = [];
  for (const item of rawList) {
    const clean = item.trim().replace(/^["']|["']$/g, "");
    if (clean.startsWith("hf_") && clean.length > 8 && !seen.has(clean)) {
      seen.add(clean);
      valid.push(clean as `hf_${string}`);
    }
  }
  return valid;
}

function friendlyGradioError(
  engineName: string,
  raw: string,
  hasToken: boolean
): string {
  const clean = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const lower = clean.toLowerCase();

  if (lower.includes("exceeded your zerogpu") || lower.includes("quota")) {
    if (hasToken) {
      return `Tu cuenta gratuita de Hugging Face ha agotado por hoy su cuota diaria de GPU en ${engineName}. Puedes usar al instante Gemini Estudio abajo (sin límite diario), pegar otro token de Hugging Face en el campo opcional de la pantalla de escaneo o esperar a que se renueve la cuota diaria.`;
    }
    return `${engineName} ha alcanzado el límite gratuito sin cuenta de Hugging Face en este momento. Puedes usar al instante Gemini Estudio abajo o añadir un HF_TOKEN gratuito.`;
  }
  if (lower.includes("no gpu was available") || lower.includes("queue")) {
    return `Las GPUs gratuitas de ${engineName} están saturadas ahora mismo. Prueba otro motor abajo (como Gemini Estudio) sin perder tus fotos.`;
  }
  return `${engineName} no pudo completar la pieza ahora mismo (${clean.slice(0, 120)}). Prueba otro motor abajo sin perder tus fotos.`;
}

async function runGradioEngine(
  targetEngine: RemoteEngine,
  frontBlob: Blob,
  imageList: string[],
  views: Partial<Record<ViewSlotKey, string>>,
  token?: `hf_${string}`
): Promise<{ modelUrl: string; summaryText: string }> {
  const connectOpts = token ? { token } : undefined;
  let modelUrl = "";
  let summaryText = "";

  if (targetEngine === "sf3d") {
    const client = await Client.connect("stabilityai/stable-fast-3d", connectOpts);
    const res = (await client.predict("/run_button", {
      input_image: handle_file(frontBlob),
      foreground_ratio: 0.85,
      remesh_option: "None",
      vertex_count: -1,
      texture_size: 1024,
    })) as { data: unknown[] };
    modelUrl = findGlbUrl(res.data[1]) || findGlbUrl(res.data);
    summaryText = "Modelo 3D rápido generado gratis con Stable Fast 3D (SF3D).";
  } else if (targetEngine === "hi3dgen") {
    const client = await Client.connect("Stable-X/Hi3DGen", connectOpts);
    const pre = (await client.predict("/preprocess_image", {
      image: handle_file(frontBlob),
    })) as { data: unknown[] };
    const res = (await client.predict("/generate_3d", {
      image: pre.data[0],
      seed: 0,
      ss_guidance_strength: 3,
      ss_sampling_steps: 14,
      slat_guidance_strength: 3,
      slat_sampling_steps: 8,
    })) as { data: unknown[] };
    modelUrl =
      findGlbUrl(res.data[2]) || findGlbUrl(res.data[3]) || findGlbUrl(res.data);
    summaryText = "Modelo 3D de alta definición generado gratis con Hi3DGen.";
  } else if (targetEngine === "hunyuan_mv") {
    const client = await Client.connect("tencent/Hunyuan3D-2mv", connectOpts);
    const res = (await client.predict("/shape_generation", {
      caption: "",
      image: null,
      mv_image_front: handle_file(frontBlob),
      mv_image_back: views.back ? handle_file(dataUrlToBlob(views.back)) : null,
      mv_image_left: views.left ? handle_file(dataUrlToBlob(views.left)) : null,
      mv_image_right: views.right ? handle_file(dataUrlToBlob(views.right)) : null,
      steps: 16,
      guidance_scale: 5.5,
      seed: 42,
      octree_resolution: 192,
      check_box_rembg: true,
      num_chunks: 8000,
      randomize_seed: false,
    })) as { data: unknown[] };
    modelUrl = findGlbUrl(res.data);
    const usedViews = [views.front, views.left, views.right, views.back].filter(
      Boolean
    ).length;
    summaryText = `Modelo 360° generado gratis con Hunyuan3D-2 Multivista (${usedViews} ${usedViews === 1 ? "vista" : "vistas"}).`;
  } else if (targetEngine === "trellis2") {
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
  } else if (targetEngine === "trellis_mv") {
    const client = await Client.connect("trellis-community/TRELLIS", connectOpts);
    await client.predict("/start_session", {});
    const allBlobs = imageList.slice(0, 6).map(dataUrlToBlob);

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
    modelUrl =
      findGlbUrl(res.data[2]) || findGlbUrl(res.data[1]) || findGlbUrl(res.data);
    summaryText = `Modelo 360° generado gratis con TRELLIS Multivista (${allBlobs.length} fotos).`;
  }

  if (!modelUrl) {
    throw new Error("El servidor no devolvió ningún archivo .glb descargable.");
  }

  return { modelUrl, summaryText };
}

/**
 * Unified free-only 3D reconstruction endpoint supporting:
 * - sf3d (stabilityai/stable-fast-3d, 1 photo, ultra-low ZeroGPU quota)
 * - hi3dgen (Stable-X/Hi3DGen, 1 photo, optimized steps)
 * - hunyuan_mv (tencent/Hunyuan3D-2mv, 1-4 views)
 * - trellis2 (microsoft/TRELLIS.2, 1 photo)
 * - trellis_mv (trellis-community/TRELLIS, 1-6 photos)
 * - local_gemini (instant Gemini + local isolated mesh, unlimited)
 */
export async function POST(request: Request) {
  let engine: Pro3DProvider = "sf3d";
  let hasAnyToken = false;

  try {
    const body = (await request.json()) as Free3DRequestBody;
    engine = body.engine || "sf3d";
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

    const captures: CapturedMedia[] = (
      imageList.length > 0 ? imageList : [frontDataUrl]
    ).map((dataUrl, i) => ({
      id: `cap-${i}`,
      dataUrl,
      source: "photo",
      angleHint: `Vista ${i + 1}`,
      createdAt: i,
    }));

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

    const tokens = collectHfTokens(request.headers.get("x-hf-token"));
    hasAnyToken = tokens.length > 0;
    const tokenAttempts: Array<`hf_${string}` | undefined> =
      tokens.length > 0 ? tokens : [undefined];

    const frontBlob = dataUrlToBlob(frontDataUrl);
    const normalizedImages = imageList.length > 0 ? imageList : [frontDataUrl];

    const engineQueue: RemoteEngine[] =
      engine === "sf3d" ? ["sf3d", "hi3dgen"] : [engine, "sf3d"];

    let lastError: unknown = null;
    for (const candidateEngine of engineQueue) {
      for (const tok of tokenAttempts) {
        try {
          const { modelUrl, summaryText } = await runGradioEngine(
            candidateEngine,
            frontBlob,
            normalizedImages,
            views,
            tok
          );
          const geminiMeta = await geminiMetaPromise;
          return NextResponse.json({
            provider: candidateEngine,
            usedFallbackEngine: candidateEngine !== engine,
            status: "succeeded",
            modelUrl,
            aiSummary:
              candidateEngine !== engine
                ? `${summaryText} (Respaldo automático tras límite en ${ENGINE_NAMES[engine]}).`
                : summaryText,
            aiMarketingCopy: geminiMeta.aiMarketingCopy,
            recommendedParams: geminiMeta.recommendedParams,
          });
        } catch (err) {
          lastError = err;
          const msg = err instanceof Error ? err.message : String(err || "");
          if (!isQuotaOrBusyError(msg) && candidateEngine === engine) {
            break;
          }
        }
      }
    }

    throw lastError ?? new Error("No se pudo conectar con el servidor 3D gratuito.");
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err || "");
    return NextResponse.json(
      { error: friendlyGradioError(ENGINE_NAMES[engine] || "El motor 3D", raw, hasAnyToken) },
      { status: 502 }
    );
  }
}
