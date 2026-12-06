import { findCepByAddress, lookupCep } from "./cep";
import { isValidCNPJ, onlyDigits } from "./documents";

export interface CnpjData {
  legalName: string;
  tradeName: string;
  email: string;
  /** Telefone só com dígitos (DDD + número); a tela formata. */
  phone: string;
  zipCode: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  /** Situação cadastral na Receita (ex: "ATIVA", "BAIXADA"). */
  status: string;
  /** Atividade principal (CNAE), só para conferência. */
  activity: string;
  /** true quando a Receita não trouxe o CEP e ele foi achado pelo endereço (a tela deve pedir conferência). */
  zipFromAddress: boolean;
  /** true quando faltava a rua (ou bairro/cidade/UF) e ela foi completada pelo CEP. */
  addressFromZip: boolean;
}

async function lookupTradeNameFallback(digits: string): Promise<string> {
  try {
    const res = await fetch(`https://publica.cnpj.ws/cnpj/${digits}`);
    if (!res.ok) return "";
    const d = await res.json();
    const name = d?.estabelecimento?.nome_fantasia;
    return typeof name === "string" ? name.trim() : "";
  } catch {
    return "";
  }
}

// MEI e empresário individual têm razão social começando pelo número do CNPJ ("29.488.278 JOAO SILVA"). Para usar como nome de
// exibição (e como base do e-mail sugerido), tira esse número do começo. Se sobrar menos de 2 letras, mantém o original.
export function cleanCompanyName(legalName: string): string {
  const cleaned = legalName.trim().replace(/^[\d.\-/\s]+/, "").trim();
  return cleaned.replace(/[^A-Za-zÀ-ÿ]/g, "").length >= 2 ? cleaned : legalName.trim();
}

// BrasilAPI é um serviço público e gratuito que consulta os dados abertos da Receita Federal. Mesmo padrão do lookupCep:
// roda direto do navegador, só envia o CNPJ (dado público) e devolve null se não achar, em vez de estourar erro.
// Inscrição estadual NÃO vem daqui: não é dado aberto da Receita (é de cada Sefaz).
export async function lookupCnpj(cnpj: string): Promise<CnpjData | null> {
  const digits = onlyDigits(cnpj);
  if (digits.length !== 14 || !isValidCNPJ(digits)) return null;

  let res: Response;
  try {
    res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${digits}`);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const d = await res.json();
  if (!d || typeof d !== "object" || d.message) return null;

  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const street = [str(d.descricao_tipo_de_logradouro), str(d.logradouro)].filter(Boolean).join(" ");
  const data: CnpjData = {
    legalName: str(d.razao_social),
    tradeName: str(d.nome_fantasia),
    email: str(d.email).toLowerCase(),
    phone: onlyDigits(str(d.ddd_telefone_1)),
    zipCode: onlyDigits(str(d.cep)),
    street,
    number: str(d.numero),
    complement: str(d.complemento),
    neighborhood: str(d.bairro),
    city: str(d.municipio),
    state: str(d.uf),
    status: str(d.descricao_situacao_cadastral),
    activity: str(d.cnae_fiscal_descricao),
    zipFromAddress: false,
    addressFromZip: false,
  };

  // A BrasilAPI usa uma base que pode estar desatualizada e devolver o nome fantasia vazio mesmo quando a Receita tem. Nesse caso,
  // tenta uma segunda fonte pública (CNPJ.ws). Se ela falhar ou também vier vazia, o campo fica em branco (nunca inventamos nome).
  if (!data.tradeName) {
    const fallback = await lookupTradeNameFallback(digits);
    if (fallback) data.tradeName = fallback;
  }

  // A Receita às vezes traz o CEP mas deixa a rua (ou o bairro/cidade) em branco: completa pelo CEP (ViaCEP).
  if (data.zipCode.length === 8 && (!data.street || !data.neighborhood || !data.city || !data.state)) {
    try {
      const found = await lookupCep(data.zipCode);
      if (found) {
        if (!data.street && found.street) { data.street = found.street; data.addressFromZip = true; }
        if (!data.neighborhood) data.neighborhood = found.neighborhood;
        if (!data.city) data.city = found.city;
        if (!data.state) data.state = found.state;
      }
    } catch {
      // ViaCEP fora do ar: segue com o que a Receita trouxe.
    }
  }
  // O inverso: veio o endereço sem CEP, procura o CEP pelo UF + cidade + rua.
  if (!data.zipCode && data.street && data.city && data.state) {
    const zip = await findCepByAddress(data.state, data.city, data.street);
    if (zip) { data.zipCode = zip; data.zipFromAddress = true; }
  }
  return data;
}
