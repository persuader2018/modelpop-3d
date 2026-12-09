"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Grid3X3, RotateCcw, Ruler, ZoomIn, ZoomOut } from "lucide-react";
import { BAMBU_PRINTERS, type BambuPrinterModel } from "@/types/project";

interface ModelViewport3DProps {
  sculptureGeometry: THREE.BufferGeometry | null;
  plinthGeometry: THREE.BufferGeometry | null;
  baseColor: string;
  accentColor: string;
  printerModel: BambuPrinterModel;
  wireframe: boolean;
  aiScanning?: boolean;
  measureMode?: boolean;
  measurePoints?: Array<[number, number, number]>;
  onToggleWireframe: () => void;
  onToggleMeasureMode?: () => void;
  onPickMeasurePoint?: (point: [number, number, number]) => void;
  onRegisterSnapshot?: (fn: () => string | null) => void;
}

export function ModelViewport3D({
  sculptureGeometry,
  plinthGeometry,
  baseColor,
  accentColor,
  printerModel,
  wireframe,
  aiScanning = false,
  measureMode = false,
  measurePoints = [],
  onToggleWireframe,
  onToggleMeasureMode,
  onPickMeasurePoint,
  onRegisterSnapshot,
}: ModelViewport3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const bedGroupRef = useRef<THREE.Group | null>(null);
  const measureGroupRef = useRef<THREE.Group | null>(null);
  const measureModeRef = useRef(measureMode);
  const onPickMeasurePointRef = useRef(onPickMeasurePoint);

  useEffect(() => {
    measureModeRef.current = measureMode;
  }, [measureMode]);

  useEffect(() => {
    onPickMeasurePointRef.current = onPickMeasurePoint;
  }, [onPickMeasurePoint]);

  useEffect(() => {
    if (!onRegisterSnapshot) return;
    onRegisterSnapshot(() => {
      if (!rendererRef.current || !sceneRef.current || !cameraRef.current) {
        return null;
      }
      rendererRef.current.render(sceneRef.current, cameraRef.current);
      return rendererRef.current.domElement.toDataURL("image/jpeg", 0.82);
    });
  }, [onRegisterSnapshot]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 360;
    const height = container.clientHeight || 320;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    rendererRef.current = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0xfdfbf7, 1);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(40, width / height, 1, 3000);
    camera.position.set(165, 135, 210);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 55, 0);
    controls.minDistance = 60;
    controls.maxDistance = 650;
    controlsRef.current = controls;

    // Warm studio 3-point lighting with soft shadows
    scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const key = new THREE.DirectionalLight(0xfff7ec, 1.45);
    key.position.set(170, 290, 190);
    key.castShadow = true;
    key.shadow.mapSize.width = 1024;
    key.shadow.mapSize.height = 1024;
    key.shadow.camera.near = 20;
    key.shadow.camera.far = 750;
    key.shadow.camera.left = -200;
    key.shadow.camera.right = 200;
    key.shadow.camera.top = 200;
    key.shadow.camera.bottom = -200;
    key.shadow.bias = -0.0008;
    scene.add(key);

    const rim = new THREE.DirectionalLight(0xe0ecff, 0.55);
    rim.position.set(-180, 140, -160);
    scene.add(rim);

    const bedGroup = new THREE.Group();
    bedGroupRef.current = bedGroup;
    scene.add(bedGroup);

    const modelGroup = new THREE.Group();
    modelGroupRef.current = modelGroup;
    scene.add(modelGroup);

    const measureGroup = new THREE.Group();
    measureGroupRef.current = measureGroup;
    scene.add(measureGroup);

    let downX = 0;
    let downY = 0;
    let downTime = 0;
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

    const handlePointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      downTime = performance.now();
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!measureModeRef.current || !onPickMeasurePointRef.current) return;
      const group = modelGroupRef.current;
      if (!group) return;
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved > 7 || performance.now() - downTime > 700) return;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(group.children, true);
      if (hits.length > 0) {
        const p = hits[0].point;
        onPickMeasurePointRef.current([p.x, p.y, p.z]);
      }
    };

    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 360;
      const h = container.clientHeight || 320;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", handleResize);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);
      rendererRef.current = null;
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    const bedGroup = bedGroupRef.current;
    if (!bedGroup) return;
    bedGroup.clear();

    const spec = BAMBU_PRINTERS[printerModel];
    const plateGeom = new THREE.PlaneGeometry(spec.bedX, spec.bedY);
    plateGeom.rotateX(-Math.PI / 2);
    const plateMat = new THREE.MeshStandardMaterial({
      color: 0xeae5d9,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const plateMesh = new THREE.Mesh(plateGeom, plateMat);
    plateMesh.position.y = -0.35;
    plateMesh.receiveShadow = true;
    bedGroup.add(plateMesh);

    const grid = new THREE.GridHelper(
      Math.max(spec.bedX, spec.bedY),
      18,
      0x18181b,
      0xcfc8b8
    );
    grid.scale.set(
      spec.bedX / Math.max(spec.bedX, spec.bedY),
      1,
      spec.bedY / Math.max(spec.bedX, spec.bedY)
    );
    bedGroup.add(grid);

    const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(spec.bedX, 0.5, spec.bedY));
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x00ae42 });
    const border = new THREE.LineSegments(edgeGeo, edgeMat);
    bedGroup.add(border);
  }, [printerModel]);

  useEffect(() => {
    const group = modelGroupRef.current;
    if (!group) return;
    group.clear();

    if (!sculptureGeometry) return;

    const mainMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(baseColor),
      roughness: 0.44,
      metalness: 0.04,
      wireframe,
    });
    const mainMesh = new THREE.Mesh(sculptureGeometry, mainMat);
    mainMesh.castShadow = true;
    mainMesh.receiveShadow = true;
    group.add(mainMesh);

    if (plinthGeometry) {
      const plinthMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(accentColor),
        roughness: 0.48,
        metalness: 0.06,
        wireframe,
      });
      const plinthMesh = new THREE.Mesh(plinthGeometry, plinthMat);
      plinthMesh.castShadow = true;
      plinthMesh.receiveShadow = true;
      group.add(plinthMesh);
    }
  }, [sculptureGeometry, plinthGeometry, baseColor, accentColor, wireframe]);

  useEffect(() => {
    const group = measureGroupRef.current;
    if (!group) return;
    while (group.children.length > 0) {
      const child = group.children.pop() as THREE.Mesh | undefined;
      if (child) {
        child.geometry?.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material?.dispose();
        }
      }
    }

    if (!measurePoints || measurePoints.length === 0) return;

    const pts = measurePoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    pts.forEach((vec, idx) => {
      const sphereGeo = new THREE.SphereGeometry(2.4, 16, 16);
      const sphereMat = new THREE.MeshBasicMaterial({
        color: idx === 0 ? 0xff551a : 0x00ae42,
        depthTest: false,
      });
      const marker = new THREE.Mesh(sphereGeo, sphereMat);
      marker.position.copy(vec);
      marker.renderOrder = 999;
      group.add(marker);
    });

    if (pts.length === 2) {
      const [pA, pB] = pts;
      const diff = new THREE.Vector3().subVectors(pB, pA);
      const dist = diff.length();
      if (dist > 0.05) {
        const cylGeo = new THREE.CylinderGeometry(0.65, 0.65, dist, 10);
        const cylMat = new THREE.MeshBasicMaterial({
          color: 0xff551a,
          depthTest: false,
        });
        const lineMesh = new THREE.Mesh(cylGeo, cylMat);
        lineMesh.position.copy(pA).addScaledVector(diff, 0.5);
        lineMesh.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          diff.clone().normalize()
        );
        lineMesh.renderOrder = 998;
        group.add(lineMesh);
      }
    }
  }, [measurePoints]);

  function handleResetView() {
    if (!cameraRef.current || !controlsRef.current) return;
    cameraRef.current.position.set(165, 135, 210);
    controlsRef.current.target.set(0, 55, 0);
    controlsRef.current.update();
  }

  function handleZoom(factor: number) {
    if (!cameraRef.current || !controlsRef.current) return;
    const cam = cameraRef.current;
    const target = controlsRef.current.target;
    const dir = cam.position.clone().sub(target).multiplyScalar(factor);
    cam.position.copy(target.clone().add(dir));
    controlsRef.current.update();
  }

  const measuredDistMm =
    measurePoints.length === 2
      ? Math.hypot(
          measurePoints[1][0] - measurePoints[0][0],
          measurePoints[1][1] - measurePoints[0][1],
          measurePoints[1][2] - measurePoints[0][2]
        )
      : null;

  const topPillText = measureMode
    ? measurePoints.length === 0
      ? "Regla · Toca punto A"
      : measurePoints.length === 1
        ? "Regla · Toca punto B"
        : "Regla · Medida lista"
    : "360° · Arrastra para girar";

  return (
    <div className="relative h-[300px] w-full overflow-hidden rounded-2xl border-2 border-[#18181B] bg-[#FDFBF7] shadow-[0_4px_0_#18181B]">
      <div
        ref={containerRef}
        className={`h-full w-full touch-none ${measureMode ? "cursor-crosshair" : ""}`}
      />

      {aiScanning && (
        <div className="pointer-events-none absolute inset-0 z-10 bg-[#FF551A]/10">
          <div className="h-1.5 w-full bg-gradient-to-r from-transparent via-[#FF551A] to-transparent shadow-[0_0_14px_#FF551A] animate-laser-sweep" />
          <div className="absolute bottom-3 left-3 rounded-lg border-2 border-[#18181B] bg-[#18181B] px-2.5 py-1 text-[11px] font-bold text-white">
            IA aplicando cambios...
          </div>
        </div>
      )}

      <div
        className={`pointer-events-none absolute left-3 top-3 rounded-lg border border-[#18181B] px-2 py-1 font-[family-name:var(--font-jetbrains-mono)] text-[10px] font-bold ${
          measureMode ? "bg-[#FF551A] text-white" : "bg-[#FDFBF7]/90 text-[#18181B]"
        }`}
      >
        {topPillText}
      </div>

      {measuredDistMm !== null && !aiScanning && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-20 rounded-lg border-2 border-[#18181B] bg-[#18181B] px-2.5 py-1 font-[family-name:var(--font-jetbrains-mono)] text-[11px] font-bold text-white shadow-[0_2px_0_#FF551A]">
          A ↔ B: {measuredDistMm.toFixed(1)} mm ({(measuredDistMm / 10).toFixed(2)} cm)
        </div>
      )}

      <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5">
        {onToggleMeasureMode && (
          <button
            type="button"
            onClick={onToggleMeasureMode}
            className={`rounded-lg border-2 border-[#18181B] p-2 shadow-[0_2px_0_#18181B] ${
              measureMode ? "bg-[#FF551A] text-white" : "bg-[#FDFBF7] text-[#18181B]"
            }`}
            title="Medir 2 puntos"
          >
            <Ruler className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleWireframe}
          className={`rounded-lg border-2 border-[#18181B] p-2 shadow-[0_2px_0_#18181B] ${
            wireframe ? "bg-[#FF551A] text-white" : "bg-[#FDFBF7] text-[#18181B]"
          }`}
          title="Ver malla 3D"
        >
          <Grid3X3 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => handleZoom(0.82)}
          className="rounded-lg border-2 border-[#18181B] bg-[#FDFBF7] p-2 shadow-[0_2px_0_#18181B]"
          title="Acercar"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => handleZoom(1.22)}
          className="rounded-lg border-2 border-[#18181B] bg-[#FDFBF7] p-2 shadow-[0_2px_0_#18181B]"
          title="Alejar"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={handleResetView}
          className="rounded-lg border-2 border-[#18181B] bg-[#FDFBF7] p-2 shadow-[0_2px_0_#18181B]"
          title="Centrar vista"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
