"use client";

import { EmConstrucao } from "@/components/logistica/EmConstrucao";

export default function Page() {
  return (
    <EmConstrucao
      title="Devolução"
      intro="Mercadoria que volta do cliente."
      items={[
        "Registrar devolução total ou parcial de um pedido entregue, com motivo.",
        "Conferir a mercadoria que voltou: volta para o estoque ou vai para avaria.",
        "Ajustar o financeiro: abatimento ou estorno do título do cliente.",
        "Ajustar a comissão do vendedor pelo que foi devolvido.",
      ]}
    />
  );
}
