"use client";

import { useEffect, useState } from "react";
import type { Customer, CustomerFinance, DeliveryRegion, Order, StoreSettings } from "@ecommerce/types";
import { daysBetween, RECEIVABLE_SITUATION_LABEL, receivableSituation, todayInSaoPaulo, customerNumber, formatDocument, formatPhone, ORDER_STATUS_LABEL, ORDER_BLOCK_REASON_LABEL, formatItemQuantity, PAYMENT_METHOD_LABEL, customerDisplayName, customerSubtitle, customerPendingFields } from "@ecommerce/api-client";
import { money } from "@/lib/whatsapp";
import { OrderTimeline } from "./OrderTimeline";
import { Card, daysSince, Field, planLabel, shortDate, Tabs } from "./shared";
import { useSalesApi } from "./sales-api-context";

type FichaTab = "cadastro" | "plano" | "endereco" | "financeiro" | "historico";

// Passo 2: conferir o cadastro antes de digitar (igual à ficha do cliente nos apps de força de vendas). Só leitura:
// corrigir cadastro continua sendo em Clientes, por quem tem permissão.
export function FichaCliente({
  customer,
  settings,
  regions,
  onStart,
  onBack,
}: {
  customer: Customer;
  settings: StoreSettings | null;
  regions: DeliveryRegion[];
  /** Recebe o financeiro do cliente (ou null se não deu pra carregar) — o pedido avisa quando vai ficar retido. */
  onStart: (finance: CustomerFinance | null) => void;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<FichaTab>("cadastro");
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);
  const [finance, setFinance] = useState<CustomerFinance | null | undefined>(undefined);
  const [blockedPopup, setBlockedPopup] = useState(false);
  // Cadastro mínimo: se falta dado obrigatório, avisa ao abrir a ficha e não deixa iniciar pedido.
  const pending = customerPendingFields(customer);
  const [pendingPopup, setPendingPopup] = useState(pending.length > 0);
  const api = useSalesApi();

  // Financeiro do cliente: títulos e se está bloqueado (título vencido sem baixa). null = não deu pra carregar.
  useEffect(() => {
    setFinance(undefined);
    api
      .getSalesCustomerFinance(customer.id)
      .then((f) => setFinance(f ?? null))
      .catch(() => setFinance(null));
  }, [customer.id, api]);

  // Iniciar pedido: cliente bloqueado e a empresa não aceita pedido nessa situação -> aviso e não inicia.
  function start() {
    if (pending.length) {
      setPendingPopup(true);
      return;
    }
    if (finance?.summary.blocked && !finance.allowBlockedCustomerOrders) {
      setBlockedPopup(true);
      return;
    }
    onStart(finance ?? null);
  }
  const today = todayInSaoPaulo();

  useEffect(() => {
    setOrders(null);
    api
      .getSalesCustomerOrders(customer.id)
      .then(setOrders)
      .catch(() => setOrders([]));
  }, [customer.id, api]);

  const region = regions.find((r) => r.id === customer.regionId);
  const validOrders = (orders ?? []).filter((o) => o.status !== "CANCELLED");
  const lastOrder = validOrders[0];
  const avgTicket = validOrders.length ? validOrders.reduce((s, o) => s + o.total, 0) / validOrders.length : 0;

  return (
    <div>
      <button type="button" onClick={onBack} className="text-sm text-slate-500 hover:text-slate-800 mb-3">
        ‹ Trocar cliente
      </button>
      <div className="bg-white border border-slate-200 rounded-lg p-4 mb-4">
        {customer.code && <p className="text-xs font-mono text-slate-500">Cliente {customerNumber(customer.code)}</p>}
        <h2 className="text-lg font-semibold text-slate-900">{customerDisplayName(customer)}</h2>
        {customerSubtitle(customer) && <p className="text-sm text-slate-500">{customerSubtitle(customer)}</p>}
        <div className="flex flex-wrap gap-2 mt-2 text-xs">
          <span className={`px-2 py-0.5 rounded-full ${customer.status === "active" ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>
            {customer.status === "active" ? "Ativo" : "Inativo"}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">{planLabel(customer.preferredPaymentMethod)}</span>
          <span className={`px-2 py-0.5 rounded-full ${region ? "bg-slate-100 text-slate-700" : "bg-amber-50 text-amber-700"}`}>
            {region ? `Rota: ${region.name}` : "Sem rota de entrega"}
          </span>
          {finance?.summary.blocked && (
            <span className="px-2 py-0.5 rounded-full bg-red-600 text-white font-medium">Bloqueado: título vencido</span>
          )}
        </div>
      </div>

      <Tabs
        tabs={[
          { id: "cadastro", label: "Cadastro" },
          { id: "plano", label: "Plano de pagamento" },
          { id: "endereco", label: "Endereço de entrega", badge: customer.addresses.length, badgeTone: "neutral" },
          {
            id: "financeiro",
            label: "Financeiro",
            badge: finance?.summary.overdueCount || finance?.summary.openCount || 0,
            badgeTone: finance?.summary.overdueCount ? "error" : "neutral",
          },
          { id: "historico", label: "Pedidos", badge: orders?.length ?? 0, badgeTone: "neutral" },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === "cadastro" && (
        <Card>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={customer.documentType === "cnpj" ? "CNPJ" : "CPF"} value={formatDocument(customer.documentType, customer.document)} />
            <Field label="Razão social" value={customer.businessName} />
            {customer.documentType === "cnpj" && <Field label="Nome fantasia" value={customer.tradeName} />}
            {customer.documentType === "cnpj" && <Field label="Inscrição estadual" value={customer.stateRegistration} />}
            <Field label={customer.documentType === "cnpj" ? "Contato" : "Nome"} value={customer.name} />
            <Field label="E-mail" value={customer.email} />
            <Field label="Telefone" value={customer.phone ? formatPhone(customer.phone) : undefined} />
            <Field label="Código de referência" value={customer.referenceCode} />
            <Field label="Cliente desde" value={shortDate(customer.createdAt)} />
          </dl>
        </Card>
      )}

      {tab === "plano" && (
        <Card>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Plano do cadastro" value={planLabel(customer.preferredPaymentMethod)} />
            <Field
              label="Formas ligadas na loja"
              value={(settings?.enabledPaymentMethods ?? []).map((m) => PAYMENT_METHOD_LABEL[m]).join(", ")}
            />
            <Field label="Parcelamento no cartão" value={settings ? `até ${settings.maxInstallments}x` : undefined} />
            <Field label="Pedido mínimo" value={settings?.minOrderValue ? money(settings.minOrderValue) : "Sem mínimo"} />
            <Field
              label="Frete"
              value={
                settings
                  ? customer.documentType === "cnpj" && settings.freeShippingForCnpj
                    ? "Grátis (CNPJ)"
                    : money(settings.shippingCost)
                  : undefined
              }
            />
          </dl>
          {!customer.preferredPaymentMethod && (
            <p className="text-xs text-amber-700 bg-amber-50 rounded-md p-2 mt-3">
              Cliente sem plano no cadastro: no pedido você escolhe entre as formas ligadas na loja.
            </p>
          )}
        </Card>
      )}

      {tab === "endereco" &&
        (customer.addresses.length === 0 ? (
          <Card>
            <p className="text-sm text-red-700">Cliente sem endereço de entrega. Cadastre em Clientes antes de digitar o pedido.</p>
          </Card>
        ) : (
          customer.addresses.map((a) => (
            <Card key={a.id} title={a.label || (a.isDefault ? "Endereço padrão" : "Endereço")}>
              <p className="text-sm text-slate-900">
                {a.street}, {a.number}
                {a.complement ? ` — ${a.complement}` : ""}
              </p>
              <p className="text-sm text-slate-600">
                {a.neighborhood} · {a.city}/{a.state} · CEP {a.zipCode}
              </p>
              {a.isDefault && <p className="text-xs text-brand-700 mt-1">Padrão para entrega</p>}
            </Card>
          ))
        ))}

      {tab === "financeiro" &&
        (finance === undefined ? (
          <p className="text-sm text-slate-500">Carregando…</p>
        ) : finance === null ? (
          <Card>
            <p className="text-sm text-slate-500">Não deu para carregar o financeiro agora. Sem internet, ele aparece se você já abriu esta ficha com sinal.</p>
          </Card>
        ) : (
          <>
            <div
              className={`rounded-lg p-3 mb-3 text-sm ${
                finance.summary.blocked ? "bg-red-50 border border-red-200 text-red-800" : "bg-green-50 border border-green-200 text-green-800"
              }`}
            >
              {finance.summary.blocked ? (
                <>
                  <p className="font-semibold">Cliente bloqueado</p>
                  <p className="text-xs mt-0.5">
                    {finance.summary.overdueCount} {finance.summary.overdueCount === 1 ? "título vencido" : "títulos vencidos"} sem baixa ·{" "}
                    {money(finance.summary.overdueTotal)} · mais antigo há {finance.summary.maxDaysOverdue}{" "}
                    {finance.summary.maxDaysOverdue === 1 ? "dia" : "dias"}.{" "}
                    {finance.allowBlockedCustomerOrders
                      ? "O pedido pode ser enviado, mas fica aguardando liberação do financeiro."
                      : "Não é possível iniciar pedido: contate o financeiro da empresa."}
                  </p>
                </>
              ) : (
                <p className="font-semibold">Sem pendência financeira vencida</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <Stat label="Em aberto" value={`${money(finance.summary.openTotal)} (${finance.summary.openCount})`} />
              <Stat label="Vencido" value={`${money(finance.summary.overdueTotal)} (${finance.summary.overdueCount})`} />
            </div>
            {finance.receivables.length === 0 ? (
              <Card>
                <p className="text-sm text-slate-500">Nenhum título lançado para este cliente.</p>
              </Card>
            ) : (
              <ul className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                {finance.receivables.map((r) => {
                  const situation = receivableSituation(r, today);
                  return (
                    <li key={r.id} className="px-4 py-3 text-sm">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-medium text-slate-900">{r.documentNumber}</span>
                        <span
                          className={`text-xs px-2 py-0.5 rounded-full ${
                            situation === "pago"
                              ? "bg-green-50 text-green-700"
                              : situation === "vencido"
                                ? "bg-red-50 text-red-700"
                                : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {situation === "vencido"
                            ? `Vencido há ${daysBetween(r.dueDate, today)} ${daysBetween(r.dueDate, today) === 1 ? "dia" : "dias"}`
                            : RECEIVABLE_SITUATION_LABEL[situation]}
                        </span>
                      </div>
                      <dl className="grid grid-cols-3 gap-x-3 gap-y-1 mt-1.5 text-xs">
                        <div>
                          <dt className="text-slate-500">Vencimento</dt>
                          <dd className="text-slate-900">{isoToBr(r.dueDate)}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">Valor</dt>
                          <dd className="text-slate-900">{money(r.amount)}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">Pago</dt>
                          <dd className={r.paid ? "text-green-700 font-medium" : "text-slate-900"}>{r.paid ? "Sim" : "Não"}</dd>
                        </div>
                        {r.paid && (
                          <>
                            <div>
                              <dt className="text-slate-500">Valor pago</dt>
                              <dd className="text-slate-900">{r.paidAmount != null ? money(r.paidAmount) : "—"}</dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">Data pagamento</dt>
                              <dd className="text-slate-900">{r.paidAt ? isoToBr(r.paidAt) : "—"}</dd>
                            </div>
                          </>
                        )}
                      </dl>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ))}

      {tab === "historico" && (
        <>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <Stat label="Pedidos" value={orders ? String(validOrders.length) : "…"} />
            <Stat label="Último pedido" value={lastOrder ? `${daysSince(lastOrder.createdAt)} dias` : "—"} />
            <Stat label="Ticket médio" value={validOrders.length ? money(avgTicket) : "—"} />
          </div>
          {orders === null ? (
            <p className="text-sm text-slate-500">Carregando…</p>
          ) : orders.length === 0 ? (
            <Card>
              <p className="text-sm text-slate-500">Nenhum pedido ainda.</p>
            </Card>
          ) : (
            <ul className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
              {orders.map((o) => {
                const expanded = openOrderId === o.id;
                return (
                  <li key={o.id} className="text-sm">
                    <button
                      type="button"
                      onClick={() => setOpenOrderId(expanded ? null : o.id)}
                      aria-expanded={expanded}
                      className="w-full text-left px-4 py-2.5 flex items-center gap-3"
                    >
                      <span className="font-medium text-slate-900 w-24 shrink-0">{o.orderNumber}</span>
                      <span className="text-slate-500 flex-1 min-w-0">
                        {shortDate(o.createdAt)} · {o.items.length} {o.items.length === 1 ? "item" : "itens"}
                        {o.origin === "painel" && o.sellerName ? ` · ${o.sellerName}` : ""}
                        <span className="block text-xs text-brand-700">{expanded ? "▾ ocultar" : "▸ ver itens e linha do tempo"}</span>
                      </span>
                      <span className="text-right shrink-0">
                        <span className="block text-slate-900">{money(o.total)}</span>
                        <span className={`inline-block text-[11px] px-2 py-0.5 rounded-full mt-0.5 ${o.status === "BLOCKED" ? "bg-red-600 text-white" : "bg-brand-50 text-brand-700"}`}>
                          {ORDER_STATUS_LABEL[o.status]}
                        </span>
                      </span>
                    </button>
                    {expanded && (
                      <div className="px-4 pb-3 space-y-3">
                        {o.status === "BLOCKED" && (
                          <p className="text-xs bg-red-50 text-red-800 rounded-md px-2 py-1.5">
                            Bloqueado: {(o.blockReasons ?? []).map((r) => ORDER_BLOCK_REASON_LABEL[r]).join(", ") || "em análise"}
                            {o.financialNote ? ` · Observação do financeiro: ${o.financialNote}` : ""}
                          </p>
                        )}
                        <ul className="text-xs text-slate-600 space-y-0.5">
                          {o.items.map((i) => (
                            <li key={i.productId} className="flex justify-between gap-2">
                              <span className="truncate">
                                {i.name} · {formatItemQuantity(i)}
                              </span>
                              <span className="shrink-0">{money(i.finalSubtotal ?? i.estimatedSubtotal)}</span>
                            </li>
                          ))}
                        </ul>
                        <OrderTimeline order={o} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <div className="sticky bottom-[var(--vnav-h,0px)] -mx-4 md:-mx-8 mt-4 bg-white border-t border-slate-200 px-4 md:px-8 py-3 flex justify-end z-20">
        <button
          type="button"
          onClick={start}
          disabled={customer.status !== "active"}
          className={`w-full sm:w-auto disabled:opacity-50 font-medium px-6 py-2.5 rounded-md ${
            pending.length ? "bg-amber-100 text-amber-900 border border-amber-300" : "bg-brand-600 hover:bg-brand-700 text-white"
          }`}
        >
          {pending.length ? `⚠ Cadastro incompleto (${pending.length})` : "Iniciar pedido"}
        </button>
      </div>

      {pendingPopup && pending.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-6" onClick={() => setPendingPopup(false)}>
          <div className="bg-white rounded-xl p-6 max-w-sm w-full" role="alertdialog" aria-label="Cadastro incompleto" onClick={(e) => e.stopPropagation()}>
            <p className="text-4xl mb-2 text-center" aria-hidden>
              📝
            </p>
            <h3 className="text-lg font-semibold text-slate-900 text-center">Cadastro incompleto</h3>
            <p className="text-sm text-slate-600 mt-2 text-center">O pedido não será iniciado até completar o cadastro. Está faltando:</p>
            <ul className="mt-3 space-y-1 text-sm text-red-700">
              {pending.map((p) => (
                <li key={p}>• {p}</li>
              ))}
            </ul>
            <p className="text-xs text-slate-500 mt-3">Corrija em Clientes → Editar (painel) ou peça ao administrativo. Depois toque em Sincronizar.</p>
            <button type="button" onClick={() => setPendingPopup(false)} className="mt-5 w-full bg-brand-600 text-white font-medium rounded-md py-2.5">
              Entendi
            </button>
          </div>
        </div>
      )}

      {blockedPopup && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-6" onClick={() => setBlockedPopup(false)}>
          <div className="bg-white rounded-xl p-6 max-w-sm w-full text-center" role="alertdialog" aria-label="Cliente bloqueado" onClick={(e) => e.stopPropagation()}>
            <p className="text-4xl mb-2" aria-hidden>
              🔒
            </p>
            <h3 className="text-lg font-semibold text-slate-900">Cliente bloqueado</h3>
            <p className="text-sm text-slate-600 mt-2">Favor contatar o financeiro da empresa.</p>
            {finance && (
              <p className="text-xs text-slate-500 mt-2">
                {finance.summary.overdueCount} {finance.summary.overdueCount === 1 ? "título vencido" : "títulos vencidos"} ·{" "}
                {money(finance.summary.overdueTotal)}
              </p>
            )}
            <button
              type="button"
              onClick={() => {
                setBlockedPopup(false);
                setTab("financeiro");
              }}
              className="mt-5 w-full bg-brand-600 text-white font-medium rounded-md py-2.5"
            >
              Ok, ver títulos
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function isoToBr(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-sm font-semibold text-slate-900">{value}</p>
    </div>
  );
}
