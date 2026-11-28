"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Endereço antigo: agora é Portal de vendas -> Autorização.
export default function AutorizacoesRedirect() {
  const router = useRouter();
  useEffect(() => router.replace("/comercial/portal-vendas?aba=autorizacao"), [router]);
  return null;
}
