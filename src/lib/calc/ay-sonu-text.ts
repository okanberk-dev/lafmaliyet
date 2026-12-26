/**
 * Ay sonu tahmininin metinleri (docs/planlar/ay-sonu-tahmini.md §11, §12.3–§12.6): kartın blokları ve uyarıları, gün gün
 * liste, zilin satırı, haftalık özetin maddesi, döküm ve bilgi metinleri. Saf: hesap src/lib/calc/ay-sonu.ts'ten
 * (`aySonu`, `aySonuOf`) gelir, burada yalnız yazıya döker. Tahminler 100 ₺'ye yuvarlı ve "≈" ile; bugüne kadarki
 * rakamlar tam lira. Başlıklarda sonda nokta yok. Kişi adı yok (maaş "Sabit giderler"in içinde, bölüm toplamıyla).
 *
 * `dil` yalnız yazıyı seçer (docs/DIL.md): satırlar, sıraları, değerleri ve bağlantıları iki dilde aynıdır. Verilmeyen
 * çağrı (dışa aktarma, asistanın ve MCP'nin yanıtı) Türkçedir
 */

import { aySonuKartMetin } from "../ay-sonu-kart-metin";
import { aySonuRakamMetin } from "../ay-sonu-rakam-metin";
import type { BreakdownGroup } from "../breakdown";
import { SHARED_COSTS_NOTE } from "../branch-view";
import { MONTH_NAMES } from "../constants";
import type { Dil } from "../dil";
import { bicim } from "../dil/bicim";
import { cozHata } from "../dil/hata";
import { ortakBicim } from "../dil/ortak-bicim";
import { genelBakisDokumMetin } from "../genel-bakis-dokum-metin";
import { kayitliKategori } from "../harcama-kayit-metin";
import { haftalikEpostaMetin } from "../weekly/haftalik-eposta-metin";
import { numPossessive } from "../format";
import { addDays, dayMonthTR, longDateTR } from "../reminders";
import { AY_SONU, type AySonu, type AySonuNoteCode } from "./ay-sonu";
import { malMaliyetiAciklamasi, malMaliyetiMetin } from "./engine/mal-maliyeti-metin";

// ---------------------------------------------------------------- Biçim

/** Tahminin yuvarlanması (100 ₺; §1, K15) */
export const roundTl = (v: number) => Math.round(v / AY_SONU.ROUND_TL) * AY_SONU.ROUND_TL;
const MINUS = "−";
/** "−18.000 ₺" (eksi işaretiyle) */
export const signedTl = (v: number, dil: Dil = "tr") => {
  const { tl } = bicim(dil);
  return v < 0 && Math.round(-v) !== 0 ? `${MINUS}${tl(-v)}` : tl(Math.abs(v) < 0.5 ? 0 : v);
};
/** Tahmin: "≈ 31.500 ₺", eksi "≈ −18.000 ₺" */
export const approx = (v: number, dil: Dil = "tr") => `≈ ${signedTl(roundTl(v), dil)}`;
/** Ayın adı: "Kasım" */
export const monthName = (month: string) => MONTH_NAMES[Number(month.slice(5, 7)) - 1];
/** "%102'si" (oranın yüzdesi, tam sayıya yuvarlı, iyelik ekiyle) */
const pctPossessive = (v: number) => `%${numPossessive(Math.round(v * 100))}`;
/** Ayın adı ve iyelik ekli oran dilde: "%102'si" / "102%" (İngilizcede ek yok) */
const ayDilde = (month: string, dil: Dil) => (dil === "en" ? ortakBicim(dil).monthLabel(month).split(" ")[0] : monthName(month));
const payDilde = (v: number, dil: Dil) => (dil === "en" ? ortakBicim(dil).pct(v, 0) : pctPossessive(v));
/** Kesim günü: ay bilgisi yoksa ayın 1'inden önceki gün */
export const cutoffDate = (a: Pick<AySonu, "month" | "todate">) =>
  a.todate.cutoffDay > 0 ? `${a.month}-${String(a.todate.cutoffDay).padStart(2, "0")}` : addDays(`${a.month}-01`, -1);
/** "18, 19 Kasım" (aynı ayın günleri); ay değişirse her gün ayıyla */
function daysText(dates: readonly string[], dil: Dil): string {
  if (!dates.length) return "";
  const sameMonth = dates.every((d) => d.slice(0, 7) === dates[0].slice(0, 7));
  if (!sameMonth) return dates.map((d) => dayMonthTR(d, dil)).join(", ");
  return `${dates.map((d) => Number(d.slice(8, 10))).join(", ")} ${ayDilde(dates[0].slice(0, 7), dil)}`;
}

// ---------------------------------------------------------------- Bağlantılar

export const AY_SONU_ANCHOR = "ay-sonu-tahmini";
export const AY_SONU_HREF = `/panel#${AY_SONU_ANCHOR}`;
const PRODUCTS_HREF = "/panel/urunler";
const SALES_HREF = "/panel/satislar";
const COUNT_HREF = "/panel/sayim";
const SHIFTS_HREF = "/panel/vardiya";
const kasaHref = (day: string) => `/panel/kasa?gun=${day}`;
export const pnlHref = (month: string) => `/panel/gelir-gider?yil=${month.slice(0, 4)}`;

// ---------------------------------------------------------------- Bilgi metinleri (§12.6)

/** Genel bakış'taki "Ay sonu tahmini kâr/zarar" rakamının bilgi ipucu */
export const aySonuBilgisi = (dil: Dil = "tr") => aySonuRakamMetin(dil).bilgi;
export const AY_SONU_STAT_INFO = aySonuRakamMetin.tr.bilgi;
/** Standart ayın başabaş KPI'ının adı ve ipucu cümlesi (§12.1, §12.6): bağımlılıksız modülde, istemci bileşenleri için */
export { BREAK_EVEN_STANDARD_LABEL, BREAK_EVEN_STANDARD_MONTHLY_LABEL, BREAK_EVEN_STANDARD_NOTE } from "./break-even-label";

// ---------------------------------------------------------------- Kartın başlığı ve blokları (§12.2, §12.3)

/** "Kasım ay sonu tahmini" */
export const aySonuTitle = (month: string, dil: Dil = "tr") => aySonuRakamMetin(dil).baslik(ayDilde(month, dil));

/** Tahmin yokken rakamın altındaki kısa neden (kartın `erken` ve `oran-yok` uyarısının başlığı); başka durumda null */
export function aySonuErken(a: AySonu, dil: Dil = "tr"): string | null {
  const note = a.notes.find((n) => n.code === "erken" || n.code === "oran-yok");
  if (!note) return null;
  const m = aySonuRakamMetin(dil);
  return note.code === "oran-yok" ? m.oranYok : m.erken(num(note.data, "n") ?? 0, a.scope.kind === "sube");
}

/** Kartın başlığı ve açıklaması: "20 Kasım itibarıyla · 10 gün kaldı"; şube seçiliyse önünde şube adı */
export function aySonuHeader(a: AySonu, dil: Dil = "tr"): { title: string; description: string } {
  const m = aySonuKartMetin(dil);
  const base = m.itibariyla(dayMonthTR(cutoffDate(a), dil), m.gunKaldi(a.remaining.days));
  return { title: aySonuTitle(a.month, dil), description: a.scope.kind === "sube" ? `${a.scope.name} · ${base}` : base };
}

/** Bir blok satırı (KeyValue): ham değer, ekranda yazan değer ve ekleri */
export interface AySonuRow {
  key: string;
  label: string;
  /** Ham değer (yuvarlanmamış); bilgi satırında null */
  value: number | null;
  display: string;
  sub?: string;
  /** Değerin yanındaki rozet ("az veri", "aşıldı", mal maliyetinin yöntemi) */
  badge?: string;
  /** Satırın bilgi ipucu */
  tip?: string;
  strong?: boolean;
  /** Eksi tutar işaretle (kâr / zarar) */
  signed?: boolean;
  href?: string;
  hrefLabel?: string;
  /** Yapılan ÷ başabaş (ilerleme çubuğu) */
  progress?: number;
}

export interface AySonuBlock {
  key: "bugune-kadar" | "ay-sonu" | "basabas";
  title: string;
  sub?: string;
  rows: AySonuRow[];
  /** Satırların yerine ya da altına yazılan cümle (başabaş aşıldı, ayın günleri bitti) */
  note?: string;
}

/** Mal maliyetinin yöntem rozeti (§12.3) */
function cogsBadge(method: AySonu["todate"]["cogsMethod"], dil: Dil): string | undefined {
  const { yontem } = malMaliyetiMetin(dil);
  if (method === "tahmin" || method === "sube") return yontem.tahmin;
  if (method === "sayim") return yontem.sayim;
  if (method === "dagitim") return yontem.dagitim;
  return undefined;
}

/**
 * "Değişken maliyet" satırının ipucu (§5): oranlar ve kaynağı, mal maliyetinin açıklaması (motorun `cogsInfo`'su,
 * kişisiz). Oran yoksa null
 */
export function ratiosText(a: AySonu, dil: Dil = "tr"): string | null {
  const r = a.ratios;
  if (!r) return null;
  const m = aySonuKartMetin(dil);
  const { pct } = ortakBicim(dil);
  const malFatura = a.notes.some((n) => n.code === "mal-fatura");
  const head = r.source === "bu-ay" ? m.buAyinOrani : m.gecenAyinOrani;
  const parts = [
    `${m.mal(pct(r.cogs))}${malFatura ? m.malFaturadan : ""}`,
    `POS ${pct(r.pos)}`,
    ...(r.invoice > 0 || r.commissionLag ? [`${m.komisyonFaturalari(pct(r.invoice))}${r.commissionLag ? m.komisyonGelmedi : ""}`] : []),
  ];
  const aciklama = malMaliyetiAciklamasi(a.todate.cogsInfo, dil);
  const info = aciklama ? ` ${aciklama}` : "";
  return `${head}: ${parts.join(" + ")}.${info}`;
}

/**
 * Kartın üç bloğu (§12.3): Bugüne kadar (KDV hariç, Gelir-gider'deki gibi), Böyle giderse ay sonu (tahmin yoksa null:
 * yerinde "erken" ya da "oran-yok" uyarısı), Zarar etmemek için (KDV dahil, kasadaki gibi; oran yoksa ya da katkı payı
 * sıfır ya da eksiyse null: yerinde uyarı)
 */
export function aySonuBlocks(a: AySonu, dil: Dil = "tr"): { todate: AySonuBlock; outlook: AySonuBlock | null; breakEven: AySonuBlock | null } {
  const m = aySonuKartMetin(dil);
  const { tl } = bicim(dil);
  const yaklasik = (v: number) => approx(v, dil);
  const t = a.todate;
  const komisyon = t.posCommission + t.invoiceCommission;
  const todate: AySonuBlock = {
    key: "bugune-kadar",
    title: m.buguneKadar,
    sub: m.kdvHaricGelirGider,
    rows: [
      { key: "ciro", label: m.ciro, value: t.total, display: tl(t.total), sub: m.gunde(t.openDays) },
      { key: "mal", label: m.urunMaliyeti, value: t.cogs, display: tl(t.cogs), badge: cogsBadge(t.cogsMethod, dil) },
      { key: "komisyon", label: m.komisyon, value: komisyon, display: tl(komisyon) },
      { key: "sabit", label: m.sabitGiderler, value: t.fixed, display: tl(t.fixed), sub: m.sabitAlt(t.prorationDays, a.dim) },
      { key: "net", label: m.net, value: t.profit, display: signedTl(t.profit, dil), strong: true, signed: true, href: pnlHref(a.month), hrefLabel: m.gelirGiderAc },
    ],
  };

  let outlook: AySonuBlock | null = null;
  const r = a.ratios;
  const k = a.remaining.kasa;
  if (a.state === "tahmin" && r && k && a.profit && a.revenueEnd) {
    const N = a.remaining.days;
    const remainingNet = r.netRatio * k.mid + a.remaining.site;
    const variableEnd = t.cogs + komisyon + a.fixedEnd.commissionLag + r.variable * remainingNet;
    const E = a.fixedEnd.total - a.fixedEnd.engine;
    const n = a.fixedEnd.estimates.length;
    outlook = {
      key: "ay-sonu",
      title: m.boyleGiderse,
      rows: [
        { key: "kalan-ciro", label: m.kalanCiro(N), value: k.mid, display: yaklasik(k.mid), sub: m.sonHaftalardan },
        { key: "ciro", label: m.aySonuCiro, value: a.revenueEnd.mid, display: yaklasik(a.revenueEnd.mid) },
        { key: "degisken", label: m.degiskenMaliyet, value: variableEnd, display: yaklasik(variableEnd), tip: ratiosText(a, dil) ?? undefined },
        {
          key: "sabit",
          label: m.sabitGiderler,
          value: a.fixedEnd.total,
          display: yaklasik(a.fixedEnd.total),
          ...(E > 0.005 ? { sub: m.tahminPayi(yaklasik(E), n) } : {}),
        },
        { key: "kar", label: m.tahminiKarZarar, value: a.profit.mid, display: yaklasik(a.profit.mid), strong: true, signed: true },
        { key: "aralik", label: m.aralik, value: null, display: `${m.temkinli(yaklasik(a.profit.low))} · ${m.iyimser(yaklasik(a.profit.high))}` },
        {
          key: "dayanak",
          label: m.dayanak,
          value: null,
          display: m.dayanakMetni(a.basis.observed),
          ...(a.quality === "az-veri" ? { badge: m.azVeri } : {}),
        },
      ],
    };
  }

  let breakEven: AySonuBlock | null = null;
  const be = a.breakEven;
  if (be) {
    const N = a.remaining.days;
    const rows: AySonuRow[] = [
      { key: "basabas", label: m.basabasCirosu, value: be.kasaMonth, display: yaklasik(be.kasaMonth), ...(be.covered ? { badge: m.asildi } : {}) },
      { key: "yapilan", label: m.yapilan, value: be.done, display: tl(be.done), progress: be.kasaMonth > 0 ? be.done / be.kasaMonth : 1 },
      { key: "kalan", label: m.kalan, value: be.remaining, display: yaklasik(be.remaining) },
    ];
    let note: string | undefined;
    if (be.covered) note = m.karsilandi;
    else if (be.perDay === null) note = m.bitti;
    else {
      const recent = a.remaining.perDay;
      rows.push({
        key: "gunde",
        label: m.gundeEnAz(N),
        value: be.perDay,
        display: yaklasik(be.perDay),
        strong: true,
        ...(recent ? { sub: m.buGunler(yaklasik(recent.mid)) } : {}),
      });
    }
    const tg = a.target;
    if (tg) {
      const reachedText = tg.reached && a.profit ? m.hedefeUlasiliyor(yaklasik(a.profit.mid)) : undefined;
      rows.push({
        key: "hedef",
        label: m.hedefIcin(tl(tg.amount)),
        value: tg.perDay,
        display: tg.perDay === null ? (N > 0 ? "–" : m.gunKaldi(0)) : yaklasik(tg.perDay),
        ...(reachedText ? { sub: reachedText } : {}),
      });
    }
    breakEven = { key: "basabas", title: m.zararEtmemek, sub: m.kdvDahilKasa, rows, ...(note ? { note } : {}) };
  }
  return { todate, outlook, breakEven };
}

/** Gün gün tahminin bir satırı: "29 Kasım Pazar · ≈ 41.000 ₺"; eksik gün "rapor yok", kapalı gün "kapalı" ve tutarsız */
export interface AySonuDayRow {
  date: string;
  label: string;
  value: number | null;
  display: string;
  sub?: string;
}

/**
 * "Gün gün tahmin" listesi (§12.3): günler tarih sırasıyla, "Tümü"de şubelerin toplamı. Raporu eksik gün "rapor yok",
 * bütün şubelerin kapalı olduğu gün "kapalı" (tutarsız); bir şube kapalıysa alt yazıda adı
 */
export function aySonuDayList(a: AySonu, dil: Dil = "tr"): AySonuDayRow[] {
  const m = aySonuKartMetin(dil);
  const names = new Map(a.basis.branches.map((b) => [b.id, b.name]));
  const tumu = a.scope.kind === "tumu";
  const dates = [...new Set([...a.remaining.dayList.map((d) => d.date), ...a.remaining.closed.map((c) => c.date)])].sort();
  return dates.map((date) => {
    const est = a.remaining.dayList.filter((d) => d.date === date);
    const closed = a.remaining.closed.filter((c) => c.date === date).map((c) => names.get(c.branchId) ?? c.branchId);
    const label = longDateTR(date, dil);
    if (!est.length) return { date, label, value: null, display: m.kapali, ...(tumu && closed.length ? { sub: m.kapaliSubeler(closed.join(", ")) } : {}) };
    const value = est.reduce((s, d) => s + d.value.mid, 0);
    const missing = est.filter((d) => d.missing).map((d) => names.get(d.branchId) ?? d.branchId);
    const noData = est.every((d) => d.samples === 0);
    const subs = [
      ...(missing.length ? [tumu ? m.raporYokSubeler(missing.join(", ")) : m.raporYok] : []),
      ...(tumu && closed.length ? [m.kapaliSubeler(closed.join(", "))] : []),
    ];
    return { date, label, value, display: noData ? m.veriYok : approx(value, dil), ...(subs.length ? { sub: subs.join(" · ") } : {}) };
  });
}

// ---------------------------------------------------------------- Tahmin edilen kalemler

/** Tahmin edilen giderin adı: kalıp satırın ve panelin açtığı kategorinin İngilizcesi katalogda, kullanıcının kategorisi yazıldığı gibi */
const estimateLabel = (e: { key: string; label: string }, dil: Dil): string => genelBakisDokumMetin(dil).satirAdi(e.key) ?? kayitliKategori(e.label, dil);

/** Kartın "Tahmin edilen kalemler" listesi (dökümün aynı grubuyla aynı satırlar): gelmemiş komisyon faturaları sonda */
export function aySonuEstimates(a: AySonu, dil: Dil = "tr"): { key: string; label: string; sub: string; amount: number }[] {
  const m = aySonuRakamMetin(dil);
  return [
    ...a.fixedEnd.estimates.map((e) => ({ key: e.key, label: estimateLabel(e, dil), sub: m.kaynak(e.source), amount: e.amount })),
    ...(a.fixedEnd.commissionLag > 0.005 ? [{ key: "komisyon-gecikme", label: m.gelmemisKomisyon, sub: m.gecenAyinOraniyla, amount: a.fixedEnd.commissionLag }] : []),
  ];
}

// ---------------------------------------------------------------- Uyarılar (§12.4)

export interface AySonuNotice {
  code: AySonuNoteCode;
  tone: "bad" | "warn" | "neutral";
  risk?: "para" | "veri";
  /** Sonda nokta yok */
  title: string;
  text: string;
  action?: { label: string; href: string };
}

const num = (data: Record<string, string | number>, key: string): number | null => (typeof data[key] === "number" ? (data[key] as number) : null);
const str = (data: Record<string, string | number>, key: string): string => (typeof data[key] === "string" ? (data[key] as string) : "");

/** `zarar` uyarısının ikinci satırı (kartta); zilde ve haftalık özette biraz farklı yazılır */
function lossText(a: AySonu, data: Record<string, string | number>, dil: Dil): string {
  const m = aySonuKartMetin(dil);
  const N = num(data, "days") ?? a.remaining.days;
  const v = num(data, "v");
  if (v !== null) return m.zararBuyuyor(payDilde(v, dil));
  const perDay = num(data, "perDay");
  if (N <= 0 || perDay === null) return m.bitti;
  const recent = num(data, "recent");
  return `${m.zararGerekiyor(N, approx(perDay, dil))}${recent !== null ? m.zararSonHaftalar(approx(recent, dil)) : ""}.`;
}

/**
 * Kartın uyarıları (§12.4), önem sırasıyla. `openable`: rolün açabildiği bağlantı (src/lib/roles.ts › openableHref; açamazsa
 * null): rol açamadığı ekrana bağlantı görmez. Verilmezse bağlantıların hepsi
 */
export function aySonuNotes(a: AySonu, opts: { openable?: (href: string) => string | null } = {}, dil: Dil = "tr"): AySonuNotice[] {
  const m = aySonuKartMetin(dil);
  const { pct } = ortakBicim(dil);
  const yaklasik = (v: number) => approx(v, dil);
  const sube = a.scope.kind === "sube";
  const action = (label: string, href: string) => {
    const h = opts.openable ? opts.openable(href) : href;
    return h ? { action: { label, href: h } } : {};
  };
  return a.notes.map((note): AySonuNotice => {
    const d = note.data;
    switch (note.code) {
      case "zarar":
        return { code: note.code, tone: "bad", risk: "para", title: m.zararBaslik(ayDilde(a.month, dil), yaklasik(num(d, "loss") ?? 0)), text: lossText(a, d, dil) };
      case "katki-negatif":
        return {
          code: note.code,
          tone: "bad",
          risk: "para",
          title: m.katkiNegatif(payDilde(num(d, "v") ?? 0, dil)),
          text: m.katkiNegatifAlt,
          ...action(m.urunler, PRODUCTS_HREF),
        };
      case "katki-dusuk":
        return {
          code: note.code,
          tone: "warn",
          risk: "para",
          title: m.katkiDusuk(pct(num(d, "c") ?? 0)),
          text: m.katkiDusukAlt,
          ...action(m.urunler, PRODUCTS_HREF),
        };
      case "eksik-gun": {
        const days = str(d, "days").split(",").filter(Boolean);
        return {
          code: note.code,
          tone: "warn",
          risk: "veri",
          title: m.eksikGun(days.length, daysText(days, dil)),
          text: m.eksikGunAlt,
          ...action(m.kasaRaporu, kasaHref(str(d, "first") || days[0])),
        };
      }
      case "elle-ay": {
        const name = str(d, "name");
        return {
          code: note.code,
          tone: "warn",
          risk: "veri",
          title: m.elleAy(num(d, "n") ?? 0),
          text: m.elleAyAlt(name, num(d, "m") ?? 0, num(d, "n") ?? 0),
          ...action(m.satislar, SALES_HREF),
        };
      }
      case "tahmini-gider": {
        // Notun adları motorun Türkçesi: İngilizcede kalıp satırlar dökümdeki adıyla, kullanıcının kategorisi yazıldığı gibi
        const adlar = dil === "tr" ? str(d, "labels") : a.fixedEnd.estimates.map((e) => estimateLabel(e, dil)).join(", ") || str(d, "labels");
        return { code: note.code, tone: "neutral", title: m.tahminiGider(adlar), text: m.tahminiGiderAlt };
      }
      case "komisyon-gecikme":
        return {
          code: note.code,
          tone: "neutral",
          title: m.komisyonGecikme,
          text: m.komisyonGecikmeAlt(pct(num(d, "f") ?? 0)),
        };
      case "mal-fatura":
        return {
          code: note.code,
          tone: "warn",
          risk: "veri",
          title: m.malFatura,
          text: m.malFaturaAlt,
          ...action(m.stokSayimi, COUNT_HREF),
        };
      case "ay-basi":
        return { code: note.code, tone: "neutral", title: m.ayBasi, text: m.ayBasiAlt };
      case "kaba-sube":
        return {
          code: note.code,
          tone: "neutral",
          title: m.kabaSube(str(d, "name")),
          text: m.kabaSubeAlt(num(d, "n") ?? 0),
        };
      case "veri-yok-sube":
        return { code: note.code, tone: "neutral", title: m.veriYokSube(str(d, "name")), text: m.veriYokSubeAlt };
      case "parttime-plan":
        return { code: note.code, tone: "neutral", title: m.parttimePlan, text: m.parttimePlanAlt, ...action(m.vardiya, SHIFTS_HREF) };
      case "isletme-geneli":
        return {
          code: note.code,
          tone: "neutral",
          title: m.isletmeGeneli,
          text: num(d, "hidden") ? cozHata(SHARED_COSTS_NOTE, dil) : m.isletmeGeneliAlt(yaklasik(num(d, "total") ?? 0)),
        };
      case "erken": {
        const n = num(d, "n") ?? 0;
        return {
          code: note.code,
          tone: "neutral",
          title: aySonuRakamMetin(dil).erken(n, sube),
          text: m.erkenAlt(AY_SONU.MIN_DAYS),
        };
      }
      case "oran-yok":
        return { code: note.code, tone: "neutral", title: aySonuRakamMetin(dil).oranYok, text: m.oranYokAlt };
    }
  });
}

// ---------------------------------------------------------------- Zil (§11.1)

/** Katkı payı sıfır ya da eksi (not `katki-negatif`; hesabın kayan nokta payıyla aynı karar) */
const negativeOf = (a: AySonu) => a.notes.some((n) => n.code === "katki-negatif");

/** Zilin satırı (src/server/actions/notifications.ts › PanelNotification ile aynı alanlar) */
export interface AySonuBell {
  id: string;
  kind: "warning";
  title: string;
  body: string;
  timeLabel: string;
  unread: true;
  href: string;
  group: "uyari";
}

/**
 * Zilin kimliği: ay ve zararın 10.000 ₺'lik basamağı (okunan satır basamak değişmedikçe yeniden okunmamış olmaz); şube
 * seçiliyken şube de (Tuzla'da okunan satır Tümü'nün aynı basamaktaki satırını okunmuş göstermesin). Tümü'nün kimliği eskisi
 */
export const aySonuBellId = (month: string, step: number, branchId?: string) => `uyari-aysonu-${branchId ? `${branchId}-` : ""}${month}-${step}`;

/** Zilin satırı (yalnız yönetici, seçili kapsam): ortak koşul (`alert`) yoksa null */
export function aySonuBell(a: AySonu, dil: Dil = "tr"): AySonuBell | null {
  const al = a.alert;
  if (!al) return null;
  const m = haftalikEpostaMetin(dil).aySonu;
  const N = a.remaining.days;
  const body =
    a.ratios && negativeOf(a)
      ? `${m.degisken(payDilde(a.ratios.variable, dil))}.${m.bakin}`
      : N <= 0 || al.perDay === null
        ? `${m.bitti}.`
        : `${m.gerekiyor(N, approx(al.perDay, dil))}${al.recentPerDay !== null ? ` (${m.sonHaftalar(approx(al.recentPerDay, dil))})` : ""}.`;
  return {
    id: aySonuBellId(a.month, al.step, a.scope.kind === "sube" ? a.scope.id : undefined),
    kind: "warning",
    title: m.zilBaslik(ayDilde(a.month, dil), approx(-al.loss, dil)),
    body,
    timeLabel: ortakBicim(dil).monthShort(a.month),
    unread: true,
    href: AY_SONU_HREF,
    group: "uyari",
  };
}

// ---------------------------------------------------------------- Haftalık özet (§11.2)

/** Haftalık özetin maddesi (src/lib/weekly/core.ts › WeeklyItem; kaynak `ay-sonu` PR-4'te eklenir) */
export interface AySonuWeekly {
  key: string;
  title: string;
  detail: string;
  /** Zarar, 100 ₺'ye yuvarlı */
  tl: number;
  href: string;
  action: string;
}

/** Haftalık özetin maddesi ("Tümü"; ortak koşul): yoksa null. Kişi ve şube adı yok */
export function aySonuWeekly(a: AySonu, dil: Dil = "tr"): AySonuWeekly | null {
  const m = haftalikEpostaMetin(dil).aySonu;
  const al = a.alert;
  if (!al || a.scope.kind !== "tumu") return null;
  const N = a.remaining.days;
  const loss = roundTl(al.loss);
  const detail =
    a.ratios && negativeOf(a)
      ? m.degisken(payDilde(a.ratios.variable, dil))
      : N <= 0 || al.perDay === null
        ? m.bitti
        : `${m.gerekiyor(N, approx(al.perDay, dil))}${al.recentPerDay !== null ? ` · ${m.sonHaftalar(approx(al.recentPerDay, dil))}` : ""}`;
  return {
    key: `aysonu:${a.month}`,
    title: m.baslik(ayDilde(a.month, dil), approx(al.loss, dil)),
    detail,
    tl: loss,
    href: AY_SONU_HREF,
    action: m.ac,
  };
}

// ---------------------------------------------------------------- Döküm (§12.5)

/** Dökümün verisi (src/app/panel/dashboard-breakdowns.ts › CardBreakdown ile aynı alanlar) */
export interface AySonuBreakdown {
  title: string;
  description: string;
  groups: BreakdownGroup[];
  total?: number;
  totalLabel?: string;
  empty?: string;
}

/**
 * Genel bakış'taki "Ay sonu tahmini kâr/zarar" rakamının ve kartın "Ayrıntı"sının dökümü (§12.5): Bugüne kadar
 * (Gelir-gider bölümleri), Kalan günler (kalan ciro × katkı payı), Ayın kalan sabit gideri (bölüm bölüm), Tahmin edilen
 * kalemler; toplam orta tahmin. Tahmin yoksa boş
 */
export function aySonuBreakdown(a: AySonu, dil: Dil = "tr"): AySonuBreakdown {
  const m = aySonuRakamMetin(dil);
  const title = aySonuTitle(a.month, dil);
  const description = m.aciklama;
  const r = a.ratios;
  const k = a.remaining.kasa;
  if (a.state !== "tahmin" || !a.profit || !r || !k) {
    return { title, description, groups: [], empty: r ? m.kasaVerisiAz : m.oranIcinVeriAz };
  }
  const t = a.todate;
  const sec = a.sections;
  const sections = ["personel", "faturalar", "kira", "genel"] as const;
  const todateRows = [
    { key: "ciro", label: m.ciroKdvHaric, amount: t.total },
    { key: "mal", label: m.urunMaliyeti, amount: -t.cogs },
    { key: "komisyon", label: m.komisyon, amount: -(t.posCommission + t.invoiceCommission) },
    ...(sec ? sections.map((s) => ({ key: s, label: m[s], amount: -sec.todate[s] })) : [{ key: "sabit", label: m.sabitGiderler, amount: -t.fixed }]),
  ];
  const remainingNet = r.netRatio * k.mid + a.remaining.site;
  const restRows = sec
    ? sections.map((s) => ({ key: s, label: m[s], amount: -(sec.end[s] - sec.todate[s]) })).filter((x) => Math.abs(x.amount) >= 0.005)
    : [{ key: "sabit", label: m.sabitGiderler, amount: -(a.fixedEnd.engine - t.fixed) }];
  const estimateRows = aySonuEstimates(a, dil).map((e) => ({ ...e, amount: -e.amount }));
  const groups: BreakdownGroup[] = [
    { key: "bugune-kadar", label: m.buguneKadar, rows: todateRows },
    {
      key: "kalan",
      label: m.kalanGun(a.remaining.days),
      rows: [
        { key: "ciro", label: m.kalanCiro, sub: m.ortanca, amount: remainingNet },
        { key: "degisken", label: m.degiskenMaliyet(ortakBicim(dil).pct(r.variable)), amount: -r.variable * remainingNet },
      ],
    },
    { key: "sabit", label: m.kalanSabitGider, rows: restRows },
    ...(estimateRows.length ? [{ key: "tahmin", label: m.tahminEdilenler, rows: estimateRows }] : []),
  ];
  return { title, description, groups, total: a.profit.mid, totalLabel: m.tahminiKarZarar };
}
