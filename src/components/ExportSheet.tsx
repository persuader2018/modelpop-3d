"use client";

import { useState } from "react";
import * as THREE from "three";
import {
  CheckCircle2,
  Download,
  FileText,
  Printer,
  Share2,
  X,
} from "lucide-react";
import {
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
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  if (!open || !sculptureGeometry || !mergedGeometry || !stats) return null;

  async function handleDownload3MF() {
    if (!sculptureGeometry) return;
    setBusyAction("3mf");
    setFeedback(null);
    try {
      const { blob, filename } = await build3MFBlob(
        sculptureGeometry,
        plinthGeometry,
        project.editorParams,
        project.name
      );
      triggerBlobDownload(blob, filename);
      setFeedback(
        "Archivo .3mf descargado. Ábrelo en Bambu Studio o envíalo desde tu móvil a Bambu Handy."
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleShareBambu() {
    if (!sculptureGeometry) return;
    setBusyAction("share");
    setFeedback(null);
    try {
      const { blob, filename } = await build3MFBlob(
        sculptureGeometry,
        plinthGeometry,
        project.editorParams,
        project.name
      );
      const file = new File([blob], filename, {
        type: "application/vnd.ms-package.3dmanufacturing-3dmodel+xml",
      });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `${project.name} — ModelPop 3D`,
          text: "Modelo 3D preparado para Bambu Studio / Bambu Handy",
          files: [file],
        });
        setFeedback("Compartido correctamente. Elige Bambu Handy o tu app de destino.");
      } else {
        triggerBlobDownload(blob, filename);
        setFeedback(
          "Tu navegador de ordenador no usa menú Compartir directo: hemos descargado el .3mf para que lo abras con doble clic en Bambu Studio."
        );
      }
    } catch {
      setFeedback("Compartir cancelado o no disponible en este dispositivo.");
    } finally {
      setBusyAction(null);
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

        {/* Bambu Lab 3MF Primary */}
        <div className="mt-4 space-y-2.5">
          <button
            type="button"
            onClick={handleDownload3MF}
            disabled={busyAction !== null}
            className="tactile-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[#00AE42] py-3.5 font-[family-name:var(--font-space-grotesk)] text-sm font-bold text-white"
          >
            <Printer className="h-4 w-4" />
            {busyAction === "3mf"
              ? "Generando .3mf..."
              : "Descargar .3mf para Bambu Studio"}
          </button>

          <button
            type="button"
            onClick={handleShareBambu}
            disabled={busyAction !== null}
            className="tactile-btn-sm flex w-full items-center justify-center gap-2 rounded-xl bg-[#FDFBF7] py-3 text-xs font-bold text-[#18181B]"
          >
            <Share2 className="h-4 w-4 text-[#00AE42]" />
            Enviar / Abrir en Bambu Handy (móvil)
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => exportToSTL(mergedGeometry, project.name)}
              className="tactile-btn-sm flex items-center justify-center gap-1.5 rounded-xl bg-[#FDFBF7] py-2.5 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" />
              Descargar .STL
            </button>
            <button
              type="button"
              onClick={() => exportToOBJ(mergedGeometry, project.name)}
              className="tactile-btn-sm flex items-center justify-center gap-1.5 rounded-xl bg-[#FDFBF7] py-2.5 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" />
              Descargar .OBJ
            </button>
          </div>
        </div>

        {/* Dual-mode PDF section */}
        <div className="tactile-card mt-5 rounded-2xl p-4">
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
          <div className="mt-4 rounded-xl border-2 border-[#18181B] bg-[#FDFBF7] p-3 text-xs font-medium text-[#18181B]">
            {feedback}
          </div>
        )}
      </div>
    </div>
  );
}
