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
  Hand,
  ImagePlus,
  RefreshCw,
  Sparkles,
  Square,
  Timer,
  Trash2,
  User,
  Users,
} from "lucide-react";
import { createAndSaveProject } from "@/lib/storage";
import {
  CATEGORY_LABELS,
  DEFAULT_EDITOR_PARAMS,
  ENGINE_OPTIONS,
  type CapturedMedia,
  type EngineAvailabilityMap,
  type ModelProject,
  type Pro3DProvider,
  type ScanCategory,
  type ViewSlotKey,
} from "@/types/project";

const CATEGORY_ICONS: Record<ScanCategory, typeof User> = {
  face: User,
  body: Users,
  body_part: Hand,
  object: Box,
};

const VIEW_SLOTS: Array<{ key: ViewSlotKey; label: string; required?: boolean }> = [
  { key: "front", label: "1. Frontal", required: true },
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

async function extractFourFramesFromVideo(file: File): Promise<string[]> {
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

    for (let i = 0; i < 4; i++) {
      const targetTime = Math.min(
        Math.max(0, duration - 0.08),
        (duration / 5) * (i + 1)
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

  const [category, setCategory] = useState<ScanCategory>("body_part");
  const [projectName, setProjectName] = useState("Escaneo Mano");
  const [facingMode, setFacingMode] = useState<"environment" | "user">("user");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captureMode, setCaptureMode] = useState<"photo" | "handsfree" | "video">("photo");
  const [activeSlot, setActiveSlot] = useState<ViewSlotKey>("front");
  const [slots, setSlots] = useState<ViewSlotsState>({
    front: null,
    left: null,
    right: null,
    back: null,
  });

  const [countdown, setCountdown] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState(false);

  const [selectedEngine, setSelectedEngine] = useState<Pro3DProvider>("hunyuan_hf");
  const [cleanWithGemini, setCleanWithGemini] = useState(true);
  const [geminiAvailable, setGeminiAvailable] = useState(true);
  const [enginesMap, setEnginesMap] = useState<EngineAvailabilityMap>({
    hunyuan_hf: { available: true, note: "Gratis" },
    local_gemini: { available: true, note: "Siempre listo" },
    tripo3d: { available: false, note: "Falta clave" },
    meshy: { available: false, note: "Falta clave" },
    fal_trellis: { available: false, note: "Falta clave" },
  });

  const [building, setBuilding] = useState(false);
  const [buildProgress, setBuildProgress] = useState(0);
  const [buildStage, setBuildStage] = useState("");
  const [statusError, setStatusError] = useState<string | null>(null);
  const [failedEngine, setFailedEngine] = useState<Pro3DProvider | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => {
        if (d?.engines) setEnginesMap(d.engines as EngineAvailabilityMap);
        if (typeof d?.geminiConfigured === "boolean") {
          setGeminiAvailable(d.geminiConfigured);
        }
      })
      .catch(() => undefined);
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
        "No se puede abrir la cámara aquí. Puedes subir fotos o vídeo desde tu galería."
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
        "No se pudo activar la cámara. Revisa los permisos o sube fotos/vídeo abajo."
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

  function handleSnapPhoto() {
    const dataUrl = grabCurrentVideoFrame();
    if (!dataUrl) return;
    setSlots((prev) => {
      const updated = { ...prev, [activeSlot]: dataUrl };
      setActiveSlot(advanceNextSlot(activeSlot, updated));
      return updated;
    });
  }

  function handleHandsFreeAutoFill() {
    if (isRecording || countdown !== null) {
      stopAllTimers();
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
        setIsRecording(true);

        const order: ViewSlotKey[] = ["front", "left", "back", "right"];
        let idx = 0;
        const first = grabCurrentVideoFrame();
        if (first) {
          setSlots((prev) => ({ ...prev, front: first }));
          idx = 1;
        }

        timerRef.current = setInterval(() => {
          if (idx >= order.length) {
            stopAllTimers();
            return;
          }
          const frame = grabCurrentVideoFrame();
          const key = order[idx];
          if (frame) {
            setSlots((prev) => ({ ...prev, [key]: frame }));
          }
          idx += 1;
          if (idx >= order.length) {
            stopAllTimers();
          }
        }, 2000);
      } else {
        setCountdown(sec);
      }
    }, 1000);
  }

  function handleVideoToggle() {
    if (isRecording) {
      stopAllTimers();
      return;
    }
    setIsRecording(true);
    const order: ViewSlotKey[] = ["front", "left", "back", "right"];
    let idx = 0;
    const first = grabCurrentVideoFrame();
    if (first) {
      setSlots((prev) => ({ ...prev, front: first }));
      idx = 1;
    }
    timerRef.current = setInterval(() => {
      if (idx >= order.length) {
        stopAllTimers();
        return;
      }
      const frame = grabCurrentVideoFrame();
      const key = order[idx];
      if (frame) {
        setSlots((prev) => ({ ...prev, [key]: frame }));
      }
      idx += 1;
      if (idx >= order.length) {
        stopAllTimers();
      }
    }, 1800);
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
          const frames = await extractFourFramesFromVideo(file);
          collected.push(...frames);
        } else if (file.type.startsWith("image/")) {
          const dataUrl = await fileToCompressedDataUrl(file);
          if (dataUrl) collected.push(dataUrl);
        }
      }

      if (collected.length > 0) {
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
      }
    } catch {
      setStatusError("No se pudo leer el archivo. Prueba con JPG, PNG o MP4.");
    } finally {
      setUploadingFiles(false);
    }
  }

  async function handleBuildModel(overrideEngine?: Pro3DProvider) {
    if (!slots.front) return;
    const engineToUse = overrideEngine || selectedEngine;
    if (overrideEngine) setSelectedEngine(overrideEngine);

    stopCamera();
    setBuilding(true);
    setBuildProgress(8);
    setStatusError(null);
    setFailedEngine(null);

    try {
      let preparedFront = slots.front;

      // Optional Gemini background & studio light cleaning
      if (cleanWithGemini && geminiAvailable) {
        setBuildStage("Limpiando fondo e iluminación con Gemini...");
        setBuildProgress(15);
        try {
          const cleanRes = await fetch("/api/model/clean-image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              imageDataUrl: slots.front,
              category,
            }),
          });
          const cleanData = await cleanRes.json();
          if (cleanData?.wasCleaned && cleanData?.cleanedImageDataUrl) {
            preparedFront = cleanData.cleanedImageDataUrl;
          }
        } catch {
          // Keep original front image on transient cleanup failure
        }
      }

      const captures: CapturedMedia[] = VIEW_SLOTS.filter((s) => Boolean(slots[s.key])).map(
        (s, idx) => ({
          id: `view-${s.key}-${idx}`,
          dataUrl: (s.key === "front" ? preparedFront : slots[s.key]) as string,
          source: "photo",
          angleHint: s.label,
          createdAt: idx,
        })
      );

      let glbBlob: Blob | null = null;
      let isPro3D = false;
      let aiSummary = "Modelo 3D listo para ajustar e imprimir en tu Bambu Lab.";
      let aiMarketingCopy: ModelProject["aiMarketingCopy"] | undefined;
      let recommendedParams: Partial<ModelProject["editorParams"]> = {};

      if (engineToUse === "hunyuan_hf") {
        setBuildProgress(35);
        setBuildStage("Conectando con Hunyuan3D-2 (360° gratis)...");

        const hRes = await fetch("/api/model/hunyuan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageDataUrl: preparedFront,
            name: projectName.trim() || "Mi Escaneo 3D",
            category,
          }),
        });
        const hData = await hRes.json();
        if (!hRes.ok || !hData.modelUrl) {
          throw new Error(hData.error || "Hunyuan3D-2 no pudo responder ahora.");
        }

        setBuildProgress(90);
        setBuildStage("Descargando malla 3D real...");
        const glbRes = await fetch(
          `/api/model/proxy-glb?url=${encodeURIComponent(hData.modelUrl)}`
        );
        if (!glbRes.ok) {
          throw new Error("No se pudo descargar el archivo .glb de Hunyuan3D-2.");
        }
        glbBlob = await glbRes.blob();
        isPro3D = true;
        aiSummary = hData.aiSummary || aiSummary;
        aiMarketingCopy = hData.aiMarketingCopy;
        recommendedParams = hData.recommendedParams || {};
      } else {
        setBuildProgress(24);
        setBuildStage("Enviando tomas al motor seleccionado...");

        const startRes = await fetch("/api/model/start-3d", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: projectName.trim() || "Mi Escaneo 3D",
            category,
            requestedProvider: engineToUse,
            views: {
              front: preparedFront,
              ...(slots.left ? { left: slots.left } : {}),
              ...(slots.right ? { right: slots.right } : {}),
              ...(slots.back ? { back: slots.back } : {}),
            },
          }),
        });

        const startData = await startRes.json();
        if (!startRes.ok) {
          throw new Error(startData.error || "Error iniciando reconstrucción 3D");
        }

        aiSummary = startData.aiSummary || aiSummary;
        aiMarketingCopy = startData.aiMarketingCopy;
        recommendedParams = startData.recommendedParams || {};

        if (
          (startData.provider === "tripo3d" ||
            startData.provider === "meshy" ||
            startData.provider === "fal_trellis") &&
          startData.taskId
        ) {
          const providerLabel =
            ENGINE_OPTIONS.find((e) => e.id === startData.provider)?.name ||
            startData.provider;
          setBuildProgress(35);
          setBuildStage(`Esculpiendo volumen 360° en ${providerLabel}...`);

          let finishedUrl = "";
          for (let attempt = 0; attempt < 70; attempt++) {
            await new Promise((r) => setTimeout(r, 2500));
            const statusRes = await fetch(
              `/api/model/task-status?provider=${encodeURIComponent(
                startData.provider
              )}&taskId=${encodeURIComponent(startData.taskId)}&mode=${encodeURIComponent(
                startData.mode || "multiview"
              )}`
            );
            const statusData = await statusRes.json();

            if (statusData.status === "failed") {
              throw new Error(
                statusData.error || `${providerLabel} no pudo completar el modelo`
              );
            }

            if (typeof statusData.progress === "number") {
              setBuildProgress(Math.max(35, Math.min(92, statusData.progress)));
            }

            if (statusData.status === "succeeded" && statusData.modelUrl) {
              finishedUrl = statusData.modelUrl;
              break;
            }
          }

          if (!finishedUrl) {
            throw new Error("La reconstrucción tardó demasiado. Prueba otro motor abajo.");
          }

          setBuildProgress(95);
          setBuildStage("Descargando malla 3D real...");
          const glbRes = await fetch(
            `/api/model/proxy-glb?url=${encodeURIComponent(finishedUrl)}`
          );
          if (!glbRes.ok) {
            throw new Error("No se pudo descargar el archivo 3D generado.");
          }
          glbBlob = await glbRes.blob();
          isPro3D = true;
        } else {
          setBuildProgress(85);
          setBuildStage("Construyendo silueta aislada con Gemini Estudio...");
        }
      }

      const project = await createAndSaveProject({
        name: projectName.trim() || `Escaneo ${CATEGORY_LABELS[category].label}`,
        category,
        heroImageDataUrl: preparedFront,
        captures,
        glbBlob,
        isPro3D,
        providerUsed: engineToUse,
        aiSummary,
        aiMarketingCopy: aiMarketingCopy || {
          headline: projectName.trim() || "Modelo 3D Estudio",
          tagline: "Pieza generada con ModelPop 3D lista para Bambu Lab",
          description: aiSummary,
          printTips: [
            "Altura de capa sugerida: 0,16 mm para buen detalle.",
            "Usa 12% de relleno gyroid.",
          ],
          materialSuggestion: "PLA Blanco Puro o PLA Matte Marfil",
        },
        editorParams: {
          ...DEFAULT_EDITOR_PARAMS,
          ...recommendedParams,
          meshStyle: "isolated",
          plinthShape: "none",
        },
      });
      setBuildProgress(100);
      router.push(`/editor/${project.id}`);
    } catch (err) {
      setFailedEngine(engineToUse);
      setStatusError(
        err instanceof Error ? err.message : "No se pudo crear el modelo 3D."
      );
      setBuilding(false);
    }
  }

  const filledCount = VIEW_SLOTS.filter((s) => Boolean(slots[s.key])).length;
  const activeEngineMeta = ENGINE_OPTIONS.find((e) => e.id === selectedEngine);

  // Alternative ready engines to show on failure (1-tap recovery)
  const recoveryEngines = ENGINE_OPTIONS.filter(
    (opt) => opt.id !== failedEngine && enginesMap[opt.id]?.available
  );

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
          {activeEngineMeta?.name.toUpperCase()}
        </span>
      </header>

      {/* Step 1: Category & Name */}
      <section className="tactile-card rounded-2xl p-4">
        <label className="block font-[family-name:var(--font-space-grotesk)] text-xs font-bold uppercase tracking-wider text-zinc-600">
          1. ¿Qué vas a escanear?
        </label>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {(Object.keys(CATEGORY_LABELS) as ScanCategory[]).map((key) => {
            const Icon = CATEGORY_ICONS[key];
            const selected = category === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setCategory(key);
                  const defaults: Record<ScanCategory, string> = {
                    face: "Escaneo Rostro",
                    body: "Escaneo Persona",
                    body_part: "Escaneo Mano",
                    object: "Escaneo Objeto",
                  };
                  setProjectName(defaults[key]);
                }}
                className={`flex items-center gap-1.5 rounded-xl border-2 border-[#18181B] px-2.5 py-2.5 text-left text-[11px] font-bold leading-tight transition-colors ${
                  selected
                    ? "bg-[#FF551A] text-white shadow-[0_2px_0_#18181B]"
                    : "bg-[#F3F0E8] text-[#18181B]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{CATEGORY_LABELS[key].label}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-3">
          <label
            htmlFor="project-name"
            className="block text-xs font-semibold text-zinc-700"
          >
            Nombre del modelo
          </label>
          <input
            id="project-name"
            type="text"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder="Ej: Mi mano, Busto, Figura..."
            className="mt-1 w-full rounded-xl border-2 border-[#18181B] bg-white px-3 py-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#FF551A]"
          />
        </div>
      </section>

      {/* Step 2: 4-View Guided Slots + Camera */}
      <section className="tactile-card mt-4 overflow-hidden rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="font-[family-name:var(--font-space-grotesk)] text-xs font-bold uppercase tracking-wider text-zinc-600">
            2. Las 4 vistas ({filledCount}/4)
          </span>
          <span className="text-[11px] font-semibold text-zinc-600">
            Frontal obligatoria
          </span>
        </div>

        {/* 4 View Slots */}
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

        {/* Mode selector */}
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
              <span className="mt-1 text-xs font-bold">
                Prepárate para girar despacio...
              </span>
            </div>
          )}

          {!cameraActive && (
            <div className="relative z-10 flex h-full flex-col items-center justify-center gap-2.5 bg-[#18181B]/75 p-4 text-center text-white">
              <Camera className="h-9 w-9 text-[#FF551A]" />
              <p className="max-w-[260px] text-xs text-zinc-200">
                {cameraError ||
                  "Haz de 1 a 4 fotos limpias o sube un vídeo de la galería."}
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
              Capturando 4 vistas...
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
                Capturar {VIEW_SLOTS.find((s) => s.key === activeSlot)?.label}
              </button>
            ) : captureMode === "handsfree" ? (
              <button
                type="button"
                onClick={handleHandsFreeAutoFill}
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
                    Rellenar 4 vistas en 3s (Manos libres)
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleVideoToggle}
                className={`tactile-btn flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-bold text-white ${
                  isRecording ? "bg-red-600" : "bg-[#FF551A]"
                }`}
              >
                {isRecording ? <Square className="h-4 w-4" /> : <Film className="h-4 w-4" />}
                {isRecording ? "Parar vídeo" : "Grabar giro y rellenar vistas"}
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
              ? "Extrayendo vistas..."
              : "Subir fotos o vídeo de la galería"}
            <input
              type="file"
              accept="image/*,video/*"
              multiple
              disabled={uploadingFiles}
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>
      </section>

      {/* Step 3: Multi-Engine Selector + Gemini Background Cleaning */}
      <section className="tactile-card mt-4 rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="font-[family-name:var(--font-space-grotesk)] text-xs font-bold uppercase tracking-wider text-zinc-600">
            3. Motor de creación 3D
          </span>
          <span className="text-[10px] font-bold text-[#00AE42]">
            Elige el que quieras
          </span>
        </div>

        <div className="mt-2.5 flex flex-col gap-2">
          {ENGINE_OPTIONS.map((opt) => {
            const avail = enginesMap[opt.id];
            const isSelected = selectedEngine === opt.id;
            const isReady = avail?.available;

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
                        opt.id === "hunyuan_hf"
                          ? "bg-[#00AE42] text-white"
                          : isReady
                          ? "bg-[#FDFBF7] text-[#18181B]"
                          : "bg-zinc-200 text-zinc-600"
                      }`}
                    >
                      {isReady ? opt.badge : "Falta clave"}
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
                Aísla la pieza antes de crear el 3D para evitar fallos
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

            {recoveryEngines.length > 0 && slots.front && (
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
          disabled={!slots.front || building || uploadingFiles}
          className="tactile-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[#00AE42] py-4 font-[family-name:var(--font-space-grotesk)] text-base font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Box className="h-5 w-5" />
          {building
            ? "Creando modelo 3D..."
            : !slots.front
            ? "Añade al menos la vista Frontal"
            : `Crear 3D con ${activeEngineMeta?.name || "Motor"}`}
        </button>
      </section>
    </div>
  );
}
