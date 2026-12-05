"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Grid3X3, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { BAMBU_PRINTERS, type BambuPrinterModel } from "@/types/project";

interface ModelViewport3DProps {
  sculptureGeometry: THREE.BufferGeometry | null;
  plinthGeometry: THREE.BufferGeometry | null;
  baseColor: string;
  accentColor: string;
  printerModel: BambuPrinterModel;
  wireframe: boolean;
  onToggleWireframe: () => void;
}

export function ModelViewport3D({
  sculptureGeometry,
  plinthGeometry,
  baseColor,
  accentColor,
  printerModel,
  wireframe,
  onToggleWireframe,
}: ModelViewport3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const bedGroupRef = useRef<THREE.Group | null>(null);

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 360;
    const height = container.clientHeight || 320;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0xfdfbf7, 1);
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

    // Warm studio 3-point lighting
    scene.add(new THREE.AmbientLight(0xffffff, 0.85));
    const key = new THREE.DirectionalLight(0xfff7ec, 1.35);
    key.position.set(180, 280, 200);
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
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // Update Bambu Lab build plate outline
  useEffect(() => {
    const bedGroup = bedGroupRef.current;
    if (!bedGroup) return;
    bedGroup.clear();

    const spec = BAMBU_PRINTERS[printerModel];
    const plateGeom = new THREE.PlaneGeometry(spec.bedX, spec.bedY);
    plateGeom.rotateX(-Math.PI / 2);
    const plateMat = new THREE.MeshBasicMaterial({
      color: 0xeae5d9,
      side: THREE.DoubleSide,
    });
    const plateMesh = new THREE.Mesh(plateGeom, plateMat);
    plateMesh.position.y = -0.3;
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

  // Update 3D model geometry & materials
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
    group.add(new THREE.Mesh(sculptureGeometry, mainMat));

    if (plinthGeometry) {
      const plinthMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(accentColor),
        roughness: 0.48,
        metalness: 0.06,
        wireframe,
      });
      group.add(new THREE.Mesh(plinthGeometry, plinthMat));
    }
  }, [sculptureGeometry, plinthGeometry, baseColor, accentColor, wireframe]);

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

  return (
    <div className="relative h-[300px] w-full overflow-hidden rounded-2xl border-2 border-[#18181B] bg-[#FDFBF7] shadow-[0_4px_0_#18181B]">
      <div ref={containerRef} className="h-full w-full touch-none" />

      <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-[#18181B] bg-[#FDFBF7]/90 px-2 py-1 font-[family-name:var(--font-jetbrains-mono)] text-[10px] font-bold">
        360° · Arrastra para girar
      </div>

      <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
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
