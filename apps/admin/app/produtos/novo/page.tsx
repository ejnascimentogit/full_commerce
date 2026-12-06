"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiClient } from "@ecommerce/api-client";
import type { Category, Vendor } from "@ecommerce/types";
import { AdminShell } from "@/components/AdminShell";
import { ProductForm } from "@/components/ProductForm";
import { useAdminAuth } from "@/lib/admin-auth-context";

export default function NovoProdutoPage() {
  const { user } = useAdminAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  function load() {
    setStatus("loading");
    Promise.all([apiClient.getCategories(), apiClient.getVendors()])
      .then(([cats, vends]) => {
        setCategories(cats);
        setVendors(vends);
        setStatus("ready");
      })
      .catch(() => setStatus("error"));
  }

  useEffect(load, []);

  // O produto precisa de um departamento (categoria) e de um fornecedor. O fornecedor logado (vendorAdmin) já é o próprio fornecedor.
  const needsVendor = user?.role !== "vendorAdmin";
  const missingCategories = categories.length === 0;
  const missingVendors = needsVendor && vendors.length === 0;

  return (
    <AdminShell>
      <h1 className="text-2xl font-bold text-slate-900 mb-6">Novo produto</h1>
      {status === "loading" && <p className="text-sm text-slate-500">Carregando…</p>}
      {status === "error" && (
        <p className="text-sm text-slate-600">
          Não foi possível carregar os dados.{" "}
          <button type="button" onClick={load} className="text-brand-600 underline">
            Tentar novamente
          </button>
        </p>
      )}
      {status === "ready" && (missingCategories || missingVendors) && (
        <div className="max-w-xl rounded-lg border border-amber-200 bg-amber-50 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-amber-900">Falta cadastrar o básico antes do primeiro produto</h2>
          <ul className="text-sm text-amber-900 space-y-2 list-disc pl-5">
            {missingCategories && (
              <li>
                <strong>Departamento (categoria)</strong>: onde o produto aparece na loja, por exemplo "Óculos de grau".{" "}
                <Link href="/departamentos" className="font-semibold underline">
                  Cadastrar departamento
                </Link>
              </li>
            )}
            {missingVendors && (
              <li>
                <strong>Fornecedor</strong>: quem vende o produto. Se a própria loja vende, cadastre a loja como fornecedor.{" "}
                <Link href="/fornecedores" className="font-semibold underline">
                  Cadastrar fornecedor
                </Link>
              </li>
            )}
          </ul>
          <p className="text-xs text-amber-800">Depois de cadastrar, volte em Produtos → Novo produto.</p>
        </div>
      )}
      {status === "ready" && !missingCategories && !missingVendors && <ProductForm categories={categories} vendors={vendors} />}
    </AdminShell>
  );
}
