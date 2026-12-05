import { NextResponse } from "next/server";
import { getActiveMeshProvider } from "@/lib/providers/meshProvider";

export async function GET() {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  return NextResponse.json({
    ok: true,
    app: "ModelPop 3D",
    geminiConfigured,
    provider: getActiveMeshProvider(),
  });
}
