import { describe, expect, it } from "vitest";
import { isValidCPF } from "../../../packages/api-client/src/documents";
import { adminCustomerName, validCpfFromSeed } from "./test-customer";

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

describe("adminCustomerName", () => {
  it("usa o nome do administrador, sem o nome da empresa", () => {
    expect(adminCustomerName("Suporte Full-Commerce — Studio Óptico Eucência")).toBe("Suporte Full-Commerce");
    expect(adminCustomerName("Administrador")).toBe("Administrador");
    expect(adminCustomerName("")).toBe("Administrador");
  });
});
