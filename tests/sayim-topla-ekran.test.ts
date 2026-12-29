// Önceki sayımları toplama ekranı ve toplama belgesinin kartı (docs/MAGAZA-STOK.md › Önceki sayımları toplama;
// src/components/magaza/sayim-topla.tsx, toplama-belgesi.tsx), kanca sahnesinde (tests/helpers/kanca-sahnesi.ts): tarayıcı yok.
// Hesabın kuralları tests/sayim-topla.test.ts, gerçek belgelerle eşi tests/sayim-topla-db.test.ts.
// - düğme yalnız ekrandaki seçimin önizlemesi gelince açılır, onun özetini gönderir; eski yanıt yenisinin üstüne yazmaz;
// - soru yanıtlanmadan, bitmemiş sayım varken, kasa denemedeyken toplanmaz ve ne yapılacağı yazar;
// - kesin olmayan ürün en az ve en çoğuyla yazar, toplanmayan nedeniyle;
// - kendiliğinden onaylanmayan toplama nedenini söyler, saymaya devam edilmez.
// Çalıştırma: npx tsx --test tests/sayim-topla-ekran.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, before, beforeEach, mock, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ComponentProps, type Context, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { BarkodOkuyucuSecenekleri } from "../src/components/barkod/use-barkod-okuyucu";
import type { BolumSecici } from "../src/components/magaza/bolum-secici";
import type { EkranSecimi } from "../src/lib/perakende/sayim-topla";
import type { OnizlemeSatiri, ToplamaEkrani, ToplamaOnizlemesi, ToplamaSayimSatiri } from "../src/server/perakende/sayim-topla";
import { sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
let SayimTopla: typeof import("../src/components/magaza/sayim-topla").SayimTopla;
let ToplamaBelgesi: typeof import("../src/components/magaza/toplama-belgesi").ToplamaBelgesi;
let SayimEylemleri: typeof import("../src/components/magaza/sayim-eylemleri").SayimEylemleri;

type Yanit = { ok: true; data: unknown } | { ok: false; error: string };
let okuyucu: BarkodOkuyucuSecenekleri;
const giden: [ne: string, ...a: unknown[]][] = [];
const yollar: string[] = [];
type Secilen = { belge: number; ad?: string; bolum?: number }[];
let onizleYanit: (girdi: { secilen: Secilen }) => Promise<Yanit>;
let toplaYanit: () => Promise<Yanit>;

before(async () => {
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  sahte(join(__dirname, "../src/server/actions/magaza-sayim-topla.ts"), {
    sayimToplamasiOnizle: async (...a: [string, number | null, Parameters<typeof onizleYanit>[0]]) => (giden.push(["onizle", ...a]), onizleYanit(a[2])),
    sayimlariTopla: async (...a: unknown[]) => (giden.push(["topla", ...a]), toplaYanit()),
  });
  sahte(join(__dirname, "../src/components/barkod/use-barkod-okuyucu.ts"), { useBarkodOkuyucu: (o: typeof okuyucu) => void (okuyucu = o) });
  sahte(join(__dirname, "../src/server/actions/stok-belgesi.ts"), { stokSayiminiOnayla: async (...a: unknown[]) => (giden.push(["onayla", ...a]), { ok: true, data: null }) });
  ({ SayimTopla } = await import("../src/components/magaza/sayim-topla"));
  ({ ToplamaBelgesi } = await import("../src/components/magaza/toplama-belgesi"));
  ({ SayimEylemleri } = await import("../src/components/magaza/sayim-eylemleri"));
});
beforeEach(() => {
  giden.length = 0;
  yollar.length = 0;
  onizleYanit = async () => ({ ok: true, data: onizleme() });
  toplaYanit = async () => ({ ok: true, data: { id: 7 } });
  mock.timers.enable({ apis: ["setTimeout"] });
});
afterEach(() => mock.timers.reset());

const yonlendirici = { push: (y: string) => yollar.push(y), refresh: () => yollar.push("yenile"), prefetch: () => {}, replace: () => {}, back: () => {}, forward: () => {} };
const BAGLAM = new Map<Context<unknown>, unknown>([[AppRouterContext as unknown as Context<unknown>, yonlendirici]]);

const sayim = (id: number, ek: Partial<ToplamaSayimSatiri> = {}): ToplamaSayimSatiri => ({ id, an: `2026-11-0${id}T09:00:00.000Z`, durum: "uygulandi", kapsam: "tam", kategoriler: [], acilis: false, urun: 312, adet: 1204, secim: { secilir: true, stoksuz: false, kategori: false }, isaretli: true, ad: `${id - 3}. bölüm`, ...ek });
const EKRAN: ToplamaEkrani = { sayimlar: [sayim(4), sayim(5)], adlar: [{ id: 1, ad: "Koridor 1" }, { id: 2, ad: "Eski vitrin", arsiv: true }], onceki: null, baslangic: { ayni: [], fisler: [], secilmeyen: [] }, acik: null, deneme: false };
const HAVLU: OnizlemeSatiri = { urunId: 11, ad: "Havlu", nitelik: "Mavi", barkod: "8690000000017", bolumler: [[-1, 5], [-2, 4]], sonra: -1, toplam: 8, bugun: 3, fark: 5, enCok: 8, enCokFark: 5, grup: null, nedenler: [] };
const onizleme = (ek: Partial<ToplamaOnizlemesi> = {}): ToplamaOnizlemesi => ({
  hatalar: [],
  geriAlinan: [],
  adlar: [[-1, "1. bölüm"], [-2, "2. bölüm"]],
  sorular: { ayni: [], fisler: [], secilmeyen: [] },
  yanitsiz: 0,
  sayilar: { urun: 1, artan: 1, artanAdet: 5, azalan: 0, azalanAdet: 0, ayni: 0 },
  suphe: { cok: 0, tek: 0, sayarken: 0, ayni_yer: 0 },
  tekFazla: 0,
  satirlar: [HAVLU],
  kisaldi: 0,
  toplanmayan: [],
  toplanmayanSayisi: 0,
  ozetAn: "2026-11-09T09:00:00.000Z",
  yazilacak: 1,
  kalan: 0,
  bekleyen: null, acikMal: [],
  oz: "a".repeat(64),
  ...ek,
});

type Prop = ComponentProps<typeof SayimTopla>;
const PROP = { sube: "nairobi", yer: null, yerAdi: "Mağaza", dil: "tr", yerel: "tr-TR", okuyucu: true, ekran: EKRAN, ilk: null } as const;
const html = (ek: Partial<Prop> = {}) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: yonlendirici as never }, createElement(SayimTopla, { ...PROP, ilk: onizleme(), ...ek })));
const metin = (h: string) => h.replace(/<(style|script)[^>]*>.*?<\/\1>/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const dugme = (h: string) => /<button[^>]*data-stogu-topla=""[^>]*>/.exec(h)![0];
const acik = (h: string) => !/ disabled=""/.test(dugme(h));

const ac = (ek: Partial<Prop> = {}) => {
  const s = sahne(SayimTopla, { ...PROP, ilk: onizleme(), ...ek } as Prop, { baglam: BAGLAM });
  const onay = () => s.tek((e) => "onTopla" in e.props).props as { v: ToplamaOnizlemesi | null; hata: string | null; toplaniyor: boolean; onTopla: () => void };
  const liste = () => s.tek((e) => "degistir" in e.props).props as { secim: EkranSecimi; degistir: (f: (x: EkranSecimi) => EkranSecimi, ms?: number) => void };
  /** Sayımın bölüm düğmesi ve açtığı liste (Sayimlar › BolumAlani › BolumSecici) */
  const icinde = (e: { type: unknown; props: unknown }) => sahne(e.type as (p: object) => ReactNode, e.props as object, { baglam: BAGLAM });
  const secici = (id: number) => {
    const alan = icinde(s.tek((e) => "degistir" in e.props)).tek((e) => e.props.belge === id && "onSec" in e.props);
    return icinde(alan).tek((e) => "yeni" in e.props).props as unknown as ComponentProps<typeof BolumSecici>;
  };
  /** Bölüm düğmesinin altında yazanlar */
  const bolumYazilari = (id: number) => {
    const alan = icinde(s.tek((e) => "degistir" in e.props)).tek((e) => e.props.belge === id && "onSec" in e.props);
    return [...renderToStaticMarkup(alan as never).matchAll(/<p id[^>]*>([^<]*)</g)].map((x) => x[1]);
  };
  const sec = (id: number, ad: string) => {
    const { bolumler, yeni, onSec } = secici(id);
    const b = bolumler.find((x) => x.ad === ad);
    if (b) onSec(b.id);
    else {
      assert.deepEqual(yeni!.adlar, [ad]);
      yeni!.onSec(ad);
    }
  };
  const isaret = (id: number, var_: boolean) => liste().degistir((x) => ({ ...x, secilen: var_ ? [...x.secilen, id] : x.secilen.filter((y) => y !== id) }));
  const gecsin = async (ms = 0) => {
    mock.timers.tick(ms);
    for (let i = 0; i < 6; i++) await Promise.resolve();
    await s.bekle();
  };
  return { s, onay, liste, isaret, secici, bolumYazilari, sec, gecsin };
};
const istenen = () => giden.filter((x) => x[0] === "onizle").map((x) => (x[3] as { secilen: Secilen }).secilen.map((y) => `${y.belge}:${y.bolum ?? y.ad}`).join(" "));

// ---------------------------------------------------------------- Ekranda yazanlar

test("sayımlar adlarıyla, ürün bölümleriyle, rakamlar toplanarak yazar; açılışta sunucuya yeniden sorulmaz", () => {
  const t = metin(html());
  for (const x of ["Hangi sayımlar toplansın?", "Sayım #4", "312 ürün, 1.204 adet", "1 ürün · 1 üründe stok artar (+5)", "1. bölüm: 5 · 2. bölüm: 4", "Stok bu toplama göre yazılacak. Eski sayımlar olduğu gibi durur. Kasa uygulayana kadar iptal edebilirsiniz"]) assert.ok(t.includes(x), `${x}\n${t}`);
  const h = html();
  assert.deepEqual(["sonra", "toplam", "bugun", "fark"].map((x) => new RegExp(`data-rakam="${x}">([^<]*)<`).exec(h)![1]), ["−1", "8", "3", "+5"]);
  assert.deepEqual([...h.matchAll(/data-bolum-yeri="(\d)"/g)].map((x) => x[1]), ["4", "5"]);
  assert.ok(acik(h));
  ac();
  assert.equal(giden.length, 0);
  assert.ok(t.includes("Kasa uyguladıktan sonra yanlış sayımı çıkarıp yeniden toplayın ya da o bölümü yeniden sayın"), "geri almanın yolu");
  const e = metin(html({ dil: "en", yerel: "en-GB", yerAdi: "Shop floor" }));
  for (const x of ["Which counts should be added up?", "Add up stock", "1 product · stock goes up for 1 (+5)"]) assert.ok(e.includes(x), e);
  assert.doesNotMatch(e, /[ğışİ]|Sayım|ürün/);
});

test("adetlerin yazılacağı yer önizlemenin başında yazar; sonradan eklenen ve hâlâ bekleyen barkodlar sayımın altında ve üründe görünür", () => {
  const ekran = { ...EKRAN, sayimlar: [sayim(4, { taninan: { barkod: 11, adet: 1548 } }), sayim(5, { bekleyen: { barkod: 1, adet: 1 } })] };
  const ilk = onizleme({ taninan: { barkod: 11, adet: 1548 }, satirlar: [{ ...HAVLU, taninan: 3 }] });
  const t = metin(html({ ekran, ilk }));
  for (const x of ["Yazılacak yer: Mağaza", "Yalnız bu yerin stoğu değişir", "Ürünü sonradan eklenen 11 barkod (1.548 adet) da toplanır", "1 barkod (1 adet) hâlâ ürünlerde yok, toplanmaz", "Ürünü sayımdan sonra eklenen 11 barkod (1.548 adet) bu toplama girdi", "3 adedi sonradan eklenen barkoddan"]) assert.ok(t.includes(x), `${x}\n${t}`);
  const e = metin(html({ ekran, ilk, dil: "en", yerel: "en-GB", yerAdi: "Back Store" }));
  for (const x of ["Goes into: Back Store", "11 barcodes (1,548 pieces) added to your products later will be added up too", "1 barcode is still not in your products (1 piece) and won't be added up", "11 barcodes (1,548 pieces) added to your products after the count are included", "3 pieces from a barcode added later"]) assert.ok(e.includes(x), `${x}\n${e}`);
  const yok = html();
  assert.match(yok, /data-yazilacak-yer=""/);
  assert.doesNotMatch(yok, /data-taninan/);
});

test("bölüm yazılmaz, listeden seçilir: yazı kutusu yoktur, numara hazır gelir, liste sayımdakidir", () => {
  const sayimlar = /<ul[^>]*data-toplanacaklar="".*?<\/ul>/.exec(html())![0];
  assert.doesNotMatch(sayimlar, /<input(?![^>]*type="checkbox")|<textarea/);
  const { secici, sec } = ac();
  const gorunen = (id: number) => {
    const x = secici(id);
    return [x.ad, x.secili === x.bolumler.find((b) => b.ad === x.ad)?.id, x.bolumler.map((b) => (b.not ? `${b.ad} (${b.not})` : b.ad)), x.yeni!.adlar, x.bolumsuzYok];
  };
  assert.deepEqual(gorunen(4), ["1. bölüm", true, ["1. bölüm (Sayım #4)", "2. bölüm (Sayım #5)", "Koridor 1"], ["3. bölüm"], true]);
  sec(5, "3. bölüm");
  assert.deepEqual(gorunen(5), ["3. bölüm", true, ["1. bölüm (Sayım #4)", "2. bölüm", "3. bölüm (Sayım #5)", "Koridor 1"], ["4. bölüm"], true]);
  sec(4, "Koridor 1");
  assert.deepEqual(gorunen(4), ["Koridor 1", true, ["1. bölüm", "2. bölüm", "3. bölüm (Sayım #5)", "Koridor 1 (Sayım #4)"], ["4. bölüm"], true]);
  const e = ac({ dil: "en", yerel: "en-GB", ekran: { ...EKRAN, sayimlar: [sayim(4, { ad: "Section 1" }), sayim(5, { ad: "Section 2" })] } });
  assert.deepEqual([e.secici(5).bolumler.map((b) => b.not), e.secici(5).yeni!.adlar], [[undefined, "Count #4", "Count #5"], ["Section 3"]]);
});

test("seçilen kayıtlı bölüm kimliğiyle, yenisi adıyla gider; hemen yeniden sorulur", async () => {
  const { sec, gecsin } = ac();
  sec(4, "Koridor 1");
  await gecsin();
  sec(5, "3. bölüm");
  await gecsin();
  assert.deepEqual(istenen(), ["4:1 5:2. bölüm", "4:1 5:3. bölüm"]);
});

test("iki sayıma aynı bölüm seçilince aynı yerin iki kez sayıldığı ikisinin de altında yazar, ikisi de değiştirilebilir", () => {
  const yazan = (adlar: string[], dil: "tr" | "en" = "tr") => {
    const h = html({ dil, ekran: { ...EKRAN, sayimlar: adlar.map((ad, i) => sayim(4 + i, { ad })) } });
    return [[...h.matchAll(/data-ayni-yer="(\d)"[^>]*>([^<]*)</g)].map((x) => `${x[1]}: ${x[2]}`), (h.match(/<button[^>]*data-bolum-secici[^>]*disabled=""/g) ?? []).length];
  };
  assert.deepEqual(yazan(["1. bölüm", "2. bölüm"]), [[], 0]);
  assert.deepEqual(yazan(["Koridor 1", "Koridor 1"]), [["4: Aynı yer iki kez sayıldı: toplanmaz, sayım #5 geçerli", "5: Aynı yer iki kez sayıldı: toplanmaz, sayım #4 yerine bu geçerli"], 0]);
  assert.deepEqual(yazan(["Koridor 1", "2. bölüm", "Koridor 1", "Koridor 1"]), [["4: Aynı yer 3 kez sayıldı: toplanmaz, sayım #7 geçerli", "6: Aynı yer 3 kez sayıldı: toplanmaz, sayım #7 geçerli", "7: Aynı yer 3 kez sayıldı: toplanmaz, sayım #4 ve #6 yerine bu geçerli"], 0]);
  assert.deepEqual(yazan(["Koridor 1", "Koridor 1"], "en"), [["4: Same place counted twice: not added, count #5 is used", "5: Same place counted twice: not added, this one is used instead of count #4"], 0]);
  assert.match(metin(html()), /Bir yeri iki kez saydıysanız iki sayıma aynı bölümü seçin/);
});

test("sayfa yenilenince seçim durur: bu arada adı değişen bölüm yeni adıyla görünür, ikinci kez açılmaz", async () => {
  const { s, sec, secici, gecsin, bolumYazilari } = ac({ ekran: { ...EKRAN, adlar: [{ id: 1, ad: "1. bölüm" }, { id: 2, ad: "2. bölüm" }] } });
  sec(5, "3. bölüm");
  await gecsin();
  s.ciz({ ekran: { ...EKRAN, adlar: [{ id: 1, ad: "Kasa yanı", eskiNumaralar: [1] }, { id: 2, ad: "2. bölüm" }, { id: 3, ad: "Giriş", eskiNumaralar: [3] }] } });
  await gecsin();
  assert.deepEqual([secici(4).ad, secici(5).ad], ["Kasa yanı", "4. bölüm"], "3. bölümü bu arada başkası açtı: onun adedi bu sayımınkiyle değişmez");
  assert.deepEqual(istenen().at(-1), "4:1 5:4. bölüm");
  assert.deepEqual([bolumYazilari(4), bolumYazilari(5)], [[], ["3. bölüm bu arada başka yer için açıldı: sıradaki numara verildi"]]);
  sec(4, "2. bölüm");
  await gecsin();
  assert.deepEqual([secici(4).ad, secici(5).ad, bolumYazilari(5)], ["2. bölüm", "4. bölüm", []]);
});

test("yenilenen ekranda seçim gösterilenin üstüne yazılır: sonradan gelen sayımın bölümünü seçmek aynı yer demektir", async () => {
  const { s, sec, isaret, secici, gecsin, bolumYazilari } = ac();
  sec(5, "3. bölüm");
  await gecsin();
  s.ciz({ ekran: { ...EKRAN, sayimlar: [sayim(4), sayim(5), sayim(6, { isaretli: false, ad: "3. bölüm" })] } });
  isaret(6, true);
  await gecsin();
  assert.equal(secici(6).ad, "4. bölüm");
  sec(4, "4. bölüm");
  await gecsin();
  assert.equal(istenen().at(-1), "4:4. bölüm 5:3. bölüm 6:4. bölüm");
  assert.deepEqual(bolumYazilari(4), ["Aynı yer iki kez sayıldı: toplanmaz, sayım #6 geçerli"]);
});

test("önizleme listenin eskidiğini söylerse rakamı gösterilmez, düğme açılmaz, sayfa yenilenir", async () => {
  onizleYanit = async (g) => ({ ok: true, data: onizleme(g.secilen.some((x) => x.ad === "3. bölüm") ? { listeEski: true } : {}) });
  const { s, sec, onay, secici, gecsin } = ac();
  sec(5, "3. bölüm");
  await gecsin();
  assert.deepEqual([onay().v, yollar], [null, ["yenile"]]);
  assert.match(metin(renderToStaticMarkup(s.tek((e) => "data-onizleme-hatasi" in e.props) as never)), /Bölüm listesi bu arada değişti/);
  s.ciz({ ekran: { ...EKRAN, adlar: [...EKRAN.adlar, { id: 3, ad: "3. bölüm" }] } });
  await gecsin();
  assert.equal(secici(5).ad, "4. bölüm");
  assert.ok(onay().v);
  assert.deepEqual(yollar, ["yenile"]);
  onizleYanit = async () => ({ ok: true, data: onizleme({ listeEski: true }) });
  const en = ac({ dil: "en" });
  en.sec(5, "Section 3");
  await en.gecsin();
  assert.match(metin(renderToStaticMarkup(en.s.tek((e) => "data-onizleme-hatasi" in e.props) as never)), /The section list has changed/);
});

test("bölüm düğmesi altındaki yazıya bağlıdır; bölüm sayımında sonra sayılan bölümü seçince hangisinin geçerli olduğu yazar", () => {
  const h = html({ ekran: { ...EKRAN, sayimlar: [sayim(4, { ad: "Koridor 1" }), sayim(5)], adlar: [{ id: 1, ad: "Koridor 1", sonSayim: 8 }] } });
  const dugmeler = [...h.matchAll(/<button[^>]*data-bolum-secici[^>]*>/g)].map((x) => /aria-describedby="([^"]*)"/.exec(x[0])?.[1]);
  assert.equal(dugmeler[1], undefined);
  assert.equal(new RegExp(`<p id="${dugmeler[0]}"[^>]*>([^<]*)<`).exec(h)?.[1], "Aynı yer iki kez sayıldı: toplanmaz, sayım #8 geçerli");
});

test("okutulan barkod bu ekranda hiçbir şey yapmaz: yutulur ve hata sesi verir", () => {
  ac();
  assert.deepEqual([okuyucu.etkin, okuyucu.almaz!()], [true, true]);
  okuyucu.onOkut({ kod: "8690000000017" } as never);
  assert.equal(giden.length, 0);
  ac({ okuyucu: false });
  assert.equal(okuyucu.etkin, false);
});

test("seçilemeyen sayım nedenini söyler, işaret kutusu yoktur; stoğa yazılmamış sayım ve kategori ayrıca yazar", () => {
  const h = html({
    ekran: {
      ...EKRAN,
      sayimlar: [
        sayim(1, { secim: { secilir: false, neden: "deneme" }, isaretli: false, ad: "" }),
        sayim(2, { secim: { secilir: false, neden: "yanitsiz" }, isaretli: false, ad: "", durum: "iptal" }),
        sayim(3, { secim: { secilir: true, stoksuz: true, kategori: false }, isaretli: false, durum: "iptal" }),
        sayim(4, { kapsam: "kategori", kategoriler: ["Tekstil"], secim: { secilir: true, stoksuz: false, kategori: true } }),
        sayim(5),
      ],
    },
  });
  const t = metin(h);
  for (const x of ["Deneme kipinde sayıldı", "Kasa yanıtlamadan kapandı: o anki stok bilinmiyor", "İptal edilmişti, stoğa hiç yazılmadı", "Kategori sayımı: Tekstil"]) assert.ok(t.includes(x), x);
  assert.deepEqual([...h.matchAll(/data-toplanacak-isareti="(\d)"/g)].map((m) => m[1]), ["3", "4", "5"]);
  assert.deepEqual([...h.matchAll(/data-bolum-yeri="(\d)"/g)].map((x) => x[1]), ["4", "5"], "bölüm yalnız işaretlide");
});

test("kesin olmayan ürün en az ve en çoğuyla açık durur; tek bölümdeki kapalı grupta; toplanmayan nedeniyle", () => {
  const v = onizleme({
    suphe: { cok: 1, tek: 1, sayarken: 1, ayni_yer: 1 },
    tekFazla: 2,
    satirlar: [
      { ...HAVLU, toplam: 109, enCok: 209, fark: 5, enCokFark: 105, grup: "cok", nedenler: ["mal", "satis"] },
      { ...HAVLU, urunId: 12, ad: "Tepsi", grup: "tek", nedenler: ["satis"], enCok: 10 },
      { ...HAVLU, urunId: 14, ad: "Örtü", grup: "sayarken", nedenler: ["sayarken"], toplam: 30, enCok: 30 },
      { ...HAVLU, urunId: 13, ad: "Kupa", grup: "ayni_yer", nedenler: ["ayni_yer"], ayniYer: { yeni: 5, eski: 3 } },
    ],
    toplanmayan: [{ neden: "kasada_yok", urunId: 20, ad: "Vazo", nitelik: "" }, { neden: "barkod", barkod: "9990001112223", belge: 5, adet: 4 }, { neden: "gecerli", urunId: 21, ad: "Mum", nitelik: "Beyaz", belge: 6 }],
    toplanmayanSayisi: 3,
  });
  const h = html({ ilk: v });
  const t = metin(h);
  for (const x of ["en az 109, en çok 209", "Arada mal geldi · Arada satıldı", "gerçeği en çok 2 adet fazla olabilir", "1 ürün sayılırken satılmış ya da malı taşınmış olabilir", "Örtü · Mavi Toplam 30 Sayılırken satılmış olabilir", "#5 içinde bulunmadı, #3 içindeki adet kaldı", "Toplanmayanlar: 3", "Kasada karşılığı yok", "9990001112223 · sayım #5 · 4 adet", "Mum · Beyaz · sayım #6"]) assert.ok(t.includes(x), `${x}\n${t}`);
  assert.match(h, /<div[^>]*data-suphe="cok"/);
  assert.match(h, /<details[^>]*data-suphe="tek"/);
  assert.match(h, /<details[^>]*data-suphe="sayarken"/);
  assert.doesNotMatch(t, /en az 30/, "aralığı olmayan rakamın en azı ve en çoğu yazılmaz");
  assert.doesNotMatch(h, /<details[^>]* open/);
  assert.doesNotMatch(t, /kesin(?! olsun)/i);
  assert.ok(acik(h), "belirsizlik düğmeyi kapatmaz");
});

test("kasa stoğunu hiç bildirmediyse toplam yazılmaz, fark ve aralığı yazar", () => {
  const t = metin(html({ ilk: onizleme({ ozetAn: null, suphe: { cok: 1, tek: 0, sayarken: 0, ayni_yer: 0 }, satirlar: [{ ...HAVLU, sonra: null, toplam: null, bugun: null, enCok: null, enCokFark: 7, grup: "cok", nedenler: ["satis"] }] }) }));
  for (const x of ["bugünkü stok ve toplam yazılmıyor", "stok değişimi en az +5, en çok +7", "Bugünkü stok —", "Fark +5"]) assert.ok(t.includes(x), `${x}\n${t}`);
});

// ---------------------------------------------------------------- Seçim ve önizleme

test("işaret kalkınca kalanla yeniden sorulur; yanıt gelene dek düğmenin önizlemesi yoktur", async () => {
  const { onay, isaret, gecsin } = ac();
  assert.ok(onay().v);
  isaret(5, false);
  assert.equal(onay().v, null);
  await gecsin();
  assert.deepEqual(istenen(), ["4:1. bölüm"]);
  assert.ok(onay().v);
});

test("geç gelen eski yanıt, yeni seçimin önizlemesi sayılmaz", async () => {
  const bekleyen: ((r: Yanit) => void)[] = [];
  onizleYanit = () => new Promise((r) => bekleyen.push(r));
  const { onay, isaret, gecsin } = ac();
  isaret(5, false);
  mock.timers.tick(0);
  isaret(4, false);
  isaret(5, true);
  mock.timers.tick(0);
  assert.deepEqual(istenen(), ["4:1. bölüm", "5:2. bölüm"]);
  bekleyen[1]({ ok: true, data: onizleme({ oz: "b".repeat(64) }) });
  await gecsin();
  bekleyen[0]({ ok: true, data: onizleme({ oz: "c".repeat(64) }) });
  await gecsin();
  assert.equal(onay().v!.oz, "b".repeat(64));
});

test("sunucu bölümü kabul etmezse düğme kapalı durur, nedeni sayımın altında yazar", () => {
  const h = html({ ilk: onizleme({ hatalar: [[4, "bos"]], oz: "" }) });
  assert.ok(!acik(h));
  assert.match(h, /data-bolum-hatasi="bos"/);
  assert.match(metin(h), /Önce bölümleri seçin/);
});

test("hiç sayım işaretli değilse sunucuya sorulmaz, düğme kapalıdır", async () => {
  const { isaret, gecsin, onay } = ac();
  isaret(4, false);
  isaret(5, false);
  await gecsin();
  assert.deepEqual([istenen(), onay().v], [[], null]);
});

test("önizleme gelmezse neden yazar, Yeniden dene bir daha sorar", async () => {
  onizleYanit = async () => ({ ok: false, error: "Sayım #5 toplanamaz: sayfayı yenileyin" });
  const { s, gecsin, onay } = ac({ ilk: null });
  await gecsin();
  assert.equal(s.bul((e) => e.props.children === "Sayım #5 toplanamaz: sayfayı yenileyin").length, 1);
  onizleYanit = async () => ({ ok: true, data: onizleme() });
  (s.tek((e) => e.props.children === "Yeniden dene").props.onClick as () => void)();
  await gecsin();
  assert.ok(onay().v);
  assert.equal(istenen().length, 2);
});

// ---------------------------------------------------------------- Sorular

const fisUrunu = (urunId: number, adet: number, sayilan: number) => ({ urunId, ad: `Ürün ${urunId}`, nitelik: "", barkod: `869000000000${urunId}`, adet, sayilan, sayimlar: [4] });
/** 1 ve 2 numaralı ürünlerin yanıtla saklanan sorusu */
const SORULAN = [[1, 4, 4], [2, 6, 4]];

test("teslimatın ürünleri yanıttan sonra tek tek işaretlenir: liste yanıtsız belgede ve tek üründe çıkmaz, işaret sunucuya gider", async () => {
  const an = "2026-11-06T09:00:00.000Z";
  const sorular = { ayni: [], fisler: [{ belge: 91, an, urun: 2, adet: 9, tur: "mal_kabul" as const, urunler: [fisUrunu(1, 5, 4), fisUrunu(2, 4, 6)] }, { belge: 92, an, urun: 1, adet: 3, tur: "transfer" as const, urunler: [fisUrunu(3, 3, 4)] }], secilmeyen: [] };
  const ciz = (fisler: EkranSecimi["fisler"]) => html({ ekran: { ...EKRAN, baslangic: { ayni: [], fisler, secilmeyen: [] } }, ilk: onizleme({ sorular }) });
  assert.doesNotMatch(ciz([[92, "yerine"]]), /data-urun-urun/);
  const evet = ciz([[91, "yerine"]]);
  assert.equal((evet.match(/data-urun-urun="91"/g) ?? []).length, 1);
  for (const x of ["Bütün ürünler için aynı değil mi? Ürün ürün işaretleyin", "Sayımdan sonra gelen ya da sayılmayan bir rafa konan ürünleri işaretleyin", "Ürün 1 5 geldi, 4 sayıldı", "Ürün 2 4 geldi, 6 sayıldı"]) assert.ok(metin(evet).includes(x), `${x}\n${metin(evet)}`);
  const isaretli = ciz([[91, "gelen", [2]]]);
  assert.match(metin(isaretli), /1 ürün ayrı yanıtlandı Sayılan adetlerin içinde olan ürünleri işaretleyin/);
  assert.match(isaretli, /<input[^>]*data-fis-urunu="2"[^>]*checked=""|<input[^>]*checked=""[^>]*data-fis-urunu="2"/);

  // Belgeden sorulan tek ürün kalsa da işareti görünür: yoksa ekran yanıtın tersini hesaplardı
  assert.match(ciz([[92, "yerine", [3]]]), /data-urun-urun="92"/);

  const { s, gecsin } = ac({ ekran: { ...EKRAN, baslangic: { ayni: [], fisler: [[91, "yerine", [], SORULAN]], secilmeyen: [] } }, ilk: onizleme({ sorular }) });
  // Art arda işaretlerin önizlemesi bir kez istenir
  for (const urun of [1, 2, 1]) {
    (s.tek((e) => "yanit" in e.props).props.yanit as (y: unknown) => void)({ soru: "fisUrunu", belge: 91, urun });
    await gecsin(100);
  }
  assert.equal(giden.length, 0);
  await gecsin(350);
  assert.deepEqual(giden.map((x) => (x[3] as { fisler: unknown }).fisler), [[[91, "yerine", [2], SORULAN]]]);
});

test("belgenin yanıtından sonra listesine giren ürün adıyla söylenir, yanıt yeniden istenir", () => {
  const sorular = { ayni: [], fisler: [{ belge: 91, an: "2026-11-06T09:00:00.000Z", urun: 2, adet: 9, tur: "mal_kabul" as const, urunler: [fisUrunu(1, 5, 4), fisUrunu(2, 4, 6)] }], secilmeyen: [] };
  const ciz = (sorulan: number[][]) => html({ ekran: { ...EKRAN, baslangic: { ayni: [], fisler: [[91, "yerine", [1], sorulan]], secilmeyen: [] } }, ilk: onizleme({ sorular, yanitsiz: sorulan.length < 2 ? 1 : 0 }) });
  const h = ciz(SORULAN.slice(0, 1));
  assert.match(metin(h), /Önceki yanıtınız 1 ürünü kapsamıyor: Ürün 2\. Yeniden yanıtlayın; öbür ürünlerde koyduğunuz işaretler durur/);
  assert.doesNotMatch(h, /type="radio"[^>]*checked|data-urun-urun/);
  assert.ok(!acik(h));
  assert.doesNotMatch(metin(ciz(SORULAN)), /Önceki yanıtınız/);
  assert.match(ciz(SORULAN), /type="radio"[^>]*checked=""/);
});

test("soru yanıtlanmadan toplanmaz; aynı yer denince eskinin adı yenininkidir, soru yanıtıyla durur", () => {
  const sorular = { ayni: [{ eski: 4, yeni: 5, ortak: 14 }], fisler: [{ belge: 90, an: "2026-11-06T09:00:00.000Z", urun: 1, adet: 2, tur: "duzeltme" as const, urunler: [fisUrunu(1, 2, 0)] }], secilmeyen: [{ belge: 6, urun: 3 }] };
  const h = html({ ilk: onizleme({ sorular, yanitsiz: 3 }) });
  assert.ok(!acik(h));
  const t = metin(h);
  for (const x of ["Sayım #4 ve #5: 14 ürün ikisinde de var. Aynı yer iki kez mi sayıldı?", "Düzeltme girişi #90: 1 ürün, 2 adet. Sayımda eksik kalan mal mı girildi?", "Sayım #6 seçilmedi ama 3 ürünün stoğunu sonradan değiştirdi", "Önce yukarıdaki 3 soruyu yanıtlayın"]) assert.ok(t.includes(x), `${x}\n${t}`);
  assert.doesNotMatch(h, /type="radio"[^>]*checked/, "hiçbir yanıt hazır gelmez");
  const y = html({ ekran: { ...EKRAN, baslangic: { ayni: [[4, 5, "ayni"]], fisler: [[90, "gelen"]], secilmeyen: [[6, "yoksay"]] } }, ilk: onizleme({ sorular }) });
  assert.equal((y.match(/type="radio"[^>]*checked=""/g) ?? []).length, 3);
  const [eski, yeni] = [4, 5].map((id) => new RegExp(`data-bolum-yeri="${id}">.*?</button>.*?(?=<li|</ul)`).exec(y)![0]);
  assert.match(eski, /<button[^>]* disabled=""/);
  assert.match(metin(eski), /2\. bölüm Aynı yer iki kez sayıldı: toplanmaz, sayım #5 geçerli/);
  assert.doesNotMatch(yeni, /<button[^>]* disabled=""/);
  assert.match(metin(yeni), /2\. bölüm Aynı yer iki kez sayıldı: toplanmaz, sayım #4 yerine bu geçerli/);
  assert.ok(acik(y));
});

test("sayımdan sonra girilen malın sorusu türünü söyler; tamamlanmamış giriş toplamadan önce söylenir, düğmeyi kapatmaz", () => {
  const an = "2026-11-06T09:00:00.000Z";
  const v = onizleme({
    sorular: { ayni: [], fisler: [{ belge: 91, an, urun: 2, adet: 9, tur: "mal_kabul", urunler: [fisUrunu(1, 5, 4), fisUrunu(2, 4, 6)] }, { belge: 92, an, urun: 1, adet: 3, tur: "transfer", urunler: [fisUrunu(1, 3, 4)] }], secilmeyen: [] },
    acikMal: [{ belge: 93, transfer: false, urun: 12, adet: 340 }],
  });
  const h = html({ ekran: { ...EKRAN, baslangic: { ayni: [], fisler: [[91, "yerine"], [92, "gelen"]], secilmeyen: [] } }, ilk: v });
  const t = metin(h);
  for (const x of [
    "Mal kabul #91: sayılan ürünlerden 2 ürün, 9 adet sayımdan sonra girildi. Bu mal sayılırken burada mıydı?",
    "Transfer #92: sayılan ürünlerden 1 ürün, 3 adet",
    "Evet, sayılan adetlerin içinde: bir daha toplanmaz",
    "Hayır, sayımdan sonra geldi",
    "Mal kabul #93 henüz tamamlanmadı ve toplanan ürünlerden 12 ürün (340 adet) orada da okutulmuş",
  ]) assert.ok(t.includes(x), `${x}\n${t}`);
  assert.doesNotMatch(t, /eksik kalan/);
  assert.ok(acik(h));
});

test("yanıt sunucuya gider", async () => {
  const { s, gecsin } = ac({ ilk: onizleme({ sorular: { ayni: [{ eski: 4, yeni: 5, ortak: 14 }], fisler: [], secilmeyen: [] }, yanitsiz: 1 }) });
  (s.tek((e) => "yanit" in e.props).props.yanit as (y: unknown) => void)({ soru: "ayni", eski: 4, yeni: 5, yanit: "ayri" });
  await gecsin();
  assert.deepEqual((giden[0][3] as { ayni: unknown }).ayni, [[4, 5, "ayri"]]);
});

// ---------------------------------------------------------------- Onay

test("düğme görülen önizlemenin seçimini ve özetini gönderir, belgenin ekranına gider; ikinci basış gitmez", async () => {
  let ver: (r: Yanit) => void = () => {};
  toplaYanit = () => new Promise((r) => (ver = r));
  const { onay, gecsin } = ac();
  const bas = onay().onTopla;
  bas();
  onay().onTopla();
  assert.equal(giden.length, 1);
  assert.deepEqual(giden[0], ["topla", "nairobi", null, { secilen: [{ belge: 4, ad: "1. bölüm" }, { belge: 5, ad: "2. bölüm" }], ayni: [], fisler: [], secilmeyen: [] }, "a".repeat(64)]);
  ver({ ok: true, data: { id: 7 } });
  await gecsin();
  assert.deepEqual(yollar, ["/panel/magaza/sayim/7"]);
});

test("sayımlar arada değiştiyse neden yazar, önizleme ve sayfa yenilenir, yeniden basılabilir", async () => {
  toplaYanit = async () => ({ ok: false, error: "Sayımlar ya da belgeler değişti: yeniden bakıp toplayın" });
  onizleYanit = async () => ({ ok: true, data: onizleme({ oz: "d".repeat(64) }) });
  const { onay, gecsin } = ac();
  onay().onTopla();
  await gecsin();
  await gecsin();
  assert.equal(onay().hata, "Sayımlar ya da belgeler değişti: yeniden bakıp toplayın");
  assert.deepEqual(yollar, ["yenile"]);
  assert.equal(onay().v!.oz, "d".repeat(64));
});

test("bitmemiş sayım varken önizleme durur, düğme kapanır, ne yapılacağı yazar", () => {
  const yaz = (acikSayim: NonNullable<ToplamaEkrani["acik"]>, dil: "tr" | "en" = "tr") => {
    const h = html({ dil, ekran: { ...EKRAN, acik: acikSayim } });
    assert.ok(!acik(h));
    assert.match(h, /data-toplama-ozeti/);
    assert.match(h, new RegExp(`href="/panel/magaza/sayim/${acikSayim.id}"`));
    return metin(h);
  };
  assert.match(yaz({ id: 6, durum: "sayiliyor", tur: "sayim", ayniYer: true }), /Sayım #6 sürüyor\. Onu bitirip “Değiştirme” ile onaylayın\. Kasa uygulayınca burada seçilir/);
  assert.match(yaz({ id: 6, durum: "sayiliyor", tur: "sayim", ayniYer: true }, "en"), /Count #6 is still going\. Finish it and approve it with “Keep”\. You can choose it here/);
  assert.match(yaz({ id: 6, durum: "sayiliyor", tur: "bolum", ayniYer: true }), /Onu bitirip onaylayın\. Kasa uygulayınca toplayın/);
  assert.match(yaz({ id: 6, durum: "kasada", tur: "sayim", ayniYer: true }), /Kasa sayım #6 için yanıtını hazırlıyor/);
  assert.match(yaz({ id: 6, durum: "incelemede", tur: "sayim", ayniYer: true }), /“Değiştirme” ile onaylayın: stok kısa süre yalnız o sayımı gösterir, toplama bunu düzeltir/);
  assert.match(yaz({ id: 6, durum: "incelemede", tur: "sayim", ayniYer: true }, "en"), /Approve it with “Keep”/);
  assert.match(yaz({ id: 6, durum: "onaylandi", tur: "sayim", ayniYer: true }), /kasa birazdan uygulayacak/);
  const baska = yaz({ id: 6, durum: "incelemede", tur: "sayim", ayniYer: false });
  assert.doesNotMatch(baska, /Değiştirme|burada seçilir/, "başka yerin sayımı burada seçilmez");
  assert.match(yaz({ id: 9, durum: "incelemede", tur: "toplama", ayniYer: true }), /Önceki toplama \(#9\) onay bekliyor: açıp onaylayın ya da iptal edin/);
});

test("deneme, kasayı bekleyen belge, yazılacak bir şey olmaması düğmeyi kapatır; sığmayan söylenir ama kapatmaz", () => {
  const h = html({ ekran: { ...EKRAN, deneme: true } });
  assert.ok(!acik(h) && /Kasa deneme kipinde/.test(metin(h)));
  const m = html({ ilk: onizleme({ bekleyen: { id: 12, ad: "Havlu" } }) });
  assert.ok(!acik(m) && /12 numaralı belge \(Havlu\) kasayı bekliyor/.test(metin(m)));
  const y = html({ ilk: onizleme({ yazilacak: 0 }) });
  assert.ok(!acik(y) && /zaten toplanmış/.test(metin(y)));
  const k = html({ ilk: onizleme({ kalan: 800 }) });
  assert.ok(acik(k) && /800 ürün kalır: kasa uygulayınca bir kez daha toplayın/.test(metin(k)));
});

test("önceki toplamadan gelen seçim: yazılmışsa yalnız farkı yazılır, iptal edilmişse bunu söyler; açık olan için cümle yok", () => {
  assert.match(metin(html({ ekran: { ...EKRAN, onceki: 9 } })), /Seçimler önceki toplamadan \(#9\) geldi\. Yeniden toplayınca yalnız farkı yazılır/);
  const iptal = metin(html({ ekran: { ...EKRAN, onceki: 9, oncekiYazilmadi: true } }));
  assert.match(iptal, /Bölümler ve seçimler #9 numaralı toplamadan geldi\. O toplama stoğa yazılmadı/);
  assert.doesNotMatch(iptal, /yalnız farkı yazılır/);
  assert.match(metin(html({ dil: "en", ekran: { ...EKRAN, onceki: 9, oncekiYazilmadi: true } })), /come from total #9\. That total was never written to stock/);
  const acikken = metin(html({ ekran: { ...EKRAN, onceki: 9, acik: { id: 9, durum: "kasada", tur: "toplama", ayniYer: true } } }));
  assert.doesNotMatch(acikken, /yalnız farkı yazılır/, "henüz yazılmadı");
});

test("kasa geri çekilen toplamayı da uyguladıysa ekran ve belge stoğun iki kez düzeltilmiş olabileceğini söyler", () => {
  assert.doesNotMatch(html(), /data-gec-toplama/);
  const e = html({ ekran: { ...EKRAN, gec: 9 } });
  assert.match(metin(e), /#9 numaralı toplama geri çekilmişti ama kasa onu önceden uygulamış\. Stok iki kez düzeltilmiş olabilir: sayımları yeniden toplayın, düzelir/);
  assert.doesNotMatch(e, /data-gec-topla=/, "zaten o ekranda");
  const k = kartHtml({ durum: "uygulandi", toplama: { sayimlar: kart().toplama.sayimlar, gec: 9 } });
  assert.match(k, /data-gec-topla="[^"]*sayim\/topla\?yer=magaza"/);
  assert.match(metin(kartHtml({ dil: "en", durum: "uygulandi", toplama: { sayimlar: kart().toplama.sayimlar, gec: 9 } })), /Stock may have been corrected twice/);
});

// ---------------------------------------------------------------- Belgenin kartı

const kart = (ek: Partial<ComponentProps<typeof ToplamaBelgesi>> = {}): ComponentProps<typeof ToplamaBelgesi> => ({ belgeId: 7, surum: 41, durum: "incelemede", dil: "tr", yer: null, toplama: { sayimlar: [{ id: 4, bolum: "Vitrin" }, { id: 5, bolum: "Depo önü" }], engel: "kisi" }, ...ek });
const kartHtml = (ek?: Partial<ComponentProps<typeof ToplamaBelgesi>>) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: yonlendirici as never }, createElement(ToplamaBelgesi, kart(ek))));

test("kendiliğinden onaylanmayan toplama nedenini söyler; onaylamak işe yarayacaksa tek düğme", async () => {
  assert.match(metin(kartHtml()), /Toplayan kişinin yetkisi bu arada değişti/);
  for (const engel of ["deneme", "kasada_yok"] as const) assert.doesNotMatch(kartHtml({ toplama: { ...kart().toplama, engel } }), /data-toplamayi-onayla/, engel);
  const s = sahne(ToplamaBelgesi, kart(), { baglam: BAGLAM });
  (s.tek((e) => "data-toplamayi-onayla" in e.props).props.onClick as () => void)();
  await s.bekle();
  assert.deepEqual(giden, [["onayla", 7, { sayilmayanlar: "degistirme", surum: 41 }]]);
  assert.deepEqual(yollar, ["yenile"]);
});

test("kasaya giderken ne kadar süreceği, sonra yalnız bölümleri yazar; saymaya devam yoktur", () => {
  const yolda = kartHtml({ durum: "kasada", toplama: { sayimlar: kart().toplama.sayimlar } });
  assert.match(metin(yolda), /en geç 20 dakikada biter/);
  assert.doesNotMatch(yolda, /data-toplamayi-onayla/);
  const son = metin(kartHtml({ durum: "uygulandi", toplama: { sayimlar: kart().toplama.sayimlar, kalan: 800 } }));
  assert.match(son, /#4 · Vitrin .*#5 · Depo önü/);
  assert.match(son, /Sığmayan 800 ürün kaldı/);
  assert.doesNotMatch(son, /20 dakika/);
  const eylem = (toplama: boolean) => [...renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: yonlendirici as never }, createElement(SayimEylemleri, { belgeId: 7, surum: 41, durum: "incelemede", dil: "tr", toplama }))).matchAll(/data-eylem="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual([eylem(false), eylem(true)], [["devam", "iptal"], ["iptal"]]);
});

test("kapanan toplama nedenini ve ne yapılacağını söyler; yazılmayan ürün onaylandıktan sonra da görünür", () => {
  const kapanan = (engel: "kasada_yok" | "degisti", dil: "tr" | "en" = "tr") => kartHtml({ durum: "iptal", dil, toplama: { ...kart().toplama, engel, kapandi: true } });
  assert.match(metin(kapanan("degisti")), /Toplama kapandı, stok değişmedi: .*yeniden toplayın/);
  assert.match(metin(kapanan("kasada_yok")), /Toplama kapandı, stok değişmedi: ürünlerin hiçbiri kasada yok/);
  assert.match(metin(kapanan("degisti", "en")), /closed, stock hasn't changed: .*Add up again/i);
  assert.doesNotMatch(kapanan("degisti"), /data-toplamayi-onayla/);
  assert.match(metin(kartHtml({ durum: "onaylandi", toplama: { sayimlar: kart().toplama.sayimlar, yazilmayan: 3 } })), /3 ürün yazılmadı, listede “Yazılmadı” yazar\. Kasa uygulayınca yeniden toplayın/);
});

test("toplamanın iptal ve geri çekme penceresi toplamayı anlatır, sayımı değil", () => {
  const pencere = (durum: "incelemede" | "onaylandi", toplama: boolean, dil: "tr" | "en" = "tr") => {
    const s = sahne(SayimEylemleri, { belgeId: 7, surum: 41, durum, dil, toplama }, { baglam: BAGLAM });
    (s.tek((e) => e.props["data-eylem"] === (durum === "incelemede" ? "iptal" : "geri_cek")).props.onClick as () => void)();
    const d = s.tek((e) => "closeLabel" in e.props).props as { title: string; description: string };
    return `${d.title} | ${d.description}`;
  };
  assert.equal(pencere("incelemede", true), "Toplama iptal edilsin mi? | Stok değişmez, eski sayımlar olduğu gibi durur. İsterseniz yeniden toplarsınız");
  assert.match(pencere("onaylandi", true), /^Onaylı toplama geri çekilsin mi\? \| .*eski sayımlar olduğu gibi durur/);
  assert.match(pencere("incelemede", true, "en"), /^Cancel this total\? \| .*earlier counts stay as they are/);
  assert.match(pencere("onaylandi", false), /^Onaylı sayım geri çekilsin mi\?/);
});
