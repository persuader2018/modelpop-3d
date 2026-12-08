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

/**
 * Applies mm scaling, real 3D plane clipping (flattened cleanly for printing),
 * X/Y/Z rotation, bed positioning, and optional plinth to a real 360° GLB geometry.
 */
export function buildPrintableMeshFromGlb(
  normalizedGeom: THREE.BufferGeometry,
  params: EditorParams
): BuiltMeshResult {
  const plinthOffset =
    params.plinthShape !== "none" ? Math.max(2, params.plinthHeightMm) : 0;
  const sculptureHeightMm = Math.max(20, params.targetHeightMm - plinthOffset);

  const sculptureGeometry = normalizedGeom.clone();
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
