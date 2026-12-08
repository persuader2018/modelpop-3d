import * as THREE from "three";
import type { EditorParams, PlinthShape } from "@/types/project";

export const MESH_GRID_SIZE = 136;

export interface SubjectFields {
  heightField: Float32Array;
  bgDistanceField: Float32Array;
  gridW: number;
  gridH: number;
  isProcedural: boolean;
}

export interface BuiltMeshResult {
  sculptureGeometry: THREE.BufferGeometry;
  plinthGeometry: THREE.BufferGeometry | null;
  mergedGeometry: THREE.BufferGeometry;
}

/**
 * Extracts both fine surface detail (heightField) and background separation (bgDistanceField)
 * at high resolution (136x136) from a captured image or generates a freestanding bust silhouette.
 */
export async function extractSubjectFieldsFromImage(
  imageDataUrl: string | null,
  gridW = MESH_GRID_SIZE,
  gridH = MESH_GRID_SIZE
): Promise<SubjectFields> {
  const heightField = new Float32Array(gridW * gridH);
  const bgDistanceField = new Float32Array(gridW * gridH);

  if (!imageDataUrl || typeof window === "undefined") {
    for (let y = 0; y < gridH; y++) {
      const ny = (y / (gridH - 1)) * 2 - 1;
      for (let x = 0; x < gridW; x++) {
        const nx = (x / (gridW - 1)) * 2 - 1;

        const headDx = nx / 0.43;
        const headDy = (ny + 0.22) / 0.52;
        const headDist = Math.sqrt(headDx * headDx + headDy * headDy);

        const shDx = nx / 0.72;
        const shDy = (ny - 0.72) / 0.36;
        const shDist = Math.sqrt(shDx * shDx + shDy * shDy);

        const inNeck = Math.abs(nx) < 0.19 && ny > 0.08 && ny < 0.56;
        const inHead = headDist < 1;
        const inShoulders = shDist < 1 && ny > 0.34 && ny < 0.94;

        let h = 0;
        let inside = false;

        if (inHead) {
          inside = true;
          h = Math.max(h, Math.sqrt(Math.max(0, 1 - headDist * headDist)) * 0.82);
          const nose = Math.exp(-((nx * 7.2) ** 2 + ((ny + 0.16) * 4.2) ** 2)) * 0.24;
          const brow = Math.exp(-((nx * 3.1) ** 2 + ((ny + 0.34) * 8.5) ** 2)) * 0.09;
          const eyes =
            (Math.exp(-(((nx - 0.14) * 10) ** 2 + ((ny + 0.24) * 11) ** 2)) +
              Math.exp(-(((nx + 0.14) * 10) ** 2 + ((ny + 0.24) * 11) ** 2))) *
            -0.08;
          const lips = Math.exp(-((nx * 6.5) ** 2 + ((ny - 0.02) * 14) ** 2)) * 0.08;
          const chin = Math.exp(-((nx * 4.8) ** 2 + ((ny - 0.14) * 7) ** 2)) * 0.11;
          h += nose + brow + eyes + lips + chin;
        }
        if (inShoulders) {
          inside = true;
          const shoulderVol = Math.sqrt(Math.max(0, 1 - shDist * shDist)) * 0.65;
          h = Math.max(h, shoulderVol);
        }
        if (inNeck) {
          inside = true;
          const neck = Math.cos((nx / 0.19) * (Math.PI / 2)) * 0.56;
          h = Math.max(h, neck);
        }

        const idx = y * gridW + x;
        heightField[idx] = inside ? Math.min(1, Math.max(0.08, h)) : 0;
        bgDistanceField[idx] = inside ? 1.0 : 0.0;
      }
    }
    return { heightField, bgDistanceField, gridW, gridH, isProcedural: true };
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
  if (!ctx) return { heightField, bgDistanceField, gridW, gridH, isProcedural: false };

  const scale = Math.max(gridW / img.width, gridH / img.height);
  const drawW = img.width * scale;
  const drawH = img.height * scale;
  const dx = (gridW - drawW) / 2;
  const dy = (gridH - drawH) / 2;
  ctx.drawImage(img, dx, dy, drawW, drawH);

  const pixels = ctx.getImageData(0, 0, gridW, gridH).data;

  // Sample outer border strip (top, bottom, left, right) to estimate background color
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let borderCount = 0;
  const strip = 4;
  for (let y = 0; y < gridH; y++) {
    for (let x = 0; x < gridW; x++) {
      if (y < strip || y >= gridH - strip || x < strip || x >= gridW - strip) {
        const i = (y * gridW + x) * 4;
        bgR += pixels[i];
        bgG += pixels[i + 1];
        bgB += pixels[i + 2];
        borderCount++;
      }
    }
  }
  bgR /= Math.max(1, borderCount);
  bgG /= Math.max(1, borderCount);
  bgB /= Math.max(1, borderCount);
  const bgLum = (0.299 * bgR + 0.587 * bgG + 0.114 * bgB) / 255;

  for (let y = 0; y < gridH; y++) {
    const ny = (y / (gridH - 1)) * 2 - 1;
    for (let x = 0; x < gridW; x++) {
      const nx = (x / (gridW - 1)) * 2 - 1;
      const i = (y * gridW + x) * 4;
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];

      // Perceptual RGB distance from background strip
      const dr = (r - bgR) / 255;
      const dg = (g - bgG) / 255;
      const db = (b - bgB) / 255;
      const colorDist = Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db);

      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const lumContrast = Math.abs(lum - bgLum);

      // Gentle center bias to suppress far edge artifacts while preserving subjects touching bottom
      const edgeFade = Math.max(
        0.15,
        1 - Math.pow(Math.min(1, Math.max(Math.abs(nx), Math.max(0, -ny)) / 0.99), 4)
      );

      const idx = y * gridW + x;
      bgDistanceField[idx] = Math.min(1, (colorDist * 1.45 + lumContrast * 0.45) * edgeFade);
      heightField[idx] = Math.min(1, Math.max(0, 0.55 * lum + 0.45 * colorDist));
    }
  }

  return { heightField, bgDistanceField, gridW, gridH, isProcedural: false };
}

function smoothGrid(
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

/**
 * Cleans foreground mask (majority smoothing + keeps primary center-weighted connected component)
 * so stray background specks are completely removed.
 */
function cleanForegroundMask(
  rawMask: Uint8Array,
  gridW: number,
  gridH: number
): Uint8Array {
  // 1. Majority filter pass to smooth jagged contour pixels and remove isolated dots
  const smoothed = new Uint8Array(rawMask.length);
  for (let y = 0; y < gridH; y++) {
    for (let x = 0; x < gridW; x++) {
      let sum = 0;
      let total = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const yy = y + ky;
        if (yy < 0 || yy >= gridH) continue;
        for (let kx = -1; kx <= 1; kx++) {
          const xx = x + kx;
          if (xx < 0 || xx >= gridW) continue;
          sum += rawMask[yy * gridW + xx];
          total++;
        }
      }
      smoothed[y * gridW + x] = sum >= Math.ceil(total * 0.5) ? 1 : 0;
    }
  }

  // 2. Keep largest/most-central connected component via BFS flood-fill
  const visited = new Uint8Array(smoothed.length);
  const cx = gridW / 2;
  const cy = gridH / 2;
  let bestComponent: number[] = [];
  let bestScore = -1;

  for (let i = 0; i < smoothed.length; i++) {
    if (smoothed[i] === 0 || visited[i] === 1) continue;
    const queue = [i];
    visited[i] = 1;
    const comp: number[] = [];
    let distSum = 0;

    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      comp.push(curr);
      const x = curr % gridW;
      const y = Math.floor(curr / gridW);
      distSum += Math.hypot(x - cx, y - cy);

      const neighbors = [
        x > 0 ? curr - 1 : -1,
        x < gridW - 1 ? curr + 1 : -1,
        y > 0 ? curr - gridW : -1,
        y < gridH - 1 ? curr + gridW : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && smoothed[n] === 1 && visited[n] === 0) {
          visited[n] = 1;
          queue.push(n);
        }
      }
    }

    const avgDist = distSum / Math.max(1, comp.length);
    const score = comp.length / (1 + avgDist * 0.03);
    if (score > bestScore) {
      bestScore = score;
      bestComponent = comp;
    }
  }

  const out = new Uint8Array(smoothed.length);
  for (const idx of bestComponent) {
    out[idx] = 1;
  }
  return out;
}

/**
 * Computes normalized 0..1 organic distance from the silhouette contour inside the foreground mask.
 * Gives freestanding objects/hands a smooth rounded 3D volume instead of a flat slab.
 */
function computeDistanceToContour(
  mask: Uint8Array,
  gridW: number,
  gridH: number
): Float32Array {
  const dist = new Float32Array(gridW * gridH);
  const INF = 1e6;

  for (let y = 0; y < gridH; y++) {
    for (let x = 0; x < gridW; x++) {
      const i = y * gridW + x;
      if (mask[i] === 0) {
        dist[i] = 0;
      } else if (x === 0 || x === gridW - 1 || y === 0 || y === gridH - 1) {
        dist[i] = 1;
      } else {
        dist[i] = INF;
      }
    }
  }

  // Forward pass
  for (let y = 1; y < gridH - 1; y++) {
    for (let x = 1; x < gridW - 1; x++) {
      const i = y * gridW + x;
      if (mask[i] === 0) continue;
      const d = Math.min(
        dist[i],
        dist[i - 1] + 1,
        dist[i - gridW] + 1,
        dist[i - gridW - 1] + 1.414,
        dist[i - gridW + 1] + 1.414
      );
      dist[i] = d;
    }
  }

  // Backward pass
  let maxDist = 1;
  for (let y = gridH - 2; y >= 1; y--) {
    for (let x = gridW - 2; x >= 1; x--) {
      const i = y * gridW + x;
      if (mask[i] === 0) continue;
      const d = Math.min(
        dist[i],
        dist[i + 1] + 1,
        dist[i + gridW] + 1,
        dist[i + gridW - 1] + 1.414,
        dist[i + gridW + 1] + 1.414
      );
      dist[i] = d;
      if (d > maxDist) maxDist = d;
    }
  }

  const normCap = Math.max(4, maxDist * 0.82);
  for (let i = 0; i < dist.length; i++) {
    dist[i] = mask[i] ? Math.sqrt(Math.min(1, dist[i] / normCap)) : 0;
  }
  return dist;
}

export function createPlinthGeometry(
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
    geom = new THREE.BoxGeometry(
      widthMm * 1.06,
      heightMm,
      Math.max(depthMm * 1.15, widthMm * 0.45)
    );
  }

  geom.translate(0, heightMm / 2, 0);
  return geom.toNonIndexed();
}

export function mergeBufferGeometries(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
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
 * Builds a high-detail watertight 3D mesh in millimeters.
 * In "isolated" mode (default), removes background completely and emits ONLY the standalone
 * sculpted object with rounded organic double-sided volume and closed contour walls.
 */
export function buildPrintableMesh(
  fields: SubjectFields,
  params: EditorParams
): BuiltMeshResult {
  const { gridW, gridH, heightField, bgDistanceField, isProcedural } = fields;
  const smoothedHeight = smoothGrid(
    heightField,
    gridW,
    gridH,
    Math.max(0, Math.min(6, Math.round(params.smoothingPasses)))
  );

  // 6-sided clip window
  const startRow = Math.min(
    gridH - 8,
    Math.max(0, Math.floor((params.clipTopPct / 100) * (gridH - 1)))
  );
  const endRow = Math.max(
    startRow + 7,
    Math.min(gridH - 1, Math.floor(((100 - params.clipBottomPct) / 100) * (gridH - 1)))
  );
  const startCol = Math.min(
    gridW - 8,
    Math.max(0, Math.floor((params.clipLeftPct / 100) * (gridW - 1)))
  );
  const endCol = Math.max(
    startCol + 7,
    Math.min(gridW - 1, Math.floor(((100 - params.clipRightPct) / 100) * (gridW - 1)))
  );

  const activeRows = endRow - startRow + 1;
  const cols = endCol - startCol + 1;

  // Build foreground mask inside clip window
  const isIsolated = (params.meshStyle || "isolated") === "isolated";
  const rawMask = new Uint8Array(cols * activeRows);

  if (!isIsolated) {
    rawMask.fill(1);
  } else {
    let threshold = isProcedural ? 0.5 : Math.min(0.65, Math.max(0.06, params.bgThreshold ?? 0.24));
    let activePixels = 0;
    for (let attempt = 0; attempt < 4; attempt++) {
      activePixels = 0;
      for (let r = 0; r < activeRows; r++) {
        const srcY = startRow + r;
        for (let c = 0; c < cols; c++) {
          const srcX = startCol + c;
          const keep = bgDistanceField[srcY * gridW + srcX] >= threshold ? 1 : 0;
          rawMask[r * cols + c] = keep;
          activePixels += keep;
        }
      }
      if (activePixels >= cols * activeRows * 0.04) break;
      threshold *= 0.55;
    }
    if (activePixels < 16) rawMask.fill(1);
  }

  const mask = isIsolated ? cleanForegroundMask(rawMask, cols, activeRows) : rawMask;
  const contourInflation = isIsolated
    ? computeDistanceToContour(mask, cols, activeRows)
    : new Float32Array(cols * activeRows).fill(1);

  const plinthOffset =
    params.plinthShape !== "none" ? Math.max(2, params.plinthHeightMm) : 0;
  const sculptureHeightMm = Math.max(20, params.targetHeightMm - plinthOffset);
  const aspectRatio = cols / Math.max(1, activeRows);
  const sculptureWidthMm =
    sculptureHeightMm * Math.min(1.3, Math.max(0.45, aspectRatio * 0.88));

  const backTrimFactor = Math.max(0.2, 1 - (params.clipBackPct || 0) / 100);
  const reliefDepthMm = Math.max(6, params.depthScaleMm);
  const detailBoost = Math.min(1.8, Math.max(0.5, params.detailBoost || 1.0));

  const frontZ = new Float32Array(cols * activeRows);
  const backZArr = new Float32Array(cols * activeRows);

  for (let r = 0; r < activeRows; r++) {
    const srcY = startRow + r;
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      let val = smoothedHeight[srcY * gridW + (startCol + c)];
      if (params.invertedRelief) val = 1 - val;
      val = Math.min(1, Math.max(0, (val - 0.45) * detailBoost + 0.45));

      if (isIsolated) {
        const inf = contourInflation[idx];
        // Rounded double-sided organic 3D volume with 1.2mm minimum contour rim
        const halfRim = 0.6;
        frontZ[idx] = halfRim + (inf * 0.62 + val * inf * 0.38) * (reliefDepthMm * 0.72);
        backZArr[idx] = -halfRim - inf * (reliefDepthMm * 0.42) * backTrimFactor;
      } else {
        const baseBack = Math.max(2.5, reliefDepthMm * 0.25 * backTrimFactor);
        frontZ[idx] = baseBack + val * reliefDepthMm;
        backZArr[idx] = 0;
      }
    }
  }

  const toWorld = (c: number, r: number, zVal: number): [number, number, number] => {
    const wx = ((c / Math.max(1, cols - 1)) - 0.5) * sculptureWidthMm;
    const wy = (1 - r / Math.max(1, activeRows - 1)) * sculptureHeightMm;
    return [wx, wy, zVal];
  };

  // Mark active quads where all 4 corners lie inside the foreground mask
  const cellActive = new Uint8Array((cols - 1) * (activeRows - 1));
  for (let r = 0; r < activeRows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const ok =
        mask[r * cols + c] &&
        mask[r * cols + (c + 1)] &&
        mask[(r + 1) * cols + c] &&
        mask[(r + 1) * cols + (c + 1)];
      cellActive[r * (cols - 1) + c] = ok ? 1 : 0;
    }
  }

  const triVerts: number[] = [];
  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number]
  ) => {
    triVerts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  const quadCols = cols - 1;
  const quadRows = activeRows - 1;

  for (let r = 0; r < quadRows; r++) {
    for (let c = 0; c < quadCols; c++) {
      if (!cellActive[r * quadCols + c]) continue;

      const i00 = r * cols + c;
      const i10 = r * cols + (c + 1);
      const i01 = (r + 1) * cols + c;
      const i11 = (r + 1) * cols + (c + 1);

      const f00 = toWorld(c, r, frontZ[i00]);
      const f10 = toWorld(c + 1, r, frontZ[i10]);
      const f01 = toWorld(c, r + 1, frontZ[i01]);
      const f11 = toWorld(c + 1, r + 1, frontZ[i11]);

      const b00 = toWorld(c, r, backZArr[i00]);
      const b10 = toWorld(c + 1, r, backZArr[i10]);
      const b01 = toWorld(c, r + 1, backZArr[i01]);
      const b11 = toWorld(c + 1, r + 1, backZArr[i11]);

      // Front sculpted surface
      pushTri(f00, f01, f11);
      pushTri(f00, f11, f10);

      // Back organic surface
      pushTri(b00, b11, b01);
      pushTri(b00, b10, b11);

      // Stitch watertight silhouette side walls along any exposed boundary edge
      // Top edge
      if (r === 0 || !cellActive[(r - 1) * quadCols + c]) {
        pushTri(f00, f10, b10);
        pushTri(f00, b10, b00);
      }
      // Bottom edge
      if (r === quadRows - 1 || !cellActive[(r + 1) * quadCols + c]) {
        pushTri(f01, b11, f11);
        pushTri(f01, b01, b11);
      }
      // Left edge
      if (c === 0 || !cellActive[r * quadCols + (c - 1)]) {
        pushTri(f00, b00, b01);
        pushTri(f00, b01, f01);
      }
      // Right edge
      if (c === quadCols - 1 || !cellActive[r * quadCols + (c + 1)]) {
        pushTri(f10, f11, b11);
        pushTri(f10, b11, b10);
      }
    }
  }

  const sculptureGeometry = new THREE.BufferGeometry();
  sculptureGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(triVerts), 3)
  );

  // Center sculpture X/Z around 0 and seat base on y=0 (or plinth top)
  sculptureGeometry.computeBoundingBox();
  const sBox = sculptureGeometry.boundingBox ?? new THREE.Box3();
  const sCenter = new THREE.Vector3();
  const sSize = new THREE.Vector3();
  sBox.getCenter(sCenter);
  sBox.getSize(sSize);
  sculptureGeometry.translate(
    -sCenter.x,
    -sBox.min.y + (plinthOffset > 0 ? Math.max(0, plinthOffset - 0.5) : 0),
    -sCenter.z
  );

  const plinthGeometry = createPlinthGeometry(
    params.plinthShape,
    Math.max(25, sSize.x),
    Math.max(20, sSize.z),
    plinthOffset
  );

  // Apply unified rotation around assembly center, then seat base cleanly on y=0 + posYMm
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(params.rotXDeg || 0),
    THREE.MathUtils.degToRad(params.rotYDeg || 0),
    THREE.MathUtils.degToRad(params.rotZDeg || 0),
    "XYZ"
  );
  const rotMatrix = new THREE.Matrix4().makeRotationFromEuler(euler);

  sculptureGeometry.computeBoundingBox();
  const assemblyBox = (sculptureGeometry.boundingBox ?? new THREE.Box3()).clone();
  if (plinthGeometry) {
    plinthGeometry.computeBoundingBox();
    if (plinthGeometry.boundingBox) assemblyBox.union(plinthGeometry.boundingBox);
  }
  const pivot = new THREE.Vector3();
  assemblyBox.getCenter(pivot);

  const applyTransform = (g: THREE.BufferGeometry) => {
    g.translate(-pivot.x, -pivot.y, -pivot.z);
    g.applyMatrix4(rotMatrix);
    g.translate(pivot.x, pivot.y, pivot.z);
  };

  applyTransform(sculptureGeometry);
  if (plinthGeometry) applyTransform(plinthGeometry);

  sculptureGeometry.computeBoundingBox();
  const rotatedBox = (sculptureGeometry.boundingBox ?? new THREE.Box3()).clone();
  if (plinthGeometry) {
    plinthGeometry.computeBoundingBox();
    if (plinthGeometry.boundingBox) rotatedBox.union(plinthGeometry.boundingBox);
  }

  const shiftX = params.posXMm || 0;
  const shiftY = -rotatedBox.min.y + (params.posYMm || 0);
  const shiftZ = params.posZMm || 0;

  sculptureGeometry.translate(shiftX, shiftY, shiftZ);
  sculptureGeometry.computeVertexNormals();
  sculptureGeometry.computeBoundingBox();

  if (plinthGeometry) {
    plinthGeometry.translate(shiftX, shiftY, shiftZ);
    plinthGeometry.computeVertexNormals();
    plinthGeometry.computeBoundingBox();
  }

  const mergedGeometry = plinthGeometry
    ? mergeBufferGeometries([sculptureGeometry, plinthGeometry])
    : sculptureGeometry.clone();

  return {
    sculptureGeometry,
    plinthGeometry,
    mergedGeometry,
  };
}
