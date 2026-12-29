// Mağaza sayımı, telefonun okutması (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu): saf kurallar.
//
// kuyruk     Sıra korunur (önden en çok 200 okutma, düzeltme tek başına ve önceki okutmalardan sonra), aynı kimlik bir kez,
//            yanıt kimliğe göre işlenir (gönderim sürerken eklenen kaybolmaz), reddedilen ayrı listeye, sonucu gelmeyen kalır;
//            ağ ve geçici hatada yeniden, 401'de bekler, 400/404/413'te reddeder; geri çekilme 2 sn'den 5 dakikaya.
// olay       Uçtaki olay denetimi: tanınmayan alan atılır, kesirli ve sıfır adet, geri almasız eksi, uuid olmayan kimlik kodla
//            reddedilir; zarf ileri uyumlu (tanınmayan alan atılır).
// sözlük     Okutulan kod sunucunun normalleştirmesiyle bulunur; kategori sayımının kategori ağacı ara seviyeleri de verir.
// metin      İki dil aynı anahtarlarla; her red ve istek kodunun iki dilde nedeni var; İngilizcede Türkçe harf yok.
// menü       Sayım yalnız stoğu açık perakende şubede (Kenya, İzmir mağaza); Tuzla, Marina, "Tümü" ve yabancı kafede hiçbir
//            menüde mağaza adresi yok; telefonun alt çubuğu boş hücresiz ve rolün boyunda.
// kör        Yanıt türlerinde beklenen, fark ve stok anahtarı yok (uçların gerçek yanıtı tests/magaza-sayim-db.test.ts).
//
// Çalıştırma: npx tsx --test tests/magaza-sayim.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { NAV_FOOTER, NAV_GROUPS, bottomNavFor, navTreeFor, screenFeatureOn } from "../src/components/panel/nav";
import { kutudaMetinOkutmasi } from "../src/lib/barkod/algilayici";
import { BRANCH_FEATURE_IDS, featureInScope, kapsamSubeTipi } from "../src/lib/branch-features";
import { ALL_BRANCHES, type BranchRow } from "../src/lib/branches";
import { MAGAZA_SAYIM_YOLU, magazaEkraniAcik, magazaEkraniMi } from "../src/lib/perakende/magaza-ekranlari";
import {
  baskaSekmeIsledi,
  bekleyenEtkisi,
  bosKuyruk,
  donusYenilemesi,
  geriCekilme,
  GERI_CEKILME_EN_COK_MS,
  GERI_CEKILME_ILK_MS,
  hataKarari,
  kisininBekleyeni,
  kuyrugaEkle,
  kuyrukAnahtari,
  kuyrukAnahtariOku,
  kuyrukEtiketle,
  kuyrukGostergesi,
  kuyrukOku,
  partiKimlikleri,
  partiyiReddet,
  reddedilenleriTemizle,
  sayimIlerlemesi,
  siradakiParti,
  tekGonderim,
  telefondakiKuyruklar,
  toplamlarEskiMi,
  yanitiIsle,
  type KuyrukKaydi,
  type KuyrukOgesi,
} from "../src/lib/perakende/sayim-kuyruk";
import { redMetni, sayimMetinleri, sayimSayfaBasligi } from "../src/lib/perakende/sayim-metin";
import { kategoriAgaci, SayimSozlugu, sozlukEskidiMi, sozlukToplamlaraGoreEskiMi, type SozlukSatiri } from "../src/lib/perakende/sayim-sozluk";
import { KOR_SAYIM_YASAK_ANAHTARLAR, olayDenetle, SAYIM_ISTEK_HATALARI, SAYIM_OLAY_REDLERI, SAYIM_TOPLU_EN_COK, sayimZarfiSemasi, type SayimOlayi } from "../src/lib/perakende/sayim-ucu";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const zaman = "2026-12-11T09:00:00.000Z";
const okutma = (barkod = "8680000000013", adet = 1, ek: Partial<SayimOlayi> = {}): KuyrukOgesi => ({ tur: "okutma", olay: { id: uuid(), barkod, adet, geriAlinan: null, bolum: null, zaman, ...ek }, eklendi: 1 });
const duzeltme = (olayId: string, yeniAdet: number, barkod = "8680000000013", eskiAdet = 1): KuyrukOgesi => ({
  tur: "duzeltme",
  duzeltme: { olayId, yeniAdet, geriAlmaId: uuid(), yeniOlayId: yeniAdet > 0 ? uuid() : null, zaman },
  yerel: { barkod, eskiAdet },
  eklendi: 1,
});
const kuyruk = (...ogeler: KuyrukOgesi[]): KuyrukKaydi => ogeler.reduce(kuyrugaEkle, bosKuyruk(7, 42));
const idOf = (o: KuyrukOgesi) => (o.tur === "okutma" ? o.olay.id : o.duzeltme.geriAlmaId);

// ---------------------------------------------------------------- Kuyruk

test("kuyruk: kişi ve belge başına; başka kişinin ya da bozuk kayıt boş kuyruk", () => {
  assert.equal(kuyrukAnahtari(7, 42), "asilpos.sayim.kuyruk:7:42");
  assert.notEqual(kuyrukAnahtari(7, 42), kuyrukAnahtari(8, 42));
  const k = kuyruk(okutma());
  assert.deepEqual(kuyrukOku(JSON.parse(JSON.stringify(k)), 7, 42), k, "yeniden yüklemede aynı kuyruk");
  assert.deepEqual(kuyrukOku(k, 8, 42).bekleyen, [], "başka kişinin okutmaları yeni kişinin adına gitmez");
  assert.deepEqual(kuyrukOku(k, 7, 43).bekleyen, [], "başka belge");
  for (const bozuk of [null, undefined, "x", 3, { kisi: 7, belge: 42 }, { kisi: 7, belge: 42, bekleyen: "x", reddedilen: [] }]) assert.deepEqual(kuyrukOku(bozuk, 7, 42), bosKuyruk(7, 42));
});

test("kuyruk: aynı kimlik ikinci kez eklenmez; sıra korunur", () => {
  const a = okutma();
  const b = okutma("8680000000020");
  const k = kuyrugaEkle(kuyrugaEkle(kuyruk(a, b), a), b);
  assert.deepEqual(k.bekleyen.map(idOf), [a, b].map(idOf));
});

test("kuyruk: önden en çok 200 okutma; düzeltme tek başına ve önceki okutmalar yazılmadan gitmez", () => {
  const cok = Array.from({ length: 250 }, () => okutma());
  const p = siradakiParti(kuyruk(...cok));
  assert.equal(p?.tur, "okutma");
  assert.equal(SAYIM_TOPLU_EN_COK, 200);
  assert.deepEqual(p && partiKimlikleri(p), cok.slice(0, 200).map(idOf));

  const o1 = okutma();
  const o2 = okutma();
  const d = duzeltme(idOf(o1), 3);
  const o3 = okutma();
  const k = kuyruk(o1, o2, d, o3);
  const p1 = siradakiParti(k)!;
  assert.deepEqual(partiKimlikleri(p1), [idOf(o1), idOf(o2)], "düzeltmeden önceki okutmalar önce");
  const sonra = yanitiIsle(k, { sonuclar: partiKimlikleri(p1).map((id) => ({ id, durum: "yazildi" as const })) }, 2);
  const p2 = siradakiParti(sonra)!;
  assert.equal(p2.tur, "duzeltme");
  assert.deepEqual(partiKimlikleri(p2), [d.tur === "duzeltme" ? d.duzeltme.geriAlmaId : "", d.tur === "duzeltme" ? d.duzeltme.yeniOlayId! : ""]);
  const sonra2 = yanitiIsle(sonra, { sonuclar: [{ id: idOf(d), durum: "yazildi" }] }, 3);
  assert.deepEqual(partiKimlikleri(siradakiParti(sonra2)!), [idOf(o3)]);
  assert.equal(siradakiParti(bosKuyruk(7, 42)), null);
  // Kamera listesinde değişen adedin geri alması ve eklemesi (aynı an) ayrı gönderime düşmez
  const once = Array.from({ length: 199 }, () => okutma());
  const an = { zaman: "2026-12-11T09:05:00.000Z" };
  const [geri, yeni] = [okutma("8680000000013", -10, { ...an, geriAlinan: idOf(o1) }), okutma("8680000000013", 9, an)];
  assert.deepEqual(partiKimlikleri(siradakiParti(kuyruk(...once, geri, yeni))!), once.map(idOf));
  assert.deepEqual(partiKimlikleri(siradakiParti(kuyruk(...once.slice(1), geri, yeni))!), [...once.slice(1), geri, yeni].map(idOf));
  // Sıfıra düzeltmede yeni olay yok: yalnız geri alma
  const sifir = duzeltme(idOf(o1), 0);
  assert.deepEqual(partiKimlikleri(siradakiParti(kuyruk(sifir))!), [idOf(sifir)]);
});

test("kuyruk: yanıt kimliğe göre işlenir; yazılan, yinelenen ve bilinmeyen silinir, reddedilen ayrı listeye, sonucu gelmeyen kalır", () => {
  const [a, b, c, d] = [okutma(), okutma(), okutma("bilinmez-123"), okutma()];
  const k = kuyruk(a, b, c, d);
  // Gönderim sürerken eklenen okutma (yanıtta yok) kaybolmaz
  const e = okutma();
  const sonra = yanitiIsle(
    kuyrugaEkle(k, e),
    {
      sonuclar: [
        { id: idOf(a), durum: "yazildi" },
        { id: idOf(b), durum: "yinelenen" },
        { id: idOf(c), durum: "bilinmeyen" },
        { id: idOf(d), durum: "reddedildi", kod: "adetle_sayilmiyor", metin: "Bu ürün adetle sayılmıyor" },
      ],
    },
    99,
  );
  assert.deepEqual(sonra.bekleyen.map(idOf), [idOf(e)]);
  assert.deepEqual(
    sonra.reddedilen.map((r) => [r.id, r.kod, r.an]),
    [[idOf(d), "adetle_sayilmiyor", 99]],
  );
  // Aynı yanıt iki kez işlenirse (iki sekme) değişmez
  assert.deepEqual(yanitiIsle(sonra, { sonuclar: [{ id: idOf(a), durum: "yazildi" }] }, 100), sonra);
  assert.deepEqual(reddedilenleriTemizle(sonra).reddedilen, []);
  assert.deepEqual(reddedilenleriTemizle(sonra).bekleyen, sonra.bekleyen, "temizlemek bekleyene dokunmaz");
});

test("kuyruk: kalıcı redde parti reddedilenlere taşınır, partinin dışı kalır", () => {
  const [a, b] = [okutma(), okutma()];
  const k = kuyruk(a, b);
  const p = { tur: "okutma" as const, olaylar: [a.tur === "okutma" ? a.olay : (null as never)] };
  const sonra = partiyiReddet(k, p, "gecersiz", "Biçim hatası", 5);
  assert.deepEqual(sonra.bekleyen.map(idOf), [idOf(b)]);
  assert.deepEqual(sonra.reddedilen.map((r) => [r.id, r.kod]), [[idOf(a), "gecersiz"]]);
});

test("kuyruk: hata kararı ve üstel geri çekilme", () => {
  assert.equal(hataKarari(null), "yeniden", "ağ (çevrimdışı, zaman aşımı)");
  assert.equal(hataKarari(401), "bekle", "oturum: girişten sonra sürer");
  for (const h of [500, 502, 503, 429, 403, 409]) assert.equal(hataKarari(h), "yeniden", String(h));
  for (const h of [400, 404, 413]) assert.equal(hataKarari(h), "reddet", String(h));
  assert.equal(geriCekilme(1, 0.5), GERI_CEKILME_ILK_MS);
  assert.equal(geriCekilme(2, 0.5), 2 * GERI_CEKILME_ILK_MS);
  assert.equal(geriCekilme(50, 0.5), GERI_CEKILME_EN_COK_MS, "en çok 5 dakika");
  assert.ok(geriCekilme(3, 0) < geriCekilme(3, 0.99), "rastgele pay telefonları dağıtır");
  assert.ok(geriCekilme(50, 0.99) <= GERI_CEKILME_EN_COK_MS * 1.25);
});

test("kuyruk: bekleyenin ekrandaki etkisi (okutma, geri alma ve elle adet)", () => {
  const a = okutma("111111", 1);
  const b = okutma("111111", 1);
  const geri = okutma("111111", -1, { geriAlinan: idOf(a) });
  const d = duzeltme(idOf(b), 5, "111111", 1);
  const x = okutma("222222", 2);
  const etki = bekleyenEtkisi(kuyruk(a, b, geri, d, x).bekleyen, (k) => `b${k}`);
  assert.deepEqual([...etki], [
    ["b111111", 1 + 1 - 1 + 4],
    ["b222222", 2],
  ]);
});

test("ilerleme: sunucunun özeti bütün cihazlarınkini sayar, telefonda bekleyenler üstüne eklenir", () => {
  // Bu telefon u1'i (2) ve u2'yi (1) biliyor; sunucuda başka cihazın saydığı u3 ve u4 ile 4 ürün, 6 adet
  const toplamlar = new Map([
    ["u1", 2],
    ["u2", 1],
  ]);
  const ozet = { urun: 4, adet: 6 };
  assert.deepEqual(sayimIlerlemesi(ozet, toplamlar, new Map()), { urun: 4, adet: 6 }, "telefonun görmediği ürünler de ilerlemede");
  // Bekleyen: u1'e +1 (ürün sayısı değişmez), yeni u9'a +2 (bir ürün eklenir), u2'nin geri alınması (0'a iner, bir ürün düşer)
  const etki = new Map([
    ["u1", 1],
    ["u9", 2],
    ["u2", -1],
  ]);
  assert.deepEqual(sayimIlerlemesi(ozet, toplamlar, etki), { urun: 4, adet: 8 });
  // Bilinmeyen barkod adete girer, ürün sayısına girmez
  assert.deepEqual(sayimIlerlemesi(ozet, toplamlar, new Map([["b4000000007777", 3]])), { urun: 4, adet: 9 });
  // Sıfırın altına inmez
  assert.deepEqual(sayimIlerlemesi({ urun: 0, adet: 0 }, new Map(), new Map([["u1", -2]])), { urun: 0, adet: 0 });
  // Özet yoksa (çevrimdışı açılış) telefonun bildiği toplamlar ve bekleyenler
  assert.deepEqual(sayimIlerlemesi(null, toplamlar, new Map([["u9", 2], ["b5", 1]])), { urun: 3, adet: 6 });
});

test("ilerleme: telefonun toplamları özetten eksikse sayılanlar listesi sunucudan yeniden okunur", () => {
  const toplamlar = new Map([
    ["u1", 2],
    ["u2", 0],
    ["b55555555", 1],
  ]);
  assert.equal(toplamlarEskiMi({ urun: 1, bilinmeyen: 1 }, toplamlar), false);
  assert.equal(toplamlarEskiMi({ urun: 2, bilinmeyen: 1 }, toplamlar), true, "başka cihaz yeni ürün saydı");
  assert.equal(toplamlarEskiMi({ urun: 1, bilinmeyen: 2 }, toplamlar), true, "başka cihaz bilinmeyen barkod okuttu");
});

// ---------------------------------------------------------------- Olay ve zarf

test("olay: geçerli okutma sözleşmenin alanlarıyla geçer; tanınmayan alan atılır", () => {
  const id = uuid();
  const r = olayDenetle({ id, barkod: "8680000000013", adet: 1, geriAlinan: null, bolum: "Raf 3", zaman, beklenen: 9, fiyat: 100 });
  assert.ok(r.ok);
  assert.deepEqual(r.olay, { id, barkod: "8680000000013", adet: 1, geriAlinan: null, bolum: "Raf 3", zaman });
  const katilan = (sayimaKat: unknown) => olayDenetle({ id, barkod: "8680000000013", adet: 1, bolum: "Vitrin", bolumId: 7, sayimaKat, zaman });
  const [evet, bozuk] = [katilan(true), katilan("evet")];
  assert.ok(evet.ok && bozuk.ok, "bozuk işaret okutmayı düşürmez");
  assert.deepEqual([evet.olay.sayimaKat, "sayimaKat" in bozuk.olay], [true, false]);
  const geri = olayDenetle({ id: uuid(), barkod: "8680000000013", adet: -1, geriAlinan: id, zaman });
  assert.ok(geri.ok, "geri alma: eksi adet, geri alınanla");
});

test("olay: hatalı olay kendi koduyla reddedilir", () => {
  const id = uuid();
  const kod = (o: Record<string, unknown>) => {
    const r = olayDenetle({ id, barkod: "8680000000013", adet: 1, zaman, ...o });
    return r.ok ? "ok" : r.kod;
  };
  assert.equal(kod({ id: "abc" }), "kimlik_gecersiz");
  assert.equal(kod({ id: undefined }), "kimlik_gecersiz");
  assert.equal(kod({ barkod: "" }), "barkod_yok");
  assert.equal(kod({ barkod: "   " }), "barkod_yok");
  assert.equal(kod({ barkod: "9".repeat(81) }), "barkod_uzun");
  assert.equal(kod({ adet: 1.5 }), "adet_gecersiz", "kesirli adet");
  assert.equal(kod({ adet: 0 }), "adet_gecersiz");
  assert.equal(kod({ adet: "1" }), "adet_gecersiz");
  assert.equal(kod({ adet: -1 }), "adet_gecersiz", "geri almasız eksi");
  assert.equal(kod({ adet: 100_001 }), "adet_gecersiz");
  assert.equal(kod({ adet: -1, geriAlinan: "x" }), "gecersiz");
  assert.equal(kod({ bolum: "b".repeat(41) }), "bolum_uzun");
  assert.equal(kod({ zaman: "dün" }), "zaman_gecersiz");
  assert.equal(olayDenetle(null).ok, false);
  for (const k of ["kimlik_gecersiz", "barkod_yok", "barkod_uzun", "adet_gecersiz", "bolum_uzun", "zaman_gecersiz", "gecersiz"]) assert.ok((SAYIM_OLAY_REDLERI as readonly string[]).includes(k), k);
});

test("zarf: tanınmayan alan atılır (ileri uyum); cihaz kimliği ve parti boyu denetlenir", () => {
  const zarf = { v: 1, sube: "nairobi", belge: 5, kisi: 7, cihaz: "tel-0123456789abcdef0123", cihazAdi: null, gonderim: zaman, olaylar: [{}], yeniAlan: true };
  const p = sayimZarfiSemasi.parse(zarf);
  assert.equal("yeniAlan" in p, false);
  assert.equal(sayimZarfiSemasi.parse({ ...zarf, v: undefined }).v, 1);
  assert.equal(sayimZarfiSemasi.safeParse({ ...zarf, cihaz: "kısa" }).success, false);
  assert.equal(sayimZarfiSemasi.safeParse({ ...zarf, olaylar: Array.from({ length: 201 }, () => ({})) }).success, false);
  assert.equal(sayimZarfiSemasi.safeParse({ ...zarf, olaylar: [] }).success, false);
});

// ---------------------------------------------------------------- Sözlük ve kategori

test("sözlük: okutulan kod sunucunun normalleştirmesiyle bulunur; adetle sayılmayan işaretli", () => {
  const s = new SayimSozlugu([
    [1, "8680000000013", "Yastık", "adet", "", 0],
    [2, "TUL-77", "Tül perde", "metre", "250 cm", 0],
    [3, "8680000000020", "Eski yastık", "adet", "", 1],
  ]);
  assert.equal(s.boyut, 3);
  assert.equal(s.bul("8680000000013")?.ad, "Yastık");
  assert.equal(s.bul(" 8680000000013 ")?.id, 1, "boşluk");
  assert.equal(s.bul("tul-77")?.id, 2, "küçük harf");
  assert.equal(s.bul("tul-77")?.adetli, false);
  assert.equal(s.bul("8680000000020")?.arsiv, true, "arşivdeki ürün de bulunur (rafta kalmış olabilir)");
  assert.equal(s.bul("999"), null);
  assert.equal(s.bul(null), null);
  assert.equal(s.urun(2)?.birim, "metre");
});

test("kategori ağacı: ara seviyeler seçilebilir, ürün sayısı yukarı toplanır, ebeveyn önce", () => {
  const a = kategoriAgaci([
    { yol: "Bedroom > Bed Linen", urun: 3 },
    { yol: "Bedroom > Pillows", urun: 2 },
    { yol: "Bathroom", urun: 4 },
  ]);
  assert.deepEqual(
    a.map((d) => [d.yol, d.ad, d.derinlik, d.urun]),
    [
      ["Bathroom", "Bathroom", 0, 4],
      ["Bedroom", "Bedroom", 0, 5],
      ["Bedroom > Bed Linen", "Bed Linen", 1, 3],
      ["Bedroom > Pillows", "Pillows", 1, 2],
    ],
  );
  assert.deepEqual(kategoriAgaci([]), []);
});

// ---------------------------------------------------------------- Metinler

test("metin: iki dil aynı anahtarlarla; her red ve istek kodu iki dilde; İngilizcede Türkçe harf yok", () => {
  const tr = sayimMetinleri("tr");
  const en = sayimMetinleri("en");
  assert.deepEqual(Object.keys(en).sort(), Object.keys(tr).sort());
  assert.equal(sayimMetinleri("sw"), tr, "tanınmayan dil Türkçe");
  for (const kod of [...SAYIM_OLAY_REDLERI, ...Object.keys(SAYIM_ISTEK_HATALARI), "sunucu", "ag"]) {
    assert.ok(tr.redNedeni[kod], `tr: ${kod}`);
    assert.ok(en.redNedeni[kod], `en: ${kod}`);
    assert.notEqual(redMetni(kod, "en"), en.redBilinmeyen, `en: ${kod}`);
  }
  assert.equal(redMetni("yeni_bir_kod", "en"), en.redBilinmeyen, "tanınmayan kod: yazılmadı");
  const duz = (v: unknown): string[] => (typeof v === "string" ? [v] : typeof v === "function" ? [String((v as (...a: unknown[]) => unknown)(3, "Ada"))] : v && typeof v === "object" ? Object.values(v).flatMap(duz) : []);
  for (const metin of duz(en)) assert.doesNotMatch(metin, /[çğışöüÇĞİŞÖÜ]/, metin);
  // Başlıklarda sonda nokta yok
  for (const m of [tr, en]) for (const b of [m.baslik, m.sayimAc, m.sayimaDevam]) assert.doesNotMatch(b, /\.$/, b);
});

test("kamera penceresinin durum satırı: sayı ve ad birlikte, İngilizcede tekil ve çoğul; Türkçesi aynı", () => {
  const tr = sayimMetinleri("tr");
  const en = sayimMetinleri("en");
  // Büyük sayacın altındaki ad da sayıya uyar
  assert.deepEqual([en.farkliUrun(1), en.farkliUrun(2), en.sayacAdedi(1), en.sayacAdedi(3)], ["product", "products", "unit", "units"]);
  assert.equal(en.durumSatiri(1, 1), "1 product · 1 unit");
  assert.equal(en.durumSatiri(1, 2), "1 product · 2 units");
  assert.equal(en.durumSatiri(1_200, 3_400), "1,200 products · 3,400 units");
  assert.equal(tr.durumSatiri(1, 1), "1 farklı ürün · 1 adet");
  assert.equal(tr.durumSatiri(1_200, 3_400), "1.200 farklı ürün · 3.400 adet");
});

// ---------------------------------------------------------------- Menü

const tuzla: BranchRow = { id: "tuzla", name: "Tuzla", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 0, features: ["karaoke", "siparis", "garson", "yemek_karti", "site"], country: "TR", currency: "TRY", businessType: "kafe", locale: "tr" };
const marina: BranchRow = { ...tuzla, id: "marina", name: "Marina", sortOrder: 1, features: ["siparis", "garson", "yemek_karti", "site"] };
const nairobi: BranchRow = { ...tuzla, id: "nairobi", name: "Nairobi", sortOrder: 4, features: ["barkod", "varyant", "stok", "iade", "mobilpara"], country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en" };
const stoksuz: BranchRow = { ...nairobi, id: "kisumu", name: "Kisumu", features: ["barkod"] };
const mombasaKafe: BranchRow = { ...tuzla, id: "mombasa", name: "Mombasa Kafe", features: ["yemek_karti", "stok"], country: "KE", currency: "KES", locale: "en" };
const izmir: BranchRow = { ...tuzla, id: "izmir", name: "İzmir Mağaza", features: ["barkod", "stok"], businessType: "perakende", sector: "ev_yasam" };
const SUBELER = [tuzla, marina, nairobi, stoksuz, mombasaKafe, izmir];
const ROLLER = ["admin", "manager", "staff"] as const;

function menu(scope: string, role: (typeof ROLLER)[number]) {
  const features = BRANCH_FEATURE_IDS.filter((f) => featureInScope(f, scope, SUBELER));
  const tip = kapsamSubeTipi(scope, SUBELER);
  const agac = navTreeFor(role, features, tip).flatMap((x) => [x.href, ...(x.children?.map((c) => c.href) ?? [])]).filter(Boolean) as string[];
  const alt = [false, true].map((assistant) => bottomNavFor(role, { assistant, features, tip }));
  return { agac, alt, features, tip };
}

test("menü: Sayım yalnız stoğu açık perakende şubede; Tuzla, Marina, Tümü, yabancı kafe ve stoksuz mağazada mağaza adresi yok", () => {
  for (const scope of ["tuzla", "marina", ALL_BRANCHES, "mombasa", "kisumu"]) {
    for (const role of ROLLER) {
      const m = menu(scope, role);
      assert.deepEqual(m.agac.filter(magazaEkraniMi), [], `${scope}:${role} ağaç`);
      for (const a of m.alt) assert.deepEqual(a.map((i) => i.href ?? "").filter(magazaEkraniMi), [], `${scope}:${role} alt çubuk`);
      assert.equal(screenFeatureOn(MAGAZA_SAYIM_YOLU, m.features, m.tip), false, `${scope}:${role}`);
    }
  }
  for (const scope of ["nairobi", "izmir"]) {
    for (const role of ROLLER) {
      const m = menu(scope, role);
      assert.ok(m.agac.includes(MAGAZA_SAYIM_YOLU), `${scope}:${role} ağaç`);
      for (const a of m.alt) {
        assert.equal(a[0].href, MAGAZA_SAYIM_YOLU, `${scope}:${role}: alt çubukta ilk`);
        assert.ok(a.every((i) => i.label), `${scope}:${role}: boş hücre yok`);
        assert.equal(new Set(a.map((i) => i.id)).size, a.length, `${scope}:${role}: tekrar yok`);
      }
      // Alt çubuk rolün boyunda: Sayım eklenince bir kalem Menü'ye geçer
      const kafe = menu("tuzla", role);
      assert.deepEqual(m.alt.map((a) => a.length), kafe.alt.map((a) => a.length), `${scope}:${role}: alt çubuğun boyu`);
    }
  }
  assert.equal(magazaEkraniAcik(["stok"], { country: "KE", businessType: "perakende" } as never), true);
  assert.equal(magazaEkraniAcik(["stok"], null), false, "Tümü");
  assert.equal(magazaEkraniAcik([], { country: "KE", businessType: "perakende" } as never), false, "stok kapalı");
});

// ---------------------------------------------------------------- Kör sayım

test("kör sayım: yanıt türleri ve sözlük satırı beklenen, fark, stok, fiyat taşımaz", () => {
  const ucu = read("src/lib/perakende/sayim-ucu.ts");
  const yanit = ucu.slice(ucu.indexOf("// ---------------------------------------------------------------- Yanıt"), ucu.indexOf("export const KOR_SAYIM_YASAK_ANAHTARLAR"));
  assert.ok(yanit.length > 200, "yanıt bölümü bulundu");
  for (const k of KOR_SAYIM_YASAK_ANAHTARLAR) assert.doesNotMatch(yanit, new RegExp(`\\b${k}\\??:`), `yanıt türünde ${k}`);
  const sozluk = read("src/lib/perakende/sayim-sozluk.ts");
  assert.match(sozluk, /export type SozlukSatiri = \[number, string, string, string, string, 0 \| 1\];/, "sözlük satırı yalnız kimlik, barkod, ad, birim, nitelik, arşiv");
  // Sayfanın istemciye verdiği veri yalnız başlık: SayimEkrani'na beklenen ya da fark gitmez
  const sayfa = read("src/app/panel/magaza/sayim/[id]/page.tsx");
  const ekrana = sayfa.slice(sayfa.indexOf("<SayimEkrani"), sayfa.indexOf("/>", sayfa.indexOf("<SayimEkrani")));
  for (const k of KOR_SAYIM_YASAK_ANAHTARLAR) assert.doesNotMatch(ekrana, new RegExp(`\\b${k}\\b`), `ekrana giden ${k}`);
  // KP-48b: sürüm (Bitir onunla gider) ve yetkili bayrağı da gider; ikisi de rakam taşımaz
  assert.match(ekrana, /belge=\{\{ id: belge\.id, durum: belge\.durum, surum: belge\.surum, kapsam: belge\.kapsam, kategoriler: belge\.kategoriler, acilis: belge\.acilis, okutmayaAcik: belge\.okutmayaAcik, \.\.\.\(belge\.bolumSayimi \? \{ bolumSayimi: belge\.bolumSayimi \} : \{\}\) \}\}/);
  // Bölüm sayımında bölümlerin adı, durumu ve baştan sayılacak ürünlerin adı da gider; kayıtlı stok gitmez
  const kurallar = read("src/lib/perakende/bolum-sayimi.ts");
  const bolumlu = /export interface SayilanBolumler \{[\s\S]*?\n\}/.exec(kurallar)?.[0] ?? "";
  assert.ok(bolumlu.length > 100, "bölümlerin yanıt türü bulundu");
  for (const k of [...KOR_SAYIM_YASAK_ANAHTARLAR, "kayitli", "mal", "bolumHesabi"]) assert.doesNotMatch(bolumlu, new RegExp(`\\b${k}\\??:`), `bölümlerin yanıtında ${k}`);
});

// ---------------------------------------------------------------- İnceleme düzeltmeleri

test("kuyruk: telefondaki bütün kuyruklar; kişinin öbür sayımları gösterilir, başka hesabın yalnız sayısı; kayıt şube ve dili taşır", () => {
  assert.deepEqual(kuyrukAnahtariOku(kuyrukAnahtari(7, 13)), { kisi: 7, belge: 13 });
  assert.equal(kuyrukAnahtariOku("asilpos.sayim.sozluk:nairobi"), null);
  assert.equal(kuyrukAnahtariOku("asilpos.sayim.kuyruk:7:13:x"), null);
  // Sayım 13'te çevrimdışı 4 okutma kaldı (sekme kapandı), sayım 13 iptal edildi, sayım 14 açıldı
  const k13 = kuyrukEtiketle(kuyruk(okutma(), okutma(), okutma(), okutma()), "nairobi", "en");
  const on3 = { ...k13, belge: 13 };
  const on4 = kuyrukEtiketle({ ...kuyruk(okutma()), belge: 14 }, "nairobi", "en");
  const baskasi = { ...kuyrukEtiketle(kuyruk(okutma(), okutma(), okutma()), "nairobi", "en"), kisi: 8, belge: 14 };
  const tek = kuyruk(okutma());
  const reddedilmis = { ...partiyiReddet(tek, siradakiParti(tek)!, "belge_kapali", undefined, 1), belge: 12 };
  const kayitlar = [
    { anahtar: kuyrukAnahtari(7, 13), deger: on3 },
    { anahtar: kuyrukAnahtari(7, 14), deger: on4 },
    { anahtar: kuyrukAnahtari(8, 14), deger: baskasi },
    { anahtar: kuyrukAnahtari(7, 15), deger: { ...bosKuyruk(7, 15) } },
    { anahtar: kuyrukAnahtari(7, 16), deger: { ...on3 } },
    { anahtar: "asilpos.sayim.sozluk:nairobi", deger: { urunler: [] } },
  ];
  const tum = telefondakiKuyruklar(kayitlar);
  assert.deepEqual(
    tum.map((k) => [k.kisi, k.belge, k.bekleyen, k.reddedilen, k.sube, k.dil]),
    [
      [7, 13, 4, 0, "nairobi", "en"],
      [7, 14, 1, 0, "nairobi", "en"],
      [8, 14, 3, 0, "nairobi", "en"],
    ],
    "boş kuyruk ve anahtarıyla tutmayan kayıt atlanır",
  );
  // Sayım 14'ün ekranında: sayım 13'ün 4 okutması ve başka hesabın 3 okutması görünür
  const g = kuyrukGostergesi(tum, 7, 14);
  assert.deepEqual(g.kendi.map((k) => [k.belge, k.bekleyen]), [[13, 4]]);
  assert.equal(g.baskaHesap, 3);
  // Sayımlar listesinde (hariç yok) kişinin bütün kuyrukları; başka hesabın ekranında önceki kişinin okutmaları yalnız sayıyla
  assert.deepEqual(kuyrukGostergesi(tum, 7).kendi.map((k) => k.belge), [13, 14]);
  assert.deepEqual(kuyrukGostergesi(tum, 8, 14), { kendi: [], baskaHesap: 5 });
  // Kapanmış sayımın reddedilen okutmaları da listelenir (sessizce kaybolmaz)
  const r = telefondakiKuyruklar([{ anahtar: kuyrukAnahtari(7, 12), deger: reddedilmis }]);
  assert.deepEqual(r.map((k) => [k.belge, k.bekleyen, k.reddedilen]), [[12, 0, 1]]);
  // Çıkış uyarısı: yalnız kişinin bekleyenleri, kaydın dilinde
  assert.deepEqual(kisininBekleyeni(tum, 7), { n: 5, dil: "en" });
  assert.deepEqual(kisininBekleyeni(tum, 9), { n: 0, dil: null });
  // Şube ve dil okunurken korunur (eski kayıtta yok)
  assert.deepEqual([kuyrukOku(on3, 7, 13).sube, kuyrukOku(on3, 7, 13).dil], ["nairobi", "en"]);
  assert.equal("sube" in kuyrukOku({ ...on3, sube: undefined, dil: undefined }, 7, 13), false);
  assert.deepEqual(sayimMetinleri("en").cikisUyarisi(1).match(/[çğışöüÇĞİŞÖÜ]/g), null);
});

test("kuyruk: başka sekme aynı kuyruğu boşaltınca bu sekme anlar (toplamlar sunucudan yeniden okunur)", () => {
  const a = okutma();
  const b = okutma();
  const bildigi = kuyruk(a, b);
  assert.equal(baskaSekmeIsledi(bildigi, bildigi), false);
  assert.equal(baskaSekmeIsledi(bildigi, kuyruk(a, b, okutma())), false, "yeni eklenen sorun değil");
  assert.equal(baskaSekmeIsledi(bildigi, kuyruk(b)), true);
  assert.equal(baskaSekmeIsledi(bildigi, bosKuyruk(7, 42)), true);
  assert.equal(baskaSekmeIsledi(bosKuyruk(7, 42), bosKuyruk(7, 42)), false);
});

test("sözlük: sunucu sözlükte olmayan ürün söyleyince ya da bilinmeyen kod ürünle yazılınca sözlük eskidir", () => {
  const sozluk = new SayimSozlugu([[1, "8680000000013", "Duvet Cover Beige", "adet", "", 0]]);
  const barkod = new Map([
    ["a", "8680000000013"],
    ["b", "4000000007777"],
  ]);
  const of = (id: string) => barkod.get(id);
  assert.equal(sozlukEskidiMi(sozluk, [{ id: "a", durum: "yazildi", urunId: 1 }, { id: "b", durum: "bilinmeyen", urunId: null }], of), false, "sözlükle aynı");
  assert.equal(sozlukEskidiMi(sozluk, [{ id: "b", durum: "yazildi", urunId: 3506 }], of), true, "bilinmeyen kod ürüne bağlandı");
  assert.equal(sozlukEskidiMi(sozluk, [{ id: "b", durum: "yinelenen", urunId: 3506 }], of), true, "yinelenende de ürün");
  assert.equal(sozlukEskidiMi(sozluk, [{ id: "b", durum: "yazildi" }], of), true, "urunId'siz eski yanıtta da: bilinmeyen diye çizilen kod yazıldı");
  assert.equal(sozlukEskidiMi(sozluk, [{ id: "a", durum: "bilinmeyen", urunId: null }], of), true, "barkod üründen alındı");
  assert.equal(sozlukEskidiMi(sozluk, [{ id: "a", durum: "reddedildi", kod: "belge_kapali" } as never], of), false);
  assert.equal(sozlukEskidiMi(null, [{ id: "b", durum: "yazildi", urunId: 3506 }], of), false, "sözlük yoksa zaten indirilir");
  assert.equal(sozlukToplamlaraGoreEskiMi(sozluk, [{ urunId: 1 }], [{ barkod: "8690000000999" }]), false, "özet sözlükle aynı");
  assert.equal(sozlukToplamlaraGoreEskiMi(sozluk, [{ urunId: 1 }, { urunId: 3506 }], []), true, "bekleyen okutma sözlüğün bilmediği ürüne bağlandı");
  assert.equal(sozlukToplamlaraGoreEskiMi(null, [{ urunId: 3506 }], []), false);
});

test("sayım ekranına dönünce: ürününü bekleyen okutma varken hemen okunur, yoksa 30 saniyede bir; hızlı dönüş ertelenir, düşmez", () => {
  assert.equal(donusYenilemesi(15_000, true), 0, "ürünü ekleyip dönen kişi beklemez");
  assert.equal(donusYenilemesi(500, true), 1_500);
  assert.equal(donusYenilemesi(31_000, false), 0);
  assert.equal(donusYenilemesi(12_000, false), 18_000, "aralık dolunca okunur");
  assert.equal(donusYenilemesi(-5_000, false), 30_000, "cihazın saati geri alındı");
  const ekran = read("src/components/magaza/sayim-ekrani.tsx");
  assert.match(ekran, /bekle = setTimeout\(\(\) => void yenile\(true\), kalan\)/);
  assert.match(ekran, /if \(donus\) void sozlukDogrula\(\);\s+else sozlukEskidi\(\);/, "art arda eklenen ikinci ürünün adı sözlük aralığını beklemez");
  assert.match(ekran, /return \(\) => \{\s+clearTimeout\(bekle\);/, "ekran kapanınca zamanlayıcı kalmaz");
});

test("sayım ekranı: bölüm ve adet kutusu okuyucunun dize biçimini okutma sayar (data-barkod-yok yok)", () => {
  const ekran = read("src/components/magaza/sayim-ekrani.tsx");
  const adetFormu = read("src/components/magaza/adet-formu.tsx");
  assert.doesNotMatch(ekran + adetFormu, /data-barkod-yok/, "sayım ekranında okutmanın dışında tutulan kutu yok");
  // Bölüm kutusu (type=text, autocomplete=off): tek seferde gelen EAN-13 okutmadır, "Raf 3" gibi etiket değildir
  const bolum = { tur: "text", kip: null, tamamlama: "off", isaretli: false };
  assert.equal(kutudaMetinOkutmasi("insertText", "6290000009200", bolum), true);
  assert.equal(kutudaMetinOkutmasi("insertText", "Raf 3", bolum), false);
  // Adet kutusu (inputmode=numeric): en az 6 karakterlik her dize okutmadır; elle yazılan adet tek tek gelir
  const adet = { tur: "text", kip: "numeric", tamamlama: null, isaretli: false };
  assert.equal(kutudaMetinOkutmasi("insertText", "6290000009125", adet), true);
  assert.equal(kutudaMetinOkutmasi("insertText", "4", adet), false);
  assert.match(ekran, /type="text"\s+value=\{bolum\}/);
  assert.match(adetFormu, /inputMode="numeric"/);
});

test("sekme başlığı şubenin dilinde; Tuzla, Marina ve Tümü'de Türkçe", () => {
  assert.equal(sayimSayfaBasligi({ locale: "en" }, "liste"), "Stock count");
  assert.equal(sayimSayfaBasligi({ locale: "en" }, "yeni"), "Start a count");
  assert.equal(sayimSayfaBasligi({ locale: "en" }, "7"), "Count #7");
  assert.equal(sayimSayfaBasligi({ locale: "en" }, "x"), "Stock count");
  assert.equal(sayimSayfaBasligi({ locale: "tr" }, "liste"), "Sayım");
  assert.equal(sayimSayfaBasligi(null, "yeni"), "Sayım aç");
  assert.equal(sayimSayfaBasligi({ locale: "tr" }, "7"), "Sayım #7");
  for (const yol of ["src/app/panel/magaza/sayim/page.tsx", "src/app/panel/magaza/sayim/yeni/page.tsx", "src/app/panel/magaza/sayim/[id]/page.tsx"]) {
    const sayfa = read(yol);
    assert.doesNotMatch(sayfa, /export const metadata/, `${yol}: sabit Türkçe başlık yok`);
    assert.match(sayfa, /export async function generateMetadata[\s\S]*sayimSayfaBasligi\(/, `${yol}: başlık şubenin dilinde`);
  }
});

test("palet: komut paleti ve Yardım'ın ekran listesi mağaza ekranını taşımaz (menü kuralının yorumu da öyle der)", () => {
  const sayfalar = [...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOTER].map((i) => i.href);
  assert.ok(sayfalar.length > 20);
  assert.deepEqual(sayfalar.filter(magazaEkraniMi), []);
  assert.doesNotMatch(read("src/lib/perakende/magaza-ekranlari.ts"), /alt menü,\s*\*?\s*komut paleti\)/);
});

test("sayılan yer (İç depolar): seçim yalnız sunucunun verdiği depolarla; açılış sayımında Mağaza'ya kilitli; deposuz sayım alanı taşımaz", () => {
  const form = read("src/components/magaza/sayim-ac-formu.tsx");
  assert.match(form, /depolar = \[\]/);
  // Seçimin davranışı: tests/sayim-ac-formu.test.ts
  assert.match(form, /data-barkod-yok=""/, "yer seçimi okutma saymaz");
  // Sayfa seçenekleri veri katmanından alır (özellik kapalı, kasa eski ya da depo yoksa boş); eylem alanı yalnız verilince geçirir
  assert.match(read("src/app/panel/magaza/sayim/yeni/page.tsx"), /depoSecenekleri\(kisi, k\.sube\.id\)/);
  const eylem = read("src/server/actions/magaza-sayim.ts");
  assert.match(eylem, /depo: z\.number\(\)\.int\(\)\.min\(1\)\.max\(2_147_483_647\)\.nullish\(\),/);
  assert.match(eylem, /const yer = depo != null \? \{ depo \} : \{\};/);
  assert.match(eylem, /if \(dk\) return \{ ok: false, kod: "depo", metin: e\.message, depo: dk \};/);
  for (const d of ["tr", "en"] as const) {
    const m = sayimMetinleri(d);
    assert.ok(m.sayilanYer && m.magaza && m.acilisMagazada, d);
  }
  assert.deepEqual([sayimMetinleri("tr").sayilanYer, sayimMetinleri("en").sayilanYer], ["Sayılan yer", "Location to count"]);
  assert.deepEqual([sayimMetinleri("tr").magaza, sayimMetinleri("en").magaza], ["Mağaza", "Shop floor"]);
});

test("sayım ekranı: stok kodu ipucu, ürünün adı ve pencerelerin bilinmeyen kod satırı iki dilde", async () => {
  const { SAYIM_METINLERI } = await import("../src/lib/perakende/sayim-metin");
  const tr = SAYIM_METINLERI.tr;
  const en = SAYIM_METINLERI.en;
  assert.deepEqual([tr.stokKoduIpucu, en.stokKoduIpucu], ["Barkodu olmayan ürünün stok kodunu yazın", "For an item without a barcode, type its stock code"]);
  assert.deepEqual([tr.urunAdsiz(1032), en.urunAdsiz(1032)], ["Ürün #1032", "Product #1032"]);
  const { onayMetinleri } = await import("../src/lib/perakende/sayim-onay-metin");
  const { bilinmeyenKodOzeti } = await import("../src/lib/perakende/sayim-onay");
  const o = bilinmeyenKodOzeti(["A1", "A2", "A3", "A4", "A5", "A6", "A7"])!;
  assert.deepEqual(o, { kodlar: ["A1", "A2", "A3", "A4", "A5"], sayi: 7 });
  assert.equal(bilinmeyenKodOzeti([]), null);
  assert.equal(onayMetinleri("tr").bilinmeyenKodlar(o.kodlar.join(", "), 2), "Bilinmeyen kodlar (stoğa girmez): A1, A2, A3, A4, A5 ve 2 kod daha");
  assert.equal(onayMetinleri("en").bilinmeyenKodlar("A1", 0), "Unknown codes (not added to stock): A1");
});

test("sözlük: barkod stok kodundan önce; aynı kodlu iki ürün bulunmaz; ekranda görünen (noktasız) yazım da bulunur", () => {
  const sozluk = new SayimSozlugu(
    [[1, "8680000000013", "Duvet Cover", "adet", "", 0]],
    [
      [2, "8680000000013", "Basket", "adet", "", 0],
      [3, "MAT-07.", "Mat", "adet", "", 0],
      [4, "CNDL", "Red", "adet", "", 0],
      [5, "CNDL", "Blue", "adet", "", 0],
      [6, "A 1", "Spaced", "adet", "", 0],
      [7, "", "Codeless", "adet", "", 0],
    ],
  );
  assert.deepEqual(["8680000000013", "mat-07", "MAT-07.", "CNDL", "a 1", ""].map((x) => sozluk.bul(x)?.id ?? null), [1, 3, 3, null, 6, null]);
  assert.equal(sozluk.urun(7)?.ad, "Codeless", "kodu olmayan ürünün adı da bilinir");
});

test("sözlük: barkodlu ya da arşivdeki ürünün stok kodu benzer kodlu başka ürüne gitmez; tam yazılan kod kendi ürününü bulur", () => {
  const kodlar: SozlukSatiri[] = [
    [2, "NV-1.", "Barcodeless", "adet", "", 0],
    [3, "MC 12 3", "Spaced", "adet", "", 0],
    [4, "TK-1", "Plain", "adet", "", 0],
  ];
  const bul = (kapali: string[]) => {
    const sozluk = new SayimSozlugu([], kodlar, kapali);
    return ["nv-1", "NV-1.", "MC 1 23", "TK-1"].map((x) => sozluk.bul(x)?.id ?? null);
  };
  assert.deepEqual(bul([]), [2, 2, 3, 4], "engel yokken bugünkü kural");
  assert.deepEqual(bul(["NV-1", "MC 1 23", "TK-1."]), [null, 2, null, 4]);
  // Telefondaki kopya da kodları taşır: sunucu "değişmedi" (304) deyince sözlük kopyadan kurulur
  const ekran = read("src/components/magaza/sayim-ekrani.tsx");
  assert.match(ekran, /depo\.yaz\(sozlukAnahtari\(sube\), \{ etag, urunler: d\.urunler, kodlar: d\.kodlar, kapaliKodlar: d\.kapaliKodlar \}/);
  assert.match(ekran, /new SayimSozlugu\(kopya\.urunler, kopya\.kodlar, kopya\.kapaliKodlar\)/);
});

test("tek gönderim: sürerken çağıran (Bitir) süreni ve o sırada eklenen okutmayı bekler; iki gönderim üst üste gelmez", async () => {
  const kuyruk = [1];
  const giden: number[] = [];
  let birak = () => {};
  let calisan = 0;
  const gonder = async (): Promise<boolean> => {
    assert.equal(++calisan, 1, "aynı anda tek gönderim");
    const parti = kuyruk.splice(0);
    await new Promise<void>((r) => (birak = r));
    giden.push(...parti);
    calisan--;
    return true;
  };
  const adim = () => new Promise((r) => setTimeout(r, 0));
  const tek = tekGonderim();
  const ilk = tek(gonder);
  kuyruk.push(2); // ilk gönderim kuyruğu okuduktan sonra
  const bekleyenler: boolean[] = [];
  const ikisi = [tek(gonder), tek(gonder)].map((x) => x.then((y) => bekleyenler.push(y)));
  await adim();
  assert.deepEqual([giden, bekleyenler], [[], []], "süren bitmeden dönmez");
  birak();
  assert.equal(await ilk, true);
  await adim();
  assert.deepEqual([giden, bekleyenler], [[1], []], "kalanı da bekler");
  birak();
  await Promise.all(ikisi);
  assert.deepEqual([giden, bekleyenler], [[1, 2], [true, true]], "bekleyenler ikinci gönderimi paylaşır");
});

test("tek gönderim: ağ yüzünden kalan gönderimin ardından hemen yenisi denenmez, bekleyen de kalmaz; sonraki çağrı yeniden dener", async () => {
  let deneme = 0;
  const tek = tekGonderim();
  const kopuk = async () => (deneme++, await Promise.resolve(), false);
  assert.deepEqual(await Promise.all([tek(kopuk), tek(kopuk), tek(kopuk)]), [false, false, false]);
  assert.equal(deneme, 1);
  const patlak = async () => {
    await Promise.resolve();
    throw new Error("depo");
  };
  const [a, b] = await Promise.allSettled([tek(patlak), tek(patlak)]);
  assert.deepEqual([a.status, b], ["rejected", { status: "fulfilled", value: false }]);
  assert.equal(await tek(async () => true), true);
});
