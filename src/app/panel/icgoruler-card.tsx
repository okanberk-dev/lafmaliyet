"use client";

import { ChevronDown, ChevronRight, Lightbulb, TrendingDown, TrendingUp } from "lucide-react";
import { useState, type ReactNode } from "react";

import { ActivityItem, ActivityList } from "@/components/ui/activity";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { TONE_ICON, TONE_TILE, type NoticeTone } from "@/components/ui/notice";
import { ICGORU_ESIK, type Icgoru } from "@/lib/calc/icgoruler";
import { cn } from "@/lib/utils";

/** Satırın kuyusu ve ikonu: kötü haber önemine göre kırmızı ya da turuncu, iyi haber yeşil; ikon yönü de söyler (renk tek başına anlam taşımaz) */
function look(x: Icgoru): { tone: NoticeTone; icon: ReactNode } {
  if (x.ton === "iyi") return { tone: "good", icon: <TrendingUp /> };
  const bad = x.onem === "yuksek";
  const down = x.tur === "ciro-hafta" || x.tur === "ciro-yil" || x.tur === "fis";
  const tone: NoticeTone = bad ? "bad" : "warn";
  // Uyarı ikonu ortak tondan (Notice ile aynı ikon; elle uyarı ikonu yazılmaz)
  const ToneIcon = TONE_ICON[tone];
  return { tone, icon: down ? <TrendingDown /> : <ToneIcon /> };
}

const ONEM_ETIKET = { yuksek: "Önemli", orta: "Dikkat", dusuk: "Bilgi" } as const;

/** Tutarlarda "₺" satır başına tek başına düşmesin (bölünmez boşluk; Dikkat edilmesi gerekenler kartıyla aynı) */
const keepUnit = (text: string) => text.replace(/ ₺/g, " ₺");

function Satir({ x, kisa }: { x: Icgoru; kisa: boolean }) {
  const { tone, icon } = look(x);
  return (
    <ActivityItem
      wrap
      icon={icon}
      well={TONE_TILE[tone]}
      title={
        <>
          <span className="sr-only">{ONEM_ETIKET[x.onem]}: </span>
          {keepUnit(x.baslik)}
        </>
      }
      description={
        <>
          <span className="block font-medium text-ink-soft tabular">{keepUnit(x.rakam)}</span>
          {kisa ? null : <span className="mt-0.5 block">{keepUnit(x.neden)}</span>}
          {kisa ? null : <span className="mt-0.5 block text-ink-quiet">Nereye bak: {x.bak}</span>}
        </>
      }
      href={x.href}
      dot={x.onem === "yuksek" ? "danger" : undefined}
      aside={<ChevronRight size={16} className="text-ink-quiet" aria-hidden="true" />}
    />
  );
}

/**
 * "İçgörüler" kartı (AI1-a, docs/ICGORULER.md): kurallarla çıkan kısa notlar (başlık, rakam, neden, nereye bak), en önemli
 * `ICGORU_ESIK.kartta` tanesi görünür, kalanı "tümü" ile açılır. `kisa` (Bugün): yalnız en önemli `ICGORU_ESIK.bugun` başlık ve
 * rakamı, neden ve bağlantı satırı olmadan, altında Genel bakış'a bağlantı. Veri yoksa kart boş durum metniyle çizilir
 * (`veri`: kasa satırı var mı); hiçbir durumda hata vermez.
 */
export function IcgoruKarti({ items, veri, kisa = false, ozet = null, className }: { items: Icgoru[]; veri: boolean; kisa?: boolean; ozet?: string | null; className?: string }) {
  const [open, setOpen] = useState(false);
  const first = kisa ? ICGORU_ESIK.bugun : ICGORU_ESIK.kartta;
  const visible = open && !kisa ? items : items.slice(0, first);
  const hidden = items.length - visible.length;
  const important = items.filter((x) => x.onem === "yuksek").length;

  return (
    <Card className={className}>
      <CardHeader
        icon={<Lightbulb />}
        title="İçgörüler"
        description={<span className="max-sm:hidden">{kisa ? "Son günlerin en önemli notları." : "Son günlerin rakamlarından otomatik çıkarılan notlar; seçili aydan bağımsızdır."}</span>}
        meta={
          items.length ? (
            <>
              <span className="tabular">{items.length} not</span>
              {important ? (
                <>
                  <span className="text-ink-quiet">·</span>
                  <span className="font-medium text-bad tabular">{important} önemli</span>
                </>
              ) : null}
            </>
          ) : null
        }
      />
      <CardContent className="pb-3">
        {/* Günlük yapay zekâ özeti (AI1 Katman 2): yalnız aşağıdaki notlardan, günde bir kez */}
        {ozet && !kisa ? (
          <div className="mb-3 rounded-xl bg-panel px-3.5 py-3">
            <p className="text-[13px] leading-5 text-ink">{ozet}</p>
            <p className="mt-1 text-[11px] text-ink-quiet">Günün özeti · yapay zekâ, yalnız aşağıdaki notlardan yazdı</p>
          </div>
        ) : null}
        {visible.length ? (
          <ActivityList>
            {visible.map((x) => (
              <Satir key={x.id} x={x} kisa={kisa} />
            ))}
          </ActivityList>
        ) : (
          <p className="px-1 pb-2 text-[13px] leading-5 text-ink-mute">
            {veri
              ? "Şu an öne çıkan bir değişiklik yok: son günler öncekilerle benzer."
              : "Karşılaştırma yapacak kadar kasa verisi henüz yok; birkaç hafta rapor girilince notlar burada görünür."}
          </p>
        )}
        {kisa && items.length ? (
          <ButtonLink href="/panel" variant="ghost" size="sm" className="mt-1 pointer-coarse:h-11">
            {items.length > first ? `Tüm ${items.length} not Genel bakış'ta` : "Genel bakış'ta ayrıntısı"}
          </ButtonLink>
        ) : null}
        {!kisa && (hidden > 0 || (open && items.length > first)) ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="mt-1 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium text-ink-mute transition-colors hover:bg-ink/[0.05] hover:text-ink pointer-coarse:h-11"
          >
            <ChevronDown size={15} aria-hidden="true" className={cn("transition-transform", open && "rotate-180")} />
            {open ? "Daha az göster" : `Tümü (${hidden} not daha)`}
          </button>
        ) : null}
      </CardContent>
    </Card>
  );
}
