"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Layers,
  Maximize2,
  Palette,
  Printer,
  Scissors,
  Sliders,
} from "lucide-react";
import { ExportSheet } from "@/components/ExportSheet";
import { ModelViewport3D } from "@/components/ModelViewport3D";
import { getProject, saveProject } from "@/lib/storage";
import { calculatePrintStats } from "@/lib/three/exporters";
import {
  buildPrintableMesh,
  extractHeightFieldFromImage,
} from "@/lib/three/meshBuilder";
import {
  BAMBU_PRINTERS,
  FILAMENT_SWATCHES,
  type BambuPrinterModel,
  type EditorParams,
  type ModelProject,
  type PlinthShape,
} from "@/types/project";

type EditorTab = "clip" | "scale" | "colors" | "plinth" | "polish";

const TABS: Array<{ id: EditorTab; label: string; icon: typeof Scissors }> = [
  { id: "clip", label: "Recorte", icon: Scissors },
  { id: "scale", label: "Escala", icon: Maximize2 },
  { id: "colors", label: "Colores", icon: Palette },
  { id: "plinth", label: "Peana", icon: Layers },
  { id: "polish", label: "Pulido", icon: Sliders },
];

export function ModelEditor3D({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<ModelProject | null>(null);
  const [loading, setLoading] = useState(true);
  const [heightField, setHeightField] = useState<Float32Array | null>(null);
  const [activeTab, setActiveTab] = useState<EditorTab>("clip");
  const [wireframe, setWireframe] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [amsTarget, setAmsTarget] = useState<"base" | "accent">("base");

  // Load project from IndexedDB
  useEffect(() => {
    let active = true;
    getProject(projectId)
      .then(async (found) => {
        if (!active) return;
        setProject(found);
        if (found) {
          const field = await extractHeightFieldFromImage(found.heroImageDataUrl);
          if (active) setHeightField(field);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId]);

  const built = useMemo(() => {
    if (!project || !heightField) return null;
    return buildPrintableMesh(heightField, project.editorParams);
  }, [project, heightField]);

  // Clean up old geometries on unmount or rebuild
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

  function updateParams(patch: Partial<EditorParams>) {
    setProject((prev) => {
      if (!prev) return prev;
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

  return (
    <div className="flex flex-1 flex-col px-4 pb-8 pt-4">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-2 pb-3">
        <Link
          href="/"
          className="tactile-btn-sm flex items-center gap-1 rounded-xl bg-[#FDFBF7] px-2.5 py-2 text-xs font-bold"
        >
          <ArrowLeft className="h-4 w-4" />
          Taller
        </Link>

        <div className="min-w-0 flex-1 text-center">
          <h1 className="truncate font-[family-name:var(--font-space-grotesk)] text-sm font-bold">
            {project.name}
          </h1>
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
        onToggleWireframe={() => setWireframe((v) => !v)}
      />

      {/* AI Summary Pill */}
      <div className="mt-3 rounded-xl border-2 border-[#18181B] bg-[#FDFBF7] px-3 py-2 text-[11px] leading-snug text-zinc-700">
        <strong className="text-[#FF551A]">IA:</strong> {project.aiSummary}
      </div>

      {/* 5 Tactile Editor Tabs */}
      <nav className="mt-3 grid grid-cols-5 gap-1.5">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-[#18181B] py-2 text-[10px] font-bold transition-colors ${
                active
                  ? "bg-[#18181B] text-white"
                  : "bg-[#FDFBF7] text-[#18181B]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Active Tool Panel */}
      <section className="tactile-card mt-3 rounded-2xl p-4">
        {activeTab === "clip" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold">
                Recorte y base plana
              </h3>
              <button
                type="button"
                onClick={() => updateParams({ clipBottomPct: 12, clipTopPct: 0 })}
                className="rounded-lg border border-[#18181B] bg-[#F3F0E8] px-2.5 py-1 text-[11px] font-bold"
              >
                Aplanar base (12%)
              </button>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold">
                <span>Recorte inferior (base)</span>
                <span className="font-[family-name:var(--font-jetbrains-mono)]">
                  {params.clipBottomPct}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={40}
                value={params.clipBottomPct}
                onChange={(e) => updateParams({ clipBottomPct: Number(e.target.value) })}
                className="studio-range w-full"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold">
                <span>Recorte superior</span>
                <span className="font-[family-name:var(--font-jetbrains-mono)]">
                  {params.clipTopPct}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={35}
                value={params.clipTopPct}
                onChange={(e) => updateParams({ clipTopPct: Number(e.target.value) })}
                className="studio-range w-full"
              />
            </div>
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
                Filamento y AMS multicolor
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
          </div>
        )}

        {activeTab === "plinth" && (
          <div className="space-y-4">
            <h3 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold">
              Peana / Base automática
            </h3>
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
          </div>
        )}

        {activeTab === "polish" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold">
                Pulido y relieve 3D
              </h3>
              <button
                type="button"
                onClick={() => updateParams({ invertedRelief: !params.invertedRelief })}
                className={`rounded-lg border border-[#18181B] px-2.5 py-1 text-[11px] font-bold ${
                  params.invertedRelief ? "bg-[#18181B] text-white" : "bg-[#F3F0E8]"
                }`}
              >
                {params.invertedRelief ? "Relieve invertido" : "Invertir relieve"}
              </button>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold">
                <span>Suavizado de malla</span>
                <span className="font-[family-name:var(--font-jetbrains-mono)]">
                  Nivel {params.smoothingPasses}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={6}
                value={params.smoothingPasses}
                onChange={(e) =>
                  updateParams({ smoothingPasses: Number(e.target.value) })
                }
                className="studio-range w-full"
              />
            </div>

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
