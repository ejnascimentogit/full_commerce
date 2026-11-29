"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AdminShell } from "@/components/AdminShell";
import { NovoPedidoFlow } from "@/components/forca-vendas/NovoPedidoFlow";

// Força de vendas no painel (Comercial -> Vendas -> Pedidos -> + Novo pedido). O mesmo fluxo roda no app do vendedor
// (/vendedor/clientes); aqui ele só ganha o menu do painel e o caminho de volta para Vendas. ?cliente= / ?rascunho=
// reabrem a ficha ou o pedido em digitação depois de atualizar a página.
function Inner() {
  const params = useSearchParams();
  return (
    <NovoPedidoFlow
      orderHref={(order) => `/pedidos/${order.id}`}
      initialCustomerId={params.get("cliente") ?? undefined}
      initialDraftId={params.get("rascunho") ?? undefined}
    />
  );
}

export default function NovoPedidoPage() {
  return (
    <AdminShell>
      <div className="max-w-3xl">
        <div className="flex items-center gap-3 mb-4">
          <Link href="/comercial/vendas?aba=pedidos" className="text-sm text-slate-500 hover:text-slate-800">
            Vendas
          </Link>
          <span className="text-slate-300">/</span>
          <h1 className="text-xl font-bold text-slate-900">Novo pedido</h1>
        </div>
        <Suspense>
          <Inner />
        </Suspense>
      </div>
    </AdminShell>
  );
}
