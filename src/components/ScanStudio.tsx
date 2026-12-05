"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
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
  Sun,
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
  brightness: number; // 0..255
  sharpness: number; // 0..100
  motion: number; // 0..100
  lightStatus: "dark" | "ok" | "bright";
  focusStatus: "blurry" | "ok";
  motionStatus: "still" | "steady" | "fast";
}

const DEFAULT_METRICS: LiveMetrics = {
  brightness: 128,
  sharpness: 55,
  motion: 5,
  lightStatus: "ok",
  focusStatus: "ok",
  motionStatus: "steady",
};

function computeFrameMetrics(
  video: HTMLVideoElement,
  prevGray: Uint8Array | null
): { metrics: LiveMetrics; gray: Uint8Array } | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  const w = 96;
  const h = 72;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const gray = new Uint8Array(w * h);

  let lumSum = 0;
  let motionDiffSum = 0;
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    const g = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
    gray[i] = g;
    lumSum += g;
    if (prevGray && prevGray.length === gray.length) {
      motionDiffSum += Math.abs(g - prevGray[i]);
    }
  }

  // Simple gradient sharpness over interior pixels
  let edgeSum = 0;
  let edgeCount = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = Math.abs(gray[i + 1] - gray[i - 1]);
      const gy = Math.abs(gray[i + w] - gray[i - w]);
      edgeSum += gx + gy;
      edgeCount++;
    }
  }

  const brightness = Math.round(lumSum / (w * h));
  const avgEdge = edgeSum / Math.max(1, edgeCount);
  const sharpness = Math.min(100, Math.round(avgEdge * 2.4));
  const motion = prevGray ? Math.min(100, Math.round((motionDiffSum / (w * h)) * 2.5)) : 4;

  const lightStatus =
    brightness < 58 ? "dark" : brightness > 218 ? "bright" : "ok";
  const focusStatus = sharpness < 18 ? "blurry" : "ok";
  const motionStatus =
    motion > 34 ? "fast" : motion < 2 ? "still" : "steady";

  return {
    metrics: {
      brightness,
      sharpness,
      motion,
      lightStatus,
      focusStatus,
      motionStatus,
    },
    gray,
  };
}

async function fileToCompressedDataUrl(file: File, maxDim = 900): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("No se pudo cargar la imagen"));
      el.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function extractFramesFromVideoFile(file: File, maxFrames = 12): Promise<string[]> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("Vídeo no compatible"));
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 4;
    const frames: string[] = [];
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 900 / Math.max(video.videoWidth || 720, video.videoHeight || 720));
    canvas.width = Math.max(320, Math.round((video.videoWidth || 720) * scale));
    canvas.height = Math.max(320, Math.round((video.videoHeight || 720) * scale));
    const ctx = canvas.getContext("2d");

    for (let i = 0; i < maxFrames; i++) {
      const targetTime = Math.min(duration - 0.1, (duration / (maxFrames + 1)) * (i + 1));
      video.currentTime = Math.max(0, targetTime);
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
      });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        frames.push(canvas.toDataURL("image/jpeg", 0.84));
      }
    }
    return frames;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function SectorRingHud({
  totalSectors,
  coveredCount,
  ringLevel,
  category,
  isRecording,
}: {
  totalSectors: number;
  coveredCount: number;
  ringLevel: 1 | 2;
  category: ScanCategory;
  isRecording: boolean;
}) {
  const perRing = totalSectors / 2;
  const activeSector = Math.min(totalSectors - 1, coveredCount);
  const radius = 84;
  const cx = 110;
  const cy = 110;

  return (
    <svg
      viewBox="0 0 220 220"
      className="pointer-events-none absolute inset-0 m-auto h-[88%] w-[88%]"
    >
      {/* Category framing silhouette */}
      {category === "face" && (
        <g stroke="#FDFBF7" strokeWidth="1.6" strokeDasharray="5 4" fill="none" opacity="0.8">
          <ellipse cx="110" cy="94" rx="34" ry="44" />
          <path d="M 64 176 Q 110 140 156 176" />
        </g>
      )}
      {category === "body" && (
        <g stroke="#FDFBF7" strokeWidth="1.6" strokeDasharray="5 4" fill="none" opacity="0.8">
          <circle cx="110" cy="54" r="15" />
          <rect x="82" y="72" width="56" height="96" rx="18" />
        </g>
      )}
      {category === "body_part" && (
        <g stroke="#FDFBF7" strokeWidth="1.6" strokeDasharray="5 4" fill="none" opacity="0.8">
          <rect x="70" y="64" width="80" height="92" rx="26" />
          <circle cx="110" cy="110" r="14" />
        </g>
      )}
      {category === "object" && (
        <g stroke="#FDFBF7" strokeWidth="1.6" strokeDasharray="5 4" fill="none" opacity="0.8">
          <rect x="64" y="64" width="92" height="92" rx="12" />
          <line x1="110" y1="54" x2="110" y2="166" opacity="0.5" />
          <line x1="54" y1="110" x2="166" y2="110" opacity="0.5" />
        </g>
      )}

      {/* Outer Ring (Nivel 1: Altura media) & Inner Ring (Nivel 2: Picado 45°) */}
      {Array.from({ length: perRing }).map((_, idx) => {
        const startAngle = ((idx * 360) / perRing - 90) * (Math.PI / 180);
        const endAngle = (((idx + 1) * 360) / perRing - 95) * (Math.PI / 180);

        const r1 = radius;
        const x1 = cx + r1 * Math.cos(startAngle);
        const y1 = cy + r1 * Math.sin(startAngle);
        const x2 = cx + r1 * Math.cos(endAngle);
        const y2 = cy + r1 * Math.sin(endAngle);

        const done1 = idx < Math.min(perRing, coveredCount);
        const current1 = ringLevel === 1 && idx === activeSector;

        const r2 = radius - 14;
        const ix1 = cx + r2 * Math.cos(startAngle);
        const iy1 = cy + r2 * Math.sin(startAngle);
        const ix2 = cx + r2 * Math.cos(endAngle);
        const iy2 = cy + r2 * Math.sin(endAngle);

        const done2 = idx + perRing < coveredCount;
        const current2 = ringLevel === 2 && idx + perRing === activeSector;

        return (
          <g key={idx}>
            <path
              d={`M ${x1} ${y1} A ${r1} ${r1} 0 0 1 ${x2} ${y2}`}
              fill="none"
              stroke={done1 ? "#00AE42" : current1 ? "#FF551A" : "rgba(255,255,255,0.35)"}
              strokeWidth={current1 ? "6" : "4.5"}
              strokeLinecap="round"
              className={current1 ? "animate-pulse" : ""}
            />
            <path
              d={`M ${ix1} ${iy1} A ${r2} ${r2} 0 0 1 ${ix2} ${iy2}`}
              fill="none"
              stroke={done2 ? "#00AE42" : current2 ? "#FF551A" : "rgba(255,255,255,0.22)"}
              strokeWidth={current2 ? "5" : "3.5"}
              strokeLinecap="round"
              className={current2 ? "animate-pulse" : ""}
            />
          </g>
        );
      })}

      {isRecording && (
        <circle
          cx={cx}
          cy={cy}
          r={radius + 9}
          fill="none"
          stroke="#FF551A"
          strokeWidth="1.5"
          strokeDasharray="6 6"
          className="animate-pulse-radar"
        />
      )}
    </svg>
  );
}

export function ScanStudio() {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const metricsTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const prevGrayRef = useRef<Uint8Array | null>(null);

  const [category, setCategory] = useState<ScanCategory>("face");
  const [projectName, setProjectName] = useState("Escaneo Rostro");
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captureMode, setCaptureMode] = useState<"photo" | "video">("photo");
  const [isRecording, setIsRecording] = useState(false);
  const [liveMetrics, setLiveMetrics] = useState<LiveMetrics>(DEFAULT_METRICS);
  const [skippedBlurry, setSkippedBlurry] = useState(0);

  const [captures, setCaptures] = useState<CapturedMedia[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<ScanAnalysisResult | null>(null);
  const [generating, setGenerating] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const catInfo = CATEGORY_LABELS[category];
  const recommendedShots = catInfo.recommendedShots;
  const perRing = catInfo.ringSectors;
  const ring1Count = Math.min(perRing, captures.length);
  const ring2Count = Math.max(0, captures.length - perRing);
  const currentRingLevel: 1 | 2 = captures.length < perRing ? 1 : 2;

  const stopCamera = useCallback(() => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (metricsTimerRef.current) {
      clearInterval(metricsTimerRef.current);
      metricsTimerRef.current = null;
    }
    setIsRecording(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  async function startCamera(nextFacing: "environment" | "user" = facingMode) {
    stopCamera();
    setCameraError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Tu navegador no permite cámara directa aquí. Puedes subir fotos o vídeo desde tu galería."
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
        const result = computeFrameMetrics(videoRef.current, prevGrayRef.current);
        if (result) {
          prevGrayRef.current = result.gray;
          setLiveMetrics(result.metrics);
        }
      }, 450);
    } catch {
      setCameraError(
        "No se pudo activar la cámara (revisa los permisos). También puedes subir fotos o un vídeo desde la galería."
      );
    }
  }

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const liveInstruction = useMemo(() => {
    if (captures.length >= recommendedShots) {
      return "¡Anillo completo! Ya puedes revisar con IA o crear tu modelo 3D.";
    }
    if (cameraActive && liveMetrics.lightStatus === "dark") {
      return "Falta luz: acércate a una ventana o enciende una luz suave.";
    }
    if (cameraActive && liveMetrics.focusStatus === "blurry") {
      return "Imagen algo borrosa: mantén el pulso firme 1 segundo.";
    }
    if (cameraActive && liveMetrics.motionStatus === "fast") {
      return "Vas demasiado rápido: gira más despacio alrededor de la pieza.";
    }
    if (captures.length < perRing) {
      const deg = Math.round((captures.length / perRing) * 360);
      return `Nivel 1 (altura media) · Toma ${captures.length + 1}/${perRing} (~${deg}°)`;
    }
    const idx2 = captures.length - perRing;
    const deg2 = Math.round((idx2 / perRing) * 360);
    return `Nivel 2 (desde arriba 45°) · Toma ${idx2 + 1}/${perRing} (~${deg2}°)`;
  }, [captures.length, recommendedShots, cameraActive, liveMetrics, perRing]);

  function captureSingleFrame(source: "photo" | "video_frame", autoFilterBlur = false) {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;

    const quality = computeFrameMetrics(video, prevGrayRef.current);
    if (quality) {
      prevGrayRef.current = quality.gray;
      setLiveMetrics(quality.metrics);
      if (autoFilterBlur && (quality.metrics.sharpness < 16 || quality.metrics.motion > 42)) {
        setSkippedBlurry((n) => n + 1);
        return;
      }
    }

    const scale = Math.min(1, 900 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);

    setCaptures((prev) => {
      if (prev.length >= 24) return prev;
      const idx = prev.length;
      const level: 1 | 2 = idx < perRing ? 1 : 2;
      const sector = idx < perRing ? idx : idx - perRing;
      const deg = Math.round((sector / perRing) * 360);
      return [
        ...prev,
        {
          id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          dataUrl,
          source,
          angleHint: `N${level} · ${deg}°`,
          ringLevel: level,
          sectorIndex: sector,
          sharpnessScore: quality?.metrics.sharpness ?? 60,
          createdAt: Date.now(),
        },
      ];
    });
  }

  function handleVideoToggle() {
    if (isRecording) {
      if (recordTimerRef.current) {
        clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      setIsRecording(false);
      return;
    }

    setSkippedBlurry(0);
    setIsRecording(true);
    captureSingleFrame("video_frame", false);
    recordTimerRef.current = setInterval(() => {
      setCaptures((current) => {
        if (current.length >= 24) {
          if (recordTimerRef.current) {
            clearInterval(recordTimerRef.current);
            recordTimerRef.current = null;
          }
          setIsRecording(false);
          return current;
        }
        return current;
      });
      captureSingleFrame("video_frame", true);
    }, 650);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setStatusError(null);

    const newItems: CapturedMedia[] = [];
    for (const file of files) {
      try {
        if (file.type.startsWith("video/")) {
          const frames = await extractFramesFromVideoFile(file, 12);
          frames.forEach((dataUrl, idx) => {
            const totalIdx = captures.length + newItems.length;
            const level: 1 | 2 = totalIdx < perRing ? 1 : 2;
            const sector = totalIdx < perRing ? totalIdx : totalIdx - perRing;
            newItems.push({
              id: `vid-${Date.now()}-${idx}`,
              dataUrl,
              source: "video_frame",
              angleHint: `N${level} · ${Math.round((sector / perRing) * 360)}°`,
              ringLevel: level,
              sectorIndex: sector,
              createdAt: Date.now(),
            });
          });
        } else if (file.type.startsWith("image/")) {
          const dataUrl = await fileToCompressedDataUrl(file);
          if (dataUrl) {
            const totalIdx = captures.length + newItems.length;
            const level: 1 | 2 = totalIdx < perRing ? 1 : 2;
            const sector = totalIdx < perRing ? totalIdx : totalIdx - perRing;
            newItems.push({
              id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              dataUrl,
              source: "upload",
              angleHint: `N${level} · ${Math.round((sector / perRing) * 360)}°`,
              ringLevel: level,
              sectorIndex: sector,
              createdAt: Date.now(),
            });
          }
        }
      } catch {
        setStatusError("Alguno de los archivos no se pudo leer. Prueba con JPG, PNG o MP4.");
      }
    }

    setCaptures((prev) => [...prev, ...newItems].slice(0, 24));
    e.target.value = "";
  }

  async function handleAnalyzeWithAI() {
    if (captures.length === 0) return;
    setAnalyzing(true);
    setStatusError(null);
    try {
      // Sample up to 8 evenly distributed shots across the scan
      const step = Math.max(1, Math.floor(captures.length / 8));
      const sampled = captures.filter((_, i) => i % step === 0).slice(0, 8);

      const res = await fetch("/api/scan/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          totalCaptures: captures.length,
          targetCaptures: recommendedShots,
          ring1Count,
          ring2Count,
          images: sampled.map((c) => ({
            dataUrl: c.dataUrl,
            angleHint: c.angleHint,
          })),
        }),
      });
      const data = (await res.json()) as ScanAnalysisResult;
      setAnalysis(data);
    } catch {
      setStatusError("No se pudo contactar con la IA para revisar. Puedes añadir más tomas o continuar.");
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
          "Escaneo optimizado con IA y listo para ajustar en el editor 3D.",
        aiMarketingCopy: data.aiMarketingCopy,
        editorParams: {
          ...DEFAULT_EDITOR_PARAMS,
          ...(data.recommendedParams || {}),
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
          ESCANEO GUIADO 360°
        </span>
      </header>

      {/* Step 1: Category & Name */}
      <section className="tactile-card animate-fade-up rounded-2xl p-4">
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
                  setProjectName(`Escaneo ${CATEGORY_LABELS[key].label.split(" ")[0]}`);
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
            Nombre de la pieza
          </label>
          <input
            id="project-name"
            type="text"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder="Ej: Busto de papá, Mano, Figura..."
            className="mt-1 w-full rounded-xl border-2 border-[#18181B] bg-white px-3 py-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#FF551A]"
          />
        </div>
      </section>

      {/* Visual Guide + Progress Bar */}
      <section className="mt-4 overflow-hidden rounded-2xl border-2 border-[#18181B] bg-[#FDFBF7] p-3">
        <div className="flex items-center gap-3">
          <img
            src="/assets/scan-guide.png"
            alt="Guía visual de escaneo 360"
            className="h-14 w-20 shrink-0 rounded-lg border border-[#18181B] object-cover"
          />
          <div className="flex-1 text-xs leading-snug">
            <div className="flex items-center justify-between font-bold">
              <span>{catInfo.label}</span>
              <span className="font-[family-name:var(--font-jetbrains-mono)] text-[#FF551A]">
                {captures.length}/{recommendedShots}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-600">{catInfo.subtitle}</p>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full border border-[#18181B] bg-[#E9E4D8]">
              <div
                className={`h-full transition-all duration-300 ${
                  progressPct >= 100 ? "bg-[#00AE42]" : "bg-[#FF551A]"
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Step 2: Guided Live Camera / Upload */}
      <section className="tactile-card mt-4 overflow-hidden rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="font-[family-name:var(--font-space-grotesk)] text-xs font-bold uppercase tracking-wider text-zinc-600">
            2. Cámara guiada 360°
          </span>
          <div className="flex rounded-lg border-2 border-[#18181B] bg-[#F3F0E8] p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setCaptureMode("photo")}
              className={`rounded-md px-2.5 py-1 ${
                captureMode === "photo" ? "bg-[#18181B] text-white" : ""
              }`}
            >
              Foto paso a paso
            </button>
            <button
              type="button"
              onClick={() => setCaptureMode("video")}
              className={`rounded-md px-2.5 py-1 ${
                captureMode === "video" ? "bg-[#18181B] text-white" : ""
              }`}
            >
              Vídeo 360°
            </button>
          </div>
        </div>

        {/* Live Instruction Banner */}
        <div className="mt-2.5 flex items-center gap-2 rounded-xl border-2 border-[#18181B] bg-[#F3F0E8] px-3 py-2 text-xs font-semibold">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              captures.length >= recommendedShots
                ? "bg-[#00AE42]"
                : "bg-[#FF551A] animate-pulse"
            }`}
          />
          <span>{liveInstruction}</span>
        </div>

        {/* Camera viewport with 360 Sector Ring & Silhouette HUD */}
        <div className="relative mt-3 aspect-[4/3] w-full overflow-hidden rounded-xl border-2 border-[#18181B] bg-[#18181B]">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`h-full w-full object-cover ${cameraActive ? "block" : "hidden"}`}
          />

          <SectorRingHud
            totalSectors={recommendedShots}
            coveredCount={captures.length}
            ringLevel={currentRingLevel}
            category={category}
            isRecording={isRecording}
          />

          {!cameraActive && (
            <div className="relative z-10 flex h-full flex-col items-center justify-center gap-2.5 bg-[#18181B]/75 p-4 text-center text-white">
              <Camera className="h-9 w-9 text-[#FF551A]" />
              <p className="max-w-[260px] text-xs text-zinc-200">
                {cameraError ||
                  "Activa la cámara para ver el anillo 360° en vivo, los medidores de luz/enfoque y completar los 2 niveles de altura."}
              </p>
              <button
                type="button"
                onClick={() => startCamera(facingMode)}
                className="tactile-btn-sm rounded-xl bg-[#FF551A] px-4 py-2 text-xs font-bold text-white"
              >
                Activar cámara guiada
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
                className="absolute right-2.5 top-2.5 z-10 rounded-lg border-2 border-[#18181B] bg-[#FDFBF7]/90 p-2 text-[#18181B]"
                title="Cambiar cámara frontal/trasera"
              >
                <RefreshCw className="h-4 w-4" />
              </button>

              {/* Live Quality Meters */}
              <div className="absolute bottom-2 left-2 right-2 z-10 flex items-center justify-between gap-1.5 rounded-lg border border-white/25 bg-black/65 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-xs">
                <span className="flex items-center gap-1">
                  <Sun className="h-3 w-3 text-[#FFB800]" />
                  {liveMetrics.lightStatus === "ok"
                    ? "Luz OK"
                    : liveMetrics.lightStatus === "dark"
                    ? "Poca luz"
                    : "Mucha luz"}
                </span>
                <span
                  className={
                    liveMetrics.focusStatus === "ok" ? "text-[#00AE42]" : "text-amber-300"
                  }
                >
                  {liveMetrics.focusStatus === "ok" ? "Enfoque nítido" : "Algo borroso"}
                </span>
                <span>
                  {liveMetrics.motionStatus === "fast"
                    ? "Más despacio"
                    : liveMetrics.motionStatus === "steady"
                    ? "Giro ideal"
                    : "Quieto"}
                </span>
              </div>
            </>
          )}

          {isRecording && (
            <div className="absolute left-2.5 top-2.5 z-10 flex items-center gap-1.5 rounded-full border border-white bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white">
              <span className="h-2 w-2 animate-ping rounded-full bg-white" />
              Auto-captura ({captures.length}/24)
            </div>
          )}
        </div>

        {skippedBlurry > 0 && (
          <p className="mt-2 flex items-center gap-1 text-[11px] font-medium text-amber-700">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            Descartados {skippedBlurry} fotogramas movidos automáticamente para no estropear el 3D.
          </p>
        )}

        {/* Camera Action Buttons */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          {cameraActive ? (
            captureMode === "photo" ? (
              <button
                type="button"
                onClick={() => captureSingleFrame("photo", false)}
                disabled={captures.length >= 24}
                className="tactile-btn flex items-center justify-center gap-2 rounded-xl bg-[#FF551A] py-3 text-sm font-bold text-white disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                Capturar sector ({captures.length + 1})
              </button>
            ) : (
              <button
                type="button"
                onClick={handleVideoToggle}
                className={`tactile-btn flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white ${
                  isRecording ? "bg-red-600" : "bg-[#FF551A]"
                }`}
              >
                {isRecording ? <Square className="h-4 w-4" /> : <Film className="h-4 w-4" />}
                {isRecording ? "Parar vídeo 360°" : "Iniciar giro 360°"}
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={() => startCamera(facingMode)}
              className="tactile-btn-sm flex items-center justify-center gap-2 rounded-xl bg-[#FDFBF7] py-3 text-xs font-bold"
            >
              <Camera className="h-4 w-4 text-[#FF551A]" />
              Usar cámara
            </button>
          )}

          <label className="tactile-btn-sm flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#F3F0E8] py-3 text-xs font-bold">
            <ImagePlus className="h-4 w-4 text-[#18181B]" />
            Subir fotos/vídeo
            <input
              type="file"
              accept="image/*,video/*"
              multiple
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>

        {/* Captured Thumbnails */}
        {captures.length > 0 && (
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between text-xs font-bold">
              <span>
                Capturas ({captures.length}/24) · N1: {ring1Count}/{perRing} · N2:{" "}
                {ring2Count}/{perRing}
              </span>
              <button
                type="button"
                onClick={() => {
                  setCaptures([]);
                  setAnalysis(null);
                  setSkippedBlurry(0);
                }}
                className="text-red-600 underline"
              >
                Vaciar
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2">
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
                    className="absolute right-1 top-1 rounded bg-[#18181B]/80 p-1 text-white"
                    title="Borrar toma"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                  <span className="absolute bottom-0 left-0 right-0 bg-[#18181B]/80 px-1 py-0.5 text-center font-[family-name:var(--font-jetbrains-mono)] text-[8px] font-bold text-white">
                    {cap.angleHint}
                  </span>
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
            {analyzing ? "Gemini evaluando cobertura 360°..." : "Comprobar cobertura con IA"}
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
                  Puntuación de escaneo: {analysis.score}/100
                </span>
              </div>
              <span className="rounded-full border border-[#18181B] bg-[#F3F0E8] px-2 py-0.5 text-[10px] font-bold">
                {analysis.source === "gemini" ? "Gemini IA" : "Asistente"}
              </span>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-zinc-800">
              {analysis.guidanceMessage}
            </p>

            {analysis.missingAngles.length > 0 && (
              <p className="mt-2 text-xs font-semibold text-[#FF551A]">
                Recomendado añadir: {analysis.missingAngles.join(", ")}
              </p>
            )}

            {analysis.tips.length > 0 && (
              <ul className="mt-2 space-y-1 text-[11px] text-zinc-600">
                {analysis.tips.map((tip, i) => (
                  <li key={i}>• {tip}</li>
                ))}
              </ul>
            )}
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
          disabled={captures.length === 0 || generating}
          className="tactile-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[#00AE42] py-4 font-[family-name:var(--font-space-grotesk)] text-base font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Box className="h-5 w-5" />
          {generating
            ? "Analizando ángulos y generando 3D..."
            : captures.length === 0
            ? "Haz o sube tomas para empezar"
            : captures.length < 4
            ? `Crear modelo 3D (${captures.length} tomas — mejor ≥ 6)`
            : `Crear modelo 3D con ${captures.length} tomas`}
        </button>
      </section>
    </div>
  );
}
