// Bölüm sayımında okutma ekranı (src/components/magaza/sayim-ekrani.tsx; docs/MAGAZA-STOK.md › Bölüm sayımı), kanca sahnesinde
// (tests/helpers/kanca-sahnesi.ts): tarayıcı ve veritabanı yok, sunucunun yanıtları benzetim.
// - soru yanıtlanınca okutma kutusu aynı kutu kalır (dinleyicileri ve odağı kaybolmaz), yalnız kamera düğmesi bekler;
// - yalnız tek bölümle açılmış sayımın bölümü kendiliğinden seçilir; seçili bölüm sayımdan çıkınca ötekine geçilmez, sorulur;
// - "Bitti" denen bölüm hemen bırakılır, sayfa yenilenince geri gelmez;
// - geç gelen yanıt sonradan yapılan seçimi değiştirmez, yanıt beklerken bölüm seçilebilir;
// - bölüm adı yazılmaz: yeni bölümün adını sistem verir, bağlantı yokken de hemen seçilir ve okutma ona yazılır; iç depoya mal
//   kabulde de.
// Akışın tamamı gerçek tarayıcıda: scripts/magaza-bolum-sayimi-e2e.ts ve scripts/magaza-bolumleri-e2e.ts. Çalıştırma: npx tsx --test tests/bolum-sayimi-okutma-ekrani.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, beforeEach, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createContext, isValidElement, useEffect, type ComponentProps, type Context, type ReactElement, type ReactNode } from "react";

import { sonucuBildir } from "../src/components/barkod/geri-bildirim";
import { okunamadiMetni } from "../src/lib/barkod/metin";
import type { IslemSonucu } from "../src/lib/barkod/okutma";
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
let yazimSonucu: { ok: boolean; error?: string; kesin?: true } = { ok: true };
/** Okutmalar sunucuya ulaşmıyor */
let agYok = false;
/** Yeni bölüm: sunucuya sorulanlar, yanıtın sözü ve yanıt ("yok": bağlantı kesik) */
let adlar: unknown[] = [];
let adSozu: Promise<unknown> = Promise.resolve();
let adSonucu: "ok" | "yok" | { ok: false; error: string; kesin: true } = "ok";
/** Numarası sorulan ama adı sonradan değişmiş kayıtlı bölüm */
let adiDegisen: number | null = null;
const depo = new Map<string, unknown>();
const yerel = new Map<string, string>();
let okuyucu: { onOkut: (x: { kod: string }) => unknown; etkin: boolean; bekletilen?: unknown };
/** Kutu ve okuyucu dinlemeye başlayınca (sayfa hazır olmadan okutulanlar o an gelir) */
let dinleyince: () => void = () => {};
/** Sözlüğün sunucudan yanıtı bu söz tutulunca gelir */
let sozlukSozu: Promise<unknown> = Promise.resolve();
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
      if (adiDegisen !== null) {
        sunucu.set(adiDegisen, "sayiliyor");
        return { ok: true, data: { id: adiDegisen, ad: AD[adiDegisen], durum: "var" } };
      }
      AD[9] = ad;
      sunucu.set(9, "sayiliyor");
      return { ok: true, data: { id: 9, ad, durum: "eklendi" } };
    },
  });
  sahte(src("server/actions/stok-belgesi.ts"), {});
  sahte(src("components/barkod/okutma-kutusu.tsx"), { OkutmaKutusu: () => null, OkunamayanKod: createContext(null) });
  sahte(src("components/barkod/use-barkod-okuyucu.ts"), {
    useBarkodOkuyucu: (o: typeof okuyucu) => {
      okuyucu = o;
      useEffect(() => {
        if (o.etkin) dinleyince();
      }, [o.etkin]);
    },
  });
  sahte(src("components/magaza/sayim-depo.ts"), {
    cihazKimligi: () => "tel-0123456789abcdef0001",
    depoAc: async () => ({ oku: async (k: string) => depo.get(k), yaz: async (k: string, v: unknown) => void depo.set(k, v), degistir: async (k: string, fn: (v: unknown) => unknown) => (depo.set(k, fn(depo.get(k))), depo.get(k)) }),
  });
  sahte(src("components/magaza/sayim-gonder.ts"), {
    sayimIstegi: async (adres: string) => {
      if (!adres.includes("belge=")) await sozlukSozu;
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
  [adlar, adSozu, adSonucu, adiDegisen] = [[], Promise.resolve(), "ok", null];
  yerel.clear();
  depo.clear();
  dinleyince = () => {};
  sozlukSozu = Promise.resolve();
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

/** Telefonun kuyruğundaki okutmaların bölümü */
const bekleyenBolumler = () => [...depo.values()].flatMap((x) => ((x as { bekleyen?: { olay?: { bolumId?: number } }[] }).bekleyen ?? []).map((o) => o.olay?.bolumId));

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

// ---------------------------------------------------------------- Yeni bölüm: adını sistem verir

/** Yerin arşivdeki ya da adı değişmiş "Section 1" ve "Section 2"si var: sıradaki 3 */
const YER: Partial<Props> = { yer: { depoId: null, numaralar: { dolu: [1, 2], ayrilan: [] } } };
type Yeni = { adlar: string[]; onSec: (ad: string) => void };
const yeniOf = (s: S) => s.bul((e) => !!e.props.yeni && "onSec" in e.props)[0]?.props.yeni as Yeni;
const kuyruk = () => [...depo.values()].flatMap((v) => ((v as { bekleyen?: Record<string, unknown>[] } | undefined)?.bekleyen ?? []).map((x) => (x.olay ?? x) as { barkod: string; bolum: string | null; bolumId?: number | null }));
const okut = async (kod: string) => {
  okuyucu.onOkut({ kod });
  await otur();
};
const notu = (s: S) => s.bul((e) => "data-bolum-notu" in e.props).map((e) => yazi(e)).join();
/** Sayfada ve kamera penceresinde sayanın yazabileceği ya da düzeltebileceği bir bölüm adı */
const adYazilir = (s: S) => s.bul((e) => "adlar" in e.props || "onKaydet" in e.props || "onDuzelt" in e.props || "data-yeni-bolum-formu" in e.props).length;

test("yeni bölüm hemen seçilir, sonraki okutma ona yazılır: sunucu yanıt vermeden adıyla, verince numarasıyla", async () => {
  let birak = () => {};
  adSozu = new Promise<void>((r) => (birak = r));
  agYok = true;
  const { s, kapat } = await ac(YER);
  assert.equal(secili(s), "soruyor");
  assert.deepEqual([yeniOf(s).adlar, adYazilir(s)], [["Section 3"], 0], "tek düğme, sıradaki numara; ad yazılmaz");
  yeniOf(s).onSec("Section 3");
  // Yanıt beklenmeden, aynı anda okutma gelir
  okuyucu.onOkut({ kod: "8690000000017" });
  await otur();
  assert.deepEqual(kuyruk().map((x) => [x.barkod, x.bolum, x.bolumId]), [["8690000000017", "Section 3", null]]);
  assert.ok((secili(s) as number) < 0, "geçici kimlik");
  assert.equal(secici(s)!.ad, "Section 3");
  assert.deepEqual(yeniOf(s).adlar, ["Section 4"], "bekleyen numara yeniden önerilmez");
  assert.deepEqual(adlar, [[null, "Section 3", 31]]);
  agYok = false;
  birak();
  await otur();
  assert.equal(secili(s), 9, "kimliği gelince aynı bölüm seçili kalır");
  assert.match(notu(s), /“Section 3” added and selected/);
  assert.deepEqual(yeniOf(s).adlar, ["Section 4"]);
  agYok = true;
  await okut("8690000000024");
  assert.deepEqual(kuyruk().filter((x) => x.barkod === "8690000000024").map((x) => [x.bolum, x.bolumId]), [["Section 3", 9]]);
  kapat();
});

test("numarası verilmiş bölümün adı bu arada değişmişse o bölüm seçilir: ne okutma kaybolur ne ad yeniden sorulur", async () => {
  adiDegisen = 3;
  const { s, kapat } = await ac(YER);
  yeniOf(s).onSec("Section 3");
  await otur();
  await otur();
  assert.deepEqual([secili(s), secici(s)!.ad], [3, "Shelf C"]);
  assert.equal(yerel.get("asilpos.sayim.yeni-bolum:31") ?? "[]", "[]", "bekleyen ad kalmaz");
  agYok = true;
  await okut("8690000000017");
  assert.deepEqual(kuyruk().map((x) => [x.bolum, x.bolumId]), [["Shelf C", 3]]);
  kapat();
});

test("bölüm seçilmeden okutma yazılmaz ve hata sesi çalar; önce bölüm seçilmesi söylenir", async () => {
  agYok = true;
  const { s, kapat } = await ac(YER);
  assert.equal((okuyucu as unknown as { almaz: () => boolean }).almaz(), true);
  await okut("8690000000017");
  assert.deepEqual(kuyruk(), []);
  assert.match(s.bul((e) => "data-sayim-uyari" in e.props).map((e) => yazi(e)).join(), /Not recorded: choose the section you're counting first/);
  soru(s)!.onSec(1);
  await otur();
  await okut("8690000000017");
  assert.deepEqual(kuyruk().map((x) => x.bolumId), [1]);
  kapat();
});

test("bölüm listesi açıkken okutma eski bölüme yazılmaz: hata sesi, nedeni listenin üstünde; kapanınca sürer", async () => {
  agYok = true;
  const { s, kapat } = await ac(YER);
  soru(s)!.onSec(1);
  await otur();
  const liste = () => secici(s) as unknown as { onAcik: (acik: boolean) => void; uyari: string | null };
  const almaz = () => (okuyucu as unknown as { almaz: () => boolean }).almaz();
  liste().onAcik(true);
  await otur();
  assert.equal(almaz(), true);
  await okut("8690000000017");
  assert.deepEqual([kuyruk(), liste().uyari], [[], "Not recorded: choose the section first, then scan again"]);
  liste().onAcik(false);
  await otur();
  assert.deepEqual([almaz(), secili(s)], [false, 1]);
  await okut("8690000000017");
  assert.deepEqual([kuyruk().map((x) => x.bolumId), liste().uyari], [[1], null]);

  // "Bölüm ekle" penceresi ve kamera penceresinin listesi de aynı kuralda; biri kapanınca öbürü hâlâ açıksa okutma yazılmaz
  (kart(s) as unknown as { onEkle: () => void }).onEkle();
  await otur();
  const pencere = () => s.tek((e) => "onKapat" in e.props && "hata" in e.props && "onSec" in e.props).props as unknown as ReturnType<typeof liste>;
  const kameraListesi = () => (kutu(s).kameraGorunumu as { secim: { liste: (kapat: () => void) => Oge } }).secim.liste(() => {}).props as unknown as ReturnType<typeof liste>;
  for (const acilan of [pencere, kameraListesi]) {
    liste().onAcik(true);
    acilan().onAcik(true);
    liste().onAcik(false);
    await otur();
    await okut("8690000000024");
    assert.deepEqual([almaz(), kuyruk().length, acilan().uyari], [true, 1, "Not recorded: choose the section first, then scan again"]);
    acilan().onAcik(false);
    await otur();
    assert.equal(almaz(), false);
  }
  kapat();
});

test("ardı ardına iki yeni bölüm: ilkinin geç gelen yanıtı ikincisini ilkine çevirmez", async (t) => {
  let birak = () => {};
  const beklet = () => (adSozu = new Promise<void>((r) => (birak = r)));
  beklet();
  const { s, kapat } = await ac(YER);
  yeniOf(s).onSec("Section 3");
  await otur();
  // Okutma bölümü yanıttan önce açtı, ekran kimliğini sunucudan yeniden okuyunca öğrendi
  AD[9] = "Section 3";
  sunucu.set(9, "sayiliyor");
  const simdi = Date.now;
  t.after(() => void (Date.now = simdi));
  let gecen = 0;
  const yenidenOkunur = async () => {
    Date.now = () => simdi() + (gecen += 60_000);
    document.dispatchEvent(new Event("visibilitychange"));
    await otur();
  };
  await yenidenOkunur();
  assert.equal(secili(s), 9);
  birak();
  await otur();
  // İkinci bölümün yanıtı daha gelmeden ekran bir kez daha okunur
  beklet();
  yeniOf(s).onSec("Section 4");
  await otur();
  await yenidenOkunur();
  assert.deepEqual([(secili(s) as number) < 0, secici(s)!.ad], [true, "Section 4"]);
  agYok = true;
  await okut("8690000000024");
  assert.deepEqual(kuyruk().map((x) => [x.bolum, x.bolumId]), [["Section 4", null]]);
  kapat();
});

test("bağlantı yokken: bölüm telefonda durur, sayfa yenilenince de seçilidir; reddedilen bölüm bırakılır ve söylenir", async () => {
  adSonucu = "yok";
  agYok = true;
  const ilk = await ac(YER);
  yeniOf(ilk.s).onSec("Section 3");
  await okut("8690000000017");
  assert.match(notu(ilk.s), /will be saved when the connection is back/);
  ilk.kapat();
  const { s, kapat } = await ac(YER);
  assert.equal(secici(s)?.ad ?? "soruyor", "Section 3");
  assert.deepEqual(yeniOf(s).adlar, ["Section 4"]);
  await okut("8690000000024");
  assert.deepEqual(kuyruk().map((x) => [x.bolum, x.bolumId]), [["Section 3", null], ["Section 3", null]]);
  kapat();

  adSonucu = { ok: false, error: "The section was not found", kesin: true };
  agYok = false;
  const red = await ac(YER);
  await otur();
  assert.equal(secili(red.s), "soruyor", "reddedilen bölüm seçili kalmaz");
  assert.equal(yerel.get("asilpos.sayim.yeni-bolum:31") ?? "[]", "[]");
  red.kapat();
});

test("önceki sürümde yazılmış özel ad telefonda bekliyorsa bugünkü gibi sürer", async () => {
  yerel.set("asilpos.sayim.yeni-bolum:31", JSON.stringify([{ id: -1, ad: "Till side" }]));
  yerel.set(KIMLIK, "-1");
  yerel.set(AN, String(Date.now()));
  agYok = true;
  const { s, kapat } = await ac(YER);
  assert.equal(secici(s)!.ad, "Till side");
  await okut("8690000000017");
  assert.deepEqual(kuyruk().map((x) => [x.bolum, x.bolumId]), [["Till side", null]]);
  assert.deepEqual(adlar[0], [null, "Till side", 31]);
  kapat();
});

test("sayımda olmayan kayıtlı bölüm listeden seçilir ve sayıma katılır; adı yetkili de burada değiştiremez", async () => {
  agYok = true;
  const { s, kapat } = await ac({ ...YER, yetkili: true });
  assert.equal(adYazilir(s), 0);
  assert.deepEqual((soru(s) as unknown as { eklenebilir: { id: number }[] }).eklenebilir.map((b) => b.id), [3]);
  soru(s)!.onSec(3);
  // Kimliği biliniyor: adla gitseydi, adı bu arada değişen bölümün yerine eski adıyla ikinci bir bölüm açılırdı
  await okut("8690000000017");
  assert.deepEqual(kuyruk().map((x) => [x.bolum, x.bolumId]), [["Shelf C", 3]]);
  // Katma isteği gitmeden sayım başka telefondan bitirilebilir: bölümü okutmanın kendisi de sayıma katar
  assert.equal((kuyruk()[0] as { sayimaKat?: true }).sayimaKat, true);
  assert.deepEqual([gonderilen, adlar], [[{ ekle: [3] }], []]);
  kapat();
});

test("sayımda olmayan kayıtlı bölüm bağlantı yokken seçilir, bu arada adı değişir: aynı bölüm kalır", async () => {
  yanitSozu = Promise.reject(new TypeError("Failed to fetch"));
  yanitSozu.catch(() => {});
  agYok = true;
  const ilk = await ac(YER);
  soru(ilk.s)!.onSec(3);
  await okut("8690000000017");
  assert.deepEqual([secici(ilk.s)!.ad, (secili(ilk.s) as number) < 0], ["Shelf C", true]);
  assert.match(notu(ilk.s), /will be saved when the connection is back/);
  ilk.kapat();

  AD[3] = "Back wall";
  try {
    [yanitSozu, agYok] = [Promise.resolve(), false];
    const { s, kapat } = await ac(YER);
    await otur();
    await otur();
    assert.deepEqual([secili(s), secici(s)!.ad, adlar], [3, "Back wall", []], "adla yeni bölüm açılmaz");
    assert.deepEqual(gonderilen.at(-1), { ekle: [3] });
    kapat();
  } finally {
    AD[3] = "Shelf C";
  }

  // Bölüm artık sayıma alınamıyor (arşivlendi): seçim bırakılır, nedeni yazar, yeniden denenmez
  sunucu.delete(3);
  yazimSonucu = { ok: false, error: "Bu bölüm arşivde: başka bölüm seçin", kesin: true };
  gonderilen = [];
  const red = await ac(YER);
  soru(red.s)!.onSec(3);
  await otur();
  await otur();
  assert.equal(secili(red.s), "soruyor");
  assert.equal(yerel.get("asilpos.sayim.yeni-bolum:31") ?? "[]", "[]");
  assert.equal(gonderilen.length, 1);
  red.kapat();
});

test("kamera penceresinin listesi sayfadakiyle aynı: yeni bölüm seçilince pencere kapanır, ad yazılmaz", async () => {
  agYok = true;
  const { s, kapat } = await ac({ ...YER, yetkili: true });
  const g = kutu(s).kameraGorunumu as { secim: { secili: string; liste: (kapat: () => void) => Oge } };
  let kapandi = 0;
  const liste = g.secim.liste(() => void kapandi++).props;
  assert.equal("adlar" in liste, false);
  assert.deepEqual((liste.yeni as Yeni).adlar, ["Section 3"]);
  (liste.yeni as Yeni).onSec("Section 3");
  await otur();
  assert.deepEqual([kapandi, secici(s)!.ad], [1, "Section 3"]);
  kapat();
});

test("bölümü olmayan yerin tam sayımında ilk üç bölüm hazır: sayfadaki düğmede ve kamera penceresinde; seçilmeden okutma yine yazılır", async () => {
  agYok = true;
  const tam = { ...belge(), kapsam: "tam", bolumSayimi: undefined } as Props["belge"];
  const { s, kapat } = await ac({ belge: tam, bolumler: undefined, yer: { depoId: 5, numaralar: { dolu: [], ayrilan: [] } } });
  assert.deepEqual([yeniOf(s).adlar, secici(s)!.ad, adYazilir(s)], [["Section 1", "Section 2", "Section 3"], "No section", 0]);
  const g = kutu(s).kameraGorunumu as { secim: { secili: string; liste: (kapat: () => void) => Oge } };
  assert.deepEqual([g.secim.secili, (g.secim.liste(() => {}).props.yeni as Yeni).adlar.length], ["No section", 3]);
  await okut("8690000000017");
  assert.equal(kuyruk()[0].bolumId, undefined, "raf notlu sayım bugünkü gibi");
  yeniOf(s).onSec("Section 2");
  await okut("8690000000024");
  assert.deepEqual(kuyruk().filter((x) => x.barkod === "8690000000024").map((x) => [x.bolum, x.bolumId]), [["Section 2", null]]);
  assert.deepEqual([secici(s)!.ad, yeniOf(s).adlar], ["Section 2", ["Section 1"]]);
  kapat();
});

test("bölümü olmayan depoya mal kabul: aynı seçici, hazır bölümler; seçilmeden okutma da yazılır, raf notu kutusu yok", async () => {
  agYok = true;
  const mal = { ...belge(), durum: "taslak", kapsam: "tam", bolumSayimi: undefined } as Props["belge"];
  const { s, kapat } = await ac({ tur: "mal_kabul", belge: mal, bolumler: undefined, yer: { depoId: 5, numaralar: { dolu: [], ayrilan: [] } } });
  assert.deepEqual([yeniOf(s).adlar, secici(s)!.ad, adYazilir(s)], [["Section 1", "Section 2", "Section 3"], "No section", 0]);
  assert.equal(s.bul((e) => e.props.id === "raf-notu").length, 0);
  await okut("8690000000017");
  yeniOf(s).onSec("Section 1");
  await okut("8690000000024");
  assert.deepEqual(kuyruk().map((x) => [x.bolum, x.bolumId]), [[null, undefined], ["Section 1", null]]);
  assert.deepEqual(adlar, [[5, "Section 1", 31]]);
  kapat();
});

test("yeni bölüm yalnız yeri verilen belgede: çıkışta ve transferde liste bugünkü gibi", async () => {
  const { s, kapat } = await ac();
  assert.equal(s.bul((e) => !!e.props.yeni).length, 0);
  assert.equal((soru(s) as unknown as { eklenebilir?: unknown }).eklenebilir, undefined);
  kapat();
});

// ---------------------------------------------------------------- Sayfa hazır olmadan okutulanlar

const HAVLU = "8680000000013";
const TEPSI = "8680000000044";
/** Sağlaması tutmayan kod */
const BOZUK = "8680000000091";
/** İşleyiciden çıkan sonuçlar, okuyucunun ve okutma kutusunun ortak yolundan ekrana gelir */
const gelir = (...kodlar: string[]) => {
  for (const kod of kodlar) {
    const o = { kod, kaynak: "metin" as const, zaman: 0, bicim: "ean_13" as const };
    const x: IslemSonucu = kod === BOZUK ? { tur: "okunamadi", hata: { ...o, neden: "saglama" } } : { tur: "okundu", okutma: o };
    sonucuBildir(x, okuyucu as Parameters<typeof sonucuBildir>[1]);
  }
};
const bekleyenler = () => [...depo.values()].flatMap((x) => ((x as { bekleyen?: { olay?: { barkod: string; bolumId?: number } }[] }).bekleyen ?? []).map((o) => o.olay?.barkod));
const RET = okunamadiMetni("saglama", "en");

test("sayfa hazır olmadan okutulan, telefonda saklanan bölüme yazılır: çok bölümlü sayımda ret, mal kabulde varsayılan bölüm değil", async () => {
  const mal: Partial<Props> = { tur: "mal_kabul", belge: { ...belge(), durum: "taslak", kapsam: "tam", bolumSayimi: undefined } as Props["belge"], bolumler: { ...bolumluk(), varsayilanBolum: 1 } };
  for (const ek of [{}, mal]) {
    agYok = true;
    depo.clear();
    yerel.set(KIMLIK, "2");
    yerel.set(AN, String(Date.now()));
    dinleyince = () => gelir(HAVLU);
    const { s, kapat } = await ac(ek);
    assert.equal(secili(s), 2);
    assert.deepEqual(bekleyenBolumler(), [2]);
    kapat();
  }
});

test("okutma kutusunun kendi yolu (dize biçimi) da ekranın bekletme sırasından geçer", async () => {
  const { s, kapat } = await ac();
  const { value } = s.tek((e) => !!(e.props.value as { taniyor?: unknown } | undefined)?.taniyor).props as { value: { bekletilen: unknown } };
  assert.ok(value.bekletilen);
  assert.equal(value.bekletilen, okuyucu.bekletilen);
  kapat();

  const ortam = sahteOrtam();
  const [alinan, bekletilen] = [[] as string[], { current: [] as IslemSonucu[] | null }];
  type K = ComponentProps<typeof kutuModulu.OkutmaKutusu>;
  const k = sahne<K>(
    kutuModulu.OkutmaKutusu,
    { dil: "en", onOkut: (o) => void alinan.push(o.kod) },
    { baglam: new Map<Context<unknown>, unknown>([[kutuModulu.OkunamayanKod as Context<unknown>, { taniyor: () => false, onHata: () => {}, bekletilen }]]) },
  );
  const el = Object.assign(new EventTarget(), { value: "", closest: () => null });
  (k.tek((e) => "data-barkod-kutusu" in e.props).props.ref as { current: unknown }).current = el;
  k.ciz({ kamera: true });
  const dize = (data: string) => el.dispatchEvent(Object.assign(new Event("beforeinput", { cancelable: true }), { data, inputType: "insertText" }));
  dize(HAVLU);
  dize(BOZUK);
  assert.deepEqual([alinan, bekletilen.current?.map((x) => x.tur)], [[], ["okundu", "okunamadi"]]);
  bekletilen.current = null;
  dize(TEPSI);
  assert.deepEqual(alinan, [TEPSI]);
  k.kaldir();
  ortam.kaldir();
});

test("sayfa hazır olmadan okutulan, sağlaması tutmayan ama katalogda olan barkod sözlük okununca sırasında yazılır", async () => {
  agYok = true;
  yerel.set(KIMLIK, "2");
  yerel.set(AN, String(Date.now()));
  depo.set("asilpos.sayim.sozluk:nairobi", { etag: "x", urunler: [[7, BOZUK, "Tray", "adet", "", 0]] });
  dinleyince = () => gelir(HAVLU, BOZUK, TEPSI);
  const { s, kapat } = await ac();
  assert.deepEqual(bekleyenler(), [HAVLU, BOZUK, TEPSI]);
  assert.ok(!yazi(s.agac).includes(RET));
  kapat();
});

test("sözlük hiç gelmezse bekletilen okutmalar takılmaz; okunamayanın nedeni ardından gelen okutmayla silinmez", async (t) => {
  const kur = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", ((f: () => void, ms = 0) => kur(f, Math.min(ms, 60))) as typeof setTimeout);
  agYok = true;
  yerel.set(KIMLIK, "2");
  yerel.set(AN, String(Date.now()));
  sozlukSozu = new Promise(() => {});
  dinleyince = () => gelir(HAVLU, BOZUK, TEPSI);
  const { s, kapat } = await ac();
  assert.deepEqual(bekleyenler(), [HAVLU], "okunan kod sözlüğü beklemez");
  gelir(HAVLU);
  await new Promise((r) => kur(r, 80));
  await otur();
  assert.deepEqual(bekleyenler(), [HAVLU, TEPSI, HAVLU]);
  assert.ok(yazi(s.agac).includes(RET));
  gelir(TEPSI);
  await otur();
  assert.deepEqual(bekleyenler(), [HAVLU, TEPSI, HAVLU, TEPSI], "sonraki okutma beklemez");
  assert.ok(!yazi(s.agac).includes(RET));
  kapat();
});

/** Sözlük gelmeden bozuk koddan sonra okutulan, kişi yer değiştirmeden önce okunduğu bölüme yazılır */
for (const [ad, yap] of [
  ["bölüm listesi açılınca", (s) => (secici(s) as unknown as { onAcik: (a: boolean) => void }).onAcik(true)],
  ["başka bölüm seçilince", (s) => secici(s)!.onSec(1)],
  ["bölüm bitirilince", (s) => kart(s).onDurum(2, "bitti")],
  ["sayfadan çıkılınca", null],
] as [string, ((s: S) => void) | null][])
  test(`bekletilen okutma ${ad} kaybolmaz, okutulduğu bölüme yazılır`, async () => {
    agYok = true;
    yerel.set(KIMLIK, "2");
    yerel.set(AN, String(Date.now()));
    sozlukSozu = new Promise(() => {});
    dinleyince = () => gelir(BOZUK, TEPSI);
    const { s, kapat } = await ac();
    assert.deepEqual(bekleyenler(), []);
    if (yap) yap(s);
    else kapat();
    await otur();
    assert.deepEqual(bekleyenler(), [TEPSI]);
    assert.deepEqual(bekleyenBolumler(), [2]);
    if (yap) kapat();
  });
