import { PlugZap } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { anaParaSubesi, type BranchRow } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { monthTitle, prevMonth } from "@/lib/closed-period";
import type { Dil } from "@/lib/dil";
import { subeParaBirimi } from "@/lib/para";
import { ulkeOf } from "@/lib/sube-tipi";

import { ayarMetin } from "./ayar-metin";
import { AylikKitapIndir } from "./aylik-kitap-indir";

/** Kartın başlığı (testler ve belge bu adla arar) */
export const MUHASEBE_BAGLANTISI_BASLIGI = ayarMetin.tr.muhasebe.baslik;

/** Aylık çalışma kitabının bitmiş ayları: geçen aydan geriye */
const AYLIK_KITAP_AY = 12;

/** Seçilebilen aylar: önce süren ay (gelen günlerle), sonra geçen aydan geriye 12 ay. Kendiliğinden seçili olan geçen ay */
export function aylikKitapAylari(bugun: string, dil: Dil = "tr"): { months: { month: string; title: string }[]; varsayilan: string } {
  const buAy = bugun.slice(0, 7);
  const months = [{ month: buAy, title: ayarMetin(dil).muhasebe.suruyor(monthTitle(buAy, dil)) }];
  for (let i = 0, m = prevMonth(buAy); i < AYLIK_KITAP_AY; i++, m = prevMonth(m)) months.push({ month: m, title: monthTitle(m, dil) });
  return { months, varsayilan: prevMonth(buAy) };
}

/**
 * Şube ayarları › Fatura ve muhasebe bağlantısı (KP-51 b, PN04; sahibin kararı S-07): Paraşüt kartının açılmadığı şubede
 * (`ayarKartiTipteAcik("parasut")`: ülkesi TR olmayan şube; Paraşüt Türkiye'nin muhasebe yazılımıdır) aynı yerde düz bilgi
 * kartı. Bağlantı yok ve zorunlu değil; ülkenin adı ve para birimi şubenin profilinden (sabit yazılmaz). Eylem, uyarı ya
 * da ayar yok: Türkiye şubesinde kart hiç çizilmez, sayfa bugünkü gibi.
 *
 * Aylık çalışma kitabı (KP-50, PN11; S-01): bağlantı yokken muhasebeciye giden dosya. Para birimi Türk lirası olmayan şubede ay
 * seçimi ve indirme (/api/muhasebe/yabanci-aylik): şubenin ayı, kasanın Z'lerinden, şubenin para biriminde. Aylar süren
 * ay ("devam ediyor"; dosya "Ay bitmedi" der) ve geçen aydan geriye 12 ay (Ayarlar › Muhasebe paketi'nin listesi gibi)
 */
export function MuhasebeBaglantisiCard({ branch, dil }: { branch: Pick<BranchRow, "id" | "country" | "currency">; dil: Dil }) {
  const m = ayarMetin(dil).muhasebe;
  const ulke = ulkeOf(branch.country).ad[dil];
  const birim = subeParaBirimi(branch);
  const aylikKitap = !anaParaSubesi(branch);
  const aylar = aylikKitap ? aylikKitapAylari(businessDate(), dil) : null;
  return (
    <Card id="muhasebe-baglantisi" className="scroll-mt-20">
      <CardHeader icon={<PlugZap />} title={m.baslik} description={m.aciklama} />
      <div className="space-y-2 px-5 pb-5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <Badge tone="gray" dot>
            {m.bagliDegil}
          </Badge>
          <span className="text-ink-soft">{m.istegeBagli}</span>
        </p>
        <p className="text-[13px] leading-5 text-pretty text-ink-mute">{m.metin(ulke, birim)}</p>
        {aylar ? (
          <div className="space-y-2 border-t border-line pt-3">
            <p className="text-[13px] leading-5 text-pretty text-ink-mute">{m.kitap(birim)}</p>
            <AylikKitapIndir branchId={branch.id} months={aylar.months} varsayilan={aylar.varsayilan} />
          </div>
        ) : null}
      </div>
    </Card>
  );
}
