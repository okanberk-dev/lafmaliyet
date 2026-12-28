// Bölüm sayımında okutma ekranı (src/components/magaza/sayim-ekrani.tsx; docs/MAGAZA-STOK.md › Bölüm sayımı), kanca sahnesinde
// (tests/helpers/kanca-sahnesi.ts): tarayıcı ve veritabanı yok, sunucunun yanıtları benzetim.
// - soru yanıtlanınca okutma kutusu aynı kutu kalır (dinleyicileri ve odağı kaybolmaz), yalnız kamera düğmesi bekler;
// - yalnız tek bölümle açılmış sayımın bölümü kendiliğinden seçilir; seçili bölüm sayımdan çıkınca ötekine geçilmez, sorulur;
// - "Bitti" denen bölüm hemen bırakılır, sayfa yenilenince geri gelmez;
// - geç gelen yanıt sonradan yapılan seçimi değiştirmez, yanıt beklerken bölüm seçilebilir.
// Akışın tamamı gerçek tarayıcıda: scripts/magaza-bolum-sayimi-e2e.ts ve scripts/magaza-bolumleri-e2e.ts. Çalıştırma: npx tsx --test tests/bolum-sayimi-okutma-ekrani.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, beforeEach, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createContext, isValidElement, type ComponentProps, type Context, type ReactElement, type ReactNode } from "react";

import type { SayimBolumDurumu, SayilanBolumler } from "../src/lib/perakende/bolum-sayimi";

import { sahne, sahteOrtam, yazi, type Sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
type Modul = typeof import("../src/components/magaza/sayim-ekrani");
type Props = ComponentProps<Modul["SayimEkrani"]>;
type Oge = ReactElement<Record<string, unknown>>;
let ekran: Modul;
let kutuModulu: typeof import("../src/components/barkod/okutma-kutusu");

/** Sunucudaki sayım: bölüm → durum */
let sunucu: Map<number, SayimBolumDurumu> = new Map();
let varsayilan: number | null = null;
let gonderilen: unknown[] = [];
/** Bölüm yazımının yanıtı bu söz tutulunca gelir */
let yanitSozu: Promise<unknown> = Promise.resolve();
let yazimSonucu: { ok: boolean; error?: string } = { ok: true };
/** Okutmalar sunucuya ulaşmıyor */
let agYok = false;
/** Yeni bölüm adı: sunucuya sorulanlar, yanıtın sözü ve yanıt ("yok": bağlantı kesik) */
let adlar: unknown[] = [];
let adSozu: Promise<unknown> = Promise.resolve();
let adSonucu: "ok" | "yok" | { ok: false; error: string; kesin: true } = "ok";
const depo = new Map<string, unknown>();
const yerel = new Map<string, string>();
let okuyucu: { onOkut: (x: { kod: string }) => unknown };
const AD: Record<number, string> = { 1: "Shelf A", 2: "Shelf B", 3: "Shelf C" };

const sayimVerisi = (): SayilanBolumler => ({
  bolumler: [...sunucu].map(([id, durum]) => ({ id, ad: AD[id], durum, okutuldu: durum === "bitti" })),
  eklenebilir: [1, 2, 3].filter((id) => !sunucu.has(id)).map((id) => ({ id, ad: AD[id] })),
  yeniden: [],
});
const belge = () => ({ id: 31, durum: "sayiliyor", surum: 1, kapsam: "bolum", kategoriler: [], acilis: false, okutmayaAcik: true, bolumSayimi: sayimVerisi() }) as Props["belge"];
const bolumluk = () => ({ bolumler: [...sunucu.keys()].map((id) => ({ id, ad: AD[id], arsiv: false, urun: 0, adet: 0 })), bolumsuz: { urun: 0, adet: 0 }, varsayilanBolum: varsayilan });

before(async () => {
  const src = (p: string) => join(__dirname, "..", "src", p);
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  kutuModulu = await import("../src/components/barkod/okutma-kutusu");
  sahte(src("server/actions/bolum-sayimi.ts"), {
    bolumSayimiBolumleri: async (_b: number, g: { ekle?: number[]; durumlar?: { id: number; durum: SayimBolumDurumu }[] }) => {
      gonderilen.push(g);
      await yanitSozu;
      if (!yazimSonucu.ok) return yazimSonucu;
      for (const id of g.ekle ?? []) sunucu.set(id, "sayiliyor");
      for (const { id, durum } of g.durumlar ?? []) sunucu.set(id, durum);
      return { ok: true };
    },
    bolumSayimiHicbirindeYok: async () => ({ ok: true }),
  });
  sahte(src("server/actions/magaza-depo-bolumu.ts"), {
    magazaBolumuEkle: async (_s: string, yer: number | null, ad: string, belgeId?: number) => {
      adlar.push([yer, ad, belgeId]);
      await adSozu;
      if (adSonucu !== "ok") {
        if (adSonucu === "yok") throw new TypeError("Failed to fetch");
        return adSonucu;
      }
      AD[9] = ad;
      sunucu.set(9, "sayiliyor");
      return { ok: true, data: { id: 9, ad, durum: "eklendi" } };
    },
    magazaDepoBolumuKaydet: async (_s: string, _y: number | null, g: { id: number; ad: string }) => {
      if (g.ad === "Shelf B") return { ok: false, error: "This store already has a section with this name" };
      AD[g.id] = g.ad;
      return { ok: true, data: g };
    },
  });
  sahte(src("server/actions/stok-belgesi.ts"), {});
  sahte(src("components/barkod/okutma-kutusu.tsx"), { OkutmaKutusu: () => null, OkunamayanKod: createContext(null) });
  sahte(src("components/barkod/use-barkod-okuyucu.ts"), { useBarkodOkuyucu: (o: typeof okuyucu) => void (okuyucu = o) });
  sahte(src("components/magaza/sayim-depo.ts"), {
    cihazKimligi: () => "tel-0123456789abcdef0001",
    depoAc: async () => ({ oku: async (k: string) => depo.get(k), yaz: async (k: string, v: unknown) => void depo.set(k, v), degistir: async (k: string, fn: (v: unknown) => unknown) => (depo.set(k, fn(depo.get(k))), depo.get(k)) }),
  });
  sahte(src("components/magaza/sayim-gonder.ts"), {
    sayimIstegi: async (adres: string) => {
      if (agYok || !adres.includes("belge=")) return { ok: false, status: 503, headers: new Headers(), json: async () => ({}) };
      return { ok: true, status: 200, headers: new Headers(), json: async () => ({ belge: belge(), ozet: { urun: 0, adet: 0 }, urunler: [], bilinmeyenler: [], kapsamUrun: null, son: [], ...bolumluk() }) };
    },
  });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => yerel.get(k) ?? null, setItem: (k: string, v: string) => void yerel.set(k, v), removeItem: (k: string) => void yerel.delete(k) } });
  ekran = await import("../src/components/magaza/sayim-ekrani");
});
beforeEach(() => {
  [gonderilen, yanitSozu, yazimSonucu, agYok, varsayilan] = [[], Promise.resolve(), { ok: true }, false, null];
  sunucu = new Map<number, SayimBolumDurumu>([
    [1, "sayiliyor"],
    [2, "sayiliyor"],
  ]);
  [adlar, adSozu, adSonucu] = [[], Promise.resolve(), "ok"];
  AD[1] = "Shelf A";
  yerel.clear();
  depo.clear();
});

const otur = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 1));
};
const ac = async (ek: Partial<Props> = {}) => {
  const ortam = sahteOrtam({ navigator: { onLine: true, userAgent: "Deneme" } });
  const s = sahne<Props>(
    ekran.SayimEkrani,
    { sube: "nairobi", kisiId: 1, belge: belge(), dil: "en", okuyucu: true, bolumler: bolumluk(), ...ek },
    { baglam: new Map<Context<unknown>, unknown>([[AppRouterContext as Context<unknown>, { refresh: () => {} }]]) },
  );
  await otur();
  const kapat = () => (s.kaldir(), ortam.kaldir());
  return { s, kapat };
};
type S = Sahne<Props>;
const kutu = (s: S) => s.tek((e) => "kameraGorunumu" in e.props).props;
const soru = (s: S) => s.bul((e) => "sonlar" in e.props && "aradan" in e.props)[0]?.props as { onSec: (id: number) => void } | undefined;
const secici = (s: S) => s.bul((e) => "secili" in e.props && "ad" in e.props)[0]?.props as { secili: number | null; ad: string; onSec: (id: number) => void; disabled: boolean } | undefined;
const kart = (s: S) => s.tek((e) => "onDurum" in e.props).props as { bekliyor: boolean; onDurum: (id: number, d: "bitti" | "sayiliyor") => void };
const secili = (s: S) => (soru(s) ? "soruyor" : secici(s)?.secili);
/** Başka telefonun değişikliği bu telefona gelir: belge yeniden okunur */
const yenidenOku = async (s: S) => {
  (s.tek((e) => "onYok" in e.props).props.onYok as (urunId: number, yok: boolean) => void)(9, true);
  await otur();
};
const KIMLIK = "asilpos.sayim.bolum-id:31";
const AN = "asilpos.sayim.son-okutma:31";

/** Kutunun ağaçtaki yeri: React aynı yerdeki aynı öğeyi korur */
function yeri(n: ReactNode, yol = ""): string | null {
  if (Array.isArray(n)) return n.reduce<string | null>((b, x, i) => b ?? yeri(x as ReactNode, `${yol}/${i}`), null);
  if (!isValidElement<{ children?: ReactNode }>(n)) return null;
  const ad = `${yol}<${typeof n.type === "string" ? n.type : "bileşen"}>`;
  return "data-barkod-kutusu" in (n.props as object) ? ad : yeri(n.props.children, ad);
}

test("okutma kutusu: kamera düğmesi beklerken de sonra da aynı yerdeki aynı kutu", () => {
  const ortam = sahteOrtam();
  type K = ComponentProps<typeof kutuModulu.OkutmaKutusu>;
  const s = sahne<K>(kutuModulu.OkutmaKutusu, { dil: "en", onOkut: () => undefined, kamera: true, kameraBekler: true });
  const kamera = () => s.bul((e) => "onKapandi" in e.props).length;
  const once = yeri(s.agac);
  assert.ok(once);
  assert.equal(kamera(), 0);
  s.ciz({ kameraBekler: false });
  assert.equal(kamera(), 1);
  assert.equal(yeri(s.agac), once);
  s.kaldir();
  ortam.kaldir();
});

test("soru yanıtlanınca okutma kutusu aynı kalır: yalnız kamera düğmesi bekler", async () => {
  const { s, kapat } = await ac();
  assert.equal(secili(s), "soruyor");
  assert.deepEqual([kutu(s).kamera, kutu(s).kameraBekler], [true, true]);
  soru(s)!.onSec(2);
  await otur();
  assert.deepEqual([secili(s), kutu(s).kamera, kutu(s).kameraBekler], [2, true, false]);
  kapat();
});

test("tek bölümle açılmış sayımda sorulmaz; ikinci bölüm eklenince ve çok bölümden biri kalınca sorulur", async () => {
  [sunucu, varsayilan] = [new Map([[1, "sayiliyor" as const]]), 1];
  const tek = await ac();
  assert.equal(secili(tek.s), 1);
  // Başka telefon ikinci bölümü ekledi: bu telefon hiç okutmadı
  [sunucu, varsayilan] = [new Map<number, SayimBolumDurumu>([[1, "sayiliyor"], [2, "sayiliyor"]]), null];
  await yenidenOku(tek.s);
  okuyucu.onOkut({ kod: "8680000000013" });
  await otur();
  assert.equal(secili(tek.s), "soruyor");
  assert.equal([...depo.keys()].length, 0, "okutma yazılmadı");
  tek.kapat();

  sunucu = new Map<number, SayimBolumDurumu>([[1, "sayiliyor"], [2, "sayilmadi"]]);
  const kalan = await ac();
  assert.equal(secili(kalan.s), "soruyor", "kalan tek bölüm kendiliğinden seçilmez");
  kalan.kapat();
});

test("seçili bölüm sayımdan çıkınca kalan bölüme geçilmez, geri gelince de kendiliğinden seçilmez", async () => {
  const { s, kapat } = await ac();
  soru(s)!.onSec(2);
  await otur();
  assert.equal(yerel.get(KIMLIK), "2");
  sunucu.set(2, "sayilmadi");
  await yenidenOku(s);
  assert.equal(secili(s), "soruyor");
  assert.equal(yerel.has(KIMLIK), false);
  sunucu.set(2, "sayiliyor");
  await yenidenOku(s);
  assert.equal(secili(s), "soruyor");
  kapat();
});

test("Bitti denen bölüm hemen bırakılır, gönderim başarısız olsa da; sayfa yenilenince geri gelmez", async () => {
  const { s, kapat } = await ac();
  soru(s)!.onSec(2);
  await otur();
  let birak = () => {};
  yanitSozu = new Promise<void>((r) => (birak = r));
  kart(s).onDurum(2, "bitti");
  await otur();
  assert.deepEqual([secili(s), yerel.has(KIMLIK)], ["soruyor", false], "yanıt beklenmez");
  birak();
  await otur();
  assert.deepEqual([secili(s), sunucu.get(2)], ["soruyor", "bitti"]);
  kapat();
  const yeni = await ac();
  assert.equal(secili(yeni.s), "soruyor");
  soru(yeni.s)!.onSec(1);
  await otur();
  yazimSonucu = { ok: false, error: "x" };
  kart(yeni.s).onDurum(1, "bitti");
  await otur();
  assert.equal(secili(yeni.s), "soruyor");
  yeni.kapat();
});

test("geç gelen yanıt sonraki seçimi değiştirmez; yanıt beklerken bölüm seçilir", async () => {
  const { s, kapat } = await ac();
  soru(s)!.onSec(1);
  await otur();
  let birak = () => {};
  yanitSozu = new Promise<void>((r) => (birak = r));
  kart(s).onDurum(1, "bitti");
  await otur();
  assert.deepEqual([kart(s).bekliyor, "disabled" in soru(s)!], [true, false], "yazım sürerken bölüm seçilebilir, yalnız durum düğmeleri bekler");
  soru(s)!.onSec(2);
  await otur();
  assert.equal(secili(s), 2);
  birak();
  await otur();
  assert.equal(secili(s), 2);

  // Biten bölüm yeniden seçildi, yanıt gelmeden ötekine geçildi
  yanitSozu = new Promise<void>((r) => (birak = r));
  secici(s)!.onSec(1);
  await otur();
  assert.equal(secili(s), 1, "seçim yanıtı beklemez");
  secici(s)!.onSec(2);
  await otur();
  birak();
  await otur();
  assert.deepEqual([secili(s), sunucu.get(1)], [2, "sayiliyor"]);

  // Bölüm eklenirken ötekine geçildi
  yanitSozu = new Promise<void>((r) => (birak = r));
  s.bul((e) => "onEkle" in e.props && "onDurum" in e.props).forEach((e) => (e.props.onEkle as () => void)());
  await otur();
  (s.tek((e) => "onKapat" in e.props && "bolumler" in e.props && "bekliyor" in e.props).props.onSec as (id: number) => void)(3);
  await otur();
  secici(s)!.onSec(1);
  await otur();
  birak();
  await otur();
  assert.deepEqual([secili(s), sunucu.has(3)], [1, true]);
  kapat();
});

test("Bitti yolda iken bölüm yeniden seçilirse bölüm yeniden sayılıyor olur: yazımlar sırayla gider", async () => {
  const { s, kapat } = await ac();
  soru(s)!.onSec(1);
  await otur();
  let birak = () => {};
  yanitSozu = new Promise<void>((r) => (birak = r));
  kart(s).onDurum(1, "bitti");
  await otur();
  soru(s)!.onSec(1);
  await otur();
  assert.deepEqual([secili(s), gonderilen.length], [1, 1], "ikinci yazım ilkini bekler");
  birak();
  await otur();
  assert.deepEqual([secili(s), sunucu.get(1)], [1, "sayiliyor"]);
  assert.deepEqual(gonderilen, [{ durumlar: [{ id: 1, durum: "bitti" }] }, { durumlar: [{ id: 1, durum: "sayiliyor" }] }]);
  kapat();
});

test("kamera penceresinde biten bölüm seçilince sunucuya da yeniden sayılıyor denir", async () => {
  sunucu.set(2, "bitti");
  const { s, kapat } = await ac();
  soru(s)!.onSec(1);
  await otur();
  const g = kutu(s).kameraGorunumu as { secim: { liste: (kapat: () => void) => Oge } };
  let kapandi = 0;
  (g.secim.liste(() => void kapandi++).props.onSec as (id: number) => void)(2);
  await otur();
  assert.deepEqual([secili(s), sunucu.get(2), kapandi], [2, "sayiliyor", 1]);
  kapat();
});

test("saklanan seçim: yarım saat içinde geri gelir, sayımdan çıkmış bölüm ise gelmez", async () => {
  yerel.set(KIMLIK, "2");
  yerel.set(AN, String(Date.now() - 5 * 60_000));
  const ilk = await ac();
  assert.equal(secili(ilk.s), 2);
  ilk.kapat();
  sunucu.set(2, "sayilmadi");
  sunucu.set(3, "sayiliyor");
  const { s, kapat } = await ac();
  assert.equal(secili(s), "soruyor");
  sunucu.set(2, "sayiliyor");
  await yenidenOku(s);
  assert.equal(secili(s), "soruyor");
  kapat();
});

// ---------------------------------------------------------------- Bölüm adı yazmak

const YER: Partial<Props> = { yer: { depoId: null, adlar: [{ id: 1, ad: "Shelf A" }, { id: 2, ad: "Shelf B" }, { id: 7, ad: "Old corner", arsiv: true }], oneriler: ["Top shelf"] } };
type Adlar = { hepsi: { id: number; ad: string; arsiv?: boolean }[]; oneriler: string[]; onAcik: (acik: boolean) => void; okutma?: string | null; onYeni: (ad: string) => string | null; onVar: (b: { id: number; ad: string }) => void; onDuzelt?: (id: number, ad: string) => Promise<string | null> };
const adlariOf = (s: S) => s.bul((e) => !!e.props.adlar && "onSec" in e.props)[0].props.adlar as Adlar;
const kuyruk = () => [...depo.values()].flatMap((v) => ((v as { bekleyen?: Record<string, unknown>[] } | undefined)?.bekleyen ?? []).map((x) => (x.olay ?? x) as { barkod: string; bolum: string | null; bolumId?: number | null }));
const okut = async (kod: string) => {
  okuyucu.onOkut({ kod });
  await otur();
};
const uyari = (s: S) => s.bul((e) => "data-sayim-uyari" in e.props).map((e) => yazi(e)).join();
const notu = (s: S) => s.bul((e) => "data-bolum-notu" in e.props).map((e) => yazi(e)).join();

test("yeni ad hemen seçilir, sonraki okutma ona yazılır: sunucu yanıt vermeden adıyla, verince numarasıyla", async () => {
  let birak = () => {};
  adSozu = new Promise<void>((r) => (birak = r));
  agYok = true;
  const { s, kapat } = await ac(YER);
  assert.equal(secili(s), "soruyor");
  assert.equal(adlariOf(s).onYeni("Aisle 9"), null);
  // Yanıt beklenmeden, aynı anda okutma gelir
  okuyucu.onOkut({ kod: "8690000000017" });
  await otur();
  assert.deepEqual(kuyruk().map((x) => [x.barkod, x.bolum, x.bolumId]), [["8690000000017", "Aisle 9", null]]);
  assert.ok((secili(s) as number) < 0, "geçici kimlik");
  assert.equal(secici(s)!.ad, "Aisle 9");
  assert.deepEqual(adlar, [[null, "Aisle 9", 31]]);
  agYok = false;
  birak();
  await otur();
  assert.equal(secili(s), 9, "numarası gelince aynı bölüm seçili kalır");
  assert.equal(secici(s)!.ad, "Aisle 9");
  assert.match(notu(s), /Aisle 9/);
  agYok = true;
  await okut("8690000000024");
  assert.deepEqual(kuyruk().filter((x) => x.barkod === "8690000000024").map((x) => [x.bolum, x.bolumId]), [["Aisle 9", 9]]);
  kapat();
});

test("ad alanı açıkken okutma yazılmaz, nedeni alanın içinde yazar (pencerenin arkasında değil); alan kapanınca yazılır", async () => {
  agYok = true;
  const { s, kapat } = await ac(YER);
  soru(s)!.onSec(1);
  await otur();
  adlariOf(s).onAcik(true);
  assert.equal((okuyucu as unknown as { almaz: () => boolean }).almaz(), true, "hata tonu çalar");
  await okut("8690000000017");
  assert.deepEqual(kuyruk(), [], "eski bölüme de yazılmaz");
  assert.match(adlariOf(s).okutma ?? "", /Not recorded: save the section name first, then scan again/);
  assert.equal(uyari(s), "", "aynı cümle sayfada ikinci kez yazılmaz");
  adlariOf(s).onAcik(false);
  assert.equal(adlariOf(s).okutma ?? null, null, "alan yeniden açılınca eski uyarı durmaz");
  adlariOf(s).onAcik(true);
  (okuyucu as unknown as { onHata: (h: { kod: string; neden: string }) => void }).onHata({ kod: "8690000000018", neden: "saglama" });
  assert.match(adlariOf(s).okutma ?? "", /Not recorded/, "okunamayan kod da alanda söylenir");
  adlariOf(s).onAcik(false);
  await okut("8690000000017");
  assert.deepEqual(kuyruk().map((x) => x.bolumId), [1]);
  kapat();
});

test("bağlantı yokken: ad telefonda durur, sayfa yenilenince de seçilidir; reddedilen ad bırakılır ve söylenir", async () => {
  adSonucu = "yok";
  agYok = true;
  const ilk = await ac(YER);
  adlariOf(ilk.s).onYeni("Aisle 9");
  await okut("8690000000017");
  assert.match(notu(ilk.s), /will be saved when the connection is back/);
  ilk.kapat();
  const { s, kapat } = await ac(YER);
  assert.equal(secici(s)?.ad ?? "soruyor", "Aisle 9");
  await okut("8690000000024");
  assert.deepEqual(kuyruk().map((x) => [x.bolum, x.bolumId]), [["Aisle 9", null], ["Aisle 9", null]]);
  kapat();

  adSonucu = { ok: false, error: "This looks like a barcode. Enter the section name", kesin: true };
  agYok = false;
  const red = await ac(YER);
  await otur();
  assert.equal(secili(red.s), "soruyor", "reddedilen ad seçili kalmaz");
  assert.equal(yerel.get("asilpos.sayim.yeni-bolum:31") ?? "[]", "[]");
  red.kapat();
});

test("kayıtlı ad seçilir: sayımdaysa hemen, değilse adıyla katılır; adı düzeltmek yalnız yetkilide ve bekleyen okutma gittikten sonra", async () => {
  agYok = true;
  const { s, kapat } = await ac({ ...YER, yetkili: true });
  assert.deepEqual(adlariOf(s).hepsi.map((b) => [b.id, !!b.arsiv]), [[1, false], [2, false], [7, true], [3, false]]);
  assert.deepEqual(adlariOf(s).oneriler, ["Top shelf"]);
  adlariOf(s).onVar({ id: 2, ad: "Shelf B" });
  await otur();
  assert.equal(secili(s), 2);
  assert.match(notu(s), /already exists/);
  await okut("8690000000017");
  assert.match((await adlariOf(s).onDuzelt!(1, "Aisle 1"))!, /./, "okutmalar beklerken ad değişmez");
  assert.equal(AD[1], "Shelf A");
  kapat();

  agYok = false;
  depo.clear();
  const iki = await ac({ ...YER, yetkili: true });
  assert.match((await adlariOf(iki.s).onDuzelt!(1, "Shelf B"))!, /already has a section/);
  assert.equal(await adlariOf(iki.s).onDuzelt!(1, "Aisle 1"), null);
  await otur();
  assert.equal(adlariOf(iki.s).hepsi.find((b) => b.id === 1)!.ad, "Aisle 1");
  iki.kapat();
  const personel = await ac(YER);
  assert.equal(adlariOf(personel.s).onDuzelt, undefined);
  personel.kapat();
});

test("kamera penceresinin listesinde de ad yazılır: ad seçilince pencere kapanır, ad düzeltilmez", async () => {
  agYok = true;
  const { s, kapat } = await ac({ ...YER, yetkili: true });
  const g = kutu(s).kameraGorunumu as { secim: { liste: (kapat: () => void) => Oge } };
  let kapandi = 0;
  const adlar_ = g.secim.liste(() => void kapandi++).props.adlar as Adlar;
  assert.equal(adlar_.onDuzelt, undefined);
  assert.equal(adlar_.onYeni("Aisle 9"), null);
  await otur();
  assert.deepEqual([kapandi, secici(s)!.ad], [1, "Aisle 9"]);
  kapat();
});

test("bölüm adı yalnız sayımda: yeri verilmeyen belgede liste bugünkü gibi", async () => {
  const { s, kapat } = await ac();
  assert.equal(s.bul((e) => !!e.props.adlar).length, 0);
  assert.equal((soru(s) as unknown as { eklenebilir?: unknown }).eklenebilir, undefined);
  kapat();
});
