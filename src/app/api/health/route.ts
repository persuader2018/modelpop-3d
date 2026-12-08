import { NextResponse } from "next/server";
import { getEnginesAvailability } from "@/lib/providers/pro3d";

export async function GET() {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const engines = getEnginesAvailability();
  const pro3dConfigured =
    engines.tripo3d.available ||
    engines.meshy.available ||
    engines.fal_trellis.available ||
    engines.hunyuan_hf.available;

  return NextResponse.json({
    ok: true,
    app: "ModelPop 3D",
    geminiConfigured,
    defaultEngine: "hunyuan_hf",
    pro3dProvider: "hunyuan_hf",
    pro3dConfigured,
    engines,
  });
}
