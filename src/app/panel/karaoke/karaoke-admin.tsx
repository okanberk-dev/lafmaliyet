"use client";

import { BarChart3, ExternalLink, Grid3x3, History, Plug, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { refreshLive } from "@/components/panel/live/store";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { KeyValue, Stat } from "@/components/ui/misc";
import { Notice, NoticeTech } from "@/components/ui/notice";
import type { MonthStats } from "@/lib/karaoke/month";
import { dayLabel, isHold, isLive, isNoShow, sessionEnd, sessionStart, timeRange, type KaraokeSessionDTO } from "@/lib/karaoke/session";
import { karaokeErrorText } from "@/lib/karaoke/sync-text";
import { cn } from "@/lib/utils";
import type { SyncState } from "@/server/karaoke/sync";
import { syncKaraokeNow } from "@/server/actions/karaoke";

import { GuestCount } from "./guest-count";
import { karaokeMetin } from "./karaoke-metin";

export type { MonthStats } from "@/lib/karaoke/month";

/**
 * Yöneticinin karaoke takibi: bu ayın özeti (rezervasyon, saat, ciro, iptal, gelmeyen, rezervasyonsuz oturum), son 30 günün
 * oturumları ve laffogato.net bağlantısının durumu. Rezervasyonu onaylama, iptal ve iade sitenin panelinde kalır.
 */
export function KaraokeAdmin({
  history,
  stats,
  monthLabel,
  sync,
  configured,
  devices,
  siteAdminBase,
  sitePanelUrl,
  nowMs,
}: {
  history: KaraokeSessionDTO[];
  stats: MonthStats;
  monthLabel: string;
  sync: SyncState | null;
  configured: boolean;
  devices: number;
  siteAdminBase: string;
  /** Sitenin yönetim paneli (…/admin): bağlantının öbür ucu */
  sitePanelUrl: string;
  /** Sayfanın çizildiği an ("Bugün", "Dün" etiketleri için) */
  nowMs: number;
}) {
  const dil = useDil();
  const m = useMetin(karaokeMetin);
  const { num, tarihSaat, tl } = useBicim();
  const [pending, start] = useActionTransition();
  const now = nowMs;

  function syncNow() {
    start(async () => {
      const res = await syncKaraokeNow();
      if (!res.ok) return void toast.error(res.error);
      toast.success(m.laffogatoNetIleEsitlendi);
      await refreshLive();
    });
  }

  const health = !configured
    ? { tone: "gray" as const, text: m.kurulmadi }
    : sync?.lastError && (!sync.lastOkAt || Date.parse(sync.lastTryAt ?? "") > Date.parse(sync.lastOkAt))
      ? { tone: "red" as const, text: m.hata }
      : sync?.lastOkAt
        ? { tone: "green" as const, text: m.bagli }
        : { tone: "amber" as const, text: m.henuzEsitlenmedi };

  return (
    <div className="grid gap-4 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-4 lg:space-y-6">
        <Card>
          <CardHeader
            icon={<BarChart3 />}
            title={m.buAy(monthLabel)}
            description={m.sitedekiRezervasyonlarIptallerVe}
            actions={
              // Gün × saat doluluğu, saat başına gelir, uzatma, son dakika iptal (docs/KARAOKE.md › Doluluk haritası)
              <ButtonLink href="/panel/karaoke/doluluk" variant="secondary" size="sm">
                <Grid3x3 size={14} aria-hidden="true" /> {m.dolulukHaritasi}
              </ButtonLink>
            }
          />
          <div className="grid grid-cols-2 gap-2 px-5 pb-5 lg:grid-cols-3">
            <Stat compact label={m.rezervasyon2} value={num(stats.reservations)} sub={m.saat2(num(stats.hours, 1))} />
            <Stat compact label={m.ciroSitede} value={tl(stats.revenueMinor / 100)} sub={m.odenenVeKasadaOdenecek} />
            <Stat compact label={m.iptal} value={num(stats.cancelled)} tone={stats.cancelled ? "warn" : "default"} />
            <Stat compact label={m.gelmedi} value={num(stats.noShows)} tone={stats.noShows ? "warn" : "default"} />
            <Stat compact label={m.rezervasyonsuzOturum} value={num(stats.walkIns)} sub={m.saat3(num(stats.walkInHours, 1))} />
          </div>
        </Card>
        <Card>
          <CardHeader icon={<History />} title={m.son30Gun} description={m.bitenVeIptalEdilen} />
          {history.length ? (
            <ul className="divide-y divide-line border-t border-line">
              {history.slice(0, 60).map((s) => (
                <li key={s.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-sm", !isLive(s) && s.source === "site" && "opacity-60")}>
                  <span className="w-[8.5rem] shrink-0 text-ink-mute tabular">
                    {dayLabel(s.date, now, dil)} {timeRange(sessionStart(s), sessionEnd(s))}
                  </span>
                  {/* Ad en az 7rem (bar ekranındaki satır gibi): dar telefonda rozet alta iner, ad harf harf kırılmaz */}
                  <span className={cn("min-w-0 grow basis-28 break-words text-ink", s.status === "cancelled" && "line-through")}>
                    {s.customerName || (s.source === "panel" ? m.rezervasyonsuz : m.isimsiz)}
                    {s.guests ? <GuestCount guests={s.guests} /> : null}
                  </span>
                  <Badge tone={s.source === "panel" ? "gray" : s.status === "cancelled" ? "red" : isHold(s) ? "gray" : isNoShow(s) ? "amber" : "green"}>
                    {s.source === "panel" ? m.panelden2 : s.status === "cancelled" ? m.iptal : isHold(s) ? m.odenmedi : isNoShow(s) ? m.gelmedi : m.rezervasyon2}
                  </Badge>
                  {/* Köşkte elle alınan rezervasyon (telefonla, kasada; ödemesi köşkte) */}
                  {s.desk === "booking" ? <Badge tone="gray">{m.elle}</Badge> : null}
                  {s.extraMinutes ? <span className="text-xs text-ink-mute">{m.dk2(s.extraMinutes)}</span> : null}
                  {s.totalMinor ? <span className="text-xs text-ink-mute tabular">{tl(s.totalMinor / 100)}</span> : null}
                  {s.externalId ? (
                    <a
                      href={`${siteAdminBase}/${encodeURIComponent(s.externalId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      // Telefonda parmakla dokunulabilsin (bar ekranındaki düğmenin ölçüsü); ekran okuyucu hangi rezervasyon olduğunu duysun
                      className="inline-flex items-center justify-center rounded-full text-ink-mute hover:text-ink pointer-coarse:size-11"
                      aria-label={m.siteninPanelindeAc(s.customerName || m.rezervasyonu)}
                      title={m.siteninPanelindeAc2}
                    >
                      <ExternalLink size={14} />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 pb-5 text-sm text-ink-mute">{m.son30GundeOturum}</p>
          )}
        </Card>
      </div>
      {/* Bağlantı uyarısının eylemi buraya iner (#baglanti) */}
      <Card id="baglanti" className="scroll-mt-20">
        <CardHeader
          icon={<Plug />}
          title={m.laffogatoNetBaglantisi}
          meta={
            <Badge tone={health.tone} dot>
              {health.text}
            </Badge>
          }
          actions={
            configured ? (
              <Button variant="secondary" size="sm" onClick={syncNow} disabled={pending}>
                <RefreshCw size={14} className={cn(pending && "animate-spin")} /> {m.simdiEsitle}
              </Button>
            ) : undefined
          }
        />
        <div className="space-y-3 px-5 pb-5 text-sm">
          {configured ? (
            <>
              <div className="divide-y divide-line rounded-card bg-surface px-4 ring-1 ring-line">
                <KeyValue className="py-2.5" label={m.sonEsitleme} value={sync?.lastOkAt ? tarihSaat(sync.lastOkAt) : "—"} />
                <KeyValue className="py-2.5" label={m.siteninSonPingi} value={sync?.lastPingAt ? tarihSaat(sync.lastPingAt) : "—"} />
                <KeyValue className="py-2.5" label={m.penceredekiRezervasyon} value={sync?.count !== null && sync?.count !== undefined ? num(sync.count) : "—"} />
                <KeyValue className="py-2.5" label={m.bildirimAlanCihaz} value={num(devices)} />
              </div>
              {health.tone === "red" && sync?.lastError ? <Notice tone="bad" size="sm" title={karaokeErrorText(sync.lastError, dil)} /> : null}
              <p className="text-[13px] leading-5 text-ink-mute">
                {m.rezervasyonSitedeDegisincePanel}
              </p>
              <a href={sitePanelUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[13px] font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink">
                {m.laffogatoNetPaneli} <ExternalLink size={13} aria-hidden="true" />
              </a>
            </>
          ) : (
            // Kurulum adımları geliştirici içindir (durum başlıktaki rozette, sonucu sayfanın başındaki uyarıda); tam
            // talimatın evi Ayarlar › laffogato.net
            <NoticeTech
              tech={
                <ol className="list-decimal space-y-1.5 pl-5">
                  <li>{m.gucluBirAnahtarUretin}</li>
                  <li>{m.vercelDeIkiProjeye}</li>
                  <li>{m.buSayfayiYenileyinSimdi}</li>
                </ol>
              }
            />
          )}
        </div>
      </Card>
    </div>
  );
}
