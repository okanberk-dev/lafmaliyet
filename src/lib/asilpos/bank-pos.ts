import { reportNo } from "@/lib/cash-report";
import type { EpostaMarkasi } from "@/lib/eposta-marka";
import type { ParaBicimi } from "@/lib/format";
import { button, callout, emailShell, esc, heading, rows, sectionTitle, textRowHtml, type Row, type Tone } from "@/lib/email-kit";
import { longDateTR } from "@/lib/reminders";

import type { BankPos } from "./day";
import { TEL_KART_ALANI } from "./eski-adlar";
import { kurus } from "../money";
import type { Dil } from "@/lib/dil";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import { gunSonuMetin } from "./gun-sonu-metin";
import { asilposKasaMetin } from "./kasa-metin";

/**
 * Pavo – AsilPOS kart karşılaştırması (saf; şema src/lib/asilpos/day.ts bankPosSchema): gün sonu e-postası, kısa Pavo
 * e-postası ve panelin Kasa gün görünümü aynı satırları buradan okur. Banka POS Z (yazarkasa) fotoğrafının eksik uyarısı
 * bununla ilgili değildir (o yazarkasanın Z'si içindir, src/lib/asilpos/gun-sonu.ts MISSING_LABEL).
 */

export const pavoTitle = (dil: Dil = "tr") => asilposKasaMetin(dil).bankPos.pavoAsilposKartKarsilastirmasi;
export const PAVO_TITLE = pavoTitle();

/** "uyumlu": fark 0; "fark": FARK VAR; "yok": Pavo sonucu alınamadı ya da tutar eksik (karşılaştırılamadı) */
export type PavoState = "uyumlu" | "fark" | "yok";

export interface PavoView {
  state: PavoState;
  /** Uyarı satırı: "Uyumlu" / "FARK VAR: 120,00 ₺ (Pavo fazla)" / "Pavo sonucu alınamadı: …" */
  headline: string;
  /**
   * Satırlar: gün sonu tam gövdesinde önce günün karşılaştırması (Pavo'nun günü = Σ batch, AsilPOS'un bütün gün kartı,
   * günün farkı), sonra son batch'in ayrıntısı (Pavo kart toplamı, AsilPOS kart toplamı, fark, batch no)
   */
  rows: [string, string][];
  /** Günün batch'leri tek tek (eski gövdede boş): "Batch 000278 · elle", tutar */
  batches: [string, string][];
  /** Banka (acquirer) dökümü: ad, adet ve tutar */
  acquirers: [string, string][];
}


/** Fark: AsilPOS'un gönderdiği, yoksa iki tutardan (Pavo − AsilPOS); biri eksikse null */
export function pavoDiff(b: BankPos): number | null {
  if (b.diff !== null) return b.diff;
  const kart = b[TEL_KART_ALANI];
  if (b.pavoCard === null || kart === null) return null;
  return kurus(b.pavoCard - kart);
}

/**
 * Günün karşılaştırması (gün sonu tam, 24 Kasım 2026): Pavo'nun bu AsilPOS gününe ait bütün başarılı gün sonlarının
 * toplamı ↔ AsilPOS'un bütün gün kart tabanı (dayCard). Son batch'in tutarı yalnız ondan sonraki kartı kapsar (gün ortasında
 * elle alınan gün sonu da günündür): "Uyumlu 755 = 755" günün 995'ini görmezdi. Batch listesi ya da dayCard yoksa (eski
 * AsilPOS, gün açık) ya da bir batch'in tutarı okunamadıysa null: karşılaştırma son batch'le
 */
export function pavoDay(b: BankPos): { count: number; sum: number; dayCard: number; diff: number } | null {
  if (!b.batches?.length || b.dayCard === undefined || b.dayCard === null || b.batches.some((x) => x.total === null)) return null;
  const sum = kurus(b.batches.reduce((a, x) => a + (x.total ?? 0), 0));
  return { count: b.batches.length, sum, dayCard: b.dayCard, diff: kurus(sum - b.dayCard) };
}

export function pavoState(b: BankPos): PavoState {
  if (b.status !== "ok") return "yok";
  const day = pavoDay(b);
  const d = day ? day.diff : pavoDiff(b);
  if (d === null) return "yok";
  return Math.abs(d) < 0.005 ? "uyumlu" : "fark";
}

const STATUS_TEXT = (soz: typeof asilposKasaMetin.tr): Record<BankPos["status"], string> => ({
  ok: soz.bankPos.pavoSonucuGeldi,
  failed: soz.bankPos.pavoSonucuAlinamadi,
  unknown: soz.bankPos.pavoSonucuBelliDegil,
});

/** Başlığın parantezi: cihazın açıklaması ve hata kodu ("(Gün sonu alınamadı; hata kodu 5085)"); ikisi de yoksa boş */
function detailOf(b: BankPos, dil: Dil = "tr"): string {
  const soz = asilposKasaMetin(dil);
  const parts = [b.message, b.errorCode ? soz.bankPos.hataKodu(b.errorCode) : null].filter(Boolean);
  return parts.length ? ` (${parts.join("; ")})` : "";
}

const diffText = (d: number | null, para: ParaBicimi, dil: Dil = "tr") => {
  const soz = asilposKasaMetin(dil);
  return (d === null ? soz.bankPos.yok : Math.abs(d) < 0.005 ? soz.bankPos.uyumlu(para.money(0)) : soz.bankPos.farkVar(para.money(Math.abs(d)), d > 0 ? soz.bankPos.fazla : soz.bankPos.eksik));
};

export function pavoView(b: BankPos, para: ParaBicimi, dil: Dil = "tr"): PavoView {
  const soz = asilposKasaMetin(dil);
  const state = pavoState(b);
  const day = b.status === "ok" ? pavoDay(b) : null;
  const d = day ? day.diff : pavoDiff(b);
  // Kartla cari tahsilatı başka bir POS'tan çekildiyse Pavo'da görünmez (AsilPOS'un tabanı onu Pavo'da sayar)
  const hint = soz.bankPos.kartSlipleriVeAsilpos;
  const headline =
    state === "uyumlu"
      ? day
        ? soz.bankPos.uyumluPavoGunuGun(day.count, para.money(day.sum))
        : soz.bankPos.uyumluPavoIleAsilpos
      : state === "fark"
        ? soz.bankPos.farkVar2(para.money(Math.abs(d!)), d! > 0 ? soz.bankPos.pavoFazla : soz.bankPos.pavoEksik, day ? soz.bankPos.pavoGunuGunSonu(day.count, para.money(day.sum), para.money(day.dayCard)) : "", hint)
        : `${STATUS_TEXT(soz)[b.status]}${b.status === "ok" ? soz.bankPos.tutarEksikKarsilastirilamadi : ""}${detailOf(b, dil)}.`;
  const rows: [string, string][] = day
    ? [
        [soz.bankPos.pavoGununToplami, para.money(day.sum)],
        [soz.bankPos.asilposButunGunKarti, para.money(day.dayCard)],
        [soz.bankPos.gununFarki, diffText(day.diff, para, dil)],
      ]
    : [];
  // Son batch'in ayrıntısı (gün sonu tam gövdesinde ayrıntı; eski gövdede karşılaştırmanın kendisi). Gün sonu alınamadıysa
  // (batch yok) AsilPOS'un kart toplamı yine bilinir: bütün gün kartı (dayCard; son denetim, 24 Kasım 2026)
  const posCard = b[TEL_KART_ALANI] ?? (b.status !== "ok" ? (b.dayCard ?? null) : null);
  rows.push(
    [soz.bankPos.pavoKartToplami, b.pavoCard === null ? soz.bankPos.yok : para.money(b.pavoCard)],
    [soz.bankPos.asilposKartToplami, posCard === null ? soz.bankPos.yok : para.money(posCard)],
    [day ? soz.bankPos.sonGunSonununFarki : soz.bankPos.fark, diffText(pavoDiff(b), para, dil)],
  );
  if (b.batchNo) rows.push(["Batch no", b.batchNo]);
  // Cihazın hata kodu (Faz 2; alınamayan gün sonu, ör. 5085): bankaya ya da Pavo'ya sorulurken söylenir
  if (b.errorCode) rows.push([soz.bankPos.hataKodu2, b.errorCode]);
  const acquirers: [string, string][] = b.acquirers.map((a) => [`· ${a.name}${a.count !== null ? ` (${a.count})` : ""}`, a.total === null ? soz.bankPos.yok : para.money(a.total)]);
  const batches: [string, string][] = (b.batches ?? []).map((x) => [
    `Batch ${x.batchNo ?? soz.bankPos.noYok} · ${soz.bankPos.tetik[x.trigger]}${x.dayClosed ? soz.bankPos.kapanis : ""}`,
    x.total === null ? soz.bankPos.okunamadi : para.money(x.total),
  ]);
  return { state, headline, rows, batches, acquirers };
}

/** Karşılaştırmanın içerik özeti (FNV-1a, 32 bit): aynı sonuç ikinci kez e-postayla gitmez */
export function bankPosHash(b: BankPos): string {
  const text = JSON.stringify(b);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * Kısa Pavo e-postasının konusu, gün sonu e-postasıyla aynı baş: "Kasa raporu KR-20261122 · Marina · 22 Kasım Pazar ·
 * Pavo karşılaştırması" (farkta sonda "· FARK VAR")
 */
export function pavoSubject(branchName: string, date: string, b: BankPos, dil: Dil = "tr"): string {
  const state = pavoState(b);
  const soz = gunSonuMetin(dil);
  return `${soz.pavo.konu(soz.konuBasi(reportNo(date), branchName, longDateTR(date, dil)))}${state === "fark" ? soz.pavo.farkVar : state === "yok" ? soz.pavo.alinamadi : ""}`;
}

/** Uyarı kutusunun tonu: fark sorun (kırmızı), alınamadı uyarı (turuncu), uyumlu iyi (yeşil) */
const BOX: Record<PavoState, Tone> = { fark: "bad", yok: "warn", uyumlu: "good" };

/** Satırın kit karşılığı: "· banka" satırları küçük ve içeride, "FARK" (İngilizcede "MISMATCH") ve eksik kırmızı */
const pavoRow = ([label, value]: [string, string]): Row | string =>
  label.startsWith("· ") ? textRowHtml(null, `${label.slice(2)}: ${value}`, false, { muted: true, indent: true }) : { label, value, tone: /FARK|eksik|MISMATCH/.test(value) ? "bad" : null };

/** E-postadaki bölüm (HTML): başlık, uyarı kutusu, satırlar ve banka dökümü */
export function pavoSectionHtml(b: BankPos, para: ParaBicimi, o: { top?: number; dil?: Dil } = {}): string {
  const v = pavoView(b, para, o.dil);
  return `${sectionTitle(pavoTitle(o.dil), { top: o.top, dot: BOX[v.state] })}${callout(BOX[v.state], [v.headline], { top: 12 })}${rows([
    ...v.rows.map(pavoRow),
    ...v.batches.map(pavoRow),
    ...v.acquirers.map(pavoRow),
  ])}`;
}

/** E-postadaki bölüm (düz metin) */
export function pavoSectionText(b: BankPos, para: ParaBicimi, dil: Dil = "tr"): string[] {
  const v = pavoView(b, para, dil);
  return [pavoTitle(dil), v.headline, ...v.rows.map(([l, x]) => `${l}: ${x}`), ...v.batches.map(([l, x]) => `${l}: ${x}`), ...v.acquirers.map(([l, x]) => `${l}: ${x}`)];
}

/**
 * Kısa Pavo e-postası: gün sonu e-postası Pavo sonucundan önce gittiyse, sonuç gelince yalnız karşılaştırma gider (gün
 * sonu yeniden gönderilmez). `marka`: şubenin markası (src/lib/eposta-marka.ts)
 */
export function renderPavoMail(m: { branchName: string; date: string; bankPos: BankPos; link: string; marka?: EpostaMarkasi; dil?: Dil }, birimi: ParaBicimi): { subject: string; html: string; text: string } {
  const dil = m.dil ?? "tr";
  const soz = gunSonuMetin(dil);
  const para = paraDilde(birimi, dil);
  const subject = pavoSubject(m.branchName, m.date, m.bankPos, dil);
  const v = pavoView(m.bankPos, para, dil);
  const html = emailShell({
    subject,
    preheader: v.headline,
    brandSubHtml: soz.pavo.ustSatir(esc(m.branchName)),
    dateLabel: `${longDateTR(m.date, dil)} ${m.date.slice(0, 4)}`,
    cardHtml: `${heading(soz.pavo.baslik, { eyebrow: soz.pavo.ustBaslik })}
${pavoSectionHtml(m.bankPos, para, { top: 24, dil })}
${button(m.link, soz.paneldeAc)}`,
    footer: soz.altNot,
    marka: m.marka,
    dil,
  });
  const text = [subject, "", ...pavoSectionText(m.bankPos, para, dil), "", `${soz.paneldeAc}: ${m.link}`].join("\n");
  return { subject, html, text };
}
