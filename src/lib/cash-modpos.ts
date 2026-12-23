import { paymentLines, paymentsTotalLine, perUnit, type DayFact, type DayLine } from "@/lib/cash-ladmin";
import { computeCash, diffKind, diffText, type CashReportFields } from "@/lib/cash-report";
import { modposCompare, modposDiffs, type ModposCompareRow, type ModposDiff, type ModposSavedFields } from "@/lib/modpos/compare";
import { MODPOS_UYARI, type FoyAraKasa, type FoyGider, type FoyKasa, type FoyOdeme, type FoyTahsilat, type KasaFoyu, modposUyari } from "@/lib/modpos/foy";
import { timeText } from "@/lib/modpos/gecmis";
import { foysuzBucket, foyWarnings, modposBucket, type ModposSheetPrevious, type ModposZ } from "@/lib/modpos/z";
import { anaParaBicimi } from "@/lib/para";
import { kurus } from "./money";
import { dilYereli, type Dil } from "./dil";
import { bicim } from "@/lib/dil/bicim";
import { kasaRaporuMetin } from "./kasa-raporu-metin";

/**
 * Yöneticinin Kasa ekranındaki ModPOS kasa föyünün metinleri ve kuralları (saf; docs/arsiv/MODPOS-API.md › Nerede görünür;
 * tests/modpos-kasa.test.ts). Gün görünümünün "ModPOS kasa föyü" kartı ve günden güne listesinin rozeti buradan okur;
 * karşılaştırmanın kendisi çekirdekte (src/lib/modpos/compare.ts). Yalnız yöneticiye çizilir: personelin hiçbir
 * yüküne girmez (WhatsApp, e-posta ve personelin sayfası föyü bilmez).
 *
 * Gün açıkken alınan föy (Ayarlar'da bugünü "Bu günü çek", ya da kapanmamış kasa) o anki tutarlardır: rapora göre
 * "farklı" sayılmaz, tabloda bilgi olarak görünür; ertesi sabah kesin föy gelince karşılaştırılır.
 */

/** Raporun föyle karşılaştırılan alanları (kayıtlı rapor ya da DTO) */
export type ModposReportFields = Pick<
  CashReportFields,
  "zNo" | "receipts" | "zTotal" | "cash" | "card" | "mealCard" | "online" | "other" | "offRevenue" | "openingCash" | "cashIn" | "cashOut" | "countedCash" | "handedOver" | "bankPos" | "okcCard"
>;

/** Saklanan föyün kartta okunan kısmı (src/server/modpos/store.ts › ModposSheet) */
export interface ModposSheetView {
  /** ModPOS'un gönderdiği ham XML (yalnız günün görünümünde; eski föyde yok) */
  raw?: string | null;
  state: "KAPALI" | "ACIK" | "BOS";
  final: boolean;
  revision: number;
  previous: ModposSheetPrevious | null;
  fetchedAt: string;
  foy: KasaFoyu;
}

/**
 * Raporun karşılaştırma girdisi: Z ve kasa alanları, olması gereken nakit ve kasa farkı formun hesabından (computeCash;
 * kayıtlı cashDiff'in kaynağı da odur)
 */
export function modposSavedOf(r: ModposReportFields): ModposSavedFields & { expectedCash: number; cashDiff: number } {
  const c = computeCash(r);
  return {
    zNo: r.zNo,
    receipts: r.receipts,
    zTotal: r.zTotal,
    cash: r.cash,
    card: r.card,
    mealCard: r.mealCard,
    online: r.online,
    other: r.other,
    offRevenue: r.offRevenue,
    openingCash: r.openingCash,
    cashIn: r.cashIn,
    cashOut: r.cashOut,
    countedCash: r.countedCash,
    expectedCash: c.expectedCash,
    cashDiff: c.cashDiff,
  };
}

/** Föy rapora göre karşılaştırılır mı: bütün kasalar kapalı (gün açıkken alınan föyün tutarları o anki) */
export function modposComparable(z: ModposZ): boolean {
  return z.durum === "KAPALI";
}

/** Raporda farklı yazılan alanlar; rapor yoksa ya da föy gün açıkken alındıysa boş */
export function modposReportDiffs(report: ModposReportFields | null, z: ModposZ, dil: Dil = "tr"): ModposDiff[] {
  return report && modposComparable(z) ? modposDiffs(modposSavedOf(report), z, dil) : [];
}

/**
 * Kartın tablosu (Alan | Kasa raporu | ModPOS föyü | Fark): çekirdeğin satırları; gün açıkken alınan föyde "farklı"
 * satırlar bilgi olur (uyarı rengi yok)
 */
export function modposTableRows(report: ModposReportFields | null, z: ModposZ, dil: Dil = "tr"): ModposCompareRow[] {
  const rows = modposCompare(report ? modposSavedOf(report) : null, z, dil);
  return modposComparable(z) ? rows : rows.map((r) => (r.tone === "diff" ? { ...r, tone: "info" as const } : r));
}

/**
 * Günden güne listesinin bir günü (yalnız yöneticiye; tarihe göre): föyün cirosu (raporu girilmemiş günün satırı),
 * raporda farklı yazılanlar ("ModPOS'tan farklı" rozeti ve gün ayrıntısındaki liste) ve föy gün açıkken mi alındı
 */
export interface ModposDayView {
  zTotal: number;
  diffs: ModposDiff[];
  open: boolean;
}

export function modposDayView(report: ModposReportFields | null, z: ModposZ, dil: Dil = "tr"): ModposDayView {
  return { zTotal: z.zTotal, diffs: modposReportDiffs(report, z, dil), open: !modposComparable(z) };
}

const STATE_TEXT = (soz: typeof kasaRaporuMetin.tr): Record<ModposSheetView["state"], string> => ({ KAPALI: soz.cashModpos.kapali, ACIK: soz.cashModpos.acik, BOS: soz.cashModpos.kasaAcilmamis });

/** "Kapalı", "Kapalı (06:00'da kendiliğinden)", "Açık", "Kasa açılmamış" */
export function modposStateText(state: ModposSheetView["state"], z: ModposZ | null, final = true, dil: Dil = "tr"): string {
  const soz = kasaRaporuMetin(dil);
  // Kesinleşmeden (gün içinde) alınan boş föy: kasa o an açılmamıştı, gün sürüyordu
  if (state === "BOS" && !final) return soz.cashModpos.kasaAcilmadanAlindi;
  return state === "KAPALI" && z?.otomatikKapandi ? soz.cashModpos.kapali0600Kendiliginden : STATE_TEXT(soz)[state];
}

/** Kartın başlık satırı: "Z 0312 · Kapalı · Kesin (alındı: bugün 08:02)"; birden çok kasada "2 kasa" */
export function modposHeadline(sheet: Pick<ModposSheetView, "state" | "final" | "fetchedAt">, z: ModposZ | null, now: Date, dil: Dil = "tr"): string {
  const soz = kasaRaporuMetin(dil);
  const parts: string[] = [];
  if (z?.zNo) parts.push(`Z ${z.zNo}`);
  else if (z && z.kasaSayisi > 1) parts.push(soz.cashModpos.kasa(z.kasaSayisi));
  parts.push(modposStateText(sheet.state, z, sheet.final, dil));
  parts.push(soz.cashModpos.alindi(sheet.final ? soz.cashModpos.kesin : soz.cashModpos.kesinDegil, timeText(sheet.fetchedAt, now, dil)));
  return parts.join(" · ");
}

/** İşaretli tutar: "+120 ₺", "−20 ₺", "0 ₺" */
export function signedMoney(v: number, dil: Dil = "tr"): string {
  const { money } = bicim(dil);
  const r = kurus(v);
  return r > 0 ? `+${money(r)}` : r < 0 ? `−${money(-r)}` : money(0);
}

/** Tablonun hücresi: tutar para biçiminde, sayı ve metin olduğu gibi, yoksa "–" */
export function modposCell(v: number | string | null, isMoney: boolean, dil: Dil = "tr"): string {
  const { money, num } = bicim(dil);
  if (v === null) return "–";
  return isMoney && typeof v === "number" ? money(v) : typeof v === "number" ? num(v) : v;
}

/** ModPOS'un uyarıları (kasalardan, tekilleştirilmiş): bilinen kodun Türkçesi, bilinmeyenin servis mesajı, tutarıyla */
export function modposWarningTexts(foy: KasaFoyu, dil: Dil = "tr"): string[] {
  return foyWarnings(foy).map((u) => {
    const known = Object.hasOwn(modposUyari(dil), u.kod) ? modposUyari(dil)[u.kod as keyof typeof MODPOS_UYARI] : null;
    return `${known ?? u.mesaj}${u.tutar !== null ? `: ${signedMoney(u.tutar, dil)}` : ""}`;
  });
}

const CLOCK = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "17:12" (Türkiye); zaman yoksa null */
export function modposClock(iso: string | null): string | null {
  if (!iso) return null;
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? null : CLOCK.format(t);
}

/**
 * Ödeme yönteminin alt satırı: cari tahsilat, sistem ve defter ("cari tahsilat 1.500 ₺ · sistem 17.620,50 ₺ · defter
 * 17.620,50 ₺"); defter girilmediyse "defter girilmedi", ciroya dahil değilse söylenir. Defter farkı ayrı
 * (modposPaymentGap): sıfırdan farklıysa kartta turuncu yazılır
 */
export function modposPaymentDetail(o: FoyOdeme, dil: Dil = "tr"): string {
  const soz = kasaRaporuMetin(dil);
  const { money } = bicim(dil);
  const parts: string[] = [];
  if (!o.ciroyaDahil) parts.push(soz.cashModpos.ciroyaDahilDegil);
  if (Math.abs(o.cariTahsilat) >= 0.01) parts.push(soz.cashModpos.cariTahsilat(money(o.cariTahsilat)), soz.cashModpos.sistem(money(o.sistem)));
  parts.push(o.defter === null ? soz.cashModpos.defterGirilmedi : soz.cashModpos.defter(money(o.defter)));
  return parts.join(" · ");
}

/** Defter − sistem ("fark −20 ₺"; eksi: açık); defter yoksa null, `off`: 1 kuruştan büyük */
export function modposPaymentGap(o: FoyOdeme, dil: Dil = "tr"): { text: string; off: boolean } | null {
  const soz = kasaRaporuMetin(dil);
  return o.fark === null ? null : { text: soz.cashModpos.fark(signedMoney(o.fark, dil)), off: Math.abs(o.fark) >= 0.01 };
}

/** Kırılım satırı: "Garanti BBVA 9.800 ₺ · Akbank 6.320,50 ₺" (yoksa null) */
export function modposBreakdownText(o: FoyOdeme, dil: Dil = "tr"): string | null {
  const { money } = bicim(dil);
  return o.kirilim.length ? o.kirilim.map((k) => `${k.ad} ${money(k.tutar)}`).join(" · ") : null;
}

/** Gider satırının adı: "Market · Temizlik malzemesi" */
export function modposExpenseLabel(g: FoyGider, dil: Dil = "tr"): string {
  const soz = kasaRaporuMetin(dil);
  return [g.kategori ?? soz.cashModpos.kategorisiz, g.aciklama].filter(Boolean).join(" · ");
}

/** Cari tahsilatın satırı: "Yıldız Lojistik · Kredi Kartı · 17:12" (eski föyde müşteri adı yok) */
export function modposCollectionLabel(t: FoyTahsilat, dil: Dil = "tr"): string {
  const soz = kasaRaporuMetin(dil);
  return [t.musteri, t.yontem ?? soz.cashModpos.yontemYok, modposClock(t.zaman)].filter(Boolean).join(" · ");
}

/** Ara kasanın satırı: "1. ara kasa · 15:00 · ciro 11.200 ₺ · nakit 3.400 ₺ · 88 adisyon · gider 320 ₺ · beklenen … · sayılan … · fark 0 ₺" */
export function modposAraKasaText(a: FoyAraKasa, dil: Dil = "tr"): string {
  const soz = kasaRaporuMetin(dil);
  const { money, num } = bicim(dil);
  const m = (label: string, v: number | null) => (v === null ? null : `${label} ${money(v)}`);
  return [
    a.no !== null ? soz.cashModpos.araKasa(a.no) : soz.cashModpos.araKasa2,
    modposClock(a.zaman),
    a.personel ?? null,
    m("ciro", a.ciro),
    m("nakit", a.nakit),
    a.adisyonSayisi !== null ? soz.cashModpos.adisyon(num(a.adisyonSayisi)) : null,
    m("gider", a.gider),
    m("beklenen", a.beklenen),
    m(soz.cashModpos.sayilan, a.sayilan),
    a.fark !== null ? soz.cashModpos.fark(signedMoney(a.fark, dil)) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Kişi sayısı, bahşiş ve kartla alınan cari tahsilat (bilgi; föysüz günde yok) */
export function modposServiceLine(z: ModposZ, dil: Dil = "tr"): string | null {
  const soz = kasaRaporuMetin(dil);
  const { num, money } = bicim(dil);
  if (z.foysuz) return null;
  const parts = [z.covers !== null ? soz.cashModpos.kisiSayisi(num(z.covers)) : null, soz.cashModpos.bahsis(money(z.tips))];
  if (Math.abs(z.cardCollections) >= 0.01) parts.push(soz.cashModpos.kartlaCariTahsilatBanka(money(z.cardCollections)));
  const t = parts.filter(Boolean).join(" · ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Sayım olmayan günün nedeni (tablonun altında; föysüz günü föysüz satırı söyler) */
export function modposNoCountText(z: ModposZ, dil: Dil = "tr"): string | null {
  const soz = kasaRaporuMetin(dil);
  if (z.noCount === "acik") return soz.cashModpos.sayimYokVeriAlindiginda;
  if (z.noCount === "otomatik") return soz.cashModpos.sayimYokGun06;
  return null;
}

/** Kasası açılmamış satış: gün föysüzse tutarların kaynağı, kasa açıkken gelen föysüz satış (başka şube) ayrıca */
export function modposFoysuzText(z: ModposZ, dil: Dil = "tr"): string | null {
  const soz = kasaRaporuMetin(dil);
  const { money } = bicim(dil);
  if (z.foysuz) return soz.cashModpos.kasaAcilmadanSatisYapilmis;
  if (Math.abs(z.foysuzCiro) >= 0.01) return soz.cashModpos.kasasiAcilmamisSatisDa(money(z.foysuzCiro));
  return null;
}

/** Tanınmayan ödeme kodları (belge §6: "diğer" sayılır) */
export function modposUnknownCodesText(z: ModposZ, dil: Dil = "tr"): string | null {
  const soz = kasaRaporuMetin(dil);
  return z.unknownCodes.length ? soz.cashModpos.taninmayanOdemeKoduCiroya(z.unknownCodes.join(", ")) : null;
}

/**
 * Föy kendi içinde tutmuyor (ödemelerin ciroya dahil toplamı ≠ ciro; docs/arsiv/MODPOS-API.md › Eşleme): uyarının başlığı,
 * 1 kuruştan küçük farkta null
 */
export function modposGapTitle(z: ModposZ, dil: Dil = "tr"): string | null {
  const soz = kasaRaporuMetin(dil);
  const { money } = bicim(dil);
  if (Math.abs(z.paymentsGap) < 0.01) return null;
  return soz.cashModpos.eskiKasaKaydindaOdemeler(money(Math.abs(z.paymentsGap)), z.paymentsGap > 0 ? soz.cashModpos.fazla : soz.cashModpos.eksik);
}

const PREVIOUS_FIELDS = (soz: typeof kasaRaporuMetin.tr) => ([
  ["cash", "nakit"],
  ["card", "kart"],
  ["mealCard", soz.cashModpos.yemekKarti],
  ["online", "online"],
  ["other", soz.cashModpos.diger],
  ["offRevenue", soz.cashModpos.odenmezIkram],
  ["countedCash", soz.cashModpos.sayilanNakit],
] as const);

/**
 * Föy değiştiyse (sürüm > 1) önceki sürümle farkı: "Önceki sürüm (dün 23:10): toplam satış 12.400 ₺ → 11.900 ₺ ·
 * nakit … → …". Toplam satış her zaman yazılır (değişmediyse "değişmedi"); öteki alanlar yalnız değiştiyse.
 */
export function modposPreviousLine(sheet: Pick<ModposSheetView, "revision" | "previous" | "state">, z: ModposZ | null, now: Date, dil: Dil = "tr"): string | null {
  const soz = kasaRaporuMetin(dil);
  const { money, num } = bicim(dil);
  const p = sheet.previous;
  if (sheet.revision <= 1 || !p) return null;
  const cur = {
    zTotal: z?.zTotal ?? 0,
    cash: z?.cash ?? 0,
    card: z?.card ?? 0,
    mealCard: z?.mealCard ?? 0,
    online: z?.online ?? 0,
    other: z?.other ?? 0,
    offRevenue: z?.offRevenue ?? 0,
    receipts: z?.receipts ?? 0,
    countedCash: z?.countedCash ?? null,
  };
  const same = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) < 0.01);
  const parts = [same(p.zTotal, cur.zTotal) ? soz.cashModpos.toplamSatisDegismedi(money(cur.zTotal)) : soz.cashModpos.toplamSatis(money(p.zTotal), money(cur.zTotal))];
  if (p.state !== sheet.state) parts.push(soz.cashModpos.durum(STATE_TEXT(soz)[p.state].toLocaleLowerCase(dilYereli(dil)), STATE_TEXT(soz)[sheet.state].toLocaleLowerCase(dilYereli(dil))));
  for (const [k, label] of PREVIOUS_FIELDS(soz)) if (!same(p[k], cur[k])) parts.push(`${label} ${p[k] === null ? "–" : money(p[k])} → ${cur[k] === null ? "–" : money(cur[k])}`);
  if (p.receipts !== cur.receipts) parts.push(soz.cashModpos.fisSayisi(num(p.receipts), num(cur.receipts)));
  return soz.cashModpos.oncekiSurumAlinan(timeText(p.fetchedAt, now, dil), parts.join(" · "));
}

// ---------------------------------------------------------------- Gün görünümünün bölümleri (ModPOS · ladmin · Karşılaştırma)


/** ModPOS bölümünün karoları: ciro, adisyon (ortalamasıyla), kişi (kişi başı), ciro dışı, bahşiş, kasa farkı */
export function modposFacts(z: ModposZ, dil: Dil = "tr"): DayFact[] {
  const soz = kasaRaporuMetin(dil);
  const { money, num } = bicim(dil);
  const avg = perUnit(z.zTotal, z.receipts, dil);
  const head = perUnit(z.zTotal, z.covers, dil);
  const counted = z.cashDiff !== null;
  // Sayım yoksa nedeni (sayım var ama fark yazılmadıysa "–"): gün açıktı, 06:00'da kapandı, kasa açılmadı (föysüz),
  // kasa kapandı ama Z'ye dayanan sayım girilmedi
  const noCount = z.countedCash !== null ? soz.cashModpos.farkYazilmadi : z.noCount === "acik" ? soz.cashModpos.gunAcikti : z.noCount === "otomatik" ? soz.cashModpos.s0600KendiligindenKapandi : z.noCount === "foysuz" ? soz.cashModpos.kasaAcilmadi : soz.cashModpos.sayimGirilmedi;
  return [
    {
      label: soz.cashModpos.toplamSatisCiro,
      value: money(z.zTotal),
      sub: z.zNo ? soz.cashModpos.zNo(z.zNo) : z.kasaSayisi > 1 ? soz.cashModpos.kasa(z.kasaSayisi) : z.foysuz ? soz.cashModpos.kasasiAcilmamisSatis : null,
    },
    { label: soz.cashModpos.adisyonSayisi, value: num(z.receipts), sub: avg ? soz.cashModpos.ortalamaAdisyon(avg) : null },
    { label: soz.cashModpos.kisiSayisi2, value: z.covers !== null ? num(z.covers) : "–", sub: head ? soz.cashModpos.kisiBasi(head) : null },
    { label: soz.cashModpos.ciroDisiOdenmezIkram, value: money(z.offRevenue), sub: soz.cashModpos.ciroyaGirmez },
    { label: soz.cashModpos.bahsis2, value: money(z.tips), sub: null },
    {
      label: soz.cashModpos.kasaFarki,
      value: counted ? diffText(z.cashDiff!, anaParaBicimi(dil), dil) : z.countedCash !== null ? "–" : soz.cashModpos.sayimYok,
      sub: counted ? (noOpening(z) ? soz.cashModpos.acilissizEskiKasadaYok : soz.cashModpos.sayilanBeklenen) : noCount,
      tone: counted && !noOpening(z) ? (diffKind(z.cashDiff!) === "even" ? "good" : "warn") : null,
    },
  ];
}

/** Açılış ModPOS'a girilmemiş (0): kafede başlangıç nakdi ModPOS'ta tutulmaz, önceki günün devridir */
const noOpening = (z: ModposZ) => !z.foysuz && Math.abs(z.openingCash) < 0.005;

/** ModPOS'un ödeme kanalları (ciroya göre payı) ve toplamı (föy kendi içinde tutuyor mu) */
export function modposPayments(z: ModposZ, dil: Dil = "tr"): DayLine[] {
  const soz = kasaRaporuMetin(dil);
  const total = kurus(z.cash + z.card + z.mealCard + z.online + z.other);
  return [...paymentLines(z, z.zTotal, dil), paymentsTotalLine(total, z.zTotal, { same: soz.cashModpos.ciroylaAyni, from: soz.cashModpos.cirodan }, undefined, dil)];
}

const DAYANAK_TEXT = (soz: typeof kasaRaporuMetin.tr): Record<string, string> => ({ Z_RAPORU: soz.cashModpos.zRaporu, CANLI: soz.cashModpos.gunAcikkenAnlik, OTOMATIK_KAPANIS: soz.cashModpos.s0600KendiligindenKapanis });

/**
 * ModPOS'un nakit kasası: açılış + nakit satış + nakit cari tahsilat − gider = beklenen; sayılan ve fark; kartla cari
 * tahsilat (banka POS'unda var, Z'nin kartında yok). Föysüz günde (kasa açılmadı) boş
 */
export function modposCash(z: ModposZ, foy: KasaFoyu, dil: Dil = "tr"): DayLine[] {
  const soz = kasaRaporuMetin(dil);
  const { money } = bicim(dil);
  if (z.foysuz) return [];
  const dayanak = [...new Set(foy.kasalar.map((k) => k.nakitKasa?.dayanak).filter((d): d is string => Boolean(d)))];
  // Denklemin her satırı aynı kaynaktan: nakit mutabakatının nakit satışı (Z anındaki); yoksa nakit ödemenin satışı.
  // Kapanıştan sonra nakit ödeme değiştiyse (KAPANISTAN_SONRA_CIRO_DEGISTI) şu anki tutar altta yazılır
  // Kasa kasa (açılış, cari tahsilat ve gider de foyZ'de böyle): mutabakatın nakit satışı, yoksa o kasanın nakit ödemeleri
  const zSales = kurus(foy.kasalar.reduce((a, k) => a + (k.nakitKasa?.nakitSatis ?? k.odemeler.filter((o) => modposBucket(o) === "cash").reduce((s, o) => s + o.satis, 0)), 0));
  const moved = Math.abs(zSales - z.cash) >= 0.01;
  const lines: DayLine[] = [
    // Kafede başlangıç nakdi ModPOS'a girilmez (sahibin kararı, 4 Kasım 2026): açılış önceki günün devridir
    noOpening(z) ? { label: soz.cashModpos.acilis, value: soz.cashModpos.eskiKasadaYok, sub: soz.cashModpos.oncekiGununDevriKasa } : { label: soz.cashModpos.acilis, value: money(z.openingCash) },
    { label: soz.cashModpos.nakitSatis, value: money(zSales), sub: moved ? soz.cashModpos.suAnkiNakitOdemeler(money(z.cash)) : null, tone: moved ? "warn" : null },
    { label: soz.cashModpos.nakitCariTahsilat, value: money(z.cashIn) },
    { label: soz.cashModpos.gider, value: money(z.cashOut) },
    { label: soz.cashModpos.beklenen, value: z.expectedCash !== null ? money(z.expectedCash) : "–", strong: true },
    {
      label: soz.cashModpos.sayilan2,
      value: z.countedCash !== null ? money(z.countedCash) : soz.cashModpos.sayimYok,
      sub: dayanak.length ? soz.cashModpos.dayanak(dayanak.map((d) => DAYANAK_TEXT(soz)[d] ?? d).join(", ")) : null,
    },
    {
      label: soz.cashModpos.fark2,
      value: z.cashDiff !== null ? diffText(z.cashDiff, anaParaBicimi(dil), dil) : "–",
      sub: z.cashDiff !== null && noOpening(z) ? soz.cashModpos.eskiKasaninHesabiAcilissiz : null,
      tone: z.cashDiff === null || noOpening(z) ? null : diffKind(z.cashDiff) === "even" ? "good" : "warn",
      strong: true,
    },
  ];
  if (Math.abs(z.cardCollections) >= 0.01) lines.push({ label: soz.cashModpos.kartlaCariTahsilat, value: money(z.cardCollections), sub: soz.cashModpos.bankaPosVarZ });
  return lines;
}

/** Kasanın açık kaldığı süre: "15 sa 16 dk" (açılış ya da kapanış yoksa, ya da ters sırada null) */
export function modposOpenFor(k: Pick<FoyKasa, "acilis" | "kapanis">, dil: Dil = "tr"): string | null {
  const soz = kasaRaporuMetin(dil);
  const a = k.acilis.zaman ? Date.parse(k.acilis.zaman) : NaN;
  const b = k.kapanis.zaman ? Date.parse(k.kapanis.zaman) : NaN;
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return null;
  const min = Math.round((b - a) / 60_000);
  const h = Math.floor(min / 60);
  return h ? soz.cashModpos.saDk(h, min % 60) : soz.cashModpos.dk(min);
}

/**
 * Föyün künyesi: ModPOS'ta hazırlandığı ve panele alındığı an, kesin mi (değilse neden), sürüm. Önceki sürümün farkı
 * ayrı satırdır (modposPreviousLine)
 */
export function modposSheetMeta(sheet: Pick<ModposSheetView, "final" | "fetchedAt" | "revision" | "foy">, now: Date, dil: Dil = "tr"): string[] {
  const soz = kasaRaporuMetin(dil);
  const lines: string[] = [];
  if (sheet.foy.olusturulma) lines.push(soz.cashModpos.eskiKasadaHazirlandi(timeText(sheet.foy.olusturulma, now, dil)));
  lines.push(soz.cashModpos.paneleAlindi(timeText(sheet.fetchedAt, now, dil)));
  lines.push(sheet.final ? soz.cashModpos.kesinKasalarKapaliErtesi : soz.cashModpos.kesinDegilErtesiSabah);
  if (sheet.revision > 1) lines.push(soz.cashModpos.surumEskiKasadaSonradan(sheet.revision));
  return lines;
}

/**
 * Karşılaştırmanın satırları: çekirdeğin satırları (modposTableRows) ve iki bilgi satırı: ödemelerin toplamı (iki
 * taraf kendi içinde tutuyor mu) ve raporda banka POS yazıldıysa banka POS ↔ ModPOS'un kartı (kartla cari tahsilat
 * dahil: banka gün sonunda ikisi de var)
 */
export function modposCompareRows(report: ModposReportFields | null, z: ModposZ, dil: Dil = "tr"): ModposCompareRow[] {
  const soz = kasaRaporuMetin(dil);
  const rows = modposTableRows(report, z, dil);
  const info = (key: string, label: string, a: number | null, b: number): ModposCompareRow => {
    const diff = a === null ? null : kurus(b - a);
    return { key, label, report: a, modpos: b, diff: diff === 0 ? 0 : diff, tone: a === null ? "none" : diff !== null && Math.abs(diff) >= 0.01 ? "info" : "same", money: true };
  };
  rows.push(info("payments", soz.cashModpos.odemelerinToplami, report ? computeCash(report).paymentsTotal : null, kurus(z.cash + z.card + z.mealCard + z.online + z.other)));
  if (report && report.bankPos !== null && !z.foysuz) rows.push(info("bankPos", soz.cashModpos.bankaPosEskiKasa, report.bankPos, kurus(z.card + z.cardCollections)));
  return rows;
}

/** Karşılaştırmanın özeti: "13 satır aynı · 1 alan farklı yazılmış · 2 satırda bilgi farkı" */
export function modposCompareSummary(rows: readonly ModposCompareRow[], z: ModposZ, hasReport: boolean, dil: Dil = "tr"): string {
  const soz = kasaRaporuMetin(dil);
  if (!hasReport) return soz.cashModpos.buGunIcinKasa;
  if (!modposComparable(z)) return soz.cashModpos.eskiKasaKaydiVerisi;
  const count = (t: ModposCompareRow["tone"]) => rows.filter((r) => r.tone === t).length;
  const [same, diff, info] = [count("same"), count("diff"), count("info")];
  return [
    soz.cashModpos.eskiKasaKaydiIle(same),
    diff ? soz.cashModpos.alanFarkliYazilmis(diff) : soz.cashModpos.farkliYazilanAlanYok,
    info ? soz.cashModpos.satirdaBilgiFarki(info) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Ödenmez / ikram dökümü (ciroya girmeyen ödeme satırları: ikram, ödenmez, zayi, hediye kartı, sadakat ikramı, değişim
 * mahsubu, ciroya dahil olmayan "diğer"): kod kod tutar ve kırılımı (kime / hangi kuruma); sonda föyün ciro dışı
 * toplamıyla tutuyor mu. Kasasız satışın (föysüz) satırları Z özetinin kuralıyla seçilir (foysuzBucket: ciroyaDahil
 * gelmeyen DIGER ve tanınmayan kod Diğer'dir, ciroya dahil) ve şube şube ayrı yazılır. Kasa açılmışken gelen föysüz
 * satış başka şubenindir, föyün toplamlarına girmez (foyZ): satırı "toplamlara girmez" der, denetime katılmaz.
 * Kasasız günde (föy yalnız föysüz satış) föysüz satırlar toplamın kendisidir. Hiç yoksa boş
 */
export function modposOffLines(foy: KasaFoyu, z: ModposZ | null, dil: Dil = "tr"): DayLine[] {
  const soz = kasaRaporuMetin(dil);
  const { money } = bicim(dil);
  type Entry = { label: string; tutar: number; parts: Map<string, number>; counted: boolean; note: string | null };
  const by = new Map<string, Entry>();
  const add = (key: string, label: string, tutar: number, parts: { ad: string; tutar: number }[], counted: boolean, note: string | null) => {
    const e = by.get(key) ?? { label, tutar: 0, parts: new Map<string, number>(), counted, note };
    e.tutar = kurus(e.tutar + tutar);
    for (const p of parts) e.parts.set(p.ad, kurus((e.parts.get(p.ad) ?? 0) + p.tutar));
    by.set(key, e);
  };
  const kasali = foy.kasalar.length > 0;
  const multi = foy.kasalar.length > 1;
  for (const k of foy.kasalar) {
    const where = multi ? k.kasaAdi || k.sube : null;
    for (const o of k.odemeler) {
      if (modposBucket(o) === "off") add(`${o.kod}|${where ?? ""}`, `${o.yontem} (${o.kod})${where ? ` · ${where}` : ""}`, o.satis, o.kirilim, true, null);
    }
  }
  for (const f of foy.foysuzGunler) {
    const sube = f.sube || soz.cashModpos.adsizSube;
    for (const o of f.odemeler) {
      if (foysuzBucket(o) === "off") add(soz.cashModpos.kasasiz(o.kod, sube), soz.cashModpos.kasasiz2(o.yontem, o.kod, sube), o.tutar, [], !kasali, kasali ? soz.cashModpos.baskaSubeninKasasizSatisi : null);
    }
  }
  if (!by.size) return [];
  const lines: DayLine[] = [...by.values()].map((e) => ({
    label: e.label,
    value: money(e.tutar),
    sub: [...[...e.parts].map(([ad, t]) => `${ad} ${money(t)}`), e.note].filter(Boolean).join(" · ") || null,
  }));
  const sum = kurus([...by.values()].filter((e) => e.counted).reduce((a, e) => a + e.tutar, 0));
  if (z) {
    const gap = kurus(sum - z.offRevenue);
    // Başka şubenin kasasız satırı denetime girmez: metin hangi satırların toplandığını söyler
    const of = [...by.values()].some((e) => !e.counted) ? soz.cashModpos.kasalarinSatirlarinin : soz.cashModpos.satirlarin;
    lines.push({
      label: soz.cashModpos.ciroDisiToplamiEski,
      value: money(z.offRevenue),
      sub: Math.abs(gap) < 0.01 ? soz.cashModpos.toplamiylaAyni(of) : soz.cashModpos.toplami(of, money(sum), money(Math.abs(gap)), gap > 0 ? soz.cashModpos.fazla : soz.cashModpos.eksik),
      tone: Math.abs(gap) < 0.01 ? null : "warn",
      strong: true,
    });
  }
  return lines;
}

/**
 * Föydeki kişiler: kasayı açan ve kapatan personel, ara kasayı yapan, cari tahsilatın müşterisi (kasa kasa). Yalnız
 * yöneticiye çizilir; eski föylerde ad yoksa boş
 */
export function modposPeople(foy: KasaFoyu, dil: Dil = "tr"): DayLine[] {
  const soz = kasaRaporuMetin(dil);
  const { money } = bicim(dil);
  const multi = foy.kasalar.length > 1;
  const lines: DayLine[] = [];
  for (const k of foy.kasalar) {
    const pre = multi ? `${k.kasaAdi || k.sube} · ` : "";
    if (k.acilis.personel) lines.push({ label: soz.cashModpos.kasayiAcan(pre), value: k.acilis.personel, sub: modposClock(k.acilis.zaman), wrap: true });
    if (k.kapanis.personel) lines.push({ label: soz.cashModpos.kasayiKapatan(pre), value: k.kapanis.personel, sub: modposClock(k.kapanis.zaman), wrap: true });
    for (const a of k.araKasalar) {
      if (a.personel) lines.push({ label: `${pre}${a.no !== null ? soz.cashModpos.araKasa(a.no) : soz.cashModpos.araKasa2}`, value: a.personel, sub: modposClock(a.zaman), wrap: true });
    }
    for (const t of k.cariTahsilatlar.kalemler) {
      if (t.musteri) lines.push({ label: soz.cashModpos.cariTahsilat2(pre), value: t.musteri, sub: [money(t.tutar), t.yontem, modposClock(t.zaman)].filter(Boolean).join(" · "), wrap: true });
    }
  }
  return lines;
}

/** Karşılaştırmanın kişi satırı: "ModPOS'ta kapatan Mehmet Kaya · ladmin'de sayan Ece Panel" (ad yoksa null) */
export function modposPeopleLine(foy: KasaFoyu, report: { submittedByName?: string; countedByName?: string | null } | null, dil: Dil = "tr"): string | null {
  const soz = kasaRaporuMetin(dil);
  const closers = [...new Set(foy.kasalar.map((k) => k.kapanis.personel).filter((n): n is string => Boolean(n)))];
  if (!closers.length) return null;
  const counter = report ? (report.countedByName ?? report.submittedByName ?? null) : null;
  return [soz.cashModpos.eskiKasadaKasayiKapatan(closers.join(", ")), counter ? soz.cashModpos.paneldeKasayiSayan(counter) : null].filter(Boolean).join(" · ");
}

/** Ham föyün çizilen en çok uzunluğu (ModPOS bölümünün "Ham föy"ü; saklanan her zaman tamdır) */
export const MODPOS_RAW_SHOWN = 200_000;

/** Tanınmayan alanların satırları ("kasa.0.satis.yeniAlan: 42"); yoksa boş */
export function modposExtraLines(foy: KasaFoyu, dil: Dil = "tr"): string[] {
  const soz = kasaRaporuMetin(dil);
  return (foy.ekAlanlar ?? []).map((e) => `${e.yol}: ${e.deger || soz.cashModpos.bos}`);
}
