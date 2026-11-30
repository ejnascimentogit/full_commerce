"use client";

import { createContext, useContext } from "react";
import { apiClient, type SalesApi } from "@ecommerce/api-client";

// De onde o Novo pedido busca e envia dados. No painel: direto da API (precisa de conexão). No app do vendedor
// (/vendedor) o VendedorShell troca pela versão sem internet (cópia no aparelho + fila de envio).
const direct: SalesApi = {
  getSalesCustomers: () => apiClient.getSalesCustomers(),
  getSalesCustomerOrders: (id) => apiClient.getSalesCustomerOrders(id),
  getSalesCustomerFinance: (id) => apiClient.getSalesCustomerFinance(id),
  getSalesProducts: () => apiClient.getSalesProducts(),
  getSalesOrders: () => apiClient.getSalesOrders(),
  getSalesAuthorizations: () => apiClient.getSalesAuthorizations(),
  getSalesGoal: () => apiClient.getSalesGoal(),
  getSalesMe: () => apiClient.getSalesMe(),
  getOrderDrafts: () => apiClient.getOrderDrafts(),
  saveOrderDraft: (id, input) => apiClient.saveOrderDraft(id, input),
  deleteOrderDraft: (id) => apiClient.deleteOrderDraft(id),
  getStoreSettings: () => apiClient.getStoreSettings(),
  getRegions: (opts) => apiClient.getRegions(opts),
  createAdminOrder: (input) => apiClient.createAdminOrder(input),
};

const SalesApiContext = createContext<SalesApi>(direct);
export const SalesApiProvider = SalesApiContext.Provider;
export const useSalesApi = () => useContext(SalesApiContext);
