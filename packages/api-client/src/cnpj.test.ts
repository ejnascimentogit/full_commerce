import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanCompanyName, lookupCnpj } from "./cnpj";

const CNPJ_VALIDO = "11.222.333/0001-81";

describe("lookupCnpj", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("não chama a rede com CNPJ incompleto ou inválido", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await lookupCnpj("123")).toBeNull();
    expect(await lookupCnpj("11.111.111/1111-11")).toBeNull();
    expect(await lookupCnpj("")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("mapeia os dados da Receita e normaliza os campos", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        razao_social: "STUDIO OPTICO LTDA",
        nome_fantasia: "Studio Óptico",
        email: "CONTATO@STUDIO.COM.BR",
        ddd_telefone_1: "8133334444",
        cep: "50030230",
        descricao_tipo_de_logradouro: "RUA",
        logradouro: "DAS FLORES",
        numero: "100",
        complemento: "SALA 2",
        bairro: "BOA VISTA",
        municipio: "RECIFE",
        uf: "PE",
        descricao_situacao_cadastral: "ATIVA",
        cnae_fiscal_descricao: "Comércio varejista de artigos de óptica",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const r = await lookupCnpj(CNPJ_VALIDO);
    expect(fetchMock).toHaveBeenCalledWith("https://brasilapi.com.br/api/cnpj/v1/11222333000181");
    expect(r).toEqual({
      legalName: "STUDIO OPTICO LTDA",
      tradeName: "Studio Óptico",
      email: "contato@studio.com.br",
      phone: "8133334444",
      zipCode: "50030230",
      street: "RUA DAS FLORES",
      number: "100",
      complement: "SALA 2",
      neighborhood: "BOA VISTA",
      city: "RECIFE",
      state: "PE",
      status: "ATIVA",
      activity: "Comércio varejista de artigos de óptica",
      zipFromAddress: false,
      addressFromZip: false,
    });
  });

  it("devolve null quando o CNPJ não existe, o serviço falha ou a rede cai", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }));
    expect(await lookupCnpj(CNPJ_VALIDO)).toBeNull();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ message: "CNPJ não encontrado" }) }));
    expect(await lookupCnpj(CNPJ_VALIDO)).toBeNull();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("rede")));
    expect(await lookupCnpj(CNPJ_VALIDO)).toBeNull();
  });

  it("completa a rua pelo CEP quando a Receita traz o CEP mas deixa a rua em branco", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("brasilapi")) {
        return { ok: true, json: async () => ({ razao_social: "X LTDA", cep: "54250603", logradouro: "", numero: "", bairro: "CAVALEIRO", municipio: "JABOATAO DOS GUARARAPES", uf: "PE" }) };
      }
      return { ok: true, json: async () => ({ logradouro: "Rua Exemplo", bairro: "Cavaleiro", localidade: "Jaboatão dos Guararapes", uf: "PE" }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    const r = await lookupCnpj(CNPJ_VALIDO);
    expect(r?.street).toBe("Rua Exemplo");
    expect(r?.addressFromZip).toBe(true);
    expect(r?.neighborhood).toBe("CAVALEIRO");
    expect(fetchMock).toHaveBeenCalledWith("https://viacep.com.br/ws/54250603/json/");
  });

  it("acha o CEP pelo endereço quando a Receita não traz o CEP", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("brasilapi")) {
        return { ok: true, json: async () => ({ razao_social: "X LTDA", logradouro: "DAS FLORES", descricao_tipo_de_logradouro: "RUA", municipio: "RECIFE", uf: "PE" }) };
      }
      return { ok: true, json: async () => [{ cep: "50030-230" }] };
    });
    vi.stubGlobal("fetch", fetchMock);
    const r = await lookupCnpj(CNPJ_VALIDO);
    expect(r?.zipCode).toBe("50030230");
    expect(r?.zipFromAddress).toBe(true);
  });
});

describe("cleanCompanyName", () => {
  it("tira o número do CNPJ do começo da razão social de MEI", () => {
    expect(cleanCompanyName("29.488.278 JOAO DA SILVA")).toBe("JOAO DA SILVA");
    expect(cleanCompanyName("29488278 MARIA SOUZA")).toBe("MARIA SOUZA");
    expect(cleanCompanyName("12.345.678/0001-90 - ANA LIMA")).toBe("ANA LIMA");
  });
  it("mantém razões sociais normais e o original se só sobrar número", () => {
    expect(cleanCompanyName("STUDIO OPTICO LTDA")).toBe("STUDIO OPTICO LTDA");
    expect(cleanCompanyName("29488278")).toBe("29488278");
  });
});

describe("lookupCnpj: nome fantasia de reserva", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("usa a segunda fonte quando a BrasilAPI devolve o nome fantasia vazio", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("brasilapi")) return { ok: true, json: async () => ({ razao_social: "29.488.278 JOAO SILVA", nome_fantasia: null }) };
      return { ok: true, json: async () => ({ estabelecimento: { nome_fantasia: " Studio Óptico " } }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    const r = await lookupCnpj(CNPJ_VALIDO);
    expect(r?.tradeName).toBe("Studio Óptico");
    expect(fetchMock).toHaveBeenCalledWith("https://publica.cnpj.ws/cnpj/11222333000181");
  });

  it("não consulta a segunda fonte quando a BrasilAPI já trouxe o nome fantasia", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ razao_social: "X", nome_fantasia: "Loja X" }) });
    vi.stubGlobal("fetch", fetchMock);
    expect((await lookupCnpj(CNPJ_VALIDO))?.tradeName).toBe("Loja X");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("deixa em branco se a segunda fonte falhar", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("brasilapi")) return { ok: true, json: async () => ({ razao_social: "X", nome_fantasia: "" }) };
      throw new Error("limite de consultas");
    });
    vi.stubGlobal("fetch", fetchMock);
    expect((await lookupCnpj(CNPJ_VALIDO))?.tradeName).toBe("");
  });
});
