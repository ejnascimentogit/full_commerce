import { redirect } from "next/navigation";

// A Início mora em /vendedor/inicio pra ficar dentro do escopo do service worker (/vendedor/) e abrir sem internet.
export default function VendedorHome() {
  redirect("/vendedor/inicio");
}
