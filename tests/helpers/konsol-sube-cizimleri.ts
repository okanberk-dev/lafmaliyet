/**
 * Yönetim konsolunun şube sayfaları uydurma şubelerle: "Şubeler ve kasalar" ve bir şubenin sayfası bütünüyle (sunucu bileşeni,
 * verisi taklit), pencereleri ve dokunuşları (tests/dil-konsol-sube.test.ts). Eylemler ve bildirim balonu taklit: ne
 * gönderildiği ve ne dendiği okunur.
 */

import { createRequire } from "node:module";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { UserRow } from "../../src/app/panel/kullanicilar/users-client";
import type { Dil } from "../../src/lib/dil";
import type { BranchRow } from "../../src/lib/branches";
import type { SubeYoneticileri } from "../../src/server/yonetici-hesaplari";

import { sahne, sahteOrtam } from "./kanca-sahnesi";
import { turkceIz } from "./kullanici-cizimleri";
import { adi, bildirimler, bildirimTaklidi, eylemTaklidi, koy, olaylariKur, RET, TAMAM, type Dokunus, type Olay, type OlaySonucu, type Parca } from "./sube-cizimleri";
import { coz } from "./sunucu-cizimi";

const require = createRequire(import.meta.url);

/** Taklit edilen isteğin dili (sayfaların `istekDili`'si) */
let istek: Dil = "tr";
/** Taklit edilen sunucu okumaları */
const veri: { subeler: object; silinenler: object[]; sube: object | null; yoneticiler: object } = { subeler: {}, silinenler: [], sube: null, yoneticiler: {} };

export function konsolSubeOrtami(): void {
  koy("server-only", {});
  eylemTaklidi("../../src/server/actions/branches", ["createBranch", "sendBranchInstall", "saveBranchStaff", "releaseBranchTill", "updateBranch", "deleteBranch", "moveBranchToTrash", "restoreBranch", "purgePreview", "purgeBranch"]);
  eylemTaklidi("../../src/server/actions/yonetici-kapsami", ["subeyeYoneticiDavetEt", "subeyiYoneticiyeEkle", "yoneticiyiSubedenCikar", "yoneticiyiSubeyleSinirla", "yoneticiKapsaminiKaydet"]);
  eylemTaklidi("../../src/server/actions/settings", ["createUser", "deleteUser", "resetUserTwoFactor", "saveUser", "setUserActive", "signOutUserEverywhere", "unlockUser"]);
  eylemTaklidi("../../src/server/actions/invites", ["createAccessLink", "emailAccess"]);
  eylemTaklidi("../../src/server/actions/dil", ["kisiDiliniKaydet"]);
  eylemTaklidi("../../src/server/actions/asilpos", ["saveAsilposSwitchDay"]);
  eylemTaklidi("../../src/server/actions/branch-settings", ["saveAsilposSecret"]);
  bildirimTaklidi();
  const { toast } = require("sonner") as { toast: Record<string, unknown> };
  toast.info = (metin: string) => void bildirimler.push({ tur: "info" as never, metin });
  koy("../../src/server/auth/dal", { requireYonetim: async () => ({ id: 1 }) });
  koy("../../src/server/dil", { istekDili: async () => istek, sayfaBasligi: async (f: (dil: Dil) => string, alan: string) => ({ title: f(istek), alan }) });
  koy("../../src/server/sube-ekleme", { subeEklemeVerisi: async () => veri.subeler, subeSilinenler: async () => veri.silinenler });
  koy("../../src/server/sube-islemleri", { subeIslemVerisi: async () => veri.sube });
  koy("../../src/server/yonetici-hesaplari", { subeYoneticileriVerisi: async () => veri.yoneticiler });
}

// ---------------------------------------------------------------- Uydurma veri

export const SIMDI = "2026-11-25T06:30:00.000Z";
const kafe = { businessType: "kafe", sector: null, country: "TR", currency: "TRY", locale: "tr", ownership: "kendi" };
const magaza = { businessType: "perakende", sector: "ev_yasam", country: "KE", currency: "KES", locale: "en", ownership: "franchise" };
const sube = (x: Partial<BranchRow> & { id: string; name: string }) =>
  ({ kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 1, openedOn: null, posRate: 0.02, features: [], deletedAt: null, ...kafe, ...x }) as unknown as BranchRow;

/** Son şubenin adı Türkçe harfli: yazıldığı gibi kalır (veri) */
export const TURKCE_AD = "Çınarlı Şube";
const S = {
  sabit: sube({ id: "tuzla", name: "North" }),
  marina: sube({ id: "marina", name: "South", sortOrder: 2 }),
  bekleyen: sube({ id: "west", name: "West", posSource: "modpos", sortOrder: 3 }),
  yurtDisi: sube({ id: "east", name: "East", ...magaza, sortOrder: 4 } as never),
  kapali: sube({ id: "cinarli", name: TURKCE_AD, active: false, sortOrder: 5 }),
  kanal: sube({ id: "online", name: "example.org", kind: "online", posSource: "yok", sortOrder: 6 }),
  kanalKapali: sube({ id: "eski-kanal", name: "Shop online", kind: "online", posSource: "yok", active: false, sortOrder: 7 }),
};
const HEPSI = Object.values(S);

const KURULU = { durum: "kurulu", sonGun: "2026-11-24", bekleyen: null };
const DURUM = {
  tuzla: { ...KURULU, bekleyen: "2026-12-05T10:00:00.000Z" },
  marina: { durum: "kurulu", sonGun: null, bekleyen: null },
  west: { durum: "bekliyor", sonGecerlilik: "2026-12-05T10:00:00.000Z" },
  east: { durum: "yok" },
};
const subelerVerisi = (rows: BranchRow[] = HEPSI) => ({
  rows,
  emails: { tuzla: "north@ornek.com", marina: null },
  durum: DURUM,
  personel: { tuzla: "teslim", marina: "gonderildi", west: "ayarli", east: "yok" },
  serbest: { tuzla: { canli: true, anahtarOrtamda: false }, marina: { canli: false, anahtarOrtamda: true } },
  gecisGunleri: { east: null },
  uzaktan: { tuzla: { durum: "ortak" }, marina: { durum: "ortak" }, west: { durum: "kapali" }, east: { durum: "bekliyor", ad: "X_EAST", eksik: null } },
  girisHesabi: "asil@ornek.com",
});
const SILINENLER = [
  { id: "s1", name: "Harbour", deletedAt: new Date("2026-11-20T10:00:00.000Z"), deletedBy: "Person One" },
  { id: "s2", name: "Garden", deletedAt: new Date("2026-09-01T10:00:00.000Z"), deletedBy: null },
];

const hesap = (id: number, x: Partial<UserRow>): UserRow =>
  ({ id, name: `Person ${id}`, email: `person${id}@ornek.com`, role: "admin", branchId: null, active: true, lastLoginAt: "25.11.2026 09:30", twoFactor: false, locked: null, invite: "none", liveLink: null, dil: null, kapsam: null, ...x }) as UserRow;
const secili = (...b: BranchRow[]) => ({ tur: "secili", subeler: b.map(({ id, name, active }) => ({ id, name, active })) }) as UserRow["kapsam"];
const TUM = { tur: "tum" } as UserRow["kapsam"];
const kutuk = HEPSI.map(({ id, name, active, sortOrder, currency }) => ({ id, name, active, sortOrder, currency, deletedAt: null }));
const YON_BOS = { sinirli: [], genel: [hesap(1, { anaAdmin: true })], eklenebilir: [], kapsamSubeleri: kutuk, bekleyenBaglantilar: {}, emailConfigured: true } as unknown as SubeYoneticileri;
/** "South"un yöneticileri: tek şubesi bu olan, iki şubeli, üç şubeli, kapalı hesap, davetli; bütün şubeleri görenler; eklenebilirler */
const YON = {
  ...YON_BOS,
  sinirli: [
    hesap(2, { kapsam: secili(S.marina) }),
    hesap(3, { kapsam: secili(S.marina, S.sabit) }),
    hesap(4, { kapsam: secili(S.marina, S.sabit, S.bekleyen), invite: "pending" }),
    hesap(5, { kapsam: secili(S.marina), active: false }),
  ],
  genel: [hesap(1, { anaAdmin: true }), hesap(6, { kapsam: TUM }), hesap(7, { kapsam: TUM, active: false })],
  eklenebilir: [
    { u: hesap(8, { kapsam: secili(S.sabit) }), engel: null },
    { u: hesap(9, { kapsam: secili(S.yurtDisi) }), engel: "Yurt dışı şubesi yalnız tek başına verilebilir." },
  ],
  bekleyenBaglantilar: { "": 2, marina: 3, tuzla: 1 },
} as unknown as SubeYoneticileri;

const asilpos = { branchId: "marina", switchDay: "2026-11-01", stored: "saved", source: "panel", problem: null, envName: "X", sourceModpos: false, till: true, legacy: false };
const gecis = { effects: ["Effect one"], value: null, today: "2026-11-25", min: "2026-01-01", max: "2027-11-25", linked: true };
const subeVerisi = (branch: BranchRow, x: object = {}) => ({
  branch, rows: HEPSI, kasa: branch.kind === "fiziksel" ? KURULU : null, uzaktan: null, canli: false, silinemez: null, kayit: 12_345, asilpos: null, eskiAnahtar: false, gecis: null, sahip: null, ...x,
});

const LINK = "https://ornek.com/indir?kod=abc";
const kurulum = (x: object = {}) => ({
  link: LINK, expiresAt: "2026-12-05T10:00:00.000Z", mailError: null, account: "vardi", branch: { id: "west", name: "West" }, email: "west@ornek.com", girisHesabi: "asil@ornek.com", uzaktan: { durum: "ortak" }, ...x,
});

// ---------------------------------------------------------------- Sayfalar

type SayfaHali = [sayfa: "subeler" | "sube", veri: { subeler?: object; silinenler?: object[]; sube?: object | null; yoneticiler?: object }];
export const SAYFALAR: Record<string, SayfaHali> = {
  "şubeler, dolu": ["subeler", { subeler: subelerVerisi(), silinenler: SILINENLER }],
  "şubeler, tek şube": ["subeler", { subeler: subelerVerisi([S.marina]), silinenler: [] }],
  "şubeler, boş": ["subeler", { subeler: subelerVerisi([]), silinenler: [] }],
  "şube, canlı": ["sube", { sube: subeVerisi(S.marina, { canli: true, asilpos, gecis }), yoneticiler: YON }],
  "şube, sabit": ["sube", { sube: subeVerisi(S.sabit, { silinemez: "North silinemez", kasa: DURUM.west }), yoneticiler: YON_BOS }],
  "şube, eski kasa": ["sube", { sube: subeVerisi(S.bekleyen, { kasa: DURUM.east, kayit: 0, eskiAnahtar: true }), yoneticiler: YON_BOS }],
  "şube, yurt dışı mağaza": ["sube", { sube: subeVerisi(S.yurtDisi, { kasa: DURUM.marina, sahip: { ad: "Person Owner", eposta: null }, uzaktan: { durum: "bekliyor", ad: "X_EAST", eksik: null } }), yoneticiler: YON_BOS }],
  "şube, sahibi yazılmamış": ["sube", { sube: subeVerisi(S.yurtDisi, { sahip: { ad: null, eposta: "owner@ornek.com" } }), yoneticiler: YON_BOS }],
  "şube, kapalı": ["sube", { sube: subeVerisi(S.kapali), yoneticiler: { ...YON, sinirli: YON.sinirli.slice(0, 1) } }],
  "şube, online kanal": ["sube", { sube: subeVerisi(S.kanal, { silinemez: "example.org silinemez" }), yoneticiler: YON_BOS }],
  "şube, Silinenler'de": ["sube", { sube: subeVerisi({ ...S.kapali, deletedAt: new Date("2026-11-20T10:00:00.000Z") }, { silen: "Person One" }), yoneticiler: YON_BOS }],
};

const YOL = { subeler: "../../src/app/yonetim/(konsol)/subeler/page", sube: "../../src/app/yonetim/(konsol)/sube/[id]/page" } as const;
const sayfaModulu = (ad: keyof typeof YOL) => require(YOL[ad]) as { default: (p: object) => ReactNode; metadata?: { title: string }; generateMetadata?: () => Promise<{ title: string; alan?: string }> };
const YONLENDIRICI = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as never;

/** Sayfanın ağacı, async parçaları çözülmüş (`Suspense`'in dışındaki iskelet ayrıca `konsolSubeIskeleti`) */
export async function sayfaCiz(ad: string, dil: Dil): Promise<string> {
  const [sayfa, x] = SAYFALAR[ad];
  istek = dil;
  Object.assign(veri, { subeler: {}, silinenler: [], sube: null, yoneticiler: {} }, x);
  const id = (veri.sube as { branch: BranchRow } | null)?.branch.id ?? "";
  const agac = await coz(sayfaModulu(sayfa).default({ params: Promise.resolve({ id }) }));
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: YONLENDIRICI }, agac as ReactNode));
}

/** Sekme başlığı ve ardındaki alan (`sayfaBasligi`'nin ikinci değeri); çevrilmemiş sayfada `metadata` */
export async function sekmeAdi(sayfa: keyof typeof YOL, dil: Dil): Promise<{ title: string; alan?: string }> {
  istek = dil;
  const m = sayfaModulu(sayfa);
  return m.generateMetadata ? m.generateMetadata() : { title: m.metadata!.title };
}

/** Sayfanın önceden çizilen ağacı (async parçaları çözülmeden): dile bağlı söz burada durmaz */
export const konsolSubeIskeleti = (sayfa: keyof typeof YOL): ReactNode => sayfaModulu(sayfa).default({ params: Promise.resolve({ id: "marina" }) });

// ---------------------------------------------------------------- Pencereler ve dokunuşlar

type El = ReactElement<Record<string, unknown>>;
const acilan = (s: Dokunus["s"], ad: string): El => s.tek((e) => adi(e) === ad, ad) as El;
/** Düz HTML formunun gönderilmesi (`<form onSubmit>`) */
const formu = (d: Dokunus) => void (d.s.tek((e) => adi(e) === "form").props.onSubmit as (e: object) => void)({ preventDefault() {} });
const dugme = (d: Dokunus, n: number) => (d.s.bul((e) => adi(e) === "Button")[n].props.onClick as () => void)();
/** Satırdaki (`li#sube-…`) `n`'inci düğme */
const satirda = (d: Dokunus, id: string, n: number) => {
  const li = d.s.tek((e) => e.props.id === `sube-${id}`);
  const s = sahne(() => li, {});
  (s.bul((e) => adi(e) === "Button")[n].props.onClick as () => void)();
  s.kaldir();
};

let taslak: Record<string, Parca> | null = null;
async function parcalar(): Promise<Record<string, Parca>> {
  if (taslak) return taslak;
  const { SubeEkleme, KurulumSonucDialog } = await import("../../src/components/sube-ekleme/sube-ekleme-client");
  const { DurumKarti, KasaProgramiKarti, SilKarti } = await import("../../src/app/yonetim/(konsol)/sube/[id]/sube-islemleri");
  const { SubeninYoneticileri } = await import("../../src/app/yonetim/(konsol)/sube/[id]/sube-yoneticileri");
  const e = await import("../../src/server/actions/branches");
  const eylemler = { createAction: e.createBranch, installAction: e.sendBranchInstall, staffAction: e.saveBranchStaff, releaseAction: e.releaseBranchTill };
  const ekleme = { ...subelerVerisi(), ...eylemler };
  /** Pencerenin bileşeni dışa açık değil: üst bileşen açınca ağaçtaki öğeden alınır */
  const acinca = <P extends object>(Ust: (p: P) => ReactNode, props: P, ad: string, ac: (s: Dokunus["s"]) => void = () => undefined): Parca => {
    const s = sahne(Ust, props);
    ac(s as unknown as Dokunus["s"]);
    const el = acilan(s as unknown as Dokunus["s"], ad);
    s.kaldir();
    return { bilesen: el.type as never, props: () => el.props as object };
  };
  const satir = (id: string, n: number) => (s: Dokunus["s"]) => satirda({ s } as Dokunus, id, n);
  const Ekleme = SubeEkleme as unknown as (p: object) => ReactNode;
  const Yon = SubeninYoneticileri as unknown as (p: object) => ReactNode;
  const yonSube = { id: "marina", name: "South", active: true };
  const kart = (Kart: unknown, props: object): Parca => ({ bilesen: Kart as never, props: () => props });
  const durumKarti = (branch: BranchRow, x: object = {}) => kart(DurumKarti, { branch, rows: HEPSI, canli: null, girisYapamayacaklar: [], ...x });
  const canliTR = "South canlı: son 7 günde kasadan gün sonu geldi";
  const canliEN = "South is live: the till sent an end of day in the last 7 days";
  const canliKart = (p: Parca): Parca => ({ ...p, props: (dil) => ({ ...p.props(dil), canli: dil === "en" ? canliEN : canliTR }) });
  return (taslak = {
    "şube ekleme": kart(SubeEkleme, ekleme),
    "personel penceresi, yok": acinca(Ekleme, ekleme, "PersonelDialog", satir("east", 1)),
    "personel penceresi, ayarlı": acinca(Ekleme, ekleme, "PersonelDialog", satir("west", 1)),
    "personel penceresi, gönderildi": acinca(Ekleme, ekleme, "PersonelDialog", satir("marina", 1)),
    "personel penceresi, teslim": acinca(Ekleme, ekleme, "PersonelDialog", satir("tuzla", 1)),
    "serbest penceresi, canlı": acinca(Ekleme, ekleme, "SerbestDialog", satir("tuzla", 2)),
    "serbest penceresi, ortamdaki anahtar": acinca(Ekleme, ekleme, "SerbestDialog", satir("marina", 2)),
    "kur penceresi": acinca(Ekleme, ekleme, "KurDialog", satir("west", 0)),
    "kur penceresi, gönderiliyor": kart(acinca(Ekleme, ekleme, "KurDialog", satir("west", 0)).bilesen, { branch: S.bekleyen, email: "west@ornek.com", bekliyor: true, onClose: () => undefined, onSend: () => undefined }),
    "hızlı ekle": acinca(Ekleme, ekleme, "YeniSube"),
    "kurulum sonucu": kart(KurulumSonucDialog, { sonuc: kurulum(), girisHesabi: "asil@ornek.com", onClose: () => undefined }),
    "kurulum sonucu, hesap açıldı": kart(KurulumSonucDialog, { sonuc: kurulum({ account: "acildi", girisHesabi: "", uzaktan: { durum: "bekliyor", ad: "X_WEST", eksik: null } }), girisHesabi: "other@ornek.com", onClose: () => undefined }),
    "kurulum sonucu, e-posta gitmedi": kart(KurulumSonucDialog, { sonuc: kurulum({ account: "acildi", mailError: "SMTP 550" }), girisHesabi: "asil@ornek.com", onClose: () => undefined }),
    "kurulum sonucu, e-posta gitmedi, hesap var": kart(KurulumSonucDialog, { sonuc: kurulum({ mailError: "SMTP 550" }), girisHesabi: "asil@ornek.com", onClose: () => undefined }),
    "durum, açık": durumKarti(S.marina),
    "durum, canlı, tek yönetici": canliKart(durumKarti(S.marina, { girisYapamayacaklar: ["Person 2"] })),
    "durum, iki yönetici": durumKarti(S.marina, { girisYapamayacaklar: ["Person 2", "Person 3"] }),
    "durum, kapalı": durumKarti(S.kapali),
    "durum, kapalı, kasasız": durumKarti({ ...S.kapali, posSource: "yok" }),
    "durum, sabit": durumKarti(S.sabit),
    "durum, son açık": durumKarti(S.marina, { rows: [S.marina, S.kapali] }),
    "program, açık": kart(KasaProgramiKarti, { branch: S.marina, rows: HEPSI, canli: null }),
    "program, canlı": canliKart(kart(KasaProgramiKarti, { branch: S.marina, rows: HEPSI, canli: null })),
    "program, eski kasa": kart(KasaProgramiKarti, { branch: S.bekleyen, rows: HEPSI, canli: null }),
    "program, sabit": kart(KasaProgramiKarti, { branch: S.sabit, rows: HEPSI, canli: null }),
    "program, kanal": kart(KasaProgramiKarti, { branch: S.kanalKapali, rows: HEPSI, canli: null }),
    "sil, kayıtsız": canliKart(kart(SilKarti, { branch: S.marina, silinemez: null, kayit: 0, canli: null })),
    // Neden sayfadan okuyanın dilinde gelir (page.tsx silinmemeNedeni)
    "sil, silinemez": { bilesen: SilKarti as never, props: (dil) => ({ branch: S.sabit, silinemez: dil === "en" ? "North can’t be deleted" : "North silinemez", kayit: 3, canli: null }) },
    "sil, açık şube": kart(SilKarti, { branch: S.marina, silinemez: null, kayit: 12_345, canli: null }),
    "sil, kapalı şube": kart(SilKarti, { branch: S.kapali, silinemez: null, kayit: 1, canli: null }),
    yöneticiler: kart(SubeninYoneticileri, { sube: yonSube, v: YON }),
    "yöneticiler, boş": kart(SubeninYoneticileri, { sube: yonSube, v: YON_BOS }),
    "yöneticiler, kapalı şube": kart(SubeninYoneticileri, { sube: { ...yonSube, active: false }, v: YON }),
    "davet penceresi": acinca(Yon, { sube: yonSube, v: YON }, "DavetPenceresi", (s) => dugme({ s } as Dokunus, 0)),
    "davet penceresi, İngilizce şube": acinca(Yon, { sube: { ...yonSube, ingilizce: true }, v: YON }, "DavetPenceresi", (s) => dugme({ s } as Dokunus, 0)),
    "var olan penceresi": acinca(Yon, { sube: yonSube, v: YON }, "VarOlanPenceresi", (s) => dugme({ s } as Dokunus, 1)),
    "var olan penceresi, boş": acinca(Yon, { sube: yonSube, v: YON_BOS }, "VarOlanPenceresi", (s) => dugme({ s } as Dokunus, 1)),
  });
}

/** Personel satırlarını doldurur: [ad, PIN] üç rolde */
const personel = (d: Dokunus, on: string, x: [string, string][]) =>
  void (["patron", "mudur", "kasiyer"] as const).forEach((rol, i) => {
    if (!x[i]) return;
    const alan = acilan(d.s, "PersonelAlanlari").props as { rows: { rol: string }[]; onChange: (r: object[]) => void; idPrefix: string };
    if (alan.idPrefix !== on) throw new Error(alan.idPrefix);
    alan.onChange(alan.rows.map((r) => (r.rol === rol ? { ...r, ad: x[i][0], pin: x[i][1] } : r)));
  });
const ONEK_KURULU = "Kurulu kasa:";
const ONEK_CIKIS = "AsilPOS'tan çıkış:";

function olaylar(dil: Dil): Record<string, Olay> {
  const secenek = (d: Dokunus, id: string, v: string) => d.yaz(id, v);
  const kurAc = (d: Dokunus) => satirda(d, "west", 0);
  const kurGonder = (d: Dokunus, eposta: string) => (acilan(d.s, "KurDialog").props.onSend as (e: string) => void)(eposta);
  const ip = "ip";
  const out: Record<string, Olay> = {
    // Bilgisayara kur
    "kur, kurulu kasa sorusu, gün var": ["şube ekleme", (d) => satirda(d, "tuzla", 0)],
    "kur, kurulu kasa sorusu, gün yok": ["şube ekleme", (d) => (satirda(d, "marina", 0), d.onayla())],
    "kur, gönderildi": ["şube ekleme", (d) => (kurAc(d), kurGonder(d, " west@ornek.com ")), TAMAM(kurulum())],
    "kur, ret": ["şube ekleme", (d) => (kurAc(d), kurGonder(d, "")), RET],
    "kur, sunucu onay ister": ["şube ekleme", async (d) => (kurAc(d), kurGonder(d, "west@ornek.com"), await d.s.bekle(), d.onayla()), { ok: false, error: `${ONEK_KURULU} Ask first` }],
    "kur penceresi, boş": ["kur penceresi", () => undefined],
    "kur penceresi, bozuk adres": ["kur penceresi", (d) => d.yaz("kur-eposta", "west")],
    "kur penceresi, geçerli": ["kur penceresi", (d) => d.yaz("kur-eposta", "west@ornek.com")],
    // İlk personel
    "personel kaydet": ["personel penceresi, yok", (d) => (personel(d, ip, [["Person A", "4821"], ["Person B", "5930"]]), d.pencerede(1), beklerken(d)), TAMAM({ saved: true })],
    "personel sil": ["personel penceresi, ayarlı", (d) => d.pencerede(1), TAMAM({ saved: false })],
    "personel ret": ["personel penceresi, yok", (d) => (personel(d, ip, [["Person A", "4821"]]), d.pencerede(1)), RET],
    // Serbest bırak
    "serbest bırak": ["serbest penceresi, canlı", (d) => (d.yaz("serbest-ad", " NORTH "), d.yaz("serbest-pw", "parola"), formu(d), beklerken(d)), TAMAM({ id: "tuzla" })],
    "serbest bırak, ret": ["serbest penceresi, canlı", (d) => (d.yaz("serbest-ad", "North"), d.yaz("serbest-pw", "parola"), formu(d)), RET],
    "serbest bırak, ad tutmuyor": ["serbest penceresi, canlı", (d) => (d.yaz("serbest-ad", "Nort"), d.yaz("serbest-pw", "parola"), formu(d))],
    // Hızlı ekle
    "hızlı ekle, açık": ["hızlı ekle", (d) => d.bas(0)],
    "hızlı ekle, boş gönderim": ["hızlı ekle", (d) => (d.bas(0), formu(d))],
    "hızlı ekle, bozuk alanlar": ["hızlı ekle", (d) => (d.bas(0), d.yaz("se-ad", "Hill"), d.yaz("se-id", "9 x"), d.yaz("se-oran", "90"), d.yaz("se-eposta", "x"), personel(d, "se", [["", "4821"]]), formu(d))],
    "hızlı ekle, uzun kimlik": ["hızlı ekle", (d) => (d.bas(0), d.yaz("se-id", "a".repeat(30)))],
    "hızlı ekle, ayrılmış kimlik": ["hızlı ekle", (d) => (d.bas(0), d.yaz("se-id", "tumu"))],
    "hızlı ekle, oran yazılmamış": ["hızlı ekle", (d) => (d.bas(0), d.yaz("se-oran", ""), formu(d))],
    "hızlı ekle, online": ["hızlı ekle", (d) => (d.bas(0), secenek(d, "se-tur", "online"))],
    "hızlı ekle, online kaydet": ["hızlı ekle", (d) => (d.bas(0), secenek(d, "se-tur", "online"), d.yaz("se-ad", "Web shop"), formu(d)), TAMAM({ id: "web-shop", kurulum: null })],
    "hızlı ekle, kaydet": ["hızlı ekle", (d) => (d.bas(0), d.yaz("se-ad", "Hill"), d.yaz("se-acilis", "2026-12-01"), d.yaz("se-eposta", "hill@ornek.com"), personel(d, "se", [["Person A", "4821"]]), formu(d), beklerken(d)), TAMAM({ id: "hill", kurulum: kurulum() })],
    "hızlı ekle, ret": ["hızlı ekle", (d) => (d.bas(0), d.yaz("se-ad", "Hill"), formu(d)), RET],
    "bağlantı kopyala": ["kurulum sonucu", (d) => ((panoyaYazilir = true), dugme(d, 1))],
    "bağlantı kopyala, izin yok": ["kurulum sonucu", (d) => ((panoyaYazilir = false), dugme(d, 1))],
    // Açık / kapalı
    "kapat, soru": ["durum, canlı, tek yönetici", (d) => d.bas(0)],
    "kapat, soru, iki yönetici": ["durum, iki yönetici", (d) => d.bas(0)],
    kapat: ["durum, açık", (d) => (d.bas(0), d.onayla()), TAMAM({ id: "marina" })],
    "kapat, ret": ["durum, açık", (d) => (d.bas(0), d.onayla()), RET],
    "yeniden aç": ["durum, kapalı", (d) => (d.bas(0), d.onayla()), TAMAM({ id: "cinarli" })],
    // Tür ve kasa programı
    "program, online": ["program, canlı", (d) => (secenek(d, "ks-tur", "online"), d.bas(0), d.onayla()), TAMAM({ id: "marina" })],
    "program, eski kasadan": ["program, eski kasa", (d) => (secenek(d, "ks-kasa", "asilpos"), d.bas(0), d.onayla()), TAMAM({ id: "west" })],
    "program, kanaldan şubeye": ["program, kanal", (d) => (secenek(d, "ks-tur", "fiziksel"), d.bas(0), d.onayla()), RET],
    "program, vazgeç": ["program, açık", (d) => (secenek(d, "ks-tur", "online"), d.bas(1))],
    "program, çıkış onayı": ["program, açık", async (d) => (secenek(d, "ks-tur", "online"), d.bas(0), d.onayla(), await d.s.bekle(), d.onayla()), { ok: false, error: `${ONEK_CIKIS} Sentence from the server` }],
    // Silme
    "sil, soru": ["sil, kayıtsız", (d) => d.bas(0)],
    sil: ["sil, kayıtsız", (d) => (d.bas(0), d.onayla()), TAMAM({ silindi: true })],
    "sil, kaydı varmış": ["sil, kayıtsız", (d) => (d.bas(0), d.onayla()), TAMAM({ silindi: false, tasimaGerekir: true, kayit: 4 })],
    "sil, ret": ["sil, kayıtsız", (d) => (d.bas(0), d.onayla()), RET],
    "taşı, ad tutmuyor": ["sil, kapalı şube", (d) => (indir(d), d.yaz("sil-ad", "Other"))],
    taşı: ["sil, kapalı şube", (d) => (indir(d), d.yaz("sil-ad", ` ${TURKCE_AD.toLocaleUpperCase("tr-TR")} `), d.bas(0)), TAMAM({ id: "cinarli" })],
    "taşı, ret": ["sil, kapalı şube", (d) => (indir(d), d.yaz("sil-ad", TURKCE_AD), d.bas(0)), RET],
    // Şubenin yöneticileri
    "yönetici davet, boş": ["davet penceresi", (d) => formu(d)],
    "yönetici davet, onay": ["yöneticiler", (d) => (dugme(d, 0), (acilan(d.s, "DavetPenceresi").props.onGonder as (n: string, e: string, dil: null) => void)("Person New", "new@ornek.com", null))],
    "var olan, seçili": ["var olan penceresi", (d) => (d.s.bul((e) => e.props.type === "radio")[0].props.onChange as () => void)()],
  };
  const YON_OLAY: Record<string, [(d: Dokunus) => void, unknown]> = {
    "yönetici davet et": [(d) => (dugme(d, 0), (acilan(d.s, "DavetPenceresi").props.onGonder as (n: string, e: string, dil: string) => void)("Person New", "new@ornek.com", "en")), { userId: 9, name: "Person New", email: "new@ornek.com", loginUrl: "https://ornek.com/giris", kind: "invite", link: "https://ornek.com/davet?t=abc", token: "abc", expiresAt: "2026-11-28T11:30:00Z", ...(dil === "en" ? { dil } : {}) }],
    "yöneticiye şube ekle": [(d) => (dugme(d, 1), (acilan(d.s, "VarOlanPenceresi").props.onSec as (u: UserRow) => void)(YON.eklenebilir[0].u)), {}],
    "erişimi kapat": [(d) => dugme(d, 2), {}],
    "şubeden çıkar, bir şube kalır": [(d) => dugme(d, 3), {}],
    "şubeden çıkar, iki şube kalır": [(d) => dugme(d, 4), {}],
    "bu şubeyle sınırla": [(d) => dugme(d, 5), {}],
  };
  for (const [ad, [ac, yanit]] of Object.entries(YON_OLAY)) {
    out[ad] = ["yöneticiler", async (d) => (ac(d), void (await d.parolayla())), TAMAM(yanit)];
    out[`${ad}, ret`] = ["yöneticiler", async (d) => (ac(d), void (await d.parolayla())), RET];
  }
  // PIN ve ad kuralları (personel penceresi, "Kaydet"e basılınca)
  const KURAL: Record<string, [string, string][]> = {
    "ad yok": [["", "4821"]], "uzun ad": [["A".repeat(41), "4821"]], "kısa PIN": [["A", "12"]], "örnek PIN": [["A", "1897"]], "tek rakam": [["A", "4444"]], "aynı PIN": [["A", "4821"], ["B", "4821"]], "barista PIN": [["A", "4821"], ["B", "5930"], ["C", "1"]],
  };
  for (const [ad, x] of Object.entries(KURAL)) out[`personel hatası, ${ad}`] = ["personel penceresi, teslim", (d) => (personel(d, ip, x), d.pencerede(1))];
  return out;
}
/** Eylem sürerken ekranda yazan ("Kaydediliyor…"): bildirimlerle birlikte okunur */
const beklerken = (d: Dokunus) => void bildirimler.push({ tur: "beklerken" as never, metin: turkceIz(d.ciz()).metin });
const indir = (d: Dokunus) => (d.s.tek((e) => adi(e) === "a" && "download" in e.props).props.onClick as () => void)();

/** Taklit pano yazmaya izin veriyor mu */
let panoyaYazilir = true;
/** Etkiler `window`'a bakar (Hızlı ekle'nin çapası): sahnede sahtesi durur */
function ortamda<T>(f: () => Promise<T>, hash = ""): Promise<T> {
  const o = sahteOrtam({ window: { location: { hash }, setTimeout: () => 0, clearTimeout: () => undefined, requestAnimationFrame: () => 0 }, navigator: { clipboard: { writeText: () => (panoyaYazilir ? Promise.resolve() : Promise.reject(new Error("izin yok"))) } } });
  delete (globalThis as { document?: unknown }).document;
  return f().finally(() => o.kaldir());
}

export async function konsolSubeOlaylari(): Promise<Record<string, (dil: Dil) => Promise<OlaySonucu>>> {
  const p = await ortamda(parcalar);
  const l = { tr: olaylariKur(p, olaylar("tr")), en: olaylariKur(p, olaylar("en")) };
  return Object.fromEntries(Object.keys(l.tr).map((ad) => [ad, (dil: Dil) => ortamda(() => l[dil][ad](dil))]));
}

/** Hızlı ekle'de oran kişinin yazımıyla: giden sayı iki dilde aynı (altın dosyada yok; çeviriyle geldi) */
export async function hizliEkleOrani(dil: Dil, yazilan: string): Promise<OlaySonucu> {
  const olay: Olay = ["hızlı ekle", (d) => (d.bas(0), d.yaz("se-ad", "Hill"), d.yaz("se-oran", yazilan), formu(d)), TAMAM({ id: "hill", kurulum: null })];
  const l = olaylariKur(await ortamda(parcalar), { oran: olay });
  return ortamda(() => l.oran(dil));
}

/** Parça adı → dilde çizimi (dokunmadan) */
export async function konsolSubeParcalari(): Promise<Record<string, (dil: Dil) => Promise<OlaySonucu>>> {
  const p = await ortamda(parcalar);
  const l = olaylariKur(p, Object.fromEntries(Object.keys(p).map((ad) => [ad, [ad, () => undefined] as Olay])));
  return Object.fromEntries(Object.entries(l).map(([ad, f]) => [ad, (dil: Dil) => ortamda(() => f(dil))]));
}
