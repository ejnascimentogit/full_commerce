"use client";

import { EmConstrucao } from "@/components/logistica/EmConstrucao";

export default function Page() {
  return (
    <EmConstrucao
      title="Controle de estoque"
      intro="Saldo e movimentação de cada produto."
      items={[
        "Saldo por produto na unidade base (UN/KG), com equivalência em caixas.",
        "Histórico de movimentações: vendas, entradas, devoluções e acertos.",
        "Acerto manual (inventário, avaria, perda), com motivo e responsável.",
        "Regra de quanto do estoque a força de vendas e a loja enxergam (tudo, acima de um mínimo, ou só a partir de X).",
      ]}
    />
  );
}
