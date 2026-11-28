// Manifesto próprio do app do vendedor: instala como um app separado do painel (outro id e escopo /vendedor/),
// abrindo direto na aba Pedidos. O ícone é o mesmo do painel.
export const dynamic = "force-static";

export function GET() {
  return Response.json(
    {
      id: "/vendedor/",
      name: "Vendas — app do vendedor",
      short_name: "Vendas",
      description: "Pedidos, clientes e produtos para o vendedor.",
      start_url: "/vendedor/pedidos",
      scope: "/vendedor/",
      display: "standalone",
      orientation: "portrait",
      background_color: "#f5f7fb",
      theme_color: "#0f172a",
      lang: "pt-BR",
      icons: [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
        { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json" } },
  );
}
