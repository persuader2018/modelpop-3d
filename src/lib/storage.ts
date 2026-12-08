import { del, get, keys, set } from "idb-keyval";
import {
  DEFAULT_EDITOR_PARAMS,
  normalizeEditorParams,
  type ModelProject,
} from "@/types/project";

const PROJECT_PREFIX = "modelpop_project_";

function projectKey(id: string): string {
  return `${PROJECT_PREFIX}${id}`;
}

function normalizeProject(project: ModelProject): ModelProject {
  return {
    ...project,
    editorParams: normalizeEditorParams(project.editorParams),
  };
}

export async function listProjects(): Promise<ModelProject[]> {
  if (typeof window === "undefined") return [];
  const allKeys = await keys();
  const projectKeys = allKeys.filter(
    (k): k is string => typeof k === "string" && k.startsWith(PROJECT_PREFIX)
  );
  const items = await Promise.all(projectKeys.map((k) => get<ModelProject>(k)));
  return items
    .filter((item): item is ModelProject => Boolean(item))
    .map(normalizeProject)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getProject(id: string): Promise<ModelProject | null> {
  if (typeof window === "undefined") return null;
  const project = await get<ModelProject>(projectKey(id));
  return project ? normalizeProject(project) : null;
}

export async function saveProject(project: ModelProject): Promise<ModelProject> {
  const updated: ModelProject = {
    ...normalizeProject(project),
    updatedAt: Date.now(),
  };
  await set(projectKey(updated.id), updated);
  return updated;
}

export async function deleteProject(id: string): Promise<void> {
  await del(projectKey(id));
}

export async function duplicateProject(project: ModelProject): Promise<ModelProject> {
  const now = Date.now();
  const copy: ModelProject = {
    ...normalizeProject(project),
    id: `proj-${now}`,
    name: `${project.name} (Copia)`,
    createdAt: now,
    updatedAt: now,
    isDemo: false,
  };
  return saveProject(copy);
}

export async function createAndSaveProject(
  input: Omit<ModelProject, "id" | "createdAt" | "updatedAt">
): Promise<ModelProject> {
  const now = Date.now();
  const project: ModelProject = {
    ...input,
    id: `proj-${now}`,
    createdAt: now,
    updatedAt: now,
  };
  return saveProject(project);
}

export function createDemoProject(): ModelProject {
  const now = Date.now();
  const id = `demo-${now}`;
  return {
    id,
    name: "Busto Estudio Demo",
    category: "face",
    createdAt: now,
    updatedAt: now,
    heroImageDataUrl: null,
    captures: [],
    providerUsed: "local_gemini",
    aiSummary:
      "Modelo exento en 3D sin placa de fondo, con volumen orgánico y listo para imprimir en tu Bambu Lab.",
    aiMarketingCopy: {
      headline: "Busto Escultórico Edición Estudio",
      tagline: "Silueta recortada 3D, volumen suave y lista para PLA Blanco",
      description:
        "Pieza exenta preparada para impresión directa en Bambu Lab sin placas sobrantes alrededor. El volumen redondeado y la base inferior plana facilitan una primera capa limpia.",
      printTips: [
        "Altura de capa recomendada: 0,16 mm para resaltar rasgos suaves.",
        "Relleno gyroid al 12 % para ahorrar filamento manteniendo rigidez.",
        "Activa soportes tipo árbol solo si inclinas mucho la pieza.",
      ],
      materialSuggestion: "PLA Blanco Puro o PLA Matte Marfil",
    },
    editorParams: {
      ...DEFAULT_EDITOR_PARAMS,
      targetHeightMm: 120,
      depthScaleMm: 28,
      smoothingPasses: 2,
      plinthShape: "none",
      plinthHeightMm: 10,
      baseColor: "#FFFFFF",
      meshStyle: "isolated",
      bgThreshold: 0.24,
    },
    isDemo: true,
  };
}
