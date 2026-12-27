"use client";

import { ChevronDown, ChevronRight, Lightbulb, TrendingDown, TrendingUp } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { OneriSeridi } from "@/components/panel/assistant/oneri-seridi";
import { ActivityItem, ActivityList } from "@/components/ui/activity";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { TONE_ICON, TONE_TILE, type NoticeTone } from "@/components/ui/notice";
import type { OneriEylemleri } from "@/lib/assistant/oneri";
import { ICGORU_ESIK, type Icgoru } from "@/lib/calc/icgoruler";
import { paraBicimi } from "@/lib/format";
import { icgoruMetin } from "@/lib/icgoru-metin";
import { cn } from "@/lib/utils";

/** Satırın kuyusu ve ikonu: kötü haber önemine göre kırmızı ya da turuncu, iyi haber yeşil, karaokenin fırsat notu bilgi tonunda; ikon yönü de söyler (renk tek başına anlam taşımaz) */
function look(x: Icgoru): { tone: NoticeTone; icon: ReactNode } {
  if (x.ton === "iyi") return { tone: "good", icon: <TrendingUp /> };
  if (x.tur === "karaoke-bos") return { tone: "neutral", icon: <TONE_ICON.neutral /> };
  const bad = x.onem === "yuksek";
  const down = x.tur === "ciro-hafta" || x.tur === "ciro-yil" || x.tur === "fis";
  const tone: NoticeTone = bad ? "bad" : "warn";
  // Uyarı ikonu ortak tondan (Notice ile aynı ikon; elle uyarı ikonu yazılmaz)
  const ToneIcon = TONE_ICON[tone];
  return { tone, icon: down ? <TrendingDown /> : <ToneIcon /> };
}

/**
 * Tutarlarda para işareti satır başına tek başına düşmesin (bölünmez boşluk; Dikkat edilmesi gerekenler kartıyla aynı).
 * İşaret notları yazan şubenin para biriminden (`simge`: Türk lirasında bugünkü gibi, KES'te "KES"; bilinmeyende dokunulmaz)
 */
const keepUnit = (text: string, simge: string) => (simge ? text.replaceAll(` ${simge}`, `\u00a0${simge}`) : text);

function Satir({ x, kisa, simge, kapali, eylemler }: { x: Icgoru; kisa: boolean; simge: string; kapali: boolean; eylemler?: OneriEylemleri }) {
  const m = useMetin(icgoruMetin).kart;
  const { tone, icon } = look(x);
  return (
    <ActivityItem
      wrap
      icon={icon}
      well={TONE_TILE[tone]}
      title={
        <>
          <span className="sr-only">{m.onem[x.onem]}: </span>
          {keepUnit(x.baslik, simge)}
        </>
      }
      description={
        <>
          <span className="block font-medium text-ink-soft tabular">{keepUnit(x.rakam, simge)}</span>
          {kisa ? null : <span className="mt-0.5 block">{keepUnit(x.neden, simge)}</span>}
          {kisa || kapali ? null : <span className="mt-0.5 block text-ink-quiet">{m.nereyeBak(x.bak)}</span>}
        </>
      }
      href={kapali ? undefined : x.href}
      dot={x.onem === "yuksek" ? "danger" : undefined}
      aside={kapali ? undefined : <ChevronRight size={16} className="text-ink-quiet" aria-hidden="true" />}
      // Asistanın önerisi (AS1-7): yalnız kartın tam hâlinde, sunucunun bu kişiye seçtiği öneride (günde en çok 3) ve
      // sayfa düğmelerin eylemlerini verdiyse
      footer={!kisa && x.oneri && eylemler ? <OneriSeridi oneri={x.oneri} eylemler={eylemler} /> : undefined}
    />
  );
}

/**
 * "İçgörüler" kartı (AI1-a, docs/ICGORULER.md): kurallarla çıkan kısa notlar (başlık, rakam, neden, nereye bak), en önemli
 * `ICGORU_ESIK.kartta` tanesi görünür, kalanı "tümü" ile açılır. `kisa` (Bugün): yalnız en önemli `ICGORU_ESIK.bugun` başlık ve
 * rakamı, neden ve bağlantı satırı olmadan, altında Genel bakış'a bağlantı. Veri yoksa kart boş durum metniyle çizilir
 * (`veri`: kasa satırı var mı); hiçbir durumda hata vermez. `birim`: notların para birimi, içgörüleri okuyan kapsamınki
 * (sunucudan metin olarak; biçimleyici işlevi sunucudan istemciye geçmez). Önerisi olan içgörünün altında "Asistanın
 * önerisi" (AS1-7, oneri-seridi.tsx): yalnız tam hâlde ve `oneriEylemleri` verilmişse (sayfa sunucu eylemlerini prop olarak
 * verir; kart sunucu modülü içe aktarmaz); hangi önerinin görüneceğini sunucu seçer (src/server/asistan-onerisi.ts).
 * `kapaliAdresler`: kişiye kapalı ekranların adresleri (şubelerle sınırlı yönetici); o not bağlantısız çizilir.
 */
export function IcgoruKarti({
  items,
  veri,
  birim,
  kisa = false,
  ozet = null,
  className,
  oneriEylemleri,
  kapaliAdresler = [],
}: {
  items: Icgoru[];
  veri: boolean;
  birim: string;
  kisa?: boolean;
  ozet?: string | null;
  className?: string;
  oneriEylemleri?: OneriEylemleri;
  kapaliAdresler?: readonly string[];
}) {
  const m = useMetin(icgoruMetin).kart;
  const dil = useDil();
  const [open, setOpen] = useState(false);
  const { simge } = paraBicimi(birim);
  const first = kisa ? ICGORU_ESIK.bugun : ICGORU_ESIK.kartta;
  const visible = open && !kisa ? items : items.slice(0, first);
  const hidden = items.length - visible.length;
  const important = items.filter((x) => x.onem === "yuksek").length;

  return (
    <Card lang={dil} className={className}>
      <CardHeader
        icon={<Lightbulb />}
        title={m.baslik}
        description={<span className="max-sm:hidden">{kisa ? m.aciklamaKisa : m.aciklama}</span>}
        meta={
          items.length ? (
            <>
              <span className="tabular">{m.notSayisi(items.length)}</span>
              {important ? (
                <>
                  <span className="text-ink-quiet">·</span>
                  <span className="font-medium text-bad tabular">{m.onemliSayisi(important)}</span>
                </>
              ) : null}
            </>
          ) : null
        }
      />
      <CardContent className="pb-3">
        {/* Günlük yapay zekâ özeti (AI1 Katman 2): yalnız aşağıdaki notlardan, günde bir kez */}
        {ozet && !kisa ? (
          <div className="mb-3 rounded-card bg-panel px-3.5 py-3">
            <p className="text-[13px] leading-5 text-ink">{ozet}</p>
            <p className="mt-1 text-[11px] text-ink-quiet">{m.ozetNotu}</p>
          </div>
        ) : null}
        {visible.length ? (
          <ActivityList>
            {visible.map((x) => (
              <Satir key={x.id} x={x} kisa={kisa} simge={simge} kapali={kapaliAdresler.includes(x.href)} eylemler={oneriEylemleri} />
            ))}
          </ActivityList>
        ) : (
          <p className="px-1 pb-2 text-[13px] leading-5 text-ink-mute">
            {veri ? m.bos : m.veriYok}
          </p>
        )}
        {kisa && items.length ? (
          <ButtonLink href="/panel" variant="ghost" size="sm" className="mt-1 pointer-coarse:h-11">
            {items.length > first ? m.hepsiGenelBakista(items.length) : m.ayrintiGenelBakista}
          </ButtonLink>
        ) : null}
        {!kisa && (hidden > 0 || (open && items.length > first)) ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="mt-1 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ink-mute transition-colors hover:bg-ink/[0.05] hover:text-ink pointer-coarse:h-11"
          >
            <ChevronDown size={15} aria-hidden="true" className={cn("transition-transform", open && "rotate-180")} />
            {open ? m.dahaAz : m.tumu(hidden)}
          </button>
        ) : null}
      </CardContent>
    </Card>
  );
}
