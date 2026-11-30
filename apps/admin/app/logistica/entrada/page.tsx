"use client";

import { EmConstrucao } from "@/components/logistica/EmConstrucao";

export default function Page() {
  return (
    <EmConstrucao
      title="Entrada de mercadoria"
      intro="Recebimento de compras e reposição de estoque."
      items={[
        "Registrar a entrada por nota do fornecedor: produtos, quantidades e custo.",
        "Conferência do recebido com o pedido de compra.",
        "A entrada soma no estoque e gera o título a pagar (integração com contas a pagar).",
        "Importar a nota de entrada (XML) mais à frente.",
      ]}
    />
  );
}
