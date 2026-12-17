"use client";

import { useState } from "react";
import * as THREE from "three";
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Layers,
  Printer,
  Share2,
  Sliders,
  X,
} from "lucide-react";
import {
  BAMBU_A1_MINI_PRESET_TEXT,
  BAMBU_A1_MINI_QUALITY_PRESET,
  build3MFBlob,
  exportToOBJ,
  exportToSTL,
  triggerBlobDownload,
  type PrintStats,
} from "@/lib/three/exporters";
import { generateModelPdf, type PdfMode } from "@/lib/three/pdfGenerator";
import type { ModelProject } from "@/types/project";

interface ExportSheetProps {
  open: boolean;
  onClose: () => void;
  project: ModelProject;
  sculptureGeometry: THREE.BufferGeometry | null;
  plinthGeometry: THREE.BufferGeometry | null;
  mergedGeometry: THREE.BufferGeometry | null;
  stats: PrintStats | null;
}

export function ExportSheet({
  open,
  onClose,
  project,
  sculptureGeometry,
  plinthGeometry,
  mergedGeometry,
  stats,
}: ExportSheetProps) {
  const [pdfMode, setPdfMode] = useState<PdfMode>("marketing");
  const [flattenBase, setFlattenBase] = useState(true);
  const [copiedPreset, setCopiedPreset] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [whatsappUrl, setWhatsappUrl] = useState<string | null>(null);

  if (!open || !sculptureGeometry || !mergedGeometry || !stats) return null;

  const exportOpts = { flattenBaseMm: flattenBase ? 1.5 : 0 };

  async function handleDownload3MF() {
    if (!sculptureGeometry) return;
    setBusyAction("3mf");
    setFeedback(null);
    setWhatsappUrl(null);
    try {
      const { blob, filename } = await build3MFBlob(
        sculptureGeometry,
        plinthGeometry,
        project.editorParams,
        project.name,
        exportOpts
      );
      triggerBlobDownload(blob, filename);
      setFeedback(
        "Archivo .3mf soldado y apoyado en cama Z=0 descargado. Ábrelo en Bambu Studio para laminar e imprimir."
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleShareToPc() {
    if (!sculptureGeometry || !stats) return;
    setBusyAction("share");
    setFeedback(null);
    try {
      const { blob, filename } = await build3MFBlob(
        sculptureGeometry,
        plinthGeometry,
        project.editorParams,
        project.name,
        exportOpts
      );
      triggerBlobDownload(blob, filename);

      const message = [
        `Te comparto mi modelo 3D "${project.name}" (${stats.widthMm} × ${stats.depthMm} × ${stats.heightMm} mm) para Bambu Lab.`,
        `Archivo descargado: ${filename}`,
        "Adjunto el archivo .3mf para abrirlo en Bambu Studio e imprimir.",
      ].join("\n");
      const waUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
      setWhatsappUrl(waUrl);

      const link = document.createElement("a");
      link.href = waUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();

      setFeedback(
        `Archivo "${filename}" descargado y WhatsApp abierto. Solo adjunta el archivo recién descargado de tus Descargas y envíalo.`
      );
    } catch {
      setFeedback("Se descargó el .3mf. Pulsa el botón de WhatsApp abajo para abrir el chat.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCopyPreset() {
    try {
      await navigator.clipboard.writeText(BAMBU_A1_MINI_PRESET_TEXT);
      setCopiedPreset(true);
      setTimeout(() => setCopiedPreset(false), 1800);
    } catch {
      setFeedback("No se pudo copiar automáticamente; revisa los ajustes arriba.");
    }
  }

  async function handleGeneratePdf() {
    if (!sculptureGeometry || !stats) return;
    setBusyAction("pdf");
    setFeedback(null);
    try {
      await generateModelPdf(
        project,
        sculptureGeometry,
        plinthGeometry,
        stats,
        pdfMode
      );
      setFeedback(
        pdfMode === "marketing"
          ? "PDF Catálogo Marketing descargado con las 4 vistas y textos IA."
          : "PDF Hoja de Taller descargada lista para imprimir en papel."
      );
    } catch {
      setFeedback("No se pudo generar el PDF. Inténtalo de nuevo.");
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border-2 border-[#18181B] bg-[#F3F0E8] p-4 shadow-[0_-6px_0_#18181B] sm:rounded-3xl sm:shadow-[0_8px_0_#18181B]">
        {/* Header */}
        <div className="flex items-center justify-between border-b-2 border-[#18181B] pb-3">
          <div>
            <h2 className="font-[family-name:var(--font-space-grotesk)] text-lg font-bold">
              Imprimir y exportar
            </h2>
            <p className="text-xs text-zinc-600">{stats.printerName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border-2 border-[#18181B] bg-[#FDFBF7] p-2"
            title="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Summary Card */}
        <div className="tactile-card mt-4 rounded-2xl p-3.5">
          <div className="flex items-center justify-between">
            <span className="font-[family-name:var(--font-jetbrains-mono)] text-xs font-bold">
              {stats.widthMm} × {stats.depthMm} × {stats.heightMm} mm
            </span>
            <span
              className={`flex items-center gap-1 rounded-full border border-[#18181B] px-2 py-0.5 text-[11px] font-bold ${
                stats.fitsBed ? "bg-[#00AE42] text-white" : "bg-amber-300 text-[#18181B]"
              }`}
            >
              <CheckCircle2 className="h-3 w-3" />
              {stats.fitsBed ? "Cabe en cama" : "Supera la cama"}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-zinc-600">
            Filamento estimado: <strong>~{stats.estimatedWeightGrams} g</strong> ·
            Tiempo aprox: <strong>~{stats.estimatedTimeMinutes} min</strong>
          </p>
        </div>

        {/* Flatten Base Toggle */}
        <button
          type="button"
          onClick={() => setFlattenBase((v) => !v)}
          className="mt-3 flex w-full items-center justify-between gap-2 rounded-xl border-2 border-[#18181B] bg-[#FDFBF7] px-3 py-2.5 text-left"
        >
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 shrink-0 text-[#00AE42]" />
            <div>
              <p className="text-xs font-bold leading-tight">
                Aplanar base (1,5 mm) y soldar malla
              </p>
              <p className="text-[10px] text-zinc-600">
                Evita capas vacías y regiones flotantes en Bambu Studio
              </p>
            </div>
          </div>
          <span
            className={`shrink-0 rounded-full border-2 border-[#18181B] px-2.5 py-0.5 text-[10px] font-bold ${
              flattenBase ? "bg-[#00AE42] text-white" : "bg-white text-zinc-600"
            }`}
          >
            {flattenBase ? "Activado" : "Apagado"}
          </span>
        </button>

        {/* Bambu Lab 3MF Primary */}
        <div className="mt-3 space-y-2.5">
          <button
            type="button"
            onClick={handleDownload3MF}
            disabled={busyAction !== null}
            className="tactile-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[#00AE42] py-3.5 font-[family-name:var(--font-space-grotesk)] text-sm font-bold text-white"
          >
            <Printer className="h-4 w-4" />
            {busyAction === "3mf"
              ? "Generando .3mf reparado..."
              : "Descargar .3mf para Bambu Studio"}
          </button>

          <button
            type="button"
            onClick={handleShareToPc}
            disabled={busyAction !== null}
            className="tactile-btn-sm flex w-full items-center justify-center gap-2 rounded-xl bg-[#FDFBF7] py-3 text-xs font-bold text-[#18181B]"
          >
            <Share2 className="h-4 w-4 text-[#00AE42]" />
            {busyAction === "share"
              ? "Preparando .3mf y WhatsApp..."
              : "Descargar .3mf y abrir WhatsApp"}
          </button>

          <p className="rounded-xl border border-[#18181B]/20 bg-[#FDFBF7] px-3 py-2 text-[11px] leading-snug text-zinc-600">
            <strong>Nota móvil:</strong> <em>Bambu Handy</em> no lamina archivos{" "}
            <code>.3mf</code> o <code>.stl</code> sin laminar. Envía el{" "}
            <code>.3mf</code> a tu ordenador y ábrelo en <strong>Bambu Studio</strong>{" "}
            para enviarlo por Wi-Fi a tu A1 mini.
          </p>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => exportToSTL(mergedGeometry, project.name, exportOpts)}
              className="tactile-btn-sm flex items-center justify-center gap-1.5 rounded-xl bg-[#FDFBF7] py-2.5 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" />
              Descargar .STL
            </button>
            <button
              type="button"
              onClick={() => exportToOBJ(mergedGeometry, project.name, exportOpts)}
              className="tactile-btn-sm flex items-center justify-center gap-1.5 rounded-xl bg-[#FDFBF7] py-2.5 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" />
              Descargar .OBJ
            </button>
          </div>
        </div>

        {/* Bambu Studio A1 mini Recommended Quality Settings */}
        <div className="tactile-card mt-4 rounded-2xl p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sliders className="h-4 w-4 text-[#00AE42]" />
              <h3 className="font-[family-name:var(--font-space-grotesk)] text-xs font-bold uppercase tracking-wide">
                Ajustes Bambu Studio (A1 mini · Máxima calidad)
              </h3>
            </div>
            <button
              type="button"
              onClick={handleCopyPreset}
              className="flex items-center gap-1 rounded-lg border border-[#18181B] bg-[#F3F0E8] px-2 py-1 text-[10px] font-bold"
            >
              {copiedPreset ? (
                <>
                  <Check className="h-3 w-3 text-[#00AE42]" /> Copiado
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" /> Copiar
                </>
              )}
            </button>
          </div>

          <ul className="mt-2.5 space-y-1.5 text-[11px] leading-snug">
            {BAMBU_A1_MINI_QUALITY_PRESET.map((item) => (
              <li
                key={item.label}
                className="flex flex-col rounded-lg bg-[#F3F0E8] px-2.5 py-1.5"
              >
                <span className="font-bold text-[#18181B]">{item.label}</span>
                <span className="text-zinc-700">{item.value}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Dual-mode PDF section */}
        <div className="tactile-card mt-4 rounded-2xl p-4">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#FF551A]" />
            <h3 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold">
              PDF de prueba previo a imprimir (4 vistas)
            </h3>
          </div>
          <p className="mt-1 text-xs text-zinc-600">
            Revisa la pieza desde 4 ángulos en papel antes de gastar filamento.
          </p>

          <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl border-2 border-[#18181B] bg-[#F3F0E8] p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setPdfMode("marketing")}
              className={`rounded-lg py-2 transition-colors ${
                pdfMode === "marketing" ? "bg-[#FF551A] text-white" : ""
              }`}
            >
              Catálogo Marketing
            </button>
            <button
              type="button"
              onClick={() => setPdfMode("workshop")}
              className={`rounded-lg py-2 transition-colors ${
                pdfMode === "workshop" ? "bg-[#18181B] text-white" : ""
              }`}
            >
              Hoja de Taller
            </button>
          </div>

          <button
            type="button"
            onClick={handleGeneratePdf}
            disabled={busyAction !== null}
            className="tactile-btn mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF551A] py-3 text-sm font-bold text-white"
          >
            <FileText className="h-4 w-4" />
            {busyAction === "pdf" ? "Renderizando 4 vistas..." : "Generar y descargar PDF"}
          </button>
        </div>

        {feedback && (
          <div className="mt-4 space-y-2 rounded-xl border-2 border-[#18181B] bg-[#FDFBF7] p-3 text-xs font-medium text-[#18181B]">
            <p>{feedback}</p>
            {whatsappUrl && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tactile-btn-sm inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#00AE42] py-2 text-xs font-bold text-white"
              >
                <Share2 className="h-3.5 w-3.5" />
                Abrir WhatsApp ahora
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
