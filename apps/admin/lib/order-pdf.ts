import { jsPDF } from "jspdf";
import { formatItemQuantity, PAYMENT_METHOD_LABEL } from "@ecommerce/api-client";
import type { Order, OrderItem } from "@ecommerce/types";

const brl = (n: number) => `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Espelho do pedido em PDF (só texto, sem plugin extra): para baixar no painel ou mandar ao cliente pelo WhatsApp.
export function buildOrderPdf(order: Order, items: OrderItem[], opts: { customerName?: string } = {}): jsPDF {
  const doc = new jsPDF();
  const marginX = 15;
  const right = 195;
  let y = 20;
  const room = (h: number) => {
    if (y + h > 282) {
      doc.addPage();
      y = 20;
    }
  };

  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.text(`Pedido ${order.orderNumber || "(pré-pedido)"}`, marginX, y);
  y += 7;
  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text(`Feito em ${new Date(order.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`, marginX, y);
  y += 5;
  if (opts.customerName) {
    doc.text(`Cliente: ${opts.customerName}`, marginX, y);
    y += 5;
  }
  y += 5;

  doc.setFont("helvetica", "bold");
  doc.text("Itens", marginX, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  items.forEach((item, i) => {
    room(12);
    const total = item.finalSubtotal ?? item.estimatedSubtotal;
    const name = doc.splitTextToSize(`${i + 1}. ${item.name}`, 150) as string[];
    doc.text(name[0], marginX, y);
    doc.text(brl(total), right, y, { align: "right" });
    y += 5;
    doc.setTextColor(120);
    const disc = item.discountPercent ? (item.discountPercent > 0 ? ` · desc. ${item.discountPercent}%` : ` · acrésc. ${-item.discountPercent}%`) : "";
    doc.text(`   ${formatItemQuantity(item)} x ${brl(item.unitPrice)}/${item.unitType}${disc}`, marginX, y);
    doc.setTextColor(0);
    y += 7;
  });

  room(60);
  y += 3;
  doc.setDrawColor(200);
  doc.line(marginX, y, right, y);
  y += 8;
  if (order.discount > 0) {
    doc.text(`Desconto: - ${brl(order.discount)}`, marginX, y);
    y += 5;
  }
  doc.text(`Frete: ${order.shipping === 0 ? "grátis" : brl(order.shipping)}`, marginX, y);
  y += 9;

  doc.setFont("helvetica", "bold");
  doc.text("Entrega", marginX, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  const a = order.shippingAddress;
  const addressLines = doc.splitTextToSize(`${a.street}, ${a.number} — ${a.neighborhood}, ${a.city}/${a.state} — ${a.zipCode}`, 180);
  doc.text(addressLines, marginX, y);
  y += addressLines.length * 5 + 6;

  doc.setFont("helvetica", "bold");
  doc.text("Pagamento", marginX, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  const paymentText =
    (PAYMENT_METHOD_LABEL[order.paymentMethod] ?? order.paymentMethod) +
    (order.installments && order.installments > 1 ? ` — ${order.installments}x de ${brl(order.total / order.installments)}` : "");
  doc.text(paymentText, marginX, y);
  y += 6;
  if (order.note) {
    const note = doc.splitTextToSize(`Observação: ${order.note}`, 180);
    doc.text(note, marginX, y);
    y += note.length * 5;
  }
  y += 6;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(`Total: ${brl(order.total)}`, marginX, y);
  return doc;
}

export function downloadOrderPdf(order: Order, items: OrderItem[], opts: { customerName?: string } = {}) {
  buildOrderPdf(order, items, opts).save(`Pedido-${order.orderNumber || "pre-pedido"}.pdf`);
}

/**
 * Manda o espelho para o cliente: no celular abre a tela de compartilhar com o PDF anexado (escolhe WhatsApp e o contato).
 * Onde o navegador não compartilha arquivo (computador), baixa o PDF e abre o WhatsApp com a mensagem para anexar.
 */
export async function shareOrderPdf(order: Order, opts: { customerName?: string; phone?: string } = {}): Promise<"shared" | "fallback" | "cancelled"> {
  const doc = buildOrderPdf(order, order.items, opts);
  const fileName = `Pedido-${order.orderNumber || "pre-pedido"}.pdf`;
  const text = `Espelho do pedido ${order.orderNumber || ""}${opts.customerName ? ` - ${opts.customerName}` : ""} · Total ${brl(order.total)}`.replace(/\s+/g, " ").trim();
  const file = new File([doc.output("blob")], fileName, { type: "application/pdf" });
  const nav = typeof navigator !== "undefined" ? (navigator as Navigator & { canShare?: (d: ShareData) => boolean }) : null;
  if (nav?.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: fileName, text });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
    }
  }
  doc.save(fileName);
  const digits = (opts.phone ?? "").replace(/\D/g, "");
  const to = digits ? (digits.startsWith("55") ? digits : `55${digits}`) : "";
  window.open(`https://wa.me/${to}?text=${encodeURIComponent(`${text}\n(PDF do pedido em anexo)`)}`, "_blank", "noopener");
  return "fallback";
}
