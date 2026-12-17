"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  Camera,
  Check,
  Film,
  ImagePlus,
  KeyRound,
  RefreshCw,
  Sparkles,
  Square,
  Timer,
  Trash2,
} from "lucide-react";
import { createAndSaveProject } from "@/lib/storage";
import {
  DEFAULT_EDITOR_PARAMS,
  ENGINE_OPTIONS,
  type CapturedMedia,
  type ModelProject,
  type Pro3DProvider,
  type ScanCategory,
  type ViewSlotKey,
} from "@/types/project";

const DEFAULT_CATEGORY: ScanCategory = "object";

const VIEW_SLOTS: Array<{ key: ViewSlotKey; label: string }> = [
  { key: "front", label: "1. Frontal*" },
  { key: "left", label: "2. Izquierda" },
  { key: "right", label: "3. Derecha" },
  { key: "back", label: "4. Trasera" },
];

type ViewSlotsState = Record<ViewSlotKey, string | null>;

async function fileToCompressedDataUrl(file: File, maxDim = 1024): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Imagen no compatible"));
      el.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function extractFramesFromVideo(file: File, count: number): Promise<string[]> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Tiempo agotado leyendo vídeo")), 12000);
      video.onloadeddata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error("Vídeo no compatible"));
      };
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 3;
    const frames: string[] = [];
    const canvas = document.createElement("canvas");
    const vw = video.videoWidth || 720;
    const vh = video.videoHeight || 720;
    const scale = Math.min(1, 1024 / Math.max(vw, vh));
    canvas.width = Math.max(320, Math.round(vw * scale));
    canvas.height = Math.max(320, Math.round(vh * scale));
    const ctx = canvas.getContext("2d");

    for (let i = 0; i < count; i++) {
      const targetTime = Math.min(
        Math.max(0, duration - 0.08),
        (duration / (count + 1)) * (i + 1)
      );
      video.currentTime = targetTime;
      await new Promise<void>((resolve) => {
        const fallback = setTimeout(() => resolve(), 900);
        video.onseeked = () => {
          clearTimeout(fallback);
          resolve();
        };
      });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        frames.push(canvas.toDataURL("image/jpeg", 0.88));
      }
    }
    return frames;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ScanStudio() {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const category: ScanCategory = DEFAULT_CATEGORY;
  const [projectName, setProjectName] = useState("Mi modelo 3D");
  const [selectedEngine, setSelectedEngine] = useState<Pro3DProvider>("hunyuan21");
  const [cleanWithGemini, setCleanWithGemini] = useState(true);
  const [geminiAvailable, setGeminiAvailable] = useState(true);
  const [hfTokenConfigured, setHfTokenConfigured] = useState(false);
  const [hfTokenValid, setHfTokenValid] = useState(false);
  const [showHfTokenBox, setShowHfTokenBox] = useState(false);
  const [customHfToken, setCustomHfToken] = useState("");

  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captureMode, setCaptureMode] = useState<"photo" | "handsfree" | "video">("photo");

  // Unified photo storage: 4-slot map (for four_views) + list (for single & multi_six)
  const [activeSlot, setActiveSlot] = useState<ViewSlotKey>("front");
  const [slots, setSlots] = useState<ViewSlotsState>({
    front: null,
    left: null,
    right: null,
    back: null,
  });
  const [photoGallery, setPhotoGallery] = useState<string[]>([]);

  const [countdown, setCountdown] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState(false);

  const [building, setBuilding] = useState(false);
  const [buildProgress, setBuildProgress] = useState(0);
  const [buildStage, setBuildStage] = useState("");
  const [statusError, setStatusError] = useState<string | null>(null);
  const [failedEngine, setFailedEngine] = useState<Pro3DProvider | null>(null);

  const engineMeta =
    ENGINE_OPTIONS.find((e) => e.id === selectedEngine) || ENGINE_OPTIONS[0];

  useEffect(() => {
    const onPageShow = () => {
      setBuilding(false);
      setBuildProgress(0);
      setBuildStage("");
    };
    window.addEventListener("pageshow", onPageShow);

    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => {
        if (typeof d?.geminiConfigured === "boolean") setGeminiAvailable(d.geminiConfigured);
        if (typeof d?.hfTokenConfigured === "boolean") setHfTokenConfigured(d.hfTokenConfigured);
        if (typeof d?.hfTokenValid === "boolean") setHfTokenValid(d.hfTokenValid);
      })
      .catch(() => undefined);

    const tokenTimer = setTimeout(() => {
      try {
        const saved = localStorage.getItem("mp3d_custom_hf_token") || "";
        if (saved) setCustomHfToken(saved);
      } catch {
        // Ignore storage error
      }
    }, 0);

    return () => {
      clearTimeout(tokenTimer);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  const stopAllTimers = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setCountdown(null);
    setIsRecording(false);
  }, []);

  const stopCamera = useCallback(() => {
    stopAllTimers();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, [stopAllTimers]);

  async function startCamera(nextFacing: "environment" | "user" = facingMode) {
    stopCamera();
    setCameraError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "No se puede abrir la cámara aquí. Sube fotos o vídeo desde tu galería abajo."
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: nextFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch {
      setCameraError(
        "No se pudo activar la cámara. Revisa permisos o sube fotos/vídeo abajo."
      );
    }
  }

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  function grabCurrentVideoFrame(): string | null {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return null;
    const scale = Math.min(1, 1024 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.88);
  }

  function advanceNextSlot(current: ViewSlotKey, nextSlots: ViewSlotsState): ViewSlotKey {
    const order: ViewSlotKey[] = ["front", "left", "right", "back"];
    const startIdx = order.indexOf(current);
    for (let offset = 1; offset <= 4; offset++) {
      const candidate = order[(startIdx + offset) % 4];
      if (!nextSlots[candidate]) return candidate;
    }
    return order[(startIdx + 1) % 4];
  }

  function addCapturedImage(dataUrl: string) {
    if (engineMeta.captureLayout === "four_views") {
      setSlots((prev) => {
        const updated = { ...prev, [activeSlot]: dataUrl };
        setActiveSlot(advanceNextSlot(activeSlot, updated));
        return updated;
      });
    } else if (engineMeta.captureLayout === "single") {
      setPhotoGallery([dataUrl]);
      setSlots((prev) => ({ ...prev, front: dataUrl }));
    } else {
      setPhotoGallery((prev) => [...prev, dataUrl].slice(0, engineMeta.maxPhotos));
      setSlots((prev) => ({ ...prev, front: prev.front || dataUrl }));
    }
  }

  function handleSnapPhoto() {
    const dataUrl = grabCurrentVideoFrame();
    if (!dataUrl) return;
    addCapturedImage(dataUrl);
  }

  function runTimedCapture(isHandsFree: boolean) {
    if (isRecording || countdown !== null) {
      stopAllTimers();
      return;
    }
    const targetCount = engineMeta.maxPhotos;

    const beginCapture = () => {
      setIsRecording(true);
      const order: ViewSlotKey[] = ["front", "left", "back", "right"];
      let count = 0;

      const grabOne = () => {
        const frame = grabCurrentVideoFrame();
        if (!frame) return;
        if (engineMeta.captureLayout === "four_views") {
          const key = order[count % 4];
          setSlots((prev) => ({ ...prev, [key]: frame }));
        } else if (engineMeta.captureLayout === "single") {
          setPhotoGallery([frame]);
          setSlots((prev) => ({ ...prev, front: frame }));
          stopAllTimers();
          return;
        } else {
          setPhotoGallery((prev) => [...prev, frame].slice(0, targetCount));
          setSlots((prev) => ({ ...prev, front: prev.front || frame }));
        }
        count += 1;
        if (count >= targetCount) {
          stopAllTimers();
        }
      };

      grabOne();
      if (targetCount > 1) {
        timerRef.current = setInterval(grabOne, 1600);
      }
    };

    if (!isHandsFree) {
      beginCapture();
      return;
    }

    let sec = 3;
    setCountdown(sec);
    timerRef.current = setInterval(() => {
      sec -= 1;
      if (sec <= 0) {
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setCountdown(null);
        beginCapture();
      } else {
        setCountdown(sec);
      }
    }, 1000);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;

    setUploadingFiles(true);
    setStatusError(null);
    setFailedEngine(null);

    try {
      const collected: string[] = [];
      for (const file of files) {
        if (file.type.startsWith("video/")) {
          const desired = engineMeta.captureLayout === "single" ? 1 : engineMeta.maxPhotos;
          const frames = await extractFramesFromVideo(file, desired);
          collected.push(...frames);
        } else if (file.type.startsWith("image/")) {
          const dataUrl = await fileToCompressedDataUrl(file);
          if (dataUrl) collected.push(dataUrl);
        }
      }

      if (collected.length > 0) {
        if (engineMeta.captureLayout === "single") {
          setPhotoGallery([collected[0]]);
          setSlots((prev) => ({ ...prev, front: collected[0] }));
        } else if (engineMeta.captureLayout === "four_views") {
          setSlots((prev) => {
            const next = { ...prev };
            const order: ViewSlotKey[] = ["front", "left", "right", "back"];
            if (collected.length === 1) {
              next[activeSlot] = collected[0];
              setActiveSlot(advanceNextSlot(activeSlot, next));
              return next;
            }
            let cursor = 0;
            for (const key of order) {
              if (!next[key] && cursor < collected.length) {
                next[key] = collected[cursor++];
              }
            }
            let idx = 0;
            while (cursor < collected.length && idx < order.length) {
              next[order[idx++]] = collected[cursor++];
            }
            return next;
          });
          setPhotoGallery((prev) => [...prev, ...collected].slice(0, 6));
        } else {
          setPhotoGallery((prev) => [...prev, ...collected].slice(0, 6));
          setSlots((prev) => ({ ...prev, front: prev.front || collected[0] }));
        }
      }
    } catch {
      setStatusError("No se pudo leer el archivo. Prueba con JPG, PNG o MP4.");
    } finally {
      setUploadingFiles(false);
    }
  }

  // Resolve available images regardless of layout so switching engines NEVER loses user photos
  function getActiveImages(): {
    front: string | null;
    allImages: string[];
    viewsPayload: Partial<Record<ViewSlotKey, string>>;
  } {
    const slotImages = VIEW_SLOTS.map((s) => slots[s.key]).filter((v): v is string => Boolean(v));
    const combined = Array.from(new Set([...slotImages, ...photoGallery])).slice(0, 6);
    const front = slots.front || combined[0] || null;
    return {
      front,
      allImages: combined,
      viewsPayload: {
        ...(front ? { front } : {}),
        ...(slots.left ? { left: slots.left } : {}),
        ...(slots.right ? { right: slots.right } : {}),
        ...(slots.back ? { back: slots.back } : {}),
      },
    };
  }

  async function downloadGlbWithFallback(modelUrl: string): Promise<Blob> {
    // 1. Try direct browser download first (bypasses Vercel 4.5MB serverless response limit)
    try {
      const directRes = await fetch(modelUrl, { mode: "cors" });
      if (directRes.ok) {
        return await directRes.blob();
      }
    } catch {
      // Fallback to same-origin proxy below
    }

    const proxyRes = await fetch(
      `/api/model/proxy-glb?url=${encodeURIComponent(modelUrl)}`
    );
    if (!proxyRes.ok) {
      throw new Error("No se pudo descargar el archivo .glb del servidor 3D.");
    }
    return await proxyRes.blob();
  }

  async function handleBuildModel(overrideEngine?: Pro3DProvider) {
    const { front, allImages, viewsPayload } = getActiveImages();
    if (!front) return;

    const engineToUse = overrideEngine || selectedEngine;
    if (overrideEngine) setSelectedEngine(overrideEngine);

    stopCamera();
    setBuilding(true);
    setBuildProgress(10);
    setStatusError(null);
    setFailedEngine(null);

    try {
      let preparedFront = front;

      if (cleanWithGemini && geminiAvailable) {
        setBuildStage("Limpiando fondo e iluminación con Gemini...");
        setBuildProgress(20);
        try {
          const cleanRes = await fetch("/api/model/clean-image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              imageDataUrl: front,
              category,
            }),
          });
          const cleanData = await cleanRes.json();
          if (cleanData?.wasCleaned && cleanData?.cleanedImageDataUrl) {
            preparedFront = cleanData.cleanedImageDataUrl;
          }
        } catch {
          // Keep original front photo if cleanup fails
        }
      }

      const preparedImages = [preparedFront, ...allImages.slice(1)];
      const engineName =
        ENGINE_OPTIONS.find((e) => e.id === engineToUse)?.name || "Motor 3D";

      setBuildProgress(40);
      setBuildStage(
        engineToUse === "local_gemini"
          ? "Generando silueta 3D en Gemini Estudio..."
          : `Creando modelo 3D en ${engineName} (15–40 s)...`
      );

      const requestHeaders: Record<string, string> = {
        "Content-Type": "application/json",
      };
      const cleanCustomToken = customHfToken.trim();
      if (cleanCustomToken.startsWith("hf_")) {
        requestHeaders["x-hf-token"] = cleanCustomToken;
      }

      const res = await fetch("/api/model/free-3d", {
        method: "POST",
        headers: requestHeaders,
        body: JSON.stringify({
          engine: engineToUse,
          images: preparedImages,
          views: { ...viewsPayload, front: preparedFront },
          name: projectName.trim() || "Mi Escaneo 3D",
          category,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || `Error al generar con ${engineName}`;
        if (
          msg.toLowerCase().includes("cuota") ||
          msg.toLowerCase().includes("límite") ||
          msg.toLowerCase().includes("token")
        ) {
          setShowHfTokenBox(true);
        }
        throw new Error(msg);
      }

      let glbBlob: Blob | null = null;
      let isPro3D = false;

      if (data.modelUrl) {
        setBuildProgress(85);
        setBuildStage("Descargando modelo 3D real...");
        glbBlob = await downloadGlbWithFallback(data.modelUrl);
        isPro3D = true;
      }

      const captures: CapturedMedia[] = preparedImages.map((dataUrl, idx) => ({
        id: `cap-${idx}`,
        dataUrl,
        source: "photo",
        angleHint: `Vista ${idx + 1}`,
        createdAt: idx,
      }));

      const project: ModelProject = await createAndSaveProject({
        name: projectName.trim() || "Mi modelo 3D",
        category,
        heroImageDataUrl: preparedFront,
        captures,
        glbBlob,
        isPro3D,
        providerUsed: (data.provider as Pro3DProvider) || engineToUse,
        aiSummary:
          data.aiSummary ||
          "Modelo 3D listo para ajustar e imprimir en tu Bambu Lab.",
        aiMarketingCopy: data.aiMarketingCopy || {
          headline: projectName.trim() || "Modelo 3D Estudio",
          tagline: "Pieza generada con ModelPop 3D lista para Bambu Lab",
          description: data.aiSummary || "Modelo listo para laminar e imprimir.",
          printTips: [
            "Altura de capa sugerida: 0,16 mm para buen detalle.",
            "Usa 12% de relleno gyroid.",
          ],
          materialSuggestion: "PLA Blanco Puro o PLA Matte Marfil",
        },
        editorParams: {
          ...DEFAULT_EDITOR_PARAMS,
          ...(data.recommendedParams || {}),
          meshStyle: "isolated",
          plinthShape: "none",
        },
      });

      setBuildProgress(100);
      setBuilding(false);
      router.push(`/editor/${project.id}`);
    } catch (err) {
      setFailedEngine(engineToUse);
      setStatusError(
        err instanceof Error ? err.message : "No se pudo crear el modelo 3D."
      );
      setBuilding(false);
    } finally {
      setBuilding(false);
    }
  }

  const { front, allImages } = getActiveImages();
  const filledFourCount = VIEW_SLOTS.filter((s) => Boolean(slots[s.key])).length;
  const currentPhotoCount =
    engineMeta.captureLayout === "four_views"
      ? filledFourCount
      : engineMeta.captureLayout === "single"
      ? front
        ? 1
        : 0
      : allImages.length;

  const recoveryEngines = ENGINE_OPTIONS.filter((opt) => opt.id !== failedEngine);

  return (
    <div className="flex flex-1 flex-col px-4 pb-10 pt-4">
      {/* Header */}
      <header className="flex items-center justify-between pb-4">
        <Link
          href="/"
          onClick={() => stopCamera()}
          className="tactile-btn-sm flex items-center gap-1.5 rounded-xl bg-[#FDFBF7] px-3 py-2 text-xs font-bold"
        >
          <ArrowLeft className="h-4 w-4" />
          Volver
        </Link>
        <span className="rounded-full border-2 border-[#18181B] bg-[#FDFBF7] px-2.5 py-1 font-[family-name:var(--font-jetbrains-mono)] text-[10px] font-bold">
          100% GRATIS · {engineMeta.name.toUpperCase()}
        </span>
      </header>

      {/* Step 1: Simple Name */}
      <section className="tactile-card rounded-2xl p-4">
        <label
          htmlFor="project-name"
          className="block font-[family-name:var(--font-space-grotesk)] text-xs font-bold uppercase tracking-wider text-zinc-600"
        >
          1. Nombre del modelo
        </label>
        <p className="mt-1 text-[11px] text-zinc-600">
          La IA reconocerá automáticamente si es un objeto, rostro o figura.
        </p>
        <input
          id="project-name"
          type="text"
          value={projectName}
          onChange={(e) => setProjectName(e.target.value)}
          placeholder="Ej: Mi taza, Figura, Mano..."
          className="mt-2 w-full rounded-xl border-2 border-[#18181B] bg-white px-3 py-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#FF551A]"
        />
      </section>

      {/* Step 2: Free Engine Selector (adapts Step 3 photo requirements!) */}
      <section className="tactile-card mt-4 rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="font-[family-name:var(--font-space-grotesk)] text-xs font-bold uppercase tracking-wider text-zinc-600">
            2. Elige motor 3D gratuito
          </span>
          <span className="text-[10px] font-bold text-[#00AE42]">
            {customHfToken.trim().startsWith("hf_") || hfTokenValid
              ? "Token HF activo"
              : hfTokenConfigured
                ? "HF pendiente"
                : "Sin registros"}
          </span>
        </div>

        <div className="mt-2.5 flex flex-col gap-2">
          {ENGINE_OPTIONS.map((opt) => {
            const isSelected = selectedEngine === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedEngine(opt.id)}
                className={`flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-left transition-all ${
                  isSelected
                    ? "border-[#FF551A] bg-[#F3F0E8] shadow-[0_2px_0_#18181B]"
                    : "border-[#18181B] bg-white"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-[family-name:var(--font-space-grotesk)] text-xs font-bold">
                      {opt.name}
                    </span>
                    <span
                      className={`rounded-full border border-[#18181B] px-1.5 py-0.5 text-[9px] font-bold ${
                        opt.id === "local_gemini"
                          ? "bg-[#FDFBF7] text-[#18181B]"
                          : "bg-[#00AE42] text-white"
                      }`}
                    >
                      {opt.badge}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-tight text-zinc-600">
                    {opt.description}
                  </p>
                </div>

                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-[#18181B] ${
                    isSelected ? "bg-[#FF551A] text-white" : "bg-white"
                  }`}
                >
                  {isSelected && <Check className="h-3 w-3" />}
                </span>
              </button>
            );
          })}
        </div>

        {/* Gemini Pre-Clean Toggle */}
        <button
          type="button"
          onClick={() => setCleanWithGemini((v) => !v)}
          className="mt-3 flex w-full items-center justify-between gap-2 rounded-xl border-2 border-[#18181B] bg-[#F3F0E8] px-3 py-2.5 text-left"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-[#FF551A]" />
            <div>
              <p className="text-xs font-bold leading-tight">
                Limpiar fondo y luz con Gemini
              </p>
              <p className="text-[10px] text-zinc-600">
                Aísla la pieza antes de enviarla al motor 3D
              </p>
            </div>
          </div>
          <span
            className={`shrink-0 rounded-full border-2 border-[#18181B] px-2.5 py-0.5 text-[10px] font-bold ${
              cleanWithGemini && geminiAvailable
                ? "bg-[#00AE42] text-white"
                : "bg-white text-zinc-600"
            }`}
          >
            {cleanWithGemini && geminiAvailable ? "Activado" : "Apagado"}
          </span>
        </button>

        {/* Optional Custom Hugging Face Token (saved locally on user's device only) */}
        <div className="mt-2.5 rounded-xl border border-[#18181B] bg-[#FDFBF7] px-3 py-2">
          <button
            type="button"
            onClick={() => setShowHfTokenBox((v) => !v)}
            className="flex w-full items-center justify-between gap-2 text-left text-[11px] font-bold text-zinc-700"
          >
            <span className="flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-[#FF551A]" />
              {customHfToken.trim().startsWith("hf_")
                ? "Tu token extra de Hugging Face está activo"
                : "¿Tienes otro token gratuito de Hugging Face? (Opcional)"}
            </span>
            <span className="text-[10px] underline">
              {showHfTokenBox ? "Ocultar" : "Añadir"}
            </span>
          </button>

          {showHfTokenBox && (
            <div className="mt-2 space-y-1.5">
              <p className="text-[10px] leading-snug text-zinc-600">
                Si se agota la cuota diaria de GPU gratuita, pega aquí tu token{" "}
                <code>hf_...</code> de{" "}
                <a
                  href="https://huggingface.co/settings/tokens"
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-[#FF551A] underline"
                >
                  huggingface.co/settings/tokens
                </a>{" "}
                (se guarda solo en este dispositivo).
              </p>
              <div className="flex items-center gap-1.5">
                <input
                  type="password"
                  value={customHfToken}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomHfToken(val);
                    try {
                      if (val.trim()) {
                        localStorage.setItem("mp3d_custom_hf_token", val.trim());
                      } else {
                        localStorage.removeItem("mp3d_custom_hf_token");
                      }
                    } catch {
                      // Ignore storage error
                    }
                  }}
                  placeholder="hf_..."
                  aria-label="Token opcional de Hugging Face"
                  className="w-full rounded-lg border border-[#18181B] bg-white px-2.5 py-1.5 font-[family-name:var(--font-jetbrains-mono)] text-xs focus:outline-none focus:ring-2 focus:ring-[#FF551A]"
                />
                {customHfToken && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomHfToken("");
                      try {
                        localStorage.removeItem("mp3d_custom_hf_token");
                      } catch {
                        // Ignore
                      }
                    }}
                    className="rounded-lg border border-[#18181B] bg-[#F3F0E8] px-2.5 py-1.5 text-[10px] font-bold"
                  >
                    Borrar
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Step 3: Adaptive Photo Capture */}
      <section className="tactile-card mt-4 overflow-hidden rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="font-[family-name:var(--font-space-grotesk)] text-xs font-bold uppercase tracking-wider text-zinc-600">
            3.{" "}
            {engineMeta.captureLayout === "single"
              ? "Foto de tu pieza (1 foto)"
              : engineMeta.captureLayout === "four_views"
              ? `Las 4 vistas (${filledFourCount}/4)`
              : `Tus fotos (${allImages.length}/6)`}
          </span>
          <span className="text-[11px] font-semibold text-zinc-600">
            {engineMeta.captureLayout === "single"
              ? "Solo 1 toma nítida"
              : "Fondo liso = mejor 3D"}
          </span>
        </div>

        {/* Adaptive Preview Area */}
        {engineMeta.captureLayout === "single" && front && (
          <div className="relative mt-2.5 aspect-[16/10] w-full overflow-hidden rounded-xl border-2 border-[#00AE42] bg-[#F3F0E8]">
            <img
              src={front}
              alt="Foto seleccionada"
              className="h-full w-full object-contain"
            />
            <button
              type="button"
              onClick={() => {
                setPhotoGallery([]);
                setSlots((prev) => ({ ...prev, front: null }));
              }}
              className="absolute right-2 top-2 rounded-lg border border-[#18181B] bg-white px-2 py-1 text-[10px] font-bold text-red-600"
            >
              Cambiar foto
            </button>
          </div>
        )}

        {engineMeta.captureLayout === "four_views" && (
          <div className="mt-2.5 grid grid-cols-4 gap-2">
            {VIEW_SLOTS.map((slot) => {
              const img = slots[slot.key];
              const isActive = activeSlot === slot.key;
              return (
                <div key={slot.key} className="flex flex-col gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveSlot(slot.key)}
                    className={`relative aspect-square w-full overflow-hidden rounded-xl border-2 transition-all ${
                      isActive
                        ? "border-[#FF551A] ring-2 ring-[#FF551A]/40"
                        : img
                        ? "border-[#00AE42]"
                        : "border-[#18181B] border-dashed"
                    } bg-[#F3F0E8] flex items-center justify-center`}
                  >
                    {img ? (
                      <img
                        src={img}
                        alt={slot.label}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Camera className="h-5 w-5 text-zinc-400" />
                    )}
                    {img && (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          setSlots((prev) => ({ ...prev, [slot.key]: null }));
                          setActiveSlot(slot.key);
                        }}
                        className="absolute right-1 top-1 rounded bg-[#18181B]/80 p-1 text-white"
                        title="Borrar esta vista"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </span>
                    )}
                  </button>
                  <span
                    className={`text-center text-[10px] font-bold leading-tight ${
                      isActive ? "text-[#FF551A]" : "text-zinc-700"
                    }`}
                  >
                    {slot.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {engineMeta.captureLayout === "multi_six" && allImages.length > 0 && (
          <div className="mt-2.5 grid grid-cols-3 gap-2">
            {allImages.map((img, idx) => (
              <div
                key={idx}
                className="relative aspect-square overflow-hidden rounded-xl border-2 border-[#00AE42] bg-[#F3F0E8]"
              >
                <img
                  src={img}
                  alt={`Foto ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => {
                    const updated = allImages.filter((_, i) => i !== idx);
                    setPhotoGallery(updated);
                    setSlots((prev) => ({ ...prev, front: updated[0] || null }));
                  }}
                  className="absolute right-1 top-1 rounded bg-[#18181B]/80 p-1 text-white"
                  title="Borrar foto"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Capture Mode Tabs */}
        <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl border-2 border-[#18181B] bg-[#F3F0E8] p-1 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setCaptureMode("photo")}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 ${
              captureMode === "photo" ? "bg-[#18181B] text-white" : ""
            }`}
          >
            <Camera className="h-3.5 w-3.5" />
            Foto
          </button>
          <button
            type="button"
            onClick={() => setCaptureMode("handsfree")}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 ${
              captureMode === "handsfree" ? "bg-[#FF551A] text-white" : ""
            }`}
          >
            <Timer className="h-3.5 w-3.5" />
            Manos libres
          </button>
          <button
            type="button"
            onClick={() => setCaptureMode("video")}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 ${
              captureMode === "video" ? "bg-[#18181B] text-white" : ""
            }`}
          >
            <Film className="h-3.5 w-3.5" />
            Vídeo
          </button>
        </div>

        {/* Camera viewport */}
        <div className="relative mt-3 aspect-[4/3] w-full overflow-hidden rounded-xl border-2 border-[#18181B] bg-[#18181B]">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`h-full w-full object-cover ${cameraActive ? "block" : "hidden"}`}
          />

          <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-dashed border-white/60" />

          {countdown !== null && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/55 text-white">
              <span className="font-[family-name:var(--font-space-grotesk)] text-6xl font-bold text-[#FF551A]">
                {countdown}
              </span>
              <span className="mt-1 text-xs font-bold">Prepárate...</span>
            </div>
          )}

          {!cameraActive && (
            <div className="relative z-10 flex h-full flex-col items-center justify-center gap-2.5 bg-[#18181B]/75 p-4 text-center text-white">
              <Camera className="h-9 w-9 text-[#FF551A]" />
              <p className="max-w-[260px] text-xs text-zinc-200">
                {cameraError ||
                  (engineMeta.captureLayout === "single"
                    ? "Haz 1 foto limpia o súbela de tu galería."
                    : "Haz las fotos o sube un vídeo girando alrededor.")}
              </p>
              <button
                type="button"
                onClick={() => startCamera(facingMode)}
                className="tactile-btn-sm rounded-xl bg-[#FF551A] px-4 py-2 text-xs font-bold text-white"
              >
                Activar cámara
              </button>
            </div>
          )}

          {cameraActive && (
            <button
              type="button"
              onClick={() => {
                const next = facingMode === "environment" ? "user" : "environment";
                setFacingMode(next);
                startCamera(next);
              }}
              className="absolute right-2.5 top-2.5 z-10 flex items-center gap-1 rounded-lg border-2 border-[#18181B] bg-[#FDFBF7]/95 px-2 py-1.5 text-[10px] font-bold text-[#18181B]"
              title="Cambiar cámara frontal/trasera"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {facingMode === "user" ? "Frontal" : "Trasera"}
            </button>
          )}

          {isRecording && (
            <div className="absolute left-2.5 top-2.5 z-10 flex items-center gap-1.5 rounded-full border border-white bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white">
              <span className="h-2 w-2 animate-ping rounded-full bg-white" />
              Capturando...
            </div>
          )}
        </div>

        {/* Camera Action Buttons */}
        <div className="mt-3 flex flex-col gap-2">
          {cameraActive ? (
            captureMode === "photo" ? (
              <button
                type="button"
                onClick={handleSnapPhoto}
                className="tactile-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF551A] py-3.5 text-sm font-bold text-white"
              >
                <Camera className="h-4 w-4" />
                {engineMeta.captureLayout === "four_views"
                  ? `Capturar ${VIEW_SLOTS.find((s) => s.key === activeSlot)?.label}`
                  : "Hacer foto"}
              </button>
            ) : captureMode === "handsfree" ? (
              <button
                type="button"
                onClick={() => runTimedCapture(true)}
                className={`tactile-btn flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-bold text-white ${
                  isRecording || countdown !== null ? "bg-red-600" : "bg-[#FF551A]"
                }`}
              >
                {isRecording || countdown !== null ? (
                  <>
                    <Square className="h-4 w-4" />
                    Parar captura
                  </>
                ) : (
                  <>
                    <Timer className="h-4 w-4" />
                    Empezar en 3s (Manos libres)
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => runTimedCapture(false)}
                className={`tactile-btn flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-bold text-white ${
                  isRecording ? "bg-red-600" : "bg-[#FF551A]"
                }`}
              >
                {isRecording ? <Square className="h-4 w-4" /> : <Film className="h-4 w-4" />}
                {isRecording ? "Parar vídeo" : "Grabar vídeo automático"}
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={() => startCamera(facingMode)}
              className="tactile-btn-sm flex w-full items-center justify-center gap-2 rounded-xl bg-[#FDFBF7] py-3 text-xs font-bold"
            >
              <Camera className="h-4 w-4 text-[#FF551A]" />
              Activar cámara ({facingMode === "user" ? "Frontal" : "Trasera"})
            </button>
          )}

          <label className="tactile-btn-sm flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#F3F0E8] py-3 text-xs font-bold">
            <ImagePlus className="h-4 w-4 text-[#18181B]" />
            {uploadingFiles
              ? "Extrayendo fotos..."
              : engineMeta.captureLayout === "single"
              ? "Subir foto o vídeo de la galería"
              : "Subir fotos o vídeos de la galería"}
            <input
              type="file"
              accept="image/*,video/*"
              multiple={engineMeta.maxPhotos > 1}
              disabled={uploadingFiles}
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>
      </section>

      {/* Progress / Error + 1-Tap Recovery / Build Button */}
      <section className="mt-4 flex flex-col gap-3">
        {building && (
          <div className="tactile-card rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs font-bold">
              <span>{buildStage}</span>
              <span className="font-[family-name:var(--font-jetbrains-mono)] text-[#FF551A]">
                {buildProgress}%
              </span>
            </div>
            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full border border-[#18181B] bg-[#E9E4D8]">
              <div
                className="h-full bg-[#00AE42] transition-all duration-300"
                style={{ width: `${buildProgress}%` }}
              />
            </div>
          </div>
        )}

        {statusError && (
          <div className="rounded-2xl border-2 border-red-600 bg-red-50 p-3.5 text-xs text-red-900">
            <div className="flex items-start gap-2 font-semibold">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{statusError}</span>
            </div>

            {recoveryEngines.length > 0 && front && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {recoveryEngines.map((alt) => (
                  <button
                    key={alt.id}
                    type="button"
                    onClick={() => handleBuildModel(alt.id)}
                    className="tactile-btn-sm rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#18181B]"
                  >
                    Probar con {alt.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => handleBuildModel()}
          disabled={!front || building || uploadingFiles}
          className="tactile-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[#00AE42] py-4 font-[family-name:var(--font-space-grotesk)] text-base font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Box className="h-5 w-5" />
          {building
            ? "Creando modelo 3D..."
            : !front
            ? "Haz o sube al menos 1 foto"
            : `Crear 3D con ${engineMeta.name} (${currentPhotoCount} ${
                currentPhotoCount === 1 ? "foto" : "fotos"
              })`}
        </button>
      </section>
    </div>
  );
}
