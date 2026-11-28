"use client";

import { Suspense, useCallback, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { NovoPedidoFlow } from "@/components/forca-vendas/NovoPedidoFlow";
import { useVendedorChrome } from "@/components/vendedor/VendedorShell";

// App do vendedor -> Clientes: carteira -> ficha -> pedido (o mesmo fluxo do painel). Na ficha e no pedido a barra de
// abas some pra dar a tela toda ao pedido; ?cliente=<id> abre direto a ficha (vindo de um pedido na aba Pedidos).
function ClientesInner() {
  const { setHideNav } = useVendedorChrome();
  const params = useSearchParams();
  const onStepChange = useCallback((kind: string) => setHideNav(kind === "ficha" || kind === "pedido"), [setHideNav]);
  useEffect(() => () => setHideNav(false), [setHideNav]);
  return (
    <NovoPedidoFlow
      initialCustomerId={params.get("cliente") ?? undefined}
      initialDraftId={params.get("rascunho") ?? undefined}
      orderHref={(order) => `/vendedor/pedidos?pedido=${order.id}`}
      onStepChange={onStepChange}
    />
  );
}

export default function VendedorClientesPage() {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Carregando…</p>}>
      <ClientesInner />
    </Suspense>
  );
}
