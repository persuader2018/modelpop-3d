import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  createPlinthGeometry,
  mergeBufferGeometries,
  type BuiltMeshResult,
} from "@/lib/three/meshBuilder";
import type { EditorParams } from "@/types/project";

/**
 * Parses a binary .glb Blob from Tripo3D or Meshy into a single normalized
 * Three.js BufferGeometry centered on X/Z, resting at Y=0, with height = 1.0.
 */
export async function parseGlbBlobToNormalizedGeometry(
  blob: Blob
): Promise<THREE.BufferGeometry> {
  const arrayBuffer = await blob.arrayBuffer();
  const loader = new GLTFLoader();

  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(
      arrayBuffer,
      "",
      (parsed) => resolve(parsed),
      (err) => reject(err)
    );
  });

  gltf.scene.updateMatrixWorld(true);
  const geometries: THREE.BufferGeometry[] = [];

  gltf.scene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      if (!mesh.geometry) return;
      const g = mesh.geometry.clone();
      g.applyMatrix4(mesh.matrixWorld);
      const nonIdx = g.index ? g.toNonIndexed() : g;
      if (nonIdx.getAttribute("position")) {
        geometries.push(nonIdx);
      }
    }
  });

  if (geometries.length === 0) {
    throw new Error("El archivo 3D recibido no contiene mallas válidas");
  }

  const merged = mergeBufferGeometries(geometries);
  for (const g of geometries) g.dispose();

  merged.computeBoundingBox();
  const box = merged.boundingBox ?? new THREE.Box3();
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);

  const height = Math.max(0.0001, size.y);
  merged.translate(-center.x, -box.min.y, -center.z);
  merged.scale(1 / height, 1 / height, 1 / height);
  merged.computeVertexNormals();
  merged.computeBoundingBox();

  return merged;
}

const repairedCache = new WeakMap<
  THREE.BufferGeometry,
  Map<string, THREE.BufferGeometry>
>();

/**
 * Welds coincident vertices and applies optional island removal, outlier spike
 * filtering, and volume-preserving Taubin smoothing to a normalized unit-height geometry.
 */
function getRepairedNormalizedGeometry(
  normalizedGeom: THREE.BufferGeometry,
  removeIslands: boolean,
  spikeFilter: boolean,
  smoothingPasses: number
): THREE.BufferGeometry {
  const passes = Math.min(8, Math.max(0, Math.round(smoothingPasses || 0)));
  if (!removeIslands && !spikeFilter && passes === 0) {
    return normalizedGeom.clone();
  }

  const cacheKey = `${removeIslands ? 1 : 0}_${spikeFilter ? 1 : 0}_${passes}`;
  let geomCache = repairedCache.get(normalizedGeom);
  const cached = geomCache?.get(cacheKey);
  if (cached) {
    return cached.clone();
  }

  const pos = normalizedGeom.getAttribute("position");
  const triCount = Math.floor(pos.count / 3);
  if (triCount === 0 || triCount > 180000) {
    return normalizedGeom.clone();
  }

  const posArr = pos.array as Float32Array;
  const vertMap = new Map<string, number>();
  const vx: number[] = [];
  const vy: number[] = [];
  const vz: number[] = [];
  const rawTris = new Int32Array(triCount * 3);
  let keptRawCount = 0;

  for (let t = 0; t < triCount; t++) {
    const idx: [number, number, number] = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const pIdx = (t * 3 + c) * 3;
      const x = posArr[pIdx];
      const y = posArr[pIdx + 1];
      const z = posArr[pIdx + 2];
      const key = `${Math.round(x * 10000)}_${Math.round(y * 10000)}_${Math.round(z * 10000)}`;
      let vIdx = vertMap.get(key);
      if (vIdx === undefined) {
        vIdx = vx.length;
        vertMap.set(key, vIdx);
        vx.push(x);
        vy.push(y);
        vz.push(z);
      }
      idx[c] = vIdx;
    }
    if (idx[0] !== idx[1] && idx[1] !== idx[2] && idx[2] !== idx[0]) {
      const base = keptRawCount * 3;
      rawTris[base] = idx[0];
      rawTris[base + 1] = idx[1];
      rawTris[base + 2] = idx[2];
      keptRawCount++;
    }
  }

  if (keptRawCount === 0) {
    return normalizedGeom.clone();
  }

  const numVerts = vx.length;
  const vertsX = new Float32Array(vx);
  const vertsY = new Float32Array(vy);
  const vertsZ = new Float32Array(vz);
  let activeTris = rawTris.subarray(0, keptRawCount * 3);

  // Step 1: Drop tiny floating debris components disconnected from main body
  if (removeIslands && keptRawCount > 24) {
    const parent = new Int32Array(numVerts);
    for (let i = 0; i < numVerts; i++) parent[i] = i;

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

    const unite = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };

    for (let t = 0; t < keptRawCount; t++) {
      const b = t * 3;
      unite(activeTris[b], activeTris[b + 1]);
      unite(activeTris[b + 1], activeTris[b + 2]);
    }

    const compCounts = new Map<number, number>();
    let maxComp = 0;
    for (let t = 0; t < keptRawCount; t++) {
      const root = find(activeTris[t * 3]);
      const count = (compCounts.get(root) ?? 0) + 1;
      compCounts.set(root, count);
      if (count > maxComp) maxComp = count;
    }

    const minKeep = Math.max(12, Math.floor(maxComp * 0.15));
    const keptList: number[] = [];
    for (let t = 0; t < keptRawCount; t++) {
      const root = find(activeTris[t * 3]);
      if ((compCounts.get(root) ?? 0) >= minKeep) {
        const b = t * 3;
        keptList.push(activeTris[b], activeTris[b + 1], activeTris[b + 2]);
      }
    }

    if (keptList.length > 0 && keptList.length < activeTris.length) {
      activeTris = new Int32Array(keptList);
    }
  }

  const activeTriCount = Math.floor(activeTris.length / 3);

  // Step 2 & 3: Build 1-ring adjacency for outlier spike repair and Taubin smoothing
  if (spikeFilter || passes > 0) {
    const adj: number[][] = Array.from({ length: numVerts }, () => []);
    const link = (a: number, b: number) => {
      const list = adj[a];
      if (list.length < 64 && !list.includes(b)) {
        list.push(b);
      }
    };

    for (let t = 0; t < activeTriCount; t++) {
      const b = t * 3;
      const v0 = activeTris[b];
      const v1 = activeTris[b + 1];
      const v2 = activeTris[b + 2];
      link(v0, v1);
      link(v1, v0);
      link(v1, v2);
      link(v2, v1);
      link(v2, v0);
      link(v0, v2);
    }

    const tmpX = new Float32Array(numVerts);
    const tmpY = new Float32Array(numVerts);
    const tmpZ = new Float32Array(numVerts);

    if (spikeFilter) {
      for (let sp = 0; sp < 2; sp++) {
        tmpX.set(vertsX);
        tmpY.set(vertsY);
        tmpZ.set(vertsZ);
        for (let v = 0; v < numVerts; v++) {
          const nbs = adj[v];
          if (nbs.length < 3) continue;
          let cx = 0;
          let cy = 0;
          let cz = 0;
          for (let j = 0; j < nbs.length; j++) {
            const u = nbs[j];
            cx += vertsX[u];
            cy += vertsY[u];
            cz += vertsZ[u];
          }
          const inv = 1 / nbs.length;
          cx *= inv;
          cy *= inv;
          cz *= inv;

          let radiusSum = 0;
          for (let j = 0; j < nbs.length; j++) {
            const u = nbs[j];
            radiusSum += Math.hypot(
              vertsX[u] - cx,
              vertsY[u] - cy,
              vertsZ[u] - cz
            );
          }
          const meanR = radiusSum * inv;
          const dist = Math.hypot(vertsX[v] - cx, vertsY[v] - cy, vertsZ[v] - cz);
          if (dist > 1.45 * Math.max(meanR, 1e-5)) {
            tmpX[v] = vertsX[v] * 0.2 + cx * 0.8;
            tmpY[v] = vertsY[v] * 0.2 + cy * 0.8;
            tmpZ[v] = vertsZ[v] * 0.2 + cz * 0.8;
          }
        }
        vertsX.set(tmpX);
        vertsY.set(tmpY);
        vertsZ.set(tmpZ);
      }
    }

    const laplacianStep = (factor: number) => {
      for (let v = 0; v < numVerts; v++) {
        const nbs = adj[v];
        if (nbs.length === 0) {
          tmpX[v] = vertsX[v];
          tmpY[v] = vertsY[v];
          tmpZ[v] = vertsZ[v];
          continue;
        }
        let ax = 0;
        let ay = 0;
        let az = 0;
        for (let j = 0; j < nbs.length; j++) {
          const u = nbs[j];
          ax += vertsX[u];
          ay += vertsY[u];
          az += vertsZ[u];
        }
        const inv = 1 / nbs.length;
        tmpX[v] = vertsX[v] + factor * (ax * inv - vertsX[v]);
        tmpY[v] = vertsY[v] + factor * (ay * inv - vertsY[v]);
        tmpZ[v] = vertsZ[v] + factor * (az * inv - vertsZ[v]);
      }
      vertsX.set(tmpX);
      vertsY.set(tmpY);
      vertsZ.set(tmpZ);
    };

    for (let p = 0; p < passes; p++) {
      laplacianStep(0.45);
      laplacianStep(-0.47);
    }
  }

  const outPositions = new Float32Array(activeTriCount * 9);
  for (let t = 0; t < activeTriCount; t++) {
    const b = t * 3;
    for (let c = 0; c < 3; c++) {
      const vIdx = activeTris[b + c];
      const oIdx = (b + c) * 3;
      outPositions[oIdx] = vertsX[vIdx];
      outPositions[oIdx + 1] = vertsY[vIdx];
      outPositions[oIdx + 2] = vertsZ[vIdx];
    }
  }

  const outGeom = new THREE.BufferGeometry();
  outGeom.setAttribute("position", new THREE.BufferAttribute(outPositions, 3));
  outGeom.computeVertexNormals();
  outGeom.computeBoundingBox();

  if (!geomCache) {
    geomCache = new Map();
    repairedCache.set(normalizedGeom, geomCache);
  }
  geomCache.set(cacheKey, outGeom);

  return outGeom.clone();
}

/**
 * Applies mesh repair/smoothing, mm scaling, real 3D plane clipping (flattened cleanly for printing),
 * X/Y/Z rotation, bed positioning, and optional plinth to a real 360° GLB geometry.
 */
export function buildPrintableMeshFromGlb(
  normalizedGeom: THREE.BufferGeometry,
  params: EditorParams
): BuiltMeshResult {
  const plinthOffset =
    params.plinthShape !== "none" ? Math.max(2, params.plinthHeightMm) : 0;
  const sculptureHeightMm = Math.max(20, params.targetHeightMm - plinthOffset);

  const sculptureGeometry = getRepairedNormalizedGeometry(
    normalizedGeom,
    params.removeIslands !== false,
    Boolean(params.spikeFilter),
    params.smoothingPasses ?? 2
  );
  sculptureGeometry.scale(sculptureHeightMm, sculptureHeightMm, sculptureHeightMm);
  sculptureGeometry.computeBoundingBox();

  const box = sculptureGeometry.boundingBox ?? new THREE.Box3();
  const pos = sculptureGeometry.getAttribute("position");

  const minY = box.min.y + (params.clipBottomPct / 100) * (box.max.y - box.min.y);
  const maxY = box.max.y - (params.clipTopPct / 100) * (box.max.y - box.min.y);
  const minX = box.min.x + (params.clipLeftPct / 100) * (box.max.x - box.min.x);
  const maxX = box.max.x - (params.clipRightPct / 100) * (box.max.x - box.min.x);

  const safeMaxY = Math.max(minY + 4, maxY);
  const safeMaxX = Math.max(minX + 4, maxX);

  if (
    params.clipBottomPct > 0 ||
    params.clipTopPct > 0 ||
    params.clipLeftPct > 0 ||
    params.clipRightPct > 0
  ) {
    for (let i = 0; i < pos.count; i++) {
      const x = Math.min(safeMaxX, Math.max(minX, pos.getX(i)));
      const y = Math.min(safeMaxY, Math.max(minY, pos.getY(i)));
      pos.setXY(i, x, y);
    }
    pos.needsUpdate = true;
  }

  // Center clipped mesh on X/Z and seat base on y=0 (or plinth top)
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
    Math.max(25, sSize.z),
    plinthOffset
  );

  // Unified rotation around assembly center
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

  // Seat rotated assembly cleanly on y = 0 + posYMm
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
