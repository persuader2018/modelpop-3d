import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { PwaRegistrar } from "@/components/PwaRegistrar";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

export const metadata: Metadata = {
  title: "ModelPop 3D — Escanea, edita e imprime en Bambu Lab",
  description:
    "Convierte fotos y vídeos de personas, rostros u objetos en modelos 3D mejorados con IA listos para Bambu Studio y Bambu Lab.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "ModelPop 3D",
  },
  icons: {
    icon: "/assets/app-icon-512.jpg",
    apple: "/assets/app-icon-512.jpg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#FF551A",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${spaceGrotesk.variable} ${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-dvh studio-grid-animated text-[#18181B] selection:bg-[#FF551A] selection:text-white">
        <PwaRegistrar />
        <div className="mx-auto min-h-dvh w-full max-w-md studio-surface-wash md:my-4 md:min-h-[calc(100dvh-2rem)] md:rounded-[28px] md:border-2 md:border-[#18181B] md:shadow-[0_10px_0_#18181B] overflow-x-hidden flex flex-col">
          {children}
        </div>
      </body>
    </html>
  );
}
