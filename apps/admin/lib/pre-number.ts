// Pré-numeração do pedido no aparelho (como no maxPedido): ao tocar em Iniciar pedido, o pedido já ganha um número
// (sequência do vendedor neste aparelho) que acompanha o rascunho até virar pedido. Fica no armazenamento do navegador.
export function nextPreNumber(userId: string): string {
  const key = `fc.preNumber.${userId}`;
  let seq = 0;
  try {
    seq = Number(localStorage.getItem(key) ?? "0") || 0;
  } catch {
    // sem armazenamento: cai no relógio abaixo
  }
  seq += 1;
  try {
    localStorage.setItem(key, String(seq));
  } catch {
    // ignore
  }
  return seq > 0 ? String(seq).padStart(6, "0") : String(Date.now()).slice(-6);
}
