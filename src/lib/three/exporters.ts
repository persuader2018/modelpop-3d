import JSZip from "jszip";
import * as THREE from "three";
import { BAMBU_PRINTERS, type EditorParams } from "@/types/project";

export interface PrintStats {
  widthMm: number;
  depthMm: number;
  heightMm: number;
  estimatedVolumeCm3: number;
  estimatedWeightGrams: number;
  estimatedTimeMinutes: number;
  fitsBed: boolean;
  printerName: string;
}

export function calculatePrintStats(
  geometry: THREE.BufferGeometry,
  params: EditorParams
): PrintStats {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox ?? new THREE.Box3();
  const size = new THREE.Vector3();
  box.getSize(size);

  // Three.js is Y-up; 3D printer bed is X (width), Z (depth), Y (height)
  const widthMm = Math.round(size.x * 10) / 10;
  const depthMm = Math.round(size.z * 10) / 10;
  const heightMm = Math.round(size.y * 10) / 10;

  // Approximate volume assuming ~38% effective fill factor (walls + 12% infill)
  const boundingCm3 = (widthMm * depthMm * heightMm) / 1000;
  const estimatedVolumeCm3 = Math.max(2, Math.round(boundingCm3 * 0.34 * 10) / 10);
  const estimatedWeightGrams = Math.max(3, Math.round(estimatedVolumeCm3 * 1.24));
  const estimatedTimeMinutes = Math.max(18, Math.round(estimatedWeightGrams * 2.1));

  const printer = BAMBU_PRINTERS[params.printerModel];
  const fitsBed =
    widthMm <= printer.bedX && depthMm <= printer.bedY && heightMm <= printer.bedZ;

  return {
    widthMm,
    depthMm,
    heightMm,
    estimatedVolumeCm3,
    estimatedWeightGrams,
    estimatedTimeMinutes,
    fitsBed,
    printerName: printer.name,
  };
}

function sanitizeFilename(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "modelpop-3d"
  );
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Exports binary STL in millimeters rotated to Z-up (standard 3D slicer orientation).
 */
export function buildSTLBlob(geometry: THREE.BufferGeometry): Blob {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = nonIndexed.getAttribute("position");
  const triCount = Math.floor(pos.count / 3);
  const bufferLength = 84 + triCount * 50;
  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);

  const header = "ModelPop 3D Binary STL (mm)";
  for (let i = 0; i < 80; i++) {
    view.setUint8(i, i < header.length ? header.charCodeAt(i) : 32);
  }
  view.setUint32(80, triCount, true);

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const cb = new THREE.Vector3();
  const ab = new THREE.Vector3();

  // Map Three.js (X, Y-up, Z) -> Slicer (X, -Z, Y-up -> Z-up)
  const toZUp = (idx: number, out: THREE.Vector3) => {
    out.set(pos.getX(idx), -pos.getZ(idx), pos.getY(idx));
  };

  let offset = 84;
  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    toZUp(i0, vA);
    toZUp(i0 + 1, vB);
    toZUp(i0 + 2, vC);

    cb.subVectors(vC, vB);
    ab.subVectors(vA, vB);
    cb.cross(ab).normalize();

    view.setFloat32(offset, cb.x, true);
    view.setFloat32(offset + 4, cb.y, true);
    view.setFloat32(offset + 8, cb.z, true);
    offset += 12;

    for (const v of [vA, vB, vC]) {
      view.setFloat32(offset, v.x, true);
      view.setFloat32(offset + 4, v.y, true);
      view.setFloat32(offset + 8, v.z, true);
      offset += 12;
    }

    view.setUint16(offset, 0, true);
    offset += 2;
  }

  return new Blob([arrayBuffer], { type: "model/stl" });
}

export function exportToSTL(geometry: THREE.BufferGeometry, projectName: string): void {
  const blob = buildSTLBlob(geometry);
  triggerBlobDownload(blob, `${sanitizeFilename(projectName)}.stl`);
}

/**
 * Exports Wavefront OBJ in millimeters rotated to Z-up for slicers.
 */
export function buildOBJBlob(geometry: THREE.BufferGeometry, projectName: string): Blob {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = nonIndexed.getAttribute("position");
  const lines: string[] = [
    `# ModelPop 3D OBJ Export (millimeters)`,
    `o ${sanitizeFilename(projectName)}`,
  ];

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i).toFixed(3);
    const y = (-pos.getZ(i)).toFixed(3);
    const z = pos.getY(i).toFixed(3);
    lines.push(`v ${x} ${y} ${z}`);
  }

  const triCount = Math.floor(pos.count / 3);
  for (let t = 0; t < triCount; t++) {
    const a = t * 3 + 1;
    lines.push(`f ${a} ${a + 1} ${a + 2}`);
  }

  return new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
}

export function exportToOBJ(geometry: THREE.BufferGeometry, projectName: string): void {
  const blob = buildOBJBlob(geometry, projectName);
  triggerBlobDownload(blob, `${sanitizeFilename(projectName)}.obj`);
}

function geometryTo3MFObjectXml(
  geometry: THREE.BufferGeometry,
  objectId: number,
  objectName: string,
  materialGroupId: number,
  materialIndex: number
): string {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = nonIndexed.getAttribute("position");

  const verticesXml: string[] = [];
  const trianglesXml: string[] = [];

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i).toFixed(4);
    const y = (-pos.getZ(i)).toFixed(4);
    const z = pos.getY(i).toFixed(4);
    verticesXml.push(`          <vertex x="${x}" y="${y}" z="${z}" />`);
  }

  const triCount = Math.floor(pos.count / 3);
  for (let t = 0; t < triCount; t++) {
    const v1 = t * 3;
    trianglesXml.push(
      `          <triangle v1="${v1}" v2="${v1 + 1}" v3="${v1 + 2}" pid="${materialGroupId}" p1="${materialIndex}" />`
    );
  }

  return `    <object id="${objectId}" name="${objectName}" type="model">
      <mesh>
        <vertices>
${verticesXml.join("\n")}
        </vertices>
        <triangles>
${trianglesXml.join("\n")}
        </triangles>
      </mesh>
    </object>`;
}

/**
 * Generates a valid .3mf archive with millimeter units and Bambu Lab color materials
 * (separate sculpture + plinth objects when plinth is enabled so AMS color assignment works directly).
 */
export async function build3MFBlob(
  sculptureGeometry: THREE.BufferGeometry,
  plinthGeometry: THREE.BufferGeometry | null,
  params: EditorParams,
  projectName: string
): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();

  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>`;

  const baseHex = params.baseColor.toUpperCase();
  const accentHex = params.accentColor.toUpperCase();

  const objects: string[] = [
    geometryTo3MFObjectXml(sculptureGeometry, 2, "Modelo Principal", 1, 0),
  ];
  const buildItems: string[] = [`    <item objectid="2" />`];

  if (plinthGeometry) {
    objects.push(geometryTo3MFObjectXml(plinthGeometry, 3, "Peana Estudio", 1, 1));
    buildItems.push(`    <item objectid="3" />`);
  }

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="es-ES" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">${projectName}</metadata>
  <metadata name="Application">ModelPop 3D</metadata>
  <resources>
    <basematerials id="1">
      <base name="Filamento Principal" displaycolor="${baseHex}FF" />
      <base name="Filamento Peana AMS" displaycolor="${accentHex}FF" />
    </basematerials>
${objects.join("\n")}
  </resources>
  <build>
${buildItems.join("\n")}
  </build>
</model>`;

  zip.file("[Content_Types].xml", contentTypes);
  zip.folder("_rels")?.file(".rels", rootRels);
  zip.folder("3D")?.file("3dmodel.model", modelXml);

  const blob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.ms-package.3dmanufacturing-3dmodel+xml",
    compression: "DEFLATE",
  });

  return {
    blob,
    filename: `${sanitizeFilename(projectName)}-bambu.3mf`,
  };
}
