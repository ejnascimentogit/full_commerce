"use client";

import { EmConstrucao } from "@/components/logistica/EmConstrucao";
import { ESTOQUE_ABAS } from "@/lib/estoque-abas";

export default function Page() {
  return (
    <EmConstrucao
      title="Controle de estoque"
      intro="Ajuste de estoque: corrigir o saldo de um produto fora de entrada e venda."
      tabs={ESTOQUE_ABAS}
      items={[
        "Escolher o produto, ver o saldo atual e informar o novo saldo ou a diferença (para mais ou para menos), na unidade que quiser (convertida para a unidade base).",
        "Motivo obrigatório: inventário, avaria, perda, vencimento, consumo interno ou outro (com observação).",
        "Cada ajuste vira um movimento no histórico, com quem fez, quando e o saldo antes e depois; não se apaga, se corrige com outro ajuste.",
        "Inventário: contar vários produtos de uma vez e ajustar todos ao confirmar.",
      ]}
    />
  );
}
