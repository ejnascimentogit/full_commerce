import type { Metadata } from "next";
import { VendedorShell } from "@/components/vendedor/VendedorShell";

// App do vendedor (/vendedor): versão enxuta do painel, só com Pedidos, Clientes e Produtos, pra instalar no celular
// pelo link (sem loja de apps). Manifesto próprio = aparece como app separado ("Vendas") na tela inicial.
export const metadata: Metadata = {
  title: "Vendas",
  manifest: "/vendedor/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Vendas", statusBarStyle: "black-translucent" },
  icons: { apple: "/vendedor-apple-touch-icon.png", icon: "/vendedor-icon-192.png" },
};

export default function VendedorLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {/* Títulos em Bricolage Grotesque (família Full). Sem internet, cai na Inter/fonte do sistema. */}
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@600..800&display=swap" precedence="default" />
      <VendedorShell>{children}</VendedorShell>
    </>
  );
}
