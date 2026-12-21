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
  PHOTO_OK_TEXT,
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
import type { ParaBicimi } from "@/lib/format";
import { kasaHal } from "@/lib/asilpos/kasa-adi";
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
  } & CashReportExtras &
    CashReportIntegrity,
) {
  // AsilPOS gününde kart karşılaştırması kartla bahşiş ve cari tahsilatını (G11) ve yazarkasadan geçmeyen ödemeyi (Faz 2) düşer
  f = withCardExtra(f, meta.cardExtra, meta.offDevice, meta.kasa);
  const c = computeCash(f);
  const para = meta.para;
  const branchName = meta.branch?.name ?? null;
  const subject = reportSubject(f, para, meta.revision, branchName);
  const headline = c.kind === "even" ? "Kasa tutuyor" : `${para.money(Math.abs(c.cashDiff))} ${c.kind === "short" ? "eksik" : "fazla"}`;
  const time = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }).format(meta.submittedAt);
  // Günün kasası (geçiş gününden itibaren AsilPOS; denetim E-39): ikram denetiminin cümlesi onun adıyla
  const kasa = meta.kasa ?? "Eski kasa";
  // WhatsApp metninin bölümleri, yöneticinin satırlarıyla (metin sürümüyle aynı kaynak)
  const sections = cashEmailSections(f, { ...meta, branchName });

  // İkramın menü değeri ve denetimi (WhatsApp'ta yok): AsilPOS gününde AsilPOS'un ikram, zayi ve iptal satırları, yoksa
  // panelde kayıtlı ikram
  const laf = meta.asilposIkram ?? null;
  const ikramRows: Row[] = laf
    ? [
        ...(laf.ikramValue ? [{ label: "AsilPOS'taki ikram", value: para.money(laf.ikramValue), sub: "menü fiyatıyla" }] : []),
        ...(laf.zayiValue ? [{ label: "AsilPOS'ta zayi yazılan", value: para.money(laf.zayiValue), sub: "menü fiyatıyla" }] : []),
        // Faz 2: hazırlanmış iptal zayi tüketimidir; hazırlanmamış yalnız bilgi (ikisi de ödenmez tutarında yok)
        ...(laf.iptalValue ? [{ label: "İptal, hazırlanmıştı (zayi)", value: para.money(laf.iptalValue), sub: "liste fiyatıyla" }] : []),
        ...(laf.unprepared?.count ? [{ label: "İptal, hazırlanmamıştı", value: para.money(laf.unprepared.value), sub: `${laf.unprepared.count} kalem · tüketim değil` }] : []),
      ]
    : meta.ikramValue
      ? [{ label: "Panelde kayıtlı ikram", value: para.money(meta.ikramValue), sub: "menü fiyatıyla" }]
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
        laf.offRevenue !== null ? asilposIkramCheck(laf.offRevenue, laf.listValue ?? laf.ikramValue + (laf.zayiValue ?? 0), para, laf.byKind) : null,
        laf.notCounted ? `Panele bu güne girilen ${laf.notCounted} ürün ikramı sayılmadı: ikram AsilPOS'tan geliyor.` : null,
      ].filter((x): x is string => x !== null)
    : f.offRevenue !== null && meta.ikramValue != null && Math.abs(f.offRevenue - meta.ikramValue) >= CASH_TOLERANCE
      ? [`${kasaHal(kasa, "un", true)} ödenmez tutarı panelde kayıtlı ikramdan ${para.money(Math.abs(f.offRevenue - meta.ikramValue))} ${f.offRevenue > meta.ikramValue ? "fazla" : "az"}: kaydı eksik ikram olabilir.`]
      : [];
  // Şubenin banka POS'u ve yazarkasanın sicil numarası (WhatsApp'ta yok): yazarkasa bölümü varsa. Yazarkasanın fiş sayısı
  // yöneticinin metninde günlük toplamın satırında; günlük toplam boşsa burada (eski e-postanın başlığındaki gibi)
  const okc = okcHasFigures(f);
  const deviceText = okc ? [meta.device?.label ?? null, meta.device?.registerNo ? `sicil ${meta.device.registerNo}` : null].filter(Boolean).join(" · ") : "";
  const okcRows: Row[] = [
    ...(deviceText ? [{ label: "Banka POS ve yazarkasa", value: deviceText }] : []),
    ...(okc && f.okcTotal == null && f.okcReceipts ? [{ label: "Yazarkasa fiş sayısı", value: `${f.okcReceipts} fiş` }] : []),
  ];
  // Fotoğraf okundu ve yazılanlarla tutuyor: yöneticiye olumlu satır (fark varsa başlıktaki uyarı)
  const photoOk = meta.photoRead && !(meta.photoDiffs ?? []).length ? PHOTO_OK_TEXT : null;
  // Raporun şubesi bağlantıda: seçici o şubeyi seçer, form o kasayı gösterir (yoksa çerezdeki şubenin raporu açılırdı)
  const link = `${APP_URL}/panel/kasa?gun=${f.date}${meta.branch ? `&sube=${encodeURIComponent(meta.branch.id)}` : ""}`;
  // laffogato.net: bilgi satırı, hesaba katılmaz (sitenin günü gece yarısında biter)
  const onlineRows: Row[] = meta.online
    ? [
        { label: "Online (site + uygulama)", value: para.money(meta.online.online), sub: "uygulama ve web siparişleri, iadeler düşülmüş" },
        { label: "Karaoke ön ödeme", value: para.money(meta.online.karaoke) },
      ]
    : [];

  // Sıra: WhatsApp metninin bölümleri; sonra onay, kayıt saati ve fotoğraf okundu, kör sayımın uyarısı, ikram, yazarkasa
  // cihazı, laffogato.net, "Panelde aç"
  const extras = [
    `${meta.approval ? metaLine(meta.approval, { top: 28, color: C.soft, strong: true }) : ""}${metaLine(`Kayıt saati: ${time}`, { top: meta.approval ? 6 : 28, size: 13 })}${
      photoOk ? metaLine(`✓ ${photoOk}`, { top: 6, size: 13, color: C.goodInk, strong: true }) : ""
    }`,
    warnBox([meta.blindCount ?? null], 14),
    ikramRows.length || ikramWarning.length ? section("İkram ve ödenmez", ikramRows, { after: warnBox(ikramWarning) }) : "",
    okcRows.length ? section("Yazarkasa cihazı", okcRows) : "",
    onlineRows.length ? section("laffogato.net (kasadan geçmez)", onlineRows, { after: callout("neutral", ["Bilgi için: kasa farkına ve Z raporuna girmez."], { top: 12 }) }) : "",
  ].filter(Boolean);

  const html = emailShell({
    subject,
    preheader: `${headline} · Z ${para.money(f.zTotal)} · ${meta.by}`,
    brandSubHtml: `Gün sonu kasa raporu · ${esc(`${reportNo(f.date)}${branchPart(branchName)}`)}`,
    dateLabel: longDateTR(f.date),
    cardHtml: `${cashSectionsHtml(sections)}
${extras.join("\n")}
${button(link, "Panelde aç")}`,
    footer: "Bu e-posta kasa raporu alıcılarına gönderildi. Adresleri panelde Kasa raporu sayfasından değiştirebilirsiniz.",
    marka: meta.marka,
  });

  // Düz metin: WhatsApp metni (yöneticinin satırlarıyla, yıldızsız), sonra WhatsApp'ta olmayanlar
  const text = `${cashSectionsText(sections)}${meta.approval ? `\n\n${meta.approval}` : ""}${meta.blindCount ? `\n\n⚠️ ${meta.blindCount}` : ""}${photoOk ? `\n\n✓ ${photoOk}` : ""}${meta.online ? `\n\n${meta.online.text}` : ""}\n\nPanelde aç: ${link}`;
  return { subject, html, text };
}
