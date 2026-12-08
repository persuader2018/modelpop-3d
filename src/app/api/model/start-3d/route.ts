import { NextResponse } from "next/server";
import { generateModelWithProvider } from "@/lib/providers/meshProvider";
import { startPro3DTask, type MultiViewImages } from "@/lib/providers/pro3d";
import {
  CATEGORY_LABELS,
  type CapturedMedia,
  type ScanCategory,
  type ViewSlotKey,
} from "@/types/project";

interface Start3DBody {
  name?: string;
  category?: ScanCategory;
  views?: MultiViewImages;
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

    // Build capture array for Gemini marketing copy & summary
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

    // Run Pro 3D task start + Gemini summary in parallel
    const [taskRes, geminiMeta] = await Promise.all([
      startPro3DTask(views),
      generateModelWithProvider({ name, category, captures }),
    ]);

    return NextResponse.json({
      ...taskRes,
      aiSummary:
        taskRes.provider === "local_gemini"
          ? geminiMeta.aiSummary
          : `Modelo 3D de 360° generado con ${
              taskRes.provider === "tripo3d" ? "Tripo3D Pro" : "Meshy Pro"
            } a partir de ${captures.length} ${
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
