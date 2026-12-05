"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Film,
  ImagePlus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  User,
  Users,
  Hand,
  Box,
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

const ANGLE_HINTS = ["Frontal", "Perfil izquierdo", "Perfil derecho", "Trasera / Superior"];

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

async function extractFramesFromVideoFile(file: File, maxFrames = 5): Promise<string[]> {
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

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 3;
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

export function ScanStudio() {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [category, setCategory] = useState<ScanCategory>("face");
  const [projectName, setProjectName] = useState("Escaneo Rostro");
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captureMode, setCaptureMode] = useState<"photo" | "video">("photo");
  const [isRecording, setIsRecording] = useState(false);

  const [captures, setCaptures] = useState<CapturedMedia[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<ScanAnalysisResult | null>(null);
  const [generating, setGenerating] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  function stopCamera() {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    setIsRecording(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }

  async function startCamera(nextFacing: "environment" | "user" = facingMode) {
    stopCamera();
    setCameraError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Tu navegador no permite cámara directa aquí. Puedes subir fotos o vídeo desde tu galería.");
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
        "No se pudo activar la cámara (revisa los permisos). También puedes subir fotos o un vídeo desde la galería."
      );
    }
  }

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  function captureSingleFrame(source: "photo" | "video_frame") {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;

    const scale = Math.min(1, 900 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);

    setCaptures((prev) => {
      const hint = ANGLE_HINTS[prev.length % ANGLE_HINTS.length];
      return [
        ...prev,
        {
          id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          dataUrl,
          source,
          angleHint: hint,
          createdAt: Date.now(),
        },
      ].slice(0, 12);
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

    setIsRecording(true);
    captureSingleFrame("video_frame");
    recordTimerRef.current = setInterval(() => {
      captureSingleFrame("video_frame");
    }, 850);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setStatusError(null);

    const newItems: CapturedMedia[] = [];
    for (const file of files) {
      try {
        if (file.type.startsWith("video/")) {
          const frames = await extractFramesFromVideoFile(file, 5);
          frames.forEach((dataUrl, idx) => {
            newItems.push({
              id: `vid-${Date.now()}-${idx}`,
              dataUrl,
              source: "video_frame",
              angleHint: ANGLE_HINTS[(captures.length + newItems.length) % ANGLE_HINTS.length],
              createdAt: Date.now(),
            });
          });
        } else if (file.type.startsWith("image/")) {
          const dataUrl = await fileToCompressedDataUrl(file);
          if (dataUrl) {
            newItems.push({
              id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              dataUrl,
              source: "upload",
              angleHint: ANGLE_HINTS[(captures.length + newItems.length) % ANGLE_HINTS.length],
              createdAt: Date.now(),
            });
          }
        }
      } catch {
        setStatusError("Alguno de los archivos no se pudo leer. Prueba con JPG, PNG o MP4.");
      }
    }

    setCaptures((prev) => [...prev, ...newItems].slice(0, 12));
    e.target.value = "";
  }

  async function handleAnalyzeWithAI() {
    if (captures.length === 0) return;
    setAnalyzing(true);
    setStatusError(null);
    try {
      const res = await fetch("/api/scan/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          images: captures.slice(0, 6).map((c) => ({
            dataUrl: c.dataUrl,
            angleHint: c.angleHint,
          })),
        }),
      });
      const data = (await res.json()) as ScanAnalysisResult;
      setAnalysis(data);
    } catch {
      setStatusError("No se pudo contactar con la IA para revisar. Puedes añadir otra foto o continuar.");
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
      const res = await fetch("/api/model/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: projectName.trim() || "Mi Escaneo 3D",
          category,
          captures: captures.slice(0, 6),
        }),
      });

      const data = await res.json();
      const bestIdx = typeof data.bestImageIndex === "number" ? data.bestImageIndex : 0;
      const heroImage = captures[bestIdx]?.dataUrl || captures[0]?.dataUrl || null;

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

  const catInfo = CATEGORY_LABELS[category];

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
          ASISTENTE DE ESCANEO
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

      {/* Visual Guide */}
      <section className="mt-4 overflow-hidden rounded-2xl border-2 border-[#18181B] bg-[#FDFBF7]">
        <div className="flex items-center gap-3 p-3">
          <img
            src="/assets/scan-guide.png"
            alt="Guía visual de escaneo 360"
            className="h-16 w-24 shrink-0 rounded-lg border border-[#18181B] object-cover"
          />
          <div className="text-xs leading-snug">
            <p className="font-bold text-[#18181B]">{catInfo.label}</p>
            <p className="mt-0.5 text-zinc-600">
              {catInfo.subtitle}. Haz al menos{" "}
              <strong>{catInfo.recommendedShots} tomas</strong> (o un vídeo girando despacio).
            </p>
          </div>
        </div>
      </section>

      {/* Step 2: Camera / Upload */}
      <section className="tactile-card mt-4 overflow-hidden rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="font-[family-name:var(--font-space-grotesk)] text-xs font-bold uppercase tracking-wider text-zinc-600">
            2. Captura (Fotos o Vídeo)
          </span>
          <div className="flex rounded-lg border-2 border-[#18181B] bg-[#F3F0E8] p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setCaptureMode("photo")}
              className={`rounded-md px-2.5 py-1 ${
                captureMode === "photo" ? "bg-[#18181B] text-white" : ""
              }`}
            >
              Fotos
            </button>
            <button
              type="button"
              onClick={() => setCaptureMode("video")}
              className={`rounded-md px-2.5 py-1 ${
                captureMode === "video" ? "bg-[#18181B] text-white" : ""
              }`}
            >
              Vídeo
            </button>
          </div>
        </div>

        {/* Camera viewport */}
        <div className="relative mt-3 aspect-[4/3] w-full overflow-hidden rounded-xl border-2 border-[#18181B] bg-[#18181B]">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`h-full w-full object-cover ${cameraActive ? "block" : "hidden"}`}
          />
          {!cameraActive && (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-white">
              <Camera className="h-10 w-10 text-[#FF551A]" />
              <p className="text-xs text-zinc-300">
                {cameraError || "Activa la cámara para fotografiar o grabar un vídeo girando alrededor."}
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
              className="absolute right-2.5 top-2.5 rounded-lg border-2 border-[#18181B] bg-[#FDFBF7]/90 p-2 text-[#18181B]"
              title="Cambiar cámara frontal/trasera"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          )}

          {isRecording && (
            <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5 rounded-full border border-white bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white">
              <span className="h-2 w-2 animate-ping rounded-full bg-white" />
              Capturando ángulos...
            </div>
          )}
        </div>

        {/* Camera Action Buttons */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          {cameraActive ? (
            captureMode === "photo" ? (
              <button
                type="button"
                onClick={() => captureSingleFrame("photo")}
                className="tactile-btn flex items-center justify-center gap-2 rounded-xl bg-[#FF551A] py-3 text-sm font-bold text-white"
              >
                <Camera className="h-4 w-4" />
                Hacer foto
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
                {isRecording ? "Parar vídeo" : "Grabar giro"}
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
              <span>Capturas ({captures.length}/12)</span>
              <button
                type="button"
                onClick={() => {
                  setCaptures([]);
                  setAnalysis(null);
                }}
                className="text-red-600 underline"
              >
                Vaciar todas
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
                  <span className="absolute bottom-0 left-0 right-0 bg-[#18181B]/75 px-1 py-0.5 text-center text-[9px] font-bold text-white">
                    #{idx + 1}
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
            {analyzing ? "Gemini revisando tomas..." : "Revisar tomas con IA"}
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
                  Calidad del escaneo: {analysis.score}/100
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
                Faltaría añadir: {analysis.missingAngles.join(", ")}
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
            ? "Mejorando con IA y creando 3D..."
            : captures.length === 0
            ? "Haz o sube al menos 1 captura"
            : "Crear modelo 3D y abrir editor"}
        </button>
      </section>
    </div>
  );
}
