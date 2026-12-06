"use client";

import { useEffect } from "react";

// Evita que uma janela (modal) feche sozinha quando a pessoa seleciona texto com o mouse e solta o botão fora da janela.
// O navegador dispara um "clique" no fundo escuro quando o botão é apertado dentro da janela e solto fora dela, e todas as
// janelas do painel fecham ao clicar no fundo. Aqui, um clique no fundo só vale se o botão do mouse também foi APERTADO no
// fundo. Cliques normais (no fundo ou em botões) não mudam.
export function BackdropGuard() {
  useEffect(() => {
    let down: EventTarget | null = null;
    const onDown = (e: MouseEvent) => {
      down = e.target;
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target;
      if (target instanceof Element && target.classList.contains("inset-0") && down && down !== target) e.stopPropagation();
    };
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("click", onClick, true);
    };
  }, []);
  return null;
}
