"use client";

import { EmConstrucao } from "@/components/logistica/EmConstrucao";

export default function Page() {
  return (
    <EmConstrucao
      title="Transporte"
      intro="O que saiu para entrega e o retorno de cada entrega."
      items={[
        "Montar a carga por rota e marcar Em entrega.",
        "Retorno da entrega: entregue total, entrega parcial ou devolução total, com motivo.",
        "Entrega parcial: informar o que voltou; o título é ajustado ao que foi entregue.",
        "Marcar Entregue e acompanhar o que ainda está na rua.",
      ]}
    />
  );
}
