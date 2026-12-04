import { onlyDigits } from "./documents";

export interface CepAddress {
  street: string;
  neighborhood: string;
  city: string;
  state: string;
}

// ViaCEP é um serviço público real (não faz parte do backend do projeto) — usado
// tanto em modo mock quanto rest, então mora aqui e não em mock/. Não envia
// nenhum dado do cliente, só o CEP em si.
export async function lookupCep(cep: string): Promise<CepAddress | null> {
  const digits = onlyDigits(cep);
  if (digits.length !== 8) return null;

  const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
  if (!res.ok) return null;
  const data = await res.json();
  if (data.erro) return null;

  return {
    street: data.logradouro ?? "",
    neighborhood: data.bairro ?? "",
    city: data.localidade ?? "",
    state: data.uf ?? "",
  };
}

export function formatCep(value: string): string {
  const digits = onlyDigits(value).slice(0, 8);
  return digits.replace(/(\d{5})(\d)/, "$1-$2");
}

// Quando o endereço veio sem CEP (ex: consulta de CNPJ), procura o CEP pelo UF + cidade + rua na busca reversa do ViaCEP.
// Devolve o primeiro CEP achado (só dígitos) ou null; quem chama deve pedir para a pessoa conferir, porque a rua pode ter
// vários trechos com CEPs diferentes. Tenta primeiro a rua completa e depois sem o tipo (RUA, AVENIDA...).
export async function findCepByAddress(state: string, city: string, street: string): Promise<string | null> {
  const uf = state.trim().toUpperCase();
  const cidade = city.trim();
  const rua = street.trim();
  if (!/^[A-Z]{2}$/.test(uf) || cidade.length < 3 || rua.length < 3) return null;

  const tentativas = [rua];
  const semTipo = rua.replace(/^\S+\s+/, "");
  if (semTipo !== rua && semTipo.length >= 3) tentativas.push(semTipo);

  for (const termo of tentativas) {
    try {
      const url = `https://viacep.com.br/ws/${uf}/${encodeURIComponent(cidade)}/${encodeURIComponent(termo)}/json/`;
      const res = await fetch(url);
      if (!res.ok) continue;
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        const cep = onlyDigits(String(data[0]?.cep ?? ""));
        if (cep.length === 8) return cep;
      }
    } catch {
      // rede fora do ar: tenta a próxima variação e, no fim, devolve null.
    }
  }
  return null;
}
