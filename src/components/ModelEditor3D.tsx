"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as THREE from "three";
import {
  ArrowLeft,
  Check,
  Layers,
  Maximize2,
  Move3D,
  Palette,
  Printer,
  RotateCw,
  Scissors,
  Send,
  Sliders,
  Sparkles,
  Undo2,
  Wand2,
} from "lucide-react";
import { ExportSheet } from "@/components/ExportSheet";
import { ModelViewport3D } from "@/components/ModelViewport3D";
import { getProject, saveProject } from "@/lib/storage";
import { calculatePrintStats } from "@/lib/three/exporters";
import {
  buildPrintableMeshFromGlb,
  parseGlbBlobToNormalizedGeometry,
} from "@/lib/three/glbLoader";
import {
  buildPrintableMesh,
  extractSubjectFieldsFromImage,
  type SubjectFields,
} from "@/lib/three/meshBuilder";
import {
  BAMBU_PRINTERS,
  FILAMENT_SWATCHES,
  type BambuPrinterModel,
  type EditorParams,
  type ModelProject,
  type PlinthShape,
} from "@/types/project";

type EditorTab = "ai" | "clip" | "transform" | "scale" | "colors" | "finish";

const TABS: Array<{ id: EditorTab; label: string; icon: typeof Sparkles }> = [
  { id: "ai", label: "Editar IA", icon: Sparkles },
  { id: "clip", label: "Recorte", icon: Scissors },
  { id: "transform", label: "Girar/Mover", icon: Move3D },
  { id: "scale", label: "Escala", icon: Maximize2 },
  { id: "colors", label: "Colores", icon: Palette },
  { id: "finish", label: "Peana/Pulido", icon: Layers },
];

const ONE_TAP_PRESETS: Array<{
  label: string;
  patch: Partial<EditorParams>;
  note: string;
}> = [
  {
    label: "Quitar fallos",
    patch: {
      removeIslands: true,
      spikeFilter: true,
      smoothingPasses: 4,
    },
    note: "Fallos eliminados, fragmentos sueltos limpiados y superficie pulida.",
  },
  {
    label: "Aplanar y centrar",
    patch: {
      clipBottomPct: 6,
      rotXDeg: 0,
      rotZDeg: 0,
      posXMm: 0,
      posYMm: 0,
      posZMm: 0,
    },
    note: "Base inferior nivelada y pieza centrada sobre la cama.",
  },
  {
    label: "Blanco A1 mini",
    patch: {
      printerModel: "A1_MINI",
      targetHeightMm: 110,
      baseColor: "#FFFFFF",
      plinthShape: "none",
      posXMm: 0,
      posYMm: 0,
      posZMm: 0,
    },
    note: "Pieza en Blanco Puro a 110 mm lista para Bambu Lab A1 mini.",
  },
  {
    label: "Peana circular",
    patch: { plinthShape: "circle", plinthHeightMm: 10, accentColor: "#2A2B2E" },
    note: "Peana circular grafito añadida bajo la pieza.",
  },
];

export function ModelEditor3D({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<ModelProject | null>(null);
  const [loading, setLoading] = useState(true);
  const [subjectFields, setSubjectFields] = useState<SubjectFields | null>(null);
  const [normalizedGlb, setNormalizedGlb] = useState<THREE.BufferGeometry | null>(null);
  const [activeTab, setActiveTab] = useState<EditorTab>("clip");
  const [wireframe, setWireframe] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [amsTarget, setAmsTarget] = useState<"base" | "accent">("base");

  const [history, setHistory] = useState<EditorParams[]>([]);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiApplying, setAiApplying] = useState(false);
  const [refining3D, setRefining3D] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [aiSource, setAiSource] = useState<"gemini" | "fallback" | null>(null);
  const snapshotFnRef = useRef<(() => string | null) | null>(null);

  const registerSnapshot = useCallback((fn: () => string | null) => {
    snapshotFnRef.current = fn;
  }, []);

  useEffect(() => {
    let active = true;
    getProject(projectId)
      .then(async (found) => {
        if (!active) return;
        setProject(found);
        if (found) {
          if (found.glbBlob) {
            const glbGeom = await parseGlbBlobToNormalizedGeometry(found.glbBlob);
            if (active) setNormalizedGlb(glbGeom);
          } else {
            const fields = await extractSubjectFieldsFromImage(found.heroImageDataUrl);
            if (active) setSubjectFields(fields);
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId]);

  useEffect(() => {
    return () => {
      normalizedGlb?.dispose();
    };
  }, [normalizedGlb]);

  const built = useMemo(() => {
    if (!project) return null;
    if (normalizedGlb) {
      return buildPrintableMeshFromGlb(normalizedGlb, project.editorParams);
    }
    if (subjectFields) {
      return buildPrintableMesh(subjectFields, project.editorParams);
    }
    return null;
  }, [project, normalizedGlb, subjectFields]);

  useEffect(() => {
    return () => {
      built?.sculptureGeometry.dispose();
      built?.plinthGeometry?.dispose();
      built?.mergedGeometry.dispose();
    };
  }, [built]);

  const stats = useMemo(() => {
    if (!project || !built) return null;
    return calculatePrintStats(built.mergedGeometry, project.editorParams);
  }, [project, built]);

  function updateParams(patch: Partial<EditorParams>, recordHistory = true) {
    setProject((prev) => {
      if (!prev) return prev;
      if (recordHistory) {
        setHistory((h) => [...h.slice(-19), prev.editorParams]);
      }
      const next: ModelProject = {
        ...prev,
        editorParams: { ...prev.editorParams, ...patch },
      };
      void saveProject(next).then(() => {
        setSavedNotice(true);
        setTimeout(() => setSavedNotice(false), 1200);
      });
      return next;
    });
  }

  function handleUndo() {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    updateParams(previous, false);
    setAiSource(null);
    setAiMessage("Cambio anterior deshecho.");
  }

  async function handleAiEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!project || !aiPrompt.trim() || aiApplying || refining3D) return;
    setAiApplying(true);
    setAiMessage(null);
    setAiSource(null);

    try {
      const viewportSnapshot = snapshotFnRef.current?.() ?? undefined;
      const res = await fetch("/api/model/edit-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instruction: aiPrompt.trim(),
          currentParams: project.editorParams,
          projectName: project.name,
          category: project.category,
          viewportSnapshot,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.patch) {
        setAiMessage(data.error || "No se pudo aplicar el cambio. Prueba otra frase.");
      } else {
        updateParams(data.patch, true);
        setAiSource(data.source === "gemini" ? "gemini" : "fallback");
        setAiMessage(data.explanation || "Modelo actualizado con IA.");
        setAiPrompt("");
      }
    } catch {
      setAiMessage("Error de conexión con la IA. Inténtalo de nuevo.");
    } finally {
      setAiApplying(false);
    }
  }

  async function handleRefineAndRegenerate3D() {
    if (!project || aiApplying || refining3D) return;
    setRefining3D(true);
    setAiApplying(true);
    setAiSource(null);
    setAiMessage("Paso 1/2: Perfeccionando la imagen de referencia con Gemini IA...");

    try {
      const refineRes = await fetch("/api/model/refine-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageDataUrl: project.heroImageDataUrl,
          instruction:
            aiPrompt.trim() ||
            "Corrige fallos, limpia bordes, elimina artefactos y mejora el volumen para impresión 3D.",
          name: project.name,
          category: project.category,
        }),
      });

      const refineData = (await refineRes.json()) as {
        refinedImageDataUrl?: string;
        error?: string;
      };

      if (!refineRes.ok || !refineData.refinedImageDataUrl) {
        setAiMessage(refineData.error || "No se pudo perfeccionar la imagen con Gemini.");
        return;
      }

      const refinedImage = refineData.refinedImageDataUrl;
      setAiMessage("Paso 2/2: Reconstruyendo geometría 3D limpia...");

      const res3d = await fetch("/api/model/free-3d", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          engine: "hi3dgen",
          images: [refinedImage],
          name: project.name,
          category: project.category,
        }),
      });

      const data3d = (await res3d.json()) as {
        modelUrl?: string;
        provider?: string;
        aiSummary?: string;
        error?: string;
      };

      let nextBlob = project.glbBlob;
      if (data3d.modelUrl) {
        let glbRes: Response | null = null;
        try {
          glbRes = await fetch(data3d.modelUrl, { mode: "cors" });
        } catch {
          glbRes = null;
        }
        if (!glbRes || !glbRes.ok) {
          glbRes = await fetch(
            `/api/model/proxy-glb?url=${encodeURIComponent(data3d.modelUrl)}`
          );
        }
        if (glbRes.ok) {
          const downloadedBlob = await glbRes.blob();
          if (downloadedBlob.size > 500) {
            nextBlob = downloadedBlob;
            const parsedGeom = await parseGlbBlobToNormalizedGeometry(downloadedBlob);
            setNormalizedGlb((prev) => {
              prev?.dispose();
              return parsedGeom;
            });
          }
        }
      } else {
        const fields = await extractSubjectFieldsFromImage(refinedImage);
        setSubjectFields(fields);
      }

      const updatedProject: ModelProject = {
        ...project,
        heroImageDataUrl: refinedImage,
        glbBlob: nextBlob,
        editorParams: {
          ...project.editorParams,
          removeIslands: true,
          spikeFilter: true,
          smoothingPasses: Math.max(project.editorParams.smoothingPasses ?? 2, 3),
        },
        aiSummary: data3d.aiSummary || "Modelo perfeccionado y reconstruido con IA.",
      };
      await saveProject(updatedProject);
      setProject(updatedProject);
      setAiSource("gemini");
      setAiMessage(
        data3d.modelUrl
          ? "Modelo 3D regenerado desde cero sin los fallos anteriores."
          : "Imagen perfeccionada con Gemini y volumen 3D actualizado."
      );
      setAiPrompt("");
    } catch {
      setAiMessage("No se pudo completar la regeneración 3D. Inténtalo de nuevo.");
    } finally {
      setRefining3D(false);
      setAiApplying(false);
    }
  }

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-sm font-semibold">
        Cargando estudio 3D...
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="font-bold">No se encontró este proyecto en el dispositivo.</p>
        <Link
          href="/"
          className="tactile-btn rounded-xl bg-[#FF551A] px-4 py-2 text-sm font-bold text-white"
        >
          Volver al inicio
        </Link>
      </div>
    );
  }

  const params = project.editorParams;
  const isGlbModel = Boolean(normalizedGlb);

  return (
    <div className="flex flex-1 flex-col px-4 pb-8 pt-4">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-1.5 pb-3">
        <Link
          href="/"
          className="tactile-btn-sm flex items-center gap-1 rounded-xl bg-[#FDFBF7] px-2.5 py-2 text-xs font-bold"
        >
          <ArrowLeft className="h-4 w-4" />
          Taller
        </Link>

        <div className="min-w-0 flex-1 text-center">
          <div className="flex items-center justify-center gap-1">
            <h1 className="truncate font-[family-name:var(--font-space-grotesk)] text-sm font-bold">
              {project.name}
            </h1>
            {isGlbModel && (
              <span className="shrink-0 rounded bg-[#00AE42] px-1.5 py-0.5 text-[9px] font-bold text-white">
                360° Pro
              </span>
            )}
          </div>
          <p className="font-[family-name:var(--font-jetbrains-mono)] text-[10px] text-zinc-600">
            {savedNotice ? (
              <span className="inline-flex items-center gap-1 text-[#00AE42]">
                <Check className="h-3 w-3" /> Guardado
              </span>
            ) : stats ? (
              `${stats.widthMm}×${stats.depthMm}×${stats.heightMm} mm`
            ) : (
              "Calculando..."
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleUndo}
          disabled={history.length === 0}
          className="tactile-btn-sm flex items-center gap-1 rounded-xl bg-[#FDFBF7] px-2.5 py-2 text-xs font-bold disabled:opacity-40"
          title="Deshacer último cambio"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setExportOpen(true)}
          className="tactile-btn-sm flex items-center gap-1.5 rounded-xl bg-[#00AE42] px-3 py-2 text-xs font-bold text-white"
        >
          <Printer className="h-3.5 w-3.5" />
          Imprimir
        </button>
      </header>

      {/* 360° 3D Viewport */}
      <ModelViewport3D
        sculptureGeometry={built?.sculptureGeometry ?? null}
        plinthGeometry={built?.plinthGeometry ?? null}
        baseColor={params.baseColor}
        accentColor={params.accentColor}
        printerModel={params.printerModel}
        wireframe={wireframe}
        aiScanning={aiApplying}
        onToggleWireframe={() => setWireframe((v) => !v)}
        onRegisterSnapshot={registerSnapshot}
      />

      {/* 6 Tactile Editor Tabs */}
      <nav className="mt-3 grid grid-cols-3 gap-1.5">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center justify-center gap-1.5 rounded-xl border-2 border-[#18181B] py-2 text-[11px] font-bold transition-colors ${
                active
                  ? tab.id === "ai"
                    ? "bg-[#FF551A] text-white"
                    : "bg-[#18181B] text-white"
                  : "bg-[#FDFBF7] text-[#18181B]"
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Tool Panel */}
      <section className="tactile-card mt-3 rounded-2xl p-4">
        {activeTab === "ai" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold">
                Arreglar o editar con IA
              </h3>
              <span className="rounded-full border border-[#18181B] bg-[#F3F0E8] px-2 py-0.5 text-[10px] font-bold">
                Gemini 3D
              </span>
            </div>

            <form onSubmit={handleAiEditSubmit} className="flex flex-col gap-2">
              <textarea
                rows={2}
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder='Ej: "Quita los fallos, suaviza la superficie, ponlo en blanco puro y añádele peana circular"'
                className="w-full rounded-xl border-2 border-[#18181B] bg-white px-3 py-2 text-xs font-medium leading-snug focus:outline-none focus:ring-2 focus:ring-[#FF551A]"
              />
              <button
                type="submit"
                disabled={aiApplying || refining3D || !aiPrompt.trim()}
                className="tactile-btn-sm flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF551A] py-2.5 text-xs font-bold text-white disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {aiApplying && !refining3D ? "Aplicando mejora con IA..." : "Aplicar orden con IA"}
              </button>
              <button
                type="button"
                onClick={handleRefineAndRegenerate3D}
                disabled={aiApplying || refining3D}
                className="tactile-btn-sm flex w-full items-center justify-center gap-2 rounded-xl bg-[#18181B] py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                <Wand2 className="h-3.5 w-3.5 text-[#FF551A]" />
                {refining3D
                  ? "Perfeccionando y regenerando 3D..."
                  : "Perfeccionar y regenerar 3D con IA"}
              </button>
            </form>

            {aiMessage && (
              <div className="rounded-xl border-2 border-[#18181B] bg-[#F3F0E8] px-3 py-2 text-xs font-medium text-[#18181B]">
                <strong className="text-[#00AE42]">
                  {aiSource === "gemini"
                    ? "Gemini IA:"
                    : aiSource === "fallback"
                      ? "Asistente:"
                      : "Listo:"}
                </strong>{" "}
                {aiMessage}
              </div>
            )}

            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-zinc-600">
                Atajos de 1 toque
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {ONE_TAP_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      updateParams(preset.patch, true);
                      setAiSource(null);
                      setAiMessage(preset.note);
                    }}
                    className="rounded-xl border-2 border-[#18181B] bg-[#F3F0E8] px-2.5 py-2 text-left text-[11px] font-bold hover:bg-[#E9E4D8]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === "clip" && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold">
                Recorte de pieza
              </h3>
              <button
                type="button"
                onClick={() =>
                  updateParams({
                    clipBottomPct: 0,
                    clipTopPct: 0,
                    clipLeftPct: 0,
                    clipRightPct: 0,
                    clipBackPct: 0,
                    bgThreshold: 0.24,
                    meshStyle: "isolated",
                  })
                }
                className="rounded-lg border border-[#18181B] bg-white px-2 py-1 text-[10px] font-bold"
              >
                Resetear
              </button>
            </div>

            {!isGlbModel && (
              <>
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border-2 border-[#18181B] bg-[#F3F0E8] p-1 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => updateParams({ meshStyle: "isolated" })}
                    className={`rounded-lg py-1.5 ${
                      params.meshStyle === "isolated" ? "bg-[#00AE42] text-white" : ""
                    }`}
                  >
                    Objeto solo 3D (sin placa)
                  </button>
                  <button
                    type="button"
                    onClick={() => updateParams({ meshStyle: "relief" })}
                    className={`rounded-lg py-1.5 ${
                      params.meshStyle === "relief" ? "bg-[#18181B] text-white" : ""
                    }`}
                  >
                    Con placa trasera
                  </button>
                </div>

                {params.meshStyle === "isolated" && (
                  <div>
                    <div className="mb-1 flex justify-between text-xs font-semibold">
                      <span>Recorte de fondo (quitar sobrante)</span>
                      <span className="font-[family-name:var(--font-jetbrains-mono)] text-[#FF551A]">
                        {Math.round((params.bgThreshold || 0.24) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={62}
                      value={Math.round((params.bgThreshold || 0.24) * 100)}
                      onChange={(e) =>
                        updateParams({ bgThreshold: Number(e.target.value) / 100 })
                      }
                      className="studio-range w-full"
                    />
                  </div>
                )}
              </>
            )}

            {[
              { key: "clipBottomPct" as const, label: "Recorte inferior (aplanar base)", max: 45 },
              { key: "clipTopPct" as const, label: "Recorte superior", max: 40 },
              { key: "clipLeftPct" as const, label: "Recorte izquierda", max: 35 },
              { key: "clipRightPct" as const, label: "Recorte derecha", max: 35 },
              ...(!isGlbModel
                ? [{ key: "clipBackPct" as const, label: "Grosor trasero", max: 75 }]
                : []),
            ].map((item) => (
              <div key={item.key}>
                <div className="mb-1 flex justify-between text-xs font-semibold">
                  <span>{item.label}</span>
                  <span className="font-[family-name:var(--font-jetbrains-mono)]">
                    {params[item.key]}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={item.max}
                  value={params[item.key]}
                  onChange={(e) =>
                    updateParams({ [item.key]: Number(e.target.value) })
                  }
                  className="studio-range w-full"
                />
              </div>
            ))}
          </div>
        )}

        {activeTab === "transform" && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold">
                Girar y mover en cama
              </h3>
              <button
                type="button"
                onClick={() =>
                  updateParams({
                    rotXDeg: 0,
                    rotYDeg: 0,
                    rotZDeg: 0,
                    posXMm: 0,
                    posYMm: 0,
                    posZMm: 0,
                  })
                }
                className="rounded-lg border border-[#18181B] bg-[#F3F0E8] px-2.5 py-1 text-[10px] font-bold"
              >
                Centrar y apoyar
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  updateParams({ rotYDeg: ((params.rotYDeg - 90 + 540) % 360) - 180 })
                }
                className="tactile-btn-sm flex items-center justify-center gap-1 rounded-xl bg-[#F3F0E8] py-2 text-xs font-bold"
              >
                <RotateCw className="h-3.5 w-3.5 -scale-x-100" />
                Girar -90°
              </button>
              <button
                type="button"
                onClick={() =>
                  updateParams({ rotYDeg: ((params.rotYDeg + 90 + 540) % 360) - 180 })
                }
                className="tactile-btn-sm flex items-center justify-center gap-1 rounded-xl bg-[#F3F0E8] py-2 text-xs font-bold"
              >
                <RotateCw className="h-3.5 w-3.5" />
                Girar +90°
              </button>
            </div>

            {[
              { key: "rotYDeg" as const, label: "Giro horizontal (Y)", min: -180, max: 180, unit: "°" },
              { key: "rotXDeg" as const, label: "Inclinación frente/atrás (X)", min: -90, max: 90, unit: "°" },
              { key: "rotZDeg" as const, label: "Inclinación lateral (Z)", min: -90, max: 90, unit: "°" },
              { key: "posXMm" as const, label: "Mover Izquierda / Derecha", min: -60, max: 60, unit: " mm" },
              { key: "posZMm" as const, label: "Mover Adelante / Atrás", min: -60, max: 60, unit: " mm" },
              { key: "posYMm" as const, label: "Elevación sobre cama", min: 0, max: 30, unit: " mm" },
            ].map((item) => (
              <div key={item.key}>
                <div className="mb-1 flex justify-between text-xs font-semibold">
                  <span>{item.label}</span>
                  <span className="font-[family-name:var(--font-jetbrains-mono)]">
                    {params[item.key]}
                    {item.unit}
                  </span>
                </div>
                <input
                  type="range"
                  min={item.min}
                  max={item.max}
                  value={params[item.key]}
                  onChange={(e) =>
                    updateParams({ [item.key]: Number(e.target.value) })
                  }
                  className="studio-range w-full"
                />
              </div>
            ))}
          </div>
        )}

        {activeTab === "scale" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold">
                Escala y cama Bambu Lab
              </h3>
              {stats && (
                <span
                  className={`rounded-full border border-[#18181B] px-2 py-0.5 text-[10px] font-bold ${
                    stats.fitsBed ? "bg-[#00AE42] text-white" : "bg-amber-300"
                  }`}
                >
                  {stats.fitsBed ? "Cabe perfecto" : "Supera cama"}
                </span>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">
                Modelo de impresora Bambu Lab
              </label>
              <select
                value={params.printerModel}
                onChange={(e) =>
                  updateParams({ printerModel: e.target.value as BambuPrinterModel })
                }
                className="w-full rounded-xl border-2 border-[#18181B] bg-white px-3 py-2 text-xs font-bold"
              >
                {(Object.keys(BAMBU_PRINTERS) as BambuPrinterModel[]).map((key) => {
                  const p = BAMBU_PRINTERS[key];
                  return (
                    <option key={key} value={key}>
                      {p.name} ({p.tag})
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold">
                <span>Altura final del modelo</span>
                <span className="font-[family-name:var(--font-jetbrains-mono)]">
                  {params.targetHeightMm} mm
                </span>
              </div>
              <input
                type="range"
                min={40}
                max={240}
                step={5}
                value={params.targetHeightMm}
                onChange={(e) => updateParams({ targetHeightMm: Number(e.target.value) })}
                className="studio-range w-full"
              />
            </div>
          </div>
        )}

        {activeTab === "colors" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold">
                Colores y filamento AMS
              </h3>
              <div className="flex rounded-lg border border-[#18181B] bg-[#F3F0E8] p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setAmsTarget("base")}
                  className={`rounded-md px-2 py-0.5 ${
                    amsTarget === "base" ? "bg-[#18181B] text-white" : ""
                  }`}
                >
                  Pieza
                </button>
                <button
                  type="button"
                  onClick={() => setAmsTarget("accent")}
                  className={`rounded-md px-2 py-0.5 ${
                    amsTarget === "accent" ? "bg-[#18181B] text-white" : ""
                  }`}
                >
                  Peana
                </button>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {FILAMENT_SWATCHES.map((sw) => {
                const activeHex =
                  amsTarget === "base" ? params.baseColor : params.accentColor;
                const isSelected = activeHex.toLowerCase() === sw.hex.toLowerCase();
                return (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() =>
                      updateParams(
                        amsTarget === "base"
                          ? { baseColor: sw.hex }
                          : { accentColor: sw.hex }
                      )
                    }
                    className={`flex flex-col items-center rounded-xl border-2 p-2 text-center ${
                      isSelected
                        ? "border-[#FF551A] bg-[#F3F0E8]"
                        : "border-[#18181B] bg-white"
                    }`}
                  >
                    <span
                      className="h-6 w-6 rounded-full border-2 border-[#18181B]"
                      style={{ backgroundColor: sw.hex }}
                    />
                    <span className="mt-1 truncate w-full text-[10px] font-bold">
                      {sw.name}
                    </span>
                    <span className="text-[9px] text-zinc-500">{sw.material}</span>
                  </button>
                );
              })}
            </div>

            <label className="flex items-center justify-between rounded-xl border-2 border-[#18181B] bg-[#F3F0E8] px-3 py-2 text-xs font-bold">
              <span>Elegir cualquier color libre:</span>
              <input
                type="color"
                value={amsTarget === "base" ? params.baseColor : params.accentColor}
                onChange={(e) =>
                  updateParams(
                    amsTarget === "base"
                      ? { baseColor: e.target.value.toUpperCase() }
                      : { accentColor: e.target.value.toUpperCase() }
                  )
                }
                className="h-7 w-12 cursor-pointer rounded border border-[#18181B] bg-white p-0.5"
              />
            </label>
          </div>
        )}

        {activeTab === "finish" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold flex items-center gap-1.5">
                <Sliders className="h-4 w-4 text-[#FF551A]" />
                Peana y acabado 3D
              </h3>
              {!isGlbModel && (
                <button
                  type="button"
                  onClick={() => updateParams({ invertedRelief: !params.invertedRelief })}
                  className={`rounded-lg border border-[#18181B] px-2.5 py-1 text-[10px] font-bold ${
                    params.invertedRelief ? "bg-[#18181B] text-white" : "bg-[#F3F0E8]"
                  }`}
                >
                  {params.invertedRelief ? "Relieve invertido" : "Invertir relieve"}
                </button>
              )}
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: "none", label: "Sin base" },
                  { id: "circle", label: "Circular" },
                  { id: "square", label: "Cuadrada" },
                  { id: "beveled", label: "Biselada" },
                ] as Array<{ id: PlinthShape; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateParams({ plinthShape: opt.id })}
                  className={`rounded-xl border-2 border-[#18181B] py-2 text-[11px] font-bold ${
                    params.plinthShape === opt.id
                      ? "bg-[#FF551A] text-white"
                      : "bg-[#F3F0E8]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {params.plinthShape !== "none" && (
              <div>
                <div className="mb-1 flex justify-between text-xs font-semibold">
                  <span>Altura de la peana</span>
                  <span className="font-[family-name:var(--font-jetbrains-mono)]">
                    {params.plinthHeightMm} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={24}
                  value={params.plinthHeightMm}
                  onChange={(e) =>
                    updateParams({ plinthHeightMm: Number(e.target.value) })
                  }
                  className="studio-range w-full"
                />
              </div>
            )}

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold">
                <span>Suavizado y pulido de malla</span>
                <span className="font-[family-name:var(--font-jetbrains-mono)]">
                  Nivel {params.smoothingPasses}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={8}
                value={params.smoothingPasses}
                onChange={(e) =>
                  updateParams({ smoothingPasses: Number(e.target.value) })
                }
                className="studio-range w-full"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  updateParams({ removeIslands: !(params.removeIslands !== false) })
                }
                className={`rounded-xl border-2 border-[#18181B] px-2.5 py-2 text-left text-[11px] font-bold ${
                  params.removeIslands !== false
                    ? "bg-[#00AE42] text-white"
                    : "bg-[#F3F0E8] text-[#18181B]"
                }`}
              >
                {params.removeIslands !== false
                  ? "✓ Sin fragmentos sueltos"
                  : "Eliminar fragmentos"}
              </button>
              <button
                type="button"
                onClick={() => updateParams({ spikeFilter: !params.spikeFilter })}
                className={`rounded-xl border-2 border-[#18181B] px-2.5 py-2 text-left text-[11px] font-bold ${
                  params.spikeFilter
                    ? "bg-[#00AE42] text-white"
                    : "bg-[#F3F0E8] text-[#18181B]"
                }`}
              >
                {params.spikeFilter
                  ? "✓ Filtro de picos activo"
                  : "Filtro de picos y fallos"}
              </button>
            </div>

            {!isGlbModel && (
              <>
                <div>
                  <div className="mb-1 flex justify-between text-xs font-semibold">
                    <span>Profundidad del volumen</span>
                    <span className="font-[family-name:var(--font-jetbrains-mono)]">
                      {params.depthScaleMm} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={42}
                    value={params.depthScaleMm}
                    onChange={(e) =>
                      updateParams({ depthScaleMm: Number(e.target.value) })
                    }
                    className="studio-range w-full"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-xs font-semibold">
                    <span>Nitidez / Detalle de relieve</span>
                    <span className="font-[family-name:var(--font-jetbrains-mono)]">
                      {Math.round((params.detailBoost || 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={160}
                    step={5}
                    value={Math.round((params.detailBoost || 1) * 100)}
                    onChange={(e) =>
                      updateParams({ detailBoost: Number(e.target.value) / 100 })
                    }
                    className="studio-range w-full"
                  />
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <ExportSheet
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        project={project}
        sculptureGeometry={built?.sculptureGeometry ?? null}
        plinthGeometry={built?.plinthGeometry ?? null}
        mergedGeometry={built?.mergedGeometry ?? null}
        stats={stats}
      />
    </div>
  );
}
