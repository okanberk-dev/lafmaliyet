/**
 * Şubeler sayfasının ve bir şubenin ayar kartlarının bütün parçaları uydurma şubelerle, tek tek çizilmiş ve dokunulmuş
 * (tests/dil-sube-ayar.test.ts). Eylemler ve bildirim balonu taklit: ne gönderildiği ve ne dendiği okunur.
 */

import { createRequire } from "node:module";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, isValidElement, type ComponentProps, type Context, type FunctionComponent, type ReactElement, type ReactNode } from "react";

import { DilSaglayici } from "../../src/components/dil/dil-saglayici";
import type { Dil } from "../../src/lib/dil";
import type { BranchRow } from "../../src/lib/branches";
import type { MenuGecisView, SaklananGecisRaporu } from "../../src/lib/menu/gecis-raporu";
import type { MenuKaynagi } from "../../src/lib/menu/pos-menu";
import type { SettingLinkView } from "../../src/server/branch-settings-view";

import { sahne, type Sahne } from "./kanca-sahnesi";
import { dildeCiz } from "./kullanici-cizimleri";

const require = createRequire(import.meta.url);

export type Yanit = { ok: true; data: unknown } | { ok: false; error: string } | { ok: false; metin: string };
/** Eylemlere giden değerler ve ekrana çıkan bildirimler */
export const gonderilen: { ad: string; arg: unknown[] }[] = [];
interface Bildirim {
  tur: "success" | "error" | "warning";
  metin: string;
  aciklama?: string;
}
export const bildirimler: Bildirim[] = [];
let yanit: (ad: string, arg: unknown[]) => Yanit = () => ({ ok: true, data: {} });

/** Modülün yerine sahtesini koyar (`yol` bu klasöre göre) */
export function koy(yol: string, exports: unknown): void {
  const p = require.resolve(yol);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
}
/** Eylem dosyasının sahtesi: gelen değeri `gonderilen`e yazar, olayın yanıtını döner */
export const eylemTaklidi = (yol: string, adlar: readonly string[]): void =>
  koy(yol, Object.fromEntries(adlar.map((ad) => [ad, async (...arg: unknown[]) => (gonderilen.push({ ad, arg }), yanit(ad, arg))])));
/** Bildirim balonunun sahtesi */
export function bildirimTaklidi(): void {
  const bildir = (tur: Bildirim["tur"]) => (metin: string, ek?: { description?: string }) => void bildirimler.push({ tur, metin, ...(ek?.description ? { aciklama: ek.description } : {}) });
  koy("sonner", { toast: { success: bildir("success"), error: bildir("error"), warning: bildir("warning") }, Toaster: () => null });
}

export function subeEylemleriniTaklitEt(): void {
  const taklit = eylemTaklidi;
  koy("server-only", {});
  taklit("../../src/server/actions/branch-settings", [
    "setBranchFeature", "saveBranchCalendar", "saveBranchIdentity", "saveBlindCount", "saveInvoiceToStock", "saveStockLedgerKip", "saveTillDevice", "saveShiftPresets", "saveOzetTabani", "setBranchSettingLink", "saveAsilposSecret",
  ]);
  taklit("../../src/server/actions/branch-hours", ["saveBranchHours"]);
  taklit("../../src/server/actions/menu-kaynagi", ["setMenuKaynagi"]);
  taklit("../../src/server/actions/magaza-urun", ["magazaKdvKaydet"]);
  bildirimTaklidi();
}

// ---------------------------------------------------------------- Uydurma veri

const kafe = { businessType: "kafe" as const, sector: null, country: "TR", currency: "TRY", locale: "tr" as const };
const magaza = { businessType: "perakende" as const, sector: "ev_yasam" as const, country: "KE", currency: "KES", locale: "en" as const };
const sube = (x: Partial<BranchRow> & { id: string; name: string }) => ({ kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 1, openedOn: null, posRate: 0.02, features: [], deletedAt: null, ...x }) as unknown as BranchRow;

export const SUBELER: BranchRow[] = [
  sube({ id: "tuzla", name: "North", ...kafe, features: ["karaoke", "siparis", "garson", "yemek_karti", "site"], posSource: "modpos" }),
  sube({ id: "marina", name: "South", ...kafe, features: ["site"], openedOn: "2026-03-05", posRate: 0.015 }),
  sube({ id: "abroad", name: "Abroad", ...kafe, country: "KE", currency: "KES", features: ["siparis"], posRate: 0 }),
  sube({ id: "east", name: "East", ...magaza, features: ["barkod", "varyant", "stok", "malkabul", "sayim"], openedOn: "2026-11-01", posRate: 0.0275 }),
  sube({ id: "west", name: "West", ...magaza, country: "TR", currency: "TRY", locale: "tr", features: [], posSource: "yok", active: false }),
  sube({ id: "site", name: "example.org", kind: "online", posSource: "yok", active: true }),
];
const magazaSubesi = SUBELER[3];

const baglar: Record<string, SettingLinkView | null> = {
  "bağ yok": null,
  "kendi ayarı, tek hedef": { mode: { kind: "own" }, toName: null, targets: [{ id: "tuzla", name: "North" }], sharedWith: [] },
  "kendi ayarı, iki hedef": { mode: { kind: "own" }, toName: null, targets: [{ id: "tuzla", name: "North" }, { id: "marina", name: "South" }], sharedWith: [] },
  "bir şube bunu kullanıyor": { mode: { kind: "own" }, toName: null, targets: [], sharedWith: ["South"] },
  "iki şube bunu kullanıyor": { mode: { kind: "own" }, toName: null, targets: [], sharedWith: ["South", "East"] },
  bağlı: { mode: { kind: "linked", to: "tuzla", implicit: false }, toName: "North", targets: [], sharedWith: [] },
  "bağlı, görünmeyen şube": { mode: { kind: "linked", to: "", implicit: false }, toName: "başka bir şube", gizli: true, targets: [], sharedWith: [] },
};

const SAYILAR = { eslesen: 40, alanFarki: 3, kasadaVar: 1, eskiSite: 0, paneldeVar: 2, cakisan: 1, yerel: 5, zatenPanel: 0 };
export const SIMDI = "2026-11-25T06:30:00.000Z";
const rapor = (x: Partial<SaklananGecisRaporu> = {}): SaklananGecisRaporu => ({
  version: 1, sube: "marina", isaret: "a1", kaynak: "karma", kip: "karma", at: "2026-11-25T05:30:00.000Z", alindi: "2026-11-25T05:30:00.000Z", engelleyen: 0, genel: [], sayilar: SAYILAR, satirlar: [], ...x,
});
/** Kasanın kendi yazdığı satırlar (ad, ayrıntı, genel neden) veridir: gönderildiği gibi yazılır */
const ENGELLI = rapor({
  engelleyen: 3,
  genel: ["Item list incomplete"],
  isaret: "b2",
  satirlar: ["eslesen", "alan-farki", "kasada-var", "eski-site", "panelde-var", "cakisan", "yerel", "new-kind"].map((tur, i) => ({ tur, ad: `Item ${i}`, panelId: null, siteMenuId: null, detay: i % 2 ? "price 10 / 12" : "", engeller: i > 4 })),
});
const kasaBildirimi = (kip: MenuKaynagi | null, uygulanan: string | null = "a1") => ({ kip, uygulanan, at: "2026-11-25T06:20:00.000Z" });

/** Kartların bütün durumları: ad → bileşen ve prop'ları (`dil`: sunucunun okuyanın dilinde kurduğu prop'lar için) */
export type Parca = { bilesen: FunctionComponent<never>; props: (dil: Dil) => object };

async function parcalar(): Promise<Record<string, Parca>> {
  const { BRANCH_FEATURES, featureListFor } = await import("../../src/lib/branch-features");
  const { CALENDAR_GROUP } = await import("../../src/lib/branch-settings/groups");
  const { ayarGrubuCumlede } = await import("../../src/lib/branch-settings/metin");
  const { settingModeText } = await import("../../src/lib/branch-settings/rules");
  const { kdvGorunumu } = await import("../../src/lib/perakende/vergi");
  const { panelKipiEngeli } = await import("../../src/lib/menu/gecis-raporu");
  const { SHIFT_PRESETS } = await import("../../src/lib/vardiya");
  const { BLANK_WEEK } = await import("../../src/lib/site-hours");
  const { BranchFeaturesCard } = await import("../../src/app/panel/subeler/[id]/features-card");
  const { CalendarCard } = await import("../../src/app/panel/subeler/[id]/calendar-card");
  const { BranchIdentityCard } = await import("../../src/app/panel/subeler/[id]/kimlik-card");
  const { MagazaKdvCard } = await import("../../src/app/panel/subeler/[id]/magaza-kdv-card");
  const { BlindCountCard } = await import("../../src/app/panel/subeler/[id]/blind-count-card");
  const { StockKipCard } = await import("../../src/app/panel/subeler/[id]/stock-kip-card");
  const { StockInvoiceCard } = await import("../../src/app/panel/subeler/[id]/stock-invoice-card");
  const { TillDeviceCard } = await import("../../src/app/panel/subeler/[id]/till-device-card");
  const { ShiftPresetsCard } = await import("../../src/app/panel/subeler/[id]/shift-presets-card");
  const { OzetTabaniCard } = await import("../../src/app/panel/subeler/[id]/ozet-tabani-card");
  const { MuhasebeBaglantisiCard } = await import("../../src/app/panel/subeler/[id]/muhasebe-baglantisi-card");
  const { BranchHoursCard } = await import("../../src/app/panel/subeler/[id]/hours-card");
  const { MenuKaynagiCard } = await import("../../src/app/panel/subeler/[id]/menu-kaynagi-card");
  const { SameAsToggle } = await import("../../src/components/panel/same-as-toggle");
  const { BranchesAdmin } = await import("../../src/app/panel/subeler/branches-admin");

  const out: Record<string, Parca> = {};
  const koy = <P extends object>(ad: string, bilesen: FunctionComponent<P>, props: P | ((dil: Dil) => P)) => {
    out[ad] = { bilesen: bilesen as FunctionComponent<never>, props: typeof props === "function" ? (props as (dil: Dil) => P) : () => props };
  };
  const kimlik = { branchId: "east", branchName: "East" };

  koy("özellikler, kafe", BranchFeaturesCard, (dil): ComponentProps<typeof BranchFeaturesCard> => ({ branchId: "tuzla", branchName: "North", features: ["karaoke", "siparis"], heldBy: {}, list: featureListFor(SUBELER[0], dil) }));
  koy("özellikler, karaoke başka şubede", BranchFeaturesCard, (dil): ComponentProps<typeof BranchFeaturesCard> => ({ branchId: "marina", branchName: "South", features: ["yemek_karti"], heldBy: { karaoke: "North" }, list: featureListFor(SUBELER[1], dil) }));
  koy("özellikler, yurt dışındaki kafe", BranchFeaturesCard, (dil): ComponentProps<typeof BranchFeaturesCard> => ({ branchId: "abroad", branchName: "Abroad", features: ["siparis"], heldBy: {}, list: featureListFor(SUBELER[2], dil) }));
  koy("özellikler, mağaza", BranchFeaturesCard, (dil): ComponentProps<typeof BranchFeaturesCard> => ({ ...kimlik, features: ["barkod", "varyant", "stok", "mobilpara"], heldBy: {}, list: featureListFor(magazaSubesi, dil) }));
  koy("özellikler, Türkiye'deki mağaza", BranchFeaturesCard, (dil): ComponentProps<typeof BranchFeaturesCard> => ({ branchId: "west", branchName: "West", features: [], heldBy: {}, list: featureListFor(SUBELER[4], dil) }));
  koy("özellikler, varsayılan liste", BranchFeaturesCard, (dil): ComponentProps<typeof BranchFeaturesCard> => ({ branchId: "tuzla", branchName: "North", features: [], heldBy: {}, list: dil === "tr" ? BRANCH_FEATURES : featureListFor(SUBELER[0], dil) }));

  for (const [ad, link] of Object.entries(baglar)) {
    koy(`takvim, ${ad}`, CalendarCard, { view: { branchId: "marina", branchName: "South", value: { openDays: 26, eveningHour: 20 }, link, secrets: {} } } as never);
    koy(`aynı, ${ad}`, SameAsToggle, (dil) => ({ link, branchId: "marina", branchName: ad === "bağlı" ? null : "South", group: "isletme.takvim", what: ayarGrubuCumlede(CALENDAR_GROUP, dil), anchor: "takvim" }) as never);
  }
  for (const h of [13, 16]) koy(`takvim, saat ${h}`, CalendarCard, { view: { branchId: "east", branchName: null, value: { openDays: 30, eveningHour: h }, link: { ...baglar["bağlı"]! }, secrets: {} } } as never);

  const BOS_KIMLIK = { isletme: null, adres: null, telefon: null, fisUst: null, fisAlt: null };
  koy("fiş, kasasız", BranchIdentityCard, { ...kimlik, value: BOS_KIMLIK, asilpos: false });
  koy("fiş, güncel kasa", BranchIdentityCard, { ...kimlik, value: { isletme: "Example Store", adres: "1 Main Road", telefon: "+254 700 000 000", fisUst: "Hello\nThere", fisAlt: null }, asilpos: true, kasaSurum: "0.40.0" });
  koy("fiş, eski kasa", BranchIdentityCard, { ...kimlik, value: BOS_KIMLIK, asilpos: true, kasaSurum: "0.13.2" });

  for (const [ad, ulke, kayitli] of [["Kenya, seçilmemiş", "KE", null], ["Kenya, seçili", "KE", "A"], ["Kenya, geçersiz", "KE", "Q"], ["Türkiye, seçilmemiş", "TR", null], ["Türkiye, seçili", "TR", "20"], ["Türkiye, geçersiz", "TR", "7"]] as const)
    koy(`KDV, ${ad}`, MagazaKdvCard, (dil) => ({ ...kimlik, vergi: kdvGorunumu(ulke, dil, kayitli) }));

  for (const [ad, x] of Object.entries({ "AsilPOS'lu": { on: true, isDefault: true, asilpos: true }, varsayılan: { on: true, isDefault: true, asilpos: false }, seçilmiş: { on: false, isDefault: false, asilpos: false } })) koy(`kör sayım, ${ad}`, BlindCountCard, { ...kimlik, ...x });

  for (const invoicesLinked of [true, false]) for (const kip of [null, "faturali", "faturasiz"] as const) koy(`stok kipi, ${kip}, fatura ${invoicesLinked}`, StockKipCard, { ...kimlik, kip, invoicesLinked });
  const bugun = "2026-11-25";
  for (const [ad, changes] of Object.entries({
    "hiç değişmemiş": [],
    kapatılmış: [{ from: "2026-10-01", on: false }],
    "ileride açılacak": [{ from: "2026-10-01", on: false }, { from: "2026-12-16", on: true }],
    "ileride kapanacak": [{ from: "2026-05-03", on: false }, { from: "2026-06-04", on: true }, { from: "2027-01-01", on: false }],
  }))
    koy(`fatura stok, ${ad}`, StockInvoiceCard, { ...kimlik, changes, today: bugun });

  for (const yazarkasa of [true, false])
    for (const asilpos of [true, false])
      for (const device of [null, "pavo", "diger"] as const)
        koy(`cihaz, ${yazarkasa ? "yazarkasalı" : "yazarkasasız"}, ${asilpos ? "AsilPOS" : "başka kasa"}, ${device}`, TillDeviceCard, { view: { branchId: "east", branchName: "East", value: { device, registerNo: device ? "AB12" : null, bank: device ? "Example Bank" : null }, link: null, secrets: {} }, asilpos, yazarkasa } as never);

  koy("vardiya, varsayılan saatler", ShiftPresetsCard, { branchId: "tuzla", branchName: "North", presets: SHIFT_PRESETS.tuzla, isDefault: true });
  koy("vardiya, hiç yok", ShiftPresetsCard, { ...kimlik, presets: [], isDefault: true });
  koy("vardiya, seçilmiş, geceye uzanan", ShiftPresetsCard, { ...kimlik, presets: [{ key: "morning", label: "Sabahçı", startMin: 7 * 60, endMin: 15 * 60 }, { key: "evening", label: "Akşamcı", startMin: 18 * 60, endMin: 26 * 60 }], isDefault: false });
  koy("vardiya, yalnız akşamcı", ShiftPresetsCard, { ...kimlik, presets: [{ key: "evening", label: "Akşamcı", startMin: 12 * 60, endMin: 20 * 60 }], isDefault: false });

  for (const stokAcik of [false, true])
    for (const [ad, value] of Object.entries({ boş: { madde: null, stok: null }, dolu: { madde: 1500, stok: 2500 } })) koy(`özet tabanı, ${ad}, stok ${stokAcik}`, OzetTabaniCard, { ...kimlik, birim: "KES", value, varsayilan: { madde: 100, stok: 500 }, stokAcik });

  koy("muhasebe, Kenya", MuhasebeBaglantisiCard as never, (dil) => ({ branch: { id: "east", country: "KE", currency: "KES" }, dil }) as never);
  koy("muhasebe, Türk lirası", MuhasebeBaglantisiCard as never, (dil) => ({ branch: { id: "abroad", country: "KE", currency: "TRY" }, dil }) as never);

  const HAFTA = { ...BLANK_WEEK, sun: { open: "10:00", close: "23:00", closed: true } };
  for (const source of ["settings", "panel", "site", "none"] as const) koy(`saatler, ${source}`, BranchHoursCard, { branchId: "tuzla", branchName: "North", hours: { branch: "tuzla", weeklyHours: source === "none" ? null : HAFTA, source, label: source === "none" ? "" : "10:00 - 23:00", updatedAt: "" }, error: null });
  koy("saatler, okunamadı", BranchHoursCard, { branchId: "tuzla", branchName: "North", hours: null, error: "HTTP 500" });

  const gorunum = (x: Partial<MenuGecisView>, dil: Dil): MenuGecisView => {
    const v = { branchId: "marina", kaynak: "site" as MenuKaynagi, isaret: "a1", kasa: null, rapor: null, raporsuz: false, now: SIMDI, ...x };
    return { ...v, panelEngeli: v.raporsuz ? null : panelKipiEngeli({ mevcut: v.kaynak, rapor: v.rapor, now: new Date(SIMDI) }, dil) };
  };
  const menuler: Record<string, [Partial<MenuGecisView>, boolean]> = {
    "siteli, siteden": [{}, true],
    "siteli, siteden, kasa bırakacak": [{ kasa: kasaBildirimi("karma", "z9") }, true],
    "siteli, geçiş, rapor yok": [{ kaynak: "karma", kasa: kasaBildirimi("site") }, true],
    "siteli, geçiş, engelli": [{ kaynak: "karma", kasa: kasaBildirimi("karma"), rapor: ENGELLI }, true],
    "siteli, geçiş, tek engel": [{ kaynak: "karma", rapor: rapor({ engelleyen: 1 }) }, true],
    "siteli, geçiş, temiz": [{ kaynak: "karma", rapor: rapor() }, true],
    "siteli, geçiş, eski rapor": [{ kaynak: "karma", rapor: rapor({ alindi: "2026-11-23T01:00:00.000Z" }) }, true],
    "siteli, geçiş, çok eski rapor": [{ kaynak: "karma", rapor: rapor({ alindi: "2026-11-20T01:00:00.000Z" }) }, true],
    "siteli, geçiş, başka kipte rapor": [{ kaynak: "karma", rapor: rapor({ kip: "site", alindi: "2026-11-25T06:29:30.000Z" }) }, true],
    "siteli, panelden, kasa geçecek": [{ kaynak: "panel", kasa: kasaBildirimi("karma"), rapor: rapor({ alindi: "2026-11-25T06:10:00.000Z" }) }, true],
    "siteli, panelden": [{ kaynak: "panel", kasa: kasaBildirimi("panel") }, true],
    "sitesiz, kasada": [{ raporsuz: true }, false],
    "sitesiz, kurulu kasa": [{ kasa: kasaBildirimi("site", null) }, false],
    "sitesiz, panelden": [{ kaynak: "panel", raporsuz: true, kasa: kasaBildirimi("site", null) }, false],
  };
  for (const [ad, [x, site]] of Object.entries(menuler)) koy(`menü, ${ad}`, MenuKaynagiCard, (dil) => ({ view: gorunum(x, dil), branchName: "South", site }));

  const updateAction = async (arg: unknown) => (gonderilen.push({ ad: "updateBranch", arg: [arg] }), yanit("updateBranch", [arg])) as never;
  const bag = (dil: Dil) => ({ tuzla: settingModeText({ kind: "own" }, SUBELER, dil), marina: settingModeText({ kind: "linked", to: "tuzla", implicit: false }, SUBELER, dil) });
  const EPOSTA = { tuzla: "north@ornek.com", marina: null };
  koy("şubeler, liste", BranchesAdmin, (dil) => ({ rows: SUBELER, settingsText: bag(dil), parasutText: bag(dil), emails: EPOSTA, updateAction }));
  koy("şubeler, asıl yönetici", BranchesAdmin, (dil) => ({ rows: SUBELER, settingsText: bag(dil), emails: EPOSTA, updateAction, konsol: { subeler: "https://ornek.com/yonetim", sube: Object.fromEntries(SUBELER.map((b) => [b.id, `https://ornek.com/yonetim/sube/${b.id}`])) } }));
  koy("şubeler, boş", BranchesAdmin, { rows: [], updateAction });
  return out;
}

/** Parça adı → dilde çizimi */
export const subeCizimleri = async (): Promise<Record<string, (dil: Dil) => string>> => parcalariCiz(await parcalar());

export function parcalariCiz(p: Record<string, Parca>): Record<string, (dil: Dil) => string> {
  return Object.fromEntries(Object.entries(p).map(([ad, x]) => [ad, (dil: Dil) => dildeCiz(dil, createElement(x.bilesen as FunctionComponent<object>, x.props(dil) as object), { yol: "/panel/subeler" })]));
}

// ---------------------------------------------------------------- Dokunuşlar

type El = ReactElement<Record<string, unknown>>;
const YONLENDIRICI = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} };
/** Bileşenin dil bağlamı (dil-saglayici.tsx dışarı vermez): sağlayıcının çizdiği öğenin türü ve değeri */
function dilBaglami(dil: Dil): Map<Context<unknown>, unknown> {
  const el = sahne(DilSaglayici, { dil, children: null } as ComponentProps<typeof DilSaglayici>).agac as El;
  return new Map([[el.type as unknown as Context<unknown>, el.props.value]]);
}

export const adi = (el: El) => (typeof el.type === "string" ? el.type : ((el.type as { displayName?: string; name?: string }).displayName ?? (el.type as { name?: string }).name ?? ""));
export interface Dokunus {
  /** Sayfanın dili form açıkken değişir */
  dilDegis(dil: Dil): void;
  /** Alanın kimliğiyle yazar */
  yaz(id: string, deger: string): void;
  /** `n`'inci anahtarı (ToggleRow) çevirir */
  cevir(n: number, deger: boolean): void;
  /** `n`'inci düğmeye basar */
  bas(n: number): void;
  /** Açık onay penceresini onaylar */
  onayla(): void;
  /** Açık parola penceresini onaylar; pencerede kalan hatayı döndürür */
  parolayla(): Promise<string | null>;
  /** Açık penceredeki (Dialog) `n`'inci alt düğmeye basar */
  pencerede(n: number): void;
  ciz(): string;
  s: Sahne<object>;
}

/** Ad → [parça, dokunuşlar, eylemin yanıtı] */
export type Olay = [parca: string, yap: (d: Dokunus) => void | Promise<void>, yanit?: Yanit];
export const TAMAM = (data: unknown): Yanit => ({ ok: true, data });
export const RET: Yanit = { ok: false, error: "Refused" };

function olaylar(): Record<string, Olay> {
  const out: Record<string, Olay> = {
    "özellik aç": ["özellikler, kafe", (d) => d.cevir(2, true), TAMAM({ features: ["karaoke", "siparis", "garson"] })],
    "özellik kapat": ["özellikler, mağaza", (d) => d.cevir(0, false), TAMAM({ features: ["varyant"] })],
    "özellik ret": ["özellikler, kafe", (d) => d.cevir(0, false), RET],
    "takvim kaydet": ["takvim, bağ yok", (d) => (d.yaz("takvim-gun", "28"), d.yaz("takvim-saat", "21"), d.bas(0)), TAMAM({ changed: true })],
    "takvim değişmedi": ["takvim, bağ yok", (d) => (d.yaz("takvim-saat", "21"), d.bas(0)), TAMAM({ changed: false })],
    "takvim tam gün değil": ["takvim, bağ yok", (d) => d.yaz("takvim-gun", "2,5")],
    "takvim az": ["takvim, bağ yok", (d) => d.yaz("takvim-gun", "0")],
    "takvim çok": ["takvim, bağ yok", (d) => d.yaz("takvim-gun", "40")],
    "fiş kaydet": ["fiş, güncel kasa", (d) => (d.yaz("kimlik-isletme", " New Name "), d.yaz("kimlik-adres", ""), d.bas(0)), TAMAM({ changed: true, value: { isletme: "New Name", adres: null, telefon: null, fisUst: null, fisAlt: null } })],
    "fiş kaydet, eski kasa": ["fiş, eski kasa", (d) => (d.yaz("kimlik-telefon", "123"), d.bas(0)), TAMAM({ changed: true, value: { telefon: "123" } })],
    "fiş değişmedi": ["fiş, eski kasa", (d) => (d.yaz("kimlik-telefon", "123"), d.bas(0)), TAMAM({ changed: false, value: {} })],
    "KDV seç": ["KDV, Kenya, seçilmemiş", (d) => d.yaz("magaza-kdv-ayar", "A"), TAMAM({})],
    "KDV kaldır": ["KDV, Kenya, seçili", (d) => d.yaz("magaza-kdv-ayar", ""), TAMAM({})],
    "KDV seç, Türkiye": ["KDV, Türkiye, seçilmemiş", (d) => d.yaz("magaza-kdv-ayar", "20"), TAMAM({})],
    "KDV ret": ["KDV, Kenya, seçilmemiş", (d) => d.yaz("magaza-kdv-ayar", "A"), { ok: false, metin: "Refused" }],
    "kör sayım aç": ["kör sayım, seçilmiş", (d) => d.cevir(0, true), TAMAM({})],
    "kör sayım kapat": ["kör sayım, varsayılan", (d) => d.cevir(0, false), TAMAM({})],
    "stok kipi seç": ["stok kipi, null, fatura false", (d) => d.yaz("stok-kipi-secim", "faturali"), TAMAM({})],
    "stok kipi varsayılan": ["stok kipi, faturali, fatura false", (d) => d.yaz("stok-kipi-secim", ""), TAMAM({})],
    "fatura stok aç": ["fatura stok, kapatılmış", (d) => d.cevir(0, true), TAMAM({})],
    "fatura stok kapat, ileride": ["fatura stok, hiç değişmemiş", (d) => (d.yaz("stok-fatura-gun", "2026-12-03"), d.cevir(0, false)), TAMAM({})],
    "cihaz kaydet": ["cihaz, yazarkasasız, AsilPOS, null", (d) => (d.yaz("cihaz-tur", "diger"), d.yaz("cihaz-sicil", " 77 "), d.yaz("cihaz-banka", "Example"), d.bas(0)), TAMAM({ registerNo: "77", bank: "Example" })],
    "cihaz kaydet, yazarkasalı": ["cihaz, yazarkasalı, AsilPOS, null", (d) => (d.yaz("cihaz-tur", "tokenx"), d.bas(0)), TAMAM({ registerNo: null, bank: null })],
    "vardiya kaydet": ["vardiya, varsayılan saatler", (d) => (d.yaz("vardiya-morning-bas", "08:00"), d.bas(0)), TAMAM({ changed: true })],
    "vardiya değişmedi": ["vardiya, varsayılan saatler", (d) => (d.yaz("vardiya-morning-bas", "08:00"), d.bas(0)), TAMAM({ changed: false })],
    "vardiya boş saat": ["vardiya, varsayılan saatler", (d) => d.yaz("vardiya-morning-bas", "")],
    "vardiya uzun": ["vardiya, varsayılan saatler", (d) => (d.yaz("vardiya-morning-bas", "06:00"), d.yaz("vardiya-morning-bit", "05:00"))],
    "vardiya aynı saat": ["vardiya, varsayılan saatler", (d) => (d.yaz("vardiya-evening-bas", "09:00"), d.yaz("vardiya-evening-bit", "18:00"))],
    "vardiya kapat": ["vardiya, varsayılan saatler", (d) => (d.cevir(0, false), d.bas(0)), TAMAM({ changed: true })],
    "özet tabanı kaydet": ["özet tabanı, boş, stok true", (d) => (d.yaz("ozet-taban-madde", "1500"), d.yaz("ozet-taban-stok", "900"), d.bas(0)), TAMAM({ changed: true })],
    "özet tabanı değişmedi": ["özet tabanı, dolu, stok false", (d) => (d.yaz("ozet-taban-madde", ""), d.bas(0)), TAMAM({ changed: false })],
    "özet tabanı sayı değil": ["özet tabanı, boş, stok false", (d) => d.yaz("ozet-taban-madde", "abc")],
    "özet tabanı sıfır": ["özet tabanı, boş, stok false", (d) => d.yaz("ozet-taban-madde", "0")],
    "özet tabanı çok": ["özet tabanı, boş, stok false", (d) => d.yaz("ozet-taban-madde", "99999999999")],
    "saatler kaydet": ["saatler, panel", (d) => (d.cevir(0, false), d.bas(0)), TAMAM({ changed: true, hours: null })],
    "saatler değişmedi": ["saatler, site", (d) => (d.cevir(0, false), d.bas(0)), TAMAM({ changed: false, hours: null })],
    "saatler varsayılana": ["saatler, panel", (d) => d.bas(1), TAMAM({ changed: true, hours: null })],
    "saatler bozuk açılış": ["saatler, panel", (d) => d.yaz("saat-mon-ac", "")],
    "saatler bozuk kapanış": ["saatler, panel", (d) => d.yaz("saat-sat-kap", "")],
    "şube düzenle": ["şubeler, liste", (d) => (d.s.bul((e) => adi(e) === "button")[1].props.onClick as () => void)()],
    "şube düzenle, mağaza": ["şubeler, asıl yönetici", (d) => (d.s.bul((e) => adi(e) === "button")[3].props.onClick as () => void)()],
    "şube düzenle, sabit": ["şubeler, asıl yönetici", (d) => (d.s.bul((e) => adi(e) === "button")[0].props.onClick as () => void)()],
    "şube düzenle, kapalı": ["şubeler, liste", (d) => (d.s.bul((e) => adi(e) === "button")[4].props.onClick as () => void)()],
    "şube düzenle, online": ["şubeler, liste", (d) => (d.s.bul((e) => adi(e) === "button")[5].props.onClick as () => void)()],
    "şube kaydet": ["şubeler, liste", (d) => (
      (d.s.bul((e) => adi(e) === "button")[1].props.onClick as () => void)(),
      (d.s.tek((e) => adi(e) === "BranchDialog").props.onSave as (t: object) => void)(d.s.tek((e) => adi(e) === "BranchDialog").props.taslak as object)
    ), TAMAM({ id: "marina" })],
    "şube kaydet, ret": ["şubeler, liste", (d) => (
      (d.s.bul((e) => adi(e) === "button")[1].props.onClick as () => void)(),
      (d.s.tek((e) => adi(e) === "BranchDialog").props.onSave as (t: object) => void)({ ...(d.s.tek((e) => adi(e) === "BranchDialog").props.taslak as object), name: " South 2 ", email: "x" })
    ), RET],
  };
  for (const [ad, kacinci] of [["kendi ayarı, tek hedef", true], ["kendi ayarı, iki hedef", true], ["bağlı", false], ["bağlı, görünmeyen şube", false]] as const) {
    out[`aynı sorusu, ${ad}`] = [`aynı, ${ad}`, (d) => d.cevir(0, kacinci)];
    out[`aynı onayı, ${ad}`] = [`aynı, ${ad}`, (d) => (d.cevir(0, kacinci), d.onayla()), TAMAM({})];
  }
  for (const ad of ["siteli, siteden", "siteli, geçiş, temiz", "siteli, panelden", "sitesiz, kasada", "sitesiz, panelden"])
    for (const n of [0, 1, 2]) out[`menü ${n}, ${ad}`] = [`menü, ${ad}`, (d) => (d.bas(n), d.onayla()), TAMAM({})];
  return out;
}

/** Olayın iki dilde de aynı olması gereken yanı (gönderilen değer) ve okunan yanı (bildirim, ekranın son hâli, arada açılan pencere) */
export interface OlaySonucu {
  gonderilen: { ad: string; arg: unknown[] }[];
  bildirimler: { tur: string; metin: string; aciklama?: string }[];
  html: string;
  pencere: string | null;
}

export const subeOlaylari = async (): Promise<Record<string, (dil: Dil) => Promise<OlaySonucu>>> => olaylariKur(await parcalar(), olaylar());

/** Olay adı → dilde koşusu: parça çizilir, dokunulur, giden değer, bildirim ve pencere okunur */
export function olaylariKur(p: Record<string, Parca>, liste: Record<string, Olay>): Record<string, (dil: Dil) => Promise<OlaySonucu>> {
  return Object.fromEntries(
    Object.entries(liste).map(([ad, [parca, yap, y]]) => [
      ad,
      async (dil: Dil) => {
        gonderilen.length = 0;
        bildirimler.length = 0;
        yanit = () => y ?? TAMAM({});
        const { bilesen, props } = p[parca];
        const baglam = dilBaglami(dil).set(AppRouterContext as Context<unknown>, YONLENDIRICI);
        let suan = dil;
        const s = sahne(bilesen as unknown as (props: object) => ReactNode, props(dil), { baglam });
        const ciz = () => dildeCiz(suan, s.agac, { yol: "/panel/subeler" });
        let pencere: string | null = null;
        const dokunus: Dokunus = {
          s,
          ciz,
          dilDegis: (d) => {
            suan = d;
            for (const [k, v] of dilBaglami(d)) baglam.set(k, v);
            s.ciz();
          },
          yaz: (id, deger) => void (s.tek((e) => e.props.id === id && typeof e.props.onChange === "function", id).props.onChange as (e: object) => void)({ target: { value: deger }, currentTarget: { value: deger } }),
          cevir: (n, deger) => void (s.bul((e) => adi(e) === "ToggleRow")[n].props.onChange as (v: boolean) => void)(deger),
          bas: (n) => {
            const d = s.bul((e) => adi(e) === "Button")[n];
            if (!d.props.disabled) (d.props.onClick as () => void)();
          },
          onayla: () => {
            const acik = s.bul((e) => adi(e) === "ConfirmDialog" && e.props.open === true);
            if (!acik.length) return;
            pencere = ciz();
            (acik[0].props.onConfirm as () => void)();
          },
          parolayla: async () => {
            const acik = s.tek((e) => adi(e) === "ConfirmPasswordDialog");
            pencere = ciz();
            return (acik.props.onConfirm as (parola: string) => Promise<string | null>)("parola");
          },
          pencerede: (n) => {
            pencere = ciz();
            const alt = s.tek((e) => adi(e) === "Dialog").props.footer as ReactElement<{ children: ReactNode[] }>;
            const d = alt.props.children.filter((x) => isValidElement(x))[n] as El;
            if (!d.props.disabled) (d.props.onClick as () => void)();
          },
        };
        await yap(dokunus);
        await s.bekle();
        const sonuc = { gonderilen: structuredClone(gonderilen), bildirimler: [...bildirimler], html: ciz(), pencere };
        s.kaldir();
        return sonuc;
      },
    ]),
  );
}
