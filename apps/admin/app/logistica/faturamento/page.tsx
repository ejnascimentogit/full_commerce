"use client";

import { EmConstrucao } from "@/components/logistica/EmConstrucao";

export default function Page() {
  return (
    <EmConstrucao
      title="Faturamento"
      intro="Pedidos montados esperando a nota fiscal."
      items={[
        "Fila dos pedidos montados para faturar.",
        "Informar o número da nota (manual por enquanto; integração com ERP/Sefaz depois).",
        "Acerto do peso variável pelo peso real (ex.: caixa de coxa).",
        "Faturar gera o título no financeiro (vencimento conforme a condição de pagamento).",
      ]}
    />
  );
}
