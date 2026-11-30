"use client";

import { ProductThumb } from "./ProductThumb";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AdminUser, Customer, Order, OrderDraft, OrderIssue, PaymentMethod, SalesOrderLine, SalesProduct, StoreSettings } from "@ecommerce/types";
import {
  customerNumber,
  discountFromPrice,
  formatProductQuantity,
  issuesFromError,
  lineDiscountPercent,
  lineNetPrice,
  lineSubtotal,
  netUnitPrice,
  PAYMENT_METHOD_LABEL,
  PAYMENT_METHOD_ORDER,
  packSizeOf,
  packUnitLabel,
  salesBasePrice,
  salesOrderAlerts,
  salesPriceRange,
  salesOrderTotals,
  userCan,
  type QueuedResult, customerDisplayName } from "@ecommerce/api-client";
import { money } from "@/lib/whatsapp";
import { Card, defaultAddressId, planLabel, Tabs } from "./shared";
import { useSalesApi } from "./sales-api-context";
import { useVendedorChrome } from "@/components/vendedor/VendedorShell";

type PedidoTab = "cabecalho" | "produtos" | "promocoes" | "itens" | "totais" | "alertas";

const UNIT_LABEL: Record<string, string> = { un: "un", kg: "kg", cx: "cx" };

// Status de retorno: como mostrar cada tipo de divergência de item.
const ISSUE_LABEL: Record<string, string> = {
  PRICE_CHANGED: "Preço divergente: a empresa mudou o preço.",
  PRICE_BELOW_MIN: "Preço abaixo do mínimo permitido (desconto acima do máximo).",
  PRICE_ABOVE_MAX: "Preço acima do máximo permitido (acréscimo acima do máximo).",
  PRODUCT_NOT_FOUND: "Produto inativo ou fora de linha: remova do pedido.",
  INVALID_QUANTITY: "Quantidade inválida.",
  INVALID_PRICE: "Preço inválido.",
};

// Mensagens para os códigos que o servidor pode devolver ao enviar (o resto já aparece antes, na aba Alertas).
const SERVER_ERRORS: Record<string, string> = {
  CUSTOMER_NOT_FOUND: "Cliente fora da sua carteira.",
  CUSTOMER_INACTIVE: "Cliente inativo.",
  ADDRESS_NOT_FOUND: "Endereço de entrega inválido.",
  PAYMENT_METHOD_DISABLED: "Forma de pagamento desligada na loja.",
  PLAN_CHANGE_FORBIDDEN: "Você não pode trocar o plano de pagamento do cliente.",
  TOO_MANY_INSTALLMENTS: "Parcelas acima do máximo da loja.",
  EMPTY_ORDER: "Inclua pelo menos um item.",
  PRODUCT_NOT_FOUND: "Um produto saiu de linha. Atualize a tela e tire o item.",
  INVALID_QUANTITY: "Quantidade inválida em um item.",
  PRICE_BELOW_MIN: "Um item ficou com desconto acima do máximo permitido.",
  PRICE_ABOVE_MAX: "Um item ficou com acréscimo acima do máximo permitido.",
  INVALID_PRICE: "Preço inválido em um item.",
  BELOW_MIN_ORDER_VALUE: "Pedido abaixo do valor mínimo da loja.",
  FORBIDDEN: "Você não tem permissão para digitar pedidos.",
  CUSTOMER_BLOCKED: "Cliente bloqueado. Favor contatar o financeiro da empresa.",
  CUSTOMER_INCOMPLETE: "Cadastro do cliente incompleto. Peça para completar em Clientes → Editar.",
};

export function newDraftId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

// Passo 3: o pedido, em abas como no maxPedido (Cabeçalho, Tabela, Campanhas, Itens, Totais, Alertas). A barra de baixo
// mostra o total e as ações em qualquer aba. Tudo que bloqueia o envio aparece em Alertas antes; o servidor confere de novo.
export function PedidoEditor({
  user,
  customer,
  settings,
  products,
  draft,
  financeBlocked,
  onSent,
  onBack,
  onDraftSaved,
}: {
  user: AdminUser;
  customer: Customer;
  settings: StoreSettings;
  products: SalesProduct[] | null;
  draft?: OrderDraft;
  /** Cliente com título vencido (e a empresa aceita pedido assim): avisa que o pedido fica aguardando o financeiro. */
  financeBlocked?: boolean;
  onSent: (order: QueuedResult) => void;
  /** emptyDraftId: rascunho sem item nenhum (o vendedor desistiu): quem chamou apaga. */
  onBack: (emptyDraftId?: string) => void;
  onDraftSaved: (draft: OrderDraft) => void;
}) {
  const enabledMethods = PAYMENT_METHOD_ORDER.filter((m) => settings.enabledPaymentMethods.includes(m));
  const canChangePlan = userCan(user, "pedidos.alterar_plano");
  const api = useSalesApi();
  const planLocked = !!customer.preferredPaymentMethod && !canChangePlan;

  const [tab, setTab] = useState<PedidoTab>(draft?.data.items.length ? "itens" : "cabecalho");
  const preNumber = draft?.data.preNumber;
  const [autoSave, setAutoSave] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [notSent, setNotSent] = useState<{ code: string; message: string }[] | null>(null);
  const draftId = draft?.id;
  const [lines, setLines] = useState<SalesOrderLine[]>(draft?.data.items ?? []);
  const [addressId, setAddressId] = useState<string | undefined>(draft?.data.addressId ?? defaultAddressId(customer));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | undefined>(
    draft?.data.paymentMethod ?? customer.preferredPaymentMethod ?? enabledMethods[0],
  );
  const [installments, setInstallments] = useState<number>(draft?.data.installments ?? 1);
  const [note, setNote] = useState(draft?.data.note ?? "");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<SalesProduct | null>(null);
  const [busy, setBusy] = useState<"draft" | "send" | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  // Status de retorno: divergências que o servidor devolveu (pedido recusado). Cada item marcado precisa ser revisto
  // (tocar e atualizar, ou remover) antes de transmitir de novo.
  const [issues, setIssues] = useState<OrderIssue[]>(draft?.data.returnIssues ?? []);
  const [returnMessage, setReturnMessage] = useState<string | undefined>(draft?.data.returnMessage);
  const issueByProduct = useMemo(() => new Map(issues.map((i) => [i.productId, i])), [issues]);

  const productsById = useMemo(() => new Map((products ?? []).map((p) => [p.id, p])), [products]);
  const qtyInOrder = useMemo(() => new Map(lines.map((l) => [l.productId, l.quantity])), [lines]);
  const totals = salesOrderTotals(lines, productsById, customer, settings);
  const alerts =
    products === null
      ? []
      : salesOrderAlerts({
          customer,
          addressId,
          paymentMethod,
          enabledPaymentMethods: settings.enabledPaymentMethods,
          canChangePlan,
          lines,
          productsById,
          subtotal: totals.subtotal,
          minOrderValue: settings.minOrderValue,
        }).concat(
          issues.map((i) => ({
            level: "error" as const,
            code: `RETURN_${i.code}`,
            message: `${i.name}${i.sku ? ` (cód. ${i.sku})` : ""}: ${i.message} Toque no item para corrigir.`,
            productId: i.productId,
          })),
        ).concat(
          financeBlocked
            ? [
                {
                  level: "warning" as const,
                  code: "CUSTOMER_FINANCE_HOLD",
                  message: "Cliente com título vencido: o pedido vai ficar aguardando liberação do financeiro.",
                },
              ]
            : [],
        );
  const errorCount = alerts.filter((a) => a.level === "error").length;

  const filteredProducts = useMemo(() => {
    const list = products ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.brand ?? "").toLowerCase().includes(q) ||
        (p.customerReferenceCode ?? "").toLowerCase().includes(q) ||
        (p.packaging ?? "").toLowerCase().includes(q),
    );
  }, [products, query]);
  const promoProducts = (products ?? []).filter((p) => p.promoPrice != null && p.promoPrice < p.listPrice);

  function upsertLine(line: SalesOrderLine) {
    setIssues((current) => current.filter((i) => i.productId !== line.productId));
    setLines((current) => {
      const exists = current.some((l) => l.productId === line.productId);
      return exists ? current.map((l) => (l.productId === line.productId ? line : l)) : [...current, line];
    });
    setMessage(null);
  }

  function removeLine(productId: string) {
    setIssues((current) => current.filter((i) => i.productId !== productId));
    setLines((current) => current.filter((l) => l.productId !== productId));
  }

  function draftData() {
    return {
      addressId,
      paymentMethod,
      installments: paymentMethod === "credit" ? installments : undefined,
      note: note.trim() || undefined,
      items: lines,
      returnIssues: issues.length ? issues : undefined,
      returnMessage,
      preNumber,
    };
  }

  // Salva sozinho (no aparelho e, com sinal, no servidor) a cada mudança: puxar a tela pra atualizar ou fechar o app
  // não perde o pedido nem a pré-numeração — ele reabre do mesmo ponto.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (!draftId) return;
    setAutoSave("saving");
    const t = setTimeout(() => {
      api
        .saveOrderDraft(draftId, { customerId: customer.id, data: draftData() })
        .then((saved) => {
          if (saved) onDraftSaved(saved);
          setAutoSave("saved");
        })
        .catch(() => setAutoSave("error"));
    }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- salva quando o conteúdo muda
  }, [lines, addressId, paymentMethod, installments, note, issues, returnMessage]);

  async function send() {
    if (errorCount > 0 || !addressId || !paymentMethod) {
      // Não envia e diz claramente por quê (antes só pulava pra aba Alertas e parecia que tinha enviado).
      setNotSent(alerts.filter((a) => a.level === "error"));
      return;
    }
    setBusy("send");
    setMessage(null);
    try {
      const order = await api.createAdminOrder(
        {
          customerId: customer.id,
          addressId,
          paymentMethod,
          installments: paymentMethod === "credit" ? installments : undefined,
          note: note.trim() || undefined,
          // Cada item leva o preço que o vendedor viu (tabela e líquido): se a empresa mudou o preço desde a sincronização,
          // o pedido volta com "preço divergente" em vez de passar com valor desatualizado.
          items: lines.map((l) => {
            const p = productsById.get(l.productId);
            return p ? { ...l, unitPrice: lineNetPrice(p, l), listPriceSeen: salesBasePrice(p) } : l;
          }),
          draftId,
          preNumber,
        },
        // Só usado se cair na fila (sem sinal): mostra de quem é e quanto vale enquanto não sobe.
        { customerName: customerDisplayName(customer), total: totals.total, itemCount: lines.length },
      );
      if (!order) throw new Error("UNAUTHENTICATED");
      onSent(order);
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      const returned = issuesFromError(err);
      if (returned.length) {
        setIssues(returned);
        setTab("itens");
        setMessage({ tone: "error", text: "Pedido não sincronizado: revise os itens marcados em vermelho e transmita de novo." });
        return;
      }
      setMessage({ tone: "error", text: SERVER_ERRORS[code] ?? (code === "UNAUTHENTICATED" ? "Sua sessão expirou. Entre de novo." : "Não deu para enviar o pedido. Tente de novo.") });
    } finally {
      setBusy(null);
    }
  }

  const address = customer.addresses.find((a) => a.id === addressId);

  return (
    <div>
      <button type="button" onClick={() => onBack(lines.length === 0 ? draftId : undefined)} className="text-sm text-slate-500 hover:text-slate-800 mb-3">
        ‹ Voltar para a ficha
      </button>
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <p className="text-xs font-mono text-slate-500">
            {preNumber ? `Pré-pedido ${preNumber}` : "Rascunho"}
            {customer.code ? ` · Cliente ${customerNumber(customer.code)}` : ""}
          </p>
          <h2 className="text-lg font-semibold text-slate-900 truncate">{customerDisplayName(customer)}</h2>
          <p className="text-[11px] text-slate-400">
            {autoSave === "saving" ? "Salvando…" : autoSave === "error" ? "⚠ Não salvou: tente de novo" : autoSave === "saved" ? "✓ Salvo" : " "}
          </p>
        </div>
        <button
          type="button"
          onClick={send}
          disabled={busy !== null || products === null || lines.length === 0}
          className="shrink-0 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2 rounded-md"
        >
          {busy === "send" ? "Enviando…" : "Transmitir"}
        </button>
      </div>

      {(issues.length > 0 || returnMessage) && (
        <div className="bg-red-50 border border-red-300 rounded-lg p-3 mb-3 text-sm">
          <p className="font-semibold text-red-800">⚠️ Status de retorno: pedido não sincronizado</p>
          <p className="text-xs text-red-700 mb-2">Por favor, edite o pedido e transmita de novo.</p>
          {returnMessage && <p className="text-xs text-red-800 font-medium mb-2">{SERVER_ERRORS[returnMessage] ?? returnMessage}</p>}
          <ul className="space-y-2">
            {issues.map((i) => (
              <li key={i.productId} className="bg-white border border-red-200 rounded-md p-2">
                <p className="text-xs font-semibold text-slate-900">
                  {i.sku ? `Cód. ${i.sku} · ` : ""}
                  {i.name}
                </p>
                <p className="text-xs text-red-700">{ISSUE_LABEL[i.code] ?? i.message}</p>
                {i.companyPrice != null && (
                  <p className="text-xs text-slate-700 mt-0.5">
                    Preço na empresa: <strong>{money(i.companyPrice)}</strong>
                    {i.sentPrice != null && (
                      <>
                        {" "}
                        · Preço no pedido: <strong className="text-red-700">{money(i.sentPrice)}</strong>
                      </>
                    )}
                    {i.minPrice != null && i.maxPrice != null && i.minPrice !== i.maxPrice && (
                      <span className="text-slate-500">
                        {" "}
                        · faixa {money(i.minPrice)} a {money(i.maxPrice)}
                      </span>
                    )}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {issues.length === 0 && returnMessage && (
            <button type="button" onClick={() => setReturnMessage(undefined)} className="text-xs text-red-800 underline mt-2">
              Já corrigi
            </button>
          )}
        </div>
      )}

      <Tabs
        tabs={[
          { id: "cabecalho", label: "Cabeçalho" },
          { id: "produtos", label: "Produtos" },
          { id: "promocoes", label: "Promoções", badge: promoProducts.length, badgeTone: "neutral" },
          { id: "itens", label: "Itens", badge: lines.length, badgeTone: "neutral" },
          { id: "totais", label: "Totais" },
          { id: "alertas", label: "Alertas", badge: alerts.length, badgeTone: errorCount ? "error" : "neutral" },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === "cabecalho" && (
        <>
          <Card title="Plano de pagamento">
            <select
              value={paymentMethod ?? ""}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              disabled={planLocked}
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm disabled:bg-slate-50 disabled:text-slate-500"
            >
              {!paymentMethod && <option value="">Escolha…</option>}
              {(planLocked ? [customer.preferredPaymentMethod!] : enabledMethods).map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABEL[m]}
                  {m === customer.preferredPaymentMethod ? " (cadastro do cliente)" : ""}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500 mt-1.5">
              {planLocked
                ? `Vem do cadastro do cliente (${planLabel(customer.preferredPaymentMethod)}). Para trocar é preciso a permissão "Trocar o plano de pagamento do pedido".`
                : customer.preferredPaymentMethod
                  ? `Cadastro do cliente: ${planLabel(customer.preferredPaymentMethod)}.`
                  : "Cliente sem plano no cadastro: escolha a forma de pagamento."}
            </p>
            {paymentMethod === "credit" && (
              <label className="block mt-3 text-sm">
                <span className="text-slate-600">Parcelas</span>
                <select
                  value={installments}
                  onChange={(e) => setInstallments(Number(e.target.value))}
                  className="mt-1 w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
                >
                  {Array.from({ length: Math.max(1, settings.maxInstallments) }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}x de {money(totals.total / n)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </Card>

          <Card title="Endereço de entrega">
            {customer.addresses.length === 0 ? (
              <p className="text-sm text-red-700">Cliente sem endereço. Cadastre em Clientes.</p>
            ) : (
              <div className="space-y-2">
                {customer.addresses.map((a) => (
                  <label key={a.id} className={`flex gap-3 p-3 border rounded-md cursor-pointer ${a.id === addressId ? "border-brand-600 bg-brand-50" : "border-slate-200"}`}>
                    <input type="radio" name="address" checked={a.id === addressId} onChange={() => setAddressId(a.id)} className="mt-1" />
                    <span className="text-sm">
                      <span className="block text-slate-900">
                        {a.street}, {a.number}
                        {a.complement ? ` — ${a.complement}` : ""}
                      </span>
                      <span className="block text-slate-500">
                        {a.neighborhood} · {a.city}/{a.state}
                        {a.isDefault ? " · padrão" : ""}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </Card>

          <Card title="Observação">
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 500))}
              rows={3}
              placeholder="Ex.: entregar pela manhã, falar com o gerente…"
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
            />
          </Card>
        </>
      )}

      {(tab === "produtos" || tab === "promocoes") && (
        <>
          {tab === "produtos" && (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nome, código, marca ou código de referência"
              className="w-full border border-slate-300 rounded-md px-3 py-2.5 text-sm mb-3"
            />
          )}
          {products === null ? (
            <p className="text-sm text-slate-500">Carregando produtos…</p>
          ) : (tab === "produtos" ? filteredProducts : promoProducts).length === 0 ? (
            <Card>
              <p className="text-sm text-slate-500">{tab === "produtos" ? "Nenhum produto encontrado." : "Nenhuma promoção ativa agora."}</p>
            </Card>
          ) : (
            <ul className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
              {(tab === "produtos" ? filteredProducts : promoProducts).map((p) => {
                const base = salesBasePrice(p);
                const inOrder = qtyInOrder.get(p.id);
                return (
                  <li key={p.id}>
                    <button type="button" onClick={() => setEditing(p)} className="w-full text-left px-4 py-3 hover:bg-slate-50 flex items-center gap-3">
                      <ProductThumb src={p.photos[0]} />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-medium text-slate-900 truncate">{p.name}</span>
                        <span className="block text-xs text-slate-500">
                          {p.packaging && <span className="font-medium text-slate-700">{p.packaging} · </span>}
                          Cód. {p.sku}
                          {p.brand ? ` · ${p.brand}` : ""} · Estoque{" "}
                          <span className={p.stock <= 0 ? "text-red-600" : ""}>{p.stock}</span>
                        </span>
                      </span>
                      <span className="text-right shrink-0">
                        {base < p.listPrice && <span className="block text-xs text-slate-400 line-through">{money(p.listPrice)}</span>}
                        <span className="block text-sm font-semibold text-slate-900">
                          {money(base)}
                          <span className="text-xs font-normal text-slate-500">/{UNIT_LABEL[p.unitType] ?? p.unitType}</span>
                        </span>
                        {packSizeOf(p) > 1 && (
                          <span className="block text-xs text-slate-500">
                            {packUnitLabel(p.masterUnit, p.packaging)} {money(base * packSizeOf(p))}
                          </span>
                        )}
                      </span>
                      {inOrder != null && <span className="text-xs px-2 py-0.5 rounded-full bg-brand-600 text-white shrink-0">{inOrder}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {tab === "itens" &&
        (lines.length === 0 ? (
          <Card>
            <p className="text-sm text-slate-500">
              Nenhum item ainda.{" "}
              <button type="button" onClick={() => setTab("produtos")} className="text-brand-700 font-medium">
                Escolher produtos
              </button>
            </p>
          </Card>
        ) : (
          <ul className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
            {lines.map((line) => {
              const p = productsById.get(line.productId);
              if (!p) {
                return (
                  <li key={line.productId} className="px-4 py-3 flex items-center gap-3 text-sm bg-red-50 border-l-4 border-red-500">
                    <span className="flex-1 text-red-700">⚠ {issueByProduct.get(line.productId)?.name ?? "Produto"} indisponível: remova do pedido</span>
                    <button type="button" onClick={() => removeLine(line.productId)} className="text-slate-500 hover:text-red-600">
                      Remover
                    </button>
                  </li>
                );
              }
              const unit = lineNetPrice(p, line);
              const pct = lineDiscountPercent(p, line);
              const issue = issueByProduct.get(line.productId);
              return (
                <li key={line.productId} className={issue ? "bg-red-50 border-l-4 border-red-500" : ""}>
                  <button type="button" onClick={() => setEditing(p)} className="w-full text-left px-4 py-3 hover:bg-slate-50 flex items-center gap-3">
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-slate-900 truncate">
                        {issue && <span className="text-red-600">⚠ </span>}
                        {p.name}
                      </span>
                      {issue && (
                        <span className="block text-xs text-red-700">
                          {ISSUE_LABEL[issue.code] ?? issue.message}
                          {issue.companyPrice != null && ` · empresa ${money(issue.companyPrice)}`} — toque para corrigir
                        </span>
                      )}
                      <span className="block text-xs text-slate-500">
                        {formatProductQuantity(p, line.quantity)} × {money(unit)}/{UNIT_LABEL[p.unitType] ?? p.unitType}
                        {pct > 0 && <span className="text-green-700"> · −{pct.toString().replace(".", ",")}%</span>}
                        {pct < 0 && <span className="text-amber-700"> · +{(-pct).toString().replace(".", ",")}%</span>}
                      </span>
                    </span>
                    <span className="text-sm font-semibold text-slate-900 shrink-0">{money(lineSubtotal(p, line))}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ))}

      {tab === "totais" && (
        <>
          <Card>
            <dl className="space-y-1.5 text-sm">
              <Row label={`Itens (${lines.length})`} value={money(totals.grossSubtotal)} />
              {totals.sellerDiscount > 0 && <Row label="Desconto do vendedor" value={`− ${money(totals.sellerDiscount)}`} tone="green" />}
              {totals.sellerDiscount < 0 && <Row label="Acréscimo do vendedor" value={`+ ${money(-totals.sellerDiscount)}`} />}
              <Row label="Subtotal" value={money(totals.subtotal)} />
              <Row label="Frete" value={totals.shipping === 0 ? "Grátis" : money(totals.shipping)} />
              <div className="border-t border-slate-200 pt-2 mt-2">
                <Row label="Total" value={money(totals.total)} strong />
              </div>
            </dl>
          </Card>
          <Card title="Resumo">
            <dl className="space-y-1.5 text-sm">
              <Row label="Plano" value={paymentMethod ? `${PAYMENT_METHOD_LABEL[paymentMethod]}${paymentMethod === "credit" ? ` em ${installments}x` : ""}` : "—"} />
              <Row label="Entrega" value={address ? `${address.street}, ${address.number} · ${address.neighborhood}` : "—"} />
              {note.trim() && <Row label="Observação" value={note.trim()} />}
            </dl>
          </Card>
          <p className="text-xs text-slate-500">Valores de itens com peso variável são estimados; o total final pode mudar na separação.</p>
          {errorCount > 0 ? (
            <button type="button" onClick={() => setTab("alertas")} className="w-full mt-2 border border-red-300 text-red-700 bg-red-50 rounded-md py-3 text-sm font-medium">
              {errorCount} {errorCount === 1 ? "pendência" : "pendências"} antes de enviar — ver em Alertas
            </button>
          ) : (
            <button
              type="button"
              onClick={send}
              disabled={busy !== null || products === null || lines.length === 0}
              className="w-full mt-2 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white font-semibold rounded-md py-3"
            >
              {busy === "send" ? "Enviando…" : `Enviar pedido · ${money(totals.total)}`}
            </button>
          )}
        </>
      )}

      {tab === "alertas" &&
        (alerts.length === 0 ? (
          <Card>
            <p className="text-sm text-green-700">Tudo certo: o pedido pode ser enviado.</p>
          </Card>
        ) : (
          <ul className="space-y-2">
            {alerts.map((a, i) => (
              <li
                key={`${a.code}-${a.productId ?? i}`}
                className={`rounded-lg p-3 text-sm border ${
                  a.level === "error"
                    ? "bg-red-50 border-red-200 text-red-800"
                    : a.level === "warning"
                      ? "bg-amber-50 border-amber-200 text-amber-800"
                      : "bg-sky-50 border-sky-200 text-sky-800"
                }`}
              >
                <span className="font-semibold">{a.level === "error" ? "Erro" : a.level === "warning" ? "Atenção" : "Informação"}: </span>
                {a.message}
              </li>
            ))}
          </ul>
        ))}

      {message && (
        <p className={`mt-3 text-sm rounded-md p-2.5 ${message.tone === "ok" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`} role="status">
          {message.text}
        </p>
      )}

      <div className="sticky bottom-[var(--vnav-h,0px)] -mx-4 md:-mx-8 mt-4 bg-white border-t border-slate-200 px-4 md:px-8 py-3 z-20">
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-xs text-slate-500">
              {lines.length} {lines.length === 1 ? "item" : "itens"}
              {errorCount > 0 && <span className="text-red-600"> · {errorCount} {errorCount === 1 ? "pendência" : "pendências"}</span>}
            </p>
            <p className="text-lg font-semibold text-slate-900 whitespace-nowrap">{money(totals.total)}</p>
          </div>
          {tab !== "totais" && (
            <button
              type="button"
              onClick={() => setTab("totais")}
              disabled={lines.length === 0}
              className="shrink-0 border border-brand-600 text-brand-700 disabled:opacity-40 text-sm font-medium px-4 py-2.5 rounded-md"
            >
              Totais e enviar ›
            </button>
          )}
        </div>
      </div>

      {notSent && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-6" onClick={() => setNotSent(null)}>
          <div className="bg-white rounded-xl p-6 max-w-sm w-full" role="alertdialog" aria-label="Pedido não enviado" onClick={(e) => e.stopPropagation()}>
            <p className="text-4xl mb-2 text-center" aria-hidden>
              ⛔
            </p>
            <h3 className="text-lg font-semibold text-slate-900 text-center">Pedido NÃO enviado</h3>
            <p className="text-sm text-slate-600 mt-1 text-center">Está salvo no aparelho{preNumber ? ` (pré-pedido ${preNumber})` : ""}. Corrija e transmita de novo:</p>
            <ul className="mt-3 space-y-1 text-sm text-red-700">
              {(notSent.length ? notSent : [{ code: "NO_PAYMENT", message: "Escolha o plano de pagamento e o endereço de entrega." }]).map((a, i) => (
                <li key={`${a.code}-${i}`}>• {a.message}</li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => {
                const first = notSent[0]?.code ?? "NO_PAYMENT";
                setTab(
                  ["NO_PAYMENT", "NO_ADDRESS", "PAYMENT_METHOD_DISABLED", "PLAN_CHANGE_FORBIDDEN"].includes(first)
                    ? "cabecalho"
                    : first === "NO_ITEMS"
                      ? "produtos"
                      : first.startsWith("RETURN_") || first.startsWith("PRICE") || first.startsWith("INVALID") || first === "OUT_OF_STOCK"
                        ? "itens"
                        : "alertas",
                );
                setNotSent(null);
              }}
              className="mt-5 w-full bg-brand-600 text-white font-medium rounded-md py-2.5"
            >
              Corrigir
            </button>
          </div>
        </div>
      )}

      {editing && (
        <ItemSheet
          product={editing}
          issue={issueByProduct.get(editing.id)}
          line={lines.find((l) => l.productId === editing.id)}
          onClose={() => setEditing(null)}
          onSave={(line) => {
            upsertLine(line);
            setEditing(null);
          }}
          onRemove={() => {
            removeLine(editing.id);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: "green" }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className={strong ? "font-semibold text-slate-900" : "text-slate-600"}>{label}</dt>
      <dd className={`text-right ${strong ? "font-semibold text-slate-900 text-base" : tone === "green" ? "text-green-700" : "text-slate-900"}`}>{value}</dd>
    </div>
  );
}

// Tela do item (abre ao tocar no produto), como no maxPedido: digita a quantidade e o preço unitário. O % acompanha o
// preço (e vice-versa; negativo = acréscimo); o que o vendedor mexeu por último é o que vale. Faixa permitida: desconto e
// acréscimo máximos do produto (ou o padrão da empresa) — protege o markup. O servidor confere de novo.
function ItemSheet({
  product,
  line,
  issue,
  onClose,
  onSave,
  onRemove,
}: {
  product: SalesProduct;
  line?: SalesOrderLine;
  /** Divergência do status de retorno neste item: abre já com o preço atual da empresa e mostra o anterior. */
  issue?: OrderIssue;
  onClose: () => void;
  onSave: (line: SalesOrderLine) => void;
  onRemove: () => void;
}) {
  const { base, min: minPrice, max: maxPrice } = salesPriceRange(product);
  const limits = product.priceLimits;
  const priceChanged = issue?.code === "PRICE_CHANGED";
  const initialPrice = priceChanged ? base : line ? lineNetPrice(product, line) : base;
  const [quantity, setQuantity] = useState(String(line?.quantity ?? 1));
  const [price, setPrice] = useState(initialPrice.toFixed(2).replace(".", ","));
  const [discount, setDiscount] = useState(String(line && !priceChanged ? lineDiscountPercent(product, line) : 0).replace(".", ","));
  const [mode, setMode] = useState<"price" | "pct">(line?.unitPrice != null && !priceChanged ? "price" : "pct");

  // "49,90", "1.234,50" e "49.90" (teclado com ponto) viram número.
  const parse = (v: string) => Number(v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v);
  const qty = Number(quantity.replace(",", "."));
  const typedPrice = parse(price);
  const typedPct = Number(discount.replace(",", ".")) || 0;
  const unit = mode === "price" ? Math.round(typedPrice * 100) / 100 : netUnitPrice(base, typedPct);
  const validQty = Number.isFinite(qty) && qty > 0;
  const validPrice = Number.isFinite(unit) && unit >= 0;
  const aboveTable = validPrice && unit > maxPrice;
  const belowLimit = validPrice && unit < minPrice;
  const canEditPrice = minPrice < base || maxPrice > base;
  const step = (delta: number) => setQuantity(String(Math.max(1, (validQty ? qty : 0) + delta)));
  const pack = packSizeOf(product);
  const packUnit = packUnitLabel(product.masterUnit, product.packaging);

  function changePrice(value: string) {
    setMode("price");
    setPrice(value);
    const n = parse(value);
    if (Number.isFinite(n)) setDiscount(String(discountFromPrice(base, n)).replace(".", ","));
  }

  function changePct(value: string) {
    setMode("pct");
    setDiscount(value);
    const n = Number(value.replace(",", "."));
    if (Number.isFinite(n)) setPrice(netUnitPrice(base, n).toFixed(2).replace(".", ","));
  }

  // Fora da faixa pode salvar: o pedido vai para a autorização do comercial (supervisor/gerente/diretor).
  const canSave = validQty && validPrice;
  function save(e?: React.FormEvent) {
    e?.preventDefault();
    if (!canSave) return;
    onSave(
      mode === "price" && unit !== base
        ? { productId: product.id, quantity: qty, discountPercent: discountFromPrice(base, unit), unitPrice: unit }
        : { productId: product.id, quantity: qty, discountPercent: Math.round(typedPct * 100) / 100 },
    );
  }
  const selectAll = (e: React.FocusEvent<HTMLInputElement>) => e.target.select();

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center" onClick={onClose}>
      <form
        onSubmit={save}
        className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={product.name}
      >
        <h3 className="text-base font-semibold text-slate-900">{product.name}</h3>
        {issue && (
          <p className="text-xs text-red-700 bg-red-50 rounded-md px-2 py-1.5 my-2">
            ⚠ {issue.message}
            {priceChanged && issue.sentPrice != null && ` Preço que estava no pedido: ${money(issue.sentPrice)}. Já preenchido com o preço atual da empresa.`}
          </p>
        )}
        <p className="text-xs text-slate-500 mb-4">
          Cód. {product.sku}
          {product.packaging ? ` · Embalagem ${product.packaging}` : ""} · Tabela {money(base)}/{UNIT_LABEL[product.unitType] ?? product.unitType}
          {base < product.listPrice && <span className="text-green-700"> (promoção, de {money(product.listPrice)})</span>}
        </p>

        <StockBox product={product} want={validQty ? qty * (product.isVariableWeight ? 1 : pack) : 0} pack={pack} packUnit={packUnit} />

        <label className="block text-sm text-slate-600 mb-1" htmlFor="item-qty">
          {pack > 1 ? `Quantidade em ${packUnit} (${pack} ${product.unitType} cada)` : "Quantidade"}
        </label>
        <div className="flex items-center gap-2 mb-4">
          <button type="button" onClick={() => step(-1)} className="w-11 h-11 shrink-0 border border-slate-300 rounded-md text-lg" aria-label="Diminuir">
            −
          </button>
          <input
            id="item-qty"
            inputMode="decimal"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            onFocus={selectAll}
            autoFocus
            className="flex-1 min-w-0 w-full border border-slate-300 rounded-md px-3 py-2.5 text-center text-base"
          />
          <button type="button" onClick={() => step(1)} className="w-11 h-11 shrink-0 border border-slate-300 rounded-md text-lg" aria-label="Aumentar">
            +
          </button>
        </div>

        <div className="grid grid-cols-5 gap-2">
          <div className="col-span-3">
            <label className="block text-sm text-slate-600 mb-1" htmlFor="item-price">
              Preço unitário (R$)
            </label>
            <input
              id="item-price"
              inputMode="decimal"
              value={price}
              onChange={(e) => changePrice(e.target.value)}
              onFocus={selectAll}
              disabled={!canEditPrice}
              className={`w-full border rounded-md px-3 py-2.5 text-base disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed ${aboveTable || belowLimit ? "border-amber-500" : "border-slate-300"}`}
            />
          </div>
          <div className="col-span-2">
            <label className="block text-sm text-slate-600 mb-1" htmlFor="item-pct">
              {typedPct < 0 ? "Acréscimo (−%)" : "Desconto (%)"}
            </label>
            <input
              id="item-pct"
              inputMode="decimal"
              value={discount}
              onChange={(e) => changePct(e.target.value)}
              onFocus={selectAll}
              disabled={!canEditPrice}
              className={`w-full border rounded-md px-3 py-2.5 text-base disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed ${aboveTable || belowLimit ? "border-amber-500" : "border-slate-300"}`}
            />
          </div>
        </div>
        <p className={`text-xs mt-1 ${aboveTable || belowLimit ? "text-amber-700" : "text-slate-500"}`}>
          {!canEditPrice
            ? "🔒 Preço travado na tabela: a faixa de desconto/acréscimo está em 0%. O administrador libera em Configurações → Força de vendas (ou no cadastro do produto)."
            : aboveTable
              ? `⚠ Acréscimo acima do máximo (${limits.maxSurchargePercent}%, máximo ${money(maxPrice)}): o pedido vai para autorização do comercial.`
              : belowLimit
                ? `⚠ Desconto acima do máximo (${limits.maxDiscountPercent}%, mínimo ${money(minPrice)}): o pedido vai para autorização do comercial.`
                : `Faixa permitida: ${money(minPrice)} a ${money(maxPrice)} (desconto até ${limits.maxDiscountPercent}% · acréscimo até ${limits.maxSurchargePercent}%).`}
        </p>

        {validQty && validPrice && (
          <div className="mt-4 bg-slate-50 rounded-md p-3 text-sm flex justify-between">
            <span className="text-slate-600">
              {money(unit)} × {qty}
              {product.isVariableWeight ? ` × ~${product.avgWeight ?? 1}kg` : pack > 1 ? ` ${packUnit} × ${pack} = ${qty * pack} ${product.unitType}` : ""}
            </span>
            <span className="font-semibold text-slate-900">
              {money(lineSubtotal(product, { quantity: qty, discountPercent: 0, unitPrice: unit }))}
            </span>
          </div>
        )}

        <div className="flex gap-2 mt-5">
          {line && (
            <button type="button" onClick={onRemove} className="text-sm text-red-600 px-3 py-2.5 mr-auto">
              Remover
            </button>
          )}
          <button type="button" onClick={onClose} className="text-sm text-slate-600 px-3 py-2.5 ml-auto">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!canSave}
            className="bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-medium px-5 py-2.5 rounded-md"
          >
            {line ? "Atualizar" : "Adicionar"}
          </button>
        </div>
      </form>
    </div>
  );
}

// Campo de estoque na hora de incluir o item: quanto tem (na unidade do produto e, em produto por caixa, quantas caixas),
// quanto sobra depois deste item e quando o número foi atualizado (última sincronização; o app também atualiza sozinho a
// cada pedido enviado). Passar do estoque não bloqueia, mas fica em vermelho para o vendedor conferir com a logística.
function StockBox({ product, want, pack, packUnit }: { product: SalesProduct; want: number; pack: number; packUnit: string }) {
  const { offlineState } = useVendedorChrome();
  const fmt = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");
  const stock = Math.max(0, product.stock);
  const left = stock - want;
  const tone = stock <= 0 || left < 0 ? "red" : want > 0 && left < want ? "amber" : "green";
  const colors = {
    red: "border-red-300 bg-red-50 text-red-800",
    amber: "border-amber-300 bg-amber-50 text-amber-900",
    green: "border-emerald-200 bg-emerald-50 text-emerald-900",
  }[tone];
  const when = offlineState?.lastFullSyncAt
    ? new Date(offlineState.lastFullSyncAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : null;
  return (
    <div className={`border rounded-lg px-3 py-2 mb-4 flex items-center justify-between gap-3 ${colors}`}>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[.05em] opacity-80">Estoque</p>
        <p className="text-base font-extrabold tabular-nums leading-tight">
          {stock <= 0 ? "Sem estoque" : `${fmt(stock)} ${product.unitType}`}
          {stock > 0 && pack > 1 && <span className="text-xs font-semibold"> · {fmt(Math.floor(stock / pack))} {packUnit}</span>}
        </p>
        {when && <p className="text-[11px] opacity-75">atualizado {when}</p>}
      </div>
      {want > 0 && (
        <p className="text-right text-xs font-semibold shrink-0">
          {left < 0 ? (
            <>
              faltam {fmt(-left)} {product.unitType}
              <span className="block font-normal">confira com a logística</span>
            </>
          ) : (
            <>
              sobram {fmt(left)} {product.unitType}
              <span className="block font-normal">depois deste item</span>
            </>
          )}
        </p>
      )}
    </div>
  );
}
