import type {
  EngineAvailabilityMap,
  Pro3DProvider,
  ViewSlotKey,
} from "@/types/project";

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
const FAL_TRELLIS_BASE = "https://queue.fal.run/fal-ai/trellis";

export function getEnginesAvailability(): EngineAvailabilityMap {
  return {
    hunyuan_hf: {
      available: true,
      note: process.env.HF_TOKEN?.trim() ? "Con token HF" : "Cola pública gratis",
    },
    local_gemini: {
      available: true,
      note: process.env.GEMINI_API_KEY?.trim() ? "Gemini activo" : "Modo local",
    },
    tripo3d: {
      available: Boolean(process.env.TRIPO_API_KEY?.trim()),
      note: process.env.TRIPO_API_KEY?.trim() ? "Clave configurada" : "Falta TRIPO_API_KEY",
    },
    meshy: {
      available: Boolean(process.env.MESHY_API_KEY?.trim()),
      note: process.env.MESHY_API_KEY?.trim() ? "Clave configurada" : "Falta MESHY_API_KEY",
    },
    fal_trellis: {
      available: Boolean(process.env.FAL_KEY?.trim()),
      note: process.env.FAL_KEY?.trim() ? "Clave configurada" : "Falta FAL_KEY",
    },
  };
}

export function translateProviderError(
  provider: Pro3DProvider,
  rawMessage: string,
  statusCode?: number
): string {
  const lower = rawMessage.toLowerCase();
  const providerName =
    provider === "tripo3d"
      ? "Tripo3D"
      : provider === "meshy"
      ? "Meshy"
      : provider === "fal_trellis"
      ? "fal.ai Trellis"
      : provider === "hunyuan_hf"
      ? "Hunyuan3D-2"
      : "Gemini Estudio";

  if (
    lower.includes("balance") ||
    lower.includes("credit") ||
    lower.includes("insufficient") ||
    statusCode === 402
  ) {
    return `${providerName} no tiene saldo API disponible en este momento. Elige otro motor abajo (por ejemplo Hunyuan3D-2 Gratis o Gemini Estudio) sin perder tus fotos.`;
  }
  if (lower.includes("unauthorized") || lower.includes("invalid api") || statusCode === 401 || statusCode === 403) {
    return `La clave API de ${providerName} no es válida o no tiene permisos. Puedes probar al instante con otro motor.`;
  }
  if (lower.includes("quota") || lower.includes("rate") || lower.includes("busy") || statusCode === 429) {
    return `${providerName} está saturado en este momento. Prueba de nuevo en unos segundos o cambia a otro motor abajo.`;
  }
  return rawMessage || `No se pudo generar con ${providerName}. Prueba con otro motor abajo.`;
}

export function resolvePro3DProvider(requested?: Pro3DProvider): Pro3DProvider {
  if (requested === "local_gemini") return "local_gemini";
  if (requested === "hunyuan_hf") return "hunyuan_hf";
  if (requested === "tripo3d") {
    if (!process.env.TRIPO_API_KEY?.trim()) {
      throw new Error("Falta configurar TRIPO_API_KEY en Vercel para usar Tripo3D.");
    }
    return "tripo3d";
  }
  if (requested === "meshy") {
    if (!process.env.MESHY_API_KEY?.trim()) {
      throw new Error("Falta configurar MESHY_API_KEY en Vercel para usar Meshy.");
    }
    return "meshy";
  }
  if (requested === "fal_trellis") {
    if (!process.env.FAL_KEY?.trim()) {
      throw new Error("Falta configurar FAL_KEY en Vercel para usar fal.ai Trellis.");
    }
    return "fal_trellis";
  }

  return "hunyuan_hf";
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
    throw new Error(
      translateProviderError("tripo3d", json.message || "", res.status)
    );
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
      throw new Error(
        translateProviderError("tripo3d", json.message || "", res.status)
      );
    }
    return { provider: "tripo3d", taskId: json.data.task_id, mode: "single" };
  }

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
    throw new Error(
      translateProviderError("tripo3d", json.message || "", res.status)
    );
  }
  return { provider: "tripo3d", taskId: json.data.task_id, mode: "multiview" };
}

async function pollTripoTask(
  taskId: string,
  apiKey: string
): Promise<Pro3DTaskStatusResult> {
  const res = await fetch(`${TRIPO_BASE}/tasks/${encodeURIComponent(taskId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    cache: "no-store",
  });
  const json = await res.json();
  if (!res.ok || json.code !== 0 || !json.data) {
    return {
      provider: "tripo3d",
      status: "failed",
      progress: 0,
      error: translateProviderError("tripo3d", json.message || "", res.status),
    };
  }

  const d = json.data;
  const rawStatus = String(d.status || "").toLowerCase();
  const progress =
    typeof d.progress === "number" ? d.progress : rawStatus === "success" ? 100 : 35;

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
      error: translateProviderError("tripo3d", d.message || ""),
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
      throw new Error(
        translateProviderError("meshy", json.message || "", res.status)
      );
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
    throw new Error(translateProviderError("meshy", json.message || "", res.status));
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
    headers: { Authorization: `Bearer ${apiKey}` },
    cache: "no-store",
  });
  const json = await res.json();
  if (!res.ok) {
    return {
      provider: "meshy",
      status: "failed",
      progress: 0,
      error: translateProviderError("meshy", json.message || "", res.status),
    };
  }

  const status = String(json.status || "").toUpperCase();
  const progress =
    typeof json.progress === "number" ? json.progress : status === "SUCCEEDED" ? 100 : 30;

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
      error: translateProviderError("meshy", json.task_error?.message || ""),
    };
  }

  return { provider: "meshy", status: "processing", progress };
}

async function startFalTrellisTask(
  views: MultiViewImages,
  apiKey: string
): Promise<Pro3DTaskStartResult> {
  if (!views.front) {
    throw new Error("Falta la vista frontal obligatoria");
  }

  const res = await fetch(FAL_TRELLIS_BASE, {
    method: "POST",
    headers: {
      Authorization: `Key ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      image_url: views.front,
    }),
  });
  const json = await res.json();
  if (!res.ok || !json.request_id) {
    throw new Error(
      translateProviderError("fal_trellis", json.detail || json.message || "", res.status)
    );
  }
  return {
    provider: "fal_trellis",
    taskId: String(json.request_id),
    mode: "single",
  };
}

async function pollFalTrellisTask(
  taskId: string,
  apiKey: string
): Promise<Pro3DTaskStatusResult> {
  const statusRes = await fetch(
    `${FAL_TRELLIS_BASE}/requests/${encodeURIComponent(taskId)}/status`,
    {
      headers: { Authorization: `Key ${apiKey}` },
      cache: "no-store",
    }
  );
  const statusJson = await statusRes.json();
  if (!statusRes.ok) {
    return {
      provider: "fal_trellis",
      status: "failed",
      progress: 0,
      error: translateProviderError(
        "fal_trellis",
        statusJson.detail || statusJson.message || "",
        statusRes.status
      ),
    };
  }

  const state = String(statusJson.status || "").toUpperCase();
  if (state === "COMPLETED") {
    const resultRes = await fetch(
      `${FAL_TRELLIS_BASE}/requests/${encodeURIComponent(taskId)}`,
      {
        headers: { Authorization: `Key ${apiKey}` },
        cache: "no-store",
      }
    );
    const resultJson = await resultRes.json();
    const modelUrl = resultJson.model_mesh?.url || "";
    if (!modelUrl) {
      return {
        provider: "fal_trellis",
        status: "failed",
        progress: 100,
        error: "fal.ai Trellis terminó sin malla GLB",
      };
    }
    return { provider: "fal_trellis", status: "succeeded", progress: 100, modelUrl };
  }

  if (state === "FAILED") {
    return {
      provider: "fal_trellis",
      status: "failed",
      progress: 0,
      error: translateProviderError("fal_trellis", statusJson.error || ""),
    };
  }

  return {
    provider: "fal_trellis",
    status: "processing",
    progress: state === "IN_PROGRESS" ? 60 : 25,
  };
}

export async function startPro3DTask(
  views: MultiViewImages,
  requestedProvider?: Pro3DProvider
): Promise<Pro3DTaskStartResult> {
  const provider = resolvePro3DProvider(requestedProvider);
  if (provider === "tripo3d") {
    return startTripoTask(views, process.env.TRIPO_API_KEY?.trim() || "");
  }
  if (provider === "meshy") {
    return startMeshyTask(views, process.env.MESHY_API_KEY?.trim() || "");
  }
  if (provider === "fal_trellis") {
    return startFalTrellisTask(views, process.env.FAL_KEY?.trim() || "");
  }
  return { provider };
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
  if (provider === "fal_trellis") {
    const key = process.env.FAL_KEY?.trim();
    if (!key) return { provider, status: "failed", progress: 0, error: "FAL_KEY no configurada" };
    return pollFalTrellisTask(taskId, key);
  }
  return {
    provider,
    status: "failed",
    progress: 0,
    error: "Proveedor sin tarea asíncrona",
  };
}
