import { NextResponse } from "next/server";

export async function GET() {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hfTokenConfigured = Boolean(process.env.HF_TOKEN?.trim());

  return NextResponse.json({
    ok: true,
    app: "ModelPop 3D",
    geminiConfigured,
    hfTokenConfigured,
    defaultEngine: "hi3dgen",
    engines: {
      hi3dgen: { available: true, note: hfTokenConfigured ? "Prioridad HF" : "Gratis" },
      hunyuan_mv: { available: true, note: hfTokenConfigured ? "Prioridad HF" : "Gratis" },
      trellis2: { available: true, note: hfTokenConfigured ? "Prioridad HF" : "Gratis" },
      trellis_mv: { available: true, note: hfTokenConfigured ? "Prioridad HF" : "Gratis" },
      local_gemini: { available: true, note: geminiConfigured ? "Gemini activo" : "Modo local" },
    },
  });
}
