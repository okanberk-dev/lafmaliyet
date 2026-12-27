/**
 * Şube açma sihirbazının (Yönetim konsolu › Yeni şube) bütün durumları uydurma şubelerle, adım adım yazılıp dokunularak
 * (tests/dil-konsol-yeni-sube.test.ts). Eylem, bildirim balonu, tarayıcı belgesi ve kurulum sonucu penceresi taklit:
 * sihirbazın gönderdiği girdi, gösterdiği hata ve gittiği alan okunur.
 */

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ComponentProps, type Context, type ReactElement, type ReactNode } from "react";

import { DilSaglayici } from "../../src/components/dil/dil-saglayici";
import type { SihirbazCreateAction } from "../../src/components/sube-sihirbazi/sube-sihirbazi";
import type { BranchRow } from "../../src/lib/branches";
import type { Dil } from "../../src/lib/dil";
import { cozHata } from "../../src/lib/dil/hata";
import { ALAN, type SubeGirdisi, type TipSecimi } from "../../src/lib/sube-sihirbazi";
import { ULKE_KODLARI, type Ulke } from "../../src/lib/sube-tipi";

import { sahne, type Sahne } from "./kanca-sahnesi";
import { dildeCiz } from "./kullanici-cizimleri";
import { kapiKapaliyken } from "./para-kapisi";
import { adi, bildirimler, bildirimTaklidi, koy } from "./sube-cizimleri";
import { ciz as sunucudaCiz } from "./sunucu-cizimi";

type El = ReactElement<Record<string, unknown>>;

/** Saat her okumada bir saniye ilerler: adım değişiminden sonraki 400 ms'lik bekleme dolmuş sayılır */
let saat = 0;
/** Sayfayı açan kişinin dili */
let kisininDili: Dil = "tr";
/** Hatada gidilen alanlar */
const gidilen: string[] = [];
let belge = "";

export function yeniSubeTaklitleri(): void {
  koy("server-only", {});
  bildirimTaklidi();
  // Kurulum sonucu penceresi başka dosyanın: burada yalnız ona ne verildiği okunur
  koy("../../src/components/sube-ekleme/sube-ekleme-client", {
    KurulumSonucDialog: ({ sonuc, girisHesabi }: { sonuc: unknown; girisHesabi: string }) => createElement("output", { "data-kurulum": JSON.stringify({ sonuc, girisHesabi }) }),
  });
  // Sayfanın kendisi: oturum, şube listesi ve eylem taklit, dil gerçek yoldan (src/server/dil.ts) okunur
  koy("next/headers", { headers: async () => new Headers({ host: "yonetim.localhost" }), cookies: async () => ({ get: () => undefined }) });
  koy("../../src/server/auth/dal", { requireYonetim: async () => ({ id: 1 }), getYonetimUser: async () => ({ role: "admin", locale: kisininDili }), oturumDilKisisi: async () => null });
  koy("../../src/server/auth/istek-kullanicisi", { requestUser: async () => null });
  koy("../../src/server/db", { getDb: () => null, schema: {} });
  koy("../../src/server/branches", { listBranches: async () => SUBELER });
  koy("../../src/server/actions/branches", { createBranch: async () => ({ ok: false, error: "" }) });
  process.env.LADMIN_ANA_ADMIN = GIRIS_HESABI;
  performance.now = () => (saat += 1000);
  /** Alanın adımı, son çizimde alandan önceki son `data-wizard-step` */
  const adimi = (id: string) => {
    const i = belge.indexOf(` id="${id}"`);
    return i < 0 ? undefined : [...belge.slice(0, i).matchAll(/data-wizard-step="([^"]+)"/g)].at(-1)?.[1];
  };
  Object.assign(globalThis, {
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => undefined,
    document: {
      documentElement: { lang: "tr" },
      querySelector: () => null,
      getElementById: (id: string) => {
        const adim = adimi(id);
        gidilen.push(`${adim ?? "?"}: ${id}`);
        return adim ? { closest: () => ({ dataset: { wizardStep: adim } }) } : null;
      },
    },
  });
}

/** Sayfa, kişinin dilinde: çizimi ve sekmenin adı */
export async function yeniSubeSayfasi(dil: Dil): Promise<{ html: string; baslik: unknown }> {
  kisininDili = dil;
  const sayfa = (await import("../../src/app/yonetim/(konsol)/yeni-sube/page")) as unknown as { default: () => ReactNode; metadata?: { title: unknown }; generateMetadata?: () => Promise<{ title: unknown }> };
  const yonlendirici = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as unknown as ComponentProps<typeof AppRouterContext.Provider>["value"];
  const html = await sunucudaCiz(createElement(AppRouterContext.Provider, { value: yonlendirici }, sayfa.default()));
  return { html, baslik: (sayfa.metadata ?? (await sayfa.generateMetadata!())).title };
}

const kafe = { businessType: "kafe", sector: null, country: "TR", currency: "TRY", locale: "tr" };
const sube = (x: Partial<BranchRow> & { id: string; name: string }) =>
  ({ kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 1, openedOn: null, posRate: 0.02, features: [], deletedAt: null, ...kafe, ...x }) as unknown as BranchRow;
export const SUBELER: BranchRow[] = [
  sube({ id: "north", name: "North", features: ["karaoke", "siparis"] }),
  sube({ id: "south", name: "South" }),
  sube({ id: "west", name: "West", active: false, deletedAt: "2026-11-01T00:00:00.000Z" as never }),
];
export const GIRIS_HESABI = "owner@ornek.com";
const KURULUM = { branch: { id: "harbour", name: "Harbour" }, email: "harbour@ornek.com", link: "https://ornek.com/kurulum?k=abc" };

/** Eylemin yanıtı: `ret` Türkçesiyle verilir, eylem gibi isteğin diline çevrilir */
type Yanit = { ok: true; kurulum?: boolean } | { ret: string } | "sürüyor";

export interface Sihirbaz {
  tip(t: TipSecimi): void;
  ulke(u: Ulke): void;
  /** Kimliğiyle alana yazar */
  yaz(id: string, deger: string): void;
  dil(d: Dil): void;
  ozellik(id: string, acik: boolean): void;
  onerilenler(): void;
  sahiplik(s: "kendi" | "franchise"): void;
  personel(rol: string, x: { ad?: string; pin?: string; dil?: Dil }): void;
  /** "İleri" */
  ileri(): void;
  geri(): void;
  /** Adıma şeritten gider (0'dan) */
  git(n: number): void;
  /** Bitirme düğmesi */
  bitir(): void;
  ciz(): string;
  /** Sayfanın dili form açıkken değişir */
  dilDegis(d: Dil): void;
}

export interface Durum {
  html: string;
  gonderilen: SubeGirdisi[];
  bildirimler: { tur: string; metin: string }[];
  gidilen: string[];
}

function dilBaglami(dil: Dil): [Context<unknown>, unknown] {
  const el = sahne(DilSaglayici, { dil, children: null } as ComponentProps<typeof DilSaglayici>).agac as El;
  return [el.type as unknown as Context<unknown>, el.props.value];
}

const KAFE = (w: Sihirbaz) => (w.tip("kafe"), w.yaz(ALAN.ad, "Harbour"));
const MAGAZA = (w: Sihirbaz) => (w.tip("ev_yasam"), w.ulke("KE"), w.yaz(ALAN.ad, "Harbour"), w.yaz(ALAN.isletme, "Harbour Home"), w.yaz(ALAN.fisUst, "Harbour Home\nPier 4"));
const EKIP = (w: Sihirbaz) => (w.personel("patron", { ad: "Alex", pin: "4821" }), w.personel("kasiyer", { ad: "Sam", pin: "7395", dil: "en" }));
/** Bir adımda "İleri"ye basılınca kalınan durum */
const adimda = (n: number, once: (w: Sihirbaz) => void, yaz: (w: Sihirbaz) => void) => (w: Sihirbaz) => (once(w), yaz(w), w.git(n), w.ileri());

/** Sunucunun reddettiği şube (src/server/actions/branches.ts › createBranch); sihirbaz doğru alana gider */
export const SUNUCU_RETLERI = [
  "Bu adda bir şube zaten var",
  "Bu kimlikte bir şube zaten var",
  "Bu ad Silinenler'deki bir şubede: önce geri alın ya da kalıcı silin",
  "Bu kimlik Silinenler'deki bir şubede: önce geri alın ya da kalıcı silin",
  "Şube kimliği gerekli",
  "Bu şube işletme adı ve fiş başlığı girilmeden açılamaz",
  "Franchise sahibinin adını yazın",
  "Sahip bilgisi yalnız franchise şubede",
  "Sahibin adı en çok 120 karakter",
  "Sahibin e-posta adresi geçersiz",
  "E-posta adresi geçersiz",
  "Bu e-posta başka bir hesapta kayıtlı; şube için ayrı bir adres yazın",
  "Karaoke North şubesinde açık; önce oradan kapatın (yalnız bir şubede olabilir)",
  "Bu özellik bu şube türünde yok",
  "Özellik tanınmadı",
  "Kenya şubesi henüz açılamıyor: panel bu ülkenin para birimine (KES) hazır olunca açılacak.",
  "Market sektörü henüz açılmadı",
] as const;

const DURUMLAR: Record<string, [yap: (w: Sihirbaz) => void, yanit?: Yanit]> = {
  başlangıç: [() => undefined],
  "tip seçilmedi": [(w) => w.ileri()],
  kafe: [KAFE],
  "kafe, Kenya": [(w) => (KAFE(w), w.ulke("KE"))],
  "Türkiye'deki mağaza": [(w) => (w.tip("ev_yasam"), w.yaz(ALAN.ad, "Harbour"))],
  mağaza: [MAGAZA],
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`mağaza, adım ${n + 1}`, [(w: Sihirbaz) => (MAGAZA(w), w.git(n))]] as const)),
  "mağaza, geri": [(w) => (MAGAZA(w), w.git(2), w.geri())],
  "mağaza, özellik seçilmiş": [(w) => (MAGAZA(w), w.ozellik("barkod", false), w.ozellik("kurye", true), w.git(3))],
  "mağaza, özelliksiz": [(w) => (KAFE(w), w.ozellik("yemek_karti", false), w.git(6))],
  "mağaza, önerilenlere dönmüş": [(w) => (MAGAZA(w), w.ozellik("barkod", false), w.onerilenler())],
  "hepsi dolu, franchise": [
    (w) => (MAGAZA(w), EKIP(w), w.dil("tr"), w.yaz(ALAN.adres, "Pier 4"), w.yaz(ALAN.acilis, "2027-02-01"), w.sahiplik("franchise"), w.yaz(ALAN.sahipAdi, "Robin"), w.yaz(ALAN.sahipEposta, "robin@ornek.com"), w.yaz(ALAN.eposta, "harbour@ornek.com"), w.git(6)),
  ],
  "franchise, sahibi yazılmamış": [(w) => (KAFE(w), w.sahiplik("franchise"), w.git(6))],
  "oran boş": [(w) => (KAFE(w), w.yaz(ALAN.oran, ""), w.git(6))],
  "kimlik: hepsi boş": [adimda(2, (w) => w.tip("ev_yasam"), () => undefined)],
  "kimlik: aynı ad ve kimlik": [adimda(2, (w) => w.tip("kafe"), (w) => w.yaz(ALAN.ad, "North"))],
  "kimlik: Silinenler'deki ad ve kimlik": [adimda(2, (w) => w.tip("kafe"), (w) => w.yaz(ALAN.ad, "West"))],
  "kimlik: bozuk": [adimda(2, KAFE, (w) => w.yaz(ALAN.kimlik, "Harbour!"))],
  "kimlik: ayrılmış": [adimda(2, KAFE, (w) => w.yaz(ALAN.kimlik, "hepsi"))],
  "kimlik: uzun": [
    adimda(2, KAFE, (w) => (w.yaz(ALAN.ad, "H".repeat(90)), w.yaz(ALAN.kimlik, "h".repeat(30)), w.yaz(ALAN.isletme, "H".repeat(90)), w.yaz(ALAN.fisUst, "H".repeat(400)), w.yaz(ALAN.adres, "H".repeat(400)))),
  ],
  "özellik: başka şubede": [adimda(3, KAFE, (w) => w.ozellik("karaoke", true))],
  "sahiplik: ad yok": [adimda(4, KAFE, (w) => (w.sahiplik("franchise"), w.yaz(ALAN.sahipEposta, "robin@")))],
  "sahiplik: ad uzun": [adimda(4, KAFE, (w) => (w.sahiplik("franchise"), w.yaz(ALAN.sahipAdi, "R".repeat(130))))],
  "kasa: oran ve e-posta": [adimda(5, KAFE, (w) => (w.yaz(ALAN.oran, "abc"), w.yaz(ALAN.eposta, "harbour@")))],
  "kasa: oran çok": [adimda(5, KAFE, (w) => w.yaz(ALAN.oran, "20"))],
  ...Object.fromEntries(
    (
      [
        ["PIN yok", { ad: "Sam" }],
        ["ad yok", { pin: "7395" }],
        ["ad uzun", { ad: "S".repeat(50), pin: "7395" }],
        ["PIN kısa", { ad: "Sam", pin: "73" }],
        ["PIN örnek", { ad: "Sam", pin: "2468" }],
        ["PIN tekrar", { ad: "Sam", pin: "5555" }],
        ["PIN aynı", { ad: "Sam", pin: "4821" }],
      ] as const
    ).flatMap(([ad, x]) =>
      (["kafe", "mağaza"] as const).map((tip) => [
        `personel, ${tip}: ${ad}`,
        [adimda(5, tip === "kafe" ? KAFE : MAGAZA, (w) => (w.personel("kasiyer", x), ad === "PIN aynı" && w.personel("mudur", { ad: "Alex", pin: "4821" })))],
      ]),
    ),
  ),
  "personel: patron ve müdür": [adimda(5, KAFE, (w) => (w.personel("patron", { ad: "Alex" }), w.personel("mudur", { pin: "1" })))],
  "bitirme: eksik alan adımına döner": [(w) => (w.tip("ev_yasam"), w.git(6), w.bitir())],
  açılıyor: [(w) => (KAFE(w), w.git(6), w.bitir()), "sürüyor"],
  açıldı: [(w) => (KAFE(w), w.git(6), w.bitir()), { ok: true }],
  "açıldı, kurulum gitti": [(w) => (MAGAZA(w), EKIP(w), w.yaz(ALAN.eposta, "harbour@ornek.com"), w.git(6), w.bitir()), { ok: true, kurulum: true }],
  ...Object.fromEntries(SUNUCU_RETLERI.map((ret) => [`ret: ${ret}`, [(w: Sihirbaz) => (KAFE(w), w.sahiplik("franchise"), w.yaz(ALAN.sahipAdi, "Robin"), w.git(6), w.bitir()), { ret }]] as const)),
};
/** Para birimi kapısı kapalıyken: Kenya görünür ama seçilmez */
const KAPALI: Record<string, [yap: (w: Sihirbaz) => void, yanit?: Yanit]> = { "Kenya kapalı": [(w) => (KAFE(w), w.ulke("KE"), w.git(1))] };

async function kos(dil: Dil, [yap, yanit = { ok: true }]: [yap: (w: Sihirbaz) => void, yanit?: Yanit]): Promise<Durum> {
  const { SubeSihirbazi } = await import("../../src/components/sube-sihirbazi/sube-sihirbazi");
  bildirimler.length = 0;
  gidilen.length = 0;
  const gonderilen: SubeGirdisi[] = [];
  let suan = dil;
  const createAction: SihirbazCreateAction = async (girdi) => {
    gonderilen.push(girdi);
    if (yanit === "sürüyor") return new Promise(() => undefined);
    if ("ret" in yanit) return { ok: false, error: cozHata(yanit.ret, suan) };
    return { ok: true, data: { id: girdi.id, kurulum: yanit.kurulum ? KURULUM : null } } as never;
  };
  const [Baglam, deger] = dilBaglami(dil);
  const yonlendirici = { push: (yol: string) => void gidilen.push(`sayfa ${yol}`), replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} };
  const baglam = new Map<Context<unknown>, unknown>([[Baglam, deger], [AppRouterContext as Context<unknown>, yonlendirici]]);
  const s: Sahne<object> = sahne(SubeSihirbazi as unknown as (p: object) => ReactNode, { rows: SUBELER, girisHesabi: GIRIS_HESABI, createAction }, { baglam });
  const ciz = () => (belge = dildeCiz(suan, s.agac, { yol: "/yonetim/yeni-sube" }));
  const cagir = (el: El, ad: string, ...arg: unknown[]) => void (el.props[ad] as (...a: unknown[]) => void)(...arg);
  const kart = (ad: string, n: number) => s.bul((e) => adi(e) === "SecimKarti" && e.props.name === ad)[n];
  const gonder = (deger: string) => (ciz(), cagir(s.tek((e) => e.type === "form"), "onSubmit", { preventDefault() {}, nativeEvent: { submitter: { value: deger } } }));
  const w: Sihirbaz = {
    tip: (t) => cagir(s.tek((e) => adi(e) === "TipSecimKarti" && (e.props.kart as { id: string }).id === t, t), "onSec"),
    ulke: (u) => {
      const k = kart("ss-ulke", ULKE_KODLARI.indexOf(u));
      if (!k.props.yakinda) cagir(k, "onSec");
    },
    yaz: (id, v) => cagir(s.tek((e) => e.props.id === id && typeof e.props.onChange === "function", id), "onChange", { target: { value: v }, currentTarget: { value: v } }),
    dil: (d) => cagir(s.tek((e) => adi(e) === "Segmented"), "onChange", d),
    ozellik: (id, acik) => cagir(s.tek((e) => adi(e) === "OzellikSecimi"), "onDegis", id, acik),
    onerilenler: () => cagir(s.tek((e) => adi(e) === "Button" && e.props.size === "sm"), "onClick"),
    sahiplik: (x) => cagir(kart("ss-sahiplik", x === "kendi" ? 0 : 1), "onSec"),
    personel: (rol, x) => cagir(s.tek((e) => adi(e) === "PersonelSatiri" && e.props.rol === rol, rol), "onChange", x),
    ileri: () => gonder("next"),
    geri: () => cagir(s.tek((e) => adi(e) === "Button" && e.props.variant === "ghost" && e.props.size !== "sm"), "onClick"),
    git: (n) => (s.tek((e) => adi(e) === "WizardLayout").props.wizard as { go(n: number): void }).go(n),
    bitir: () => gonder("finish"),
    ciz,
    dilDegis: (d) => {
      suan = d;
      baglam.set(Baglam, dilBaglami(d)[1]);
      s.ciz();
    },
  };
  yap(w);
  if (yanit === "sürüyor") await new Promise((r) => setTimeout(r, 0));
  else await s.bekle();
  const out = { html: ciz(), gonderilen: structuredClone(gonderilen), bildirimler: [...bildirimler], gidilen: [...gidilen] };
  s.kaldir();
  return out;
}

export const dokun = (dil: Dil, yap: (w: Sihirbaz) => void, yanit?: Yanit): Promise<Durum> => kos(dil, [yap, yanit]);

/** Durumun adı → dilde son hâli */
export async function yeniSubeDurumlari(dil: Dil): Promise<Record<string, Durum>> {
  const out: Record<string, Durum> = {};
  for (const [ad, d] of Object.entries(DURUMLAR)) out[ad] = await kos(dil, d);
  await kapiKapaliyken(async () => {
    for (const [ad, d] of Object.entries(KAPALI)) out[ad] = await kos(dil, d);
  });
  return out;
}
