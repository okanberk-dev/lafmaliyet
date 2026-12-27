/**
 * Raporların ekranda ve dışa aktarılan dosyada (src/app/api/export/rapor) aynı yazılan cümleleri: başlık, satır notu ve
 * rapora girmeyenlerin uyarısı tek yerde kurulur, ikisi ayrışmaz. Saf (docs/RAPORLAR.md › Dışa aktarma). Mağazanın Kaçak
 * raporununki ./kacak/magaza-notlari.ts'te (Türk lirası yazan biçimleyici oraya girmez)
 */

import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import type { ParaBicimi } from "@/lib/format";
import { iscilikMetin } from "@/lib/iscilik-metin";
import type { LeakReport } from "@/lib/kacak";
import { kayipOlcusu } from "@/lib/kayip-onleme";
import type { ComparePeriod } from "@/lib/sube-karsilastirma";
import type { LaborBranchReport, LaborReport, LaborRowShown } from "@/server/data/iscilik";
import type { LossData } from "@/server/data/kayip-onleme";
import type { BranchCompareData } from "@/server/data/sube-karsilastirma";

import { kayipMetin } from "./kayip/kayip-metin";
import { raporlarMetin } from "./raporlar-metin";

// ---------------------------------------------------------------- Şube karşılaştırma

export function donemBasligi(p: ComparePeriod, data: BranchCompareData, dil: Dil): string {
  const soz = raporlarMetin(dil);
  const { monthLabel } = bicim(dil);
  if (p.key !== "toplam") return `${monthLabel(p.key)}${p.key === data.current ? soz.buguneKadar : ""}`;
  return soz.toplamDonem(monthLabel(data.months[0]), monthLabel(data.months[data.months.length - 1]));
}

// ---------------------------------------------------------------- İşçilik / ciro

/** Satırın notu: verisi gelmeyen ve satışı olmayan günler */
export function iscilikSatirNotu(r: LaborRowShown, dil: Dil): string | null {
  const soz = iscilikMetin(dil);
  const parts: string[] = [];
  if (r.unknownDays) parts.push(r.from === r.to ? soz.veriYok : soz.gunVeriYok(r.unknownDays));
  if (r.closedDays) parts.push(r.from === r.to ? soz.satisYok : soz.gunSatisYok(r.closedDays));
  return parts.length ? parts.join(" · ") : null;
}

/** Günlerin işçiliği Gelir-gider'in personelinden ayrılıyorsa notu. Tutar yalnız yöneticide (müdürde ikisi de null: not yok) */
export function iscilikFarkNotu(b: LaborBranchReport, dil: Dil): string | null {
  if (b.daysLabor === null || b.month.labor === null || Math.abs(b.daysLabor - b.month.labor) < 1) return null;
  const { tl } = bicim(dil);
  return iscilikMetin(dil).ayinGunlerininIsciligiGelir(tl(b.daysLabor), tl(b.month.labor));
}

/** Ücreti hesaba girmeyen kişiler; herkesinki girdiyse null */
export function eksikUcretNotu(data: LaborReport, dil: Dil): { baslik: string; metin: string } | null {
  if (!data.missing.length) return null;
  const soz = iscilikMetin(dil);
  return {
    baslik: soz.kisininUcretiHesabaGirmedi(data.missing.length),
    metin: soz.uydurulmadiIscilikOldugundanAz(data.missing.map((m) => soz.ucretiHesabaGirmeyen(m.name, m.branch, m.reason === "ucret-yok" ? soz.ucretYok : soz.vardiyaBaglantisiYokCalistigi)).join(" · ")),
  };
}

// ---------------------------------------------------------------- Kaçak raporu (kafe)

/** Rapora girmeyenler ve kaçağı büyük gösterenler; hiçbiri yoksa null. `riskli`: kaçak olduğundan büyük görünebilir */
export function kacakNotlari(r: LeakReport, dil: Dil): { riskli: boolean; baslik: string; metin: string } | null {
  const soz = raporlarMetin(dil);
  const { monthLabel, num, tarih } = bicim(dil);
  const notes: string[] = [];
  if (r.missingDays.length) {
    notes.push(soz.gunAsilposGunSonu(num(r.missingDays.length), r.missingDays.slice(0, 5).map((g) => tarih(g)).join(", "), r.missingDays.length > 5 ? " …" : ""));
  }
  if (r.skippedLines) notes.push(soz.satisZayiSatiriUrune(num(r.skippedLines), r.skippedNames.join(", ")));
  if (r.unpriced.length) notes.push(soz.fiyatiOlmayanKaleminFarki(num(r.unpriced.length), r.unpriced.slice(0, 5).join(", "), r.unpriced.length > 5 ? " …" : ""));
  if (r.notCounted) notes.push(soz.tahminiOlanMalzemeSonunda(num(r.notCounted), monthLabel(r.month)));
  if (r.noEstimate) notes.push(soz.malzemeninTahminiYokOnceki(num(r.noEstimate)));
  if (!notes.length) return null;
  const riskli = r.missingDays.length > 0 || r.skippedLines > 0;
  return { riskli, baslik: riskli ? soz.kacakOldugundanBuyukGorunebilir : soz.raporaGirmeyenler, metin: notes.join(" ") };
}

// ---------------------------------------------------------------- Kayıp önleme

/** İşaretli tutar (artı başta), seçili şubenin para biriminde */
export const isaretliTutar =
  ({ tl }: ParaBicimi) =>
  (v: number) =>
    `${v > 0 ? "+" : ""}${tl(v)}`;

export const kayipSubeAdi = (data: LossData, id: string): string => data.branches.find((b) => b.id === id)?.name ?? id;

/** AsilPOS'tan gelmeyen alanlar: kişiye yazılamadıkları ekranda ve dosyada açıkça */
export function asilposGelmeyenler(data: LossData, dil: Dil): { baslik: string; metin: string } {
  const soz = kayipMetin(dil);
  const alanlar = [soz.iptaliYapan, soz.ikramiVeOdenmeziVeren, soz.indirimiYapan, soz.asilposTaKasayiSayan];
  return { baslik: soz.asilposTanGelmeyenlerKisiye, metin: soz.asilposSunlariGondermiyorBunlar(alanlar.join("; "), data.modpos ? soz.eskiKasaGunleriDe : "") };
}

/** Tabloların altındaki notlar (yoksa null). `maliyetsiz`: zayi ve ikramın malzeme maliyeti çizilmez (yabancı para birimi, mağaza) */
export function kayipNotlari(data: LossData, para: ParaBicimi, maliyetsiz: boolean, dil: Dil): { kasa: string | null; korSayim: string; zayi: string | null; gunler: string | null } {
  const soz = kayipMetin(dil);
  const { num } = ortakBicim(dil);
  const { cash, recount, waste, days } = data.summary;
  const signed = isaretliTutar(para);
  const bilinmeyen = cash.branches.filter((b) => b.unknown);
  return {
    kasa: bilinmeyen.length
      ? soz.buRaporlarAsagidaCalistigi(bilinmeyen.map((b) => soz.raporAsilposTanKendiliginden(kayipSubeAdi(data, b.branchId), num(b.unknown), signed(b.unknownTotal))).join(" · "))
      : null,
    korSayim: soz.nedenlerGununKasaGorunumunde(recount.branches.map((b) => soz.korSayimliGunSayimi(kayipSubeAdi(data, b.branchId), num(b.days), num(b.changedDays))).join(" · ")),
    zayi: !waste.unknown.entries ? null : maliyetsiz ? soz.kaydedeniBilinmeyenKayit(num(waste.unknown.entries)) : soz.kaydedeniBilinmeyenTutar(num(waste.unknown.entries), para.tl(waste.unknown.cost)),
    // Şube yoksa (dönemde gün yok) yalnız nokta kalırdı
    gunler: days.branches.length
      ? `${days.branches
          .map((b) =>
            soz.calisaniBilinenGunAsilpos(kayipSubeAdi(data, b.branchId), num(b.days), num(b.asilposDays), num(b.vardiyaDays), num(b.unknownDays), b.missingMetrics.length ? soz.buSubedeGelmiyor(b.missingMetrics.map((m) => kayipOlcusu(m, dil, true)).join(", ")) : ""),
          )
          .join(" · ")}.`
      : null,
  };
}

/** Mağaza zayi ve ikram kaydı girmez (docs/DIL.md › Mağazanın sözü): kaydı yoksa bölümü çizilmez */
export const zayiBolumuVar = (data: LossData, magaza: boolean): boolean => !magaza || data.summary.waste.rows.length > 0 || data.summary.waste.unknown.entries > 0;
