import type { Metadata } from "next";
import { VendedorShell } from "@/components/vendedor/VendedorShell";

// App do vendedor (/vendedor): versão enxuta do painel, só com Pedidos, Clientes e Produtos, pra instalar no celular
// pelo link (sem loja de apps). Manifesto próprio = aparece como app separado ("Vendas") na tela inicial.
export const metadata: Metadata = {
  title: "Vendas",
  manifest: "/vendedor/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Vendas", statusBarStyle: "default" },
};

export default function VendedorLayout({ children }: { children: React.ReactNode }) {
  return <VendedorShell>{children}</VendedorShell>;
}
