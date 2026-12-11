// Mağaza sayımı, telefonun okutması (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu): saf kurallar.
//
// kuyruk     Sıra korunur (önden en çok 200 okutma, düzeltme tek başına ve önceki okutmalardan sonra), aynı kimlik bir kez,
//            yanıt kimliğe göre işlenir (gönderim sürerken eklenen kaybolmaz), reddedilen ayrı listeye, sonucu gelmeyen kalır;
//            ağ ve geçici hatada yeniden, 401'de bekler, 400/404/413'te reddeder; geri çekilme 2 sn'den 5 dakikaya.
// olay       Uçtaki olay denetimi: tanınmayan alan atılır, kesirli ve sıfır adet, geri almasız eksi, uuid olmayan kimlik kodla
//            reddedilir; zarf ileri uyumlu (tanınmayan alan atılır).
// sözlük     Okutulan kod sunucunun normalleştirmesiyle bulunur; bölüm sayımının kategori ağacı ara seviyeleri de verir.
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

import { bottomNavFor, navTreeFor, screenFeatureOn } from "../src/components/panel/nav";
import { BRANCH_FEATURE_IDS, featureInScope, kapsamSubeTipi } from "../src/lib/branch-features";
import { ALL_BRANCHES, type BranchRow } from "../src/lib/branches";
import { MAGAZA_SAYIM_YOLU, magazaEkraniAcik, magazaEkraniMi } from "../src/lib/perakende/magaza-ekranlari";
import {
  bekleyenEtkisi,
  bosKuyruk,
  geriCekilme,
  GERI_CEKILME_EN_COK_MS,
  GERI_CEKILME_ILK_MS,
  hataKarari,
  kuyrugaEkle,
  kuyrukAnahtari,
  kuyrukOku,
  partiKimlikleri,
  partiyiReddet,
  reddedilenleriTemizle,
  siradakiParti,
  yanitiIsle,
  type KuyrukKaydi,
  type KuyrukOgesi,
} from "../src/lib/perakende/sayim-kuyruk";
import { redMetni, sayimMetinleri } from "../src/lib/perakende/sayim-metin";
import { kategoriAgaci, SayimSozlugu } from "../src/lib/perakende/sayim-sozluk";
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

// ---------------------------------------------------------------- Olay ve zarf

test("olay: geçerli okutma sözleşmenin alanlarıyla geçer; tanınmayan alan atılır", () => {
  const id = uuid();
  const r = olayDenetle({ id, barkod: "8680000000013", adet: 1, geriAlinan: null, bolum: "Raf 3", zaman, beklenen: 9, fiyat: 100 });
  assert.ok(r.ok);
  assert.deepEqual(r.olay, { id, barkod: "8680000000013", adet: 1, geriAlinan: null, bolum: "Raf 3", zaman });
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
  assert.match(ekrana, /belge=\{\{ id: belge\.id, durum: belge\.durum, kapsam: belge\.kapsam, kategoriler: belge\.kategoriler, acilis: belge\.acilis, okutmayaAcik: belge\.okutmayaAcik \}\}/);
});
