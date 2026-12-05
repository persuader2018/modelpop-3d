import { Suspense } from "react";
import { ModelEditor3D } from "@/components/ModelEditor3D";

async function EditorResolver({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ModelEditor3D projectId={id} />;
}

export default function EditorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center p-6 text-sm font-semibold">
          Cargando estudio 3D...
        </div>
      }
    >
      <EditorResolver params={params} />
    </Suspense>
  );
}
