/**
 * Haftalık özetin maddeleri (saf; tests/haftalik-ozet.test.ts). Her yapıcı dar, düz bir girdi alır: başka ekranların
 * nesnelerini src/server/weekly/collect.ts bunlara çevirir; o ekranlarda bir tür değişirse yalnız oradaki eşleme
 * değişir. Hiçbir girdi kişi adı taşımaz (kasa raporunu giren / sayan, kontrol listesini dolduran, notlar). Kurallar ve
 * metinler docs/planlar/haftalik.md §3.2–3.3 (iki dilde haftalik-eposta-metin.ts; son parametre `dil`); tutarlar tl() (tam lira, ₺'den önce bölünmez boşluk), "≈" tahmin demek.
 */

import type { Model } from "@/lib/calc/engine";
import type { WasteEntry } from "@/lib/calc/types";
import type { TillRow } from "@/lib/cash-month";
import { CASH_TOLERANCE } from "@/lib/cash-report";
import { listTitle, lowerFirst, type ChecklistLite } from "@/lib/checklists";
import { MONTH_NAMES } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import { tarihEN } from "@/lib/dil/tarih";
import type { ParaBicimi } from "@/lib/format";
import { ANA_PARA_BICIMI } from "@/lib/para";
import { percentText } from "@/lib/karaoke/occupancy-text";
import { cellReader, comparePairs, type KiyasBranch } from "@/lib/kiyas";
import { kasaHal } from "@/lib/asilpos/kasa-adi";
import type { KasaName } from "@/lib/asilpos/kasa";
import type { SwitchDays } from "@/lib/pos/tills";
import { addDays, daysBetween, longDateTR } from "@/lib/reminders";

import { WEEKLY_BALANCE_MAX_AGE, WEEKLY_CASH_DAYS, WEEKLY_KARAOKE_EMPTY, WEEKLY_MIN_TL, WEEKLY_POS_MIN_DAYS, WEEKLY_SALES_FULL_DAYS, WEEKLY_STOCK_MIN_TL, WEEKLY_WASTE_FACTOR, type WeekInfo, type WeeklyItem } from "./core";
import { haftalikEpostaMetin } from "./haftalik-eposta-metin";
import { trendText } from "./text";

const monthName = (month: string, dil: Dil) => (dil === "en" ? tarihEN.ay(month) : MONTH_NAMES[Number(month.slice(5, 7)) - 1]);
const upperFirst = (v: string, dil: Dil) => `${v.charAt(0).toLocaleUpperCase(dil === "en" ? "en-GB" : "tr-TR")}${v.slice(1)}`;
const inLastWeek = (week: WeekInfo, day: string) => day >= week.lastFrom && day <= week.lastTo;
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
/** Gösterilen tam lira aynıysa iki tutar aynı sayılır (detayda yinelenmesin) */
const sameTl = (a: number, b: number) => Math.round(a) === Math.round(b);

// ---------------------------------------------------------------- Zam (insight: priceLoss, salesBasis)

export interface ZamIn {
  /** Ayda tutarların satış ayı (loss.basis.month); satış listesi yoksa null */
  basisMonth: string | null;
  /** Fiyatına bakılacak ürün sayısı (böyle kalsın denmemiş) */
  actionable: number;
  /** priceAlert().title: "Hammadde zammı: 3 ürünün fiyatına bakın" */
  title: string;
  /** Fiyatına bakılacak ürünler (yalnız ayda kaybı olanlar): boy boy, zammın ayda götürdüğü ve hammadde payları */
  products: { productId: number; name: string; monthly: number; drivers: { ingredientId: number; name: string; monthly: number }[] }[];
}

/**
 * En büyük (ürün adı, hammadde) çifti: boylar toplanır ("Latte: Süt %2,5 zammı ayda ≈ 4.800 ₺ kâr kaybı"). Satış ayı
 * yoksa lira değeri olmayan "Hammadde zammı: 3 ürünün fiyatına bakın".
 */
export function zamItem(i: ZamIn, dil: Dil = "tr"): WeeklyItem | null {
  const m = haftalikEpostaMetin(dil).zam;
  const { tl, monthLabel } = bicim(dil);
  const href = "/panel/urunler#zamlar";
  const action = m.ac;
  if (i.basisMonth === null) {
    if (i.actionable < 1) return null;
    return { key: "zam:fiyat", source: "zam", title: i.title, detail: m.satisYok, tl: null, href, action };
  }
  const pairs = new Map<string, { name: string; ingredient: string; productId: number; ingredientId: number; monthly: number }>();
  for (const p of i.products) {
    for (const d of p.drivers) {
      const k = `${p.name}\u0000${d.ingredientId}`;
      const cur = pairs.get(k);
      if (cur) {
        cur.monthly += d.monthly;
        cur.productId = Math.min(cur.productId, p.productId);
      } else pairs.set(k, { name: p.name, ingredient: d.name, productId: p.productId, ingredientId: d.ingredientId, monthly: d.monthly });
    }
  }
  const top = [...pairs.values()].sort((a, b) => b.monthly - a.monthly)[0];
  if (!top || top.monthly < WEEKLY_MIN_TL) return null;
  const total = sum(i.products.map((p) => p.monthly));
  const parts = [
    sameTl(total, top.monthly) ? null : m.toplam(tl(total)),
    m.bakin(i.actionable),
    m.satislariyla(monthLabel(i.basisMonth)),
  ].filter(Boolean);
  return {
    key: `zam:${top.productId}:${top.ingredientId}`,
    source: "zam",
    title: m.baslik(top.name, top.ingredient, tl(top.monthly)),
    detail: dil === "en" ? upperFirst(parts.join(" · "), dil) : parts.join(" · "),
    tl: top.monthly,
    href,
    action,
  };
}

// ---------------------------------------------------------------- Nakit planı (insight)

export interface CashIn {
  today: string;
  /** Girilen bakiye ve kaç gün önce girildiği; yoksa null */
  opening: { staleDays: number } | null;
  /** İlk eksi gün, o günkü bakiye ve en büyük giderleri (etiket "Maaşlar (Ekim, tahmini)") */
  firstNegative: { date: string; balance: number; top: { title: string; amount: number }[] } | null;
}

/** "1 Kasım Pazar para yetmeyebilir: tahmini −12.400 ₺": bakiye son 7 günde girildiyse ve eksi gün 14 gün içindeyse */
export function cashItem(i: CashIn, dil: Dil = "tr"): WeeklyItem | null {
  const m = haftalikEpostaMetin(dil).nakit;
  const { tl } = bicim(dil);
  const n = i.firstNegative;
  if (!i.opening || i.opening.staleDays > WEEKLY_BALANCE_MAX_AGE || !n) return null;
  if (n.date > addDays(i.today, WEEKLY_CASH_DAYS - 1) || !(n.balance < 0)) return null;
  const top = n.top.map((t) => `${t.title} ${tl(t.amount)}`).join(", ");
  const parts = [top ? m.oGun(top) : null, i.opening.staleDays > 3 ? m.bakiye(i.opening.staleDays) : null].filter((p): p is string => p !== null);
  return {
    key: `nakit:${n.date}`,
    source: "nakit",
    title: m.baslik(longDateTR(n.date, dil), tl(-n.balance)),
    detail: parts.length ? upperFirst(parts.join(" · "), dil) : null,
    tl: -n.balance,
    href: "/panel/hatirlaticilar/nakit",
    action: m.ac,
  };
}

// ---------------------------------------------------------------- Kasa raporları (kasa, fotograf)

export interface KasaIn {
  /** Kasaların biçimi (PN09): Türk lirası özetinde ana para birimi, yabancı şubenin özetinde şubenin (subeParasi); varsayılanı yok */
  para: ParaBicimi;
  /**
   * Eksik maddesinin tabanı, `para`nın biriminde (PN09-taban; OzetTabani.madde): yabancı şubenin özetinde şubenin tabanı.
   * Verilmezse bugünkü sayı (WEEKLY_MIN_TL): Türk lirası özeti hep böyle
   */
  taban?: number;
  week: WeekInfo;
  /**
   * Son beş haftanın raporları (geçen hafta ve önceki dört): Z toplamı, günün cirosu (ödenmez / ikram hariç;
   * src/lib/cash-revenue.ts dayRevenue, verilmezse Z toplamı) ve kasa farkı (eksi eksik)
   */
  reports: { date: string; zTotal: number; revenue?: number; cashDiff: number; branch?: { id: string; name: string } }[];
  /** Geçen hafta açılışı önceki devirle tutmayan gün; null = bilinmiyor (gösterilmez) */
  carryMismatch: number | null;
  /** Geçen hafta iş günü kapandıktan sonra kasa alanı düzeltilen rapor */
  lateEdits: number | null;
  /** Geçen hafta net okunmuş fotoğraftan farklı yazılan rapor */
  photoDiffs: number | null;
}

/** Bütünlük işaretleri (sıfır ve bilinmeyen yazılmaz) */
function kasaFlags(i: KasaIn, dil: Dil): string[] {
  const m = haftalikEpostaMetin(dil).kasa;
  return [
    i.carryMismatch ? m.devir(i.carryMismatch) : null,
    i.lateEdits ? m.duzeltme(i.lateEdits) : null,
    i.photoDiffs ? m.foto(i.photoDiffs) : null,
  ].filter((f): f is string => f !== null);
}

/**
 * Raporları güne toplar: iki şubenin aynı günkü raporları bir gün, günün tutarı ikisinin toplamı (salesLine gibi).
 * Yalnız aynı yöndeki farklar toplanır (çağıran eksikleri ve fazlaları ayrı verir): kasalar ayrıdır, bir şubenin
 * fazlası öbürünün eksiğini kapatmaz.
 */
function byDay(rs: readonly { date: string; cashDiff: number }[]): { date: string; cashDiff: number }[] {
  const days = new Map<string, number>();
  for (const r of rs) days.set(r.date, (days.get(r.date) ?? 0) + r.cashDiff);
  return [...days].map(([date, cashDiff]) => ({ date, cashDiff }));
}

/**
 * Geçen haftanın kasa eksikleri (CASH_TOLERANCE'tan büyük): toplam en az taban (100 ₺; yabancı şubede şubenin tabanı) ise
 * lira değerli madde; değilse bütünlük işareti varsa "Geçen hafta kasa: 2 gün açılış devirle tutmuyor". Bağlantı en çok
 * eksik günün ayına.
 * "N gün" gündür, rapor değil: iki şubenin aynı günkü eksiği tek gün (tutarı ikisinin toplamı); önceden Tuzla ve
 * Marina'nın 20 Ekim'deki eksikleri "2 gün eksik" diye yazılıyordu (denetim 21 Kasım #30).
 */
/** İşletme geneli (Türk lirası) özetin kasa maddesi: ana para biriminin biçimiyle (bugünkü çağrılar, çıktı aynı) */
export function kasaItem(i: Omit<KasaIn, "para">, dil: Dil = "tr"): WeeklyItem | null {
  return kasaItemPara({ ...i, para: dil === "tr" ? ANA_PARA_BICIMI : paraDilde(ANA_PARA_BICIMI, dil) }, dil);
}

/** Kasa maddesi, biçim açıkça verilerek (PN09): yabancı para birimli kasanın özeti şubenin biçimiyle (collect.ts); `i.para` maddenin dilinde */
export function kasaItemPara(i: KasaIn, dil: Dil = "tr"): WeeklyItem | null {
  const m = haftalikEpostaMetin(dil).kasa;
  const last = i.reports.filter((r) => inLastWeek(i.week, r.date));
  const shortReports = last.filter((r) => r.cashDiff <= -CASH_TOLERANCE);
  const short = byDay(shortReports).sort((a, b) => a.cashDiff - b.cashDiff || a.date.localeCompare(b.date));
  const over = byDay(last.filter((r) => r.cashDiff >= CASH_TOLERANCE));
  const total = sum(short.map((r) => -r.cashDiff));
  const flags = kasaFlags(i, dil);
  const action = m.ac;
  if (short.length && total >= (i.taban ?? WEEKLY_MIN_TL)) {
    const worst = short[0];
    // Birden çok kasa açıkken (raporda şube var): eksik tek şubedeyse başlıkta şubesi, iki şubedeyse ayrıntıda şube
    // şube toplam; bağlantı en çok eksik günün en çok eksik şubesine (&sube=: kasa sayfası tarayıcının seçimine düşmez)
    const byBranch = new Map<string, { name: string; total: number }>();
    for (const r of shortReports) if (r.branch) byBranch.set(r.branch.id, { name: r.branch.name, total: (byBranch.get(r.branch.id)?.total ?? 0) - r.cashDiff });
    const branches = [...byBranch.values()];
    const only = branches.length === 1 ? `${branches[0].name} · ` : "";
    const worstBranch = shortReports.filter((r) => r.date === worst.date && r.branch).sort((a, b) => a.cashDiff - b.cashDiff)[0]?.branch;
    const parts = [
      short.length >= 2 ? m.enCok(longDateTR(worst.date, dil), i.para.tl(-worst.cashDiff)) : null,
      branches.length > 1 ? branches.map((b) => `${b.name} ${i.para.tl(b.total)}`).join(", ") : null,
      over.length ? m.fazla(over.length, i.para.tl(sum(over.map((r) => r.cashDiff)))) : null,
      ...flags,
    ].filter((p): p is string => p !== null);
    return {
      key: `kasa:eksik:${i.week.id}`,
      source: "kasa",
      title: `${only}${short.length === 1 ? m.eksikGun(longDateTR(worst.date, dil), i.para.tl(total)) : m.eksikGunler(short.length, i.para.tl(total))}`,
      detail: parts.length ? upperFirst(parts.join(" · "), dil) : null,
      tl: total,
      href: `/panel/kasa?ay=${worst.date.slice(0, 7)}${worstBranch ? `&sube=${encodeURIComponent(worstBranch.id)}` : ""}`,
      action,
    };
  }
  if (!flags.length) return null;
  return {
    key: `kasa:uyari:${i.week.id}`,
    source: "kasa",
    title: m.uyari(flags[0]),
    detail: flags.length > 1 ? upperFirst(flags.slice(1).join(" · "), dil) : null,
    tl: null,
    href: `/panel/kasa?ay=${i.week.lastTo.slice(0, 7)}`,
    action,
  };
}

/** Kasa cirosu satırının girdisi: son beş haftanın kasa satırları ve şubeler */
export interface SalesLineIn {
  /** Kasaların biçimi (PN09; KasaIn.para gibi) */
  para: ParaBicimi;
  week: WeekInfo;
  /**
   * Geçen hafta ve önceki dört haftanın kasa satırları (tillRows: kasa raporu, yoksa AsilPOS gün sonu ya da ModPOS föyü;
   * günün cirosu Z'nin içindeki ödenmez düşülerek, src/lib/cash-revenue.ts dayRevenue). Şubesiz satır Tuzla'nın
   */
  rows: readonly TillRow[];
  /** Kasası olan fiziksel şubeler ve açılış günleri (Kıyas kartıyla aynı: src/lib/kiyas.ts) */
  branches: readonly KiyasBranch[];
  /** Kasa başına AsilPOS'a geçiş günü (çok şube): öncesindeki AsilPOS gün sonu deneme günüdür */
  switchDays: SwitchDays;
}

/**
 * Bağlam satırı: geçen haftanın kasa cirosu (KDV dahil, ödenmez / ikram hariç: Genel bakış ve Bugün'ün cirosuyla aynı
 * kural, denetim 13 Kasım HM-08; laffogato.net online kasadan geçmez). Kaynak Genel bakış'ın ay rakamıyla aynı kasa
 * satırları: raporu olmayan AsilPOS günü AsilPOS'un gün sonundan (bulgu 65; önceden yalnız kasa raporları okunuyordu).
 *
 * Karşılaştırma aynı şube ve günlerle (Kıyas kartının şube-gün eşlemesi, src/lib/kiyas.ts comparePairs; bulgu 65):
 * geçen haftanın her günü önceki dört haftanın aynı günüyle, şube şube, iki günü de bilinen şube-gün iki tarafa da
 * girer. Önceki haftalarda olmayan şube (yeni açılan Marina) büyüme sayılmaz, satırda adıyla söylenir. Geçen hafta
 * en az 6 gün raporlu ve önceki dört haftanın en az ikisinde en az 6 gün eşleştiyse karşılaştırılır; değilse raporlu gün
 * sayısıyla; satır yoksa satır yok. Önceden haftaların toplamları şube ayrımı yapmadan karşılaştırılıyordu: iki şubeli
 * hafta tek şubeli dört haftayla kıyaslanıp "önceki 4 haftaya göre %X fazla" deniyordu.
 */
/** İşletme geneli (Türk lirası) özetin kasa cirosu satırı: ana para biriminin biçimiyle (bugünkü çağrılar, çıktı aynı) */
export function salesLine(i: Omit<SalesLineIn, "para">, dil: Dil = "tr"): string | null {
  return salesLinePara({ ...i, para: dil === "tr" ? ANA_PARA_BICIMI : paraDilde(ANA_PARA_BICIMI, dil) }, dil);
}

/** Kasa cirosu satırı, biçim açıkça verilerek (PN09; kasaItemPara gibi) */
export function salesLinePara(i: SalesLineIn, dil: Dil = "tr"): string | null {
  const m = haftalikEpostaMetin(dil).kasa;
  const read = cellReader({ rows: i.rows, branches: i.branches, today: i.week.lastTo, switchDays: i.switchDays });
  const days: string[] = [];
  for (let d = i.week.lastFrom; d <= i.week.lastTo; d = addDays(d, 1)) days.push(d);
  // Geçen hafta bütün şubelerle: raporlu gün tekil (iki şubenin aynı günü bir gün, ciro ikisinin toplamı)
  let total = 0;
  const known = new Set<string>();
  const present = new Set<string>();
  for (const d of days) {
    for (const b of i.branches) {
      const c = read(b, d);
      if (c.kind === "satis") total += c.revenue;
      if (c.kind === "satis" || c.kind === "bos") {
        known.add(d);
        present.add(b.id);
      }
    }
  }
  if (!known.size) return null;
  const head = m.ciro(i.para.tl(Math.round(total * 100) / 100));
  const weeks = [1, 2, 3, 4]
    .map((k) => comparePairs(read, i.branches, days.map((d) => [d, addDays(d, -7 * k)] as const)))
    .filter((w) => w.state === "ok" && (w.cur?.days ?? 0) >= WEEKLY_SALES_FULL_DAYS);
  if (known.size >= WEEKLY_SALES_FULL_DAYS && weeks.length >= 2) {
    const cur = sum(weeks.map((w) => w.cur!.revenue));
    const prev = sum(weeks.map((w) => w.prev!.revenue));
    // Geçen hafta satan ama kıyaslanan bir haftada hiç günü olmayan şube (açılmamıştı ya da verisi yok): kıyas dışı, adıyla
    const out = new Set<string>();
    for (const w of weeks) {
      for (const b of i.branches.filter((x) => present.has(x.id))) {
        const missed = (w.notOpen.find((x) => x.id === b.id)?.days ?? 0) + (w.excluded.find((x) => x.id === b.id)?.prevDays ?? 0);
        if (missed >= days.length) out.add(b.name);
      }
    }
    return `${head} · ${trendText(cur, prev, dil)}${out.size ? m.ayniSubeler([...out].join(", ")) : ""}`;
  }
  return `${head}${known.size < 7 ? m.raporlu(known.size) : ""}`;
}

// ---------------------------------------------------------------- Komisyon ve hakediş (komisyon)

export interface KomisyonCand {
  /** commissionAlerts anahtarı: "gecikti:pluxee:2026-10", "oran:…", "yasak:…" */
  alertKey: string;
  kind: "gecikti" | "oran" | "yasak";
  /** Kanalın adı ("Pluxee"); yemek kartlarının toplamında "Yemek kartları" */
  label: string;
  /** Yemek kartlarının toplamı (kart kart oran bilinmiyor) */
  group?: boolean;
  /** Satış ayı (YYYY-MM) */
  month: string;
  /** Uyarının panel yolu (commissionAlerts href) */
  href: string;
  /**
   * Lira değeri: gecikmede beklenen − gelen, aşımda (kesinti − %6 × satış), komisyon dışı ücrette o kalemlerin toplamı
   * (KDV hariç); gecikmede beklenen bilinmiyorsa null
   */
  tl: number | null;
  /** Gecikmede son gün */
  due: string | null;
  /** Aşımda kesinti oranı */
  rate: number | null;
  /** Komisyon dışı ücrette kalemler: "“POS Cihaz Kira Bedeli” 150 ₺" */
  lineText: string | null;
}

/**
 * Komisyonun bütün adayları, lira değerine göre (en büyük önce; değersiz gecikme sonda). 100 ₺'nin altındaki ücret ve
 * gecikme düşer; beklenen tutarı bilinmeyen gecikme değersiz kalır. Detayın sonunda öteki adayların sayısı
 * (" · 2 konu daha"). Sabah e-postasının bugün ilk kez bildirdiği uyarı (`newsKeys`) seçimde düşer, sıradaki geçer.
 */
export function commissionItems(cands: readonly KomisyonCand[], dil: Dil = "tr"): WeeklyItem[] {
  const m = haftalikEpostaMetin(dil).komisyon;
  const { tl, pct } = bicim(dil);
  const ok = cands.filter((c) => (c.tl === null ? c.kind === "gecikti" : c.tl >= WEEKLY_MIN_TL));
  const sorted = [...ok].sort((a, b) => (b.tl ?? -Infinity) - (a.tl ?? -Infinity));
  const more = sorted.length - 1;
  return sorted.map((c) => {
    const mon = monthName(c.month, dil);
    let title: string;
    let detail: string;
    if (c.kind === "gecikti") {
      title = m.gecikti(c.label, mon, c.tl !== null ? tl(c.tl) : null);
      detail = m.gecikmeNotu(c.due ? longDateTR(c.due, dil) : null);
    } else if (c.kind === "oran") {
      title = m.oran(c.label, mon, !!c.group, pct(c.rate), tl(c.tl));
      detail = m.sinir;
    } else {
      title = m.ucret(c.label, mon, tl(c.tl));
      detail = c.lineText ?? m.kalemVar;
    }
    return {
      key: `komisyon:${c.alertKey}`,
      source: "komisyon" as const,
      title,
      detail: more > 0 ? `${detail}${m.daha(more)}` : detail,
      tl: c.tl,
      href: c.href,
      action: m.ac,
      newsKeys: [`komisyon:${c.alertKey}`],
    };
  });
}

/** Komisyonun en büyük maddesi (yoksa null) */
export function commissionItem(cands: readonly KomisyonCand[], dil: Dil = "tr"): WeeklyItem | null {
  return commissionItems(cands, dil)[0] ?? null;
}

// ---------------------------------------------------------------- ModPOS'ta eski fiyat (menu, insight dayanağı)

export interface PosPriceIn {
  today: string;
  /** Menünün KDV oranı (Ayarlar › KDV, ör. 0,10) */
  kdv: number;
  /**
   * Kasaya işlenmeyi bekleyen ürünler: paneldeki ve kasadaki fiyat (KDV dahil), beklemeye başladığı gün ve ayda
   * ModPOS'ta satılan adet (salesBasis ölçeğiyle; online kafe siparişi sitenin fiyatını öder, sayılmaz); dayanak yoksa null
   */
  rows: { label: string; price: number; posPrice: number; since: string; perMonth: number | null }[];
  /** Bugünün kasası (src/lib/asilpos/kasa.ts; verilmezse ModPOS): AsilPOS gününde satırlar yalnız siteye bağlı olmayanlar */
  kasa?: KasaName;
}

/**
 * Panelde zamlanıp kasada (ModPOS) eski fiyatla satılan ürünlerin ayda kaybı: (fiyat − kasadaki) ÷ (1 + KDV) × adet.
 * İndirim yalnız sayıya girer. 100 ₺'den azsa ya da dayanak yoksa, en eskisi 3 gündür bekliyorsa değersiz hatırlatma.
 */
export function posPriceItem(i: PosPriceIn, dil: Dil = "tr"): WeeklyItem | null {
  const m = haftalikEpostaMetin(dil).kasaFiyat;
  const { tl } = bicim(dil);
  if (!i.rows.length) return null;
  const kasa = i.kasa ?? "Eski kasa";
  const href = "/panel/urunler/fiyatlar?sekme=kasa";
  const action = m.ac;
  const losses = i.rows
    .filter((r) => r.price > r.posPrice && r.perMonth !== null && r.perMonth > 0)
    .map((r) => ({ r, loss: ((r.price - r.posPrice) / (1 + i.kdv)) * r.perMonth! }))
    .sort((a, b) => b.loss - a.loss);
  const total = sum(losses.map((l) => l.loss));
  const n = i.rows.length;
  if (losses.length && total >= WEEKLY_MIN_TL) {
    const top = losses[0].r;
    const days = Math.max(0, daysBetween(top.since, i.today));
    return {
      key: "kasa-fiyat",
      source: "kasa-fiyat",
      title: m.eski(kasaHal(kasa, "ta", true, dil), n, tl(total)),
      detail: m.enCok(top.label, tl(top.posPrice), tl(top.price), days),
      tl: total,
      href,
      action,
    };
  }
  const oldest = i.rows.map((r) => r.since).sort()[0];
  if (daysBetween(oldest, i.today) < WEEKLY_POS_MIN_DAYS) return null;
  return { key: "kasa-fiyat", source: "kasa-fiyat", title: m.degisecek(kasaHal(kasa, "ta", true, dil), n), detail: m.isaretleyin, tl: null, href, action };
}

// ---------------------------------------------------------------- Zayi ve ikram (kayıtlar)

export interface WasteIn {
  week: WeekInfo;
  /** Son beş haftanın zayi ve ikram kayıtları: gün, ürün ya da hammaddenin adı, malzeme maliyeti (KDV hariç) */
  entries: { date: string; name: string; cost: number }[];
}

/**
 * Kaydın malzeme maliyeti, motorun wasteSummary kuralıyla (src/lib/calc/engine.ts): ürün → reçetenin malzeme toplamı
 * (fire payı olmadan) × adet; hammadde → birim maliyet × adet × çarpan.
 */
export function wasteCost(model: Pick<Model, "productById" | "computeProduct" | "unitCost">, e: Pick<WasteEntry, "productId" | "ingredientId" | "qty" | "factor">): number {
  const product = e.productId !== null ? model.productById.get(e.productId) : undefined;
  if (product) return model.computeProduct(product).ingredientTotal * e.qty;
  return e.ingredientId !== null ? (model.unitCost.get(e.ingredientId) ?? 0) * e.qty * e.factor : 0;
}

/** Geçen haftanın zayi ve ikramı en az 300 ₺ ve önceki dört haftanın ortalamasının 1,5 katı ise */
export function wasteItem(i: WasteIn, dil: Dil = "tr"): WeeklyItem | null {
  const m = haftalikEpostaMetin(dil).zayi;
  const { tl } = bicim(dil);
  const week = (k: number) => {
    const from = addDays(i.week.lastFrom, -7 * k);
    const to = addDays(i.week.lastTo, -7 * k);
    return i.entries.filter((e) => e.date >= from && e.date <= to);
  };
  const lastEntries = week(0);
  const last = sum(lastEntries.map((e) => e.cost));
  const prev = [1, 2, 3, 4].map((k) => week(k));
  const avg = sum(prev.map((w) => sum(w.map((e) => e.cost)))) / 4;
  if (last < Math.max(3 * WEEKLY_MIN_TL, WEEKLY_WASTE_FACTOR * avg)) return null;
  const byName = new Map<string, number>();
  for (const e of lastEntries) byName.set(e.name, (byName.get(e.name) ?? 0) + e.cost);
  const top = [...byName].sort((a, b) => b[1] - a[1])[0];
  const history = prev.some((w) => w.length) ? m.ortalama(tl(avg)) : m.kayitYok;
  return {
    key: `zayi:${i.week.id}`,
    source: "zayi",
    title: m.baslik(tl(last)),
    detail: m.ayrinti(history, top ? { ad: top[0], tutar: tl(top[1]) } : null),
    tl: last,
    href: `/panel/zayi?ay=${i.week.lastTo.slice(0, 7)}`,
    action: m.ac,
  };
}

// ---------------------------------------------------------------- Stok sayımı (tutarlılık)

export interface StockIn {
  /** Sayılan ay (geçen ay) */
  month: string;
  /** En az bir hammaddenin alımı girilmiş ve iki ayı sayılmış (hasStockComparison) */
  comparable: boolean;
  /** Kayıtlı zayi ve ikram düşüldükten sonra açıklanamayan fark (TL, KDV hariç) */
  unexplained: number;
  top: { name: string; amount: number } | null;
  /** Tabanı (OzetTabani.stok); verilmezse bugünkü sayı (WEEKLY_STOCK_MIN_TL) */
  taban?: number;
}

/** "Ekim sayımında 6.200 ₺ açıklanamayan stok farkı": en az 500 ₺ (taban), ay başına bir kez */
export function stockItem(i: StockIn, dil: Dil = "tr"): WeeklyItem | null {
  const m = haftalikEpostaMetin(dil).stok;
  const { tl } = bicim(dil);
  if (!i.comparable || !(i.unexplained >= (i.taban ?? WEEKLY_STOCK_MIN_TL))) return null;
  return {
    key: `stok:${i.month}`,
    source: "stok",
    title: m.baslik(monthName(i.month, dil), tl(i.unexplained)),
    detail: m.ayrinti(i.top && i.top.amount > 0 ? { ad: i.top.name, tutar: tl(i.top.amount) } : null),
    tl: i.unexplained,
    href: `/panel/tutarlilik?ay=${i.month}`,
    action: m.ac,
    once: true,
  };
}

// ---------------------------------------------------------------- Karaoke doluluğu (doluluk)

export interface KaraokeIn {
  /** Öne çıkanlar hesaplanıyor (en az 14 gün ve 8 oturum; insightLines'ın nedeni yok) */
  ready: boolean;
  /** Son 4 haftanın genel doluluğu */
  overall: number | null;
  /** En boş blok: anahtar "1-3:14-17", metin "Salı–Perşembe 14–17" (doluluk ekranının metni) */
  block: { key: string; where: string; ratio: number } | null;
}

/** "Salı–Perşembe 14–17 karaoke %12 dolu": son 4 haftanın en boş bloğu %25'ten az doluysa */
export function karaokeItem(i: KaraokeIn, dil: Dil = "tr"): WeeklyItem | null {
  const m = haftalikEpostaMetin(dil).karaoke;
  if (!i.ready || !i.block || !(i.block.ratio < WEEKLY_KARAOKE_EMPTY)) return null;
  return {
    key: `karaoke:bos:${i.block.key}`,
    source: "karaoke",
    title: m.baslik(i.block.where, percentText(i.block.ratio, dil)),
    detail: m.ayrinti(i.overall !== null ? percentText(i.overall, dil) : null),
    tl: null,
    href: "/panel/karaoke/doluluk",
    action: m.ac,
  };
}

// ---------------------------------------------------------------- Kontrol listeleri (kontrol)

export interface ChecklistIn {
  week: WeekInfo;
  /**
   * Geçen haftanın günleri: kafe açık mıydı (kasa raporu var ya da kasa raporu henüz kullanılmıyordu), tamamlanmayan
   * günlük listelerin adı ("Kapanış"), sorunlar ("Bar buzdolabı: 6 °C (0–4 °C)"; notsuz, kişisiz)
   */
  days: { day: string; open: boolean; missed: string[]; issues: { label: string; text: string }[] }[];
}

/**
 * Bir günün listelerinden yapıcının girdisi: tamamlanmayan listenin adı, sorunun maddesi ve değeri. Yanıt veren, not ve
 * "Sorun var"ın notu alınmaz (e-postaya kişi adı ve serbest metin gitmez): "Sorun var" yalnız "<madde>: sorun" yazar.
 */
export function checklistDayOf(day: string, open: boolean, lists: readonly Pick<ChecklistLite, "name" | "run">[], dil: Dil = "tr"): ChecklistIn["days"][number] {
  return {
    day,
    open,
    missed: lists.filter((l) => !l.run?.complete).map((l) => l.name),
    issues: lists.flatMap((l) => l.run?.issues ?? []).map((x) => ({ label: x.label, text: x.kind === "range" ? x.text : haftalikEpostaMetin(dil).kontrol.sorun(x.label) })),
  };
}

/**
 * Geçen haftanın kontrol listeleri: yapılmayan liste ya da sorun; kasa raporu olmayan gün sayılmaz (kafe kapalı
 * olabilir) ve detayda söylenir. `newsKeys`: katkı veren günlerin sabah e-postası anahtarları ("kontrol:<gün>").
 */
export function checklistItem(i: ChecklistIn, dil: Dil = "tr"): WeeklyItem | null {
  const m = haftalikEpostaMetin(dil).kontrol;
  const counted = i.days.filter((d) => inLastWeek(i.week, d.day) && d.open && (d.missed.length || d.issues.length));
  const skipped = i.days.filter((d) => inLastWeek(i.week, d.day) && !d.open && (d.missed.length || d.issues.length)).length;
  if (!counted.length) return null;
  const missed = counted.flatMap((d) => d.missed);
  const issues = counted.flatMap((d) => d.issues);
  const example = issues[0]?.text ?? null;
  let title: string;
  let detail: string | null;
  if (missed.length) {
    const names = new Set(missed.map((ad) => listTitle(ad, dil)));
    const [liste] = names;
    title = names.size === 1 ? m.tekListe(dil === "en" ? liste : lowerFirst(liste), missed.length) : m.listeler(missed.length);
    detail = issues.length ? m.ayrica(issues.length, example) : null;
  } else {
    title = m.sorunlar(issues.length);
    detail = m.ornek(example);
  }
  if (skipped) detail = m.sayilmadi(detail, skipped);
  return {
    key: `kontrol:${i.week.id}`,
    source: "kontrol",
    title,
    detail,
    tl: null,
    href: "/panel/kontrol/gecmis",
    action: m.ac,
    newsKeys: counted.map((d) => `kontrol:${d.day}`),
  };
}
