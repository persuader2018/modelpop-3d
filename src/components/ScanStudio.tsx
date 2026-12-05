"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Box,
  Camera,
  CheckCircle2,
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
import { saveProject } from "@/lib/storage";
import {
  CATEGORY_LABELS,
  DEFAULT_EDITOR_PARAMS,
  type CapturedMedia,
  type ModelProject,
  type ScanAnalysisResult,
  type ScanCategory,
} from "@/types/project";

const CATEGORY_ICONS: Record<ScanCategory, typeof User> = {
  face: User,
  body: Users,
  body_part: Hand,
  object: Box,
};

interface LiveMetrics {
  lightOk: boolean;
  focusOk: boolean;
  sharpness: number;
  lightLabel: string;
  focusLabel: string;
}

function measureVideoQuality(video: HTMLVideoElement): LiveMetrics {
  if (!video.videoWidth || !video.videoHeight) {
    return {
      lightOk: true,
      focusOk: true,
      sharpness: 55,
      lightLabel: "Luz OK",
      focusLabel: "Enfocado",
    };
  }
  const w = 96;
  const h = 72;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return {
      lightOk: true,
      focusOk: true,
      sharpness: 55,
      lightLabel: "Luz OK",
      focusLabel: "Enfocado",
    };
  }
  ctx.drawImage(video, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const gray = new Uint8Array(w * h);

  let lumSum = 0;
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    const g = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
    gray[i] = g;
    lumSum += g;
  }

  let edgeSum = 0;
  let edgeCount = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      edgeSum += Math.abs(gray[i + 1] - gray[i - 1]) + Math.abs(gray[i + w] - gray[i - w]);
      edgeCount++;
    }
  }

  const brightness = lumSum / (w * h);
  const sharpness = Math.min(100, Math.round((edgeSum / Math.max(1, edgeCount)) * 2.4));

  const lightOk = brightness >= 55 && brightness <= 220;
  const focusOk = sharpness >= 15;
  return {
    lightOk,
    focusOk,
    sharpness,
    lightLabel: brightness < 55 ? "Poca luz" : brightness > 220 ? "Mucha luz" : "Luz OK",
    focusLabel: focusOk ? "Enfocado" : "Quieto...",
  };
}

async function fileToCompressedDataUrl(file: File, maxDim = 960): Promise<string> {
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
    return canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function extractFramesFromVideoFile(file: File, maxFrames = 8): Promise<string[]> {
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
    const scale = Math.min(1, 960 / Math.max(vw, vh));
    canvas.width = Math.max(320, Math.round(vw * scale));
    canvas.height = Math.max(320, Math.round(vh * scale));
    const ctx = canvas.getContext("2d");

    for (let i = 0; i < maxFrames; i++) {
      const targetTime = Math.min(
        Math.max(0, duration - 0.08),
        (duration / (maxFrames + 1)) * (i + 1)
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
        frames.push(canvas.toDataURL("image/jpeg", 0.86));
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
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const handsFreeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const metricsTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [category, setCategory] = useState<ScanCategory>("body_part");
  const [projectName, setProjectName] = useState("Escaneo Mano");
  const [facingMode, setFacingMode] = useState<"environment" | "user">("user");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captureMode, setCaptureMode] = useState<"handsfree" | "video" | "photo">("handsfree");
  const [countdown, setCountdown] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [liveMetrics, setLiveMetrics] = useState<LiveMetrics>({
    lightOk: true,
    focusOk: true,
    sharpness: 60,
    lightLabel: "Luz OK",
    focusLabel: "Enfocado",
  });

  const [captures, setCaptures] = useState<CapturedMedia[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<ScanAnalysisResult | null>(null);
  const [generating, setGenerating] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const catInfo = CATEGORY_LABELS[category];
  const recommendedShots = catInfo.recommendedShots;

  const stopAllTimers = useCallback(() => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (handsFreeTimerRef.current) {
      clearInterval(handsFreeTimerRef.current);
      handsFreeTimerRef.current = null;
    }
    setCountdown(null);
    setIsRecording(false);
  }, []);

  const stopCamera = useCallback(() => {
    stopAllTimers();
    if (metricsTimerRef.current) {
      clearInterval(metricsTimerRef.current);
      metricsTimerRef.current = null;
    }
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
        "No se puede abrir la cámara aquí. Puedes subir vídeos o fotos desde tu galería."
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

      metricsTimerRef.current = setInterval(() => {
        if (!videoRef.current) return;
        setLiveMetrics(measureVideoQuality(videoRef.current));
      }, 500);
    } catch {
      setCameraError(
        "No se pudo activar la cámara (revisa permisos). También puedes subir vídeos o fotos abajo."
      );
    }
  }

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  function captureSingleFrame(source: "photo" | "video_frame", filterBlur = false) {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;

    const quality = measureVideoQuality(video);
    setLiveMetrics(quality);
    if (filterBlur && !quality.focusOk) return;

    const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.86);

    setCaptures((prev) => {
      if (prev.length >= 40) return prev;
      return [
        ...prev,
        {
          id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          dataUrl,
          source,
          angleHint: `Toma ${prev.length + 1}`,
          sharpnessScore: quality.sharpness,
          createdAt: Date.now(),
        },
      ];
    });
  }

  function startRecordingLoop(autoStopAfterMs?: number) {
    setIsRecording(true);
    captureSingleFrame("video_frame", false);
    const startedAt = Date.now();

    recordTimerRef.current = setInterval(() => {
      if (autoStopAfterMs && Date.now() - startedAt >= autoStopAfterMs) {
        stopAllTimers();
        return;
      }
      setCaptures((current) => {
        if (current.length >= 40) {
          stopAllTimers();
          return current;
        }
        return current;
      });
      captureSingleFrame("video_frame", true);
    }, 700);
  }

  function handleHandsFreeStart() {
    if (isRecording || countdown !== null) {
      stopAllTimers();
      return;
    }
    let sec = 3;
    setCountdown(sec);
    handsFreeTimerRef.current = setInterval(() => {
      sec -= 1;
      if (sec <= 0) {
        if (handsFreeTimerRef.current) {
          clearInterval(handsFreeTimerRef.current);
          handsFreeTimerRef.current = null;
        }
        setCountdown(null);
        startRecordingLoop(8500);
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
    startRecordingLoop();
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;

    setUploadingFiles(true);
    setStatusError(null);

    try {
      const added: CapturedMedia[] = [];
      for (const file of files) {
        try {
          if (file.type.startsWith("video/")) {
            const frames = await extractFramesFromVideoFile(file, 8);
            frames.forEach((dataUrl, idx) => {
              added.push({
                id: `vid-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
                dataUrl,
                source: "video_frame",
                angleHint: `Vídeo`,
                createdAt: Date.now(),
              });
            });
          } else if (file.type.startsWith("image/")) {
            const dataUrl = await fileToCompressedDataUrl(file);
            if (dataUrl) {
              added.push({
                id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                dataUrl,
                source: "upload",
                angleHint: `Foto`,
                createdAt: Date.now(),
              });
            }
          }
        } catch {
          setStatusError(
            "Uno de los vídeos o fotos no se pudo leer. Prueba con otro formato (MP4/MOV/JPG)."
          );
        }
      }

      if (added.length > 0) {
        setCaptures((prev) =>
          [...prev, ...added].slice(0, 40).map((item, i) => ({
            ...item,
            angleHint: `Toma ${i + 1}`,
          }))
        );
      }
    } finally {
      setUploadingFiles(false);
    }
  }

  async function handleAnalyzeWithAI() {
    if (captures.length === 0) return;
    setAnalyzing(true);
    setStatusError(null);
    try {
      const step = Math.max(1, Math.floor(captures.length / 8));
      const sampled = captures.filter((_, i) => i % step === 0).slice(0, 8);

      const res = await fetch("/api/scan/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          totalCaptures: captures.length,
          targetCaptures: recommendedShots,
          ring1Count: Math.min(captures.length, Math.ceil(recommendedShots / 2)),
          ring2Count: Math.max(0, captures.length - Math.ceil(recommendedShots / 2)),
          images: sampled.map((c) => ({
            dataUrl: c.dataUrl,
            angleHint: c.angleHint,
          })),
        }),
      });
      const data = (await res.json()) as ScanAnalysisResult;
      setAnalysis(data);
    } catch {
      setStatusError("No se pudo revisar con IA ahora. Puedes crear el modelo directamente.");
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleBuildModel() {
    if (captures.length === 0) return;
    stopCamera();
    setGenerating(true);
    setStatusError(null);

    try {
      const step = Math.max(1, Math.floor(captures.length / 6));
      const sampled = captures.filter((_, i) => i % step === 0).slice(0, 6);

      const res = await fetch("/api/model/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: projectName.trim() || "Mi Escaneo 3D",
          category,
          captures: sampled,
        }),
      });

      const data = await res.json();
      const bestIdx = typeof data.bestImageIndex === "number" ? data.bestImageIndex : 0;
      const heroImage = sampled[bestIdx]?.dataUrl || captures[0]?.dataUrl || null;

      const project: ModelProject = {
        id: `proj-${Date.now()}`,
        name: projectName.trim() || `Escaneo ${CATEGORY_LABELS[category].label}`,
        category,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        heroImageDataUrl: heroImage,
        captures,
        providerUsed: data.providerUsed || "local_gemini",
        aiSummary:
          data.aiSummary ||
          "Pieza recortada en 3D sin fondo alrededor, lista para ajustar e imprimir.",
        aiMarketingCopy: data.aiMarketingCopy,
        editorParams: {
          ...DEFAULT_EDITOR_PARAMS,
          ...(data.recommendedParams || {}),
          meshStyle: "isolated",
          plinthShape: "none",
        },
      };

      await saveProject(project);
      router.push(`/editor/${project.id}`);
    } catch {
      setStatusError("Ocurrió un error creando el modelo 3D. Inténtalo de nuevo.");
      setGenerating(false);
    }
  }

  const progressPct = Math.min(100, Math.round((captures.length / recommendedShots) * 100));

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
        <span className="font-[family-name:var(--font-jetbrains-mono)] text-xs font-bold uppercase tracking-wider">
          ESCANEO FÁCIL 3D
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

      {/* Helpful tip banner */}
      <div className="mt-3 rounded-2xl border-2 border-[#18181B] bg-[#FDFBF7] px-3.5 py-2.5 text-xs leading-snug text-zinc-700">
        <strong className="text-[#FF551A]">Truco para manos y objetos:</strong> usa{" "}
        <strong>Manos libres (3s)</strong>, apoya el móvil sobre la mesa con fondo liso y gira tu mano despacio delante de la cámara.
      </div>

      {/* Step 2: Camera & Unlimited Upload */}
      <section className="tactile-card mt-3 overflow-hidden rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-[family-name:var(--font-space-grotesk)] text-xs font-bold uppercase tracking-wider text-zinc-600">
            2. Graba o sube vídeos
          </span>
          <span className="font-[family-name:var(--font-jetbrains-mono)] text-xs font-bold text-[#00AE42]">
            {captures.length} tomas listas
          </span>
        </div>

        {/* Mode selector */}
        <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-xl border-2 border-[#18181B] bg-[#F3F0E8] p-1 text-[11px] font-bold">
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
        </div>

        {/* Camera viewport */}
        <div className="relative mt-3 aspect-[4/3] w-full overflow-hidden rounded-xl border-2 border-[#18181B] bg-[#18181B]">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`h-full w-full object-cover ${cameraActive ? "block" : "hidden"}`}
          />

          {/* Clean framing box */}
          <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-dashed border-white/60" />

          {countdown !== null && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/55 text-white">
              <span className="font-[family-name:var(--font-space-grotesk)] text-6xl font-bold text-[#FF551A]">
                {countdown}
              </span>
              <span className="mt-1 text-xs font-bold">Coloca tu mano o pieza...</span>
            </div>
          )}

          {!cameraActive && (
            <div className="relative z-10 flex h-full flex-col items-center justify-center gap-2.5 bg-[#18181B]/75 p-4 text-center text-white">
              <Camera className="h-9 w-9 text-[#FF551A]" />
              <p className="max-w-[260px] text-xs text-zinc-200">
                {cameraError ||
                  "Activa la cámara (frontal para manos/rostro o trasera para objetos)."}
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
            <>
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

              <div className="absolute bottom-2 left-2 right-2 z-10 flex items-center justify-between rounded-lg bg-black/65 px-3 py-1 text-[10px] font-bold text-white">
                <span className={liveMetrics.lightOk ? "text-[#00AE42]" : "text-amber-300"}>
                  {liveMetrics.lightLabel}
                </span>
                <span className={liveMetrics.focusOk ? "text-[#00AE42]" : "text-amber-300"}>
                  {liveMetrics.focusLabel}
                </span>
              </div>
            </>
          )}

          {isRecording && (
            <div className="absolute left-2.5 top-2.5 z-10 flex items-center gap-1.5 rounded-full border border-white bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white">
              <span className="h-2 w-2 animate-ping rounded-full bg-white" />
              Grabando... ({captures.length})
            </div>
          )}
        </div>

        {/* Camera Action Buttons */}
        <div className="mt-3 flex flex-col gap-2">
          {cameraActive ? (
            captureMode === "handsfree" ? (
              <button
                type="button"
                onClick={handleHandsFreeStart}
                className={`tactile-btn flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-bold text-white ${
                  isRecording || countdown !== null ? "bg-red-600" : "bg-[#FF551A]"
                }`}
              >
                {isRecording || countdown !== null ? (
                  <>
                    <Square className="h-4 w-4" />
                    Detener manos libres
                  </>
                ) : (
                  <>
                    <Timer className="h-4 w-4" />
                    Empezar en 3s (Manos libres)
                  </>
                )}
              </button>
            ) : captureMode === "video" ? (
              <button
                type="button"
                onClick={handleVideoToggle}
                className={`tactile-btn flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-bold text-white ${
                  isRecording ? "bg-red-600" : "bg-[#FF551A]"
                }`}
              >
                {isRecording ? <Square className="h-4 w-4" /> : <Film className="h-4 w-4" />}
                {isRecording ? "Parar vídeo" : "Grabar vídeo"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => captureSingleFrame("photo", false)}
                disabled={captures.length >= 40}
                className="tactile-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF551A] py-3.5 text-sm font-bold text-white disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                Hacer foto ({captures.length + 1})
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

          {/* Always-available button to append MORE videos or photos */}
          <label className="tactile-btn-sm flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#F3F0E8] py-3 text-xs font-bold">
            <ImagePlus className="h-4 w-4 text-[#18181B]" />
            {uploadingFiles
              ? "Extrayendo tomas del vídeo..."
              : captures.length > 0
              ? "Añadir más vídeos o fotos"
              : "Subir vídeos o fotos de la galería"}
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

        {/* Progress Bar */}
        <div className="mt-3">
          <div className="h-2 w-full overflow-hidden rounded-full border border-[#18181B] bg-[#E9E4D8]">
            <div
              className={`h-full transition-all duration-300 ${
                progressPct >= 100 ? "bg-[#00AE42]" : "bg-[#FF551A]"
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="mt-1 text-[11px] text-zinc-600">
            {captures.length >= recommendedShots
              ? "¡Perfecto! Tienes tomas de sobra. Puedes añadir otro vídeo si quieres o crear el 3D."
              : `Recomendado: al menos ${recommendedShots} tomas o 1–2 vídeos cortos.`}
          </p>
        </div>

        {/* Captured Thumbnails */}
        {captures.length > 0 && (
          <div className="mt-3">
            <div className="mb-2 flex items-center justify-between text-xs font-bold">
              <span>Capturas guardadas ({captures.length}/40)</span>
              <button
                type="button"
                onClick={() => {
                  setCaptures([]);
                  setAnalysis(null);
                }}
                className="text-red-600 underline"
              >
                Vaciar
              </button>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {captures.map((cap, idx) => (
                <div
                  key={cap.id}
                  className="relative aspect-square overflow-hidden rounded-lg border-2 border-[#18181B] bg-zinc-200"
                >
                  <img
                    src={cap.dataUrl}
                    alt={`Toma ${idx + 1}`}
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setCaptures((prev) => prev.filter((item) => item.id !== cap.id))
                    }
                    className="absolute right-0.5 top-0.5 rounded bg-[#18181B]/80 p-0.5 text-white"
                    title="Borrar toma"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Step 3: Gemini Review & Build */}
      <section className="mt-4 flex flex-col gap-3">
        {captures.length > 0 && (
          <button
            type="button"
            onClick={handleAnalyzeWithAI}
            disabled={analyzing || generating}
            className="tactile-btn-sm flex w-full items-center justify-center gap-2 rounded-xl bg-[#FDFBF7] py-3 text-sm font-bold text-[#18181B] disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4 text-[#FF551A]" />
            {analyzing ? "IA revisando calidad..." : "Revisar tomas con IA (opcional)"}
          </button>
        )}

        {analysis && (
          <div className="tactile-card rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className={`h-5 w-5 ${
                    analysis.readyToBuild ? "text-[#00AE42]" : "text-[#FF551A]"
                  }`}
                />
                <span className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold">
                  Puntuación: {analysis.score}/100
                </span>
              </div>
              <span className="rounded-full border border-[#18181B] bg-[#F3F0E8] px-2 py-0.5 text-[10px] font-bold">
                {analysis.source === "gemini" ? "Gemini IA" : "Asistente"}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-800">
              {analysis.guidanceMessage}
            </p>
          </div>
        )}

        {statusError && (
          <div className="rounded-xl border-2 border-red-600 bg-red-50 p-3 text-xs font-semibold text-red-700">
            {statusError}
          </div>
        )}

        <button
          type="button"
          onClick={handleBuildModel}
          disabled={captures.length === 0 || generating || uploadingFiles}
          className="tactile-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[#00AE42] py-4 font-[family-name:var(--font-space-grotesk)] text-base font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Box className="h-5 w-5" />
          {generating
            ? "Recortando fondo y creando 3D..."
            : captures.length === 0
            ? "Graba o sube un vídeo primero"
            : `Crear modelo 3D (${captures.length} tomas)`}
        </button>
      </section>
    </div>
  );
}
