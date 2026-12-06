import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Trava o mapa "rota -> proteção" da Edge Function. Se alguém criar ou mudar uma rota do admin sem pensar em permissão,
// este teste falha e obriga a decidir (default negado pra equipe). Lê o index.ts como texto: não precisa subir Deno.
const src = readFileSync(new URL("./index.ts", import.meta.url), "utf8");

function parseGuards(): Record<string, string> {
  const guards: Record<string, string> = {};
  let current = "";
  for (const line of src.split("\n")) {
    const route = line.match(/^app\.(get|post|patch|put|delete)\("([^"]+)"/);
    if (route) {
      current = `${route[1].toUpperCase()} ${route[2]}`;
      continue;
    }
    const guard = line.match(/await (require\w+)\(c(?:, (.*))?\)/);
    if (guard && current && !(current in guards)) guards[current] = guard[2] ? `${guard[1]}(${guard[2]})` : `${guard[1]}()`;
  }
  return guards;
}

const P = (key: string) => `requirePerm("${key}")`;
const PRODUTOS_LOOKUP = 'requireAnyPerm(["produtos.ver", "pedidos.ver", "promocoes.ver", "promocoes.editar"])';
// A tela de Financeiro le a lista de pedidos e de clientes; por isso quem so tem "financeiro.ver" tambem passa nessas duas leituras.
const FINANCEIRO_OU_PEDIDOS = 'requireAnyPerm(["pedidos.ver", "financeiro.ver"])';
const FINANCEIRO_OU_CLIENTES = 'requireAnyPerm(["clientes.ver", "financeiro.ver"])';
const PROMOCOES_LOOKUP = 'requireAnyPerm(["promocoes.ver", "produtos.ver", "produtos.editar"])';

const EXPECTED: Record<string, string> = {
  "POST /products": P("produtos.editar"),
  "PATCH /products/:id": P("produtos.editar"),
  "POST /products/:id/photos": P("produtos.editar"),
  "GET /admin/products": PRODUTOS_LOOKUP,
  "GET /admin/products/:id": PRODUTOS_LOOKUP,
  "GET /admin/products/:id/sale-units": 'requireAnyPerm(["produtos.ver", "pedidos.ver", "pedidos.criar"])',
  "PUT /admin/products/:id/sale-units": P("produtos.editar"),
  "POST /vendors": P("fornecedores.gerenciar"),
  "PATCH /vendors/:id": P("fornecedores.gerenciar"),
  "POST /regions": "requirePlatformAdmin()",
  "PATCH /regions/:id": "requirePlatformAdmin()",
  "DELETE /regions/:id": "requirePlatformAdmin()",
  "GET /admin/customers": FINANCEIRO_OU_CLIENTES,
  "POST /admin/customers": P("clientes.editar"),
  "PATCH /admin/customers/:id": P("clientes.editar"),
  "POST /admin/customers/:id/addresses": P("clientes.editar"),
  "PATCH /admin/addresses/:id": P("clientes.editar"),
  "GET /admin/orders": FINANCEIRO_OU_PEDIDOS,
  "POST /vendors/logo": P("fornecedores.gerenciar"),
  "GET /admin/orders/:id": P("pedidos.ver"),
  "PATCH /admin/orders/:id/items": P("pedidos.ajustar"),
  // Força de vendas (Novo pedido): tudo exige pedidos.criar; carteira, plano e desconto são conferidos dentro da rota.
  "GET /admin/sales/customers": P("pedidos.criar"),
  "GET /admin/sales/customers/:id/orders": P("pedidos.criar"),
  "GET /admin/sales/products": P("pedidos.criar"),
  "GET /admin/sales/orders": P("pedidos.criar"),
  "GET /admin/sales/goal": P("pedidos.criar"),
  "GET /admin/sales/me": 'requireAnyPerm(["pedidos.criar", "pedidos.autorizar"])',
  "GET /admin/sales/sync": P("pedidos.criar"),
  "GET /admin/sales/customers/:id/finance": P("pedidos.criar"),
  "GET /admin/receivables": P("financeiro.ver"),
  "POST /admin/receivables": P("financeiro.titulos"),
  "PATCH /admin/receivables/:id": P("financeiro.titulos"),
  "POST /admin/receivables/:id/pay": P("financeiro.titulos"),
  "POST /admin/receivables/:id/unpay": P("financeiro.titulos"),
  "DELETE /admin/receivables/:id": P("financeiro.titulos"),
  "POST /admin/orders/:id/release": P("financeiro.liberar"),
  "POST /admin/orders/:id/financial-reject": P("financeiro.liberar"),
  "POST /admin/orders/:id/payment-confirm": P("financeiro.titulos"),
  "POST /admin/orders/:id/release-block": P("pedidos.status"),
  "GET /admin/financial-holds": P("financeiro.liberar"),
  "GET /admin/order-authorizations": P("pedidos.autorizar"),
  "POST /admin/order-authorizations/:id/approve": P("pedidos.autorizar"),
  "POST /admin/order-authorizations/:id/reject": P("pedidos.autorizar"),
  "GET /admin/sales/authorizations": P("pedidos.criar"),
  "POST /admin/orders": P("pedidos.criar"),
  "GET /admin/sales/pricing": "requirePlatformAdmin()",
  "PATCH /admin/sales/pricing": "requirePlatformAdmin()",
  "GET /admin/order-drafts": P("pedidos.criar"),
  "PUT /admin/order-drafts/:id": P("pedidos.criar"),
  "DELETE /admin/order-drafts/:id": P("pedidos.criar"),
  "PATCH /orders/:id/status": P("pedidos.status"),
  "GET /admin/quotes": P("orcamentos.ver"),
  "PATCH /admin/quotes/:id": P("orcamentos.responder"),
  "POST /admin/quotes/:id/convert": P("orcamentos.converter"),
  "GET /admin/carts": P("perdidos.ver"),
  "PATCH /settings": "requirePlatformAdmin()",
  "POST /settings/logo": "requirePlatformAdmin()",
  "GET /admin/promotions": PROMOCOES_LOOKUP,
  "POST /admin/promotions": P("promocoes.editar"),
  "PATCH /admin/promotions/:id": P("promocoes.editar"),
  "POST /categories": P("departamentos.gerenciar"),
  "PATCH /categories/:id": P("departamentos.gerenciar"),
  "DELETE /categories/:id": P("departamentos.gerenciar"),
  "GET /admin/activity-clients": P("atividades.acessar"),
  "POST /admin/activity-clients": P("atividades.acessar"),
  "PATCH /admin/activity-clients/:id": P("atividades.acessar"),
  "GET /admin/activity-outcomes": P("atividades.acessar"),
  "POST /admin/activity-outcomes": P("atividades.acessar"),
  "PATCH /admin/activity-outcomes/:id": P("atividades.acessar"),
  "GET /admin/activities": P("atividades.acessar"),
  "POST /admin/activities": P("atividades.acessar"),
  "PATCH /admin/activities/:id": P("atividades.acessar"),
  "POST /admin/activities/photos": P("atividades.acessar"),
  // Equipe, setores e perfis de acesso: so o administrador da empresa.
  "POST /admin/team-members": "requirePlatformAdmin()",
  "POST /admin/sales-team": "requirePlatformAdmin()",
  "PATCH /admin/sales-team/:id": "requirePlatformAdmin()",
  "PUT /admin/sales-goals": "requirePlatformAdmin()",
  "GET /admin/sales-team/:id/access": "requirePlatformAdmin()",
  "POST /admin/sales-team/:id/activation-link": "requirePlatformAdmin()",
  "POST /admin/sales-team/:id/device/revoke": "requirePlatformAdmin()",
  "GET /admin/sales/device": "requireAdmin({ skipDevice: true })",
  "POST /admin/sales/heartbeat": 'requireAnyPerm(["pedidos.criar", "pedidos.autorizar"])',
  "GET /admin/sales/field-team": 'requireAnyPerm(["pedidos.autorizar", "pedidos.ver"])',
  "PATCH /admin/team-members/:id": "requirePlatformAdmin()",
  "POST /admin/staff-sectors": "requirePlatformAdmin()",
  "PATCH /admin/staff-sectors/:id": "requirePlatformAdmin()",
  "DELETE /admin/staff-sectors/:id": "requirePlatformAdmin()",
  "GET /admin/access-profiles": "requirePlatformAdmin()",
  "POST /admin/access-profiles": "requirePlatformAdmin()",
  "PATCH /admin/access-profiles/:id": "requirePlatformAdmin()",
  "DELETE /admin/access-profiles/:id": "requirePlatformAdmin()",
  "GET /admin/access-audit": "requirePlatformAdmin()",
};

// Leituras que qualquer pessoa do admin precisa (listas usadas na tela de equipe e de atividades).
const QUALQUER_ADMIN = ["GET /admin/team-members", "GET /admin/staff-sectors", "GET /admin/sales-team", "GET /admin/sales-goals"];

describe("mapa de proteção das rotas do servidor", () => {
  const guards = parseGuards();

  it("cada rota sensível tem a permissão esperada", () => {
    for (const [route, expected] of Object.entries(EXPECTED)) expect(guards[route], route).toBe(expected);
  });

  it("nenhuma rota usa a proteção antiga por aba", () => {
    expect(Object.entries(guards).filter(([, g]) => g.startsWith("requirePermission"))).toEqual([]);
  });

  it("nenhuma rota fica só com 'ser do admin', exceto as leituras permitidas", () => {
    const soloAdmin = Object.entries(guards)
      .filter(([, g]) => g === "requireAdmin()")
      .map(([route]) => route)
      .filter((route) => !QUALQUER_ADMIN.includes(route));
    expect(soloAdmin).toEqual([]);
  });
});
