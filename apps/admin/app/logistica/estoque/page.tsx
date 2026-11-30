"use client";

import { EmConstrucao } from "@/components/logistica/EmConstrucao";
import { ESTOQUE_ABAS } from "@/lib/estoque-abas";

export default function Page() {
  return (
    <EmConstrucao
      title="Controle de estoque"
      intro="Saldo e movimentação de cada produto. A mercadoria entra pela Entrada de mercadoria; aqui fica o controle."
      tabs={ESTOQUE_ABAS}
      items={[
        "Saldo por produto na unidade base (UN/KG), com equivalência em caixas.",
        "Histórico de movimentações: vendas, entradas, devoluções e ajustes, com quem fez e quando.",
        "Regra de quanto do estoque a força de vendas e a loja enxergam (tudo, acima de um mínimo, ou só a partir de X).",
      ]}
    />
  );
}
