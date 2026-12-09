"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";

const SESSION_KEY = "mp3d_splash_seen_v1";

export function AppSplashIntro() {
  const [phase, setPhase] = useState<"active" | "leaving" | "done">("active");

  useEffect(() => {
    try {
      if (sessionStorage.getItem(SESSION_KEY) === "1") {
        const quickTimer = setTimeout(() => setPhase("done"), 0);
        return () => clearTimeout(quickTimer);
      }
      sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      // Ignore storage restriction
    }

    const leaveTimer = setTimeout(() => setPhase("leaving"), 1150);
    const doneTimer = setTimeout(() => setPhase("done"), 1550);
    return () => {
      clearTimeout(leaveTimer);
      clearTimeout(doneTimer);
    };
  }, []);

  if (phase === "done") return null;

  return (
    <div
      onClick={() => setPhase("leaving")}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#F3F0E8] px-6 transition-all duration-400 ${
        phase === "leaving"
          ? "pointer-events-none scale-105 opacity-0"
          : "opacity-100"
      }`}
    >
      {/* Subtle studio ambient glow */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#FF551A]/15 blur-3xl" />
        <div className="absolute left-1/2 top-1/2 h-56 w-56 -translate-x-1/3 -translate-y-1/3 rounded-full bg-[#00AE42]/10 blur-3xl" />
      </div>

      {/* Animated 3D Scan Emblem */}
      <div className="relative flex h-32 w-32 items-center justify-center">
        <div className="absolute inset-0 rounded-full border-2 border-dashed border-[#FF551A]/60 animate-orbit-spin" />
        <div className="relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-3xl border-[3px] border-[#18181B] bg-[#FDFBF7] shadow-[0_6px_0_#18181B] animate-splash-pop">
          <img
            src="/assets/app-icon-512.jpg"
            alt="ModelPop 3D"
            className="h-full w-full object-cover"
          />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-transparent via-[#FF551A] to-transparent shadow-[0_0_12px_#FF551A] animate-laser-sweep" />
        </div>
        <span className="absolute -right-1 -top-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#18181B] bg-[#00AE42] text-white shadow-[0_2px_0_#18181B]">
          <Sparkles className="h-3.5 w-3.5" />
        </span>
      </div>

      {/* Brand Wordmark */}
      <div className="relative mt-6 text-center animate-fade-up">
        <h1 className="font-[family-name:var(--font-space-grotesk)] text-2xl font-bold tracking-tight text-[#18181B]">
          ModelPop <span className="text-[#FF551A]">3D</span>
        </h1>
        <p className="mt-1 font-[family-name:var(--font-jetbrains-mono)] text-[11px] font-semibold uppercase tracking-wider text-zinc-600">
          Escanea · Repara con IA · Imprime
        </p>
      </div>

      {/* Progress Bar */}
      <div className="relative mt-6 h-2 w-44 overflow-hidden rounded-full border-2 border-[#18181B] bg-white">
        <div className="h-full rounded-full bg-gradient-to-r from-[#FF551A] to-[#00AE42] animate-splash-bar" />
      </div>
    </div>
  );
}
