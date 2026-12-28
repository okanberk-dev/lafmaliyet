import { anaParaSubesi } from "../branches";
import { branchPriceAt, HOME_BRANCH_ID, type BranchPriceRule } from "../prices/branch";
import { siteBranchPriceSchema, type SiteBranchPrice, type SiteMenuItem } from "../site-menu/schema";
import { toMinor, type SiteMenuSlot } from "../site-menu/slot";
import { isTuruOf } from "../sube-tipi";
import { menuKaynagiOku, priceEpoch } from "./pos-menu";
import { slotRows, type SaleRow } from "./sale-items";

/**
 * Ana şubenin (Tuzla) sitede planlanmış, siteye bağlı kalemin tabanına henüz işlenmemiş fiyatı (T20; docs/ASILPOS.md ›
 * Ana şubenin planı). Tuzla'nın fiyatı kalemin tabanıdır: anı gelince site satırı tabana bir kez işler, panel bunu ancak
 * sonraki çekmede öğrenir. Menüsü yalnız panelden gelen (kip `panel`) kasa o anı önceden bilsin ve an gelince yeni fiyatı
 * alsın diye satırlar sitenin son kopyasından OKUMA ANINDA hesaba girer; hiçbir yere aynalanmaz (aynalansaydı işlenmiş
 * satır, sonra yazılan "Hemen" fiyatının üstüne çıkardı). Saf modül: menü ucu (src/server/asilpos/menu.ts), işareti
 * oynatan yazım (src/server/menu/sale-items.ts › anaPlanIsaretle) ve kopyayı yazanlar (src/server/site-menu/sync.ts,
 * push.ts) aynı kuralı buradan okur.
 *
 * - **Canlı satır:** kopyada ana şubenin satırı, `appliedAt`'i yok, fiyatı dolu ve kopyanın `home` bayrağı açık (site ana
 *   şubenin zamanlı satırını işliyor). `appliedAt` kopyada "fiyatı panelin tabanında" demektir: o satır hesaba girmez.
 * - **Taban:** panelin tabanı, anı gelmiş canlı satırlar eskiden yeniye tek tek işlenmiş hâliyle (M satırın M'si; L yalnız
 *   satırın L'si doluysa ve kalem iki boyluysa). "Yalnız son satır" yetmez: iki plan birden bekleyebilir.
 * - **Şubenin fiyatı:** bu taban ve şubenin kendi satırlarıyla `branchPriceAt`.
 * - **An:** canlı satırın, şubenin fiyatını gerçekten değiştirdiği anı. Bir şeyi değiştirmeyen satır (sabitlenmiş şube,
 *   zaten o fiyattaki taban) an değildir: işareti oynatmaz, kasaya sordurmaz.
 */

/** Kuruş; tek boyda L 0 */
export interface PlanFiyati {
  priceMinor: number;
  priceMinorL: number;
}

/** Canlı satırın hesaba giren hâli; `t` anı (ms) */
export interface AnaSatir extends PlanFiyati {
  t: number;
}

/** Sitenin şube fiyatı kopyası (integration_state › `menu_site_branch_prices`); `home` yoksa kapalı sayılır */
export interface AnaKopya {
  home?: boolean;
  rows: readonly SiteBranchPrice[];
}

/** Şube bu kuralla mı okunur: menüsü yalnız panelden gelen, Türk lirasıyla satan kafe */
export function anaPlanSubesi(b: { kaynak: unknown; businessType: string | null; currency: string | null }): boolean {
  return menuKaynagiOku(b.kaynak) === "panel" && isTuruOf(b.businessType) === "kafe" && anaParaSubesi({ currency: b.currency ?? "" });
}

const sirala = <T extends { t: number }>(rows: T[]): T[] => rows.sort((a, b) => a.t - b.t);

/** Kalemin canlı satırları, eskiden yeniye; okunamayan satır atlanır */
export function canliAnaSatirlar(kopya: { home?: unknown; rows: readonly unknown[] }, id: string): AnaSatir[] {
  if (kopya.home !== true) return [];
  return sirala(
    kopya.rows.flatMap((ham) => {
      const o = ham as Partial<SiteBranchPrice> | null;
      if (!o || o.branch !== HOME_BRANCH_ID || o.id !== id) return [];
      const r = siteBranchPriceSchema.safeParse(ham);
      if (!r.success || r.data.appliedAt || r.data.priceMinor === null) return [];
      return [{ priceMinor: r.data.priceMinor, priceMinorL: r.data.priceMinorL, t: Date.parse(r.data.effectiveFrom) }];
    }),
  );
}

/** Canlı satırları iki kopyada farklı olan kalemler (bayrağın kendisi değiştiyse satırı olan hepsi) */
export function degisenAnaKalemler(eski: AnaKopya, yeni: AnaKopya): string[] {
  const ids = new Set([...eski.rows, ...yeni.rows].filter((r) => r.branch === HOME_BRANCH_ID && !r.appliedAt).map((r) => r.id));
  return [...ids].filter((id) => JSON.stringify(canliAnaSatirlar(eski, id)) !== JSON.stringify(canliAnaSatirlar(yeni, id)));
}

/** Tabanın `t` anındaki hâli: anı gelmiş satırlar sırayla işlenir (sitenin tabana işlediği gibi) */
export function tabanAt(taban: PlanFiyati, satirlar: readonly AnaSatir[], t: number): PlanFiyati {
  let out: PlanFiyati = { priceMinor: taban.priceMinor, priceMinorL: taban.priceMinorL };
  for (const r of satirlar) if (r.t <= t) out = { priceMinor: r.priceMinor, priceMinorL: out.priceMinorL > 0 && r.priceMinorL > 0 ? r.priceMinorL : out.priceMinorL };
  return out;
}

/** Bir boyun fiyatı, anı gelmiş satırlar işlenince (bağı kalkan ya da öbür boyu yazılan satır; taban o satırın kendi fiyatıdır) */
export function boyTabani(minor: number, slot: SiteMenuSlot, satirlar: readonly AnaSatir[], t: number): number {
  const f = tabanAt({ priceMinor: minor, priceMinorL: minor }, satirlar, t);
  return slot === "L" ? f.priceMinorL : f.priceMinor;
}

const fiyatAt = (taban: PlanFiyati, satirlar: readonly AnaSatir[], kendi: readonly BranchPriceRule[], tabanAni: number, t: number): PlanFiyati => {
  const p = branchPriceAt(tabanAt(taban, satirlar, tabanAni), kendi, t);
  return { priceMinor: p.priceMinor, priceMinorL: p.priceMinorL };
};
const ayni = (a: PlanFiyati, b: PlanFiyati) => a.priceMinor === b.priceMinor && a.priceMinorL === b.priceMinorL;

/** Kalemin bir şubedeki çizgisi: şu anki fiyatı ve planın anları */
export interface AnaCizgi {
  fiyat: PlanFiyati;
  /** Anı gelmiş canlı satır var mı (fiyat o zaman yanıtta tabandan değil buradan gelir) */
  geldi: boolean;
  /** Geçmiş son an (ms); yoksa null */
  gecen: number | null;
  /** Sıradaki anlar (ms), eskiden yeniye */
  sonra: number[];
}

/** `kendi`: şubenin kendi satırları (sitenin aynası; ana şubede yok) */
export function anaCizgi(taban: PlanFiyati, satirlar: readonly AnaSatir[], kendi: readonly BranchPriceRule[], now: number): AnaCizgi {
  const anlar = [...new Set(satirlar.map((r) => r.t))].filter((t) => !ayni(fiyatAt(taban, satirlar, kendi, t, t), fiyatAt(taban, satirlar, kendi, t - 1, t)));
  return {
    fiyat: fiyatAt(taban, satirlar, kendi, now, now),
    geldi: satirlar.some((r) => r.t <= now),
    gecen: anlar.filter((t) => t <= now).at(-1) ?? null,
    sonra: anlar.filter((t) => t > now),
  };
}

/**
 * Kalemin şubede bugün ve bundan sonra sattığı, tek metinde: son geçen an, şu anki fiyat ve sıradaki her an (planınki ya
 * da şubenin kendi satırınınki) fiyatıyla. İki kopyanın çizgisi farklıysa işaret oynar. Yalnız anların listesi yetmez:
 * şubenin kendi fiyatı planın anını örtüp sonra bitebilir; o anda satılacak fiyat değişmiştir ama an aynıdır
 */
export function cizgiMetni(taban: PlanFiyati, satirlar: readonly AnaSatir[], kendi: readonly BranchPriceRule[], now: number): string {
  const c = anaCizgi(taban, satirlar, kendi, now);
  const kendiAnlar = kendi.map((r) => Date.parse(r.effectiveFrom)).filter(Number.isFinite);
  const son = Math.max(c.gecen ?? 0, ...kendiAnlar.filter((t) => t <= now));
  const sonra = [...new Set([...c.sonra, ...kendiAnlar.filter((t) => t > now)])].sort((a, b) => a - b);
  const yaz = (f: PlanFiyati) => [f.priceMinor, f.priceMinorL];
  return JSON.stringify([son, yaz(c.fiyat), sonra.map((t) => [t, yaz(fiyatAt(taban, satirlar, kendi, t, t))])]);
}

/** Kalemin tabanı ürün satırlarından (kuruş; kasanın listesinin kuralı: slotRows); ana satırı yoksa null (kalem listeye girmez) */
export function urunTabani(urunler: readonly (SaleRow & { price: number })[]): PlanFiyati | null {
  const { M, L } = slotRows(urunler);
  return M ? { priceMinor: toMinor(M.price), priceMinorL: L ? toMinor(L.price) : 0 } : null;
}

// ---------------------------------------------------------------- Menü ucunun okuması

/** Menü ucunun tek sorgusunun plan parçası: ana şubenin işlenmemiş satırı olan, şubenin üyesi bağlı kalem */
export interface PlanKalemi {
  id: number;
  site: string;
  /** Kopyanın ham satırları (ana şubenin; şemadan geçirilir) */
  rows: unknown[];
  urunler: (SaleRow & { price: number })[] | null;
  /** Şubenin sitenin aynasındaki kendi satırları */
  kendi: BranchPriceRule[];
}

export interface AnaPlanDurumu {
  /** Planın geçmiş son anı, saniye (yoksa 0) */
  p: number;
  /** Planın sıradaki anı (ms); yoksa null */
  sonraki: number | null;
  /** Anı gelmiş satırı olan kalemler: kalemin kimliği → şu anki fiyatı (yanıtta içeriğinkinin yerine) */
  ev: Map<string, PlanFiyati>;
}

/** Fiyat, işaretin anı ve sıradaki an tek hesaptan: birbiriyle çelişemezler */
export function anaPlanDurumu(kalemler: readonly PlanKalemi[], now: number): AnaPlanDurumu {
  const out: AnaPlanDurumu = { p: 0, sonraki: null, ev: new Map() };
  for (const k of kalemler) {
    const taban = urunTabani(k.urunler ?? []);
    if (!taban) continue;
    const c = anaCizgi(taban, canliAnaSatirlar({ home: true, rows: k.rows }, k.site), k.kendi, now);
    if (c.gecen !== null) out.p = Math.max(out.p, priceEpoch(new Date(c.gecen)));
    if (c.sonra.length) out.sonraki = Math.min(out.sonraki ?? Number.POSITIVE_INFINITY, c.sonra[0]);
    if (c.geldi) out.ev.set(String(k.id), c.fiyat);
  }
  return out;
}

// ---------------------------------------------------------------- Kopyanın satırları

/** Satır "işlenmemiş" hâliyle (alan hiç yok; sitenin eski satırıyla aynı biçim) */
const acik = (r: SiteBranchPrice): SiteBranchPrice => {
  const out = { ...r };
  delete out.appliedAt;
  return out;
};

/**
 * Şube fiyatı yazımının, iptalinin ya da 409 `stale`'in yanıtındaki ana şube satırları kopyaya: kopyada olan satırın durumu
 * (`appliedAt`'i ya da yokluğu) korunur. Yanıt taban getirmez; "işlendi" yalnız tabanla birlikte öğrenilir (çekme) ya da
 * kabul edilen fiyat yazımında kapatılır (anaSatirlariKapat). Yoksa ikinci planın yanıtı ilk satırı işlenmiş sayar, panelin
 * eski tabanıyla kasa eski fiyata dönerdi. `eski`: kopyanın aynı kalemin ana şube satırları
 */
export function yanitAnaSatirlari(eski: readonly SiteBranchPrice[], yanit: readonly SiteBranchPrice[]): SiteBranchPrice[] {
  const durum = new Map(eski.map((r) => [Date.parse(r.effectiveFrom), r.appliedAt ?? null]));
  return yanit.map((r) => {
    const t = Date.parse(r.effectiveFrom);
    if (!durum.has(t)) return r;
    const at = durum.get(t);
    return at ? { ...acik(r), appliedAt: at } : acik(r);
  });
}

/**
 * Az önce yazılan ana şube satırı, sitenin yanıtında: işlenmemiş saklanır, yanıt "işlendi" dese de (an 5 dakikaya kadar
 * geçmişte olabilir ya da istek sürerken gelebilir; panelin tabanı henüz eskidir). Öbür satırlara dokunulmaz
 */
export function yazilanAnaSatiriAcik(rows: SiteBranchPrice[] | null, branch: string, effectiveFrom: string): SiteBranchPrice[] | null {
  if (!rows || branch !== HOME_BRANCH_ID) return rows;
  return rows.map((r) => (r.branch === branch && r.appliedAt && Date.parse(r.effectiveFrom) === Date.parse(effectiveFrom) ? acik(r) : r));
}

/**
 * Çekilen listenin şube fiyatı satırları kopyaya. Ana şubenin satırı panelin tabanıyla birlikte anlamlıdır:
 * - panelin kendi yazımından önce okunmuş kalemin (`stale`; tabanı da uygulanmaz) ana şube satırları kopyadaki hâliyle kalır;
 * - "işlendi" (`appliedAt`) denen satır, listedeki taban onu içermiyorsa işlenmemiş saklanır: site kalemleri satırlardan önce
 *   okumuş. Bir sonraki çekme ikisini birlikte getirir. Koşul iki parçalıdır: kalem satır başladığından (`effectiveFrom` ve
 *   `createdAt`'in sonrakisi) beri yazılmamış VE böyle satırlar sırayla işlenince listedeki tabandan başka fiyat çıkıyor.
 *   Damganın kendisine bakılmaz: site onu kalemin `updatedAt`'inden birkaç ms sonra basarsa, ya da `updatedAt`'e hiç
 *   dokunmazsa, kapanmış satır yeniden açılır, sonra yazılan fiyatı örterdi. Karar kalemin böyle satırlarının hepsi için birlikte
 */
export function cekmeSatirlari(
  rows: readonly SiteBranchPrice[],
  items: readonly Pick<SiteMenuItem, "id" | "updatedAt" | "priceMinor" | "priceMinorL">[],
  stale: ReadonlySet<string>,
  eski: readonly SiteBranchPrice[],
): SiteBranchPrice[] {
  const ana = (r: SiteBranchPrice) => r.branch === HOME_BRANCH_ID;
  const geride = new Set<SiteBranchPrice>();
  for (const i of items) {
    const sonra = rows.filter((r) => ana(r) && r.id === i.id && r.appliedAt && Date.parse(i.updatedAt) < Math.max(Date.parse(r.effectiveFrom), Date.parse(r.createdAt ?? "") || 0));
    if (sonra.length && !ayni(i, tabanAt(i, canliAnaSatirlar({ home: true, rows: sonra.map(acik) }, i.id), Number.POSITIVE_INFINITY))) for (const r of sonra) geride.add(r);
  }
  const gelen = rows.filter((r) => !(ana(r) && stale.has(r.id))).map((r) => (geride.has(r) ? acik(r) : r));
  return stale.size ? [...gelen, ...eski.filter((r) => ana(r) && stale.has(r.id))].sort((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom)) : gelen;
}

/** Kabul edilen fiyat yazımı kalemin anı gelmiş satırlarını kapatır: fiyat artık tabandadır. Değişen yoksa null */
export function anaSatirlariKapat(rows: readonly SiteBranchPrice[], id: string, an: string): SiteBranchPrice[] | null {
  const t = Date.parse(an);
  const kapanir = (r: SiteBranchPrice) => r.id === id && r.branch === HOME_BRANCH_ID && !r.appliedAt && Date.parse(r.effectiveFrom) <= t;
  return rows.some(kapanir) ? rows.map((r) => (kapanir(r) ? { ...r, appliedAt: new Date(t).toISOString() } : r)) : null;
}

/**
 * Bağ kalkınca panelde kalacak ana şube satırları: kopyanın `t`'den sonraki işlenmemiş satırları, eskiden yeniye. Panelin
 * satırı tabana işlenmez, tabanı örter: L'si boş satır sitede bir önceki planın L'sini tutar, panelde tabana dönerdi. O
 * yüzden L'si boş satır önceki planın L'sini taşır
 */
export function kalanAnaPlan(rows: readonly SiteBranchPrice[], t: number): SiteBranchPrice[] {
  let l = 0;
  return rows
    .filter((r) => r.branch === HOME_BRANCH_ID && !r.appliedAt && r.priceMinor !== null && Date.parse(r.effectiveFrom) > t)
    .sort((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom))
    .map((r) => {
      if (r.priceMinorL > 0) l = r.priceMinorL;
      return l > 0 && r.priceMinorL === 0 ? { ...r, priceMinorL: l } : r;
    });
}
