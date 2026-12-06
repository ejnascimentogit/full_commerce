import { describe, expect, it } from "vitest";
import { isValidCPF } from "../../../packages/api-client/src/documents";
import { testCustomerName, validCpfFromSeed } from "./test-customer";

describe("validCpfFromSeed", () => {
  it("gera CPF válido, com 11 dígitos, para vários textos", () => {
    for (const seed of ["a", "adm_studio@fullcommerce.com.br", "12d0790f-9502-4054-943f-2eaa73c6804d", "", "0000", "zzzzzzzz"]) {
      const cpf = validCpfFromSeed(seed);
      expect(cpf).toMatch(/^\d{11}$/);
      expect(isValidCPF(cpf)).toBe(true);
    }
  });
  it("é estável e muda com o texto", () => {
    expect(validCpfFromSeed("x1")).toBe(validCpfFromSeed("x1"));
    expect(validCpfFromSeed("x1")).not.toBe(validCpfFromSeed("x2"));
  });
});

describe("testCustomerName", () => {
  it("prefixa com Teste e tira o nome da empresa", () => {
    expect(testCustomerName("Suporte Full-Commerce — Studio Óptico Eucência")).toBe("Teste — Suporte Full-Commerce");
    expect(testCustomerName("Administrador")).toBe("Teste — Administrador");
    expect(testCustomerName("")).toBe("Teste — Administrador");
  });
});
