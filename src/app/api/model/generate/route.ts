import { NextResponse } from "next/server";
import { generateModelWithProvider } from "@/lib/providers/meshProvider";
import {
  CATEGORY_LABELS,
  type CapturedMedia,
  type ScanCategory,
} from "@/types/project";

interface GenerateRequestBody {
  name?: string;
  category?: ScanCategory;
  captures?: CapturedMedia[];
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as GenerateRequestBody;
    const category: ScanCategory =
      body.category && body.category in CATEGORY_LABELS ? body.category : "object";
    const name = (body.name || "Mi Modelo 3D").slice(0, 80);
    const captures = Array.isArray(body.captures) ? body.captures : [];

    const result = await generateModelWithProvider({
      name,
      category,
      captures,
    });

    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { error: "No se pudo procesar el modelo 3D. Inténtalo de nuevo." },
      { status: 500 }
    );
  }
}
