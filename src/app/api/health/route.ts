import { NextResponse } from "next/server";
import { resolvePro3DProvider } from "@/lib/providers/pro3d";

export async function GET() {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const pro3dProvider = resolvePro3DProvider();
  return NextResponse.json({
    ok: true,
    app: "ModelPop 3D",
    geminiConfigured,
    pro3dProvider,
    pro3dConfigured: pro3dProvider === "tripo3d" || pro3dProvider === "meshy",
  });
}
