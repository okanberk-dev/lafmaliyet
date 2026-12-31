// Mağaza sayımı ve belge ekranları gerçek bileşenleriyle (docs/UYARILAR.md): sunucu işi yaptı, yanıtı yolda kayboldu. Ekran
// "Tamamlanamadı" ya da "Bölüm değiştirilemedi" demez, yapılmış olabileceğini ve kodu yazar; istek hiç gitmediyse "Kaydedilmedi".
// İki adımlı işlerde ilk adımın yazıldığı söylenir. Sunucu eylemleri taklit. Son test bütün mağaza ekranlarının kaynağına bakar.
// Çalıştırma: npx tsx --test tests/uyari-magaza-ekranlari.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createContext, createElement, type Context, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { toast } from "sonner";

import { notYeri } from "../src/lib/perakende/bolum-yerlesim";
import { KASA_STOK_METNI } from "../src/lib/perakende/stok-kasa";
import { kdvGorunumu } from "../src/lib/perakende/vergi";
import type { SubeDili } from "../src/lib/sube-tipi";
import { htmlText } from "./helpers/html-metin";

import { sahne, sahteOrtam, turAdi, type Sahne, type SahteOrtam } from "./helpers/kanca-sahnesi";
import { dosyaninHatalari, yazmaHatalari } from "./helpers/magaza-yazma-tarama";

const require = createRequire(import.meta.url);
const src = (p: string) => join(__dirname, "..", "src", p);
const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);

type Sonuc = Record<string, unknown> & { ok: boolean };
/** Sunucuda yapılan işler sırasıyla; `cevap` yoksa eylem yazar ve başarı döner */
const sunucu = { yazilan: [] as string[], cevap: {} as Record<string, () => Sonuc | Promise<Sonuc>> };
const eylemler = (...adlar: string[]) => Object.fromEntries(adlar.map((ad) => [ad, async () => (sunucu.cevap[ad] ?? (() => (sunucu.yazilan.push(ad), { ok: true, data: {} })))()]));
/** Sayım ekranının sunucudan okuduğuna eklenenler */
let okuma: Record<string, unknown> = {};
const kopuk = () => Promise.reject<Sonuc>(new TypeError("Failed to fetch"));
/** Ret cümlesini `error` yerine kodla ve `metin`le döndüren eylemler */
const METINLI = /^magaza(SayimiAc|SayimRafNotu|RafNotlariniTasi|SayimDosyasi|MalKabulDosyasi|IceAktarma|UrunuKaydet|UrunuArsivle|TopluUygula|IciKodlariVer)/;
/** İş sunucuda yapıldı, yanıt yolda kayboldu */
const yanitsiz = (ad: string) => (sunucu.cevap[ad] = () => (sunucu.yazilan.push(ad), kopuk()));
const P101 = "Kaydedilmedi: panel veritabanına ulaşamıyor (aylık kullanım hakkı doldu). Önceki kayıtlarınız duruyor. (P-101)";

type M = {
  bitir: typeof import("../src/components/magaza/sayim-bitir");
  ekran: typeof import("../src/components/magaza/sayim-ekrani");
  bolumOnay: typeof import("../src/components/magaza/bolum-onay-paneli");
  onay: typeof import("../src/components/magaza/sayim-onay-paneli");
  eylem: typeof import("../src/components/magaza/sayim-eylemleri");
  sil: typeof import("../src/components/magaza/sayim-sil");
  rafNotu: typeof import("../src/components/magaza/sayim-raf-notu");
  rafNotlari: typeof import("../src/components/magaza/raf-notu-listesi");
  fisEylem: typeof import("../src/components/magaza/fis-eylemleri");
  fisTamamla: typeof import("../src/components/magaza/fis-tamamla");
  fisAc: typeof import("../src/components/magaza/fis-ac-formu");
  sayimAc: typeof import("../src/components/magaza/sayim-ac-formu");
  dosya: typeof import("../src/components/magaza/sayim-dosyasi");
  acilis: typeof import("../src/components/magaza/acilis-uyarisi");
  toplama: typeof import("../src/components/magaza/toplama-belgesi");
  ice: typeof import("../src/components/magaza/ice-aktarma");
  soru: typeof import("../src/components/magaza/belge-yaniti");
  duzelt: typeof import("../src/components/magaza/barkod-duzelt-penceresi");
  bolumler: typeof import("../src/components/magaza/depo-bolumleri");
  topluBolum: typeof import("../src/components/magaza/bolum-toplu-ekle");
  bolumNotlari: typeof import("../src/components/magaza/bolum-notlari");
  etiket: typeof import("../src/components/magaza/etiket-penceresi");
  toplu: typeof import("../src/components/magaza/toplu-islem");
  arsiv: typeof import("../src/components/magaza/urun-arsiv");
  urun: typeof import("../src/components/magaza/urun-formu");
  gecis: typeof import("../src/components/ui/action-error");
};
let m: M;
let ortam: SahteOrtam;
let navigator: { onLine: boolean; userAgent: string; maxTouchPoints: number };
let acilan: { kaldir(): void }[] = [];
let yenilendi = 0;
const globaller = globalThis as unknown as Record<string, unknown>;
const eskiler = { requestAnimationFrame: globaller.requestAnimationFrame, cancelAnimationFrame: globaller.cancelAnimationFrame };

before(async () => {
  Object.assign(globalThis, { requestAnimationFrame: (fn: () => void) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout });
  sahte(require.resolve("server-only"), {});
  sahte(src("server/actions/bolum-sayimi.ts"), eylemler("bolumSayimiBolumleri", "bolumSayimiHicbirindeYok", "bolumSayimindanCikar", "bolumSayimiBastanSay"));
  sahte(
    src("server/actions/stok-belgesi.ts"),
    eylemler("stokSayimCihazlari", "stokSayiminiBitir", "stokSaymayaDevam", "stokSayiminiOnayla", "stokBelgesiniIptalEt", "stokBelgesiniGeriCek", "stokIptalOzeti", "stokTamamlamaOnizlemesi", "stokBelgesiniTamamla", "stokSayiminiAcilisaCevir", "stokSayiminiAcilisIsaretle", "stokBelgesiAc", "stokAyniBelgeNo", "stokSayimBelgesiniYanitla", "stokSayiminiSil", "stokSayiminiGeriAl"),
  );
  sahte(src("server/actions/magaza-sayim.ts"), eylemler("magazaSayimiAc"));
  sahte(src("server/actions/magaza-barkod-duzeltme.ts"), eylemler("magazaDuzeltmeUrunleri", "magazaDuzeltmeKaynagi", "magazaBarkodDuzeltmesiniOnizle", "magazaBarkoduDuzelt", "magazaBarkodDuzeltmesiniGeriAl"));
  sahte(src("server/actions/magaza-depo-bolumu.ts"), eylemler("magazaOkutmaBolumuDegistir", "magazaBolumuEkle", "magazaDepoBolumuKaydet", "magazaDepoBolumleriniEkle", "magazaDepoBolumuArsivle", "magazaDepoBolumuGeriAl"));
  sahte(src("server/actions/magaza-urun.ts"), eylemler("magazaSayimRafNotlari", "magazaSayimRafNotunuDegistir", "magazaRafNotlari", "magazaRafNotlariniTasi", "magazaUrunuKaydet", "magazaUrunuArsivle", "magazaTopluOnizle", "magazaTopluUygula", "magazaEtiketOzeti", "magazaIciKodlariVer"));
  sahte(src("server/actions/magaza-sayim-dosya.ts"), eylemler("magazaSayimDosyalari", "magazaSayimDosyasiniGeriAl", "magazaSayimDosyasiOnizle", "magazaSayimDosyasiYukle"));
  sahte(src("server/actions/magaza-mal-kabul-dosya.ts"), eylemler("magazaMalKabulDosyalari", "magazaMalKabulDosyasiniGeriAl", "magazaMalKabulDosyasiOnizle", "magazaMalKabulDosyasiYukle"));
  sahte(src("server/actions/magaza-ice-aktarma.ts"), eylemler("magazaIceAktarmaDosyasi", "magazaIceAktarmaOnizle", "magazaIceAktarmaYenidenOnizle", "magazaIceAktarmaUygula", "magazaIceAktarmaGeriAlOnizle", "magazaIceAktarmaGeriAl"));
  sahte(src("components/barkod/okutma-kutusu.tsx"), { OkutmaKutusu: () => null, OkunamayanKod: createContext(null) });
  sahte(src("components/barkod/use-barkod-okuyucu.ts"), { useBarkodOkuyucu: () => {} });
  const depo = new Map<string, unknown>();
  sahte(src("components/magaza/sayim-depo.ts"), {
    cihazKimligi: () => "tel-0123456789abcdef0001",
    depoAc: async () => ({ oku: async (k: string) => depo.get(k), yaz: async (k: string, v: unknown) => void depo.set(k, v), degistir: async (k: string, fn: (v: unknown) => unknown) => (depo.set(k, fn(depo.get(k))), depo.get(k)) }),
  });
  sahte(src("components/magaza/sayim-gonder.ts"), {
    sayimIstegi: async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ belge: BELGE, ozet: { urun: 0, adet: 0 }, urunler: [], bilinmeyenler: [], kapsamUrun: null, son: [], ...BOLUMLUK, ...okuma }) }),
  });
  m = {
    bitir: await import("../src/components/magaza/sayim-bitir"),
    ekran: await import("../src/components/magaza/sayim-ekrani"),
    bolumOnay: await import("../src/components/magaza/bolum-onay-paneli"),
    onay: await import("../src/components/magaza/sayim-onay-paneli"),
    eylem: await import("../src/components/magaza/sayim-eylemleri"),
    sil: await import("../src/components/magaza/sayim-sil"),
    rafNotu: await import("../src/components/magaza/sayim-raf-notu"),
    rafNotlari: await import("../src/components/magaza/raf-notu-listesi"),
    fisEylem: await import("../src/components/magaza/fis-eylemleri"),
    fisTamamla: await import("../src/components/magaza/fis-tamamla"),
    fisAc: await import("../src/components/magaza/fis-ac-formu"),
    sayimAc: await import("../src/components/magaza/sayim-ac-formu"),
    dosya: await import("../src/components/magaza/sayim-dosyasi"),
    acilis: await import("../src/components/magaza/acilis-uyarisi"),
    toplama: await import("../src/components/magaza/toplama-belgesi"),
    ice: await import("../src/components/magaza/ice-aktarma"),
    soru: await import("../src/components/magaza/belge-yaniti"),
    duzelt: await import("../src/components/magaza/barkod-duzelt-penceresi"),
    bolumler: await import("../src/components/magaza/depo-bolumleri"),
    topluBolum: await import("../src/components/magaza/bolum-toplu-ekle"),
    bolumNotlari: await import("../src/components/magaza/bolum-notlari"),
    etiket: await import("../src/components/magaza/etiket-penceresi"),
    toplu: await import("../src/components/magaza/toplu-islem"),
    arsiv: await import("../src/components/magaza/urun-arsiv"),
    urun: await import("../src/components/magaza/urun-formu"),
    gecis: await import("../src/components/ui/action-error"),
  };
});
after(() => void Object.assign(globalThis, eskiler));
const kur = (dil: SubeDili) => {
  navigator = { onLine: true, userAgent: "", maxTouchPoints: 0 };
  const depo = { getItem: () => null, setItem() {}, removeItem() {} };
  ortam = sahteOrtam({
    window: { location: { pathname: "/panel/magaza/sayim/31", search: "", reload() {} }, history: { replaceState() {} }, setTimeout, clearTimeout, setInterval, clearInterval, localStorage: depo, sessionStorage: depo, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) },
    document: { documentElement: { lang: dil }, visibilityState: "visible", hidden: false },
    navigator,
  });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: depo });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: depo });
};
beforeEach(() => {
  sunucu.yazilan = [];
  sunucu.cevap = {};
  okuma = {};
  yenilendi = 0;
});
const kapat = () => {
  acilan.forEach((s) => s.kaldir());
  acilan = [];
  ortam.kaldir();
};
/** Eyleme gelindiğinde cihazda internet yok: ekran önceki okumaları yaptı, istek gitmeden düşer */
const cevrimdisiYap = (eylem: string) => {
  sunucu.cevap[eylem] = kopuk;
  navigator.onLine = false;
};
afterEach(() => {
  toast.dismiss();
  kapat();
});

type Oge = ReactElement<Record<string, unknown>>;
const otur = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 1));
};
const ac = <P extends object>(Bilesen: (p: P) => React.ReactNode, props: P): Sahne<P> => {
  const s = sahne<P>(Bilesen, props, { baglam: new Map<Context<unknown>, unknown>([[AppRouterContext as Context<unknown>, { refresh: () => void yenilendi++, push() {}, replace() {} }]]) });
  acilan.push(s);
  return s;
};
/** Ekranda son yapılan iş ve son okunan uyarı satırı: aynı kaydın yeni denemesi bunlarla */
const son = { yap: async () => {}, oku: () => "" };
const cagir = async (oge: Oge | undefined | (() => Oge | undefined), ad: string, olay = "onClick", ...arg: unknown[]) => {
  son.yap = () => cagir(oge, ad, olay, ...arg);
  const e = typeof oge === "function" ? oge() : oge;
  assert.ok(e, `${ad} ekranda yok`);
  assert.ok(!e.props.disabled, `${ad} kapalı`);
  (e.props[olay] as (...a: unknown[]) => void)(...arg);
  await otur();
};
const bas = <P extends object>(s: Sahne<P>, ad: string, deger?: unknown) => cagir(() => s.bul((e) => ad in e.props && (deger === undefined || e.props[ad] === deger))[0], ad);
const formuGonder = <P extends object>(s: Sahne<P>) => cagir(() => s.bul((e) => e.type === "form")[0], "form", "onSubmit", { preventDefault() {} });
/** Öğenin ekrandaki yazısı; kodlu satırın altında Kopyala durur (metne girmez) */
const kopyalanir = (u: Oge): string => {
  const html = renderToStaticMarkup(u);
  const metin = htmlText(html.replace(/<button[\s\S]*?<\/button>/g, ""))
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .trim();
  if (/\(P-\d{3}\)$/.test(metin)) assert.match(html, /data-kopyala/, `Kopyala yok: ${metin}`);
  return metin;
};
/** Ekrandaki kırmızı satır */
const hatasi = <P extends object>(s: Sahne<P>): string => {
  son.oku = () => hatasi(s);
  const l = s.bul((e) => (turAdi(e) === "Uyari" && e.props.alert === true) || (typeof e.type === "string" && e.props.role === "alert"));
  // Onay panelinin iki penceresi (soru ve onay) aynı satırı taşır; ekranda yalnız biri açıktır
  const metinler = [...new Set(l.map(kopyalanir))];
  assert.equal(metinler.length, 1, `tek uyarı satırı: ${metinler.join(" | ")}`);
  return metinler[0];
};
/** Ekrandaki bütün kırmızı satırlar, sırayla */
const hatalari = <P extends object>(s: Sahne<P>): string[] => s.bul((e) => (turAdi(e) === "Uyari" && e.props.alert === true) || (typeof e.type === "string" && e.props.role === "alert")).map(kopyalanir);
/** Oturum bitti: eylem giriş sayfasına yönlendirir */
const yonlendir = () => Promise.reject<Sonuc>(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/giris;307;" }));
/** Ekranın içindeki bileşenin kendi sahnesi, ekranın o anki değerleriyle */
const ic = <P extends object>(s: Sahne<P>, ...proplar: string[]) => {
  const e = s.tek((x) => typeof x.type === "function" && proplar.every((p) => p in x.props));
  return ac(e.type as (p: Record<string, unknown>) => React.ReactNode, e.props);
};
const yazilan = (value: string) => ({ target: { value } });

const BELGE = { id: 31, durum: "sayiliyor", surum: 1, kapsam: "bolum", kategoriler: [], acilis: false, okutmayaAcik: true };
const BOLUMLUK = { bolumler: [{ id: 1, ad: "Raf A", arsiv: false, urun: 2, adet: 5 }, { id: 2, ad: "Raf B", arsiv: false, urun: 0, adet: 0 }], bolumsuz: { urun: 0, adet: 0 }, varsayilanBolum: null };
const cihazlar = (ek: object = {}) => () => ({ ok: true, data: { belge: { surum: 3, durum: "sayiliyor" }, cihazlar: [], kasa: "destekliyor", simdi: "2026-12-28T09:00:00.000Z", ...ek } });
const bitirAc = async (dil: SubeDili, ek: object = {}) => {
  sunucu.cevap.stokSayimCihazlari = cihazlar(ek);
  const s = ac(m.bitir.SayimBitir, { belgeId: 31, surum: 3, sube: "s", kisiId: 1, yetkili: true, dil });
  await bas(s, "data-sayim-bitir");
  return s;
};
/** Okutulmayan bir bölüm "Boş" diye yanıtlanıp bitirilir: önce yanıt, sonra bitirme yazılır */
const bosBolumluBitir = async (dil: SubeDili) => {
  const s = await bitirAc(dil, { bolumSayimi: { bolumler: [{ id: 1, ad: "Raf A", durum: "sayiliyor", okutuldu: false, yanit: null }], eklenebilir: [], yeniden: [] } });
  await cagir(s.bul((e) => "onYanit" in e.props)[0], "boş bölüm sorusu", "onYanit", 1, "bos");
  await bas(s, "data-bitir-onay");
  return s;
};
/** Raf A'da 7 okutuldu (kayıtlı 5), Raf B'de 3 kayıtlı: toplam artıyor, Raf B de sayılsın mı diye sorulur */
const ARTAN = { urunId: 7, ad: "Yastık", barkod: null, sku: null, nitelik: "", sayilan: 7, cikarildi: false, kasadaYok: false, hesap: { an: 1, beklenen: 8, adli: 8, adsiz: false, adsizBastan: false, belgeToplami: 0, bolumler: [{ id: 1, sayilan: 7, ilk: 1, kayitli: 5, mal: 7 }], oteki: [[2, 3]] } };
const bolumOnayAc = (dil: SubeDili, satirlar: object[] = []) =>
  ac(m.bolumOnay.BolumOnayPaneli, {
    belgeId: 31, surum: 3, dil, yerel: "tr-TR", egitim: false, kasa: "destekliyor",
    onay: { bolumler: [{ id: 1, ad: "Raf A", durum: "bitti", adet: 7 }], adlar: [[1, "Raf A"], [2, "Raf B"]], tamami: false, satirlar, degismeyen: 1, sigmayan: 0, eskiOkutma: 0, onceki: [], bilinmeyenler: [], hicbiriKasadaYok: false, telefonlar: [], telefonlaSayildi: false, yolda: { sayi: 0, belgeler: [] } },
  } as unknown as Parameters<typeof m.bolumOnay.BolumOnayPaneli>[0]);
/** Nedeni sorulan eylem (iptal, geri çek) ve saymaya devam */
const eylemiYap = async <P extends object>(s: Sahne<P>, eylem: string) => {
  await bas(s, "data-eylem", eylem);
  if (eylem !== "devam") await cagir(s.bul((e) => "data-neden" in e.props)[0], "neden", "onChange", yazilan("Yanlış açıldı"));
  await bas(s, "data-eylem-onay");
  return hatasi(s);
};
const DOSYA = { cihaz: "dosya-1", dosyaAdi: "sayim.csv", yukleyen: null, an: "2026-12-28T09:00:00.000Z", satir: 3, geriAlinan: 0, durum: "yuklendi" };
const SAYILAR = { toplam: 3, hata: 0, uyari: 0, gecerli: 3, yazilacak: 3, urun: 3, adet: 9, onceden: 0, bekleyen: 0, sifir: 0 };
const dosyaAc = (dil: SubeDili, tur: "sayim" | "mal_kabul") => {
  for (const ad of ["magazaSayimDosyasiOnizle", "magazaMalKabulDosyasiOnizle"]) sunucu.cevap[ad] = () => ({ ok: true, deger: { tur: "onizleme", dosyaAdi: "sayim.csv", ozet: "o", sayilar: SAYILAR, notlar: [], satirlar: [] } });
  return ac(m.dosya.SayimDosyaEkrani, { tur, subeId: "s", belgeId: 31, dil, yerel: "tr-TR", saatDilimi: "Europe/Istanbul", acik: true, dosyalar: [DOSYA] } as unknown as Parameters<typeof m.dosya.SayimDosyaEkrani>[0]);
};
const dosyaGeriAl = async (dil: SubeDili, tur: "sayim" | "mal_kabul") => {
  const s = dosyaAc(dil, tur);
  return pencereli(s, "data-dosya-geri-al", "data-dosya-geri-onay");
};
const dosyaYukle = async (dil: SubeDili, tur: "sayim" | "mal_kabul") => {
  const s = dosyaAc(dil, tur);
  await cagir(s.bul((e) => "data-dosya-input" in e.props)[0], "dosya", "onChange", { target: { files: [new File(["a;b"], "sayim.csv", { type: "text/csv" })] } });
  await bas(s, "data-dosya-yukle");
  return hatasi(s);
};
const ICE_SAYILAR = { satir: 1, yeni: 1, guncel: 0, arsivden: 0, ayni: 0, hatali: 0, uyari: 0, uyarili: 0, alanlar: {}, guncelAlanlar: {}, uyariKodlari: {}, dosyadaOlmayan: 0, temizlenen: 0, degismeyen: 0, barkod: 0, maliyet: 0, atlanan: 0 };
const iceAktarmaAc = (dil: SubeDili, durum: "taslak" | "uygulandi") =>
  ac(m.ice.IceAktarma, {
    subeId: "s", dil, yerel: "tr-TR", currency: "TRY", country: "TR", saatDilimi: "Europe/Istanbul", maliyet: false, gecmis: [],
    secili: { id: 5, aktarmaId: 5, planOzeti: "k", durum, sayilar: ICE_SAYILAR, dosyaNotlari: [], hatalar: [], uyarilar: [], degisiklikler: [], gruplar: null, dosyaAdi: "urunler.xlsx", oncekiUygulama: null, geriAlinabilir: durum === "uygulandi", raporVar: false, geriAlan: null },
  } as unknown as Parameters<typeof m.ice.IceAktarma>[0]);
/** Uygula ve geri al penceresi istekten önce kapanır: her deneme yeniden sorulur */
const pencereli = async <P extends object>(s: Sahne<P>, ac: string, onay: string) => {
  const yap = async () => {
    await bas(s, ac);
    await bas(s, onay);
    son.yap = yap;
  };
  await yap();
  return hatasi(s);
};
const fisTamamlaAc = async (dil: SubeDili, bolumSorulari: object[] = []) => {
  sunucu.cevap.stokTamamlamaOnizlemesi = () => ({ ok: true, data: { belge: { surum: 3, durum: "taslak" }, cihazlar: [], kasa: { durum: "destekliyor" }, simdi: new Date().toISOString(), ozet: { urun: 1, adet: 1 }, engeller: [], bolumSorulari } });
  const s = ac(m.fisTamamla.FisTamamla, { tur: "cikis", belgeId: 31, surum: 3, sube: "s", kisiId: 1, yetkili: true, dil });
  await bas(s, "data-fis-tamamla");
  return s;
};

/** Ekran, yanıtı kaybolan eylem ve ekranda görünen uyarı */
const sayimAcForm = (dil: SubeDili, ek: object = {}) => ac(m.sayimAc.SayimAcFormu, { sube: "s", dil, kategoriler: [], acilisSecilebilir: false, ...ek });
const numaraSec = <P extends object>(s: Sahne<P>, n: number) => cagir(() => s.bul((e) => e.props["data-yeni-numara"] === n)[0], `${n}. bölüm`, "onChange");
/** Onay panellerinin ortak sorusu kendi satırıyla */
const belgeSorusu = (dil: SubeDili) =>
  ac(function Soru() {
    const [bekliyor, basla] = m.gecis.useActionTransition();
    const s = m.soru.useBelgeSorulari({ belgeId: 31, surum: 3, dil, bekliyor, basla });
    return createElement("div", { "data-soru": "", yanitla: s.yanitla } as object, s.hata?.uyari);
  }, {});
/** Bölümü olmayan depoya mal kabul: sistemin verdiği "1. bölüm" seçili, belge açılırken kaydedilir */
const yeniBolumluFis = async (dil: SubeDili) => {
  const s = ac(m.fisAc.FisAcFormu, { tur: "mal_kabul", sube: "s", kisiId: 1, dil, ulke: "KE", numune: false, depolar: [{ id: 4, ad: "Depo" }], numaralar: { 4: { dolu: [], ayrilan: [] } } });
  await cagir(s.bul((e) => e.props.name === "kaynak" && e.props.value === "duzeltme")[0], "düzeltme", "onChange");
  await cagir(s.bul((e) => "data-not" in e.props)[0], "not", "onChange", yazilan("Koli 3"));
  await cagir(s.bul((e) => "data-yer-secimi" in e.props)[0], "yer", "onChange", yazilan("4"));
  await cagir(s.bul((e) => "data-bolum-secimi" in e.props)[0], "bölüm", "onChange", yazilan("yeni-1"));
  return s;
};
const BOLUM_SATIRI = { id: 1, ad: "Raf A", arsiv: false, urun: 0, adet: 0 };
const bolumlerAc = (dil: SubeDili) =>
  ac(m.bolumler.DepoBolumleri, { sube: "s", dil, okuyucu: false, veri: { depo: { id: 4, arsiv: false }, bolumler: [BOLUM_SATIRI], bolumsuz: { urun: 0, adet: 0, eksi: 0 } } } as unknown as Parameters<typeof m.bolumler.DepoBolumleri>[0]);
/** Ad kutusuna yazıp Enter */
const bolumEkle = async (s: ReturnType<typeof bolumlerAc>, ad: string) => {
  await cagir(s.bul((e) => "data-yeni-bolum" in e.props)[0], "yeni bölüm adı", "onChange", yazilan(ad));
  await cagir(() => s.bul((e) => "data-bolum-ekle-formu" in e.props)[0], "bölüm ekle", "onSubmit", { preventDefault() {} });
};
const VERGI = kdvGorunumu("TR", "tr", null);
const URUN_ORTAK = { subeId: "s", currency: "TRY", yerel: "tr-TR", kesir: 2, maliyet: false, kategoriOnerileri: [], vergi: VERGI, azVarsayilan: 5, okuyucu: false };
const KAYITLI_URUN = { id: 5, subeId: "s", ad: "Yastık", barkod: null, sku: null, grupKodu: null, nitelikler: [], kategoriYolu: null, satisBirimi: "adet", fiyat: 15000, listeFiyati: null, vergiKodu: null, azEsigi: null, aktif: true, rev: 1 };
const urunFormu = (dil: SubeDili, urun?: object) => ac(m.urun.UrunFormu, { ...URUN_ORTAK, dil, urun } as unknown as Parameters<typeof m.urun.UrunFormu>[0]);
const yeniUrun = async (dil: SubeDili) => {
  const s = urunFormu(dil);
  await cagir(s.bul((e) => e.props["data-alan"] === "ad")[0], "ürün adı", "onChange", yazilan("Yastık"));
  await cagir(s.bul((e) => e.props["data-alan"] === "fiyat")[0], "fiyat", "onChange", yazilan("150"));
  await formuGonder(s);
  return s;
};
const topluAc = async (dil: SubeDili) => {
  sunucu.cevap.magazaTopluOnizle = () => ({ ok: true, onizleme: { toplam: 1, degisecek: 1, atlanan: {}, satirlar: [], hedef: [[5, 1]] } });
  const s = ac(m.toplu.TopluIslem, { open: true, onClose() {}, subeId: "s", dil, yerel: "tr-TR", currency: "TRY", kesir: 2, hedef: { tur: "secim", ids: [5] }, vergi: VERGI, azVarsayilan: 5 } as unknown as Parameters<typeof m.toplu.TopluIslem>[0]);
  await cagir(s.bul((e) => "data-toplu-deger" in e.props)[0], "değer", "onChange", yazilan("10"));
  await bas(s, "data-toplu-onizle");
  return s;
};
const etiketAc = async (dil: SubeDili) => {
  sunucu.cevap.magazaEtiketOzeti = () => ({ ok: true, ozet: { urun: 1, arsiv: 0, fiyatsiz: [], satisDisi: 0, indirimli: 0, adet: null, sorunlar: [{ id: 5, ad: "Yastık", nitelik: "", barkod: null, kisalan: [], karakter: false }] } });
  const d = ac(m.etiket.EtiketDugmesi, { subeId: "s", dil, yerel: "tr-TR", hedef: { ids: [5] } } as unknown as Parameters<typeof m.etiket.EtiketDugmesi>[0]);
  await bas(d, "data-etiket-ac");
  const s = ic(d, "hedef", "onClose");
  await otur();
  return s;
};

const EKRANLAR: [ad: string, eylem: string, yap: (dil: SubeDili) => Promise<string>][] = [
  ["sayımı bitir", "stokSayiminiBitir", async (dil) => {
    const s = await bitirAc(dil);
    await bas(s, "data-bitir-onay");
    return hatasi(s);
  }],
  ["bitirmeden önce boş bölüm yanıtı", "bolumSayimiBolumleri", async (dil) => {
    const s = await bosBolumluBitir(dil);
    return hatasi(s);
  }],
  ["baştan sayılacak ürün hiçbirinde yok", "bolumSayimiHicbirindeYok", async (dil) => {
    const s = await bitirAc(dil, { bolumSayimi: { bolumler: [], eklenebilir: [], yeniden: [{ urunId: 7, ad: "Yastık", nitelik: "", tamam: false, yok: false }] } });
    await cagir(s.bul((e) => "onYok" in e.props)[0], "hiçbirinde yok", "onYok", 7, true);
    return hatasi(s);
  }],
  ["okutmaların bölümünü değiştir", "magazaOkutmaBolumuDegistir", async (dil) => {
    const s = ac(m.ekran.SayimEkrani, { sube: "s", kisiId: 1, belge: BELGE, dil, okuyucu: false, bolumler: BOLUMLUK } as unknown as Parameters<typeof m.ekran.SayimEkrani>[0]);
    await otur();
    await cagir(s.bul((e) => typeof e.props.onTasi === "function" && "satirlar" in e.props)[0], "başka bölüme", "onTasi", 1);
    await cagir(s.bul((e) => "haric" in e.props && "onSec" in e.props)[0], "bölüm seçimi", "onSec", 2);
    const oku = () => hatasi(ic(s, "haric", "onSec"));
    const metin = oku();
    son.oku = oku;
    return metin;
  }],
  ["bölüm sayımını onayla", "stokSayiminiOnayla", async (dil) => {
    const s = bolumOnayAc(dil);
    await bas(s, "data-onayla");
    await bas(s, "data-onay-onay");
    return hatasi(s);
  }],
  ["bölüm sayımını yeniden okutmaya aç", "stokSaymayaDevam", async (dil) => {
    const s = bolumOnayAc(dil, [ARTAN]);
    await bas(s, "data-baska-bolum", 2);
    await bas(s, "data-soru-onay");
    return hatasi(s);
  }],
  ["sayımı onayla", "stokSayiminiOnayla", async (dil) => {
    const s = ac(m.onay.SayimOnayPaneli, { belgeId: 31, surum: 3, dil, ozet: { farkOlan: 1, eksik: 1, fazla: 0, sayilmayan: 0, sayilmayanBeklenen: 0 }, egitim: false, kasa: "destekliyor" } as Parameters<typeof m.onay.SayimOnayPaneli>[0]);
    await bas(s, "data-onayla");
    await bas(s, "data-onay-onay");
    return hatasi(s);
  }],
  ["saymaya devam", "stokSaymayaDevam", (dil) => eylemiYap(ac(m.eylem.SayimEylemleri, { belgeId: 31, surum: 3, durum: "incelemede", dil }), "devam")],
  ["sayımı iptal et", "stokBelgesiniIptalEt", (dil) => eylemiYap(ac(m.eylem.SayimEylemleri, { belgeId: 31, surum: 3, durum: "incelemede", dil }), "iptal")],
  ["sayımı geri çek", "stokBelgesiniGeriCek", (dil) => eylemiYap(ac(m.eylem.SayimEylemleri, { belgeId: 31, surum: 3, durum: "onaylandi", dil }), "geri_cek")],
  ["sayımı sil", "stokSayiminiSil", async (dil) => {
    const s = ac(m.sil.SayimSil, { belgeId: 31, uygulandi: true, dil });
    await bas(s, "data-sayim-sil");
    await bas(s, "data-sayim-sil-onay");
    return hatasi(s);
  }],
  ["silinen sayımı geri al", "stokSayiminiGeriAl", async (dil) => {
    const s = ac(m.sil.SayimGeriAl, { belgeId: 31, dil });
    await bas(s, "data-sayim-geri-al");
    return hatasi(s);
  }],
  ["açılış sayımına çevir", "stokSayiminiAcilisaCevir", async (dil) => {
    const s = ac(m.acilis.AcilisUyarisi, { belgeId: 31, surum: 3, dil, cevrilebilir: true });
    await bas(s, "data-acilisa-cevir");
    await bas(s, "data-acilisa-cevir-onay");
    return hatasi(s);
  }],
  ["açılış sayımı olarak işaretle", "stokSayiminiAcilisIsaretle", async (dil) => {
    const s = ac(m.acilis.AcilisUyarisi, { belgeId: 31, surum: 3, dil, cevrilebilir: true, isaret: true });
    await bas(s, "data-acilisa-cevir");
    await bas(s, "data-acilisa-cevir-onay");
    return hatasi(s);
  }],
  ["önceki sayımların toplamasını onayla", "stokSayiminiOnayla", async (dil) => {
    const s = ac(m.toplama.ToplamaBelgesi, { belgeId: 31, surum: 3, durum: "incelemede", dil, yer: null, toplama: { engel: "urunler", kapandi: false, sayimlar: [], kalan: 0, yazilmayan: 0, gec: null } } as unknown as Parameters<typeof m.toplama.ToplamaBelgesi>[0]);
    await bas(s, "data-toplamayi-onayla");
    return hatasi(s);
  }],
  ["sayım aç", "magazaSayimiAc", async (dil) => {
    const s = sayimAcForm(dil);
    await numaraSec(s, 1);
    await formuGonder(s);
    return hatasi(s);
  }],
  ["sayımdan sonra tamamlanan belgenin yanıtı", "stokSayimBelgesiniYanitla", async (dil) => {
    const s = belgeSorusu(dil);
    await cagir(() => s.bul((e) => "data-soru" in e.props)[0], "belge sorusu", "yanitla", 40, true);
    // Uyarı öğe olarak döner: kendi sahnesinde okunur
    const oku = () => hatasi(ac(({ c }: { c: ReactElement }) => c, { c: s.bul((e) => "data-soru-hatasi" in e.props)[0] }));
    const metin = oku();
    son.oku = oku;
    return metin;
  }],
  ["sayımda yanlış raf notunu değiştir", "magazaSayimRafNotunuDegistir", async (dil) => {
    sunucu.cevap.magazaSayimRafNotlari = () => ({ ok: true, raflar: ["R1"], urunler: [{ urunId: 7, ad: "Yastık", nitelik: "", raflar: ["R1"] }] });
    const s = ac(m.rafNotu.SayimRafNotu, { belgeId: 31, dil, okuyucu: false });
    await bas(s, "data-raf-notunu-degistir");
    await cagir(s.bul((e) => "data-raf-notu-eski" in e.props)[0], "yanlış raf", "onChange", yazilan("R1"));
    await cagir(s.bul((e) => "data-raf-notu-yeni" in e.props)[0], "doğru raf", "onChange", yazilan("R2"));
    await bas(s, "data-raf-notu-onay");
    return hatasi(s);
  }],
  ["transferin raf notlarını taşı", "magazaRafNotlariniTasi", async (dil) => {
    sunucu.cevap.magazaRafNotlari = () => ({ ok: true, urunler: [{ urunId: 7, ad: "Yastık", nitelik: "", raflar: ["R1"] }] });
    const s = ac(m.rafNotlari.RafNotlariniTasi, { belgeId: 31, n: 1, dil });
    await bas(s, "data-raf-notlarini-tasi");
    await bas(s, "data-raf-notu-onay");
    return hatasi(s);
  }],
  ["belge aç", "stokBelgesiAc", async (dil) => {
    const s = ac(m.fisAc.FisAcFormu, { tur: "transfer", sube: "s", kisiId: 1, dil, ulke: "KE", numune: false, depolar: [{ id: 4, ad: "Depo" }] });
    await formuGonder(s);
    return hatasi(s);
  }],
  ["belge açarken yeni bölüm", "magazaBolumuEkle", async (dil) => {
    const s = await yeniBolumluFis(dil);
    await formuGonder(s);
    return hatasi(s);
  }],
  ["belgeyi iptal et", "stokBelgesiniIptalEt", (dil) => eylemiYap(ac(m.fisEylem.FisEylemleri, { tur: "mal_kabul", belgeId: 31, surum: 3, durum: "taslak", dil }), "iptal")],
  ["belgeyi geri çek", "stokBelgesiniGeriCek", (dil) => eylemiYap(ac(m.fisEylem.FisEylemleri, { tur: "mal_kabul", belgeId: 31, surum: 3, durum: "onaylandi", dil }), "geri_cek")],
  ["belgeyi tamamla", "stokBelgesiniTamamla", async (dil) => {
    const s = await fisTamamlaAc(dil);
    await bas(s, "data-tamamla-onay");
    return hatasi(s);
  }],
  ["belgede hangi bölümden alındı", "magazaOkutmaBolumuDegistir", async (dil) => {
    // Yanıt kaybolunca sorular yeniden okunur; o da okunamıyor: yazıldığı bilinmiyor
    const s = await fisTamamlaAc(dil, [{ urunId: 7, ad: "Yastık", adet: 1, bolumler: [{ id: 1, ad: "Raf A" }, { id: 2, ad: "Raf B" }] }]);
    sunucu.cevap.stokTamamlamaOnizlemesi = kopuk;
    const soru = ic(s, "sorular");
    await bas(soru, "data-bolum-yanit-secenegi", 1);
    return hatasi(soru);
  }],
  ["ürün dosyasını uygula", "magazaIceAktarmaUygula", (dil) => pencereli(iceAktarmaAc(dil, "taslak"), "data-ice-uygula", "data-ice-onay")],
  ["ürün aktarmasını geri al", "magazaIceAktarmaGeriAl", (dil) => {
    sunucu.cevap.magazaIceAktarmaGeriAlOnizle = () => ({ ok: true, deger: { aktarmaId: 5, planOzeti: "g", geriDonen: 0, arsivlenen: 1, atlanan: { degisti: 0, cakisma: 0, stok: 0 }, atlananlar: [] } });
    return pencereli(iceAktarmaAc(dil, "uygulandi"), "data-ice-geri-al", "data-ice-geri-onay");
  }],
  ["bölüm ekle", "magazaDepoBolumuKaydet", async (dil) => {
    const s = bolumlerAc(dil);
    await bolumEkle(s, "Raf 9");
    // Eklenemeyen bölüm listede adıyla durur
    const oku = () => {
      const metin = hatasi(s);
      assert.match(metin, /^Raf 9: /);
      return metin.slice("Raf 9: ".length);
    };
    const metin = oku();
    son.oku = oku;
    return metin;
  }],
  ["bölümün adını değiştir", "magazaDepoBolumuKaydet", async (dil) => {
    const s = bolumlerAc(dil);
    await bas(s, "data-bolum-duzenle");
    await cagir(() => s.bul((e) => e.type === "form" && e.props["data-ad-yeri"] === 1)[0], "ad formu", "onSubmit", { preventDefault() {} });
    return hatasi(s);
  }],
  ["bölümü arşivle", "magazaDepoBolumuArsivle", async (dil) => {
    const s = bolumlerAc(dil);
    await bas(s, "data-bolum-arsiv");
    return hatasi(s);
  }],
  ["birkaç bölümü birden ekle", "magazaDepoBolumleriniEkle", async (dil) => {
    const s = ac(m.topluBolum.BolumTopluEkle, { sube: "s", depo: 4, dil, mevcut: [], okutma: null });
    await bas(s, "data-toplu-ac");
    await cagir(s.bul((e) => "data-toplu-adlar" in e.props)[0], "adlar", "onChange", yazilan("Raf 1\nRaf 2"));
    await formuGonder(s);
    return hatasi(s);
  }],
  ["raf notundan bölüm aç", "magazaDepoBolumuKaydet", async (dil) => {
    const s = ac(m.bolumNotlari.BolumNotlari, { sube: "s", depo: 4, dil, notlar: [{ yer: "r1", ad: "R1", urun: 2 }], bolumler: [] });
    await bas(s, "data-nottan-bolum");
    return hatasi(s);
  }],
  ["yeni ürün", "magazaUrunuKaydet", async (dil) => hatasi(await yeniUrun(dil))],
  ["ürünü düzenle", "magazaUrunuKaydet", async (dil) => {
    const s = urunFormu(dil, KAYITLI_URUN);
    await formuGonder(s);
    return hatasi(s);
  }],
  ["ürünü arşivle", "magazaUrunuArsivle", async (dil) => {
    const s = ac(m.arsiv.UrunArsivDugmesi, { subeId: "s", id: 5, rev: 1, arsivde: false, dil });
    await bas(s, "data-arsiv-dugmesi");
    await bas(s, "data-arsiv-onay");
    return hatasi(s);
  }],
  ["ürünlerde toplu işlem", "magazaTopluUygula", async (dil) => {
    const s = await topluAc(dil);
    await bas(s, "data-toplu-uygula");
    return hatasi(s);
  }],
  ["barkodsuz ürünlere kod ver", "magazaIciKodlariVer", async (dil) => {
    const s = await etiketAc(dil);
    await bas(s, "data-kod-ver");
    return hatasi(s);
  }],
  ...(["sayim", "mal_kabul"] as const).flatMap((tur): typeof EKRANLAR => {
    const b = tur === "sayim" ? "magazaSayimDosyasi" : "magazaMalKabulDosyasi";
    return [
      [`${tur}: dosyayı yükle`, `${b}Yukle`, (dil) => dosyaYukle(dil, tur)],
      [`${tur}: dosyayı geri al`, `${b}niGeriAl`, (dil) => dosyaGeriAl(dil, tur)],
    ];
  }),
];

for (const [ad, eylem, yap] of EKRANLAR)
  test(`${ad}: yanıt kaybolunca 'yapılmış olabilir' ve kod, istek hiç gitmediyse 'Kaydedilmedi'`, async () => {
    // Uyarı sayfanın dilinde kurulur; İngilizce mağazada sayfa Türkçe olsa da İngilizce gösterilir
    for (const [sayfa, dil] of [["tr", "tr"], ["en", "en"], ["tr", "en"]] as const) {
      kur(sayfa);
      sunucu.yazilan = [];
      sunucu.cevap = {};
      yanitsiz(eylem);
      assert.match(await yap(dil), dil === "tr" ? /^Panelden yanıt gelmedi; kayıt yapılmış olabilir\. .+\(P-202\)$/ : /^No answer from the panel; it may have been saved\. .+\(P-202\)$/, `sayfa ${sayfa}, mağaza ${dil}`);
      assert.deepEqual(sunucu.yazilan.filter((x) => x === eylem), [eylem]);
      kapat();
    }
    kur("tr");
    sunucu.cevap = {};
    cevrimdisiYap(eylem);
    assert.match(await yap("tr"), /^Kaydedilmedi: .*\(P-201\)$/, "istek gitmedi");
    kapat();
    // Sunucunun söylediği neden ve kod da ekranda kalır
    kur("en");
    sunucu.cevap = {};
    sunucu.cevap[eylem] = () => (METINLI.test(eylem) ? { ok: false, kod: "genel", metin: P101 } : { ok: false, error: P101 });
    assert.match(await yap("en"), /^Not saved: .*\(P-101\)$/, "sunucunun ret cümlesi");
  });

/** Yanıtı gelmeyen onaydan sonra düğme "Yeniden yükle"dir (aşağıdaki test): pencerede ikinci deneme olmaz */
const DENENMEZ = new Set(["bölüm sayımını onayla", "bölüm sayımını yeniden okutmaya aç"]);

test("yanıtı gelmeyen iş çevrimdışı yeniden denenince 'yapılmış olabilir' satırı kalır; önce hiç gitmediyse yeni sonuç yazılır", async () => {
  for (const [ad, eylem, yap] of EKRANLAR) {
    if (DENENMEZ.has(ad)) continue;
    kur("tr");
    sunucu.cevap = {};
    yanitsiz(eylem);
    assert.match(await yap("tr"), /kayıt yapılmış olabilir\. .+\(P-202\)$/, ad);
    cevrimdisiYap(eylem);
    await son.yap();
    assert.match(son.oku(), /kayıt yapılmış olabilir\. .+\(P-202\)$/, `${ad}: hiç gitmeyen deneme ilk isteğin sonucunu bildirmez`);
    navigator.onLine = true;
    sunucu.cevap[eylem] = () => (METINLI.test(eylem) ? { ok: false, kod: "genel", metin: P101 } : { ok: false, error: P101 });
    await son.yap();
    assert.match(son.oku(), /\(P-202\)$/, `${ad}: sunucunun kesin reddi de`);
    kapat();

    kur("tr");
    sunucu.cevap = {};
    cevrimdisiYap(eylem);
    assert.match(await yap("tr"), /\(P-201\)$/, ad);
    navigator.onLine = true;
    yanitsiz(eylem);
    await son.yap();
    assert.match(son.oku(), /kayıt yapılmış olabilir\. .+\(P-202\)$/, `${ad}: istek bu kez gitti`);
    kapat();
  }
  kur("tr");
});

test("ürün dosyası uygulanırken yanıt gelmedi: ardından düşen dosya indirme satırı silmez", async () => {
  kur("tr");
  yanitsiz("magazaIceAktarmaUygula");
  const s = iceAktarmaAc("tr", "taslak");
  assert.match(await pencereli(s, "data-ice-uygula", "data-ice-onay"), /\(P-202\)$/);
  for (const yanit of [kopuk, () => ({ ok: false, kod: "genel", metin: P101 }), () => ({ ok: false, kod: "yok", metin: "Dosya bulunamadı" })]) {
    sunucu.cevap.magazaIceAktarmaDosyasi = yanit;
    await bas(s, "data-ice-katalog-indir");
    assert.match(hatasi(s), /kayıt yapılmış olabilir\. .+\(P-202\)$/);
  }
});

// ---------------------------------------------------------------- Belge açma

const fisAcForm = (dil: SubeDili, tur: "transfer" | "mal_kabul") => ac(m.fisAc.FisAcFormu, { tur, sube: "s", kisiId: 1, dil, ulke: "KE", numune: false, depolar: tur === "transfer" ? [{ id: 4, ad: "Depo" }] : [] });
const listeNotu = <P extends object>(s: Sahne<P>) => s.bul((e) => "data-listeye-bakin" in e.props);

test("belge aç: sonuç belirsizken önce listeye bakması söylenir; form değişse de uyarı ve liste bağlantısı durur", async () => {
  for (const [dil, not, yol] of [["tr", "Yeniden denemeden önce listeye bakın: belge açılmış olabilir", "/panel/magaza/depo-transferi"], ["en", "Check the list before you try again: the document may already be there", "/panel/magaza/depo-transferi"]] as const) {
    kur(dil);
    sunucu.cevap = {};
    const s = fisAcForm(dil, "transfer");
    // Kesin sonuçta bakılacak bir şey yok
    cevrimdisiYap("stokBelgesiAc");
    await formuGonder(s);
    assert.match(hatasi(s), /\(P-201\)$/);
    assert.equal(listeNotu(s).length, 0);
    navigator.onLine = true;
    yanitsiz("stokBelgesiAc");
    await formuGonder(s);
    assert.match(hatasi(s), /\(P-202\)$/);
    const [n] = listeNotu(s);
    assert.ok(renderToStaticMarkup(n).includes(not), renderToStaticMarkup(n));
    assert.ok(renderToStaticMarkup(n).includes(`href="${yol}"`));
    // Not yazmak ilk belgeyi yok etmez: uyarı durmazsa aynı mal için ikinci belge habersiz açılır
    await cagir(s.bul((e) => "data-not" in e.props)[0], "not", "onChange", yazilan("Koli 3"));
    assert.match(hatasi(s), /\(P-202\)$/);
    assert.equal(listeNotu(s).length, 1);
    cevrimdisiYap("stokBelgesiAc");
    await formuGonder(s);
    assert.match(hatasi(s), /\(P-202\)$/, "hiç gitmeyen deneme ilk belgenin sonucu değildir");
    assert.equal(listeNotu(s).length, 1);
    // Belge açıldı: Next formu saklar, dönen kişi eski uyarıyı görmez
    navigator.onLine = true;
    sunucu.cevap.stokBelgesiAc = () => ({ ok: true, data: { id: 41 } });
    await formuGonder(s);
    assert.equal(s.bul((e) => e.props.role === "alert" || (turAdi(e) === "Uyari" && e.props.alert === true)).length, 0);
    assert.equal(listeNotu(s).length, 0);
    kapat();
  }
  kur("tr");
});

test("numaralı mal kabul: yanıtı gelmeyen açılıştan sonra belge numarası denetimi de düşerse 'yapılmış olabilir' kalır", async () => {
  kur("tr");
  sunucu.cevap.stokAyniBelgeNo = () => ({ ok: true, data: [] });
  yanitsiz("stokBelgesiAc");
  const s = fisAcForm("tr", "mal_kabul");
  await cagir(s.bul((e) => e.props.name === "kaynak" && e.props.value === "ithalat")[0], "ithalat", "onChange");
  await cagir(s.bul((e) => "data-belge-no" in e.props)[0], "belge no", "onChange", yazilan("GB-1"));
  await formuGonder(s);
  assert.match(hatasi(s), /\(P-202\)$/);
  // Bilgisi değişen form yeni istektir: belge numarası yeniden sorulur
  await cagir(s.bul((e) => "data-belge-no" in e.props)[0], "belge no", "onChange", yazilan("GB-2"));
  sunucu.cevap.stokAyniBelgeNo = kopuk;
  navigator.onLine = false;
  await formuGonder(s);
  assert.match(hatasi(s), /kayıt yapılmış olabilir\. .+\(P-202\)$/);
  assert.equal(listeNotu(s).length, 1);
  // Belge numarası bulundu: uyarı da listeye bakma notu da durur
  navigator.onLine = true;
  sunucu.cevap.stokAyniBelgeNo = () => ({ ok: true, data: [{ id: 40 }] });
  await formuGonder(s);
  assert.equal(s.bul((e) => "data-ayni-belge-no" in e.props).length, 1);
});

// ---------------------------------------------------------------- Barkodu düzeltme

const URUN = { id: 8, ad: "Yorgan", nitelik: "", barkod: "111", sku: null, engel: null };
const duzeltPenceresi = async (dil: SubeDili) => {
  sunucu.cevap.magazaDuzeltmeUrunleri = () => ({ ok: true, data: { urunler: [URUN], fazla: false, kodla: true } });
  sunucu.cevap.magazaBarkodDuzeltmesiniOnizle = () => ({ ok: true, data: { kod: "999", urun: URUN, okutma: 1, adet: 2, once: 0, sonra: 2 } });
  const s = ac(m.duzelt.BarkodDuzeltPenceresi, { dil, belgeId: 31, konu: { kod: "999" }, konuAdi: "999", okuyucu: false, bekleyenleriGonder: async () => true, onKapat() {}, onDuzeldi() {} });
  await duzeltAra(s);
  return s;
};
const duzeltAra = <P extends object>(s: Sahne<P>) => cagir(() => s.bul((e) => "onOkut" in e.props)[0], "okutma kutusu", "onOkut", { kod: "111", kaynak: "klavye" });

test("barkodu düzelt: yanıt kaybolunca yeniden denemesi ve kod yazılır, satır sonraki denemede de durur; istek gitmediyse 'Kaydedilmedi'", async () => {
  for (const [dil, yanitsizi, gitmedi, kesinRet] of [
    ["tr", "Yanıt gelmedi. Yeniden deneyin: aynı düzeltme iki kez yapılmaz (P-202)", /^Kaydedilmedi: .*\(P-201\)$/, "Belge kapanmış"],
    ["en", "No reply. Try again: the same correction is never made twice (P-202)", /^Not saved: .*\(P-201\)$/, "That did not work: try again"],
  ] as const) {
    kur(dil);
    sunucu.cevap = {};
    const s = await duzeltPenceresi(dil);
    cevrimdisiYap("magazaBarkoduDuzelt");
    await bas(s, "data-barkod-duzelt-onay");
    assert.match(hatasi(s), gitmedi);
    navigator.onLine = true;
    yanitsiz("magazaBarkoduDuzelt");
    await bas(s, "data-barkod-duzelt-onay");
    assert.equal(hatasi(s), yanitsizi);
    cevrimdisiYap("magazaBarkoduDuzelt");
    await bas(s, "data-barkod-duzelt-onay");
    assert.equal(hatasi(s), yanitsizi, "hiç gitmeyen deneme ilk isteğin sonucunu bildirmez");
    navigator.onLine = true;
    // Sunucunun kesin reddi kaydın bugünkü durumudur
    sunucu.cevap.magazaBarkoduDuzelt = () => ({ ok: false, error: "Belge kapanmış", kesin: true });
    await bas(s, "data-barkod-duzelt-onay");
    assert.equal(hatasi(s), kesinRet);
    // Kesin olmayan sunucu hatası kendi nedenini ve kodunu yazar
    sunucu.cevap.magazaBarkoduDuzelt = () => ({ ok: false, error: P101, kesin: false });
    await bas(s, "data-barkod-duzelt-onay");
    assert.match(hatasi(s), /\(P-101\)$/);
    kapat();
  }
  kur("tr");
});

test("barkodu düzelt: ürün araması ve önizleme okunamayınca neden ve kod yazılır, 'kaydedilmedi' denmez", async () => {
  for (const eylem of ["magazaDuzeltmeUrunleri", "magazaBarkodDuzeltmesiniOnizle"]) {
    kur("tr");
    sunucu.cevap = {};
    const s = await duzeltPenceresi("tr");
    sunucu.cevap[eylem] = kopuk;
    await duzeltAra(s);
    assert.match(hatasi(s), /\(P-202\)$/, eylem);
    assert.doesNotMatch(hatasi(s), /aydedil|yapılmış olabilir/, eylem);
    navigator.onLine = false;
    await duzeltAra(s);
    assert.match(hatasi(s), /\(P-201\)$/, eylem);
    kapat();
  }
  kur("tr");
});

test("düzeltmeyi geri al: yanıt kaybolur ve düzeltme listede durursa yeniden denemesi ve kod yazılır; istek gitmediyse 'Kaydedilmedi'", async () => {
  const geriAl = <P extends object>(s: Sahne<P>) =>
    cagir(() => (s.tek((e) => "duzeltmeler" in e.props).props.eylem as (d: unknown) => Oge)(DUZELTME), "geri al");
  const DUZELTME = { id: "d1", kod: "999", urunId: 7, urun: "Yastık", nitelik: "", adet: 2, kisi: "A" };
  kur("tr");
  okuma = { duzeltmeler: [DUZELTME] };
  const s = ac(m.ekran.SayimEkrani, { sube: "s", kisiId: 1, belge: BELGE, dil: "tr", okuyucu: false, bolumler: BOLUMLUK } as unknown as Parameters<typeof m.ekran.SayimEkrani>[0]);
  await otur();
  cevrimdisiYap("magazaBarkodDuzeltmesiniGeriAl");
  await geriAl(s);
  assert.match(hatasi(s), /^Kaydedilmedi: .*\(P-201\)$/);
  navigator.onLine = true;
  yanitsiz("magazaBarkodDuzeltmesiniGeriAl");
  await geriAl(s);
  assert.equal(hatasi(s), "Yanıt gelmedi. Yeniden deneyin: aynı düzeltme iki kez yapılmaz (P-202)");
  cevrimdisiYap("magazaBarkodDuzeltmesiniGeriAl");
  await geriAl(s);
  assert.match(hatasi(s), /\(P-202\)$/);
  // Liste ancak sonraki yenilemede okundu ve düzeltme orada yok: "yeniden deneyin" diyecek satır kalmadı
  navigator.onLine = true;
  okuma = { duzeltmeler: [{ ...DUZELTME, id: "d2" }] };
  yanitsiz("magazaBarkodDuzeltmesiniGeriAl");
  await cagir(() => (s.tek((e) => "duzeltmeler" in e.props).props.eylem as (d: unknown) => Oge)({ ...DUZELTME, id: "d2" }), "öbürünü geri al");
  assert.match(hatasi(s), /\(P-202\)$/, "öbürünün kendi satırı");
  okuma = { duzeltmeler: [DUZELTME] };
  // Listeden kalktıysa geri alınmıştır: uyarı kalkar
  navigator.onLine = true;
  okuma = { duzeltmeler: [] };
  await geriAl(s);
  assert.equal(s.bul((e) => e.props.role === "alert" || (turAdi(e) === "Uyari" && e.props.alert === true)).length, 0);
});

// ---------------------------------------------------------------- İki adımlı işler

type Bildirim = { type?: string; title?: unknown; description?: unknown };
const sonBildirimler = (gecmis: number) => (toast.getHistory() as Bildirim[]).slice(gecmis);

test("sayımı bitir: bölüm yanıtları yazıldı, bitirme düştü → önce yazılan, sonra neden; ilk adım düşerse yalnız neden", async () => {
  for (const [dil, once] of [["tr", "Bölüm yanıtları kaydedildi, sayım bitirilirken sorun çıktı. "], ["en", "The section answers were saved; something failed while finishing the count. "]] as const) {
    kur(dil);
    sunucu.yazilan = [];
    sunucu.cevap.stokSayiminiBitir = () => ({ ok: false, error: P101 });
    let metin = hatasi(await bosBolumluBitir(dil));
    assert.ok(metin.startsWith(once) && metin.endsWith("(P-101)"), metin);
    assert.deepEqual(sunucu.yazilan, ["bolumSayimiBolumleri"]);
    yanitsiz("stokSayiminiBitir");
    metin = hatasi(await bosBolumluBitir(dil));
    assert.ok(metin.startsWith(once) && metin.endsWith("(P-202)"), metin);
    // Bölüm yanıtı yoksa ya da ilk adım düştüyse önce yazılan bir şey yoktur
    const s = await bitirAc(dil);
    await bas(s, "data-bitir-onay");
    assert.doesNotMatch(hatasi(s), /Bölüm yanıtları|section answers/);
    sunucu.yazilan = [];
    sunucu.cevap.bolumSayimiBolumleri = () => ({ ok: false, error: P101 });
    assert.doesNotMatch(hatasi(await bosBolumluBitir(dil)), /Bölüm yanıtları|section answers/);
    assert.deepEqual(sunucu.yazilan, [], "bitirme hiç istenmedi");
    delete sunucu.cevap.bolumSayimiBolumleri;
    kapat();
  }
  kur("tr");
});

test("okutmaya dön ve bölüm ekle: sayım açıldı, bölüm eklenemedi → pencere kapanır, bildirim sayımın açıldığını söyler", async () => {
  for (const [dil, once] of [["tr", "Sayım yeniden okutmaya açıldı, bölüm eklenirken sorun çıktı"], ["en", "The count is open for scanning again; something failed while adding the section"]] as const)
    for (const kod of ["P-101", "P-202"] as const) {
      kur(dil);
      sunucu.yazilan = [];
      sunucu.cevap = {};
      if (kod === "P-202") yanitsiz("bolumSayimiBolumleri");
      else sunucu.cevap.bolumSayimiBolumleri = () => ({ ok: false, error: P101 });
      yenilendi = 0;
      const gecmis = toast.getHistory().length;
      const s = bolumOnayAc(dil, [ARTAN]);
      await bas(s, "data-baska-bolum", 2);
      await bas(s, "data-soru-onay");
      const l = sonBildirimler(gecmis);
      assert.deepEqual(l.map((b) => [b.type, b.title]), [["error", once]]);
      assert.match(String(l[0].description), dil === "tr" ? /^(Kaydedilmedi|Panelden yanıt gelmedi)/ : /^(Not saved|No answer from the panel)/);
      assert.ok(String(l[0].description).endsWith(`(${kod})`), String(l[0].description));
      assert.equal(sunucu.yazilan[0], "stokSaymayaDevam");
      // Sayım açıldı: sayfa yenilenir, bu panel kalkar; pencerede hata kalmaz
      assert.equal(yenilendi, 1);
      assert.equal(s.bul((e) => turAdi(e) === "Uyari" && e.props.alert === true).length, 0);
      assert.ok(s.bul((e) => turAdi(e) === "Dialog").every((e) => e.props.open === false));
      kapat();
    }
  kur("tr");
});

test("okutmaya dön ve bölüm ekle, Türkçe sayfada İngilizce şube: bildirimin başlığı da nedeni de sayfanın dilinde", async () => {
  // Sunucunun kodsuz reddi isteğin dilinde gelir; mağazanın diline çevrilmez
  for (const [cevap, neden] of [
    [kopuk, /^Panelden yanıt gelmedi; .+\(P-202\)$/],
    [() => ({ ok: false, error: P101 }), /^Kaydedilmedi: .+\(P-101\)$/],
    [() => ({ ok: false, error: "Belge başka ekranda değişti" }), /^Belge başka ekranda değişti$/],
  ] as const) {
    kur("tr");
    sunucu.cevap = { bolumSayimiBolumleri: cevap };
    const gecmis = toast.getHistory().length;
    const s = bolumOnayAc("en", [ARTAN]);
    await bas(s, "data-baska-bolum", 2);
    await bas(s, "data-soru-onay");
    const [b] = sonBildirimler(gecmis);
    assert.equal(b.title, "Sayım yeniden okutmaya açıldı, bölüm eklenirken sorun çıktı");
    assert.match(String(b.description), neden);
    kapat();
  }
  kur("tr");
});

test("bölüm sayımının onayı: hiçbir şey yazılmadıysa düğme yerinde kalır, yazılmış olabilirse önce sayfa yenilenir", async () => {
  for (const [kod, cevap, yeniden] of [
    ["P-101", () => ({ ok: false, error: P101 }), true],
    ["P-202", kopuk, false],
    ["belge değişti", () => ({ ok: false, error: "Belge başka ekranda değişti" }), false],
  ] as [string, () => Sonuc | Promise<Sonuc>, boolean][]) {
    kur("tr");
    sunucu.cevap.stokSayiminiOnayla = cevap;
    const s = bolumOnayAc("tr");
    await bas(s, "data-onayla");
    await bas(s, "data-onay-onay");
    assert.equal(s.bul((e) => "data-onay-onay" in e.props).length === 1, yeniden, kod);
    kapat();
  }
  kur("tr");
});

test("belgeyi tamamla: ilk denemenin yanıtı gelmedi, ikincisi oldu ama kasa stok belgesini desteklemiyor → yalnız 'kaydedildi' kalır", async () => {
  kur("tr");
  yanitsiz("stokBelgesiniTamamla");
  const s = await fisTamamlaAc("tr");
  await bas(s, "data-tamamla-onay");
  assert.match(hatasi(s), /\(P-202\)$/);
  sunucu.cevap.stokBelgesiniTamamla = () => ({ ok: true, data: { kasaUyarisi: KASA_STOK_METNI.desteklemiyor } });
  await bas(s, "data-tamamla-onay");
  const satirlar = s.bul((e) => turAdi(e) === "Uyari").map(kopyalanir);
  assert.equal(satirlar.length, 1, satirlar.join(" | "));
  assert.match(satirlar[0], /kaydedildi/);
});

test("belgede bölüm sorusu: ilk dokunuş hiç gitmedi, ikincisi yazıldı ama yanıtı kayboldu → 'Kaydedilmedi' taşınmaz", async () => {
  const SORU = [{ urunId: 7, ad: "Yastık", adet: 1, bolumler: [{ id: 1, ad: "Raf A" }, { id: 2, ad: "Raf B" }] }];
  for (const duzeltme of [true, false]) {
    kur("tr");
    sunucu.cevap = {};
    const s = await fisTamamlaAc("tr", SORU);
    const soru = ic(s, "sorular");
    const bolum = async (id: number) => {
      await bas(soru, "data-bolum-yanit-secenegi", id);
      soru.ciz(s.tek((e) => "sorular" in e.props).props);
    };
    if (duzeltme) {
      sunucu.cevap.magazaOkutmaBolumuDegistir = () => ({ ok: true, data: { okutma: 1, okutmaIds: ["o1"] } });
      await bolum(1);
    }
    // İlk yanıtta sorular yeniden okunur; o da okunamıyor
    sunucu.cevap.stokTamamlamaOnizlemesi = kopuk;
    cevrimdisiYap("magazaOkutmaBolumuDegistir");
    await bolum(2);
    assert.match(hatasi(soru), /^Kaydedilmedi: .*\(P-201\)$/);
    navigator.onLine = true;
    yanitsiz("magazaOkutmaBolumuDegistir");
    await bolum(2);
    assert.match(hatasi(soru), /kayıt yapılmış olabilir\. .+\(P-202\)$/, duzeltme ? "düzeltme" : "ilk yanıt");
    // Sunucunun kesin reddi de ilk isteğin sonucunu bildirmez; oldu diyen yanıt satırı kaldırır
    sunucu.cevap.magazaOkutmaBolumuDegistir = () => ({ ok: false, error: P101 });
    await bolum(2);
    assert.match(hatasi(soru), /\(P-202\)$/);
    sunucu.cevap.magazaOkutmaBolumuDegistir = () => ({ ok: true, data: { okutma: 1, okutmaIds: ["o1"] } });
    await bolum(1);
    assert.equal(soru.bul((e) => e.props.role === "alert").length, 0);
    kapat();
  }
  kur("tr");
});

test("belgede bölüm düzeltmesinin yanıtı kayboldu: 'yapılmış olabilir' satırı, sonraki dokunuş da ulaşamazsa yerinde kalır", async () => {
  kur("tr");
  const s = await fisTamamlaAc("tr", [{ urunId: 7, ad: "Yastık", adet: 1, bolumler: [{ id: 1, ad: "Raf A" }, { id: 2, ad: "Raf B" }] }]);
  const soru = ic(s, "sorular");
  const bolum = async (id: number) => {
    await bas(soru, "data-bolum-yanit-secenegi", id);
    soru.ciz(s.tek((e) => "sorular" in e.props).props);
  };
  sunucu.cevap.magazaOkutmaBolumuDegistir = () => ({ ok: true, data: { okutma: 1, okutmaIds: ["o1"] } });
  await bolum(1);
  assert.equal(soru.bul((e) => e.props.role === "alert").length, 0);
  yanitsiz("magazaOkutmaBolumuDegistir");
  await bolum(2);
  assert.match(hatasi(soru), /kayıt yapılmış olabilir\. .+\(P-202\)$/);
  cevrimdisiYap("magazaOkutmaBolumuDegistir");
  await bolum(2);
  assert.match(hatasi(soru), /kayıt yapılmış olabilir\. .+\(P-202\)$/, "ilk istek yazılmış olabilir: 'Kaydedilmedi' denmez");
});

// ---------------------------------------------------------------- Ürün, bölüm ve etiket tanımı

const urunListesi = <P extends object>(s: Sahne<P>) => s.bul((e) => "data-listeye-bakin" in e.props);

test("yeni ürün: yanıt gelmediyse yeniden denemeden önce ürünlere bakması söylenir; hiç gitmediyse, reddedildiyse ya da ürün düzenleniyorsa söylenmez", async () => {
  kur("tr");
  yanitsiz("magazaUrunuKaydet");
  let s = await yeniUrun("tr");
  assert.equal(urunListesi(s)[0]?.props.href, "/panel/magaza/urunler");
  // Eksik alanla yeniden basmak ilk isteğin sonucunu bildirmez
  await cagir(s.bul((e) => e.props["data-alan"] === "fiyat")[0], "fiyat", "onChange", yazilan("1x"));
  await formuGonder(s);
  const [ilk, neden] = hatalari(s);
  assert.match(ilk, /\(P-202\)$/);
  assert.match(neden, /fiyat/i, "neden gitmediği de yazar");
  assert.equal(urunListesi(s).length, 1);
  // Sunucunun kodsuz reddi bugünkü durumdur: "bu barkod başka üründe" ilk isteğin yazdığı ürün olabilir
  await cagir(s.bul((e) => e.props["data-alan"] === "fiyat")[0], "fiyat", "onChange", yazilan("150"));
  sunucu.cevap.magazaUrunuKaydet = () => ({ ok: false, kod: "genel", metin: "Bu barkod başka bir üründe" });
  await formuGonder(s);
  assert.equal(hatasi(s), "Bu barkod başka bir üründe");
  assert.equal(urunListesi(s).length, 0);
  kapat();
  kur("tr");
  cevrimdisiYap("magazaUrunuKaydet");
  assert.equal(urunListesi(await yeniUrun("tr")).length, 0, "istek gitmedi");
  kapat();
  kur("tr");
  yanitsiz("magazaUrunuKaydet");
  s = urunFormu("tr", KAYITLI_URUN);
  await formuGonder(s);
  assert.equal(urunListesi(s).length, 0, "düzenleme ikinci ürün açmaz");
});

test("toplu işlem: yanıt gelmediyse satır yeni önizlemede ve tür değişince de durur; iş yapılınca kalkar", async () => {
  kur("tr");
  const s = await topluAc("tr");
  yanitsiz("magazaTopluUygula");
  await bas(s, "data-toplu-uygula");
  await cagir(s.bul((e) => "data-toplu-tur" in e.props)[0], "tür", "onChange", yazilan("yuzde"));
  assert.match(hatasi(s), /kayıt yapılmış olabilir\. .+\(P-202\)$/, "zam ikinci kez uygulanmasın");
  await bas(s, "data-toplu-onizle");
  const [ilk, neden] = hatalari(s);
  assert.match(ilk, /\(P-202\)$/);
  assert.match(neden, /yüzde/i, "değer yazılmadı: önizleme istenmedi, nedeni yazar");
  await cagir(s.bul((e) => "data-toplu-deger" in e.props)[0], "değer", "onChange", yazilan("10"));
  await bas(s, "data-toplu-onizle");
  assert.match(hatasi(s), /\(P-202\)$/);
  sunucu.cevap.magazaTopluUygula = () => ({ ok: true, sonuc: { uygulanan: 1, atlanan: {}, degisenler: [] } });
  await bas(s, "data-toplu-uygula");
  assert.equal(s.bul((e) => turAdi(e) === "Uyari" && e.props.alert === true).length, 0);
});

test("toplu işlem: yanıtı gelmeyen uygulama yeniden basılınca ürünler değişmiş çıkarsa satır durur, yüzde ikinci kez uygulanmasın", async () => {
  kur("tr");
  const s = await topluAc("tr");
  yanitsiz("magazaTopluUygula");
  await bas(s, "data-toplu-uygula");
  sunucu.cevap.magazaTopluUygula = () => ({ ok: true, sonuc: { uygulanan: 0, atlanan: { degisti: 1 }, degisenler: ["Yastık"] } });
  await bas(s, "data-toplu-uygula");
  assert.match(hatasi(s), /kayıt yapılmış olabilir\. .+\(P-202\)$/);
  await bas(s, "data-toplu-onizle");
  assert.match(hatasi(s), /\(P-202\)$/, "yeni önizlemede de");
});

test("oturum bittiyse yönlendirme geçer, bölüm ekleyen düğmeler kapalı kalmaz", async () => {
  kur("tr");
  sunucu.cevap.magazaDepoBolumuKaydet = sunucu.cevap.magazaDepoBolumleriniEkle = yonlendir;
  // Tarayıcıda yönlendirme hatasını Next yakalar (app-router, unhandledrejection)
  const dinleyenler = process.listeners("unhandledRejection");
  const gecen: string[] = [];
  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", (e) => gecen.push((e as Error).message));
  try {
    const not = ac(m.bolumNotlari.BolumNotlari, { sube: "s", depo: 4, dil: "tr", notlar: [{ yer: notYeri("R1")!, ad: "R1", urun: 2 }], bolumler: [] });
    await bas(not, "data-nottan-bolum");
    assert.ok(!not.bul((e) => "data-nottan-bolum" in e.props)[0].props.disabled);
    const toplu = ac(m.topluBolum.BolumTopluEkle, { sube: "s", depo: 4, dil: "tr", mevcut: [], okutma: null } as unknown as Parameters<typeof m.topluBolum.BolumTopluEkle>[0]);
    await bas(toplu, "data-toplu-ac");
    await cagir(toplu.bul((e) => "data-toplu-adlar" in e.props)[0], "adlar", "onChange", yazilan("Raf 1"));
    await formuGonder(toplu);
    assert.ok(toplu.bul((e) => e.props.type === "submit").every((e) => !e.props.disabled));
    assert.deepEqual(gecen, ["NEXT_REDIRECT", "NEXT_REDIRECT"]);
  } finally {
    process.removeAllListeners("unhandledRejection");
    for (const d of dinleyenler) process.on("unhandledRejection", d);
  }
});

test("kod ver: istek hiç gitmediyse sayfa yenilenmez, 'Kaydedilmedi' satırı kalır", async () => {
  kur("tr");
  const s = await etiketAc("tr");
  yenilendi = 0;
  cevrimdisiYap("magazaIciKodlariVer");
  sunucu.cevap.magazaEtiketOzeti = kopuk;
  await bas(s, "data-kod-ver");
  assert.match(hatasi(s), /\(P-201\)$/);
  assert.equal(yenilendi, 0);
});

test("kod ver: bağlantı koptuysa ardından yenilenen özet de okunamaz, 'yapılmış olabilir' satırı yerinde kalır", async () => {
  kur("tr");
  const s = await etiketAc("tr");
  yanitsiz("magazaIciKodlariVer");
  sunucu.cevap.magazaEtiketOzeti = kopuk;
  await bas(s, "data-kod-ver");
  assert.match(hatasi(s), /kayıt yapılmış olabilir\. .+\(P-202\)$/);
});

test("bölümler: bir bölümün belirsiz satırı başka bölümde iş yapılınca silinmez; eklenemeyenler birbirinin satırını değiştirmez", async () => {
  kur("tr");
  const s = bolumlerAc("tr");
  const satirlar = () => s.bul((e) => typeof e.type === "string" && e.props.role === "alert").map(kopyalanir);
  yanitsiz("magazaDepoBolumuArsivle");
  await bas(s, "data-bolum-arsiv");
  await bolumEkle(s, "Raf 9");
  assert.equal(satirlar().length, 1, "Raf A'nın satırı durur");
  assert.match(satirlar()[0], /\(P-202\)$/);
  await bas(s, "data-bolum-duzenle");
  yanitsiz("magazaDepoBolumuKaydet");
  await bolumEkle(s, "Raf 10");
  cevrimdisiYap("magazaDepoBolumuKaydet");
  await bolumEkle(s, "Raf 11");
  const liste = s.bul((e) => "data-eklenemeyenler" in e.props)[0];
  const metin = kopyalanir(liste);
  assert.match(metin, /Raf 10: Panelden yanıt gelmedi; kayıt yapılmış olabilir/);
  assert.match(metin, /Raf 11: Kaydedilmedi/);
});

test("bölümler: her bölümün satırı kendi yerinde; bir bölümün hatası ötekinin 'yapılmış olabilir' satırını silmez", async () => {
  kur("tr");
  const s = ac(m.bolumler.DepoBolumleri, { sube: "s", dil: "tr", okuyucu: false, veri: { depo: { id: 4, arsiv: false }, bolumler: [BOLUM_SATIRI, { ...BOLUM_SATIRI, id: 2, ad: "Raf B" }], bolumsuz: { urun: 0, adet: 0, eksi: 0 } } } as unknown as Parameters<typeof m.bolumler.DepoBolumleri>[0]);
  const arsivle = (i: number) => cagir(s.bul((e) => "data-bolum-arsiv" in e.props)[i], "arşivle");
  yanitsiz("magazaDepoBolumuArsivle");
  await arsivle(0);
  cevrimdisiYap("magazaDepoBolumuArsivle");
  await arsivle(1);
  const [a, b, ...gerisi] = hatalari(s);
  assert.match(a, /\(P-202\)$/);
  assert.match(b, /\(P-201\)$/);
  assert.equal(gerisi.length, 0);
  sunucu.cevap.magazaDepoBolumuArsivle = () => ({ ok: true, data: { ad: "Raf A" } });
  await arsivle(0);
  assert.equal(hatalari(s).length, 0, "yapılan işin satırı ve kesin 'Kaydedilmedi' kalkar");
});

test("raf notundan bölüm aç: yanıt gelmediyse liste yenilenir ve açılmış bölüm görününce satır kalkar; istek gitmediyse sayfa yenilenmez", async () => {
  kur("tr");
  const props = { sube: "s", depo: 4, dil: "tr" as const, notlar: [{ yer: notYeri("R1")!, ad: "R1", urun: 2 }], bolumler: [] as { id: number; ad: string; arsiv: boolean }[] };
  yanitsiz("magazaDepoBolumuKaydet");
  let s = ac(m.bolumNotlari.BolumNotlari, props);
  await bas(s, "data-nottan-bolum");
  assert.equal(yenilendi, 1);
  s.ciz({ ...props, bolumler: [{ id: 8, ad: "R1", arsiv: false }] });
  assert.equal(s.bul((e) => e.props.role === "alert").length, 0);
  kapat();
  kur("tr");
  yenilendi = 0;
  cevrimdisiYap("magazaDepoBolumuKaydet");
  s = ac(m.bolumNotlari.BolumNotlari, props);
  await bas(s, "data-nottan-bolum");
  assert.match(hatasi(s), /\(P-201\)$/);
  assert.equal(yenilendi, 0, "internet yokken yenilenen sayfa kaybolur");
});

// ---------------------------------------------------------------- Bütün mağaza ekranlarının kaynağı

/**
 * Hatası okunmadan düşürülen eylemler ve nedenleri. Yeni bir yazma buraya düşerse test kırılır: `eylemSonucu` ile çağrılır,
 * dönen cümle gösterilir
 */
const DUSEN: Record<string, "okuma" | "kendisi yeniden dener"> = {
  // Bekleyen okutmaları gönderir; gidemeyen telefondaki kuyrukta kalır
  "barkod-duzelt-penceresi.tsx bekleyenleriGonder": "kendisi yeniden dener",
  "bolum-gecmisi.tsx magazaBolumTasimalari": "okuma",
  "bolum-gecmisi.tsx magazaBolumTasimasininUrunleri": "okuma",
  "bolumler-arasi.tsx magazaTasimadaAra": "okuma",
  "bolumler-arasi.tsx magazaBolumdekiler": "okuma",
  // Aynı işlem numarasıyla bekler ve yeniden gider, iki kez yazılmaz
  "bolumler-arasi.tsx magazaBolumTasi": "kendisi yeniden dener",
  "bolumler-arasi.tsx magazaUrunBul": "okuma",
  "etiket-listesi.tsx magazaUrunAdlaBul": "okuma",
  "etiket-listesi.tsx magazaUrunBul": "okuma",
  "etiket-penceresi.tsx magazaEtiketOzeti": "okuma",
  "fis-ac-formu.tsx stokAyniBelgeNo": "okuma",
  // Bekleyen okutmaları gönderir; gidemeyen telefondaki kuyrukta kalır
  "fis-tamamla.tsx onAcilis": "kendisi yeniden dener",
  "fis-tamamla.tsx stokTamamlamaOnizlemesi": "okuma",
  // Önizleme ve indirme katalogda bir şey değiştirmez
  "ice-aktarma.tsx magazaIceAktarmaDosyasi": "okuma",
  "ice-aktarma.tsx magazaIceAktarmaGeriAlOnizle": "okuma",
  "ice-aktarma.tsx magazaIceAktarmaOnizle": "okuma",
  "ice-aktarma.tsx magazaIceAktarmaYenidenOnizle": "okuma",
  "raf-notu-listesi.tsx magazaRafNotlari": "okuma",
  "sayim-bitir.tsx onAcilis": "kendisi yeniden dener",
  "sayim-bitir.tsx stokSayimCihazlari": "okuma",
  "sayim-dosyasi.tsx magazaMalKabulDosyalari": "okuma",
  "sayim-dosyasi.tsx magazaMalKabulDosyasiOnizle": "okuma",
  "sayim-dosyasi.tsx magazaSayimDosyalari": "okuma",
  "sayim-dosyasi.tsx magazaSayimDosyasiOnizle": "okuma",
  "sayim-eylemleri.tsx stokIptalOzeti": "okuma",
  "sayim-raf-notu.tsx magazaSayimRafNotlari": "okuma",
  "stok-ozeti-indir.tsx magazaStokOzetiDosyasi": "okuma",
  "toplu-islem.tsx magazaTopluOnizle": "okuma",
  "urun-arama.tsx magazaUrununuAc": "okuma",
  "urun-bul-ekrani.tsx f": "okuma",
  "urun-bul-ekrani.tsx magazaUrunAdlaBul": "okuma",
};

test("tarama: hata cümle kuran işleve ulaşmadıysa okunmamıştır, eylem yardımcıyla ya da özellikle çağrılsa da görülür", () => {
  const dusen = (govde: string) => dosyaninHatalari("a.tsx", `import { yaz } from "@/server/actions/x";\n${govde}`).map((x) => x.eylem);
  for (const govde of [
    "async function f() { try { await yaz(1); } catch { setHata(genel); } }",
    "async function f() { try { await yaz(1); } catch (e) { console.error(e); setHata(genel); } }",
    "const atilan = (e) => { unstable_rethrow(e); setHata(genel); }; async function f() { try { await yaz(1); } catch (e) { atilan(e); } }",
    "const f = () => yaz(1).then((r) => r, () => null);",
    "const kaydet = (x) => yaz(x); async function f() { try { await kaydet(1); } catch { setHata(genel); } }",
    "const kaydet = useCallback(async (x) => { await yaz(x); }, []); const f = () => kaydet(1).catch(() => null);",
  ])
    assert.deepEqual(dusen(govde), ["yaz"], govde);
  assert.deepEqual(dusen("function C({ onKaydet }) { return async () => { try { await onKaydet(1); } catch { setHata(genel); } }; }"), ["onKaydet"]);
  for (const govde of [
    'async function f() { try { await yaz(1); } catch (e) { setHata(actionErrorText(e, "kayit")); } }',
    "async function f() { try { await yaz(1); } catch (e) { toastUnreachable(e); } }",
    'const atilan = (e, g) => { unstable_rethrow(e); setHata(actionErrorText(e, "kayit", g)); }; async function f() { try { await yaz(1); } catch (e) { atilan(e, true); } }',
    "async function f() { try { await yaz(1); } catch (e) { geriKoy(); throw e; } }",
    'async function f() { try { const r = await eylemSonucu(() => yaz(1), "kayit"); onBitti(r); } catch { setHata(genel); } }',
    'const kaydet = (x) => eylemSonucu(() => yaz(x), "kayit"); async function f() { try { await kaydet(1); } catch { setHata(genel); } }',
  ])
    assert.deepEqual(dusen(govde), [], govde);
});

test("mağaza ekranlarında yazan eylemin hatası okunmadan düşürülmez", () => {
  const l = yazmaHatalari();
  assert.deepEqual([...new Set(l.map((x) => `${x.dosya} ${x.eylem}`))].sort(), Object.keys(DUSEN).sort(), l.map((x) => `${x.dosya}:${x.satir} ${x.eylem}`).join("\n"));
});
