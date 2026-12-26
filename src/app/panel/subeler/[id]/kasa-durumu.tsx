import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { asilposCardSummary } from "@/lib/asilpos/status";
import { loadAsilposCard } from "@/server/asilpos/status";
import { istekDili } from "@/server/dil";

import { GelenGunler, KasaRetleri } from "../../ayarlar/asilpos-bolumleri";
import { asilposKartMetin } from "../../ayarlar/asilpos-metin";

/**
 * Para birimi Türk lirası olmayan şubenin kasa durumu, kendi sayfasının AsilPOS kartında: o şubede Ayarlar kapalıdır, retler
 * ve gelen günler başka yerde görünmezdi (docs/ASILPOS.md › Durum ve onarım). Ayarlar kartının okuyucusu ve bölümleri; okuma
 * da silme de kendi yetkisini denetler (loadAsilposCard: kişinin şubesi, deleteAsilposDay: yönetici ve parolası). Tutar yok.
 * Okuyanın dilinde: çağıranın sayfası `DilKoku` içindedir
 */
export async function SubeKasaDurumu({ branchId, now = new Date() }: { branchId: string; now?: Date }) {
  const dil = await istekDili();
  const data = await loadAsilposCard(undefined, branchId, now).catch((e: unknown) => {
    console.error("AsilPOS durumu okunamadı", branchId, e);
    return null;
  });
  if (!data) return <Notice tone="bad" size="sm" title={asilposKartMetin(dil).kasaOkunamadi} />;
  const sum = asilposCardSummary(data, dil);
  return (
    <div className="space-y-3">
      <div className="space-y-1.5 rounded-card bg-surface px-4 py-3 text-sm ring-1 ring-line">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge tone={sum.tone} dot>
            {sum.badge}
          </Badge>
          <span className="text-ink">{sum.headline}</span>
        </p>
        {sum.lines.map((l) => (
          <p key={l} className="text-[13px] leading-5 text-pretty text-ink-mute">
            {l}
          </p>
        ))}
        {sum.raporNotu ? <p className="text-[13px] leading-5 text-pretty text-ink-mute">{sum.raporNotu}</p> : null}
      </div>
      <KasaRetleri data={data} now={now} dil={dil} />
      <GelenGunler data={data} dil={dil} />
    </div>
  );
}
