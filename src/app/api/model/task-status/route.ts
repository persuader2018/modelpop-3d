import { NextResponse } from "next/server";
import { getPro3DTaskStatus } from "@/lib/providers/pro3d";
import type { Pro3DProvider } from "@/types/project";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const provider = (searchParams.get("provider") || "tripo3d") as Pro3DProvider;
  const taskId = searchParams.get("taskId") || "";
  const mode = searchParams.get("mode") === "single" ? "single" : "multiview";

  if (!taskId) {
    return NextResponse.json({ error: "Falta taskId" }, { status: 400 });
  }

  try {
    const status = await getPro3DTaskStatus(provider, taskId, mode);
    return NextResponse.json(status);
  } catch {
    return NextResponse.json(
      { provider, status: "failed", progress: 0, error: "Error consultando progreso 3D" },
      { status: 500 }
    );
  }
}
