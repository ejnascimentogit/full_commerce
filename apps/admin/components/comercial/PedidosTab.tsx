"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { apiClient, customerNumber, ORDER_STATUS_FLOW, ORDER_STATUS_LABEL, userCan, customerDisplayName } from "@ecommerce/api-client";
import type { Customer, Order, OrderStatus } from "@ecommerce/types";
import { WhatsappButton, WhatsappPanel } from "@/components/WhatsappMessage";
import { money, productList } from "@/lib/whatsapp";
import { useAdminAuth } from "@/lib/admin-auth-context";

export function PedidosTab() {
  const { user } = useAdminAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [customersById, setCustomersById] = useState<Record<string, Customer>>({});
  const [whatsappOpenId, setWhatsappOpenId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "">("");

  useEffect(() => {
    if (!user) return;
    const vendorId = user.role === "vendorAdmin" ? user.vendorId : undefined;
    apiClient.getAdminOrders({ vendorId, status: statusFilter || undefined }).then(setOrders);
  }, [user, statusFilter]);

  useEffect(() => {
    if (!user) return;
    apiClient.getAdminCustomers().then((customers) => {
      setCustomersById(Object.fromEntries(customers.map((c) => [c.id, c])));
    });
  }, [user]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <p className="text-sm text-slate-500">Pedidos feitos pelos clientes na loja e digitados pelos vendedores.</p>
        <div className="flex items-center gap-2">
        {userCan(user, "pedidos.criar") && (
          <>
            <Link
              href="/vendedor/pedidos"
              title="Versão enxuta para o celular do vendedor. Abra no celular e toque em Instalar."
              className="border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium px-3 py-2 rounded-md"
            >
              📱 App do vendedor
            </Link>
            <Link href="/comercial/vendas/novo-pedido" className="bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium px-4 py-2 rounded-md">
              + Novo pedido
            </Link>
          </>
        )}
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as OrderStatus | "")}
          className="border border-slate-300 rounded-md px-3 py-2 text-sm"
        >
          <option value="">Todos os status</option>
          {ORDER_STATUS_FLOW.map((s) => (
            <option key={s} value={s}>
              {ORDER_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
            <tr>
              <th className="text-left px-4 py-2.5">Pedido</th>
              <th className="text-left px-4 py-2.5">Código</th>
              <th className="text-left px-4 py-2.5">Cliente</th>
              <th className="text-left px-4 py-2.5">Data</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-right px-4 py-2.5">Total</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {orders.map((order) => {
              const customer = customersById[order.customerId];
              return (
              <Fragment key={order.id}>
              <tr>
                <td className="px-4 py-2.5 font-medium text-slate-900">
                  {order.orderNumber}
                  {order.origin === "painel" && (
                    <span className="block text-xs font-normal text-slate-400">Vendedor: {order.sellerName ?? "painel"}</span>
                  )}
                  {order.financialHold && (
                    <span className="inline-block mt-0.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                      Aguardando financeiro
                    </span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-slate-500 font-mono text-xs">{customerNumber(customer?.code)}</td>
                <td className="px-4 py-2.5 text-slate-700">
                  {customer ? customerDisplayName(customer) : "—"}
                  {customer?.businessName && <span className="block text-xs text-slate-400">{customer.businessName}</span>}
                </td>
                <td className="px-4 py-2.5 text-slate-500">{new Date(order.createdAt).toLocaleDateString("pt-BR")}</td>
                <td className="px-4 py-2.5">
                  <span className="text-xs px-2 py-0.5 rounded-full bg-brand-50 text-brand-700">{ORDER_STATUS_LABEL[order.status]}</span>
                </td>
                <td className="px-4 py-2.5 text-right">
                  R$ {order.total.toFixed(2).replace(".", ",")}
                  <WhatsappButton open={whatsappOpenId === order.id} onClick={() => setWhatsappOpenId(whatsappOpenId === order.id ? null : order.id)} />
                </td>
                <td className="px-4 py-2.5 text-right">
                  <Link href={`/pedidos/${order.id}`} className="text-brand-600 hover:underline">
                    Ver
                  </Link>
                </td>
              </tr>
              {whatsappOpenId === order.id && (
                <tr>
                  <td colSpan={7} className="px-4 pb-4 bg-white">
                    <WhatsappPanel
                      kind="pedidos"
                      customer={customer}
                      vars={{ numero: String(order.orderNumber), status: ORDER_STATUS_LABEL[order.status], valor: money(order.total), produtos: productList(order.items) }}
                      onClose={() => setWhatsappOpenId(null)}
                    />
                  </td>
                </tr>
              )}
              </Fragment>
              );
            })}
          </tbody>
        </table>
        {orders.length === 0 && <p className="text-sm text-slate-500 p-6 text-center">Nenhum pedido encontrado.</p>}
      </div>
    </>
  );
}
