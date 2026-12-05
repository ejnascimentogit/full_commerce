"use client";

import { useEffect, useState } from "react";
import {
  apiClient,
  cleanCompanyName,
  customerNumber,
  findByDocument,
  formatCep,
  formatDocument,
  formatPhone,
  isValidDocument,
  lookupCep,
  lookupCnpj,
  onlyDigits,
  PAYMENT_METHOD_LABEL,
  PAYMENT_METHOD_ORDER,
  userCan,
  customerDisplayName,
  customerPendingFields,
} from "@ecommerce/api-client";
import type {
  AdminUser,
  Customer,
  DeliveryRegion,
  DocumentType,
  SalesPerson,
} from "@ecommerce/types";
import { SalesRepField } from "@/components/SalesRepField";
import { AdminShell } from "@/components/AdminShell";
import { useAdminAuth } from "@/lib/admin-auth-context";
import { useRouter } from "next/navigation";

export default function ClientesPage() {
  const { user } = useAdminAuth();
  const router = useRouter();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [regions, setRegions] = useState<DeliveryRegion[]>([]);
  const [staff, setStaff] = useState<AdminUser[]>([]);
  const [salesTeam, setSalesTeam] = useState<SalesPerson[]>([]);
  const [search, setSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("");
  const [editing, setEditing] = useState<Customer | null>(null);
  const [creating, setCreating] = useState(false);
  const canEdit = userCan(user, "clientes.editar");

  useEffect(() => {
    if (user && !userCan(user, "clientes.ver")) router.replace("/");
  }, [user, router]);

  function refresh() {
    apiClient.getAdminCustomers().then(setCustomers);
  }

  useEffect(() => {
    refresh();
    apiClient.getRegions({ includeInactive: true }).then(setRegions);
    apiClient.getTeamMembers().then(setStaff);
    apiClient
      .getSalesTeam()
      .then(setSalesTeam)
      .catch(() => setSalesTeam([]));
  }, []);

  if (!userCan(user, "clientes.ver")) return null;

  const term = search.trim().toLowerCase();
  const filtered = customers.filter((c) => {
    const matchesTerm =
      !term ||
      c.name.toLowerCase().includes(term) ||
      (c.tradeName ?? "").toLowerCase().includes(term) ||
      (c.businessName ?? "").toLowerCase().includes(term) ||
      c.email.toLowerCase().includes(term) ||
      c.document.toLowerCase().includes(term) ||
      (c.code ?? "").toLowerCase().includes(term) ||
      (c.referenceCode ?? "").toLowerCase().includes(term);
    const matchesPayment =
      !paymentFilter || c.preferredPaymentMethod === paymentFilter;
    return matchesTerm && matchesPayment;
  });

  return (
    <AdminShell>
      <div className="flex items-center justify-between mb-6 gap-3">
        <h1 className="text-2xl font-bold text-slate-900">Clientes</h1>
        <div className="flex items-center gap-2">
          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="border border-slate-300 rounded-md px-3 py-2 text-sm"
          >
            <option value="">Toda condição de pagamento</option>
            {PAYMENT_METHOD_ORDER.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABEL[m]}
              </option>
            ))}
          </select>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, e-mail, documento ou código..."
            className="border border-slate-300 rounded-md px-3 py-2 text-sm w-80"
          />
          {canEdit && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="bg-brand-600 text-white font-semibold rounded-md px-4 py-2 text-sm hover:bg-brand-700 whitespace-nowrap"
            >
              + Novo cliente
            </button>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
            <tr>
              <th className="text-left px-4 py-2.5">Código</th>
              <th className="text-left px-4 py-2.5">Razão social</th>
              <th className="text-left px-4 py-2.5">Fantasia</th>
              <th className="text-left px-4 py-2.5">Contato</th>
              <th className="text-left px-4 py-2.5">E-mail</th>
              <th className="text-left px-4 py-2.5">Telefone</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-left px-4 py-2.5"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-2.5 font-mono text-xs text-slate-500">
                  {customerNumber(c.code)}
                </td>
                <td className="px-4 py-2.5 text-slate-700">
                  {c.businessName || "—"}
                </td>
                <td className="px-4 py-2.5 text-slate-700">
                  {c.tradeName || "—"}
                </td>
                <td className="px-4 py-2.5 font-medium text-slate-900">
                  {c.name}
                </td>
                <td className="px-4 py-2.5 text-slate-500">{c.email}</td>
                <td className="px-4 py-2.5 text-slate-500">
                  {formatPhone(c.phone)}
                </td>
                <td className="px-4 py-2.5">
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full ${c.status === "active" ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-500"}`}
                  >
                    {c.status === "active" ? "Ativo" : "Inativo"}
                  </span>
                </td>
                <td className="px-4 py-2.5">
                  {/* Sem "Editar clientes" no perfil: só consulta (abre o cadastro bloqueado, sem Salvar). */}
                  <button
                    type="button"
                    onClick={() => setEditing(c)}
                    className="text-brand-600 hover:underline text-xs font-medium"
                  >
                    {canEdit ? "Editar" : "Ver"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <p className="text-sm text-slate-500 p-6 text-center">
            Nenhum cliente encontrado.
          </p>
        )}
      </div>

      {creating && (
        <NewCustomerModal
          staff={staff}
          salesTeam={salesTeam}
          customers={customers}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            refresh();
          }}
        />
      )}

      {editing && (
        <EditCustomerModal
          customer={editing}
          readOnly={!canEdit}
          staff={staff}
          salesTeam={salesTeam}
          regions={regions}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
    </AdminShell>
  );
}

function EditCustomerModal({
  customer,
  readOnly = false,
  regions,
  staff,
  salesTeam,
  onClose,
  onSaved,
}: {
  customer: Customer;
  readOnly?: boolean;
  regions: DeliveryRegion[];
  staff: AdminUser[];
  salesTeam: SalesPerson[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(customer.name);
  const [businessName, setBusinessName] = useState(customer.businessName ?? "");
  const [tradeName, setTradeName] = useState(customer.tradeName ?? "");
  const [stateRegistration, setStateRegistration] = useState(
    customer.stateRegistration ?? "",
  );
  const [email, setEmail] = useState(customer.email);
  // Tipo editável: um cliente cadastrado como pessoa física pode virar jurídica (aí aparecem razão social, fantasia e IE).
  const [docType, setDocType] = useState<DocumentType>(customer.documentType);
  const [document, setDocument] = useState(
    formatDocument(customer.documentType, customer.document),
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [phone, setPhone] = useState(formatPhone(customer.phone));
  const [regionId, setRegionId] = useState(customer.regionId ?? "");
  const [referenceCode, setReferenceCode] = useState(
    customer.referenceCode ?? "",
  );
  const [preferredPaymentMethod, setPreferredPaymentMethod] = useState(
    customer.preferredPaymentMethod ?? "",
  );
  const [status, setStatus] = useState(customer.status);
  const [saving, setSaving] = useState(false);
  const [assignedStaffId, setAssignedStaffId] = useState(
    customer.assignedStaffId ?? "",
  );
  const [salesRepId, setSalesRepId] = useState(customer.salesRepId ?? "");
  // Com a Área de vendas cadastrada, o cliente é ligado ao vendedor de lá; sem ela, segue o login da Equipe (antigo).
  const useSalesArea = salesTeam.some((p) => p.role === "vendedor");

  const staffOptions = staff.some((m) => m.id === customer.assignedStaffId)
    ? staff
    : customer.assignedStaffId
      ? [
          ...staff,
          {
            id: customer.assignedStaffId,
            name: "(pessoa removida da equipe)",
          } as AdminUser,
        ]
      : staff;

  // Endereço de entrega (o padrão) e endereço comercial (o próximo "outro" que
  // achar) são os dois editáveis aqui — escritório e CD/depósito costumam ser
  // lugares diferentes, então o cliente pode precisar dos dois. Se sobrar mais
  // de um endereço extra além desse, os demais só aparecem em modo leitura.
  const defaultAddress =
    customer.addresses.find((a) => a.isDefault) ?? customer.addresses[0];
  const otherAddresses = customer.addresses.filter(
    (a) => a.id !== defaultAddress?.id,
  );
  const businessAddressRecord = otherAddresses[0];
  const extraAddresses = otherAddresses.slice(1);
  const [addrStreet, setAddrStreet] = useState(defaultAddress?.street ?? "");
  const [addrNumber, setAddrNumber] = useState(defaultAddress?.number ?? "");
  const [addrComplement, setAddrComplement] = useState(
    defaultAddress?.complement ?? "",
  );
  const [addrNeighborhood, setAddrNeighborhood] = useState(
    defaultAddress?.neighborhood ?? "",
  );
  const [addrCity, setAddrCity] = useState(defaultAddress?.city ?? "");
  const [addrState, setAddrState] = useState(defaultAddress?.state ?? "");
  const [addrZip, setAddrZip] = useState(defaultAddress?.zipCode ?? "");
  const [bizStreet, setBizStreet] = useState(
    businessAddressRecord?.street ?? "",
  );
  const [bizNumber, setBizNumber] = useState(
    businessAddressRecord?.number ?? "",
  );
  const [bizComplement, setBizComplement] = useState(
    businessAddressRecord?.complement ?? "",
  );
  const [bizNeighborhood, setBizNeighborhood] = useState(
    businessAddressRecord?.neighborhood ?? "",
  );
  const [bizCity, setBizCity] = useState(businessAddressRecord?.city ?? "");
  const [bizState, setBizState] = useState(businessAddressRecord?.state ?? "");
  const [bizZip, setBizZip] = useState(businessAddressRecord?.zipCode ?? "");

  async function handleSave() {
    setSaveError(null);
    // Cadastro mínimo obrigatório (o mesmo que o app do vendedor exige para iniciar pedido).
    const pendingFields = customerPendingFields({
      documentType: docType,
      document,
      name,
      businessName,
      phone,
      preferredPaymentMethod: (preferredPaymentMethod || undefined) as Customer["preferredPaymentMethod"],
      addresses: [{ street: addrStreet, number: addrNumber, neighborhood: addrNeighborhood, city: addrCity, state: addrState, zipCode: addrZip, isDefault: true }],
    });
    if (pendingFields.length) {
      setSaveError(`Preencha os dados obrigatórios: ${pendingFields.join("; ")}.`);
      return;
    }
    if (
      (docType !== customer.documentType ||
        onlyDigits(document) !== onlyDigits(customer.document)) &&
      !isValidDocument(docType, document)
    ) {
      setSaveError(`${docType.toUpperCase()} inválido.`);
      return;
    }
    setSaving(true);
    try {
      await saveAll();
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setSaveError(
        {
          INVALID_DOCUMENT: `${docType.toUpperCase()} inválido.`,
          DOCUMENT_IN_USE: `Este ${docType.toUpperCase()} já está em outro cliente.`,
          EMAIL_IN_USE: "Este e-mail já é usado por outra conta.",
          INVALID_EMAIL: "E-mail inválido.",
          CUSTOMER_INCOMPLETE: "Faltam dados obrigatórios do cadastro.",
        }[code] ?? "Não foi possível salvar. Tente de novo.",
      );
      setSaving(false);
      return;
    }
    setSaving(false);
    onSaved();
  }

  async function saveAll() {
    const addressPayload = {
      street: addrStreet,
      number: addrNumber,
      complement: addrComplement || undefined,
      neighborhood: addrNeighborhood,
      city: addrCity,
      state: addrState,
      zipCode: addrZip,
      isDefault: true,
      label: defaultAddress?.label ?? "Entrega",
    };
    // Sequencial, não Promise.all: o mock local lê o "banco" inteiro, muda e regrava
    // a cada chamada — três gravações concorrentes fazem a última sobrescrever as
    // outras. Um de cada vez evita essa corrida (no backend real isso não seria
    // problema, mas mantemos igual pra não depender do modo de execução).
    // Endereço antes do cadastro: o servidor confere o endereço de entrega completo ao salvar o cliente.
    if (defaultAddress) {
      await apiClient.updateCustomerAddress(defaultAddress.id, addressPayload);
    } else {
      await apiClient.createCustomerAddress(customer.id, addressPayload);
    }
    await apiClient.updateCustomer(customer.id, {
      name,
      businessName: businessName || "",
      tradeName,
      stateRegistration,
      document,
      documentType: docType,
      email,
      phone,
      regionId: regionId || undefined,
      referenceCode: referenceCode || undefined,
      preferredPaymentMethod: (preferredPaymentMethod ||
        undefined) as Customer["preferredPaymentMethod"],
      status,
      ...(useSalesArea
        ? { salesRepId }
        : { assignedStaffId: assignedStaffId || undefined }),
    });
    // Comercial é opcional — só cria endereço novo se o admin realmente preencheu algo.
    if (businessAddressRecord || bizStreet.trim()) {
      const bizPayload = {
        street: bizStreet,
        number: bizNumber,
        complement: bizComplement || undefined,
        neighborhood: bizNeighborhood,
        city: bizCity,
        state: bizState,
        zipCode: bizZip,
        isDefault: false,
        label: businessAddressRecord?.label ?? "Comercial",
      };
      if (businessAddressRecord) {
        await apiClient.updateCustomerAddress(
          businessAddressRecord.id,
          bizPayload,
        );
      } else {
        await apiClient.createCustomerAddress(customer.id, bizPayload);
      }
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-3xl p-6 max-h-[90vh] overflow-y-auto">
        <h2 className="font-semibold text-slate-900 mb-4">
          {readOnly ? "Cliente" : "Editar cliente"}
        </h2>
        {readOnly && (
          <p className="text-xs text-slate-500 -mt-3 mb-3">
            Só consulta: seu perfil não tem “Editar clientes”.
          </p>
        )}
        <fieldset disabled={readOnly} className="min-w-0 disabled:opacity-90">
          <div className="bg-slate-50 border border-slate-200 rounded-md p-3 mb-4 text-sm space-y-2">
            <div className="flex justify-between gap-3">
              <span className="text-slate-500">Cadastrado em</span>
              <span className="text-slate-900">
                {formatDateTime(customer.createdAt)}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500">Cadastrado por</span>
              <span className="text-slate-900 text-right">
                {registeredBy(customer)}
              </span>
            </div>
            {extraAddresses.length > 0 && (
              <div>
                <span className="text-slate-500 block mb-1">
                  Outro{extraAddresses.length > 1 ? "s" : ""} endereço
                  {extraAddresses.length > 1 ? "s" : ""}
                </span>
                <ul className="space-y-1">
                  {extraAddresses.map((a) => (
                    <li key={a.id} className="text-slate-900 text-xs">
                      {a.label && (
                        <span className="text-slate-500 font-medium">
                          {a.label}:{" "}
                        </span>
                      )}
                      {a.street}, {a.number}
                      {a.complement && ` - ${a.complement}`} — {a.neighborhood},{" "}
                      {a.city}/{a.state} — {a.zipCode}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Dados do cliente (identificação): primeiro, antes dos endereços. */}
          <div className="border border-slate-200 rounded-md p-3 mb-4">
            <p className="text-sm font-medium text-slate-700">
              Dados do cliente
            </p>
          <p className="text-xs text-slate-500 mb-3">
            Obrigatórios para vender: documento, razão social (empresa), contato/nome, telefone, condição de pagamento e endereço de
            entrega completo.
          </p>
            <div className="grid md:grid-cols-2 gap-3">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Tipo
                </label>
                <div className="flex gap-4 text-sm">
                  {(["cnpj", "cpf"] as DocumentType[]).map((t) => (
                    <label key={t} className="flex items-center gap-1.5">
                      <input
                        type="radio"
                        name="doc-type"
                        checked={docType === t}
                        onChange={() => {
                          setDocType(t);
                          // Troca de tipo pede o documento novo (CPF tem 11 dígitos, CNPJ 14).
                          setDocument(
                            t === customer.documentType
                              ? formatDocument(t, customer.document)
                              : "",
                          );
                        }}
                      />
                      {t === "cnpj"
                        ? "Pessoa jurídica (CNPJ)"
                        : "Pessoa física (CPF)"}
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {docType === "cnpj" ? "CNPJ" : "CPF"}
                </label>
                <input
                  value={document}
                  onChange={(e) =>
                    setDocument(formatDocument(docType, e.target.value))
                  }
                  inputMode="numeric"
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Inscrição estadual
                </label>
                <input
                  value={stateRegistration}
                  onChange={(e) => setStateRegistration(e.target.value)}
                  placeholder={
                    docType === "cnpj"
                      ? "ou ISENTO"
                      : "se tiver (ex.: produtor rural)"
                  }
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Razão social
                </label>
                <input
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nome fantasia
                </label>
                <input
                  value={tradeName}
                  onChange={(e) => setTradeName(e.target.value)}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Contato
                </label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Telefone
                </label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(formatPhone(e.target.value))}
                  inputMode="tel"
                  placeholder="(00) 00000-0000"
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  E-mail
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
                />
                {email.trim().toLowerCase() !==
                  customer.email.toLowerCase() && (
                  <p className="text-xs text-amber-700 mt-1">
                    O e-mail também é o login do cliente na loja: ele passa a
                    entrar com o novo.
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-4 mb-4">
            <div className="border border-slate-200 rounded-md p-3 space-y-3">
              <p className="text-sm font-medium text-slate-700">
                Endereço comercial{" "}
                <span className="text-xs text-slate-400 font-normal">
                  (opcional)
                </span>
              </p>
              <p className="text-xs text-slate-400">
                Preencha só se o escritório/CD do cliente for diferente do
                endereço de entrega.
              </p>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Rua
                  </label>
                  <input
                    value={bizStreet}
                    onChange={(e) => setBizStreet(e.target.value)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Número
                  </label>
                  <input
                    value={bizNumber}
                    onChange={(e) => setBizNumber(e.target.value)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Complemento
                </label>
                <input
                  value={bizComplement}
                  onChange={(e) => setBizComplement(e.target.value)}
                  className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Bairro
                  </label>
                  <input
                    value={bizNeighborhood}
                    onChange={(e) => setBizNeighborhood(e.target.value)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    CEP
                  </label>
                  <input
                    value={bizZip}
                    onChange={(e) => setBizZip(e.target.value)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-[1fr_5rem] gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Cidade
                  </label>
                  <input
                    value={bizCity}
                    onChange={(e) => setBizCity(e.target.value)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    UF
                  </label>
                  <input
                    value={bizState}
                    onChange={(e) => setBizState(e.target.value.toUpperCase())}
                    maxLength={2}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm uppercase"
                  />
                </div>
              </div>
            </div>

            <div className="border border-slate-200 rounded-md p-3 space-y-3">
              <p className="text-sm font-medium text-slate-700">
                Endereço de entrega
              </p>
              {!defaultAddress && (
                <p className="text-xs text-amber-600 bg-amber-50 rounded-md px-2 py-1.5">
                  Cliente sem endereço cadastrado — preencha abaixo pra entrega
                  poder ser feita.
                </p>
              )}
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Rua
                  </label>
                  <input
                    value={addrStreet}
                    onChange={(e) => setAddrStreet(e.target.value)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Número
                  </label>
                  <input
                    value={addrNumber}
                    onChange={(e) => setAddrNumber(e.target.value)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Complemento
                </label>
                <input
                  value={addrComplement}
                  onChange={(e) => setAddrComplement(e.target.value)}
                  className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Bairro
                  </label>
                  <input
                    value={addrNeighborhood}
                    onChange={(e) => setAddrNeighborhood(e.target.value)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    CEP
                  </label>
                  <input
                    value={addrZip}
                    onChange={(e) => setAddrZip(e.target.value)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-[1fr_5rem] gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Cidade
                  </label>
                  <input
                    value={addrCity}
                    onChange={(e) => setAddrCity(e.target.value)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    UF
                  </label>
                  <input
                    value={addrState}
                    onChange={(e) => setAddrState(e.target.value.toUpperCase())}
                    maxLength={2}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-sm uppercase"
                  />
                </div>
              </div>
              <p className="text-xs text-slate-400">
                Se o bairro mudar, a região de entrega é recalculada
                automaticamente no próximo acesso do cliente.
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Região de entrega
              </label>
              <select
                value={regionId}
                onChange={(e) => setRegionId(e.target.value)}
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
              >
                <option value="">Fora de zona</option>
                {regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-400 mt-1">
                Normalmente é resolvida sozinha pelo bairro do endereço — só
                troque aqui se precisar corrigir manualmente.
              </p>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Código de referência
              </label>
              <input
                value={referenceCode}
                onChange={(e) => setReferenceCode(e.target.value)}
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Condição de pagamento
              </label>
              <select
                value={preferredPaymentMethod}
                onChange={(e) => setPreferredPaymentMethod(e.target.value)}
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
              >
                <option value="">Não definida</option>
                {PAYMENT_METHOD_ORDER.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABEL[m]}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-400 mt-1">
                Útil pra clientes que já vêm do ERP da empresa com a condição
                pré-definida.
              </p>
            </div>
            {useSalesArea ? (
              <SalesRepField
                team={salesTeam}
                value={salesRepId}
                onChange={setSalesRepId}
                inputClassName="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
              />
            ) : (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Vendedor vinculado
                </label>
                <select
                  value={assignedStaffId}
                  onChange={(e) => setAssignedStaffId(e.target.value)}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
                >
                  <option value="">Sem vendedor vinculado</option>
                  {staffOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-400 mt-1">
                  Usado pelas Atividades Automaticas quando o modo de atribuicao
                  for "Vendedor vinculado ao cliente" (ver Configuracoes).
                </p>
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Status
              </label>
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as Customer["status"])
                }
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
              >
                <option value="active">Ativo</option>
                <option value="inactive">Inativo</option>
              </select>
            </div>
          </div>
        </fieldset>
        {saveError && <p className="text-sm text-red-700 mb-2">{saveError}</p>}
        <div className="flex justify-end gap-2 mt-5">
          {readOnly ? (
            <button
              type="button"
              onClick={onClose}
              className="border border-slate-300 text-sm text-slate-700 px-4 py-2 hover:bg-slate-50 rounded-md"
            >
              Fechar
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="text-sm text-slate-600 px-4 py-2 hover:bg-slate-50 rounded-md"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="bg-brand-600 text-white font-semibold rounded-md px-4 py-2 text-sm hover:bg-brand-700 disabled:opacity-50"
              >
                {saving ? "Salvando..." : "Salvar"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const INPUT = "w-full border border-slate-300 rounded-md px-3 py-2 text-sm";

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : `${d.toLocaleDateString("pt-BR")} ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

// Quem cadastrou: pela loja = o próprio cliente; pela tela de Clientes = a pessoa logada no painel naquele momento.
function registeredBy(c: Customer): string {
  if (c.createdVia !== "painel") return "Cliente (cadastro pela loja)";
  return c.createdByName
    ? `${c.createdByName} (painel)`
    : "Painel (usuário não registrado)";
}

function NewCustomerModal({
  staff,
  salesTeam,
  customers,
  onClose,
  onSaved,
}: {
  staff: AdminUser[];
  salesTeam: SalesPerson[];
  customers: Customer[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [salesRepId, setSalesRepId] = useState("");
  const [newTradeName, setNewTradeName] = useState("");
  const [newStateRegistration, setNewStateRegistration] = useState("");
  const useSalesArea = salesTeam.some((p) => p.role === "vendedor");
  const [documentType, setDocumentType] = useState<DocumentType>("cnpj");
  const [document, setDocument] = useState("");
  const [name, setName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [referenceCode, setReferenceCode] = useState("");
  const [preferredPaymentMethod, setPreferredPaymentMethod] = useState("");
  const [assignedStaffId, setAssignedStaffId] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [street, setStreet] = useState("");
  const [number, setNumber] = useState("");
  const [complement, setComplement] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [cepError, setCepError] = useState<string | null>(null);
  const [bizZip, setBizZip] = useState("");
  const [bizStreet, setBizStreet] = useState("");
  const [bizNumber, setBizNumber] = useState("");
  const [bizComplement, setBizComplement] = useState("");
  const [bizNeighborhood, setBizNeighborhood] = useState("");
  const [bizCity, setBizCity] = useState("");
  const [bizState, setBizState] = useState("");
  const [bizCepError, setBizCepError] = useState<string | null>(null);
  const [confirmCopy, setConfirmCopy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [cnpjMsg, setCnpjMsg] = useState<{ kind: "info" | "ok" | "warn"; text: string } | null>(null);

  const digitCount = documentType === "cpf" ? 11 : 14;
  const documentComplete = onlyDigits(document).length === digitCount;
  const documentValid =
    documentComplete && isValidDocument(documentType, document);
  // CNPJ/CPF já cadastrado nesta empresa: avisa na hora e não deixa cadastrar de novo.
  const duplicate = documentValid
    ? findByDocument(customers, document)
    : undefined;

  function changeType(type: DocumentType) {
    setDocumentType(type);
    setDocument("");
    setCnpjMsg(null);
  }

  // CNPJ completo e válido: busca os dados abertos da Receita (BrasilAPI) e preenche o cadastro, só nos campos ainda vazios.
  // O endereço da Receita é o comercial. Se vier sem CEP, procura o CEP pelo endereço (ViaCEP) e pede para conferir.
  async function handleDocumentChange(value: string) {
    const formatted = formatDocument(documentType, value);
    setDocument(formatted);
    setCnpjMsg(null);
    if (documentType !== "cnpj") return;
    const digits = onlyDigits(formatted);
    if (digits.length !== 14 || !isValidDocument("cnpj", formatted)) return;
    if (findByDocument(customers, formatted)) return; // já cadastrado: o aviso de duplicado cuida disso
    setCnpjMsg({ kind: "info", text: "Buscando dados na Receita Federal..." });
    const d = await lookupCnpj(digits);
    if (!d) {
      setCnpjMsg({ kind: "warn", text: "Não achei esse CNPJ na consulta pública. Preencha os dados à mão." });
      return;
    }
    const zip = d.zipCode;
    const zipFoundByAddress = d.zipFromAddress;
    const keep = (cur: string, novo: string) => (cur.trim() ? cur : novo);
    setBusinessName((v) => keep(v, d.legalName));
    setNewTradeName((v) => keep(v, d.tradeName));
    setName((v) => keep(v, d.tradeName || cleanCompanyName(d.legalName)));
    setEmail((v) => keep(v, d.email));
    setPhone((v) => keep(v, d.phone ? formatPhone(d.phone) : ""));
    setBizZip((v) => keep(v, zip ? formatCep(zip) : ""));
    setBizStreet((v) => keep(v, d.street));
    setBizNumber((v) => keep(v, d.number));
    setBizComplement((v) => keep(v, d.complement));
    setBizNeighborhood((v) => keep(v, d.neighborhood));
    setBizCity((v) => keep(v, d.city));
    setBizState((v) => keep(v, d.state));
    const inativa = d.status && d.status.toUpperCase() !== "ATIVA";
    const extra = zipFoundByAddress
      ? " O CEP não veio da Receita: achei pelo endereço, confira."
      : d.addressFromZip
        ? " A rua não veio da Receita: completei pelo CEP, confira."
        : !zip
          ? " Não consegui achar o CEP: preencha à mão."
          : "";
    setCnpjMsg({
      kind: inativa || !zip || zipFoundByAddress || d.addressFromZip ? "warn" : "ok",
      text: `Dados preenchidos pela Receita no endereço comercial${inativa ? ` (situação na Receita: ${d.status})` : ""}.${extra} Confira antes de salvar; a inscrição estadual não vem da consulta.`,
    });
  }

  async function handleZipBlur() {
    const digits = onlyDigits(zipCode);
    if (digits.length !== 8) return;
    setCepError(null);
    try {
      const found = await lookupCep(digits);
      if (!found) {
        setCepError("CEP não encontrado.");
        return;
      }
      setStreet(found.street);
      setNeighborhood(found.neighborhood);
      setCity(found.city);
      setState(found.state);
    } catch {
      setCepError(
        "Não foi possível buscar o CEP agora — preencha manualmente.",
      );
    }
  }

  const bizFilled = [
    bizZip,
    bizStreet,
    bizNumber,
    bizComplement,
    bizNeighborhood,
    bizCity,
    bizState,
  ].some((v) => v.trim() !== "");
  const deliveryFilled = [
    zipCode,
    street,
    number,
    complement,
    neighborhood,
    city,
    state,
  ].some((v) => v.trim() !== "");

  // Copia o endereço comercial inteiro para o de entrega (só depois do "sim" no aviso).
  function copyBusinessToDelivery() {
    setZipCode(bizZip);
    setStreet(bizStreet);
    setNumber(bizNumber);
    setComplement(bizComplement);
    setNeighborhood(bizNeighborhood);
    setCity(bizCity);
    setState(bizState);
    setCepError(null);
    setConfirmCopy(false);
  }

  async function handleBizZipBlur() {
    const digits = onlyDigits(bizZip);
    if (digits.length !== 8) return;
    setBizCepError(null);
    try {
      const found = await lookupCep(digits);
      if (!found) {
        setBizCepError("CEP não encontrado.");
        return;
      }
      setBizStreet(found.street);
      setBizNeighborhood(found.neighborhood);
      setBizCity(found.city);
      setBizState(found.state);
    } catch {
      setBizCepError(
        "Não foi possível buscar o CEP agora — preencha manualmente.",
      );
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const pendingFields = customerPendingFields({
      documentType,
      document,
      name,
      businessName,
      phone,
      preferredPaymentMethod: (preferredPaymentMethod || undefined) as Customer["preferredPaymentMethod"],
      addresses: [{ street, number, neighborhood, city, state, zipCode, isDefault: true }],
    });
    if (pendingFields.length) {
      setError(`Preencha os dados obrigatórios: ${pendingFields.join("; ")}.`);
      return;
    }
    if (!documentValid) {
      setError(
        `${documentType.toUpperCase()} inválido — confira os números digitados.`,
      );
      return;
    }
    if (duplicate) {
      setError(
        `Este ${documentType.toUpperCase()} já está cadastrado (código ${customerNumber(duplicate.code)}).`,
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiClient.createAdminCustomer({
        name,
        email,
        documentType,
        document,
        businessName:
          documentType === "cnpj" ? businessName || undefined : undefined,
        tradeName:
          documentType === "cnpj" ? newTradeName || undefined : undefined,
        stateRegistration:
          documentType === "cnpj"
            ? newStateRegistration || undefined
            : undefined,
        phone,
        address: {
          street,
          number,
          complement: complement || undefined,
          neighborhood,
          city,
          state,
          zipCode,
          label: "Entrega",
        },
        businessAddress: bizStreet.trim()
          ? {
              street: bizStreet,
              number: bizNumber,
              complement: bizComplement || undefined,
              neighborhood: bizNeighborhood,
              city: bizCity,
              state: bizState,
              zipCode: bizZip,
              label: "Comercial",
            }
          : undefined,
        referenceCode: referenceCode || undefined,
        preferredPaymentMethod: (preferredPaymentMethod ||
          undefined) as Customer["preferredPaymentMethod"],
        ...(useSalesArea
          ? { salesRepId: salesRepId || undefined }
          : { assignedStaffId: assignedStaffId || undefined }),
      });
      onSaved();
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setError(
        code === "EMAIL_IN_USE"
          ? "Esse e-mail já está cadastrado."
          : code === "DOCUMENT_IN_USE"
            ? `Este ${documentType.toUpperCase()} já está cadastrado.`
            : code === "INVALID_DOCUMENT"
              ? `${documentType.toUpperCase()} inválido — confira os números digitados.`
              : "Não foi possível cadastrar o cliente.",
      );
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <form
        onSubmit={handleSave}
        className="bg-white rounded-lg shadow-xl w-full max-w-3xl p-6 max-h-[90vh] overflow-y-auto"
      >
        <h2 className="font-semibold text-slate-900 mb-4">Novo cliente</h2>

        <div className="flex gap-3 mb-4">
          {(["cnpj", "cpf"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => changeType(t)}
              className={`flex-1 border rounded-md py-2 text-sm font-medium ${documentType === t ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200 text-slate-600"}`}
            >
              {t === "cnpj" ? "Pessoa jurídica (CNPJ)" : "Pessoa física (CPF)"}
            </button>
          ))}
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Contato
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={INPUT}
            />
          </div>
          {documentType === "cnpj" && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Razão social
              </label>
              <input
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className={INPUT}
              />
            </div>
          )}
          {documentType === "cnpj" && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Nome fantasia
              </label>
              <input
                value={newTradeName}
                onChange={(e) => setNewTradeName(e.target.value)}
                className={INPUT}
              />
            </div>
          )}
          {documentType === "cnpj" && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Inscrição estadual
              </label>
              <input
                value={newStateRegistration}
                onChange={(e) => setNewStateRegistration(e.target.value)}
                placeholder="ou ISENTO"
                className={INPUT}
              />
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              {documentType.toUpperCase()}
            </label>
            <input
              required
              inputMode="numeric"
              value={document}
              onChange={(e) => void handleDocumentChange(e.target.value)}
              placeholder={
                documentType === "cpf" ? "000.000.000-00" : "00.000.000/0000-00"
              }
              className={`${INPUT} ${documentComplete && !documentValid ? "border-red-400" : ""}`}
            />
            {documentComplete && !documentValid && (
              <p className="text-red-600 text-xs mt-1">
                {documentType.toUpperCase()} inválido.
              </p>
            )}
            {cnpjMsg && !duplicate && (
              <p className={`text-xs mt-1 ${cnpjMsg.kind === "ok" ? "text-emerald-600" : cnpjMsg.kind === "warn" ? "text-amber-600" : "text-slate-500"}`}>
                {cnpjMsg.text}
              </p>
            )}
            {duplicate && (
              <p
                className="text-red-700 bg-red-50 border border-red-200 rounded-md text-xs mt-1 px-2 py-1.5"
                role="alert"
              >
                ⚠ Este {documentType.toUpperCase()} já está cadastrado:{" "}
                <strong>{customerDisplayName(duplicate)}</strong> (código{" "}
                {customerNumber(duplicate.code)}). Não é possível cadastrar de
                novo.
              </p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              E-mail
            </label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={INPUT}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Telefone
            </label>
            <input
              required
              value={phone}
              onChange={(e) => setPhone(formatPhone(e.target.value))}
              inputMode="tel"
              placeholder="(00) 00000-0000"
              className={INPUT}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Código de referência
            </label>
            <input
              value={referenceCode}
              onChange={(e) => setReferenceCode(e.target.value)}
              className={INPUT}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Condição de pagamento
            </label>
            <select
              value={preferredPaymentMethod}
              onChange={(e) => setPreferredPaymentMethod(e.target.value)}
              className={INPUT}
            >
              <option value="">Não definida</option>
              {PAYMENT_METHOD_ORDER.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABEL[m]}
                </option>
              ))}
            </select>
          </div>
          {useSalesArea ? (
            <SalesRepField
              team={salesTeam}
              value={salesRepId}
              onChange={setSalesRepId}
              inputClassName={INPUT}
            />
          ) : (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Vendedor vinculado
              </label>
              <select
                value={assignedStaffId}
                onChange={(e) => setAssignedStaffId(e.target.value)}
                className={INPUT}
              >
                <option value="">Sem vendedor vinculado</option>
                {staff.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="border border-slate-200 rounded-md p-3 space-y-3 mt-4">
          <p className="text-sm font-medium text-slate-700">
            Endereço comercial{" "}
            <span className="text-xs text-slate-400 font-normal">
              (opcional)
            </span>
          </p>
          <p className="text-xs text-slate-400">
            Endereço do escritório/CD do cliente. Se a entrega for no mesmo
            lugar, use o botão "Copiar do endereço comercial" no bloco abaixo.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                CEP
              </label>
              <input
                value={bizZip}
                onChange={(e) => setBizZip(e.target.value)}
                onBlur={handleBizZipBlur}
                className={INPUT}
              />
              {bizCepError && (
                <p className="text-xs text-amber-600 mt-1">{bizCepError}</p>
              )}
            </div>
            <div />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Rua
              </label>
              <input
                value={bizStreet}
                onChange={(e) => setBizStreet(e.target.value)}
                className={INPUT}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Número
              </label>
              <input
                value={bizNumber}
                onChange={(e) => setBizNumber(e.target.value)}
                className={INPUT}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Complemento
              </label>
              <input
                value={bizComplement}
                onChange={(e) => setBizComplement(e.target.value)}
                className={INPUT}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Bairro
              </label>
              <input
                value={bizNeighborhood}
                onChange={(e) => setBizNeighborhood(e.target.value)}
                className={INPUT}
              />
            </div>
          </div>
          <div className="grid grid-cols-[1fr_5rem] gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Cidade
              </label>
              <input
                value={bizCity}
                onChange={(e) => setBizCity(e.target.value)}
                className={INPUT}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                UF
              </label>
              <input
                value={bizState}
                onChange={(e) => setBizState(e.target.value.toUpperCase())}
                maxLength={2}
                className={`${INPUT} uppercase`}
              />
            </div>
          </div>
        </div>

        <div className="border border-slate-200 rounded-md p-3 space-y-3 mt-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-sm font-medium text-slate-700">
              Endereço de entrega
            </p>
            <button
              type="button"
              disabled={!bizFilled}
              onClick={() => setConfirmCopy(true)}
              title={
                bizFilled
                  ? "Copia o endereço comercial para a entrega"
                  : "Preencha o endereço comercial primeiro"
              }
              className="text-xs font-medium text-brand-600 border border-brand-600 rounded-md px-2.5 py-1 hover:bg-brand-50 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              ⧉ Copiar do endereço comercial
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                CEP
              </label>
              <input
                required
                value={zipCode}
                onChange={(e) => setZipCode(e.target.value)}
                onBlur={handleZipBlur}
                className={INPUT}
              />
              {cepError && (
                <p className="text-xs text-amber-600 mt-1">{cepError}</p>
              )}
            </div>
            <div />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Rua
              </label>
              <input
                required
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                className={INPUT}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Número
              </label>
              <input
                required
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                className={INPUT}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Complemento
              </label>
              <input
                value={complement}
                onChange={(e) => setComplement(e.target.value)}
                className={INPUT}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Bairro
              </label>
              <input
                required
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
                className={INPUT}
              />
            </div>
          </div>
          <div className="grid grid-cols-[1fr_5rem] gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Cidade
              </label>
              <input
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className={INPUT}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                UF
              </label>
              <input
                required
                value={state}
                onChange={(e) => setState(e.target.value.toUpperCase())}
                maxLength={2}
                className={`${INPUT} uppercase`}
              />
            </div>
          </div>
          <p className="text-xs text-slate-400">
            A região de entrega é definida automaticamente pelo bairro.
          </p>
        </div>

        <p className="text-xs text-slate-500 mt-4">
          O cliente não recebe senha: para entrar na loja ele usa "Esqueci minha
          senha" com o e-mail cadastrado.
        </p>
        {error && (
          <p className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2 mt-3">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 mt-5">
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-slate-600 px-4 py-2 hover:bg-slate-50 rounded-md"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving || !!duplicate}
            className="bg-brand-600 text-white font-semibold rounded-md px-4 py-2 text-sm hover:bg-brand-700 disabled:opacity-50"
          >
            {saving ? "Salvando..." : "Cadastrar cliente"}
          </button>
        </div>
      </form>
      {confirmCopy && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-lg shadow-xl w-full max-w-sm p-5">
            <h3 className="font-semibold text-slate-900 mb-2">
              Copiar o endereço comercial?
            </h3>
            <p className="text-sm text-slate-600">
              O endereço comercial será copiado para o endereço de entrega.
              {deliveryFilled &&
                " O que já está digitado na entrega será substituído."}
            </p>
            <div className="flex justify-end gap-2 mt-4">
              <button
                type="button"
                onClick={() => setConfirmCopy(false)}
                className="text-sm text-slate-600 px-4 py-2 hover:bg-slate-50 rounded-md"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={copyBusinessToDelivery}
                className="bg-brand-600 text-white font-semibold rounded-md px-4 py-2 text-sm hover:bg-brand-700"
              >
                Sim, copiar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
