import * as THREE from "three";
import type { EditorParams, PlinthShape } from "@/types/project";

export interface BuiltMeshResult {
  sculptureGeometry: THREE.BufferGeometry;
  plinthGeometry: THREE.BufferGeometry | null;
  mergedGeometry: THREE.BufferGeometry;
}

/**
 * Loads an image data URL into a grayscale + edge-enhanced heightmap grid.
 * If no image is provided (e.g., Demo Bust), generates a crisp sculpted bust heightmap.
 */
export async function extractHeightFieldFromImage(
  imageDataUrl: string | null,
  gridW = 84,
  gridH = 84
): Promise<Float32Array> {
  const field = new Float32Array(gridW * gridH);

  if (!imageDataUrl || typeof window === "undefined") {
    // Procedural sculpted bust / face silhouette for immediate demo testing
    for (let y = 0; y < gridH; y++) {
      const ny = (y / (gridH - 1)) * 2 - 1; // -1 (top) to +1 (bottom)
      for (let x = 0; x < gridW; x++) {
        const nx = (x / (gridW - 1)) * 2 - 1;
        // Head oval
        const headDx = nx / 0.48;
        const headDy = (ny + 0.16) / 0.56;
        const headDist = Math.sqrt(headDx * headDx + headDy * headDy);

        // Shoulders / torso base
        const shDx = nx / 0.78;
        const shDy = (ny - 0.68) / 0.42;
        const shDist = Math.sqrt(shDx * shDx + shDy * shDy);

        let h = 0;
        if (headDist < 1) {
          h = Math.max(h, Math.sqrt(Math.max(0, 1 - headDist * headDist)) * 0.82);
          // Nose bridge & brow subtle sculpting
          const nose = Math.exp(-((nx * 6.5) ** 2 + ((ny + 0.12) * 3.8) ** 2)) * 0.22;
          const brow = Math.exp(-((nx * 2.8) ** 2 + ((ny + 0.3) * 8) ** 2)) * 0.08;
          const chin = Math.exp(-((nx * 4.5) ** 2 + ((ny - 0.18) * 6) ** 2)) * 0.1;
          h += nose + brow + chin;
        }
        if (shDist < 1 && ny > 0.22) {
          const shoulderVol = Math.sqrt(Math.max(0, 1 - shDist * shDist)) * 0.65;
          h = Math.max(h, shoulderVol);
        }
        // Neck bridge
        if (Math.abs(nx) < 0.22 && ny > 0.12 && ny < 0.55) {
          const neck = Math.cos((nx / 0.22) * (Math.PI / 2)) * 0.52;
          h = Math.max(h, neck);
        }
        field[y * gridW + x] = Math.min(1, Math.max(0, h));
      }
    }
    return field;
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("No se pudo leer la imagen para 3D"));
    el.src = imageDataUrl;
  });

  const canvas = document.createElement("canvas");
  canvas.width = gridW;
  canvas.height = gridH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return field;

  // Center-crop cover into grid
  const scale = Math.max(gridW / img.width, gridH / img.height);
  const drawW = img.width * scale;
  const drawH = img.height * scale;
  const dx = (gridW - drawW) / 2;
  const dy = (gridH - drawH) / 2;
  ctx.drawImage(img, dx, dy, drawW, drawH);

  const pixels = ctx.getImageData(0, 0, gridW, gridH).data;

  // Estimate background luminance from corners to create soft foreground subject lift
  const cornerIdx = [
    0,
    (gridW - 1) * 4,
    ((gridH - 1) * gridW) * 4,
    ((gridH - 1) * gridW + (gridW - 1)) * 4,
  ];
  let bgLum = 0;
  for (const idx of cornerIdx) {
    bgLum += (0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2]) / 255;
  }
  bgLum /= cornerIdx.length;

  for (let y = 0; y < gridH; y++) {
    const ny = (y / (gridH - 1)) * 2 - 1;
    for (let x = 0; x < gridW; x++) {
      const nx = (x / (gridW - 1)) * 2 - 1;
      const i = (y * gridW + x) * 4;
      const lum = (0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]) / 255;

      // Radial center weighting so borders taper cleanly to the plate
      const radial = Math.sqrt(nx * nx + ny * ny);
      const mask = Math.max(0, 1 - Math.pow(Math.min(1, radial / 0.98), 2.6));

      // Combine luminance with contrast vs corner background
      const contrast = Math.abs(lum - bgLum);
      const baseVal = 0.55 * lum + 0.45 * contrast;
      field[y * gridW + x] = Math.min(1, Math.max(0, baseVal * mask));
    }
  }

  return field;
}

function smoothHeightField(
  input: Float32Array,
  gridW: number,
  gridH: number,
  passes: number
): Float32Array {
  let current = new Float32Array(input);
  for (let p = 0; p < passes; p++) {
    const next = new Float32Array(current.length);
    for (let y = 0; y < gridH; y++) {
      for (let x = 0; x < gridW; x++) {
        let sum = 0;
        let count = 0;
        for (let ky = -1; ky <= 1; ky++) {
          const yy = y + ky;
          if (yy < 0 || yy >= gridH) continue;
          for (let kx = -1; kx <= 1; kx++) {
            const xx = x + kx;
            if (xx < 0 || xx >= gridW) continue;
            const weight = kx === 0 && ky === 0 ? 2 : 1;
            sum += current[yy * gridW + xx] * weight;
            count += weight;
          }
        }
        next[y * gridW + x] = sum / count;
      }
    }
    current = next;
  }
  return current;
}

function createPlinthGeometry(
  shape: PlinthShape,
  widthMm: number,
  depthMm: number,
  heightMm: number
): THREE.BufferGeometry | null {
  if (shape === "none" || heightMm <= 0.5) return null;

  let geom: THREE.BufferGeometry;
  const radius = Math.max(widthMm, depthMm) * 0.52;

  if (shape === "circle") {
    geom = new THREE.CylinderGeometry(radius * 0.95, radius, heightMm, 48);
  } else if (shape === "beveled") {
    geom = new THREE.CylinderGeometry(radius * 0.84, radius * 1.02, heightMm, 8);
  } else {
    geom = new THREE.BoxGeometry(widthMm * 1.06, heightMm, Math.max(depthMm * 1.15, widthMm * 0.45));
  }

  // Place plinth bottom at y = 0, top at y = heightMm
  geom.translate(0, heightMm / 2, 0);
  return geom.toNonIndexed();
}

/**
 * Merges multiple non-indexed BufferGeometries with vertex normals into one watertight printable geometry.
 */
function mergeBufferGeometries(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = geometries.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.getAttribute("position").count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (const g of nonIndexed) {
    g.computeVertexNormals();
    const pos = g.getAttribute("position");
    const norm = g.getAttribute("normal");
    positions.set(pos.array as Float32Array, offset * 3);
    normals.set(norm.array as Float32Array, offset * 3);
    offset += pos.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  merged.computeBoundingBox();
  return merged;
}

/**
 * Builds a watertight, manifold 3D sculpture + optional plinth in millimeters (Y-up in Three.js, resting at y=0).
 */
export function buildPrintableMesh(
  rawField: Float32Array,
  params: EditorParams,
  gridW = 84,
  gridH = 84
): BuiltMeshResult {
  const smoothed = smoothHeightField(
    rawField,
    gridW,
    gridH,
    Math.max(0, Math.min(6, Math.round(params.smoothingPasses)))
  );

  // Determine active Y rows after top/bottom clipping
  const startRow = Math.min(
    gridH - 6,
    Math.max(0, Math.floor((params.clipTopPct / 100) * (gridH - 1)))
  );
  const endRow = Math.max(
    startRow + 5,
    Math.min(gridH - 1, Math.floor(((100 - params.clipBottomPct) / 100) * (gridH - 1)))
  );

  const activeRows = endRow - startRow + 1;
  const plinthOffset =
    params.plinthShape !== "none" ? Math.max(2, params.plinthHeightMm) : 0;
  const sculptureHeightMm = Math.max(20, params.targetHeightMm - plinthOffset);
  const sculptureWidthMm = sculptureHeightMm * 0.85;
  const backThicknessMm = Math.max(4, params.depthScaleMm * 0.28);
  const reliefDepthMm = Math.max(4, params.depthScaleMm);

  const cols = gridW;
  const frontZ = new Float32Array(cols * activeRows);

  for (let r = 0; r < activeRows; r++) {
    const srcY = startRow + r;
    for (let x = 0; x < cols; x++) {
      let val = smoothed[srcY * gridW + x];
      if (params.invertedRelief) val = 1 - val;
      // Taper top & bottom edges slightly unless clipped flat
      frontZ[r * cols + x] = backThicknessMm + val * reliefDepthMm;
    }
  }

  // Helper to convert (col, row, z) into (X, Y, Z) in mm centered at X=0, Z=0, base at Y=0
  const zCenter = (backThicknessMm + reliefDepthMm * 0.45) / 2;
  const toWorld = (c: number, r: number, zVal: number): [number, number, number] => {
    const wx = ((c / (cols - 1)) - 0.5) * sculptureWidthMm;
    const wy = (1 - r / (activeRows - 1)) * sculptureHeightMm;
    const wz = zVal - zCenter;
    return [wx, wy, wz];
  };

  const triVerts: number[] = [];
  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number]
  ) => {
    triVerts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  const backZ = -zCenter;

  // 1. Front sculpted surface + flat back closing wall
  for (let r = 0; r < activeRows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const p00 = toWorld(c, r, frontZ[r * cols + c]);
      const p10 = toWorld(c + 1, r, frontZ[r * cols + (c + 1)]);
      const p01 = toWorld(c, r + 1, frontZ[(r + 1) * cols + c]);
      const p11 = toWorld(c + 1, r + 1, frontZ[(r + 1) * cols + (c + 1)]);

      pushTri(p00, p01, p11);
      pushTri(p00, p11, p10);

      // Back face (opposite winding)
      const b00: [number, number, number] = [p00[0], p00[1], backZ];
      const b10: [number, number, number] = [p10[0], p10[1], backZ];
      const b01: [number, number, number] = [p01[0], p01[1], backZ];
      const b11: [number, number, number] = [p11[0], p11[1], backZ];

      pushTri(b00, b11, b01);
      pushTri(b00, b10, b11);
    }
  }

  // 2. Perimeter closing walls (top, bottom, left, right) for watertight manifold solid
  // Top edge (r = 0)
  for (let c = 0; c < cols - 1; c++) {
    const f0 = toWorld(c, 0, frontZ[c]);
    const f1 = toWorld(c + 1, 0, frontZ[c + 1]);
    const b0: [number, number, number] = [f0[0], f0[1], backZ];
    const b1: [number, number, number] = [f1[0], f1[1], backZ];
    pushTri(f0, f1, b1);
    pushTri(f0, b1, b0);
  }
  // Bottom edge (r = activeRows - 1) -> flat base on plate
  const lr = activeRows - 1;
  for (let c = 0; c < cols - 1; c++) {
    const f0 = toWorld(c, lr, frontZ[lr * cols + c]);
    const f1 = toWorld(c + 1, lr, frontZ[lr * cols + (c + 1)]);
    const b0: [number, number, number] = [f0[0], f0[1], backZ];
    const b1: [number, number, number] = [f1[0], f1[1], backZ];
    pushTri(f0, b1, f1);
    pushTri(f0, b0, b1);
  }
  // Left edge (c = 0)
  for (let r = 0; r < activeRows - 1; r++) {
    const f0 = toWorld(0, r, frontZ[r * cols]);
    const f1 = toWorld(0, r + 1, frontZ[(r + 1) * cols]);
    const b0: [number, number, number] = [f0[0], f0[1], backZ];
    const b1: [number, number, number] = [f1[0], f1[1], backZ];
    pushTri(f0, b0, b1);
    pushTri(f0, b1, f1);
  }
  // Right edge (c = cols - 1)
  const lc = cols - 1;
  for (let r = 0; r < activeRows - 1; r++) {
    const f0 = toWorld(lc, r, frontZ[r * cols + lc]);
    const f1 = toWorld(lc, r + 1, frontZ[(r + 1) * cols + lc]);
    const b0: [number, number, number] = [f0[0], f0[1], backZ];
    const b1: [number, number, number] = [f1[0], f1[1], backZ];
    pushTri(f0, f1, b1);
    pushTri(f0, b1, b0);
  }

  const sculptureGeometry = new THREE.BufferGeometry();
  sculptureGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(triVerts), 3)
  );
  // Shift sculpture up onto the plinth (with 0.5mm overlap so slicer treats it as solid contact)
  if (plinthOffset > 0) {
    sculptureGeometry.translate(0, Math.max(0, plinthOffset - 0.5), 0);
  }
  sculptureGeometry.computeVertexNormals();
  sculptureGeometry.computeBoundingBox();

  const plinthGeometry = createPlinthGeometry(
    params.plinthShape,
    sculptureWidthMm,
    backThicknessMm + reliefDepthMm * 0.7,
    plinthOffset
  );

  const mergedGeometry = plinthGeometry
    ? mergeBufferGeometries([sculptureGeometry, plinthGeometry])
    : sculptureGeometry.clone();

  return {
    sculptureGeometry,
    plinthGeometry,
    mergedGeometry,
  };
}
