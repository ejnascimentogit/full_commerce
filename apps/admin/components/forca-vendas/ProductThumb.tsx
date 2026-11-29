"use client";

import { useState } from "react";

// Miniatura do produto. Fica guardada pelo navegador depois da primeira vez (funciona sem internet depois de vista);
// se a imagem não carregar, mostra o quadrado com o ícone, sem quebrar a linha.
export function ProductThumb({ src, size = "sm" }: { src?: string; size?: "sm" | "lg" }) {
  const [failed, setFailed] = useState(false);
  const box = size === "lg" ? "w-20 h-20" : "w-12 h-12";
  if (!src || failed) {
    return (
      <span className={`${box} shrink-0 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-300`} aria-hidden>
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 7l9-4 9 4-9 4-9-4ZM3 7v10l9 4 9-4V7M12 11v10" />
        </svg>
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- fotos do catálogo (URL externa ou data-URI)
    <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className={`${box} shrink-0 rounded-md object-contain border border-slate-100 bg-white`} />
  );
}
