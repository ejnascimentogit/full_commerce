"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { userCan } from "@ecommerce/api-client";
import { AdminShell } from "@/components/AdminShell";
import { AutorizacaoTab } from "@/components/portal/AutorizacaoTab";
import { GestaoVendasTab } from "@/components/portal/GestaoVendasTab";
import { AppVendedorTab } from "@/components/portal/AppVendedorTab";
import { EquipeCampoTab } from "@/components/portal/EquipeCampoTab";
import { useAdminAuth } from "@/lib/admin-auth-context";

// Comercial -> Portal de vendas: Autorização (bloqueio comercial de preço), Gestão de vendas (vendas e rankings) e App do
// vendedor (link, QR Code e versões).
// A liberação financeira fica no Financeiro (separação de funções: quem autoriza preço não libera crédito).
type Aba = "autorizacao" | "gestao" | "campo" | "app";

function PortalInner() {
  const { user } = useAdminAuth();
  const params = useSearchParams();
  const router = useRouter();
  const canAuthorize = userCan(user, "pedidos.autorizar");
  const canSee = userCan(user, "pedidos.ver");
  const tabs: [Aba, string, boolean][] = [
    ["autorizacao", "Autorização", canAuthorize],
    ["gestao", "Gestão de vendas", canSee],
    // Último sinal do app, sincronização, versão e localização da equipe abaixo de quem vê.
    ["campo", "Equipe em campo", canAuthorize || canSee],
    // Link do app do vendedor (QR Code, WhatsApp) e versões: quem digita pedido ou gerencia a equipe.
    ["app", "App do vendedor", canSee || userCan(user, "pedidos.criar")],
  ];
  const allowed = tabs.filter(([, , ok]) => ok);
  const requested = params.get("aba") as Aba | null;
  const aba = allowed.find(([id]) => id === requested)?.[0] ?? allowed[0]?.[0];

  return (
    <AdminShell>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2 mb-4 border-b border-slate-200">
        <h1 className="text-2xl font-bold text-slate-900 pb-2">Portal de vendas</h1>
        <div className="flex gap-1" role="tablist">
          {allowed.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={aba === id}
              onClick={() => router.replace(`/comercial/portal-vendas?aba=${id}`)}
              className={`px-4 py-2 text-sm border-b-2 -mb-px ${aba === id ? "border-brand-600 text-brand-700 font-medium" : "border-transparent text-slate-500 hover:text-slate-800"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {!aba ? (
        <p className="text-sm text-slate-500">Você não tem acesso ao Portal de vendas.</p>
      ) : aba === "autorizacao" ? (
        <AutorizacaoTab />
      ) : aba === "app" ? (
        <AppVendedorTab />
      ) : aba === "campo" ? (
        <EquipeCampoTab />
      ) : (
        <GestaoVendasTab />
      )}
    </AdminShell>
  );
}

export default function PortalVendasPage() {
  return (
    <Suspense>
      <PortalInner />
    </Suspense>
  );
}
