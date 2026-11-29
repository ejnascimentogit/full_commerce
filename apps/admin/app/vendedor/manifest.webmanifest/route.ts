// Manifesto próprio do app do vendedor: instala como um app separado do painel (outro id e escopo /vendedor/),
// abrindo na Início. Ícone próprio (F com a seta verde, família Full), diferente do painel.
export const dynamic = "force-static";

export function GET() {
  return Response.json(
    {
      // id novo (v2) quando o ícone virou o da família Full: em alguns Android o Chrome ficava com o app antigo marcado
      // como "já instalado" sem ele existir no aparelho, e não deixava instalar de novo. Com outro id, instala como novo.
      id: "/vendedor/?app=vendas-v2",
      name: "Vendas — app do vendedor",
      short_name: "Vendas",
      description: "Pedidos, clientes e produtos para o vendedor.",
      start_url: "/vendedor/inicio",
      scope: "/vendedor/",
      display: "standalone",
      orientation: "portrait",
      background_color: "#021f33",
      theme_color: "#021f33",
      lang: "pt-BR",
      icons: [
        { src: "/vendedor-icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/vendedor-icon-512.png", sizes: "512x512", type: "image/png" },
        { src: "/vendedor-icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json" } },
  );
}
