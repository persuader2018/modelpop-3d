import type { Pro3DProvider, ViewSlotKey } from "@/types/project";

export type MultiViewImages = Partial<Record<ViewSlotKey, string>>;

export interface Pro3DTaskStartResult {
  provider: Pro3DProvider;
  taskId?: string;
  mode?: "single" | "multiview";
}

export interface Pro3DTaskStatusResult {
  provider: Pro3DProvider;
  status: "processing" | "succeeded" | "failed";
  progress: number;
  modelUrl?: string;
  error?: string;
}

const TRIPO_BASE = "https://openapi.tripo3d.ai/v3";
const MESHY_BASE = "https://api.meshy.ai";

export function resolvePro3DProvider(): Pro3DProvider {
  const forced = (process.env.MODEL3D_PROVIDER || "").trim().toLowerCase();
  const hasTripo = Boolean(process.env.TRIPO_API_KEY?.trim());
  const hasMeshy = Boolean(process.env.MESHY_API_KEY?.trim());

  if (forced === "meshy" && hasMeshy) return "meshy";
  if (forced === "tripo3d" && hasTripo) return "tripo3d";
  if (hasTripo) return "tripo3d";
  if (hasMeshy) return "meshy";
  return "local_gemini";
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; filename: string } {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Formato de imagen no válido");
  }
  const mime = match[1];
  const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
  const buffer = Buffer.from(match[2], "base64");
  return {
    blob: new Blob([buffer], { type: mime }),
    filename: `view.${ext}`,
  };
}

async function uploadTripoImage(dataUrl: string, apiKey: string): Promise<string> {
  const { blob, filename } = dataUrlToBlob(dataUrl);
  const form = new FormData();
  form.append("file", blob, filename);

  const res = await fetch(`${TRIPO_BASE}/files`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: form,
  });

  const json = await res.json();
  if (!res.ok || json.code !== 0 || !json.data?.file_token) {
    throw new Error(json.message || "Error subiendo imagen a Tripo3D");
  }
  return json.data.file_token as string;
}

async function startTripoTask(
  views: MultiViewImages,
  apiKey: string
): Promise<Pro3DTaskStartResult> {
  if (!views.front) {
    throw new Error("Falta la vista frontal obligatoria");
  }

  const slots: ViewSlotKey[] = ["front", "left", "back", "right"];
  const present = slots.filter((k) => Boolean(views[k]));

  if (present.length === 1) {
    const frontToken = await uploadTripoImage(views.front, apiKey);
    const res = await fetch(`${TRIPO_BASE}/generation/image-to-model`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "v3.1-20260211",
        input: { file_token: frontToken },
        texture_quality: "standard",
        geometry_quality: "detailed",
      }),
    });
    const json = await res.json();
    if (!res.ok || json.code !== 0 || !json.data?.task_id) {
      throw new Error(json.message || "Error iniciando modelo en Tripo3D");
    }
    return { provider: "tripo3d", taskId: json.data.task_id, mode: "single" };
  }

  // Upload all available views in parallel for multiview-to-model
  const [frontToken, leftToken, backToken, rightToken] = await Promise.all([
    uploadTripoImage(views.front, apiKey),
    views.left ? uploadTripoImage(views.left, apiKey) : Promise.resolve(""),
    views.back ? uploadTripoImage(views.back, apiKey) : Promise.resolve(""),
    views.right ? uploadTripoImage(views.right, apiKey) : Promise.resolve(""),
  ]);

  const res = await fetch(`${TRIPO_BASE}/generation/multiview-to-model`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "v3.1-20260211",
      inputs: [
        { front: frontToken },
        { left: leftToken },
        { back: backToken },
        { right: rightToken },
      ],
      texture_quality: "standard",
      geometry_quality: "detailed",
    }),
  });

  const json = await res.json();
  if (!res.ok || json.code !== 0 || !json.data?.task_id) {
    throw new Error(json.message || "Error iniciando escaneo multivista en Tripo3D");
  }
  return { provider: "tripo3d", taskId: json.data.task_id, mode: "multiview" };
}

async function pollTripoTask(
  taskId: string,
  apiKey: string
): Promise<Pro3DTaskStatusResult> {
  const res = await fetch(`${TRIPO_BASE}/tasks/${encodeURIComponent(taskId)}`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    cache: "no-store",
  });
  const json = await res.json();
  if (!res.ok || json.code !== 0 || !json.data) {
    return {
      provider: "tripo3d",
      status: "failed",
      progress: 0,
      error: json.message || "Error consultando estado en Tripo3D",
    };
  }

  const d = json.data;
  const rawStatus = String(d.status || "").toLowerCase();
  const progress = typeof d.progress === "number" ? d.progress : rawStatus === "success" ? 100 : 35;

  if (rawStatus === "success") {
    const modelUrl =
      d.output?.model_url ||
      d.output?.pbr_model ||
      d.output?.model ||
      d.result?.pbr_model?.url ||
      "";
    if (!modelUrl) {
      return {
        provider: "tripo3d",
        status: "failed",
        progress: 100,
        error: "Tripo3D terminó sin archivo 3D descargable",
      };
    }
    return { provider: "tripo3d", status: "succeeded", progress: 100, modelUrl };
  }

  if (rawStatus === "failed" || rawStatus === "cancelled" || rawStatus === "unknown") {
    return {
      provider: "tripo3d",
      status: "failed",
      progress,
      error: d.message || "Tripo3D no pudo completar este modelo",
    };
  }

  return { provider: "tripo3d", status: "processing", progress };
}

async function startMeshyTask(
  views: MultiViewImages,
  apiKey: string
): Promise<Pro3DTaskStartResult> {
  if (!views.front) {
    throw new Error("Falta la vista frontal obligatoria");
  }

  const ordered = [views.front, views.left, views.right, views.back].filter(
    (v): v is string => Boolean(v)
  );

  if (ordered.length === 1) {
    const res = await fetch(`${MESHY_BASE}/openapi/v1/image-to-3d`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        image_url: ordered[0],
        should_texture: true,
        should_remesh: true,
        target_formats: ["glb"],
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.result) {
      throw new Error(json.message || "Error iniciando modelo en Meshy");
    }
    return { provider: "meshy", taskId: String(json.result), mode: "single" };
  }

  const res = await fetch(`${MESHY_BASE}/openapi/v1/multi-image-to-3d`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      image_urls: ordered.slice(0, 4),
      should_texture: true,
      target_formats: ["glb"],
    }),
  });
  const json = await res.json();
  if (!res.ok || !json.result) {
    throw new Error(json.message || "Error iniciando multivista en Meshy");
  }
  return { provider: "meshy", taskId: String(json.result), mode: "multiview" };
}

async function pollMeshyTask(
  taskId: string,
  mode: "single" | "multiview",
  apiKey: string
): Promise<Pro3DTaskStatusResult> {
  const path = mode === "multiview" ? "multi-image-to-3d" : "image-to-3d";
  const res = await fetch(`${MESHY_BASE}/openapi/v1/${path}/${encodeURIComponent(taskId)}`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    cache: "no-store",
  });
  const json = await res.json();
  if (!res.ok) {
    return {
      provider: "meshy",
      status: "failed",
      progress: 0,
      error: json.message || "Error consultando Meshy",
    };
  }

  const status = String(json.status || "").toUpperCase();
  const progress = typeof json.progress === "number" ? json.progress : status === "SUCCEEDED" ? 100 : 30;

  if (status === "SUCCEEDED") {
    const modelUrl = json.model_urls?.glb || "";
    if (!modelUrl) {
      return {
        provider: "meshy",
        status: "failed",
        progress: 100,
        error: "Meshy terminó sin URL GLB",
      };
    }
    return { provider: "meshy", status: "succeeded", progress: 100, modelUrl };
  }

  if (status === "FAILED" || status === "CANCELED") {
    return {
      provider: "meshy",
      status: "failed",
      progress,
      error: json.task_error?.message || "Meshy no pudo generar el modelo",
    };
  }

  return { provider: "meshy", status: "processing", progress };
}

export async function startPro3DTask(
  views: MultiViewImages
): Promise<Pro3DTaskStartResult> {
  const provider = resolvePro3DProvider();
  if (provider === "tripo3d") {
    const key = process.env.TRIPO_API_KEY?.trim() || "";
    return startTripoTask(views, key);
  }
  if (provider === "meshy") {
    const key = process.env.MESHY_API_KEY?.trim() || "";
    return startMeshyTask(views, key);
  }
  return { provider: "local_gemini" };
}

export async function getPro3DTaskStatus(
  provider: Pro3DProvider,
  taskId: string,
  mode: "single" | "multiview" = "multiview"
): Promise<Pro3DTaskStatusResult> {
  if (provider === "tripo3d") {
    const key = process.env.TRIPO_API_KEY?.trim();
    if (!key) return { provider, status: "failed", progress: 0, error: "TRIPO_API_KEY no configurada" };
    return pollTripoTask(taskId, key);
  }
  if (provider === "meshy") {
    const key = process.env.MESHY_API_KEY?.trim();
    if (!key) return { provider, status: "failed", progress: 0, error: "MESHY_API_KEY no configurada" };
    return pollMeshyTask(taskId, mode, key);
  }
  return { provider: "local_gemini", status: "failed", progress: 0, error: "Proveedor sin tarea asíncrona" };
}
