import { NextResponse } from "next/server";
import { generateModelWithProvider } from "@/lib/providers/meshProvider";
import { startPro3DTask, type MultiViewImages } from "@/lib/providers/pro3d";
import {
  CATEGORY_LABELS,
  type CapturedMedia,
  type Pro3DProvider,
  type ScanCategory,
  type ViewSlotKey,
} from "@/types/project";

interface Start3DBody {
  name?: string;
  category?: ScanCategory;
  views?: MultiViewImages;
  requestedProvider?: Pro3DProvider;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Start3DBody;
    const category: ScanCategory =
      body.category && body.category in CATEGORY_LABELS ? body.category : "object";
    const name = (body.name || "Mi Escaneo 3D").slice(0, 80);
    const views = body.views || {};

    if (!views.front) {
      return NextResponse.json(
        { error: "Falta la foto frontal para poder generar el modelo 3D." },
        { status: 400 }
      );
    }

    const slotOrder: ViewSlotKey[] = ["front", "left", "right", "back"];
    const captures: CapturedMedia[] = slotOrder
      .filter((k) => Boolean(views[k]))
      .map((k, idx) => ({
        id: `slot-${k}-${idx}`,
        dataUrl: views[k] as string,
        source: "photo",
        angleHint: k,
        createdAt: Date.now(),
      }));

    const [taskRes, geminiMeta] = await Promise.all([
      startPro3DTask(views, body.requestedProvider),
      generateModelWithProvider({ name, category, captures }),
    ]);

    const providerLabel =
      taskRes.provider === "tripo3d"
        ? "Tripo3D Pro"
        : taskRes.provider === "meshy"
        ? "Meshy Pro"
        : taskRes.provider === "fal_trellis"
        ? "fal.ai Trellis"
        : "Gemini Estudio";

    return NextResponse.json({
      ...taskRes,
      aiSummary:
        taskRes.provider === "local_gemini"
          ? geminiMeta.aiSummary
          : `Modelo 3D de 360° generado con ${providerLabel} a partir de ${captures.length} ${
              captures.length === 1 ? "vista" : "vistas"
            }.`,
      aiMarketingCopy: geminiMeta.aiMarketingCopy,
      recommendedParams: geminiMeta.recommendedParams,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "No se pudo iniciar la reconstrucción 3D.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
