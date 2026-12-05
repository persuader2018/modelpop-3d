import { jsPDF } from "jspdf";
import * as THREE from "three";
import type { PrintStats } from "@/lib/three/exporters";
import type { ModelProject } from "@/types/project";

export type PdfMode = "marketing" | "workshop";

interface RenderedViews {
  front: string;
  profile: string;
  back: string;
  iso: string;
}

/**
 * Renders 4 clean studio camera angles of the 3D model offscreen into PNG data URLs.
 */
function renderFourAngles(
  sculptureGeom: THREE.BufferGeometry,
  plinthGeom: THREE.BufferGeometry | null,
  baseColor: string,
  accentColor: string,
  backgroundHex: string
): RenderedViews {
  const width = 520;
  const height = 420;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(width, height);
  renderer.setClearColor(new THREE.Color(backgroundHex), 1);

  const scene = new THREE.Scene();

  const ambient = new THREE.AmbientLight(0xffffff, 0.85);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xfff8ee, 1.3);
  keyLight.position.set(160, 220, 180);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xeef4ff, 0.55);
  fillLight.position.set(-140, 90, -120);
  scene.add(fillLight);

  const group = new THREE.Group();
  const mainMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(baseColor),
    roughness: 0.45,
    metalness: 0.05,
  });
  group.add(new THREE.Mesh(sculptureGeom, mainMat));

  if (plinthGeom) {
    const plinthMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentColor),
      roughness: 0.5,
      metalness: 0.05,
    });
    group.add(new THREE.Mesh(plinthGeom, plinthMat));
  }

  // Center vertically
  const box = new THREE.Box3().setFromObject(group);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);
  group.position.sub(center);
  scene.add(group);

  const maxDim = Math.max(size.x, size.y, size.z, 60);
  const dist = maxDim * 1.75;
  const camera = new THREE.PerspectiveCamera(35, width / height, 0.5, 2500);

  const capture = (pos: [number, number, number]): string => {
    camera.position.set(pos[0], pos[1], pos[2]);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL("image/png");
  };

  const front = capture([0, maxDim * 0.1, dist]);
  const profile = capture([dist, maxDim * 0.1, dist * 0.15]);
  const back = capture([0, maxDim * 0.12, -dist]);
  const iso = capture([dist * 0.72, maxDim * 0.48, dist * 0.78]);

  mainMat.dispose();
  renderer.dispose();

  return { front, profile, back, iso };
}

export async function generateModelPdf(
  project: ModelProject,
  sculptureGeom: THREE.BufferGeometry,
  plinthGeom: THREE.BufferGeometry | null,
  stats: PrintStats,
  mode: PdfMode
): Promise<void> {
  const isMarketing = mode === "marketing";
  const viewBg = isMarketing ? "#F3F0E8" : "#FFFFFF";
  const views = renderFourAngles(
    sculptureGeom,
    plinthGeom,
    project.editorParams.baseColor,
    project.editorParams.accentColor,
    viewBg
  );

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = 210;

  if (isMarketing) {
    // Warm paper background
    doc.setFillColor(243, 240, 232);
    doc.rect(0, 0, 210, 297, "F");

    // Top studio bar
    doc.setFillColor(24, 24, 27);
    doc.rect(0, 0, pageW, 24, "F");
    doc.setFillColor(255, 85, 26);
    doc.rect(14, 7, 10, 10, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text("MODELPOP 3D — CATALOGO DE IMPRESION", 28, 13.5);
    doc.setFontSize(8.5);
    doc.setFont("helvetica", "normal");
    doc.text("FICHA PREVIA GENERADA CON IA", 28, 18.5);

    // Headline & tagline
    doc.setTextColor(24, 24, 27);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(22);
    const headlineLines = doc.splitTextToSize(
      project.aiMarketingCopy.headline || project.name,
      180
    );
    doc.text(headlineLines, 14, 38);

    const afterHeadlineY = 38 + headlineLines.length * 8;
    doc.setTextColor(255, 85, 26);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(project.aiMarketingCopy.tagline, 14, afterHeadlineY + 2);

    doc.setTextColor(63, 63, 70);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    const descLines = doc.splitTextToSize(project.aiMarketingCopy.description, 182);
    doc.text(descLines, 14, afterHeadlineY + 10);

    // 4 Views grid
    const gridTop = afterHeadlineY + 26;
    const cardW = 88;
    const cardH = 68;
    const positions: Array<{ label: string; img: string; x: number; y: number }> = [
      { label: "VISTA FRONTAL", img: views.front, x: 14, y: gridTop },
      { label: "VISTA PERFIL", img: views.profile, x: 108, y: gridTop },
      { label: "VISTA TRASERA", img: views.back, x: 14, y: gridTop + 74 },
      { label: "VISTA ISOMETRICA 3D", img: views.iso, x: 108, y: gridTop + 74 },
    ];

    for (const item of positions) {
      doc.setFillColor(253, 251, 247);
      doc.setDrawColor(24, 24, 27);
      doc.setLineWidth(0.6);
      doc.rect(item.x, item.y, cardW, cardH, "FD");
      doc.addImage(item.img, "PNG", item.x + 2, item.y + 2, cardW - 4, cardH - 12);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(24, 24, 27);
      doc.text(item.label, item.x + 4, item.y + cardH - 4);
    }

    // Specs & tips card
    const specY = gridTop + 154;
    doc.setFillColor(253, 251, 247);
    doc.rect(14, specY, 182, 48, "FD");
    doc.setFillColor(0, 174, 66);
    doc.rect(14, specY, 182, 7, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(
      `LISTO PARA ${stats.printerName.toUpperCase()}  |  ${stats.widthMm} x ${stats.depthMm} x ${stats.heightMm} mm`,
      18,
      specY + 4.8
    );

    doc.setTextColor(24, 24, 27);
    doc.setFontSize(9.5);
    doc.text(
      `Filamento estimado: ~${stats.estimatedWeightGrams} g  |  Tiempo aprox: ~${stats.estimatedTimeMinutes} min`,
      18,
      specY + 14
    );
    doc.text(`Material sugerido: ${project.aiMarketingCopy.materialSuggestion}`, 18, specY + 20);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    let tipY = specY + 28;
    for (const tip of project.aiMarketingCopy.printTips.slice(0, 3)) {
      doc.text(`• ${tip}`, 18, tipY);
      tipY += 5.5;
    }
  } else {
    // Ink-saver clean white Workshop Sheet
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, 210, 297, "F");

    doc.setDrawColor(24, 24, 27);
    doc.setLineWidth(0.5);
    doc.rect(12, 12, 186, 20);

    doc.setTextColor(24, 24, 27);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text(`HOJA DE TALLER — ${project.name.toUpperCase()}`, 16, 20);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(
      `Impresora: ${stats.printerName}   |   Escala: ${stats.widthMm} x ${stats.depthMm} x ${stats.heightMm} mm   |   Cabe en cama: ${stats.fitsBed ? "SI" : "NO"}`,
      16,
      27
    );

    const gridTop = 38;
    const cardW = 90;
    const cardH = 72;
    const viewsList = [
      { label: "1. FRONTAL", img: views.front, x: 12, y: gridTop },
      { label: "2. PERFIL", img: views.profile, x: 108, y: gridTop },
      { label: "3. TRASERA", img: views.back, x: 12, y: gridTop + 78 },
      { label: "4. ISOMETRICA", img: views.iso, x: 108, y: gridTop + 78 },
    ];

    for (const item of viewsList) {
      doc.setDrawColor(160, 160, 165);
      doc.rect(item.x, item.y, cardW, cardH);
      doc.addImage(item.img, "PNG", item.x + 2, item.y + 2, cardW - 4, cardH - 11);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.text(item.label, item.x + 3, item.y + cardH - 3.5);
    }

    const tableY = gridTop + 158;
    doc.setDrawColor(24, 24, 27);
    doc.rect(12, tableY, 186, 74);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("VERIFICACION TECNICA ANTES DE IMPRIMIR", 16, tableY + 8);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    const lines = [
      `[ ] Medidas finales: ${stats.widthMm} mm (ancho) x ${stats.depthMm} mm (fondo) x ${stats.heightMm} mm (alto)`,
      `[ ] Filamento estimado: ${stats.estimatedWeightGrams} g (${stats.estimatedVolumeCm3} cm3) | Tiempo aprox: ${stats.estimatedTimeMinutes} min`,
      `[ ] Peana: ${project.editorParams.plinthShape} (${project.editorParams.plinthHeightMm} mm) | Suavizado nivel ${project.editorParams.smoothingPasses}`,
      `[ ] Colores AMS: Principal ${project.editorParams.baseColor} | Peana ${project.editorParams.accentColor}`,
      `[ ] Limpiar placa PEI de la ${stats.printerName} y comprobar primera capa en Bambu Studio`,
    ];
    let yCursor = tableY + 18;
    for (const l of lines) {
      doc.text(l, 16, yCursor);
      yCursor += 10;
    }
  }

  const suffix = isMarketing ? "catalogo-ia" : "hoja-taller";
  const safeName = project.name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .toLowerCase();
  doc.save(`${safeName || "modelpop"}-${suffix}.pdf`);
}
