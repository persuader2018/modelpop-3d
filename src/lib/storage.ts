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
      "Modelo de demostración optimizado para cama Bambu Lab con base circular estable, relieve suave y zonas listas para impresión multicolor AMS.",
    aiMarketingCopy: {
      headline: "Busto Escultórico Edición Estudio",
      tagline: "Volumen equilibrado, base nivelada y acabado listo para PLA Mate",
      description:
        "Pieza preparada para impresión directa en Bambu Lab sin necesidad de soportes complejos. La combinación de relieve frontal definido y peana circular garantiza estabilidad desde la primera capa.",
      printTips: [
        "Altura de capa recomendada: 0,16 mm para resaltar rasgos suaves.",
        "Relleno gyroid al 12 % para ahorrar filamento manteniendo rigidez.",
        "Sin soportes necesarios gracias al ángulo controlado y base plana.",
      ],
      materialSuggestion: "PLA Matte Marfil + detalle Naranja Estudio en peana",
    },
    editorParams: {
      ...DEFAULT_EDITOR_PARAMS,
      targetHeightMm: 120,
      depthScaleMm: 24,
      smoothingPasses: 2,
      plinthShape: "circle",
      plinthHeightMm: 10,
    },
    isDemo: true,
  };
}
