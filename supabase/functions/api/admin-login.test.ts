import { describe, expect, it } from "vitest";
import { decideAdminLogin } from "./admin-login";

describe("decideAdminLogin", () => {
  it("cria conta nova quando o e-mail não existe", () => {
    expect(decideAdminLogin("c1", null, [])).toEqual({ action: "create" });
  });

  it("reaproveita a conta existente que ainda não é admin de nenhuma empresa", () => {
    expect(decideAdminLogin("c1", { id: "u1" }, [])).toEqual({ action: "link", authUserId: "u1" });
  });

  it("recusa quando a conta já é admin desta mesma empresa", () => {
    expect(decideAdminLogin("c1", { id: "u1" }, [{ company_id: "c1" }])).toEqual({ action: "reject", code: "ALREADY_ADMIN_HERE" });
  });

  it("recusa quando a conta já é admin de outra empresa (um login = uma empresa)", () => {
    expect(decideAdminLogin("c1", { id: "u1" }, [{ company_id: "c2" }])).toEqual({ action: "reject", code: "ALREADY_ADMIN_ELSEWHERE" });
  });
});
