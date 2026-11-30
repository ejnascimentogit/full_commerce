"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { SellerIdentity } from "@ecommerce/types";
import { apiClient, isStandalone, setActivationToken } from "@ecommerce/api-client";
import { InstallButton } from "@/components/vendedor/InstallButton";

// Link de ativação enviado pelo administrador (cadastro do vendedor -> Acesso ao app). Guarda a identificação no celular e
// pede para instalar: o app instalado lê essa identificação e ativa o aparelho depois do login.
function AtivarInner() {
  const params = useSearchParams();
  const [saved, setSaved] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [identity, setIdentity] = useState<SellerIdentity | null>(null);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    const t = params.get("t");
    if (t) {
      setActivationToken(t);
      setSaved(true);
      apiClient
        .previewSellerActivation({ token: t })
        .then(setIdentity)
        .catch(() => {
          setActivationToken(null);
          setInvalid(true);
        });
    }
    setStandalone(isStandalone());
  }, [params]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6 py-10 text-white" style={{ background: "linear-gradient(160deg,#03304d,#021F33 60%)" }}>
      <img src="/vendedor-icon-192.png" alt="" className="w-20 h-20 rounded-2xl shadow-lg" />
      <h1 className="mt-4 text-2xl font-bold" style={{ fontFamily: "var(--font-display, inherit)" }}>
        Ativar o app de vendas
      </h1>
      {identity && (
        <p className="mt-3 text-lg font-extrabold text-center">
          {identity.sellerCode && <span className="text-[#00FF7A]">{identity.sellerCode} · </span>}
          {identity.sellerName}
        </p>
      )}
      {invalid ? (
        <p className="mt-2 text-sm text-amber-200 text-center max-w-xs">Este link já foi usado ou venceu. Peça um novo ao administrador.</p>
      ) : saved ? (
        <p className="mt-2 text-sm text-white/80 text-center max-w-xs">Este link é só seu e vale para um celular. Siga os passos:</p>
      ) : (
        <p className="mt-2 text-sm text-amber-200 text-center max-w-xs">Link incompleto. Peça ao administrador para mandar de novo.</p>
      )}
      <ol className="mt-6 w-full max-w-xs space-y-3 text-sm">
        <li className="bg-white/10 rounded-lg px-4 py-3">
          <b>1.</b> Instale o app neste celular.
          <div className="mt-3">
            <InstallButton />
          </div>
          <p className="mt-2 text-xs text-white/70">Sem o botão? No Chrome, toque em ⋮ e depois em &ldquo;Instalar app&rdquo;. Não use a seta de download.</p>
        </li>
        <li className="bg-white/10 rounded-lg px-4 py-3">
          <b>2.</b> Abra pelo ícone <b>Vendas</b> na tela inicial (não pelo navegador).
        </li>
        <li className="bg-white/10 rounded-lg px-4 py-3">
          <b>3.</b> Toque em <b>Sou eu, ativar e entrar</b>. Não precisa de e-mail nem senha. No iPhone, digite o código de ativação que veio na mensagem.
        </li>
      </ol>
      {standalone && (
        <Link href="/vendedor/entrar" className="mt-6 bg-[#00FF7A] text-[#021F33] font-extrabold rounded-lg px-6 py-3">
          Abrir o app
        </Link>
      )}
    </div>
  );
}

export default function AtivarPage() {
  return (
    <Suspense fallback={null}>
      <AtivarInner />
    </Suspense>
  );
}
