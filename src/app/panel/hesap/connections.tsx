"use client";

import { ChevronDown, Copy, PlugZap } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { hesapMetin } from "@/app/panel/hesap/hesap-metin";
import { useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardContent, CardFooter, CardHeader, Well } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { CallView, ConnectionView } from "@/lib/mcp/oauth";
import { revokeAllConnections, revokeConnection } from "@/server/actions/mcp";

/**
 * Hesabım › Bağlı uygulamalar (yalnız yönetici; docs/CLAUDE-BAGLANTISI.md): Claude'un panele salt okunur bağlantıları,
 * kaldırma ve son sorular. Bağlantı kaldırılınca Claude'un anahtarları hemen geçersiz olur; yeniden bağlamak için
 * Claude'da "Bağlan" gerekir. Bu bileşen istemci kimliğini ya da anahtarı hiç almaz.
 */
export function ConnectionsCard({ rows, calls, mcpUrl }: { rows: ConnectionView[]; calls: CallView[]; mcpUrl: string }) {
  const m = useMetin(hesapMetin);
  const [confirm, setConfirm] = useState<ConnectionView | "all" | null>(null);
  const [pending, start] = useActionTransition();

  function run() {
    const target = confirm;
    if (!target) return;
    start(async () => {
      const res = target === "all" ? await revokeAllConnections() : await revokeConnection(target.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setConfirm(null);
      toast.success(target === "all" ? m.bagli.kaldirildiCok : m.bagli.kaldirildi);
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(mcpUrl);
      toast.success(m.bagli.adresKopyalandi);
    } catch {
      toast.error(m.bagli.adresKopyalanamadi);
    }
  }

  return (
    <>
      <CardHeader
        icon={<PlugZap />}
        title={m.bagli.baslik}
        description={m.bagli.aciklama}
      />
      <CardContent className="space-y-3">
        {rows.length ? (
          <ul className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
            {rows.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold break-words text-ink">{r.label}</span>
                    <Badge tone="gray">{r.host}</Badge>
                  </p>
                  {/* Telefonda satır yalnız ayraçlarda kırılır ("Son kullanım" ile tarihi ayrılmaz) */}
                  <p className="mt-1 text-[13px] leading-5 text-ink-mute">
                    <span className="whitespace-nowrap">
                      {m.bagli.baglandi} <span className="tabular">{r.connected}</span>
                    </span>{" "}
                    ·{" "}
                    <span className="whitespace-nowrap">
                      {r.lastUsed ? (
                        <>
                          {m.bagli.sonKullanim} <span className="tabular">{r.lastUsed}</span>
                        </>
                      ) : (
                        m.bagli.kullanilmadi
                      )}
                    </span>{" "}
                    ·{" "}
                    <span className="whitespace-nowrap">
                      {m.bagli.sonaErer} <span className="tabular">{r.expires}</span>
                    </span>
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0 text-bad hover:bg-bad-soft hover:text-bad max-sm:h-11"
                  disabled={pending}
                  onClick={() => setConfirm(r)}
                  aria-label={m.bagli.kaldirAd(r.label, r.host)}
                >
                  {m.bagli.kaldir}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <p className="text-sm text-ink-soft">{m.bagli.yok}</p>
            <Well className="space-y-3 text-sm leading-6 text-ink-soft ring-1 ring-line">
              {/* Claude'un menü adları İngilizce (Anthropic'in belgesindeki gibi); bağlantı doğrudan o sayfayı açar */}
              <p>
                {m.bagli.nasil1}{" "}
                <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener noreferrer" className="font-semibold whitespace-nowrap text-ink underline underline-offset-2">
                  {/* dil-sabit: Claude'daki düğmenin adı */ "Customize › Connectors"}
                </a>{" "}
                {m.bagli.nasil2} <strong className="font-semibold text-ink">{/* dil-sabit: Claude'daki düğmenin adı */ "Add custom connector"}</strong> {m.bagli.nasil3}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {/* Adres tek satırda, sığmazsa kayar (ortadan bölünmez); telefonda kendi satırında, Kopyala altında */}
                <code className="scroll-thin min-w-0 flex-1 overflow-x-auto rounded-xl bg-panel px-3 py-2 font-mono text-[13px] whitespace-nowrap text-ink select-all max-sm:basis-full">
                  {mcpUrl}
                </code>
                <Button variant="secondary" size="sm" onClick={copy}>
                  <Copy size={14} /> {m.kopyala}
                </Button>
              </div>
              {/* Yardım'daki soru aramayla açılır (?ara=, ilk eşleşen cevap açık gelir) */}
              <Link
                href={`/panel/yardim?ara=${encodeURIComponent("Claude'dan panele")}`}
                className="inline-flex min-h-11 items-center font-medium text-ink underline underline-offset-2 sm:min-h-0"
              >
                {m.bagli.yardim}
              </Link>
            </Well>
          </>
        )}

        {rows.length || calls.length ? (
          <details className="group/calls rounded-card bg-surface ring-1 ring-line">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-card px-4 py-2.5 text-sm font-medium text-ink outline-none select-none focus-visible:ring-2 focus-visible:ring-accent/50 [&::-webkit-details-marker]:hidden">
              {m.bagli.sonSorular(calls.length)}
              <ChevronDown size={16} className="shrink-0 text-ink-quiet transition-transform group-open/calls:rotate-180" aria-hidden="true" />
            </summary>
            {calls.length ? (
              <ul className="divide-y divide-ink/[0.06] px-4 pb-2">
                {calls.map((c, i) => (
                  <li key={i} className="flex items-start justify-between gap-3 py-2 text-[13px] leading-5">
                    <span className="min-w-0 break-words text-ink-soft">
                      <span className="tabular text-ink-mute">{c.when}</span> · {c.summary}
                    </span>
                    {c.ok ? null : (
                      <Badge tone="red" className="shrink-0">
                        {m.bagli.hata}
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 pb-3 text-[13px] text-ink-mute">{m.bagli.soruYok}</p>
            )}
          </details>
        ) : null}

        <p className="text-[13px] leading-5 text-pretty text-ink-mute">
          {m.bagli.kapanir}
        </p>
      </CardContent>
      {rows.length >= 2 ? (
        <CardFooter>
          <span>{m.bagli.uygulama(rows.length)}</span>
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => setConfirm("all")} className="max-sm:h-11">
            {m.bagli.hepsiniKaldir}
          </Button>
        </CardFooter>
      ) : null}

      <ConfirmDialog
        open={confirm !== null}
        onClose={() => (pending ? undefined : setConfirm(null))}
        onConfirm={run}
        pending={pending}
        title={confirm === "all" ? m.bagli.soruCok : m.bagli.soruTek}
        description={
          confirm === "all"
            ? m.bagli.okuyamazCok(rows.length)
            : m.bagli.okuyamazTek
        }
        confirmLabel={confirm === "all" ? m.bagli.hepsiniKaldir : m.bagli.baglantiyiKaldir}
      />
    </>
  );
}
