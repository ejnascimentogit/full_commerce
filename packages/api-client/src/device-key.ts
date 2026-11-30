// Chave do aparelho do app do vendedor (trava por aparelho). Fica no próprio celular e vai em todo pedido ao servidor
// (cabeçalho X-Device-Key). Não sai no logout: o aparelho continua ativado para o mesmo vendedor.
const DEVICE_KEY = "ecommerce.vendedor.deviceKey";
// Link de ativação aberto no navegador: o Android compartilha o armazenamento com o app instalado, então o app lê daqui.
const ACTIVATION_TOKEN = "ecommerce.vendedor.activationToken";

const ls = () => (typeof window === "undefined" ? null : window.localStorage);

export function getDeviceKey(): string | null {
  try {
    return ls()?.getItem(DEVICE_KEY) ?? null;
  } catch {
    return null;
  }
}
export function setDeviceKey(key: string) {
  try {
    ls()?.setItem(DEVICE_KEY, key);
  } catch {
    /* sem armazenamento: o app pede o código de novo */
  }
}
export function getActivationToken(): string | null {
  try {
    return ls()?.getItem(ACTIVATION_TOKEN) ?? null;
  } catch {
    return null;
  }
}
export function setActivationToken(token: string | null) {
  try {
    if (token) ls()?.setItem(ACTIVATION_TOKEN, token);
    else ls()?.removeItem(ACTIVATION_TOKEN);
  } catch {
    /* ignora */
  }
}

/** Nome do aparelho para o administrador reconhecer (ex.: "Android 14 · SM-A546E · Chrome"). */
export async function deviceLabel(): Promise<string> {
  if (typeof navigator === "undefined") return "Aparelho";
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string; mobile?: boolean; getHighEntropyValues?: (h: string[]) => Promise<{ model?: string; platformVersion?: string }> };
  };
  const ua = navigator.userAgent;
  let model = "";
  let version = "";
  try {
    const hi = await nav.userAgentData?.getHighEntropyValues?.(["model", "platformVersion"]);
    model = hi?.model ?? "";
    version = hi?.platformVersion ?? "";
  } catch {
    /* sem dica do navegador */
  }
  const os = /android/i.test(ua)
    ? `Android ${version.split(".")[0] || ua.match(/Android (\d+)/)?.[1] || ""}`.trim()
    : /iphone|ipad/i.test(ua)
      ? `iOS ${(ua.match(/OS (\d+)/)?.[1] ?? "").trim()}`.trim()
      : nav.userAgentData?.platform || (/windows/i.test(ua) ? "Windows" : /mac/i.test(ua) ? "Mac" : "Outro");
  const browser = /edg\//i.test(ua) ? "Edge" : /samsungbrowser/i.test(ua) ? "Samsung Internet" : /crios|chrome/i.test(ua) ? "Chrome" : /safari/i.test(ua) ? "Safari" : "Navegador";
  return [os, model || (ua.match(/Android [^;]+; ([^;)]+)/)?.[1] ?? "").replace(/Build.*/, "").trim(), browser].filter(Boolean).join(" · ");
}

/** Aberto pelo ícone (app instalado), não pelo navegador. */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
