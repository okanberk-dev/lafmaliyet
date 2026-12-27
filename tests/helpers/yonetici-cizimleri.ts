/**
 * Yönetim konsolu › Yöneticiler ve Yönetici ekle sihirbazının bütün parçaları uydurma hesaplarla, çizilmiş ve dokunulmuş
 * (tests/dil-konsol-yonetici.test.ts). Eylemler ve bildirim balonu taklit: ne gönderildiği ve ne dendiği okunur; hazır
 * parola sabit.
 */

import { createRequire } from "node:module";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ComponentProps, type Context, type ReactElement, type ReactNode } from "react";

import type { UserRow } from "../../src/app/panel/kullanicilar/users-client";
import { DilSaglayici } from "../../src/components/dil/dil-saglayici";
import type { YoneticiAdayi } from "../../src/components/konsol-sihirbaz/yonetici-ekle";
import type { Dil } from "../../src/lib/dil";
import type { HesapKapsami, KapsamSecimi, KapsamTaslagi, KutukSatiri } from "../../src/lib/yonetici-kapsami";

import { sahne, turAdi, type Sahne } from "./kanca-sahnesi";
import { dildeCiz } from "./kullanici-cizimleri";
import { coz } from "./sunucu-cizimi";

const require = createRequire(import.meta.url);
type Yanit = { ok: true; data: unknown } | { ok: false; error: string };

/** Eylemlere giden değerler ve ekrana çıkan bildirimler */
export const gonderilen: { ad: string; arg: unknown[] }[] = [];
export const bildirimler: { tur: string; metin: string; aciklama?: string }[] = [];
let yanit: (ad: string) => Yanit = () => ({ ok: true, data: {} });
/** Hazır parolanın sırası: her olay baştan başlar, parola hep aynı */
let sira = 0;

function koy(yol: string, exports: unknown): void {
  const p = require.resolve(yol);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
}

/** Sayfaların okuduğu kişinin dili */
let sayfaninDili: Dil = "tr";

export function yoneticiEylemleriniTaklitEt(): void {
  const taklit = (yol: string, adlar: readonly string[]) =>
    koy(yol, Object.fromEntries(adlar.map((ad) => [ad, async (...arg: unknown[]) => (gonderilen.push({ ad, arg }), yanit(ad))])));
  koy("server-only", {});
  taklit("../../src/server/actions/dil", ["kisiDiliniKaydet"]);
  taklit("../../src/server/actions/invites", ["createAccessLink", "emailAccess"]);
  taklit("../../src/server/actions/settings", ["createUser", "deleteUser", "resetUserTwoFactor", "saveUser", "setUserActive", "signOutUserEverywhere", "unlockUser"]);
  taklit("../../src/server/actions/yonetici-kapsami", ["yoneticiKapsaminiKaydet"]);
  taklit("../../src/server/actions/yonetim-hesap", ["konsolIkiAdimBaslat", "konsolIkiAdimOnayla", "konsolIkiAdimVazgec", "konsolIkiAdimKapat", "konsolKurtarmaKodlari", "konsolParolaDegistir", "konsolParolaKodlariniOlustur"]);
  taklit("../../src/server/actions/auth", ["changePasswordAction", "updateProfile", "beginTotpSetup", "confirmTotpSetup", "cancelTotpSetup", "disableTotp", "regenerateRecoveryCodes"]);
  const bildir = (tur: string) => (metin: string, ek?: { description?: string }) => void bildirimler.push({ tur, metin, ...(ek?.description ? { aciklama: ek.description } : {}) });
  koy("sonner", { toast: { success: bildir("success"), error: bildir("error"), warning: bildir("warning") }, Toaster: () => null });
  koy("../../src/server/auth/dal", { requireYonetim: async () => ({ id: 1, email: "person1@ornek.com" }) });
  koy("../../src/server/yonetici-hesaplari", {
    yoneticiHesaplariVerisi: async () => ({ ...PROPS, ingilizceSubeler: ["d"], benim: { ikiAdim: true, kalanKod: 8, parolaKodu: 3 }, emailFromSet: false }),
  });
  const { ekliBaslik } = require("../../src/server/dil") as typeof import("../../src/server/dil");
  koy("../../src/server/dil", {
    istekDili: async () => sayfaninDili,
    sayfaBasligi: async (baslik: (dil: Dil) => string, alan: "panel" | "konsol") => ({ title: ekliBaslik(baslik(sayfaninDili), sayfaninDili, alan) }),
  });
  // Sihirbaz adım değişince başlığa odaklanır (tarayıcı yok)
  Object.assign(globalThis, { requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
  Object.defineProperty(globalThis.crypto, "getRandomValues", { configurable: true, value: (b: Uint8Array) => b.fill((sira = (sira + 7) % 200)) });
}

// ---------------------------------------------------------------- Uydurma veri

const sube = (id: string, name: string, x: Partial<KutukSatiri> = {}) => ({ id, name, kind: "fiziksel", active: true, sortOrder: 0, currency: "TRY", deletedAt: null, ...x }) as unknown as KutukSatiri;
/** İki açık ve bir kapalı Türk lirası şubesi, iki yurt dışı şube */
export const KAPSAM_SUBELERI: KutukSatiri[] = [
  sube("a", "North", { sortOrder: 1 }),
  sube("b", "South", { sortOrder: 2 }),
  sube("c", "West", { sortOrder: 3, active: false }),
  sube("d", "Abroad", { sortOrder: 4, currency: "KES" } as Partial<KutukSatiri>),
  sube("e", "Overseas", { sortOrder: 5, currency: "KES" } as Partial<KutukSatiri>),
];
const kapsam = (...idler: string[]): HesapKapsami => ({ tur: "secili", subeler: KAPSAM_SUBELERI.filter((b) => idler.includes(b.id)).map(({ id, name, active }) => ({ id, name, active })) });

const hesap = (id: number, x: Partial<UserRow>): UserRow => ({
  id, name: `Person ${id}`, email: `person${id}@ornek.com`, role: "admin", branchId: null, active: true, lastLoginAt: "25.11.2026 09:30", twoFactor: false, locked: null, invite: "none", liveLink: null, dil: null, kapsam: { tur: "tum" }, ...x,
});
export const YONETICILER: UserRow[] = [
  hesap(1, { anaAdmin: true, twoFactor: true, kapsam: null }),
  hesap(2, { kapsam: kapsam("a", "b") }),
  hesap(3, { invite: "pending", lastLoginAt: null, liveLink: { kind: "invite", until: "28.11.2026 14:30" } }),
  hesap(4, { twoFactor: true, kapsam: kapsam("a"), liveLink: { kind: "reset", until: "26.11.2026 14:30" } }),
  hesap(5, { invite: "expired", lastLoginAt: null, kapsam: kapsam("d") }),
  hesap(6, { locked: "account", lastLoginAt: null }),
  hesap(7, { locked: "device", twoFactor: true, kapsam: kapsam("a", "b", "c", "d", "e") }),
  hesap(8, { active: false, kapsam: kapsam("c") }),
];
const aday = (id: number, x: Partial<YoneticiAdayi> = {}): YoneticiAdayi => ({ id, name: `Person ${id}`, email: `person${id}@ornek.com`, role: "manager", active: true, branchId: "a", locale: null, ...x });
export const ADAYLAR: YoneticiAdayi[] = [aday(21), aday(22, { role: "staff", branchId: null, locale: "en" }), aday(23, { active: false }), aday(24, { role: "staff", branchId: "zz", active: false })];

const PROPS = {
  meId: 1,
  yoneticiler: YONETICILER,
  adaylar: ADAYLAR,
  subeler: KAPSAM_SUBELERI.map(({ id, name }) => ({ id, name })),
  kapsamSubeleri: KAPSAM_SUBELERI,
  bekleyenBaglantilar: { a: 1, d: 2 },
  asilAdres: "ortam" as const,
  emailConfigured: true,
  twoFactorRequired: false,
  hesabim: "https://ornek.com/panel/hesap",
};

// ---------------------------------------------------------------- Sahne

type El = ReactElement<Record<string, unknown>>;
type Bilesen = (props: never) => ReactNode;
const YONLENDIRICI = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} };
/** Bileşenin bağlamları: dil (dil-saglayici.tsx dışarı vermez: sağlayıcının çizdiği öğenin türü ve değeri) ve yönlendirici */
function baglamlar(dil: Dil): Map<Context<unknown>, unknown> {
  const el = sahne(DilSaglayici, { dil, children: null } as ComponentProps<typeof DilSaglayici>).agac as El;
  return new Map([
    [el.type as unknown as Context<unknown>, el.props.value],
    [AppRouterContext as Context<unknown>, YONLENDIRICI],
  ]);
}

export interface Oyun {
  s: Sahne<object>;
  dil: Dil;
  /** Adı verilen tek alt bileşenin prop'ları */
  oge(ad: string): Record<string, unknown>;
  /** Alana yazar (kimliğiyle) */
  yaz(id: string, deger: string): void;
  /** `form` öğesini gönderir */
  gonder(): void;
  /** Alt bileşeni kendi sahnesinde açar */
  ac(ad: string): Oyun;
  /** Açık parola penceresini onaylar */
  onayla(): Promise<string | null>;
  ciz(): string;
}

export function oyna(bilesen: Bilesen, props: object, dil: Dil): Oyun {
  const s = sahne(bilesen as (p: object) => ReactNode, props, { baglam: baglamlar(dil) });
  const o: Oyun = {
    s,
    dil,
    oge: (ad) => s.tek((e) => turAdi(e) === ad, ad).props,
    yaz: (id, value) => void (s.tek((e) => e.props.id === id && typeof e.props.onChange === "function", id).props.onChange as (e: object) => void)({ target: { value } }),
    gonder: () => void (s.tek((e) => turAdi(e) === "form", "form").props.onSubmit as (e: object) => void)({ preventDefault() {} }),
    ac: (ad) => {
      const el = s.tek((e) => turAdi(e) === ad, ad);
      return oyna(el.type as Bilesen, el.props, dil);
    },
    onayla: async () => {
      const r = (o.oge("ConfirmPasswordDialog").onConfirm as (p: string) => Promise<string | null>)("parola");
      const x = await r;
      await s.bekle();
      return x;
    },
    ciz: () => dildeCiz(dil, s.agac, { yol: "/yonetim/yoneticiler" }),
  };
  return o;
}

/** Parça ya da olay adı → dilde koşusu: çizim, gönderilen değer, bildirim */
export interface Sonuc {
  html: string;
  gonderilen: typeof gonderilen;
  bildirimler: typeof bildirimler;
  /** Parola penceresinde kalan hata */
  hata?: string | null;
}
type Olay = (dil: Dil) => Promise<Sonuc>;

const TUM: KapsamSecimi = { tur: "tum" };
const secili = (...subeler: string[]): KapsamSecimi => ({ tur: "secili", subeler });
const taslak = (...subeler: string[]): KapsamTaslagi => ({ tur: "secili", subeler });
const BASARILI: Record<string, unknown> = {
  createAccessLink: { kind: "reset", userId: 2, name: "Person 2", email: "person2@ornek.com", loginUrl: "https://ornek.com/giris", link: "https://ornek.com/davet?t=abc", token: "abc", expiresAt: "2026-10-23T11:30:00Z" },
  createUser: { kind: "password", userId: 31, name: "Person 31", email: "person31@ornek.com", loginUrl: "https://ornek.com/giris", handle: "x" },
  konsolParolaKodlariniOlustur: { codes: ["abcde-fghjk", "mnpqr-stuvw"] },
  saveUser: {},
};

function olay(yap: (dil: Dil) => Promise<{ html: string; hata?: string | null }>, cevap: Yanit | null = null): Olay {
  return async (dil) => {
    gonderilen.length = 0;
    bildirimler.length = 0;
    sira = 0;
    yanit = (ad) => cevap ?? { ok: true, data: BASARILI[ad] ?? {} };
    const r = await yap(dil);
    return { ...r, gonderilen: structuredClone(gonderilen), bildirimler: structuredClone(bildirimler) };
  };
}

/** Parça adı → dilde koşusu */
export async function yoneticiOlaylari(): Promise<Record<string, Olay>> {
  const y = await import("../../src/app/yonetim/(konsol)/yoneticiler/yoneticiler-client");
  const p = await import("../../src/app/yonetim/(konsol)/yoneticiler/parola-kartlari");
  const { IkiAdimKarti } = await import("../../src/app/yonetim/(konsol)/yoneticiler/iki-adim-karti");
  const { EpostaKarti } = await import("../../src/app/yonetim/(konsol)/yoneticiler/eposta-karti");
  const { KapsamAlani } = await import("../../src/components/yonetici-kapsami/kapsam-alani");
  const { KapsamRozetleri } = await import("../../src/components/yonetici-kapsami/rozetler");
  const { YoneticiEkleSihirbazi } = await import("../../src/components/konsol-sihirbaz/yonetici-ekle");
  const { ASIL_EPOSTA_SABIT } = await import("../../src/lib/asil-yonetici");
  const { cozHata } = await import("../../src/lib/dil/hata");

  const out: Record<string, Olay> = {};
  const ciz = (ad: string, bilesen: Bilesen, props: object | ((dil: Dil) => object)) => {
    out[ad] = olay(async (dil) => ({ html: dildeCiz(dil, createElement(bilesen as (p: object) => ReactNode, typeof props === "function" ? props(dil) : props)) }));
  };
  const oyun = (ad: string, bilesen: Bilesen, props: object, yap: (o: Oyun) => Oyun | void | Promise<Oyun | void>, cevap: Yanit | null = null) => {
    out[ad] = olay(async (dil) => {
      const o = oyna(bilesen, props, dil);
      const son = (await yap(o)) ?? o;
      await son.s.bekle();
      return { html: son.ciz() };
    }, cevap);
  };
  const liste = y.Yoneticiler as unknown as Bilesen;

  ciz("liste", liste, PROPS);
  ciz("liste, varsayılan adres", liste, { ...PROPS, asilAdres: "varsayilan" });
  ciz("liste, boş", liste, { ...PROPS, yoneticiler: [] });

  /** Açık pencerelerin adları */
  const aciklar = (o: Oyun) => o.s.bul((e) => /^(YoneticiPenceresi|KapsamPenceresi|YoneticiEkle|YoneticilikVer|AccessSheet|ConfirmPasswordDialog)$/.test(turAdi(e))).map(turAdi).join(" ");
  // Bir yöneticinin penceresi, her hesapta ve seçilen role göre
  const islemler = (o: Oyun, id: number) => (o.s.bul((e) => turAdi(e) === "Button" && String(e.props["aria-label"] ?? "").startsWith(`Person ${id}:`))[0].props.onClick as () => void)();
  const pencere = (o: Oyun, id: number) => (islemler(o, id), o.ac("YoneticiPenceresi"));
  for (const u of YONETICILER.slice(1)) oyun(`pencere ${u.id}`, liste, PROPS, (o) => pencere(o, u.id));
  oyun("pencere, asıl yönetici", liste, { ...PROPS, meId: 99 }, (o) => pencere(o, 1));
  for (const rol of ["manager", "staff"])
    oyun(`pencere, yeni rol ${rol}`, liste, PROPS, (o) => {
      const d = pencere(o, 2);
      d.yaz("yk-rol", rol);
      return d;
    });
  const formGonder = (d: Oyun, n: number) => void (d.s.bul((e) => turAdi(e) === "form")[n].props.onSubmit as (e: object) => void)({ preventDefault() {} });
  oyun("pencere, müdürün şubesi yok", liste, PROPS, (o) => {
    const d = pencere(o, 2);
    d.yaz("yk-rol", "manager");
    formGonder(d, 1);
    return d;
  });
  for (const [ad, deger] of [["yk-ad", " "], ["yk-eposta", "yanlis"]] as const)
    oyun(`pencere, hatalı ${ad}`, liste, PROPS, (o) => {
      const d = pencere(o, 2);
      d.yaz(ad, deger);
      formGonder(d, 0);
      return d;
    });
  for (const [ad, cevap] of [["ad değişti", null], ["ad değişti, notla", { ok: true, data: { notice: "Notice" } }], ["ad değişti, ret", { ok: false, error: "Refused" }]] as const)
    out[ad] = olay(async (dil) => {
      const o = oyna(liste, PROPS, dil);
      islemler(o, 2);
      (o.oge("YoneticiPenceresi").onDuzenle as (q: object) => void)({ u: YONETICILER[1], name: "New Name", email: YONETICILER[1].email });
      await o.s.bekle();
      return { html: aciklar(o) };
    }, cevap);

  // Parola isteyen işler: pencerenin sözü ve sonucu
  const [, u2, u3, u4, , , , u8] = YONETICILER;
  const ekle = { tur: "ekle", name: "Person 31", email: "person31@ornek.com", password: "hT7a-Ln3e-R4dy", active: true };
  const sorular: Record<string, object> = {
    "pasif yap": { tur: "erisim", u: u2, active: false },
    "aktif yap": { tur: "erisim", u: u8, active: true },
    "davetli, aktif yap": { tur: "erisim", u: { ...u3, active: false }, active: true },
    bağlantı: { tur: "baglanti", u: u2 },
    "bağlantı, davetli": { tur: "baglanti", u: u3 },
    "bağlantı, geçerlisi var": { tur: "baglanti", u: u4 },
    "iki adımlı": { tur: "ikiAdim", u: u4 },
    sil: { tur: "sil", u: u2 },
    kilit: { tur: "kilit", u: u2 },
    çıkış: { tur: "cikis", u: u2 },
    "al, müdür": { tur: "al", u: u2, role: "manager", branchId: "a" },
    "al, personel": { tur: "al", u: u2, role: "staff", branchId: null },
    "düzenle, e-posta": { tur: "duzenle", u: u2, name: "Person 2", email: "new@ornek.com" },
    "ekle, parola, bütün şubeler": { ...ekle, mode: "password", kapsam: TUM },
    "ekle, davet, tek şube": { ...ekle, mode: "invite", kapsam: secili("a") },
    "ver, bütün şubeler": { tur: "ver", a: ADAYLAR[0], kapsam: TUM },
    "ver, üç şube": { tur: "ver", a: ADAYLAR[1], kapsam: secili("a", "b", "c") },
    "şubeler, hepsi": { tur: "kapsam", u: u2, kapsam: TUM, once: secili("a", "b") },
    "şubeler, dar": { tur: "kapsam", u: u2, kapsam: secili("b"), once: secili("a", "b") },
    "şubeler, geniş": { tur: "kapsam", u: u4, kapsam: secili("a", "b"), once: secili("a") },
  };
  const RET: Yanit = { ok: false, error: "Refused" };
  for (const [ad, soru] of Object.entries(sorular)) {
    const sor = (o: Oyun) => {
      (o.s.tek((e) => turAdi(e) === "Button" && e.props.className === "max-sm:flex-1" && e.props.variant === undefined, "ekle düğmesi").props.onClick as () => void)();
      (o.oge("YoneticiEkle").onSoru as (q: object) => void)(soru);
    };
    out[`soru, ${ad}`] = olay(async (dil) => {
      const o = oyna(liste, PROPS, dil);
      sor(o);
      const { title, description, confirmLabel, danger } = o.oge("ConfirmPasswordDialog");
      return { html: JSON.stringify({ title, description, confirmLabel, danger }) };
    });
    out[`soru, ${ad}, onaylandı`] = olay(async (dil) => {
      const o = oyna(liste, PROPS, dil);
      sor(o);
      const hata = await o.onayla();
      const giris = o.s.bul((e) => turAdi(e) === "AccessSheet")[0]?.props.info;
      return { html: `${aciklar(o)} ${giris ? JSON.stringify(giris) : ""}`, hata };
    });
    out[`soru, ${ad}, ret`] = olay(async (dil) => {
      const o = oyna(liste, PROPS, dil);
      sor(o);
      return { hata: await o.onayla(), html: "" };
    }, RET);
  }
  for (const [ad, hata] of [["parola hatalı", "Parola hatalı"], ["parola boş", "Bu işlem için kendi parolanızı girin"]] as const)
    out[`soru, ${ad}`] = async (dil) =>
      olay(async () => {
        const o = oyna(liste, PROPS, dil);
        (o.s.tek((e) => turAdi(e) === "Button" && e.props.className === "max-sm:flex-1" && e.props.variant === undefined).props.onClick as () => void)();
        (o.oge("YoneticiEkle").onSoru as (q: object) => void)(sorular.sil);
        const kalan = await o.onayla();
        return { hata: kalan, html: aciklar(o) };
      }, { ok: false, error: cozHata(hata, dil) })(dil);

  // Şubeleri değiştir, Yönetici ekle, Yöneticilik ver
  const kapsamPenceresi = (o: Oyun, id: number) => {
    islemler(o, id);
    (o.oge("YoneticiPenceresi").onKapsam as () => void)();
    return o.ac("KapsamPenceresi");
  };
  oyun("şubeleri değiştir", liste, PROPS, (o) => kapsamPenceresi(o, 2));
  oyun("şubeleri değiştir, bütün şubeler", liste, PROPS, (o) => kapsamPenceresi(o, 6));
  const ac = (o: Oyun, n: 0 | 1) => {
    (o.s.bul((e) => turAdi(e) === "Button" && e.props.className === "max-sm:flex-1")[n].props.onClick as () => void)();
    return o.ac(n ? "YoneticilikVer" : "YoneticiEkle");
  };
  oyun("ekle", liste, PROPS, (o) => ac(o, 0));
  oyun("ekle, davet", liste, PROPS, (o) => {
    const d = ac(o, 0);
    (d.s.tek((e) => typeof e.props.onChange === "function" && Array.isArray(e.props.options)).props.onChange as (v: string) => void)("invite");
    return d;
  });
  for (const [ad, parola] of [["kısa parola", "abc"], ["kolay parola", "12345678"], ["parolada e-posta", "person31@ornek.com"]] as const)
    oyun(`ekle, eksik alanlar, ${ad}`, liste, PROPS, (o) => {
      const d = ac(o, 0);
      (d.oge("PasswordField").onChange as (v: string) => void)(parola);
      if (ad === "parolada e-posta") d.yaz("ye-eposta", parola);
      d.gonder();
      return d;
    });
  oyun("ekle, kapatma sorusu", liste, PROPS, (o) => {
    const d = ac(o, 0);
    d.yaz("ye-ad", "Person 31");
    (d.oge("Dialog").onClose as () => void)();
    return d;
  });
  oyun("ver", liste, PROPS, (o) => ac(o, 1));
  for (const [ad, eposta] of [["müdür", ADAYLAR[0].email], ["pasif", ADAYLAR[2].email], ["zaten", YONETICILER[1].email], ["yok", "nobody@ornek.com"], ["yarım", "nob"]] as const)
    oyun(`ver, ${ad}`, liste, PROPS, (o) => {
      const d = ac(o, 1);
      d.yaz("yv-eposta", eposta);
      return d;
    });

  // Gördüğü şubeler
  for (const [ad, deger] of Object.entries({
    boş: { tur: "", subeler: [] },
    "bütün şubeler": { tur: "tum", subeler: [] },
    "seçilmedi": taslak(),
    "Türk lirası şubelerinin hepsi": taslak("a", "b", "c"),
    "bir şube": taslak("a"),
    "yalnız kapalı şube": taslak("c"),
    "yurt dışı ve başkası": taslak("a", "d"),
    "yalnız yurt dışı": taslak("d"),
    "olmayan şube": taslak("zz"),
  }))
    ciz(`gördüğü şubeler, ${ad}`, KapsamAlani as unknown as Bilesen, { deger, subeler: KAPSAM_SUBELERI, onDegis: () => {} });
  ciz("gördüğü şubeler, yalnız yurt dışı şubeler var", KapsamAlani as unknown as Bilesen, { deger: taslak("d"), subeler: KAPSAM_SUBELERI.slice(3), onDegis: () => {} });
  for (const u of YONETICILER) {
    ciz(`rozetler ${u.id}`, KapsamRozetleri as unknown as Bilesen, (dil) => ({ kapsam: u.kapsam, dil }));
    ciz(`durum ${u.id}`, y.Durum as unknown as Bilesen, { u });
  }

  // Asıl yöneticinin kendi hesabı ve e-posta gönderimi
  const hesabim = PROPS.hesabim;
  ciz("hesabınız", p.HesabinizKarti as unknown as Bilesen, (dil) => ({ email: "person1@ornek.com", epostaKilidi: cozHata(ASIL_EPOSTA_SABIT, dil), hesabim }));
  for (const kalan of [0, 1, 2, 5]) {
    ciz(`parola kodları ${kalan}`, p.ParolaKodlariKarti as unknown as Bilesen, { kalan, email: "person1@ornek.com" });
    out[`parola kodları ${kalan}, soru`] = olay(async (dil) => {
      const o = oyna(p.ParolaKodlariKarti as unknown as Bilesen, { kalan, email: "person1@ornek.com" }, dil);
      (o.s.tek((e) => turAdi(e) === "Button").props.onClick as () => void)();
      const soru = o.ciz();
      const hata = await o.onayla();
      const { text, filename } = o.oge("RecoveryCodesDialog");
      return { html: `${soru}${o.ciz()}<pre>${text as string}</pre><i>${filename as string}</i>`, hata };
    });
  }
  for (const acik of [true, false]) for (const kalanKod of [1, 8]) ciz(`iki adımlı ${acik} ${kalanKod}`, IkiAdimKarti as unknown as Bilesen, { acik, kalanKod, hesabim });
  for (const anahtar of [true, false]) for (const gonderen of [true, false]) ciz(`e-posta ${anahtar} ${gonderen}`, EpostaKarti as unknown as Bilesen, (dil) => ({ anahtar, gonderen, dil }));

  // Yönetici ekle sihirbazı
  const SIHIRBAZ = {
    adaylar: ADAYLAR,
    kapsamSubeleri: KAPSAM_SUBELERI,
    ingilizceSubeler: ["d"],
    subeAdi: Object.fromEntries(KAPSAM_SUBELERI.map((b) => [b.id, b.name])),
    emailConfigured: false,
    ikiAdimZorunlu: false,
    kullanicilarAdresi: "https://ornek.com/panel/kullanicilar",
  };
  const eylem = (ad: string) => async (...arg: unknown[]) => (gonderilen.push({ ad, arg }), yanit(ad));
  const sihirbaz = YoneticiEkleSihirbazi as unknown as Bilesen;
  const sec = (o: Oyun, name: string, id: string) => (o.s.tek((e) => turAdi(e) === "SecimKartlari" && e.props.name === name, name).props.onSec as (v: string) => void)(id);
  const gor = (o: Oyun, d: KapsamTaslagi) => (o.oge("KapsamAlani").onDegis as (v: KapsamTaslagi) => void)(d);
  const ileri = (o: Oyun, n: number) => {
    for (let i = 0; i < n; i++) (o.oge("SihirbazCercevesi").onIleri as () => void)();
  };
  const sihirbazda = (ad: string, yap: (o: Oyun) => Oyun | void | Promise<Oyun | void>, ek: object = {}, cevap: Yanit | null = null) =>
    oyun(`sihirbaz, ${ad}`, sihirbaz, { ...SIHIRBAZ, createAction: eylem("createUser"), saveAction: eylem("saveUser"), ...ek }, yap, cevap);
  sihirbazda("ilk", () => {});
  sihirbazda("aday yok", () => {}, { adaylar: [], emailConfigured: true, ikiAdimZorunlu: true });
  const yeni = (o: Oyun) => (o.yaz("ye-ad", "Person 31"), o.yaz("ye-eposta", "Person31@ornek.com"));
  for (const [ad, eposta] of [["yanlış e-posta", "yanlis"], ["hesabı yok", "nobody@ornek.com"], ["pasif", ADAYLAR[2].email], ["müdür", ADAYLAR[0].email], ["personel", ADAYLAR[1].email], ["olmayan şubenin personeli", ADAYLAR[3].email]] as const)
    sihirbazda(`var olan, ${ad}`, (o) => (sec(o, "ye-kaynak", "var"), o.yaz("ye-eposta", eposta), ileri(o, 3)));
  for (const [ad, d] of Object.entries({ "bütün şubeler": { tur: "tum", subeler: [] } as KapsamTaslagi, "bir şube": taslak("a"), "iki şube": taslak("a", "b"), "İngilizce şube": taslak("d") }))
    for (const kisi of ["yeni", "var"] as const)
      for (const son of ["özet", "soru", "bitti", "ret"] as const) {
        const bagla = (o: Oyun) => {
          if (kisi === "yeni") yeni(o);
          else (sec(o, "ye-kaynak", "var"), o.yaz("ye-eposta", ADAYLAR[0].email));
          gor(o, d);
          ileri(o, 3);
        };
        sihirbazda(
          `${kisi}, ${ad}, ${son}`,
          async (o) => {
            bagla(o);
            if (son === "özet") return;
            (o.oge("SihirbazCercevesi").onBitir as () => void)();
            if (son !== "soru") await o.onayla();
          },
          {},
          son === "ret" ? RET : null,
        );
      }
  sihirbazda("yeni, davet, özet", (o) => (yeni(o), gor(o, taslak("a")), sec(o, "ye-giris", "davet"), ileri(o, 3)), { emailConfigured: true });
  sihirbazda("yeni, davet, bitti", async (o) => {
    yeni(o);
    gor(o, taslak("a"));
    sec(o, "ye-giris", "davet");
    (o.oge("SihirbazCercevesi").onBitir as () => void)();
    await o.onayla();
  });
  sihirbazda("yeni, kısa parola", (o) => (yeni(o), gor(o, taslak("a")), (o.oge("PasswordField").onChange as (v: string) => void)("abc"), ileri(o, 2)));
  for (const [ad, n] of [["kişi", 0], ["rol", 1], ["giriş", 2]] as const) sihirbazda(`not, ${ad}`, (o) => {
    if (n) yeni(o);
    if (n > 1) (gor(o, taslak("a")), (o.oge("PasswordField").onChange as (v: string) => void)(""));
    ileri(o, n);
  });
  sihirbazda("not, var olan", (o) => sec(o, "ye-kaynak", "var"));
  sihirbazda("dil seçildi", (o) => (yeni(o), (o.oge("DilAlani").onDegis as (v: Dil) => void)("en"), ileri(o, 1)));
  return out;
}

type Sayfa = { default: () => ReactNode; metadata?: { title: unknown }; generateMetadata?: () => Promise<{ title: unknown }> };
/** Sayfa adı → dilde çizimi: sekme başlığı, sayfanın tamamı ve önceden çizilen kabuğu (içerik gelmeden görünen) */
export async function yoneticiSayfalari(): Promise<Record<string, (dil: Dil) => Promise<{ baslik: unknown; html: string; kabuk: string }>>> {
  const sayfalar: Record<string, Sayfa> = {
    "Yöneticiler": (await import("../../src/app/yonetim/(konsol)/yoneticiler/page")) as Sayfa,
    "Yönetici ekle": (await import("../../src/app/yonetim/(konsol)/sihirbaz/yonetici-ekle/page")) as Sayfa,
  };
  return Object.fromEntries(
    Object.entries(sayfalar).map(([ad, m]) => [
      ad,
      async (dil: Dil) => {
        sayfaninDili = dil;
        sira = 0;
        const { title } = m.generateMetadata ? await m.generateMetadata() : m.metadata!;
        return { baslik: title, html: dildeCiz("tr", (await coz(m.default())) as ReactNode), kabuk: dildeCiz("tr", m.default()) };
      },
    ]),
  );
}

/** Kapsamın ve kartların saf metinleri, her durumuyla (`dil`: okuyanın dili) */
export async function yoneticiMetinleri(dil: Dil): Promise<Record<string, string | null | object>> {
  const k = await import("../../src/lib/yonetici-kapsami");
  const { epostaDurumu } = await import("../../src/lib/eposta-durumu");
  const { parolaKodlariMetni } = await import("../../src/lib/parola-kodlari-metni");
  const B = KAPSAM_SUBELERI;
  const out: Record<string, string | null | object> = {};
  for (const [ad, secim] of Object.entries({ hepsi: TUM, yok: secili(), bir: secili("a"), iki: secili("a", "b"), üç: secili("a", "b", "c"), "yurt dışı": secili("d") })) {
    out[`seçimin adı, ${ad}`] = k.kapsamSecimiAdi(secim, B, dil);
    out[`yalnız şubeleri, ${ad}`] = k.yalnizSubeleri(secim, B, dil);
    if (secim.tur === "secili") out[`işletme geneli, ${ad}`] = k.kapsamaSatiri(secim.subeler, B, dil);
    for (const kapanan of [0, 1, 3]) out[`onay, ${ad}, ${kapanan} bağlantı`] = k.kapsamOnayi("Person 2", secim, B, kapanan, dil);
  }
  for (const kapanan of [0, 1, 3]) {
    out[`kapanan bağlantı ${kapanan}`] = k.kapananBaglantiCumlesi(kapanan, dil);
    out[`şubeden çıkar ${kapanan}`] = k.subedenCikarmaGovdesi("Person 2", "North", ["South"], kapanan, dil);
    out[`şubeden çıkar, iki şubesi kalır ${kapanan}`] = k.subedenCikarmaGovdesi("Person 2", "North", ["South", "West"], kapanan, dil);
    out[`şubeyle sınırla ${kapanan}`] = k.sinirlamaGovdesi("Person 3", "North", kapanan, dil);
  }
  for (const adlar of [[], ["Person 2"], ["Person 2", "Person 4"]]) out[`kapanan şube ${adlar.length}`] = k.kapananSubeUyarisi(adlar, dil);
  for (const anahtar of [true, false]) for (const gonderen of [true, false]) out[`e-posta ${anahtar} ${gonderen}`] = epostaDurumu({ anahtar, gonderen }, dil);
  out["parola kodları"] = parolaKodlariMetni(["abcde-fghjk", "mnpqr-stuvw"], "person1@ornek.com", dil);
  return out;
}
