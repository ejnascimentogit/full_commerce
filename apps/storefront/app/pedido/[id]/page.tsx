"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { formatItemQuantity, apiClient, CUSTOMER_ORDER_STATUS_LABEL, customerOrderStatusLabel, PAYMENT_METHOD_LABEL } from "@ecommerce/api-client";
import type { OrderStatus } from "@ecommerce/types";

// Acompanhamento do cliente: do pedido confirmado à entrega. Bloqueado aparece como "em análise" (ou "aguardando
// pagamento"), sem expor o motivo interno.
const CUSTOMER_STEPS: OrderStatus[] = ["RELEASED", "ASSEMBLED", "INVOICED", "OUT_FOR_DELIVERY", "DELIVERED"];
import type { Category, Order } from "@ecommerce/types";
import { Header } from "@/components/Header";
import { RegionBar } from "@/components/RegionBar";

export default function PedidoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [order, setOrder] = useState<Order | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);

  useEffect(() => {
    apiClient.getOrder(id).then(setOrder);
  }, [id]);

  useEffect(() => {
    apiClient.getCategories().then(setCategories);
  }, []);

  if (!order) {
    return (
      <>
        <RegionBar />
        <Header categories={categories} />
        <div className="mx-auto max-w-3xl px-4 py-16 text-center text-slate-500">Carregando pedido...</div>
      </>
    );
  }

  const currentStepIndex = CUSTOMER_STEPS.indexOf(order.status);
  const isTerminalIssue = order.status === "CANCELLED";

  return (
    <>
      <RegionBar />
      <Header categories={categories} />

      <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Pedido {order.orderNumber}</h1>
          <p className="text-sm text-slate-500">Feito em {new Date(order.createdAt).toLocaleDateString("pt-BR")}</p>
        </div>
        <div className="flex items-center gap-4">
          <Link href="/conta/pedidos" className="text-sm text-brand-600 hover:underline">
            Meus pedidos
          </Link>
          <Link href="/catalogo" className="text-sm text-brand-600 hover:underline">
            ← Voltar para a loja
          </Link>
        </div>
      </div>

      {!isTerminalIssue && (
        <section className="bg-white border border-slate-200 rounded-lg p-5 mb-4">
          <h2 className="font-semibold text-slate-900 mb-4">Acompanhamento</h2>
          {order.status === "BLOCKED" && (
            <p className="text-sm bg-amber-50 text-amber-800 rounded-md px-3 py-2 mb-4">
              {customerOrderStatusLabel(order) === "Aguardando pagamento"
                ? "Aguardando a confirmação do pagamento. Assim que confirmado, o pedido segue para separação."
                : "Pedido em análise pela loja. Você será avisado quando ele for confirmado."}
            </p>
          )}
          <ol className="space-y-4">
            {CUSTOMER_STEPS.map((status, i) => {
              const done = i <= currentStepIndex;
              return (
                <li key={status} className="flex items-center gap-3">
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${done ? "bg-brand-600 text-white" : "bg-slate-200 text-slate-400"}`}
                  >
                    {done ? "✓" : i + 1}
                  </span>
                  <span className={done ? "text-slate-900 font-medium" : "text-slate-400"}>
                    {CUSTOMER_ORDER_STATUS_LABEL[status]}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {isTerminalIssue && (
        <section className="bg-red-50 border border-red-200 rounded-lg p-5 mb-4 text-red-700 font-medium">
          Pedido {CUSTOMER_ORDER_STATUS_LABEL[order.status].toLowerCase()}
        </section>
      )}

      <section className="bg-white border border-slate-200 rounded-lg p-5 mb-4">
        <h2 className="font-semibold text-slate-900 mb-3">Itens do pedido</h2>
        <div className="divide-y divide-slate-100">
          {order.items.map((item, i) => {
            const delta = item.finalSubtotal != null ? Math.round((item.finalSubtotal - item.estimatedSubtotal) * 100) / 100 : 0;
            const currentTotal = item.finalSubtotal ?? item.estimatedSubtotal;
            return (
              <div key={item.productId} className="py-2.5 flex justify-between items-center text-sm gap-3">
                <span className="w-6 shrink-0 text-slate-400 font-mono text-xs">{i + 1}.</span>
                <div className="flex-1">
                  <p className="text-slate-900">{item.name}</p>
                  <p className="text-slate-500">
                    {(currentTotal / item.unitPrice).toFixed(item.unitType === "kg" ? 3 : 0)} {item.unitType} × R${" "}
                    {item.unitPrice.toFixed(2).replace(".", ",")}/{item.unitType}
                      {(item.packSize ?? 1) > 1 && <span className="ml-1">· pedido: {formatItemQuantity(item)}</span>}
                  </p>
                  {delta !== 0 && (
                    <p className={`text-xs font-medium mt-0.5 ${delta > 0 ? "text-green-600" : "text-amber-600"}`}>
                      {delta > 0 ? "▲" : "▼"} Ajustado na separação — {delta > 0 ? "+" : ""}R$ {delta.toFixed(2).replace(".", ",")} em
                      relação ao pedido original
                    </p>
                  )}
                </div>
                <p className="font-medium text-slate-900">
                  R$ {(item.finalSubtotal ?? item.estimatedSubtotal).toFixed(2).replace(".", ",")}
                </p>
              </div>
            );
          })}
        </div>
        <div className="mt-3 pt-3 border-t border-slate-200 text-sm space-y-1">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span>
            <span>R$ {order.subtotal.toFixed(2).replace(".", ",")}</span>
          </div>
          {order.discount > 0 && (
            <div className="flex justify-between text-green-600">
              <span>Desconto</span>
              <span>− R$ {order.discount.toFixed(2).replace(".", ",")}</span>
            </div>
          )}
          <div className="flex justify-between text-slate-600">
            <span>Frete</span>
            <span className={order.shipping === 0 ? "text-green-600 font-medium" : ""}>
              {order.shipping === 0 ? "Grátis" : `R$ ${order.shipping.toFixed(2).replace(".", ",")}`}
            </span>
          </div>
          <div className="flex justify-between font-bold text-slate-900 text-base">
            <span>Total</span>
            <span>R$ {order.total.toFixed(2).replace(".", ",")}</span>
          </div>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-lg p-5 grid sm:grid-cols-2 gap-4 text-sm">
        <div>
          <h3 className="font-semibold text-slate-900 mb-1">Entrega</h3>
          <p className="text-slate-600">
            {order.shippingAddress.street}, {order.shippingAddress.number} — {order.shippingAddress.neighborhood},{" "}
            {order.shippingAddress.city}/{order.shippingAddress.state}
          </p>
        </div>
        <div>
          <h3 className="font-semibold text-slate-900 mb-1">Pagamento</h3>
          <p className="text-slate-600">
            {PAYMENT_METHOD_LABEL[order.paymentMethod]}
            {order.paymentMethod === "credit" && order.installments
              ? ` — ${order.installments}x de R$ ${(order.total / order.installments).toFixed(2).replace(".", ",")}${order.installments === 1 ? " à vista" : " sem juros"}`
              : ""}
          </p>
        </div>
      </section>
      </div>
    </>
  );
}
