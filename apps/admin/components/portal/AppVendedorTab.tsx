"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { APP_VENDEDOR_VERSION, APP_VENDEDOR_VERSIONS } from "@/lib/app-vendedor-versao";
import { useStoreBrand } from "@/lib/use-store-brand";

// Portal de vendas -> App do vendedor: o link para o vendedor instalar o app (PWA, sem loja de apps), com QR Code,
// copiar e mandar pelo WhatsApp, o passo a passo de instalação e o histórico de versões.
// O endereço é o do próprio painel desta empresa (cada empresa tem o seu), então o link sempre abre a empresa certa.
export function AppVendedorTab() {
  const brand = useStoreBrand("admin");
  const [url, setUrl] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const link = `${window.location.origin}/vendedor/entrar`;
    setUrl(link);
    QRCode.toDataURL(link, { width: 220, margin: 1, color: { dark: "#021f33", light: "#ffffff" } })
      .then(setQr)
      .catch(() => setQr(null));
  }, []);

  const message = `Olá! Instale o app de vendas${brand ? ` da ${brand.storeName}` : ""} pelo link: ${url}\n\nAndroid (Chrome): abra o link e toque no botão "Instalar o app no celular" (ou ⋮ > Instalar app). Não use a seta de baixar do Chrome: ela só salva uma cópia da página. iPhone (Safari): abra o link, toque em Compartilhar e em "Adicionar à Tela de Início". Entre com o seu e-mail e senha.`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copie o link:", url);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] max-w-5xl">
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex items-start gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/vendedor-icon-192.png" alt="" width={56} height={56} className="w-14 h-14 rounded-xl" />
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-slate-900">App de vendas</h2>
            <p className="text-sm text-slate-500">
              Versão {APP_VENDEDOR_VERSION} · instala pelo link, sem loja de apps, e funciona sem internet.
            </p>
          </div>
        </div>

        <label className="block text-xs font-medium text-slate-500 mt-5 mb-1">Link para o vendedor</label>
        <div className="flex gap-2">
          <input readOnly value={url} onFocus={(e) => e.target.select()} className="flex-1 min-w-0 border border-slate-300 rounded-md px-3 py-2 text-sm bg-slate-50 font-mono" />
          <button type="button" onClick={copy} className="shrink-0 border border-slate-300 rounded-md px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            {copied ? "Copiado ✓" : "Copiar"}
          </button>
        </div>
        <div className="flex flex-wrap gap-2 mt-3">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noreferrer"
            className="bg-[#25D366] hover:brightness-95 text-white text-sm font-semibold px-4 py-2 rounded-md"
          >
            Enviar pelo WhatsApp
          </a>
          <a href={url || "#"} target="_blank" rel="noreferrer" className="border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium px-4 py-2 rounded-md">
            Abrir o app
          </a>
        </div>

        <div className="flex flex-wrap items-center gap-5 mt-5 pt-5 border-t border-slate-100">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="QR Code do link do app de vendas" width={150} height={150} className="w-[150px] h-[150px] border border-slate-200 rounded-lg" />
          ) : (
            <div className="w-[150px] h-[150px] border border-slate-200 rounded-lg" />
          )}
          <div className="text-sm text-slate-600 flex-1 min-w-[14rem] space-y-2">
            <p className="font-medium text-slate-900">Como o vendedor instala</p>
            <p>
              <b>Android (Chrome):</b> abre o link (ou lê o QR Code com a câmera) e toca em <b>Instalar</b>.
            </p>
            <p>
              <b>iPhone (Safari):</b> abre o link, toca em <b>Compartilhar</b> e em <b>Adicionar à Tela de Início</b>.
            </p>
            <p>Entra com o mesmo e-mail e senha criados em Configurações → Equipe. O perfil precisa do acesso ao app.</p>
          </div>
        </div>
        {qr && (
          <a href={qr} download="qrcode-app-vendas.png" className="inline-block mt-3 text-sm font-medium text-brand-700">
            Baixar QR Code (para imprimir)
          </a>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-lg font-semibold text-slate-900">Versões</h2>
        <p className="text-sm text-slate-500 mb-4">
          O app se atualiza sozinho quando o vendedor abre com internet. Se aparecer a versão antiga, é só fechar e abrir de novo.
        </p>
        <ol className="space-y-4">
          {APP_VENDEDOR_VERSIONS.map((v, i) => (
            <li key={v.version} className="border-l-4 pl-3" style={{ borderColor: i === 0 ? "#067A45" : "#CBD5E1" }}>
              <p className="text-sm font-semibold text-slate-900">
                Versão {v.version}
                {i === 0 && <span className="ml-2 text-[11px] font-semibold text-[#067A45] bg-[#D6F5E5] rounded-full px-2 py-0.5">atual</span>}
                <span className="ml-2 text-xs font-normal text-slate-500">{v.date.split("-").reverse().join("/")}</span>
              </p>
              <ul className="list-disc pl-5 mt-1 text-sm text-slate-600 space-y-0.5">
                {v.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
