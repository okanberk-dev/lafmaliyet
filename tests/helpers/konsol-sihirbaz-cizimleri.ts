/**
 * Yönetim konsolunun dört sihirbazı (kasayı taşı, şubeyi kapat, kasaları güncelle, AsilPOS'a geçir), kuralları ve sayfaları
 * uydurma şubelerle: her durum, pencere ve bildirim (tests/dil-konsol-sihirbaz.test.ts). Eylemler taklit.
 */

import { createRequire } from "node:module";

import type { Metadata } from "next";
import type { ComponentProps, Context, ReactElement, ReactNode } from "react";

import { DilSaglayici } from "../../src/components/dil/dil-saglayici";
import type { KasaBaglantisi } from "../../src/components/konsol-sihirbaz/kasa-tasi";
import type { GecisSubesi } from "../../src/components/konsol-sihirbaz/asilpos-gecis";
import type { KanalSurumu, KasaKurulumu } from "../../src/lib/asilpos/kasa-guncelleme";
import type { KasaDurumu } from "../../src/lib/asilpos/kasa-durumu";
import type { BranchRow } from "../../src/lib/branches";
import type { Dil } from "../../src/lib/dil";
import type { GecisGirdisi, KapatmaGirdisi, YoneticiTaslagi } from "../../src/lib/konsol-sihirbazlari";

import { sahne, turAdi } from "./kanca-sahnesi";
import { dildeCiz } from "./kullanici-cizimleri";
import { bildirimler, bildirimTaklidi, eylemTaklidi, koy, RET, TAMAM, type Dokunus, type Olay, type Parca } from "./sube-cizimleri";
import { coz } from "./sunucu-cizimi";

const require = createRequire(import.meta.url);

type Eylem = (...arg: unknown[]) => Promise<unknown>;
const EYLEMLER = "../../src/server/actions/branches";
const KASA_EYLEMLERI = "../../src/server/actions/kasa-guncelleme";
const eylemler = () => ({ ...(require(EYLEMLER) as Record<string, Eylem>), ...(require(KASA_EYLEMLERI) as Record<string, Eylem>) });

/** Sayfaların okuduğu veri (`sayfaCizimleri` her çizimden önce kurar) */
let istekDil: Dil = "tr";
let sayfaVerisi: SayfaVerisi;
/** Sayfanın şube verisini hangi dilde istediği (geçiş gününün sonuç cümleleri orada kurulur, pencere açılınca yazar) */
export const islemDilleri: Dil[] = [];

export function sihirbazTaklitleri(): void {
  koy("server-only", {});
  eylemTaklidi(EYLEMLER, ["updateBranch", "sendBranchInstall", "releaseBranchTill"]);
  eylemTaklidi(KASA_EYLEMLERI, ["kasaSimdiGuncelle", "kasaSurumuSabitle"]);
  eylemTaklidi("../../src/server/actions/asilpos", ["saveAsilposSwitchDay"]);
  bildirimTaklidi();
  // Adım değişince odak sonraki karede taşınır: çizimde kare yok
  Object.assign(globalThis, { requestAnimationFrame: () => 0, cancelAnimationFrame: () => undefined });
  Object.defineProperty(globalThis.navigator, "clipboard", { configurable: true, value: { writeText: async (x: string) => (x.includes("bozuk") ? Promise.reject(new Error("izin yok")) : undefined) } });
  koy("../../src/server/dil", {
    istekDili: async () => istekDil,
    // server/dil.ts sayfaBasligi'nin aynısı (o dosya veritabanını da yükler)
    sayfaBasligi: async (baslik: (dil: Dil) => string, alan: string) => ({ title: istekDil === "tr" ? baslik("tr") : { absolute: `${baslik(istekDil)} · ${alan}` } }),
  });
  koy("../../src/server/auth/dal", { requireYonetim: async () => ({ id: 1 }) });
  koy("../../src/server/db", { getDb: () => ({}) });
  koy("../../src/server/sube-ekleme", { subeEklemeVerisi: async () => sayfaVerisi.ekleme });
  koy("../../src/server/asilpos/kasa-guncelleme", { kasaListesi: async () => sayfaVerisi.kasalar });
  koy("../../src/server/branches", { listBranches: async () => sayfaVerisi.ekleme.rows });
  koy("../../src/server/branch-settings", {
    branchSettingsCloseError: async (_db: unknown, b: BranchRow) => sayfaVerisi.kapatmaRetleri[b.id] ?? null,
    resolveBranchSetting: async () => ({ value: { kaynak: "karma" } }),
  });
  koy("../../src/server/yonetici-hesaplari", { yoneticiHesaplariVerisi: async () => sayfaVerisi.hesap });
  koy("../../src/server/sube-islemleri", {
    subeIslemVerisi: async (id: string, _db?: unknown, _now?: Date, dil: Dil = "tr") => {
      const { switchEffects } = require("../../src/lib/asilpos/switch") as typeof import("../../src/lib/asilpos/switch");
      const problem = sayfaVerisi.anahtar[id];
      islemDilleri.push(dil);
      return { canli: id === "south", asilpos: { problem: problem ?? null }, gecis: id === "east" ? { ...GECIS, effects: switchEffects({ branchName: "East", modposNames: ["North"], stockEstimate: true, isTuru: "perakende", dil }) } : null };
    },
  });
}

// ---------------------------------------------------------------- Uydurma veri

const AN = "2026-11-24T20:30:00.000Z";
const SON_GECERLILIK = "2026-12-09T09:00:00.000Z";
const KURULU: KasaDurumu = { durum: "kurulu", sonGun: "2026-11-24", bekleyen: null, kuruldu: "2026-10-01T09:00:00.000Z", sonGunAt: AN };
const GUNSUZ: KasaDurumu = { durum: "kurulu", sonGun: null, bekleyen: null };
const ESKI_GUN: KasaDurumu = { durum: "kurulu", sonGun: "2026-05-30", bekleyen: null, kuruldu: "2026-11-01T09:00:00.000Z", sonGunAt: "2026-05-30T20:00:00.000Z" };
const BEKLIYOR: KasaDurumu = { durum: "bekliyor", sonGecerlilik: SON_GECERLILIK };
const YOK: KasaDurumu = { durum: "yok" };

const kafe = { businessType: "kafe" as const, sector: null, country: "TR", currency: "TRY", locale: "tr" as const };
const magaza = { businessType: "perakende" as const, sector: "ev_yasam" as const, country: "KE", currency: "KES", locale: "en" as const };
const sube = (x: Partial<BranchRow> & { id: string; name: string }) => ({ kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 1, openedOn: null, posRate: 0.02, features: [], deletedAt: null, ...x }) as unknown as BranchRow;

export const SUBELER: BranchRow[] = [
  // Sabit kayıt: kapatılamaz (branches.ts branchChangeError)
  sube({ id: "tuzla", name: "Tuzla", ...kafe, features: ["karaoke", "site"], posSource: "modpos" }),
  sube({ id: "south", name: "South", ...kafe, features: ["karaoke", "siparis", "site"] }),
  sube({ id: "east", name: "East", ...magaza, features: ["barkod", "stok"] }),
  sube({ id: "west", name: "West", ...kafe, features: [], active: false }),
  sube({ id: "web", name: "example.org", kind: "online", posSource: "yok" }),
];
const [, SOUTH, EAST, WEST, WEB] = SUBELER;
const HESAPLAR = [
  { role: "manager", active: true, branchId: "south" },
  { role: "manager", active: false, branchId: "south" },
  { role: "manager", active: true, branchId: "east" },
  { role: "manager", active: true, branchId: "east" },
  { role: "staff", active: true, branchId: "south" },
  ...Array.from({ length: 3 }, () => ({ role: "staff", active: true, branchId: "east" })),
];

const kasa = (n: number, x: Partial<KasaKurulumu> = {}): KasaKurulumu =>
  ({ id: `k${n}`.padEnd(22, "0"), ad: null, surum: "0.40.1", build: 100, lastSeen: null, online: true, gunAcik: null, mod: null, kod: null, sube: null, lisans: { durum: "aktif", state: "aktif", message: "" }, hedef: null, istekBekliyor: false, bekleyen: false, kipEngeli: null, guncelleme: null, sabit: null, ...x }) as KasaKurulumu;
const EN_YENI = { build: 130, version: "0.41.0" };
const SURUMLER = [
  { build: 130, surum: "0.41.0", tarih: "2026-11-20", not: null },
  { build: 120, surum: "0.40.5", tarih: null, not: null },
  { build: 100, surum: "0.40.1", tarih: "2026-10-02", not: null },
] as unknown as KanalSurumu[];
const KASALAR: { kurulum: KasaKurulumu; sube: string | null; eski: boolean }[] = [
  { kurulum: kasa(1, { ad: "Front" }), sube: "North", eski: false },
  { kurulum: kasa(2, { build: 130, surum: "0.41.0", gunAcik: true, online: false }), sube: "South", eski: false },
  { kurulum: kasa(3, { surum: null, build: 120, gunAcik: false }), sube: "East", eski: false },
  { kurulum: kasa(4, { kod: "POS7", surum: null, build: null }), sube: null, eski: false },
  { kurulum: kasa(5, { surum: "0.39.0" }), sube: "East", eski: true },
  { kurulum: kasa(6, { lisans: { durum: "bitti", state: "bitti", message: "" } as KasaKurulumu["lisans"] }), sube: "West", eski: false },
  { kurulum: kasa(7, { sabit: { build: 100, surum: "0.40.1" } as KasaKurulumu["sabit"] }), sube: "Quay", eski: false },
  { kurulum: kasa(8, { sabit: { build: 90, surum: "" } as KasaKurulumu["sabit"] }), sube: "Pier", eski: false },
  { kurulum: kasa(9), sube: null, eski: false },
];

const GECIS = { effects: ["Effect line one.", "Effect line two."], value: null as string | null, today: "2026-11-25", min: "2026-10-01", max: "2027-02-23", linked: true };
const gecisSubesi = (x: Partial<GecisSubesi> = {}): GecisSubesi => ({ id: "south", name: "South", active: true, kind: "fiziksel", posSource: "modpos", site: true, kasa: YOK, personel: "yok", email: null, canli: false, gecis: null, anahtarSorunu: null, menuKaynagi: "site", ...x });
/** AsilPOS'a geçişin bütün aşamaları */
const ASAMALAR: Record<string, GecisSubesi> = {
  "kasa yok": gecisSubesi(),
  "kurulum bekliyor": gecisSubesi({ kasa: BEKLIYOR, email: "south@ornek.com", personel: "ayarli", site: false, menuKaynagi: "karma" }),
  "kasa kurulu, gün yok": gecisSubesi({ kasa: GUNSUZ, personel: "teslim", menuKaynagi: "karma" }),
  "son gün eski kasadan": gecisSubesi({ kasa: ESKI_GUN, menuKaynagi: "panel" }),
  "deneme günü geldi": gecisSubesi({ kasa: KURULU, canli: true }),
  "program AsilPOS, anahtar yok": gecisSubesi({ kasa: KURULU, posSource: "asilpos" }),
  "geçiş günü bekliyor": gecisSubesi({ kasa: KURULU, posSource: "asilpos", gecis: GECIS }),
  "geçiş günü bekliyor, bağlantı yok": gecisSubesi({ kasa: KURULU, posSource: "asilpos", gecis: { ...GECIS, linked: false }, anahtarSorunu: "x" }),
  "geçti": gecisSubesi({ kasa: KURULU, posSource: "asilpos", gecis: { ...GECIS, value: "2026-11-10" } }),
  "geçti, bağlantı sorunu": gecisSubesi({ kasa: KURULU, posSource: "asilpos", gecis: { ...GECIS, value: "2026-11-10", linked: false }, anahtarSorunu: "x", menuKaynagi: "panel" }),
  "kapalı şube": gecisSubesi({ active: false }),
  "online kanal": gecisSubesi({ kind: "online" }),
};

// ---------------------------------------------------------------- Metin üreten kurallar

const girdi = (s: GecisSubesi): GecisGirdisi => ({ sube: s, site: s.site, kasa: s.kasa, personel: s.personel, gecisGunu: s.gecis?.value ?? null, gecisFormu: s.gecis !== null, anahtarSorunu: s.anahtarSorunu, menuKaynagi: s.menuKaynagi });
const kapat = (x: Partial<KapatmaGirdisi> & { sube: BranchRow }): KapatmaGirdisi => ({ digerleri: SUBELER.filter((b) => b.id !== x.sube.id), kasa: null, canli: false, hesaplar: [], ayarBagi: null, ...x });
const KAPATMALAR: Record<string, KapatmaGirdisi> = {
  "hepsi var": kapat({ sube: SOUTH, kasa: KURULU, canli: true, hesaplar: HESAPLAR }),
  "çok hesap, kurulum bekliyor": kapat({ sube: EAST, kasa: BEKLIYOR, hesaplar: HESAPLAR }),
  "sabit kayıt": kapat({ sube: SUBELER[0] }),
  "zaten kapalı": kapat({ sube: WEST }),
  "son açık şube": kapat({ sube: EAST, digerleri: [WEST] }),
  "online kanal": kapat({ sube: WEB }),
  "ayar bağı": kapat({ sube: EAST, ayarBagi: "Bound" }),
};
const taslak = (x: Partial<YoneticiTaslagi> = {}): YoneticiTaslagi => ({ kaynak: "yeni", ad: "", eposta: "", giris: "parola", parola: "", ...x });

/** Kuralların (src/lib/konsol-sihirbazlari.ts) döndürdüğü her cümle */
export async function sihirbazMetinleri(dil: Dil): Promise<Record<string, unknown>> {
  const k = await import("../../src/lib/konsol-sihirbazlari");
  const yonetici = {
    "yeni, boş": k.yoneticiTaslakHatalari("kisi", taslak(), {}, dil),
    "var, boş": k.yoneticiTaslakHatalari("kisi", taslak({ kaynak: "var" }), {}, dil),
    "var, aday yok": k.yoneticiTaslakHatalari("kisi", taslak({ kaynak: "var", eposta: "a@ornek.com" }), {}, dil),
    "var, pasif": k.yoneticiTaslakHatalari("kisi", taslak({ kaynak: "var", eposta: "a@ornek.com" }), { adayVar: true, adayPasif: true }, dil),
    "var, uygun": k.yoneticiTaslakHatalari("kisi", taslak({ kaynak: "var", eposta: "a@ornek.com" }), { adayVar: true }, dil),
    "parola kısa": k.yoneticiTaslakHatalari("giris", taslak({ eposta: "a@ornek.com", parola: "abc" }), {}, dil),
    "parola yaygın": k.yoneticiTaslakHatalari("giris", taslak({ eposta: "a@ornek.com", parola: "12345678" }), {}, dil),
  };
  return {
    ...Object.fromEntries(Object.entries(KAPATMALAR).map(([ad, g]) => [`kapatma, ${ad}`, k.kapatmaDurumu(g, dil)])),
    ...Object.fromEntries(Object.entries(ASAMALAR).map(([ad, s]) => [`geçiş, ${ad}`, k.gecisKontrolListesi(girdi(s), dil)])),
    ...Object.fromEntries(Object.entries({ kasalar: EN_YENI, "kasalar, kanal bilinmiyor": null }).map(([ad, y]) => [ad, k.guncellemeSatirlari(KASALAR, y, dil).map((s) => ({ ...s, kurulum: undefined }))])),
    yönetici: yonetici,
  };
}

// ---------------------------------------------------------------- Sihirbazların durumları

export async function sihirbazParcalari(): Promise<Record<string, Parca>> {
  const { AsilposGecisSihirbazi } = await import("../../src/components/konsol-sihirbaz/asilpos-gecis");
  const { KasaGuncelleSihirbazi } = await import("../../src/components/konsol-sihirbaz/kasa-guncelle");
  const { KasaTasiSihirbazi } = await import("../../src/components/konsol-sihirbaz/kasa-tasi");
  const { SubeKapatSihirbazi } = await import("../../src/components/konsol-sihirbaz/sube-kapat");
  const { guncellemeSatirlari } = await import("../../src/lib/konsol-sihirbazlari");
  const { cozHata } = await import("../../src/lib/dil/hata");
  const e = eylemler();
  const p = (bilesen: unknown, props: (dil: Dil) => object): Parca => ({ bilesen, props }) as unknown as Parca;

  const gecis = (subeler: GecisSubesi[]) => p(AsilposGecisSihirbazi, () => ({ subeler, panelSubeAdresi: "https://ornek.com/panel/subeler", updateAction: e.updateBranch, installAction: e.sendBranchInstall }));
  const guncelle = (kasalar: typeof KASALAR, ek: object = {}, enYeni: typeof EN_YENI | null = EN_YENI) =>
    p(KasaGuncelleSihirbazi, (dil) => ({ satirlar: guncellemeSatirlari(kasalar, enYeni, dil), enYeni, surumler: SURUMLER, hata: null, guncelleAction: e.kasaSimdiGuncelle, sabitleAction: e.kasaSurumuSabitle, ...ek }));
  const baglanti: Record<string, KasaBaglantisi> = { south: { online: true, lastSeen: Date.parse(AN), surum: "0.40.1" } };
  const tasi = (durum: Record<string, KasaDurumu>, ek: object = {}) =>
    p(KasaTasiSihirbazi, () => ({
      subeler: Object.keys(durum).map((id) => ({ id, name: SUBELER.find((b) => b.id === id)!.name })),
      durum,
      emails: { south: "south@ornek.com", east: null },
      serbest: {},
      baglanti,
      uzaktanHatasi: null,
      girisHesabi: "owner@ornek.com",
      releaseAction: e.releaseBranchTill,
      installAction: e.sendBranchInstall,
      ...ek,
    }));
  const kapatP = (subeler: BranchRow[], ek: object | ((dil: Dil) => object) = {}) =>
    p(SubeKapatSihirbazi, (dil) => ({ subeler, durum: { south: KURULU, east: BEKLIYOR }, canli: { south: true }, hesaplar: HESAPLAR, girisYapamayacaklar: {}, ayarBagi: {}, updateAction: e.updateBranch, ...(typeof ek === "function" ? ek(dil) : ek) }));

  return {
    ...Object.fromEntries(Object.entries(ASAMALAR).map(([ad, s]) => [`geçir, ${ad}`, gecis([s])])),
    "geçir, liste": gecis(Object.entries(ASAMALAR).map(([ad, s], i) => ({ ...s, id: `b${i}`, name: `Branch ${i}`, email: ad ? "x@ornek.com" : null }))),
    "geçir, şube yok": gecis([]),
    "güncelle, liste": guncelle(KASALAR),
    "güncelle, kanal bilinmiyor": guncelle(KASALAR, {}, null),
    "güncelle, sabit kasa yok": guncelle(KASALAR.slice(0, 3)),
    "güncelle, kasa yok": guncelle([]),
    "güncelle, ulaşılamadı": guncelle([], { hata: "Not reachable" }),
    "taşı, kurulu kasa": tasi({ south: KURULU }, { serbest: { south: { canli: true, anahtarOrtamda: true } } }),
    "taşı, kurulu, gün yok": tasi({ south: GUNSUZ }, { baglanti: { south: { online: false, lastSeen: null, surum: null } } }),
    "taşı, kurulum bekliyor": tasi({ east: BEKLIYOR }),
    "taşı, kasa yok, Uzaktan yok": tasi({ east: YOK }, { uzaktanHatasi: "Not reachable" }),
    "taşı, liste": tasi({ south: KURULU, east: YOK }),
    "taşı, şube yok": tasi({}),
    "kapat, liste": kapatP(SUBELER, (dil) => ({ ayarBagi: { web: cozHata("Bound", dil) } })),
    "kapat, açık şube yok": kapatP([WEST]),
    "kapat, yöneticisi giremez": kapatP(SUBELER, { girisYapamayacaklar: { south: ["Owner Two"], east: ["Owner Two", "Owner Three"] } }),
  };
}

// ---------------------------------------------------------------- Dokunuşlar

type El = ReactElement<Record<string, unknown>>;
const oge = (d: Dokunus, ad: string, yuklem: (e: El) => boolean = () => true) => d.s.tek((e) => turAdi(e) === ad && yuklem(e), ad).props;
/** Sihirbazın `n`'inci adımı (0'dan) */
const adim = (d: Dokunus, n: number) => (oge(d, "SihirbazCercevesi").wizard as { go: (n: number) => void }).go(n);
const sec = (d: Dokunus, name: string, id: string) => (oge(d, "SecimKartlari", (e) => e.props.name === name).onSec as (id: string) => void)(id);
const bitir = (d: Dokunus) => (oge(d, "SihirbazCercevesi").onBitir as () => void)();
/** `n`'inci onay kutusu */
const isaretle = (d: Dokunus, n: number, checked = true) => (d.s.bul((e) => turAdi(e) === "Checkbox")[n].props.onChange as (e: object) => void)({ target: { checked } });
const parolaYaz = (d: Dokunus, id: string) => d.yaz(id, "x".repeat(12));

export const KURULUM = { link: "https://ornek.com/kur?k=uydurma", expiresAt: SON_GECERLILIK, mailError: null as string | null, account: "vardi", branch: { id: "south", name: "South" }, email: "south@ornek.com", girisHesabi: "owner@ornek.com", uzaktan: { durum: "kapali" } };
/** Eylemden kişinin dilinde gelir; pencerede kalması iki dilde de tanınır (src/lib/step-up.ts isStepUpError) */
const PAROLA_HATASI: Record<Dil, string> = { tr: "Parola hatalı", en: "Wrong password" };

/** Dokunuşlar; `dil` sunucunun yanıtının dilidir (eylem kişinin dilinde konuşur) */
export function sihirbazOlaylari(dil: Dil): Record<string, Olay> {
  const adimlar = (parca: string, n: number, hazirla: (d: Dokunus) => void = () => undefined): Record<string, Olay> =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`${parca}, adım ${i + 1}`, [parca, (d) => (hazirla(d), adim(d, i))] as Olay]));
  const durdur = (d: Dokunus) => {
    d.yaz("kt-ad", "south");
    parolaYaz(d, "kt-parola");
    d.bas(0);
  };
  const guncelle = (n: number[]) => (d: Dokunus) => n.forEach((i) => isaretle(d, i));
  const sabitle = (d: Dokunus) => {
    guncelle([0, 2])(d);
    sec(d, "kg-islem", "sabitle");
    d.yaz("kg-surum", "120");
  };
  const gonder = (hazirla: (d: Dokunus) => void) => async (d: Dokunus) => {
    hazirla(d);
    adim(d, 2);
    bitir(d);
    await d.parolayla();
  };
  const kapat = (id: string, ad: string, bitsin = true) => (d: Dokunus) => {
    sec(d, "sk-sube", id);
    adim(d, 2);
    d.yaz("sk-ad", ad);
    if (bitsin) bitir(d);
  };
  return {
    ...adimlar("geçir, kasa yok", 6),
    ...adimlar("geçir, geçiş günü bekliyor", 6),
    ...adimlar("geçir, geçti", 6),
    "geçir, liste, engelli şube": ["geçir, liste", (d) => sec(d, "ag-sube", "b10")],
    "geçir, adres yazıldı": ["geçir, kasa yok", (d) => d.yaz("ag-eposta", "new@ornek.com")],
    "geçir, bağlantı gitti": ["geçir, kurulum bekliyor", (d) => d.bas(0), TAMAM(KURULUM)],
    "geçir, e-posta gitmedi": ["geçir, kurulum bekliyor", (d) => d.bas(0), TAMAM({ ...KURULUM, mailError: "Mailbox full" })],
    "geçir, bağlantı ret": ["geçir, kurulum bekliyor", (d) => d.bas(0), RET],
    "geçir, program değişti": ["geçir, deneme günü geldi", (d) => (programSor(d), d.onayla()), TAMAM({})],
    "geçir, program ret": ["geçir, deneme günü geldi", (d) => (programSor(d), d.onayla()), RET],
    "geçir, gün kaydedilmedi": ["geçir, geçiş günü bekliyor", (d) => ((oge(d, "AsilposSwitchDayForm").onDirty as (v: boolean) => void)(true), adim(d, 3))],
    ...adimlar("güncelle, liste", 3),
    ...Object.fromEntries(Object.entries(adimlar("güncelle, liste", 3, guncelle([0, 1]))).map(([ad, o]) => [`${ad}, iki kasa`, o])),
    ...Object.fromEntries(Object.entries(adimlar("güncelle, liste", 3, sabitle)).map(([ad, o]) => [`${ad}, sabitleme`, o])),
    "güncelle, güncel kasa seçildi": ["güncelle, liste", (d) => (isaretle(d, 1), adim(d, 1))],
    "güncelle, kanal bilinmiyor, adım 3": ["güncelle, kanal bilinmiyor", (d) => (isaretle(d, 0), adim(d, 2))],
    "güncelle, ortak sürüm yok": ["güncelle, sabit kasa yok", (d) => (isaretle(d, 0), sec(d, "kg-islem", "sabitle"), adim(d, 1))],
    "güncelle, istendi": ["güncelle, liste", gonder(guncelle([0, 1, 2])), TAMAM({ metin: "Done" })],
    "güncelle, bir kasa ret": ["güncelle, liste", gonder(guncelle([0])), RET],
    "güncelle, iki kasa ret": ["güncelle, liste", gonder(guncelle([0, 2])), RET],
    "güncelle, sabitlendi": ["güncelle, liste", gonder(sabitle), TAMAM({ metin: "Done" })],
    "güncelle, parola yanlış": ["güncelle, liste", gonder(guncelle([0])), { ok: false, error: PAROLA_HATASI[dil] }],
    ...adimlar("taşı, kurulu kasa", 6),
    ...adimlar("taşı, kasa yok, Uzaktan yok", 6, (d) => isaretle(d, 0)),
    "taşı, liste, şube seç": ["taşı, liste", (d) => sec(d, "kt-sube", "south")],
    "taşı, durduruldu": ["taşı, kurulu kasa", durdur, TAMAM({ id: "south" })],
    "taşı, durdurma ret": ["taşı, kurulu kasa", durdur, RET],
    "taşı, durdurma, parola yanlış": ["taşı, kurulu kasa", durdur, { ok: false, error: PAROLA_HATASI[dil] }],
    "taşı, yeni kasa bağlandı": [
      "taşı, kurulu kasa",
      async (d) => {
        durdur(d);
        await d.s.bekle();
        d.s.ciz({ durum: { south: { ...KURULU, kuruldu: "2026-11-25T06:00:00.000Z" } } } as never);
      },
      TAMAM({ id: "south" }),
    ],
    "taşı, adres bozuk": ["taşı, kurulum bekliyor", (d) => d.yaz("kt-eposta", "abc")],
    "taşı, bağlantı gitti": ["taşı, kurulu kasa", (d) => d.bas(1), TAMAM(KURULUM)],
    "taşı, bağlantı gitti, e-posta gitmedi": ["taşı, kurulu kasa", (d) => d.bas(1), TAMAM({ ...KURULUM, mailError: "Mailbox full", uzaktan: { durum: "bekliyor", ad: "ASILPOS_CLOUD_SECRET_EAST", eksik: "yok" } })],
    "taşı, bağlantı ret": ["taşı, kurulu kasa", (d) => d.bas(1), RET],
    "taşı, kurulu kasa sorusu": [
      "taşı, kurulu kasa",
      async (d) => {
        d.bas(1);
        await d.s.bekle();
        d.onayla();
      },
      // Önek sunucunun işaretidir, her dilde aynı (kasa-durumu.ts YENI_KURULUM_ONEKI)
      { ok: false, error: "Kurulu kasa: Replaces the old till." },
    ],
    ...Object.fromEntries(["tuzla", "south", "east", "web"].flatMap((id) => [0, 1, 2].map((n) => [`kapat, ${id}, adım ${n + 1}`, ["kapat, liste", (d) => (sec(d, "sk-sube", id), adim(d, n))] as Olay]))),
    ...Object.fromEntries(["south", "east"].flatMap((id) => [1, 2].map((n) => [`kapat, yöneticisi giremez, ${id}, adım ${n + 1}`, ["kapat, yöneticisi giremez", (d) => (sec(d, "sk-sube", id), adim(d, n))] as Olay]))),
    "kapat, ad tutmuyor": ["kapat, liste", kapat("south", "Sout", false)],
    "kapat, kapandı": ["kapat, liste", kapat("east", " EAST "), TAMAM({})],
    "kapat, ret": ["kapat, liste", kapat("east", "East"), RET],
  };
}

function programSor(d: Dokunus): void {
  (d.s.tek((e) => turAdi(e) === "Button" && e.props.className === "mt-3 max-sm:w-full").props.onClick as () => void)();
}

/** Gönderilen bağlantının kutusu (kasa-tasi.tsx SonucKutusu): "kopyala"nın bildirimleri */
export async function kopyalamaBildirimleri(dil: Dil): Promise<unknown> {
  const { bilesen, props } = (await sihirbazParcalari())["taşı, kurulu kasa"];
  const saglayici = sahne(DilSaglayici, { dil, children: null } as ComponentProps<typeof DilSaglayici>).agac as El;
  const baglam = new Map([[saglayici.type as unknown as Context<unknown>, saglayici.props.value]]);
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  baglam.set(AppRouterContext as unknown as Context<unknown>, { refresh() {} });
  const out: unknown[] = [];
  for (const link of [KURULUM.link, "https://ornek.com/bozuk"]) {
    const ana = sahne(bilesen as unknown as (p: object) => ReactNode, { ...props(dil), installAction: async () => ({ ok: true, data: { ...KURULUM, link } }) }, { baglam });
    (ana.bul((e) => turAdi(e) === "Button")[1].props.onClick as () => void)();
    await ana.bekle();
    const kutu = ana.tek((e) => turAdi(e) === "SonucKutusu");
    const ic = sahne(kutu.type as unknown as (p: object) => ReactNode, kutu.props, { baglam });
    bildirimler.length = 0;
    (ic.tek((e) => turAdi(e) === "Button").props.onClick as () => void)();
    await new Promise((r) => setImmediate(r));
    out.push([...bildirimler]);
    ic.kaldir();
    ana.kaldir();
  }
  return out;
}

// ---------------------------------------------------------------- Sayfalar

interface SayfaVerisi {
  ekleme: { rows: BranchRow[]; emails: Record<string, string | null>; durum: Record<string, KasaDurumu>; personel: Record<string, string>; serbest: Record<string, { canli: boolean; anahtarOrtamda: boolean }>; girisHesabi: string };
  kasalar: { ok: true; liste: { kurulumlar: KasaKurulumu[]; enYeni: typeof EN_YENI; surumler: KanalSurumu[] } } | { ok: false; error: string };
  kapatmaRetleri: Record<string, string>;
  hesap: { adaylar: { role: string; active: boolean; branchId: string | null }[]; yoneticiler: unknown[] };
  anahtar: Record<string, "missing" | "short" | "same_as_site" | "same_as_other_branch">;
}
const EKLEME: SayfaVerisi["ekleme"] = {
  rows: SUBELER,
  emails: { south: "south@ornek.com" },
  durum: { tuzla: YOK, south: KURULU, east: KURULU },
  personel: { south: "teslim" },
  serbest: { south: { canli: true, anahtarOrtamda: true } },
  girisHesabi: "owner@ornek.com",
};

const SAYFALAR = {
  "asilpos-gecis": () => import("../../src/app/yonetim/(konsol)/sihirbaz/asilpos-gecis/page"),
  "kasa-guncelle": () => import("../../src/app/yonetim/(konsol)/sihirbaz/kasa-guncelle/page"),
  "kasa-tasi": () => import("../../src/app/yonetim/(konsol)/sihirbaz/kasa-tasi/page"),
  "sube-kapat": () => import("../../src/app/yonetim/(konsol)/sihirbaz/sube-kapat/page"),
};

/** Sayfanın döndürdüğü ilk öğe (önceden çizilen iskelet): Suspense, altlığı ve içindeki kök */
export async function sayfaIskeletleri(): Promise<Record<string, ReactElement<{ fallback: ReactNode; children: ReactNode }>>> {
  const out: Record<string, ReactElement<{ fallback: ReactNode; children: ReactNode }>> = {};
  for (const [ad, yukle] of Object.entries(SAYFALAR)) out[ad] = (await yukle()).default() as (typeof out)[string];
  return out;
}

/** Sayfa adı → dilde çizimi ve sekme adı. Çevresi hep Türkçe: dili sayfanın kendisi verir (DilKoku) */
export async function sayfaCizimleri(): Promise<Record<string, (dil: Dil) => Promise<{ html: string; baslik: unknown }>>> {
  const { asilposAyarHata } = await import("../../src/lib/asilpos/ayar-hata-metin");
  const { hataKaydet } = await import("../../src/lib/dil/hata");
  const liste: SayfaVerisi["kasalar"] = {
    ok: true,
    liste: { kurulumlar: KASALAR.map((k, i) => ({ ...k.kurulum, sube: ["south", "south", "east", null, "east"][i] ?? null })), enYeni: EN_YENI, surumler: SURUMLER },
  };
  const veri: SayfaVerisi = {
    ekleme: EKLEME,
    kasalar: liste,
    kapatmaRetleri: { east: hataKaydet({ tr: "Bu şube kapatılamaz: ayarı başka şubede", en: "This branch can’t be closed: another branch uses its settings" }) },
    hesap: { adaylar: HESAPLAR, yoneticiler: [] },
    anahtar: { east: "short", south: "missing" },
  };
  const ulasilamadi: SayfaVerisi = { ...veri, kasalar: { ok: false, error: asilposAyarHata.tr.kasa.yanitYok } };
  // Uzaktan'ın kendi (Türkçe) hata metni: İngilizcesi yok, yerine panelin cümlesi yazar (kasaUcuIletisi)
  const bilinmeyen: SayfaVerisi = { ...veri, kasalar: { ok: false, error: "Uzaktan şu an bakımda" } };
  // Tek açık fiziksel şube seçili gelir: öbür adımların sözleri de çizilir
  const tek = (v: SayfaVerisi): SayfaVerisi => ({ ...v, ekleme: { ...v.ekleme, rows: [EAST, WEB] } });
  const ciz = (ad: keyof typeof SAYFALAR, v: SayfaVerisi) => async (dil: Dil) => {
    istekDil = dil;
    sayfaVerisi = v;
    const m = (await SAYFALAR[ad]()) as { default: () => ReactNode; metadata?: Metadata; generateMetadata?: () => Promise<Metadata> };
    const baslik = (m.metadata ?? (await m.generateMetadata!())).title;
    return { html: dildeCiz("tr", (await coz(m.default())) as ReactNode, { yol: "/yonetim" }), baslik };
  };
  return {
    "asilpos-gecis": ciz("asilpos-gecis", veri),
    "asilpos-gecis, tek şube": ciz("asilpos-gecis", tek(veri)),
    "kasa-guncelle": ciz("kasa-guncelle", veri),
    "kasa-guncelle, ulaşılamadı": ciz("kasa-guncelle", ulasilamadi),
    "kasa-guncelle, bilinmeyen hata": ciz("kasa-guncelle", bilinmeyen),
    "kasa-tasi": ciz("kasa-tasi", veri),
    "kasa-tasi, ulaşılamadı": ciz("kasa-tasi", tek(ulasilamadi)),
    "kasa-tasi, bilinmeyen hata": ciz("kasa-tasi", tek(bilinmeyen)),
    "sube-kapat": ciz("sube-kapat", veri),
  };
}
