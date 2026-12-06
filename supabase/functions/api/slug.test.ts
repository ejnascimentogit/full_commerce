import { describe, expect, it } from "vitest";
import { slugify, uniqueSlug } from "./slug";

describe("slugify", () => {
  it("tira acento, espaço e símbolos", () => {
    expect(slugify("Óculos de Grau")).toBe("oculos-de-grau");
    expect(slugify("  Óculos  Esportivo! ")).toBe("oculos-esportivo");
    expect(slugify("Lentes & Acessórios (2024)")).toBe("lentes-acessorios-2024");
  });
  it("devolve vazio quando não sobra nada", () => {
    expect(slugify("???")).toBe("");
  });
});

describe("uniqueSlug", () => {
  it("usa o slug base quando está livre", () => {
    expect(uniqueSlug("oculos-de-grau", [])).toBe("oculos-de-grau");
  });
  it("acrescenta número quando já existe, inclusive o slug vazio antigo", () => {
    expect(uniqueSlug("oculos", ["oculos"])).toBe("oculos-2");
    expect(uniqueSlug("oculos", ["oculos", "oculos-2"])).toBe("oculos-3");
    expect(uniqueSlug("", [""])).toBe("departamento");
  });
  it("nunca devolve vazio", () => {
    expect(uniqueSlug("", [])).toBe("departamento");
  });
});
