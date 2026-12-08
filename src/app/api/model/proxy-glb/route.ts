import { NextResponse } from "next/server";

const ALLOWED_HOST_SUFFIXES = [
  "tripo3d.ai",
  "tripo3d.com",
  "meshy.ai",
  "amazonaws.com",
  "cloudfront.net",
  "aliyuncs.com",
  "r2.cloudflarestorage.com",
  "googleapis.com",
  "hf.space",
  "huggingface.co",
  "fal.media",
  "fal.run",
];

function isSafeModelUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    const allowed = ALLOWED_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
    return allowed ? parsed : null;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawUrl = searchParams.get("url") || "";
  const safeUrl = isSafeModelUrl(rawUrl);

  if (!safeUrl) {
    return NextResponse.json(
      { error: "URL de modelo 3D no permitida o inválida" },
      { status: 400 }
    );
  }

  try {
    const upstream = await fetch(safeUrl.toString(), { cache: "no-store" });
    if (!upstream.ok) {
      return NextResponse.json(
        { error: "No se pudo descargar el archivo 3D generado" },
        { status: 502 }
      );
    }

    const buffer = await upstream.arrayBuffer();
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "model/gltf-binary",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Error descargando el modelo 3D" },
      { status: 502 }
    );
  }
}
