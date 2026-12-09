import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";

export default function PrivacidadPage() {
  return (
    <main className="flex flex-1 flex-col px-4 pb-10 pt-4">
      <header className="flex items-center justify-between gap-2 pb-4">
        <Link
          href="/"
          className="tactile-btn-sm flex items-center gap-1 rounded-xl bg-[#FDFBF7] px-3 py-2 text-xs font-bold"
        >
          <ArrowLeft className="h-4 w-4" />
          Inicio
        </Link>
        <h1 className="font-[family-name:var(--font-space-grotesk)] text-base font-bold">
          Política de Privacidad
        </h1>
        <span className="w-14" />
      </header>

      <article className="tactile-card space-y-4 rounded-2xl p-5 text-sm leading-relaxed text-zinc-800">
        <div className="flex items-center gap-2 text-[#00AE42]">
          <ShieldCheck className="h-5 w-5 shrink-0" />
          <span className="font-[family-name:var(--font-space-grotesk)] text-base font-bold text-[#18181B]">
            ModelPop 3D
          </span>
        </div>

        <p className="text-xs text-zinc-500">
          Última actualización: diciembre de 2026
        </p>

        <section className="space-y-1.5">
          <h2 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold text-[#18181B]">
            1. Responsable y contacto
          </h2>
          <p className="text-xs leading-relaxed">
            La aplicación <strong>ModelPop 3D</strong> permite capturar o subir
            fotografías para generar, reparar con inteligencia artificial e
            imprimir modelos 3D. Para cualquier consulta sobre privacidad puedes
            escribir a{" "}
            <a
              href="mailto:josejavier.fernandezroman@gmail.com"
              className="font-semibold text-[#FF551A] underline"
            >
              josejavier.fernandezroman@gmail.com
            </a>
            .
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold text-[#18181B]">
            2. Uso de cámara, fotos y vídeos
          </h2>
          <p className="text-xs leading-relaxed">
            ModelPop 3D solo accede a la cámara o a los archivos de tu
            dispositivo cuando tú pulsas explícitamente para hacer una foto o
            seleccionar una imagen o vídeo. No recogemos imágenes ni datos en
            segundo plano.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold text-[#18181B]">
            3. Procesamiento con IA y almacenamiento local
          </h2>
          <p className="text-xs leading-relaxed">
            Las fotografías que envías para crear o mejorar un modelo 3D se
            transmiten de forma cifrada (HTTPS) a nuestros servicios de
            reconstrucción 3D e inteligencia artificial únicamente para generar
            tu pieza. Tus proyectos, capturas y archivos 3D finales se guardan en
            el almacenamiento local de tu propio dispositivo y no se venden ni
            se usan para publicidad.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="font-[family-name:var(--font-space-grotesk)] text-sm font-bold text-[#18181B]">
            4. Eliminación de datos
          </h2>
          <p className="text-xs leading-relaxed">
            Puedes borrar cualquier modelo en todo momento desde la galería de
            la aplicación o eliminando los datos de la app en los ajustes de tu
            teléfono.
          </p>
        </section>
      </article>
    </main>
  );
}
