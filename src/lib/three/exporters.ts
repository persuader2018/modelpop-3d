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

export interface ExportOptions {
  flattenBaseMm?: number;
}

export interface PreparedMeshData {
  verts: Array<[number, number, number]>;
  tris: Array<[number, number, number]>;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerY: number;
}

export interface BambuQualitySetting {
  label: string;
  value: string;
}

export const BAMBU_A1_MINI_QUALITY_PRESET: BambuQualitySetting[] = [
  { label: "Impresora y boquilla", value: "Bambu Lab A1 mini · Boquilla 0.4 mm" },
  { label: "Altura de capa (Calidad)", value: "0.12 mm High Quality (o 0.08 mm Extra Fine)" },
  { label: "Paredes y tapas", value: "3 bucles de pared · 5 capas sup./inf." },
  { label: "Relleno", value: "15% Gyroid (equilibrio sólido sin vibrar)" },
  { label: "Soportes (si hay voladizos)", value: "Árbol (automático) · Solo en placa · Ángulo 30°" },
  { label: "Adherencia a la cama", value: "Borde exterior (Outer brim) 5 mm" },
  { label: "Velocidad recomendada", value: "Pared exterior 60 mm/s · Primera capa 35 mm/s" },
];

export const BAMBU_A1_MINI_PRESET_TEXT = [
  "Ajustes recomendados Bambu Studio — Bambu Lab A1 mini (Máxima calidad):",
  ...BAMBU_A1_MINI_QUALITY_PRESET.map((s) => `- ${s.label}: ${s.value}`),
].join("\n");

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

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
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
 * Converts Three.js Y-up BufferGeometry to Z-up slicer coordinates, welds coincident
 * vertices into a connected manifold mesh, strips degenerate triangles and floating
 * micro-islands (< 2% of main mesh), and optionally flattens/grounds base cleanly on Z=0.
 */
export function preparePrintableMeshData(
  geometry: THREE.BufferGeometry,
  options?: { flattenBaseMm?: number; dropSmallIslands?: boolean }
): PreparedMeshData {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = nonIndexed.getAttribute("position");
  const rawTriCount = Math.floor(pos.count / 3);

  const vertMap = new Map<string, number>();
  const verts: Array<[number, number, number]> = [];
  const rawTris: Array<[number, number, number]> = [];

  for (let t = 0; t < rawTriCount; t++) {
    const idx: [number, number, number] = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const i = t * 3 + c;
      // Map Three.js (X, Y-up, Z) -> Slicer (X, -Z, Y-up -> Z-up)
      const x = pos.getX(i);
      const y = -pos.getZ(i);
      const z = pos.getY(i);
      const key = `${Math.round(x * 1000)}_${Math.round(y * 1000)}_${Math.round(z * 1000)}`;
      let vIdx = vertMap.get(key);
      if (vIdx === undefined) {
        vIdx = verts.length;
        vertMap.set(key, vIdx);
        verts.push([x, y, z]);
      }
      idx[c] = vIdx;
    }

    if (idx[0] === idx[1] || idx[1] === idx[2] || idx[2] === idx[0]) continue;
    const a = verts[idx[0]];
    const b = verts[idx[1]];
    const c = verts[idx[2]];
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const abz = b[2] - a[2];
    const acx = c[0] - a[0];
    const acy = c[1] - a[1];
    const acz = c[2] - a[2];
    const cx = aby * acz - abz * acy;
    const cy = abz * acx - abx * acz;
    const cz = abx * acy - aby * acx;
    if (cx * cx + cy * cy + cz * cz < 1e-10) continue;

    rawTris.push(idx);
  }

  let tris = rawTris;

  // Strip disconnected floating micro-regions (causes floating region errors in Bambu Studio)
  if ((options?.dropSmallIslands ?? true) && rawTris.length > 24) {
    const parent = new Int32Array(verts.length);
    for (let i = 0; i < verts.length; i++) parent[i] = i;

    const find = (x: number): number => {
      let r = x;
      while (parent[r] !== r) r = parent[r];
      let curr = x;
      while (curr !== r) {
        const next = parent[curr];
        parent[curr] = r;
        curr = next;
      }
      return r;
    };
    const unite = (u: number, v: number) => {
      const ru = find(u);
      const rv = find(v);
      if (ru !== rv) parent[rv] = ru;
    };

    for (const [v0, v1, v2] of rawTris) {
      unite(v0, v1);
      unite(v1, v2);
    }

    const counts = new Map<number, number>();
    let maxCount = 0;
    for (const [v0] of rawTris) {
      const root = find(v0);
      const cnt = (counts.get(root) ?? 0) + 1;
      counts.set(root, cnt);
      if (cnt > maxCount) maxCount = cnt;
    }

    const minKeep = Math.max(12, Math.floor(maxCount * 0.02));
    const filtered = rawTris.filter(([v0]) => (counts.get(find(v0)) ?? 0) >= minKeep);
    if (filtered.length > 0) {
      tris = filtered;
    }
  }

  // Re-index to active vertices only and compute bounds
  const remap = new Int32Array(verts.length).fill(-1);
  const compactVerts: Array<[number, number, number]> = [];
  const compactTris: Array<[number, number, number]> = [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const [v0, v1, v2] of tris) {
    const out: [number, number, number] = [0, 0, 0];
    const src = [v0, v1, v2];
    for (let k = 0; k < 3; k++) {
      const oldIdx = src[k];
      let newIdx = remap[oldIdx];
      if (newIdx === -1) {
        const pt = verts[oldIdx];
        newIdx = compactVerts.length;
        remap[oldIdx] = newIdx;
        compactVerts.push([pt[0], pt[1], pt[2]]);
        if (pt[0] < minX) minX = pt[0];
        if (pt[0] > maxX) maxX = pt[0];
        if (pt[1] < minY) minY = pt[1];
        if (pt[1] > maxY) maxY = pt[1];
        if (pt[2] < minZ) minZ = pt[2];
        if (pt[2] > maxZ) maxZ = pt[2];
      }
      out[k] = newIdx;
    }
    compactTris.push(out);
  }

  if (compactVerts.length === 0) {
    return { verts: [], tris: [], minZ: 0, maxZ: 0, centerX: 0, centerY: 0 };
  }

  // Ground to Z = 0 and optionally flatten bottom slice for rock-solid bed adhesion
  const requestedFlatten = options?.flattenBaseMm ?? 0;
  const safeFlatten =
    requestedFlatten > 0
      ? Math.min(requestedFlatten, Math.max(0, (maxZ - minZ) * 0.08))
      : 0;

  for (const pt of compactVerts) {
    pt[2] = Math.max(0, pt[2] - minZ - safeFlatten);
  }

  // Filter out any triangles that became zero-area after base flattening
  const finalTris =
    safeFlatten > 0
      ? compactTris.filter(([ia, ib, ic]) => {
          const a = compactVerts[ia];
          const b = compactVerts[ib];
          const c = compactVerts[ic];
          const abx = b[0] - a[0];
          const aby = b[1] - a[1];
          const abz = b[2] - a[2];
          const acx = c[0] - a[0];
          const acy = c[1] - a[1];
          const acz = c[2] - a[2];
          const cx = aby * acz - abz * acy;
          const cy = abz * acx - abx * acz;
          const cz = abx * acy - aby * acx;
          return cx * cx + cy * cy + cz * cz >= 1e-10;
        })
      : compactTris;

  return {
    verts: compactVerts,
    tris: finalTris,
    minZ: 0,
    maxZ: Math.max(0, maxZ - minZ - safeFlatten),
    centerX: (minX + maxX) * 0.5,
    centerY: (minY + maxY) * 0.5,
  };
}

/**
 * Exports clean welded binary STL in millimeters rotated to Z-up and grounded at Z=0.
 */
export function buildSTLBlob(
  geometry: THREE.BufferGeometry,
  options?: ExportOptions
): Blob {
  const mesh = preparePrintableMeshData(geometry, {
    flattenBaseMm: options?.flattenBaseMm ?? 0,
  });
  const triCount = mesh.tris.length;
  const bufferLength = 84 + triCount * 50;
  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);

  const header = "ModelPop 3D Manifold Binary STL (mm)";
  for (let i = 0; i < 80; i++) {
    view.setUint8(i, i < header.length ? header.charCodeAt(i) : 32);
  }
  view.setUint32(80, triCount, true);

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const cb = new THREE.Vector3();
  const ab = new THREE.Vector3();

  let offset = 84;
  for (const [i0, i1, i2] of mesh.tris) {
    const p0 = mesh.verts[i0];
    const p1 = mesh.verts[i1];
    const p2 = mesh.verts[i2];
    vA.set(p0[0] - mesh.centerX, p0[1] - mesh.centerY, p0[2]);
    vB.set(p1[0] - mesh.centerX, p1[1] - mesh.centerY, p1[2]);
    vC.set(p2[0] - mesh.centerX, p2[1] - mesh.centerY, p2[2]);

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

export function exportToSTL(
  geometry: THREE.BufferGeometry,
  projectName: string,
  options?: ExportOptions
): void {
  const blob = buildSTLBlob(geometry, options);
  triggerBlobDownload(blob, `${sanitizeFilename(projectName)}.stl`);
}

/**
 * Exports clean welded Wavefront OBJ in millimeters rotated to Z-up and grounded at Z=0.
 */
export function buildOBJBlob(
  geometry: THREE.BufferGeometry,
  projectName: string,
  options?: ExportOptions
): Blob {
  const mesh = preparePrintableMeshData(geometry, {
    flattenBaseMm: options?.flattenBaseMm ?? 0,
  });
  const lines: string[] = [
    "# ModelPop 3D Manifold OBJ Export (millimeters)",
    `o ${sanitizeFilename(projectName)}`,
  ];

  for (const [x, y, z] of mesh.verts) {
    lines.push(
      `v ${(x - mesh.centerX).toFixed(3)} ${(y - mesh.centerY).toFixed(3)} ${z.toFixed(3)}`
    );
  }

  for (const [a, b, c] of mesh.tris) {
    lines.push(`f ${a + 1} ${b + 1} ${c + 1}`);
  }

  return new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
}

export function exportToOBJ(
  geometry: THREE.BufferGeometry,
  projectName: string,
  options?: ExportOptions
): void {
  const blob = buildOBJBlob(geometry, projectName, options);
  triggerBlobDownload(blob, `${sanitizeFilename(projectName)}.obj`);
}

function preparedMeshTo3MFObjectXml(
  mesh: PreparedMeshData,
  objectId: number,
  objectName: string,
  materialGroupId: number,
  materialIndex: number,
  shiftX: number,
  shiftY: number,
  shiftZ = 0
): string {
  const verticesXml: string[] = new Array(mesh.verts.length);
  for (let i = 0; i < mesh.verts.length; i++) {
    const [x, y, z] = mesh.verts[i];
    const fx = (x - shiftX).toFixed(4);
    const fy = (y - shiftY).toFixed(4);
    const fz = Math.max(0, z + shiftZ).toFixed(4);
    verticesXml[i] = `          <vertex x="${fx}" y="${fy}" z="${fz}" />`;
  }

  const trianglesXml: string[] = new Array(mesh.tris.length);
  for (let t = 0; t < mesh.tris.length; t++) {
    const [v1, v2, v3] = mesh.tris[t];
    trianglesXml[t] =
      `          <triangle v1="${v1}" v2="${v2}" v3="${v3}" pid="${materialGroupId}" p1="${materialIndex}" />`;
  }

  return `    <object id="${objectId}" name="${escapeXml(objectName)}" type="model">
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
 * Generates a clean welded .3mf archive in millimeters with Z=0 bed grounding,
 * disconnected-island cleanup, and Bambu Lab AMS materials.
 */
export async function build3MFBlob(
  sculptureGeometry: THREE.BufferGeometry,
  plinthGeometry: THREE.BufferGeometry | null,
  params: EditorParams,
  projectName: string,
  options?: ExportOptions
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

  const objects: string[] = [];
  const buildItems: string[] = [];

  if (plinthGeometry) {
    const plinthMesh = preparePrintableMeshData(plinthGeometry, { flattenBaseMm: 0 });
    const sculptureMesh = preparePrintableMeshData(sculptureGeometry, { flattenBaseMm: 0 });
    // Overlap sculpture slightly into plinth top so slicer never sees an empty layer gap
    const plinthTopZ = Math.max(0.5, plinthMesh.maxZ);
    const sculptureShiftZ = Math.max(0.4, plinthTopZ - 0.6);

    objects.push(
      preparedMeshTo3MFObjectXml(
        sculptureMesh,
        2,
        "Modelo Principal",
        1,
        0,
        plinthMesh.centerX,
        plinthMesh.centerY,
        sculptureShiftZ
      )
    );
    objects.push(
      preparedMeshTo3MFObjectXml(
        plinthMesh,
        3,
        "Peana Estudio",
        1,
        1,
        plinthMesh.centerX,
        plinthMesh.centerY,
        0
      )
    );
    buildItems.push(`    <item objectid="2" />`);
    buildItems.push(`    <item objectid="3" />`);
  } else {
    const sculptureMesh = preparePrintableMeshData(sculptureGeometry, {
      flattenBaseMm: options?.flattenBaseMm ?? 0,
    });
    objects.push(
      preparedMeshTo3MFObjectXml(
        sculptureMesh,
        2,
        "Modelo Principal",
        1,
        0,
        sculptureMesh.centerX,
        sculptureMesh.centerY,
        0
      )
    );
    buildItems.push(`    <item objectid="2" />`);
  }

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="es-ES" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">${escapeXml(projectName)}</metadata>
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
