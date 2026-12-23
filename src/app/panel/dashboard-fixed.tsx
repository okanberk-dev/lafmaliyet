import type { ReactNode } from "react";

import { Well } from "@/components/ui/card";
import { InfoTip } from "@/components/ui/info-tip";
import type { FixedMonthBreakdown } from "@/lib/calc/insights";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { genelBakisKartMetin } from "@/lib/genel-bakis-kart-metin";
import { cn } from "@/lib/utils";

/** Kuruş altı farklar yok sayılır (1 ₺'den küçük fark gösterilmez) */
export const differs = (a: number, b: number) => Math.abs(a - b) >= 1;

/** "+1.234 ₺" / "−1.234 ₺": açıklamalarda farkın yönü görünsün */
export const signedTl = (v: number, dil: Dil = "tr") => {
  const { tl } = bicim(dil);
  return `${v < 0 ? "−" : "+"}${tl(Math.abs(v))}`;
};

/**
 * Gün etkisinin adı: elle girilen açık günde "Açık gün etkisi (23 / 31 gün)"; kasa raporlarından gelen ayda takvim
 * günü (yalnız süren ayda standarttan farklı): "Ayın geçen günü (16 / 31 gün)"
 */
export function prorationLabel(f: Pick<FixedMonthBreakdown, "prorationBasis" | "prorationDays" | "dim">, dil: Dil = "tr"): string {
  const m = genelBakisKartMetin(dil);
  return m.gun(f.prorationBasis === "takvim" ? m.ayinGecenGunu : m.acikGunEtkisi, f.prorationDays, f.dim);
}

/** "Satış listesinin günleri (15 / 22 gün)": süren ayda listenin kapsamadığı günlerin sabit gideri düşülmez */
export function listShareLabel(ls: NonNullable<FixedMonthBreakdown["listShare"]>, dil: Dil = "tr"): string {
  const m = genelBakisKartMetin(dil);
  return m.satisListesininGunleriGun(ls.days, ls.of);
}

/** Net kâr ipucu: standart aylık sabit gider ile bu ay düşülen sabit gider arasındaki fark nereden geliyor */
export function fixedBreakdownText(f: FixedMonthBreakdown, dil: Dil = "tr"): string {
  const m = genelBakisKartMetin(dil);
  const { tl } = bicim(dil);
  const parts = [m.standartAylikSabitGider(tl(f.standard))];
  if (differs(f.proration, 0)) parts.push(`${prorationLabel(f, dil).toLocaleLowerCase(dil === "tr" ? "tr-TR" : "en")} ${signedTl(f.proration, dil)}`);
  // Kutudaki satırlarla aynı adlar: düzeltilen hücreler ve yalnızca bu aya yazılan satırlar ayrı
  if (differs(f.overrides, 0)) parts.push(m.gelirGiderDeDuzeltilen(signedTl(f.overrides, dil)));
  if (differs(f.manual, 0)) parts.push(m.buAyaOzelGiderler(signedTl(f.manual, dil)));
  // Aylık harcamalar standart sabit gidere girmez: ayrı satırda
  if (differs(f.expenses, 0)) parts.push(m.aylikHarcamalar2(signedTl(f.expenses, dil)));
  if (f.listShare && differs(f.listShare.amount, 0)) parts.push(`${listShareLabel(f.listShare, dil).toLocaleLowerCase(dil === "tr" ? "tr-TR" : "en")} ${signedTl(f.listShare.amount, dil)}`);
  return m.buAyDusulen(parts.join(" · "), tl(f.total));
}

/**
 * Bu ay düşülen sabit giderin kaynağı, ayrı satırlarda: standart aylık tutar (Sabit giderler + Maaşlar),
 * açık gün etkisi, Gelir-gider'de düzeltilen hücreler, bu aya özel satırlar ve aylık harcamalar. Standarttan fark yoksa
 * tek satırlık not.
 */
export function FixedReconcile({ f, dil = "tr" }: { f: FixedMonthBreakdown; dil?: Dil }) {
  const m = genelBakisKartMetin(dil);
  const { tl } = bicim(dil);
  const proration = differs(f.proration, 0);
  const overrides = differs(f.overrides, 0);
  const manual = differs(f.manual, 0);
  const expenses = differs(f.expenses, 0);
  const listShare = f.listShare && differs(f.listShare.amount, 0) ? f.listShare : null;
  const names = (xs: { label: string }[]) =>
    xs
      .slice(0, 3)
      .map((x) => x.label)
      .join(", ") + (xs.length > 3 ? "…" : "");
  // Şube seçiliyken işletme geneli giderler (Faz 5): şubenin kârına girmez, bilgi olarak toplamı
  // "Yalnız not" kipinde (İşletme geneli giderler alanı, şube ayrımı parça 6) tutar yazılmaz
  const shared = f.sharedHidden ? ` ${m.ortakGiderNotu}.` : f.shared > 0 ? m.isletmeGeneliPayiBilgi(tl(f.shared)) : "";
  if (!proration && !overrides && !manual && !expenses && !listShare) {
    return (
      <p className="text-xs leading-5 text-ink-mute">
        {m.sabitGiderlerBuAy(tl(f.standard))}
        {f.basis === "standard" ? m.acikGunSayisiGirilmedi : ""}
        {shared}
      </p>
    );
  }
  const row = (label: ReactNode, value: number, sub?: string, strong?: boolean) => (
    <div className={cn("flex items-baseline justify-between gap-4 py-1.5 text-[13px]", strong && "font-semibold")}>
      <span className="min-w-0">
        <span className={strong ? "text-ink" : "text-ink-mute"}>{label}</span>
        {sub ? <span className="block text-xs text-pretty text-ink-quiet sm:truncate" title={sub}>{sub}</span> : null}
      </span>
      <span className="text-right whitespace-nowrap text-ink tabular">{strong ? tl(value) : signedTl(value, dil)}</span>
    </div>
  );
  return (
    <Well className="px-4 py-2">
      <h3 className="flex items-center gap-1.5 pt-1 text-[13px] font-semibold text-ink">
        {m.buAyDusulenSabit}
        <InfoTip text={m.standartAylikSabitGiderSabit} />
      </h3>
      <div className="divide-y divide-line">
        <div className="flex items-baseline justify-between gap-4 py-1.5 text-[13px]">
          <span className="text-ink-mute">{m.standartAylikSabitGider2}</span>
          <span className="text-ink tabular">{tl(f.standard)}</span>
        </div>
        {proration ? row(prorationLabel(f, dil), f.proration) : null}
        {overrides ? row(m.gelirGiderDeDuzeltilenTutarlar, f.overrides, names(f.overrideRows)) : null}
        {manual ? row(m.buAyaOzelGiderlerGelir, f.manual, names(f.manualRows)) : null}
        {expenses ? row(m.aylikHarcamalar, f.expenses, names(f.lines.filter((l) => l.key.startsWith("expense:") && differs(l.value, 0)))) : null}
        {listShare ? row(listShareLabel(listShare, dil), listShare.amount, m.surenAydaYapistirilanSatis) : null}
        {row(m.buAyDusulen2, f.total, undefined, true)}
      </div>
      {shared ? <p className="pb-1 text-xs leading-5 text-ink-mute">{shared.trim()}</p> : null}
    </Well>
  );
}
