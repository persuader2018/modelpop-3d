import { NextResponse } from "next/server";

export async function GET() {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const rawToken =
    process.env.HF_TOKEN?.trim() ||
    process.env.HF_TOKENS?.split(/[\s,;]+/)[0]?.trim() ||
    process.env.HF_TOKEN_2?.trim() ||
    process.env.HF_TOKEN_3?.trim() ||
    "";
  const hfTokenConfigured = Boolean(rawToken);

  let hfTokenValid = false;
  let hfPlan: "pro" | "free" | "unknown" = "unknown";

  if (rawToken) {
    try {
      const res = await fetch("https://huggingface.co/api/whoami-v2", {
        headers: { Authorization: `Bearer ${rawToken}` },
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const info = (await res.json()) as { isPro?: boolean };
        hfTokenValid = true;
        hfPlan = info.isPro ? "pro" : "free";
      }
    } catch {
      hfTokenValid = false;
    }
  }

  return NextResponse.json({
    ok: true,
    app: "ModelPop 3D",
    geminiConfigured,
    hfTokenConfigured,
    hfTokenValid,
    hfPlan,
    defaultEngine: "hunyuan21",
    engines: {
      hunyuan21: {
        available: true,
        note: hfTokenValid ? `HF ${hfPlan}` : "Gratis",
      },
      triposg: {
        available: true,
        note: hfTokenValid ? `HF ${hfPlan}` : "Gratis",
      },
      hi3dgen: {
        available: true,
        note: hfTokenValid ? `HF ${hfPlan}` : "Gratis",
      },
      hunyuan_mv: {
        available: true,
        note: hfTokenValid ? `HF ${hfPlan}` : "Gratis",
      },
      trellis2: {
        available: true,
        note: hfTokenValid ? `HF ${hfPlan}` : "Gratis",
      },
      trellis_mv: {
        available: true,
        note: hfTokenValid ? `HF ${hfPlan}` : "Gratis",
      },
      local_gemini: {
        available: true,
        note: geminiConfigured ? "Gemini activo" : "Modo local",
      },
    },
  });
}
