import type { SubTab } from "@/components/logistica/EmConstrucao";

// Abas internas de Logística → Controle de estoque.
export const ESTOQUE_ABAS: SubTab[] = [
  { href: "/logistica/estoque", label: "Saldo e movimentos" },
  { href: "/logistica/estoque/ajuste", label: "Ajuste de estoque" },
];
