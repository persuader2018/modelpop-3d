"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Box,
  Camera,
  Copy,
  Printer,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import {
  createDemoProject,
  deleteProject,
  duplicateProject,
  listProjects,
  saveProject,
} from "@/lib/storage";
import {
  BAMBU_PRINTERS,
  CATEGORY_LABELS,
  type ModelProject,
  type Pro3DProvider,
} from "@/types/project";

export function HomeGallery() {
  const router = useRouter();
  const [projects, setProjects] = useState<ModelProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [aiOnline, setAiOnline] = useState<boolean | null>(null);
  const [pro3dProvider, setPro3dProvider] = useState<Pro3DProvider | null>(null);
  const [creatingDemo, setCreatingDemo] = useState(false);

  useEffect(() => {
    let active = true;
    listProjects()
      .then((items) => {
        if (active) setProjects(items);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    fetch("/api/health")
      .then((r) => r.json())
      .then((data) => {
        if (active) {
          setAiOnline(Boolean(data?.geminiConfigured));
          setPro3dProvider((data?.pro3dProvider as Pro3DProvider) || "local_gemini");
        }
      })
      .catch(() => {
        if (active) {
          setAiOnline(false);
          setPro3dProvider("local_gemini");
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleStartDemo() {
    setCreatingDemo(true);
    try {
      const demo = createDemoProject();
      await saveProject(demo);
      router.push(`/editor/${demo.id}`);
    } finally {
      setCreatingDemo(false);
    }
  }

  async function handleDuplicate(project: ModelProject) {
    await duplicateProject(project);
    setProjects(await listProjects());
  }

  async function handleDelete(id: string) {
    await deleteProject(id);
    setProjects(await listProjects());
  }

  const engineLabel =
    pro3dProvider === "tripo3d"
      ? "Tripo3D Pro"
      : pro3dProvider === "meshy"
      ? "Meshy Pro"
      : pro3dProvider === "local_gemini"
      ? "3D Básico"
      : "Cargando...";

  const isProEngine = pro3dProvider === "tripo3d" || pro3dProvider === "meshy";

  return (
    <div className="flex flex-1 flex-col px-4 pb-10 pt-4">
      {/* Studio Top Bar */}
      <header className="animate-fade-up flex items-center justify-between gap-2 pb-4">
        <div className="flex items-center gap-2.5">
          <img
            src="/assets/app-icon-512.jpg"
            alt="Icono ModelPop 3D"
            className="animate-float-soft h-10 w-10 rounded-xl border-2 border-[#18181B] object-cover shadow-[0_2px_0_#18181B]"
          />
          <div>
            <h1 className="font-[family-name:var(--font-space-grotesk)] text-lg font-bold leading-none tracking-tight">
              MODELPOP <span className="text-[#FF551A]">3D</span>
            </h1>
            <p className="font-[family-name:var(--font-jetbrains-mono)] text-[10px] uppercase tracking-wider text-zinc-600">
              ESCANER · EDITOR · BAMBU LAB
            </p>
          </div>
        </div>

        <div className="flex flex-col items-end gap-1">
          <div
            className="flex items-center gap-1.5 rounded-full border-2 border-[#18181B] bg-[#FDFBF7] px-2.5 py-0.5 text-[10px] font-bold shadow-[0_2px_0_#18181B]"
            title="Motor 3D activo"
          >
            <span
              className={`h-2 w-2 rounded-full border border-[#18181B] ${
                pro3dProvider === null
                  ? "bg-amber-400 animate-pulse"
                  : isProEngine
                  ? "bg-[#00AE42]"
                  : "bg-[#FF551A]"
              }`}
            />
            <span>{engineLabel}</span>
          </div>
          {aiOnline !== null && (
            <span className="font-[family-name:var(--font-jetbrains-mono)] text-[9px] font-semibold text-zinc-600">
              {aiOnline ? "Gemini IA: OK" : "Gemini: Local"}
            </span>
          )}
        </div>
      </header>

      {/* Hero Workshop Card */}
      <section className="tactile-card animate-fade-up overflow-hidden rounded-2xl">
        <div className="relative aspect-[16/9] w-full overflow-hidden border-b-2 border-[#18181B] bg-[#F3F0E8]">
          <img
            src="/assets/hero-workshop.jpg"
            alt="Taller creativo ModelPop 3D"
            className="h-full w-full object-cover"
          />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-[#FF551A]/70 to-transparent animate-laser-sweep" />
          <span className="absolute left-3 top-3 rounded-lg border-2 border-[#18181B] bg-[#FDFBF7] px-2.5 py-0.5 font-[family-name:var(--font-jetbrains-mono)] text-[10px] font-bold uppercase tracking-wider">
            MOTOR 3D PRO 360°
          </span>
        </div>

        <div className="p-4">
          <h2 className="font-[family-name:var(--font-space-grotesk)] text-xl font-bold leading-tight">
            Escanea en 4 vistas, pule con IA e imprime en 3D
          </h2>
          <p className="mt-1.5 text-sm leading-snug text-zinc-700">
            Haz de 1 a 4 fotos limpias (o usa <strong>Manos libres</strong>). Reconstruye
            en 360° reales y exporta directo para <strong>Bambu Studio</strong>.
          </p>

          <div className="mt-4 flex flex-col gap-2.5">
            <Link
              href="/scan"
              className="tactile-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF551A] px-4 py-3.5 font-[family-name:var(--font-space-grotesk)] text-base font-bold text-white"
            >
              <Camera className="h-5 w-5" />
              Nuevo escaneo 3D
            </Link>

            <button
              type="button"
              onClick={handleStartDemo}
              disabled={creatingDemo}
              className="tactile-btn-sm flex w-full items-center justify-center gap-2 rounded-xl bg-[#FDFBF7] px-4 py-2.5 text-sm font-semibold text-[#18181B] disabled:opacity-60"
            >
              <Wand2 className="h-4 w-4 text-[#00AE42]" />
              {creatingDemo ? "Abriendo taller demo..." : "Probar modelo de ejemplo"}
            </button>
          </div>
        </div>
      </section>

      {/* Quick Capabilities Strip */}
      <section className="animate-fade-up mt-4 grid grid-cols-3 gap-2">
        <div className="rounded-xl border-2 border-[#18181B] bg-[#FDFBF7] p-2.5 text-center shadow-[0_2px_0_#18181B]">
          <Camera className="mx-auto h-4 w-4 text-[#FF551A]" />
          <p className="mt-1 text-[11px] font-bold leading-tight">4 vistas o vídeo</p>
        </div>
        <div className="rounded-xl border-2 border-[#18181B] bg-[#FDFBF7] p-2.5 text-center shadow-[0_2px_0_#18181B]">
          <Sparkles className="mx-auto h-4 w-4 text-[#18181B]" />
          <p className="mt-1 text-[11px] font-bold leading-tight">360° real + IA</p>
        </div>
        <div className="rounded-xl border-2 border-[#18181B] bg-[#FDFBF7] p-2.5 text-center shadow-[0_2px_0_#18181B]">
          <Printer className="mx-auto h-4 w-4 text-[#00AE42]" />
          <p className="mt-1 text-[11px] font-bold leading-tight">.3MF + PDF doble</p>
        </div>
      </section>

      {/* Saved Local Gallery */}
      <section className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-[family-name:var(--font-space-grotesk)] text-base font-bold uppercase tracking-wide">
            Tus piezas guardadas
          </h3>
          <span className="font-[family-name:var(--font-jetbrains-mono)] text-xs text-zinc-600">
            {projects.length} {projects.length === 1 ? "modelo" : "modelos"}
          </span>
        </div>

        {loading ? (
          <div className="tactile-card rounded-2xl p-6 text-center text-sm text-zinc-600">
            Cargando tu taller local...
          </div>
        ) : projects.length === 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-[#18181B]/40 bg-[#FDFBF7]/70 p-6 text-center">
            <p className="text-sm font-semibold text-zinc-800">
              Todavía no tienes escaneos guardados
            </p>
            <p className="mt-1 text-xs text-zinc-600">
              Pulsa <strong>Nuevo escaneo 3D</strong> o prueba el modelo de ejemplo
              para ver cómo funciona el editor y la exportación a Bambu Lab.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {projects.map((proj) => {
              const cat = CATEGORY_LABELS[proj.category];
              const printer = BAMBU_PRINTERS[proj.editorParams.printerModel];
              return (
                <div
                  key={proj.id}
                  className="tactile-card flex items-center gap-3 rounded-2xl p-3"
                >
                  <Link
                    href={`/editor/${proj.id}`}
                    className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 border-[#18181B] bg-[#E9E4D8] flex items-center justify-center"
                  >
                    {proj.heroImageDataUrl ? (
                      <img
                        src={proj.heroImageDataUrl}
                        alt={proj.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Box className="h-7 w-7 text-[#FF551A]" />
                    )}
                  </Link>

                  <div className="min-w-0 flex-1">
                    <Link href={`/editor/${proj.id}`} className="block">
                      <div className="flex items-center gap-1.5">
                        <h4 className="truncate font-[family-name:var(--font-space-grotesk)] text-sm font-bold">
                          {proj.name}
                        </h4>
                        {proj.isPro3D && (
                          <span className="shrink-0 rounded bg-[#00AE42] px-1.5 py-0.5 text-[9px] font-bold text-white">
                            360°
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-600">
                        {cat.label} · {proj.editorParams.targetHeightMm} mm
                      </p>
                      <p className="mt-0.5 font-[family-name:var(--font-jetbrains-mono)] text-[10px] text-zinc-500">
                        {printer.name}
                      </p>
                    </Link>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleDuplicate(proj)}
                      className="rounded-lg border-2 border-[#18181B] bg-[#F3F0E8] p-2 hover:bg-[#E9E4D8]"
                      title="Duplicar pieza"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(proj.id)}
                      className="rounded-lg border-2 border-[#18181B] bg-[#F3F0E8] p-2 text-red-600 hover:bg-red-50"
                      title="Eliminar pieza"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
