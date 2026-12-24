/**
 * Gün sonu kasa raporu e-postası (saf; "server-only" yok, tests/kasa-raporu.test.ts sınar). Bütün e-postaların ortak
 * tasarımıyla (src/lib/email-kit.ts). Gövde WhatsApp gün sonu metninin düzeninde ve sırasında (sahibin isteği, 5 Aralık
 * 2026; docs/KASA-RAPORU.md › Gün sonu e-postaları): başlık (rapor numarası, şube), tarih ve kişi, Z no, fotoğraf, farklı
 * yazılanlar, Z, kasa (nakit), kart ya da yazarkasa Z, zayi ve ikram, not. Satırlar WhatsApp metniyle aynı kaynaktan
 * (cashEmailSections: yöneticinin satırlarıyla), biçim e-postanın (src/lib/cash-text-email.ts). WhatsApp'ta olmayan bilgi
 * sonra gelir: onay, kayıt saati, fotoğraf okundu, kör sayımın uyarısı, ikramın menü değeri ve denetimi, yazarkasa cihazı,
 * laffogato.net; en altta "Panelde aç". Alıcıları yönetici seçer (personelin adresi düşer, report-store.ts
 * cashEmailRecipients): yazarkasanın toplamı, KDV'si ve kasayla karşılaştırmalar yalnız burada (docs/planlar/okc-z.md
 * İlke 8, §8). Metin sürümü WhatsApp metninin yıldızsız, yöneticinin satırlarıyla hâli.
 */

import {
  branchPart,
  CASH_TOLERANCE,
  cashEmailSections,
  computeCash,
  photoOkText,
  reportNo,
  reportSubject,
  withCardExtra,
  type CashReportExtras,
  type CashReportIntegrity,
  type CashTextFields,
  type DayWaste,
} from "@/lib/cash-report";
import { cashSectionsHtml, cashSectionsText } from "@/lib/cash-text-email";
import { button, C, callout, emailShell, esc, FONT, section, type Row } from "@/lib/email-kit";
import type { EpostaMarkasi } from "@/lib/eposta-marka";
import type { Dil } from "@/lib/dil";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import type { ParaBicimi } from "@/lib/format";
import { raporMetni } from "@/lib/rapor-metni-metin";
import { kasaHal } from "@/lib/asilpos/kasa-adi";
import { yazarDilinde } from "@/lib/asilpos/otomatik-not";
import { asilposIkramCheck, type AsilposZKinds } from "@/lib/asilpos/ikram";
import { okcHasFigures } from "@/lib/okc-z";
import { longDateTR } from "@/lib/reminders";
import type { TillOnlineRow } from "@/lib/site-sales/calc";

import { APP_URL } from "./digest-template";

/** Kartın altındaki küçük satır (onay, kayıt saati, fotoğraf okundu) */
function metaLine(text: string, o: { top?: number; size?: number; color?: string; strong?: boolean } = {}) {
  const size = o.size ?? 14;
  return `<div style="margin-top:${o.top ?? 0}px;font-family:${FONT};font-size:${size}px;line-height:${size + 6}px;color:${o.color ?? C.mute};${o.strong ? "font-weight:600;" : ""}word-break:break-word">${esc(text)}</div>`;
}

/** Turuncu uyarı kutusu; birden çok uyarı alt alta, aralarında boşlukla (boşsa boş metin) */
function warnBox(lines: (string | null | undefined)[], top = 12) {
  const list = lines.filter((l): l is string => Boolean(l));
  if (!list.length) return "";
  return callout("warn", [], { top, html: list.map((l, i) => `<div style="margin-top:${i ? 8 : 0}px">${esc(l)}</div>`).join("") });
}

export function renderCashReport(
  f: CashTextFields,
  meta: {
    by: string;
    revision: number;
    submittedAt: Date;
    /** Raporun şubesinin para biçimi */
    para: ParaBicimi;
    waste?: DayWaste | null;
    /** Panelde kayıtlı ikramın menü fiyatıyla değeri */
    ikramValue?: number | null;
    /**
     * AsilPOS gününde günün sonu geldiyse AsilPOS'un ikramı (denetim E-38; src/lib/asilpos/ikram.ts): Z'deki ödenmez
     * tutarı, ikram ve zayi satırlarının menü değeri (listValue ikisinin toplamı; yoksa yalnız ikram) ve panele girilip
     * sayılmayan ürün ikramı. Varsa ikram denetimi Z'yi listenin tamamıyla karşılaştırır (AsilPOS'un ödenmez tutarı zayi
     * yazılan kalemi de kapsar); yoksa (geçiş günü boş ya da gün sonu gelmedi) bugünkü gibi panelin ikramıyla
     */
    asilposIkram?: {
      offRevenue: number | null;
      ikramValue: number;
      zayiValue?: number;
      listValue?: number;
      notCounted: number;
      /** Faz 2: hazırlanmış iptaller (zayi tüketimi) ve hazırlanmamışlar (bilgi) */
      iptalValue?: number;
      unprepared?: { count: number; value: number };
      /** Faz 2: türe göre Z toplamları ve liste; varsa denetim tür tür (asilposIkramCheck) */
      byKind?: { z: AsilposZKinds | null; list: { ikram: number; odenmez: number; zayi: number } };
    } | null;
    /**
     * laffogato.net'in o günkü online satışı ve karaoke ön ödemesi (bilgi; kasadan geçmez, kasa farkına girmez). Site
     * ulaşılamadıysa null: satır yazılmaz.
     */
    online?: TillOnlineRow | null;
    /**
     * Raporun yöneticinin onayıyla kaydedildiği (personelin düzeltme önerisi ya da geç raporu): başlığın altında tek
     * satır ("Yönetici onayıyla düzeltildi: Mehmet önerdi, Ayşe onayladı."); yoksa yazılmaz
     */
    approval?: string | null;
    /**
     * Raporun şubesi, birden çok kasa açıkken (src/lib/branches.ts namedTill): konuda, başlıkta ve metinde numaranın
     * yanında adı, "Panelde aç"ta `&sube=` (zilin bağlantısı gibi; o şubenin raporu açılır). Tek kasada null: bugünkü gibi
     */
    branch?: { id: string; name: string } | null;
    /**
     * Şubenin banka POS'u ve yazarkasanın sicil numarası (Şube ayarları › Banka POS ve yazarkasa; şube ayarı kasa.cihaz):
     * yazarkasa bölümünün başlığında ("Pavo · sicil AB123"). Belirtilmediyse yazılmaz (bugünkü gibi)
     */
    device?: { label: string | null; registerNo: string | null } | null;
    /**
     * Kör sayımın uyarısı (Tuzla; src/lib/kor-sayim.ts countAttention, docs/KASA-RAPORU.md › Kör sayım): kilitli sayım
     * sonradan değiştiyse ya da rapordaki sayılan kilitli sayımdan farklıysa Kasa (nakit) bölümünün turuncu kutusunda
     * ("Sayım kilitlendikten sonra değişti: 6.400 ₺ → 6.450 ₺"). Yoksa yazılmaz
     */
    blindCount?: string | null;
    /** Raporun şubesinin markası (src/lib/eposta-marka.ts): başlık satırı, logo; verilmezse L'Affogato */
    marka?: EpostaMarkasi;
    /** Alıcının dili (docs/BILDIRIMLER.md › Alıcının dili); verilmezse Türkçe */
    dil?: Dil;
  } & CashReportExtras &
    CashReportIntegrity,
) {
  // AsilPOS gününde kart karşılaştırması kartla bahşiş ve cari tahsilatını (G11) ve yazarkasadan geçmeyen ödemeyi (Faz 2) düşer
  f = withCardExtra(f, meta.cardExtra, meta.offDevice, meta.kasa);
  const c = computeCash(f);
  const dil = meta.dil ?? "tr";
  const para = paraDilde(meta.para, dil);
  const soz = raporMetni(dil);
  const m = soz.mail;
  const branchName = meta.branch?.name ?? null;
  const subject = reportSubject(f, para, meta.revision, branchName, dil);
  const headline = c.kind === "even" ? soz.kasa.tutuyor : m.eksikFazla(para.money(Math.abs(c.cashDiff)), c.kind === "short");
  const time = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }).format(meta.submittedAt);
  // Günün kasası (geçiş gününden itibaren AsilPOS; denetim E-39): ikram denetiminin cümlesi onun adıyla
  const kasa = meta.kasa ?? "Eski kasa";
  // WhatsApp metninin bölümleri, yöneticinin satırlarıyla (metin sürümüyle aynı kaynak)
  const sections = cashEmailSections(f, { ...meta, branchName }, dil);

  // İkramın menü değeri ve denetimi (WhatsApp'ta yok): AsilPOS gününde AsilPOS'un ikram, zayi ve iptal satırları, yoksa
  // panelde kayıtlı ikram
  const laf = meta.asilposIkram ?? null;
  const ikramRows: Row[] = laf
    ? [
        ...(laf.ikramValue ? [{ label: m.asilposIkram, value: para.money(laf.ikramValue), sub: m.menuFiyatiyla }] : []),
        ...(laf.zayiValue ? [{ label: m.asilposZayi, value: para.money(laf.zayiValue), sub: m.menuFiyatiyla }] : []),
        // Faz 2: hazırlanmış iptal zayi tüketimidir; hazırlanmamış yalnız bilgi (ikisi de ödenmez tutarında yok)
        ...(laf.iptalValue ? [{ label: m.iptalHazirlanmisti, value: para.money(laf.iptalValue), sub: m.listeFiyatiyla }] : []),
        ...(laf.unprepared?.count ? [{ label: m.iptalHazirlanmamisti, value: para.money(laf.unprepared.value), sub: m.kalemTuketimDegil(laf.unprepared.count) }] : []),
      ]
    : meta.ikramValue
      ? [{ label: m.paneldeIkram, value: para.money(meta.ikramValue), sub: m.menuFiyatiyla }]
      : [];
  // AsilPOS gününde ikram AsilPOS'ta işaretlenir: personel paneli atlar, uyarı AsilPOS'un Z'si ile ikram listesini
  // karşılaştırır (ikisi de AsilPOS'un; fark varsa bilgi), panele girilen ürün ikramı sayılmadığı söylenir
  // Ödeme türlerinin toplamı tutmuyorsa (Z bölümünün uyarısı) ikram uyarısı yazılmaz: eski e-postada da ikisinden biri
  // (paymentsWarning ?? ikramWarning)
  const paymentsOff = Math.abs(c.paymentsDiff) >= CASH_TOLERANCE;
  const ikramWarning = paymentsOff
    ? []
    : laf
    ? [
        laf.offRevenue !== null ? asilposIkramCheck(laf.offRevenue, laf.listValue ?? laf.ikramValue + (laf.zayiValue ?? 0), para, laf.byKind, dil) : null,
        laf.notCounted ? m.panelIkramiSayilmadi(laf.notCounted) : null,
      ].filter((x): x is string => x !== null)
    : f.offRevenue !== null && meta.ikramValue != null && Math.abs(f.offRevenue - meta.ikramValue) >= CASH_TOLERANCE
      ? [m.odenmezFarki(kasaHal(kasa, "un", dil === "tr", dil), para.money(Math.abs(f.offRevenue - meta.ikramValue)), f.offRevenue > meta.ikramValue)]
      : [];
  // Şubenin banka POS'u ve yazarkasanın sicil numarası (WhatsApp'ta yok): yazarkasa bölümü varsa. Yazarkasanın fiş sayısı
  // yöneticinin metninde günlük toplamın satırında; günlük toplam boşsa burada (eski e-postanın başlığındaki gibi)
  const okc = okcHasFigures(f);
  const deviceText = okc ? [meta.device?.label ?? null, meta.device?.registerNo ? m.sicil(meta.device.registerNo) : null].filter(Boolean).join(" · ") : "";
  const okcRows: Row[] = [
    ...(deviceText ? [{ label: m.bankaPosVeYazarkasa, value: deviceText }] : []),
    ...(okc && f.okcTotal == null && f.okcReceipts ? [{ label: m.yazarkasaFisSayisi, value: soz.fis(f.okcReceipts) }] : []),
  ];
  // Fotoğraf okundu ve yazılanlarla tutuyor: yöneticiye olumlu satır (fark varsa başlıktaki uyarı)
  const photoOk = meta.photoRead && !(meta.photoDiffs ?? []).length ? photoOkText(dil) : null;
  // Raporun şubesi bağlantıda: seçici o şubeyi seçer, form o kasayı gösterir (yoksa çerezdeki şubenin raporu açılırdı)
  const link = `${APP_URL}/panel/kasa?gun=${f.date}${meta.branch ? `&sube=${encodeURIComponent(meta.branch.id)}` : ""}`;
  // laffogato.net: bilgi satırı, hesaba katılmaz (sitenin günü gece yarısında biter)
  const onlineRows: Row[] = meta.online
    ? [
        { label: m.online, value: para.money(meta.online.online), sub: m.onlineAlt },
        { label: m.karaoke, value: para.money(meta.online.karaoke) },
      ]
    : [];

  // Sıra: WhatsApp metninin bölümleri; sonra onay, kayıt saati ve fotoğraf okundu, kör sayımın uyarısı, ikram, yazarkasa
  // cihazı, laffogato.net, "Panelde aç"
  const extras = [
    `${meta.approval ? metaLine(meta.approval, { top: 28, color: C.soft, strong: true }) : ""}${metaLine(m.kayitSaati(time), { top: meta.approval ? 6 : 28, size: 13 })}${
      photoOk ? metaLine(`✓ ${photoOk}`, { top: 6, size: 13, color: C.goodInk, strong: true }) : ""
    }`,
    warnBox([meta.blindCount ?? null], 14),
    ikramRows.length || ikramWarning.length ? section(m.ikramVeOdenmez, ikramRows, { after: warnBox(ikramWarning) }) : "",
    okcRows.length ? section(m.yazarkasaCihazi, okcRows) : "",
    onlineRows.length ? section(m.siteBaslik, onlineRows, { after: callout("neutral", [m.bilgiIcin], { top: 12 }) }) : "",
  ].filter(Boolean);

  const html = emailShell({
    subject,
    preheader: `${headline} · Z ${para.money(f.zTotal)} · ${yazarDilinde(meta.by, dil)}`,
    brandSubHtml: `${soz.gunSonuKasaRaporu} · ${esc(`${reportNo(f.date)}${branchPart(branchName)}`)}`,
    dateLabel: longDateTR(f.date, dil),
    cardHtml: `${cashSectionsHtml(sections, dil)}
${extras.join("\n")}
${button(link, m.paneldeAc)}`,
    footer: m.altNot,
    marka: meta.marka,
    dil,
  });

  // Düz metin: WhatsApp metni (yöneticinin satırlarıyla, yıldızsız), sonra WhatsApp'ta olmayanlar
  const text = `${cashSectionsText(sections)}${meta.approval ? `\n\n${meta.approval}` : ""}${meta.blindCount ? `\n\n⚠️ ${meta.blindCount}` : ""}${photoOk ? `\n\n✓ ${photoOk}` : ""}${meta.online ? `\n\n${dil === "tr" ? meta.online.text : m.onlineMetin(para.money(meta.online.online), para.money(meta.online.karaoke))}` : ""}\n\n${m.paneldeAc}: ${link}`;
  return { subject, html, text };
}
