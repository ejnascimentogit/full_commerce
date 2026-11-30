"use client";

import { EmConstrucao } from "@/components/logistica/EmConstrucao";

export default function Page() {
  return (
    <EmConstrucao
      title="Separação"
      intro="Pedidos liberados esperando montagem."
      items={[
        "Fila dos pedidos liberados, por rota e data de entrega.",
        "Marcar o pedido como Montado (separado e conferido).",
        "Imprimir a lista de separação por pedido ou por rota.",
        "Avisar falta de produto na separação.",
      ]}
    />
  );
}
