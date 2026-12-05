import { money, numPossessive } from "@/lib/format";
import { branchPriceAt, OPTION_MENU_ITEM_IDS, type BranchPriceRule, type SlotPrices } from "@/lib/prices/branch";
import type { SiteBranchView } from "@/lib/site-menu/schema";
import { fromMinor } from "@/lib/site-menu/slot";

/**
 * Bugünkü fiyatları şubeye sabitle (Fiyatlar › Şube fiyatı; docs/FIYATLAR.md › Sabitleme). Sahibin kararı (3 Aralık
 * 2026): "Marina'da fiyatlar olduğu gibi kalsın". Kendi fiyatı olmayan şube tabanı (Tuzla'nın fiyatını) izler; Tuzla'nın
 * fiyatı değişince o da değişir. Sabitleme tabanı izleyen her boyu, şubenin **bugünkü** fiyatıyla şubenin kendi satırına
 * yazar ("Hemen"): fiyat değişmez, yalnız artık Tuzla'yı izlemez. Geri alma kalemi sabitlemeden önceki hâline döndürür
 * (yeni satır: önceki satırın değerleri, satır yoksa "tabana dön"); yürürlükteki satır silinmez, sitenin kuralı.
 * Saf modül: sunucu (src/server/prices/pin.ts), ekran ve testler paylaşır.
 */

/** Sabitleme satırı: şubenin bugünkü fiyatı, kuruş (tek boyda L 0) */
export interface PinRow {
  priceMinor: number;
  priceMinorL: number;
}

const at = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
};

/** `t` anında geçerli satır (anı gelmiş en son satır; branchPriceAt'in kuralı) */
function ruleAt<T extends BranchPriceRule>(rows: readonly T[], t: number): T | null {
  let best: T | null = null;
  for (const r of rows) {
    if (at(r.effectiveFrom) > t) continue;
    if (!best || at(r.effectiveFrom) > at(best.effectiveFrom)) best = r;
  }
  return best;
}

/**
 * Şubede `t` anında tabanı izleyen boy var mı; varsa o anki fiyatı taşıyan satır, yoksa null. M kendi satırı yoksa ya
 * da satır "tabana dön"se (priceMinor null) izler; L kalem iki boyluyken M izliyorsa ya da satırın L'si 0 ise ("taban L")
 * izler. Satır şubenin o anki iki boyunu da taşır: yazıldığı an fiyat değişmez.
 */
export function pinRow(base: { priceMinor: number; priceMinorL: number }, rows: readonly BranchPriceRule[], t: number): PinRow | null {
  const hasL = base.priceMinorL > 0;
  const rule = ruleAt(rows, t);
  const mFollows = !rule || rule.priceMinor === null;
  const lFollows = hasL && (mFollows || rule!.priceMinorL === 0);
  if (!mFollows && !lFollows) return null;
  const p = branchPriceAt(base, rows, t);
  return { priceMinor: p.priceMinor, priceMinorL: hasL ? p.priceMinorL : 0 };
}

/**
 * Tuzla'nın (tabanın) `t` anında geçerli zamanlı satırı tabanın panel kopyasındaki değerinden farklı mı: satırın anı
 * gelmiş ama site onu tabana işlediğini (`appliedAt`) panele henüz bildirmemiş. Tabanı izleyen şube sitede satırın
 * anından beri yeni fiyattan satar (foldHomeRows), panelin kopyası ise eşitlemeye dek eski tabanı gösterir: bu kalem
 * sabitlenirse şubeye eski fiyat yazılırdı. `homeRows`: kalemin Tuzla satırları, işlenmişler hariç (rowsOf)
 */
export function homeAhead(base: { priceMinor: number; priceMinorL: number }, homeRows: readonly BranchPriceRule[], t: number): boolean {
  const p = branchPriceAt(base, homeRows, t);
  return p.priceMinor !== base.priceMinor || (base.priceMinorL > 0 && p.priceMinorL !== base.priceMinorL);
}

/** Sabitleme bu kalemi siteyle eşitlemeden yazmaz (homeAhead): ekranın ve sunucunun metni */
export const HOME_AHEAD_TEXT = "Tuzla'nın zamanlı fiyatı yürürlüğe girdi, panel bunu siteden henüz almadı; siteyle eşitlenince tekrar deneyin";

/** Sabitlenecek kalem (ekranın önizlemesi ve sunucunun yazımı aynı listeyi kurar) */
export interface PinCandidate<K> {
  key: K;
  name: string;
  /** Şubenin bugünkü fiyatı, TL (sabitlemeden sonra da bu) */
  price: SlotPrices;
  row: PinRow;
}

/** Önizlemenin bir kalemi: `sold` verilmezse satılıyor sayılır; `homeAhead` (homeAhead) ise eşitlemeyi bekler */
export interface PinItem<K> {
  key: K;
  name: string;
  siteMenuId?: string;
  base: { priceMinor: number; priceMinorL: number };
  rows: readonly BranchPriceRule[];
  sold?: boolean;
  homeAhead?: boolean;
}

/**
 * Şubenin sabitlenecek kalemleri: şubede satılan (`sold`; bağsız kalemde şubenin menüsünde), seçenek olmayan ve tabanı
 * izleyen boyu olan kalemler, adına göre. Tuzla'nın zamanlı fiyatı panele henüz gelmemiş kalemler (`homeAhead`)
 * `waiting`'dedir: siteyle eşitlenene dek sabitlenmez (fiyatı değişebilirdi)
 */
export function pinPlanList<K>(items: readonly PinItem<K>[], t: number): { candidates: PinCandidate<K>[]; waiting: PinCandidate<K>[] } {
  const candidates: PinCandidate<K>[] = [];
  const waiting: PinCandidate<K>[] = [];
  for (const i of items) {
    if (i.sold === false) continue;
    if (i.siteMenuId && OPTION_MENU_ITEM_IDS.includes(i.siteMenuId)) continue;
    const row = pinRow(i.base, i.rows, t);
    if (!row) continue;
    (i.homeAhead ? waiting : candidates).push({ key: i.key, name: i.name, price: { M: fromMinor(row.priceMinor), L: fromMinor(row.priceMinorL) }, row });
  }
  const byName = (a: PinCandidate<K>, b: PinCandidate<K>) => a.name.localeCompare(b.name, "tr");
  return { candidates: candidates.sort(byName), waiting: waiting.sort(byName) };
}

/** Sabitlenecek kalemler (pinPlanList'in `candidates`'ı) */
export function pinCandidates<K>(items: readonly PinItem<K>[], t: number): PinCandidate<K>[] {
  return pinPlanList(items, t).candidates;
}

/** Önizlemede görülen fiyat sunucudakiyle aynı mı (kuruş kuruş): değilse o kalem yazılmaz (bu arada fiyat değişti) */
export function samePin(seen: SlotPrices, row: PinRow): boolean {
  return Math.round(seen.M * 100) === row.priceMinor && Math.round(seen.L * 100) === row.priceMinorL;
}

/** Geri alma planı: kalemin sabitlemeden önceki satırını yeni bir anda yeniden yazmak, atlamak ya da yok */
export type UnpinPlan =
  /** `row` şimdi yazılır: sabitlemeden önceki satırın değerleri (satır yoksa ya da tabana dönmüşse priceMinor null) */
  | { kind: "revert"; row: { priceMinor: number | null; priceMinorL: number } }
  /** Sabitlemeden sonra şubenin fiyatı yeniden yazılmış (ya da satır sitede yok): dokunulmaz */
  | { kind: "skip"; reason: string };

/**
 * Bir kalemin sabitlemesinin geri alınması (`pinAts`: kalemin bu kayıttaki sabitleme satırlarının anları, `now`: geri
 * alma anı). Şu an geçerli satır sabitleme satırlarından biriyse, ondan önce geçerli olan sabitleme dışı satır yeniden
 * yazılır: şube sabitlemeden önceki gibi tabanı izler (ya da yalnız L'si). Aynı kalem iki kez sabitlendiyse (ör. ilk
 * yazım zaman aşımına uğradı ama sitede yazılmıştı) ikisi de atlanır: geri alma bir sabitlemeye dönmez. Arada başka
 * satır yürürlüğe girdiyse o fiyat korunur. Anı gelmemiş (planlı) satırlar olduğu gibi kalır.
 */
export function unpinPlan(rows: readonly BranchPriceRule[], pinAts: string | readonly string[], now: number): UnpinPlan {
  const pinMs = new Set((typeof pinAts === "string" ? [pinAts] : pinAts).map(at).filter(Number.isFinite));
  const pins = rows.filter((r) => pinMs.has(at(r.effectiveFrom)));
  if (!pins.length) return { kind: "skip", reason: "Sabitleme satırı sitede yok; dokunulmadı" };
  const current = ruleAt(rows, now);
  if (!current || !pins.includes(current)) return { kind: "skip", reason: "Sabitlemeden sonra fiyatı değişmiş; dokunulmadı" };
  const prev = ruleAt(
    rows.filter((r) => !pins.includes(r)),
    at(current.effectiveFrom),
  );
  if (!prev || prev.priceMinor === null) return { kind: "revert", row: { priceMinor: null, priceMinorL: 0 } };
  return { kind: "revert", row: { priceMinor: prev.priceMinor, priceMinorL: prev.priceMinorL } };
}

/** Onay penceresinin ve İşlem geçmişinin özeti: "42 kalem (3'ü yalnız panelde)" */
export function pinCountText(site: number, panel: number): string {
  return `${site + panel} kalem${panel ? ` (${numPossessive(panel)} yalnız panelde)` : ""}`;
}

/** Bir kalemin fiyatı: "205 ₺" ya da "205 ₺ / 225 ₺" */
export const pinPriceText = (p: SlotPrices) => `${money(p.M)}${p.L > 0 ? ` / ${money(p.L)}` : ""}`;

// ---------------------------------------------------------------- Son sabitleme (geri almanın kaydı)

/** Kaydın bir kalemi: kimliği ve bu kayıttaki sabitleme satırlarının anları; `unsure`: bir yazım zaman aşımına uğradı (sitede yazılmış olabilir) */
export interface PinEntry<Id> {
  id: Id;
  ats: string[];
  unsure?: boolean;
}

/**
 * Şubenin geri alınmamış sabitlemeleri (integration_state › `sube_fiyat_sabitleme:<şube>`): geri alma bununla kalemleri
 * bulur. Geri alınmamış kayıt varken yeni sabitleme kayda eklenir (mergePinRecord), üstüne yazılmaz: "Geri al" hepsini
 * birlikte geri alır
 */
export interface PinRecord {
  /** Son sabitlemenin anı */
  at: string;
  by: string;
  /** Siteye bağlı kalemler (site kimliği) */
  site: PinEntry<string>[];
  /** Bağsız kalemler (panelin kalem kimliği) */
  panel: PinEntry<number>[];
  /** Geri alındıysa anı */
  undoneAt?: string | null;
}

export const pinRecordKey = (branchId: string) => `sube_fiyat_sabitleme:${branchId}`;

const validAt = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));

function parseEntries<Id>(value: unknown, legacy: unknown, isId: (x: unknown) => x is Id, recordAt: string): PinEntry<Id>[] {
  const out: PinEntry<Id>[] = [];
  if (Array.isArray(value)) {
    for (const e of value) {
      if (!e || typeof e !== "object") continue;
      const v = e as Record<string, unknown>;
      if (!isId(v.id)) continue;
      const ats = Array.isArray(v.ats) ? v.ats.filter(validAt) : [];
      if (!ats.length) continue;
      out.push({ id: v.id, ats, ...(v.unsure === true ? { unsure: true } : {}) });
    }
  }
  // Önceki biçim (`siteIds`/`panelIds`): kalemlerin hepsi kaydın anında
  if (Array.isArray(legacy)) for (const id of legacy) if (isId(id) && !out.some((e) => e.id === id)) out.push({ id, ats: [recordAt] });
  return out;
}

const isSiteId = (x: unknown): x is string => typeof x === "string" && x.length > 0;
const isPanelId = (x: unknown): x is number => Number.isInteger(x);

/** Kayıt okunamazsa null (bozuk kayıt geri alma önermez) */
export function parsePinRecord(value: unknown): PinRecord | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!validAt(v.at)) return null;
  return {
    at: v.at,
    by: typeof v.by === "string" ? v.by : "",
    site: parseEntries(v.site, v.siteIds, isSiteId, v.at),
    panel: parseEntries(v.panel, v.panelIds, isPanelId, v.at),
    undoneAt: typeof v.undoneAt === "string" ? v.undoneAt : null,
  };
}

function mergeEntries<Id>(prev: readonly PinEntry<Id>[], next: readonly { id: Id; unsure?: boolean }[], at: string): PinEntry<Id>[] {
  const out = prev.map((e) => ({ ...e, ats: [...e.ats] }));
  for (const n of next) {
    const e = out.find((x) => x.id === n.id);
    if (!e) out.push({ id: n.id, ats: [at], ...(n.unsure ? { unsure: true } : {}) });
    else {
      if (!e.ats.includes(at)) e.ats.push(at);
      if (n.unsure) e.unsure = true;
    }
  }
  return out;
}

/**
 * Yeni sabitlemenin kalemleri kayda eklenir: geri alınmamış kayıt varsa onun kalemleri ve anları korunur (yeniden
 * sabitlenen kalemin anları birikir), yoksa (hiç yok ya da geri alınmış) yeni kayıt başlar
 */
export function mergePinRecord(
  prev: PinRecord | null,
  next: { at: string; by: string; site: readonly { id: string; unsure?: boolean }[]; panel: readonly { id: number; unsure?: boolean }[] },
): PinRecord {
  const open = prev && !prev.undoneAt ? prev : null;
  return {
    at: next.at,
    by: next.by,
    site: mergeEntries(open?.site ?? [], next.site, next.at),
    panel: mergeEntries(open?.panel ?? [], next.panel, next.at),
    undoneAt: null,
  };
}

/**
 * P5-Ş1 (src/server/menu/sale-items.ts › setSaleItemBranches): başka şubede satılan bağsız ürün bir şubeye alınınca o
 * şubenin bugünkü fiyatı kendi satırına yazılır; P5-Ş1-b'den beri siteye bağlı üründe de (pinAddedBranch). Eklemenin
 * bildirimindeki cümle
 */
export function pinnedOnAddText(branchName: string, p: SlotPrices): string {
  return `${branchName} fiyatı ${pinPriceText(p)} olarak şubenin kendi fiyatı oldu (fiyat değişmedi): ürünün satış fiyatı sonra değişince bu şubenin fiyatı onunla değişmez.`;
}

// ---------------------------------------------------------------- Siteye bağlı ürünü şubeye eklerken (P5-Ş1-b)

/**
 * P5-Ş1-b (src/server/prices/pin.ts › pinAddedBranch): siteye bağlı kalem bir şubenin menüsüne eklenince (site üyeliği
 * kabul ettikten sonra) o şubenin bugünkü fiyatı Sabitleme'nin site yolundan kendi satırı olur mu. Kalem başka bir şubede
 * de satılıyorsa evet (yoksa ilk şubedir: P5-Ş1'in kuralı). Ana şubede hayır: fiyatı tabanın kendisidir (sitenin
 * `homeBranch`'i; şube adına bakılmaz). `sellingAfter`: eklemeden sonra kalemi listeleyen şubeler (sitenin yanıtı)
 */
export function pinsOnAdd(input: { branch: string; homeBranch: string | null; sellingAfter: readonly string[] }): boolean {
  if (!input.homeBranch || input.branch === input.homeBranch) return false;
  return input.sellingAfter.some((b) => b !== input.branch);
}

/** Şubeye eklerken sabitlemenin site yazımının sonucu (yazımın hata metnine girer, buradaki metinlerde ayıklanır) */
export const PIN_ON_ADD_CONSEQUENCE = "sabitlenmedi";

/**
 * Yazımın hatasının özü: sondaki "Tekrar dene" cümlesi (yerine Sabitleme'nin yolu söylenir) ve "; sabitlenmedi" sonucu
 * çıkar ("Siteye ulaşılamadı (HTTP 500); sabitlenmedi. Tekrar dene." → "Siteye ulaşılamadı (HTTP 500)")
 */
function pinFailureCore(reason: string): string {
  const trim = (v: string) => v.replace(/[.;\s]+$/, "");
  const noRetry = trim(reason.replace(/[;.]\s*[^;.]*tekrar dene[^;.]*[.;]?\s*$/i, ""));
  const core = trim(noRetry.replace(new RegExp(`;\\s*${PIN_ON_ADD_CONSEQUENCE}$`, "i"), ""));
  return core || trim(reason);
}

/**
 * Şubeye eklerken sabitlenecek fiyat panelin kopyasından gelir (taban ve şubenin satırları); kopya bir eşitlemeyi kaçırmış
 * olabilir (sitenin haberi gelmedi). Site, üyelik yazımının yanıtında kalemi şubenin gördüğü gibi döndürür
 * (SiteBranchView): kopya ancak onunla aynıysa sabitlenir. Taban aynı olmalı (değilse şubeye eski taban yazılırdı);
 * şubenin `t` anındaki fiyatı ve geçerli kendi satırının anı da aynı olmalı (değilse şubenin sitede panelin bilmediği
 * kendi fiyatının üstüne bugünkü taban yazılırdı). `unknown`: yanıtta şubenin görünümü yok (kanıt yok, yazılmaz)
 */
export function pinFreshness(
  copy: { base: { priceMinor: number; priceMinorL: number }; rows: readonly BranchPriceRule[]; t: number },
  site: SiteBranchView | null,
): "fresh" | "stale" | "unknown" {
  if (!site) return "unknown";
  const baseL = copy.base.priceMinorL > 0 ? copy.base.priceMinorL : 0;
  if (site.basePriceMinor !== copy.base.priceMinor || site.basePriceMinorL !== baseL) return "stale";
  const p = branchPriceAt(copy.base, copy.rows, copy.t);
  const sameFrom = p.from === null || site.priceFrom === null ? p.from === site.priceFrom : Date.parse(p.from) === Date.parse(site.priceFrom);
  return sameFrom && p.priceMinor === site.priceMinor && p.priceMinorL === site.priceMinorL ? "fresh" : "stale";
}

/**
 * P5-Ş1-c: yeni açılan kalemde (src/server/site-menu/create.ts › createSiteProduct) şubenin görünümü yazımın yanıtında yok;
 * kalem açıldıktan sonra okunan sitenin listesinden kurulur (taban ve kalemin o şubedeki satırları; rowsOf). Liste şube
 * satırlarını göndermediyse null: kanıt yok, pinFreshness `unknown` der, yazılmaz
 */
export function listBranchView(base: { priceMinor: number; priceMinorL: number }, rows: readonly BranchPriceRule[] | null, t: number): SiteBranchView | null {
  if (!rows) return null;
  const p = branchPriceAt(base, rows, t);
  return { priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, basePriceMinor: base.priceMinor, basePriceMinorL: base.priceMinorL > 0 ? base.priceMinorL : 0, priceFrom: p.from };
}

/** Kopya sitedekiyle aynı olmadığı için yazılmayan sabitlemenin nedeni (bildirimde "…sabitlenmedi: <neden>.") */
export const PIN_STALE_REASON = {
  /** pinFreshness `stale` */
  different: "site ile panelin bildiği fiyat aynı değil",
  /** pinFreshness `unknown` */
  unknown: "sitenin yanıtı şubenin fiyatını doğrulamadı",
  /** homeAhead */
  homeAhead: "Tuzla'nın yürürlüğe giren zamanlı fiyatı panele henüz gelmedi",
  /** Sitenin 409 `stale`'i: aynı anda başka fiyatlı satır */
  row: "sitede bu şubeye aynı anda başka bir fiyat yazıldı",
} as const;

/** Şubeye eklerken sabitlemenin yazılamama nedeni (src/server/prices/pin.ts › pinAddedBranch); metni duruma göre seçer */
export type AddPinFailure =
  /** Panelin kopyası sitedekiyle aynı değil ya da doğrulanamadı: fiyat yazılmadı, panel siteyi yeniden okur (PIN_STALE_REASON) */
  | { why: "stale"; reason: string }
  /** Site 8 saniyede yanıt vermedi: sabitleme sitede yapılmış olabilir, panel siteyi yeniden okur */
  | { why: "unsure" }
  /** Site şube fiyatını kabul etmiyor: Sabitleme kartı da siteye bağlı kalemi listelemez, şimdi yeniden deneme yolu yok */
  | { why: "unsupported" }
  /** Sitenin ya da ağın hatası (`reason` yazımın hata metni); kopya taze bulunmuştu: Sabitleme'den yeniden denenir */
  | { why: "error"; reason: string };

const pinCardPath = (branchName: string) => `Fiyatlar › Şube fiyatı › ${branchName} › "Bugünkü fiyatları bu şubeye sabitle"`;

/** Şubeye eklendi ama fiyatı sabitlenmedi: ne olduğu, fiyatın durumu ve (varsa) yeniden deneme yolu, nedene göre */
export function pinFailedOnAddText(branchName: string, f: AddPinFailure): string {
  const card = pinCardPath(branchName);
  switch (f.why) {
    case "stale":
      return `${branchName} fiyatı şubenin kendi fiyatı olarak sabitlenmedi: ${f.reason}. Fiyat yazılmadı; panel siteyi yeniden okuyor. Birkaç dakika sonra ${card} listesine bakın: ürün oradaysa oradan sabitleyin, yoksa şubenin kendi fiyatı zaten var.`;
    case "unsure":
      return `${branchName} fiyatının sabitlenmesi doğrulanamadı: site 8 saniyede yanıt vermedi, sabitleme sitede yapılmış olabilir. Panel siteyi yeniden okuyor; birkaç dakika sonra ${card} listesine bakın: ürün oradaysa sabitlenmemiştir, oradan sabitleyin.`;
    case "unsupported":
      return `${branchName} fiyatı şubenin kendi fiyatı olarak sabitlenemedi: site şube fiyatını henüz kabul etmiyor (laffogato.net güncel değil ya da menü çekilmedi). Fiyat değişmedi; sabitlenene dek ürünün fiyatı değişirse bu şubedeki fiyat da değişebilir. Site şube fiyatını kabul edince ${card} bu ürünü de listeler; oradan sabitleyin.`;
    case "error":
      return `${branchName} fiyatı şubenin kendi fiyatı olarak sabitlenemedi (${pinFailureCore(f.reason)}); fiyat değişmedi. Sabitlenene dek ürünün fiyatı değişirse bu şubedeki fiyat da değişebilir: ${card} ile yeniden deneyin.`;
  }
}

/** P5-Ş1-c: yeni bağlı ürünün bir şubesinde sabitlemenin sonucu (src/server/prices/pin.ts › pinCreatedBranches) */
export type CreatedPin = { branch: string; result: { kind: "pinned"; price: SlotPrices } | ({ kind: "failed" } & AddPinFailure) };

/**
 * P5-Ş1-c (src/server/actions/site-menu.ts › createProductOnSite): ürün açıldıktan ve şube fiyatları sabitlendikten (ya da
 * sabitlenemedikten) sonra bildirimin parçaları ve şube başına İşlem geçmişi. Ürün açılmıştır: şube adlarını okumak ya da
 * kayıt yazmak hata atarsa yalnız sunucu günlüğüne düşer, sonuç yine döner (şube adı okunamazsa şubenin kimliği)
 */
export async function reportCreatedPins(
  productName: string,
  pins: readonly CreatedPin[],
  io: {
    branchNames: () => Promise<ReadonlyMap<string, string>>;
    log: (branchId: string, detail: string) => Promise<unknown>;
  },
): Promise<{ pinned: { branch: string; price: SlotPrices }[]; pinError: string | null }> {
  const pinned: { branch: string; price: SlotPrices }[] = [];
  const errors: string[] = [];
  if (!pins.length) return { pinned, pinError: null };
  let names: ReadonlyMap<string, string> = new Map();
  try {
    names = await io.branchNames();
  } catch (e) {
    console.error("Yeni ürünün şube fiyatı: şube adları okunamadı", e);
  }
  for (const { branch, result } of pins) {
    const branchName = names.get(branch) ?? branch;
    if (result.kind === "pinned") pinned.push({ branch: branchName, price: result.price });
    else errors.push(pinFailedOnAddText(branchName, result));
    const note = result.kind === "pinned" ? `fiyatı şubenin kendi fiyatı oldu: ${pinPriceText(result.price)} (değişmedi)` : pinOnAddLogText(result);
    try {
      await io.log(branch, `${productName} · ${branchName} · ${note}`);
    } catch (e) {
      console.error(`Yeni ürünün şube fiyatı: İşlem geçmişine yazılamadı (${branchName})`, e);
    }
  }
  return { pinned, pinError: errors.length ? errors.join(" ") : null };
}

/**
 * İşlem geçmişindeki ek ("… · fiyatı sabitlenemedi; Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli (neden)"):
 * yapılacak iş başta, neden sonda (kayıt 500 karakterde kesilir)
 */
export function pinOnAddLogText(f: AddPinFailure): string {
  switch (f.why) {
    case "stale":
      return `fiyatı sabitlenmedi; eşitlenince Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli (${f.reason})`;
    case "unsure":
      return "fiyatın sabitlenmesi doğrulanamadı; Fiyatlar › Şube fiyatı › Sabitleme listesine bakılmalı (site 8 saniyede yanıt vermedi; sitede yapılmış olabilir)";
    case "unsupported":
      return "fiyatı sabitlenemedi; site şube fiyatını kabul edince Fiyatlar › Şube fiyatı › Sabitleme'den sabitlenmeli (site şube fiyatını henüz kabul etmiyor)";
    case "error":
      return `fiyatı sabitlenemedi; Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli (${pinFailureCore(f.reason)})`;
  }
}
