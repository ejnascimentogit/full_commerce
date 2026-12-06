// Cliente ligado ao login de um administrador: quando o administrador entra na loja da própria empresa com o mesmo e-mail e
// senha do painel, o sistema cria (uma vez) um cadastro de cliente normal ligado ao login dele. É um cliente de verdade (os
// pedidos contam normalmente); a marca em created_by_name serve só para achá-lo na lista de clientes.

export const ADMIN_LOGIN_MARK = "Login de administrador";

/** Nome do cliente: o do próprio administrador (sem o nome da empresa). */
export function adminCustomerName(adminName: string): string {
  // Os nomes dos logins são "Administrador — Empresa": fica só a parte antes do " — ".
  const clean = adminName.split(" — ")[0].trim() || "Administrador";
  return clean;
}

/** CPF válido (com dígitos verificadores) derivado de um texto, para o cliente de teste não repetir documento de ninguém real por acaso. */
export function validCpfFromSeed(seed: string): string {
  // 9 dígitos a partir do texto (hash simples e estável)
  let h = 7;
  const digits: number[] = [];
  for (let i = 0; digits.length < 9; i++) {
    const ch = seed.charCodeAt(i % Math.max(seed.length, 1)) || 0;
    h = (h * 31 + ch + i) % 1000003;
    digits.push(h % 10);
  }
  // evita sequência de dígitos iguais (CPF inválido pela regra)
  if (digits.every((d) => d === digits[0])) digits[8] = (digits[8] + 1) % 10;
  const check = (base: number[]) => {
    const sum = base.reduce((acc, d, i) => acc + d * (base.length + 1 - i), 0);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = check(digits);
  const d2 = check([...digits, d1]);
  return [...digits, d1, d2].join("");
}
