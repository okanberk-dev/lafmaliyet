// Mağaza sayımının bitişi ve onayı (KP-48b; docs/MAGAZA-STOK.md › Bitiş ve onay ekranı): saf kurallar ve kaynak denetimleri.
//
// - "iki kez sayılmış olabilir": aynı bölümde aynı ürün iki ayrı cihazdan; bölümsüz okutma girmez, bölüm adı sadeleşir
// - Bitir'in "hâlâ okutuyor olabilir" uyarısı: başka cihazda bekleyen ya da son birkaç dakikada okutma; bu cihaz sayılmaz
// - onay düğmesi: incelemede ve (sayılmayan varsa) seçim yapılmışsa; varsayılan seçim yok, seçim gerekmiyorsa "Değiştirme"
// - fark özeti ve kararla değişen ürün; süzgeç, arama ve sayfa okuması; yetkilinin eylemleri belgenin geçişlerinden
// - veri katmanının cümlesi → ekranın kodu (İngilizce mağaza Türkçe cümle görmez); iki dilin metinleri aynı anahtarlarla
// - telefonun gönderimindeki isteğe bağlı `kuyrukta` alanı (geriye uyumlu: yoksa da bozuksa da gönderim geçer)
// - kör sayım: sayanın gördüğü yeni bileşenler ve durum kartı beklenen, fark, stok taşımaz

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { partidenSonraKalan, type KuyrukKaydi } from "../src/lib/perakende/sayim-kuyruk";
import {
  aramaOku,
  BELGE_DEGISTI,
  bolumAnahtari,
  cihazAdiOf,
  cihazEtiketi,
  FARK_ARAMA_EN_COK,
  FARK_SUZGECLERI,
  farkOzeti,
  farkSuzgeciOku,
  geridekiCihazlar,
  GERIDE_KALAN_MS,
  gonderilecekKarar,
  ikiKezSayilmisOlabilir,
  kararGerekli,
  kararlaDegisen,
  kasaUyarisiDurumu,
  onayaGirer,
  onayDugmesiEtkin,
  sayfaOku,
  sayimEylemHatasi,
  sayimEylemleriOf,
  surumTutar,
  type SayimCihazi,
  type SayimEylemHatasi,
} from "../src/lib/perakende/sayim-onay";
import { kuyrukMetni, ONAY_METINLERI, onayMetinleri } from "../src/lib/perakende/sayim-onay-metin";
import { KOR_SAYIM_YASAK_ANAHTARLAR, sayimZarfiSemasi } from "../src/lib/perakende/sayim-ucu";
import { BELGE_DURUMLARI, gecis } from "../src/lib/perakende/stok-belgesi";
import { KASA_STOK_METNI } from "../src/lib/perakende/stok-kasa";

const ROOT = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

// ---------------------------------------------------------------- İki kez sayılmış olabilir

test("iki kez: aynı bölümde aynı ürün iki ayrı cihazdan; aynı cihazın iki okutması ve bölümsüz okutma girmez", () => {
  assert.deepEqual(
    ikiKezSayilmisOlabilir([
      { urunId: 5, bolum: "Raf 3", cihaz: "telefonA" },
      { urunId: 5, bolum: "  raf   3 ", cihaz: "telefonB" },
      { urunId: 7, bolum: "Raf 3", cihaz: "telefonA" },
      { urunId: 7, bolum: "Raf 3", cihaz: "telefonA" },
      { urunId: 9, bolum: null, cihaz: "telefonA" },
      { urunId: 9, bolum: "", cihaz: "telefonB" },
      { urunId: 11, bolum: "Raf 1", cihaz: "telefonA" },
      { urunId: 11, bolum: "Raf 2", cihaz: "telefonB" },
      { urunId: 2, bolum: "Depo", cihaz: "x" },
      { urunId: 2, bolum: "DEPO", cihaz: "kasa:1" },
    ]),
    [2, 5],
  );
  assert.deepEqual(ikiKezSayilmisOlabilir([]), []);
  assert.equal(bolumAnahtari("  Raf  3 "), "raf 3");
  assert.equal(bolumAnahtari("   "), null);
  assert.equal(bolumAnahtari(null), null);
});

test("iki kez: Türkçe I'lar bölümü ayırmaz (telefon klavyesi ilk harfi büyütür: \"İç Raf\" = \"iç raf\" = \"IÇ RAF\")", () => {
  const anahtar = bolumAnahtari("iç raf");
  for (const b of ["İç Raf", "IÇ RAF", " iç  raf ", "İÇ RAF", "ıç raf"]) assert.equal(bolumAnahtari(b), anahtar, b);
  assert.equal(anahtar, "iç raf");
  assert.ok(!/\u0307/.test(bolumAnahtari("İç Raf")!), "birleşik nokta kalmaz");
  assert.equal(bolumAnahtari("Shelf 7"), bolumAnahtari("SHELF 7"), "İngilizce etiket bozulmaz");
  assert.equal(bolumAnahtari("Shelf 7"), "shelf 7");
  assert.notEqual(bolumAnahtari("Żywność"), bolumAnahtari("zywnosc"), "başka harfin noktası silinmez");
  assert.deepEqual(
    ikiKezSayilmisOlabilir([
      { urunId: 4, bolum: "İç Raf", cihaz: "tel-otieno" },
      { urunId: 4, bolum: "iç raf", cihaz: "tel-kamau" },
      { urunId: 6, bolum: "Işık", cihaz: "tel-otieno" },
      { urunId: 6, bolum: "ışık", cihaz: "tel-kamau" },
    ]),
    [4, 6],
  );
});

// ---------------------------------------------------------------- Bitir: geride kalan cihaz

const cihaz = (c: Partial<SayimCihazi> & { cihaz: string }): SayimCihazi => ({ cihazAdi: null, kisiId: 1, kisi: "Ayşe", okutma: 3, sonTemas: null, kuyrukta: null, ...c });

test("Bitir: başka telefonda bekleyen ya da son birkaç dakikada okutan cihaz adıyla; bu cihaz ve eski temas sayılmaz", () => {
  const simdi = "2026-12-12T10:00:00.000Z";
  const once = (ms: number) => new Date(Date.parse(simdi) - ms).toISOString();
  const liste = [
    cihaz({ cihaz: "bu-telefon", kisiId: 1, kuyrukta: 9, sonTemas: once(1000) }),
    cihaz({ cihaz: "bu-telefon", kisiId: 2, kisi: "Can", sonTemas: once(60_000), kuyrukta: 0 }),
    cihaz({ cihaz: "telefonB", kisiId: 3, kisi: "Deniz", kuyrukta: 4, sonTemas: once(3 * 3600_000) }),
    cihaz({ cihaz: "telefonC", kisiId: 4, kisi: "Ece", kuyrukta: 0, sonTemas: once(GERIDE_KALAN_MS + 1000) }),
    cihaz({ cihaz: "telefonD", kisiId: 5, kisi: "Fırat", kuyrukta: null, sonTemas: null }),
  ];
  const g = geridekiCihazlar(liste, { cihaz: "bu-telefon", kisiId: 1, simdi });
  assert.deepEqual(
    g.map((x) => [x.kisi, x.neden]),
    [
      ["Can", "yeni"],
      ["Deniz", "bekleyen"],
    ],
  );
  // Eşik verilebilir; saat yoksa yalnız bekleyen
  assert.equal(geridekiCihazlar(liste, { cihaz: null, kisiId: null, simdi, esikMs: 0 }).length, 2);
  assert.deepEqual(geridekiCihazlar(liste, { cihaz: null, kisiId: null, simdi: "bozuk" }).map((x) => x.neden), ["bekleyen", "bekleyen"]);
});

test("Bitir: uyarı cümlesi kişi ve cihaz adıyla; cihazın adı modelden ya da tarayıcıdan, kasa 'Kasa'", () => {
  assert.equal(ONAY_METINLERI.tr.hala("Deniz", "TC21 · 9F3A"), "Deniz (TC21 · 9F3A) hâlâ okutuyor olabilir");
  assert.equal(ONAY_METINLERI.en.hala("Deniz", "TC21 · 9F3A"), "Deniz (TC21 · 9F3A) may still be scanning");
  assert.equal(cihazAdiOf("Mozilla/5.0 (Linux; Android 11; TC21 Build/RKQ1.210614.002) AppleWebKit/537.36"), "TC21");
  assert.equal(cihazAdiOf("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/131 Mobile"), "Android");
  assert.equal(cihazAdiOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"), "iPhone");
  assert.equal(cihazAdiOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "Windows");
  assert.equal(cihazAdiOf("", "SM-A515F"), "SM-A515F");
  assert.equal(cihazAdiOf("bilinmeyen"), null);
  assert.equal(cihazAdiOf(null, "x".repeat(90))?.length, 40);
  assert.equal(cihazEtiketi({ cihaz: "abcdefgh9f3a", cihazAdi: "TC21" }, "Kasa", "Telefon"), "TC21 · 9F3A");
  assert.equal(cihazEtiketi({ cihaz: "abcdefgh9f3a", cihazAdi: null }, "Kasa", "Telefon"), "Telefon · 9F3A");
  assert.equal(cihazEtiketi({ cihaz: "kasa:k1", cihazAdi: "x" }, "Till", "Phone"), "Till");
});

test("telefonun gönderimi: isteğe bağlı kuyrukta alanı; yoksa ya da bozuksa gönderim geçer, değer yok sayılır", () => {
  const zarf = { v: 1, sube: "nairobi", belge: 3, kisi: 7, cihaz: "abcdefgh12", cihazAdi: null, gonderim: "2026-12-12T10:00:00Z", olaylar: [{}] };
  assert.equal(sayimZarfiSemasi.parse(zarf).kuyrukta, undefined);
  assert.equal(sayimZarfiSemasi.parse({ ...zarf, kuyrukta: 12 }).kuyrukta, 12);
  for (const bozuk of [-1, 1.5, "3", 10_000_000, null]) {
    const p = sayimZarfiSemasi.safeParse({ ...zarf, kuyrukta: bozuk });
    assert.equal(p.success, true, `bozuk kuyrukta ${String(bozuk)} gönderimi düşürmez`);
    assert.equal(p.success && p.data.kuyrukta, undefined);
  }
  // Kuyrukta kalan: partinin ardından
  const k = { bekleyen: [{}, {}, {}, {}, {}] } as unknown as KuyrukKaydi;
  assert.equal(partidenSonraKalan(k, { tur: "okutma", olaylar: [{}, {}, {}] } as never), 2);
  assert.equal(partidenSonraKalan(k, { tur: "duzeltme", duzeltme: {} } as never), 4);
  assert.equal(partidenSonraKalan({ bekleyen: [] } as unknown as KuyrukKaydi, { tur: "okutma", olaylar: [{}] } as never), 0);
});

// ---------------------------------------------------------------- Sürüm

test("sürüm: eylemin taşıdığı sürüm tutmazsa 'Belge değişti, yeniden yükleyin'; verilmezse denetlenmez", () => {
  assert.equal(surumTutar(4, 4), true);
  assert.equal(surumTutar(3, 4), false);
  assert.equal(surumTutar(null, 4), true);
  assert.equal(surumTutar(undefined, 4), true);
  assert.equal(BELGE_DEGISTI, "Belge değişti, yeniden yükleyin");
  assert.deepEqual(sayimEylemHatasi(BELGE_DEGISTI), { kod: "belge_degisti" });
  assert.equal(ONAY_METINLERI.tr.hata({ kod: "belge_degisti" }), BELGE_DEGISTI);
});

// ---------------------------------------------------------------- Fark listesi ve onay

const satir = (fark: number | null, o: Partial<{ sayilmadi: boolean; kasadaYok: boolean; karar: string | null; beklenen: number | null }> = {}) => ({
  sayilmadi: false,
  kasadaYok: false,
  karar: null,
  beklenen: 5,
  fark,
  ...o,
});

test("fark özeti: fark olan, eksik ve fazla adet; sayılmayan, kasada yok ve reddedilen onaya girmez; para yok", () => {
  const satirlar = [satir(-3), satir(2), satir(0), satir(null), satir(-1, { kasadaYok: true }), satir(4, { karar: "ret" }), satir(null, { sayilmadi: true, beklenen: 6 }), satir(null, { sayilmadi: true, beklenen: -2 })];
  const oz = farkOzeti(satirlar);
  assert.deepEqual(oz, { farkOlan: 2, eksik: 3, fazla: 2, sayilmayan: 2, sayilmayanBeklenen: 6, kasadaYok: 1, degisecek: 2, sifirlanacak: 0 });
  assert.deepEqual(farkOzeti(satirlar, "sifirla").degisecek, 4);
  assert.deepEqual(kararlaDegisen({ farkOlan: 2, sayilmayan: 2 }, "sifirla"), { degisecek: 4, sifirlanacak: 2 });
  assert.deepEqual(kararlaDegisen({ farkOlan: 2, sayilmayan: 2 }, "degistirme"), { degisecek: 2, sifirlanacak: 0 });
  assert.equal(onayaGirer(satir(1, { karar: "ret" })), false);
  for (const k of Object.keys(oz)) assert.doesNotMatch(k, /tutar|maliyet|fiyat|deger|para/i, `özette para yok: ${k}`);
});

test("onay: sayılmayan varsa seçim zorunlu, varsayılan yok; yoksa sorulmaz ve 'Değiştirme' gider; yalnız incelemede", () => {
  assert.equal(kararGerekli(0), false);
  assert.equal(kararGerekli(3), true);
  assert.equal(onayDugmesiEtkin({ durum: "incelemede", sayilmayan: 3, karar: null }), false, "seçim yokken kapalı");
  assert.equal(onayDugmesiEtkin({ durum: "incelemede", sayilmayan: 3, karar: "sifirla" }), true);
  assert.equal(onayDugmesiEtkin({ durum: "incelemede", sayilmayan: 3, karar: "degistirme" }), true);
  assert.equal(onayDugmesiEtkin({ durum: "incelemede", sayilmayan: 0, karar: null }), true);
  assert.equal(onayDugmesiEtkin({ durum: "incelemede", sayilmayan: 0, karar: null, bekliyor: true }), false, "gönderilirken kapalı");
  for (const d of BELGE_DURUMLARI.filter((x) => x !== "incelemede")) assert.equal(onayDugmesiEtkin({ durum: d, sayilmayan: 0, karar: "degistirme" }), false, d);
  assert.equal(gonderilecekKarar(3, null), null);
  assert.equal(gonderilecekKarar(3, "sifirla"), "sifirla");
  assert.equal(gonderilecekKarar(0, null), "degistirme");
  // Onay penceresinin cümlesi
  assert.equal(ONAY_METINLERI.tr.onayGeriAlinmaz, "Onay geri alınmaz; kasa uygulamadan önce geri çekebilirsiniz.");
});

test("süzgeç, arama ve sayfa adresten güvenle okunur", () => {
  assert.deepEqual([...FARK_SUZGECLERI], ["hepsi", "fark", "sayilmayan", "iki_kez", "bilinmeyen", "kasada_yok", "uygulanmadi"]);
  assert.equal(farkSuzgeciOku("iki_kez"), "iki_kez");
  assert.equal(farkSuzgeciOku("drop table"), "hepsi");
  assert.equal(farkSuzgeciOku(undefined), "hepsi");
  assert.equal(sayfaOku("3"), 3);
  assert.equal(sayfaOku("-1"), 1);
  assert.equal(sayfaOku("1e9"), 1);
  assert.equal(sayfaOku("9999999"), 1);
  assert.equal(sayfaOku(undefined), 1);
  assert.equal(aramaOku("  çarşaf\u0000 "), "çarşaf");
  assert.equal(aramaOku("x".repeat(500)).length, FARK_ARAMA_EN_COK);
  assert.equal(aramaOku(["a"]), "");
});

test("yetkilinin eylemleri belgenin geçişlerinden: devam (kasada, incelemede), iptal (sayılıyor, kasada, incelemede), geri çek (onaylandı)", () => {
  const beklenen: Record<string, string[]> = {
    sayiliyor: ["iptal"],
    taslak: ["iptal"],
    kasada: ["devam", "iptal"],
    incelemede: ["devam", "iptal"],
    onaylandi: ["geri_cek"],
    uygulandi: [],
    iptal: [],
    geri_cekildi: [],
  };
  for (const d of BELGE_DURUMLARI) {
    assert.deepEqual(sayimEylemleriOf(d), beklenen[d], d);
    for (const e of sayimEylemleriOf(d)) assert.equal(gecis(e, "sayim", d).ok, true);
  }
});

// ---------------------------------------------------------------- Hata ve metinler

test("veri katmanının cümlesi ekranın koduna: Bitir'in, onayın, iptalin ve geri çekmenin hataları", () => {
  const ornek: [string, SayimEylemHatasi["kod"]][] = [
    ["Sayımda okutulmuş ürün yok: önce okutun ya da sayımı iptal edin", "okutma_yok"],
    ["Sayım 12.000 ürünü aşıyor: bölüm bölüm sayın", "cok_satir"],
    ["Sayım 12.000 satırı aşıyor: saymaya devam edip bölüm bölüm sayın", "cok_satir"],
    ["Sayımda adetle sayılmayan ürün var (Kumaş): okutmasını geri alın", "kesirli"],
    ["Sayımda adetle sayılmayan ürün var (Kumaş): saymaya devam edip okutmasını geri alın", "kesirli"],
    ["Sayılmayan ürünler için seçim yapın: Değiştirme ya da Sıfırla", "karar_yok"],
    ["Sıfırla seçilemez: belge 12.000 satırı aşıyor; bölüm bölüm sayın ya da Değiştirme'yi seçin", "sifirla_olmaz"],
    ["Sayım zaten bitirildi: fark kasada hesaplanıyor", "zaten_bitti"],
    ["Sayım incelemede: bitirilemez", "zaten_bitti"],
    ["Sayım zaten onaylandı", "zaten_onaylandi"],
    ["Sayım onaylandı: iptal edilmez, kasada uygulanmadıysa geri çekin", "zaten_onaylandi"],
    ["Fark henüz kasada hesaplanıyor: kasanın sonucu gelince onaylayın", "kasada_hesaplaniyor"],
    ["Sayım kasada uygulandı: geri çekilmez, düzeltmeyi yeni sayımla ya da stok çıkışıyla yapın", "uygulandi"],
    ["Sayım iptal edilmiş", "iptal_edilmis"],
    ["Sayım geri çekilmiş", "geri_cekilmis"],
    ["Nedenini yazın (en az 3 karakter)", "neden_kisa"],
    ["Bu işlemi yalnız yönetici ve müdür yapar", "yetki_yok"],
    ["Belge bulunamadı", "belge_yok"],
    ["Kapalı şubede stok belgesi yazılmaz", "sube_kapali"],
  ];
  for (const [m, kod] of ornek) assert.equal(sayimEylemHatasi(m).kod, kod, m);
  assert.deepEqual(sayimEylemHatasi("Sayımda adetle sayılmayan ürün var (Kumaş): okutmasını geri alın"), { kod: "kesirli", ad: "Kumaş" });
  assert.deepEqual(sayimEylemHatasi("tuhaf"), { kod: "genel", metin: "tuhaf" });
  // İngilizce mağaza Türkçe cümle görmez (genel hata da)
  for (const [m] of ornek) assert.doesNotMatch(ONAY_METINLERI.en.hata(sayimEylemHatasi(m)).replace("Kumaş", ""), /[çğışöüÇĞİŞÖÜ]/, m);
  assert.doesNotMatch(ONAY_METINLERI.en.hata({ kod: "genel", metin: "Türkçe cümle" }), /[çğışöüÇĞİŞÖÜ]/);
  // Kaynakta adı geçen cümleler gerçekten veri katmanında
  const kaynak = read("src/server/perakende/stok-belgesi.ts") + read("src/lib/perakende/stok-belgesi.ts");
  for (const parca of ["okutulmuş ürün yok", "adetle sayılmayan ürün var (", "Sayılmayan ürünler için seçim yapın", "Sıfırla seçilemez", "zaten bitirildi", "zaten onaylandı", "kasada uygulandı: geri çekilmez", "Nedenini yazın"]) {
    assert.ok(kaynak.includes(parca), `veri katmanı hâlâ "${parca}" diyor`);
  }
});

test("kasanın stok desteği cümlesi şubenin dilinde gösterilir", () => {
  for (const [d, metin] of Object.entries(KASA_STOK_METNI)) assert.equal(kasaUyarisiDurumu(metin, KASA_STOK_METNI), d);
  assert.equal(kasaUyarisiDurumu(null, KASA_STOK_METNI), "destekliyor");
  for (const d of ["desteklemiyor", "kapali", "bilinmiyor"] as const) assert.doesNotMatch(ONAY_METINLERI.en.kasaStok[d], /[çğışöüÇĞİŞÖÜ]/);
});

/** Metin ağacının bütün yaprakları (işlevler örnek değerlerle) */
function yapraklar(o: unknown, yol = ""): [string, string][] {
  if (typeof o === "string") return [[yol, o]];
  if (typeof o === "function") {
    const f = o as (...a: unknown[]) => unknown;
    if (yol.endsWith(".hata")) return [];
    const sonuc = f.length >= 3 ? f(1, 2, 3) : f.length === 2 ? f("Deniz", "TC21") : f(2);
    return yapraklar(sonuc, yol);
  }
  if (Array.isArray(o)) return o.flatMap((x, i) => yapraklar(x, `${yol}[${i}]`));
  if (o && typeof o === "object") return Object.entries(o).flatMap(([k, v]) => yapraklar(v, `${yol}.${k}`));
  return [];
}

test("metinler: iki dilde aynı anahtarlar; İngilizcede Türkçe harf yok; başlıklarda sonda nokta yok", () => {
  const tr = yapraklar(ONAY_METINLERI.tr);
  const en = yapraklar(ONAY_METINLERI.en);
  assert.deepEqual(
    en.map(([k]) => k.replace(/\[\d+\]$/, "")),
    tr.map(([k]) => k.replace(/\[\d+\]$/, "")),
  );
  for (const [k, v] of en) assert.doesNotMatch(v, /[çğışöüÇĞİŞÖÜ]/, `en${k}: ${v}`);
  for (const [k, v] of [...tr, ...en]) assert.ok(v.trim().length > 0, `boş metin ${k}`);
  for (const d of [ONAY_METINLERI.tr, ONAY_METINLERI.en]) {
    for (const b of [d.bitirBaslik, d.farkBaslik, d.onayBaslik, d.cihazlarBaslik, d.durumBaslik, d.onayPencereBaslik, d.iptalBaslik, d.geriCekBaslik, d.saymayaDevamBaslik]) assert.doesNotMatch(b, /\.$/, b);
  }
  assert.equal(onayMetinleri("en"), ONAY_METINLERI.en);
  assert.equal(onayMetinleri(null), ONAY_METINLERI.tr);
  // Hata metinleri iki dilde her kod için dolu
  const kodlar: SayimEylemHatasi[] = [
    { kod: "belge_degisti" },
    { kod: "okutma_yok" },
    { kod: "cok_satir" },
    { kod: "kesirli", ad: "X" },
    { kod: "kasaya_sigmaz" },
    { kod: "karar_yok" },
    { kod: "sifirla_olmaz" },
    { kod: "zaten_bitti" },
    { kod: "zaten_onaylandi" },
    { kod: "kasada_hesaplaniyor" },
    { kod: "uygulandi" },
    { kod: "iptal_edilmis" },
    { kod: "geri_cekilmis" },
    { kod: "neden_kisa" },
    { kod: "neden_uzun" },
    { kod: "yetki_yok" },
    { kod: "belge_yok" },
    { kod: "sube_kapali" },
    { kod: "genel", metin: "" },
  ];
  for (const h of kodlar) for (const d of [ONAY_METINLERI.tr, ONAY_METINLERI.en]) assert.ok(d.hata(h).length > 5, h.kod);
});

// ---------------------------------------------------------------- Kör sayım (kaynak)

test("kör sayım: Bitir ve durum kartı sayana rakam taşımaz; fark listesi ve onay yalnız yetkilinin dalında", () => {
  // Bitir'in verisi (sayan da görür): cihazlar, sürüm, kasanın desteği; beklenen, fark, stok yok
  const veri = read("src/server/perakende/stok-belgesi.ts");
  const cihazlar = veri.slice(veri.indexOf("export interface SayimCihazlari"), veri.indexOf("export async function sayimCihazlari"));
  const sonrasi = veri.slice(veri.indexOf("export interface SayimSonrasi"), veri.indexOf("  yetkili?:", veri.indexOf("export interface SayimSonrasi")));
  for (const k of KOR_SAYIM_YASAK_ANAHTARLAR) {
    assert.doesNotMatch(cihazlar, new RegExp(`\\b${k}\\??:`), `Bitir'in verisinde ${k}`);
    assert.doesNotMatch(sonrasi, new RegExp(`\\b${k}\\??:`), `durum kartının sayana giden alanlarında ${k}`);
  }
  const bitir = read("src/components/magaza/sayim-bitir.tsx");
  for (const k of ["beklenen", "fark", "bakiye", "sayilmadi", "egitim"]) assert.doesNotMatch(bitir, new RegExp(`\\.${k}\\b`), `Bitir ${k} okumaz`);
  // Sayfa: fark listesi ve onay paneli yalnız yetkili (sonra.yetkili) varken
  const sayfa = read("src/app/panel/magaza/sayim/[id]/page.tsx");
  assert.match(sayfa, /y && sonra\.durum !== "kasada" \? await farkListesi\(/);
  assert.match(sayfa, /\{y && liste && sonra\.durum === "incelemede" \? \(\s*<SayimOnayPaneli/);
  // Sayana bitmiş sayımda tek cümle
  assert.equal(ONAY_METINLERI.tr.durumMetni.sayanBitti, "Sayım bitti, yetkili onaylayacak");
});

// ---------------------------------------------------------------- Tarayıcı denemeleri yeniden koşulabilir

test("tarayıcı denemeleri belgeyi silmeden önce belgeye bağlı her tabloyu siler (yeni tablo eklenince de)", () => {
  const sema = readFileSync(join(process.cwd(), "src/server/db/schema.ts"), "utf8");
  // Belgeye yabancı anahtarla bağlı tablolar şemadan bulunur: liste elle tutulmaz
  const bagli = sema
    .split(/\nexport const /)
    .filter((b) => /references\(\(\) => magazaStokBelgeleri\.id/.test(b))
    .map((b) => /pgTable\(\s*"([a-z_]+)"/.exec(b)?.[1])
    .filter((t): t is string => !!t)
    .sort();
  assert.deepEqual(bagli, ["magaza_stok_belge_satirlari", "magaza_stok_cihazlari", "magaza_stok_okutmalari"]);
  for (const f of ["scripts/magaza-sayim-e2e.ts", "scripts/magaza-sayim-onay-e2e.ts", "scripts/magaza-sayim-dosya-e2e.ts"]) {
    const k = readFileSync(join(process.cwd(), f), "utf8");
    const belge = k.indexOf("DELETE FROM magaza_stok_belgeleri");
    assert.ok(belge > 0, f);
    for (const t of bagli) {
      const i = k.indexOf(`DELETE FROM ${t} `);
      assert.ok(i >= 0 && i < belge, `${f}: ${t} belgeden önce silinmeli`);
    }
  }
});

test("Bitir'in kuyruk bilgisi: başka cihazın boş kuyruğu son gönderimin anıyla söylenir (çevrimdışı telefon sonra okutmuş olabilir)", () => {
  const tr = onayMetinleri("tr");
  const en = onayMetinleri("en");
  assert.equal(kuyrukMetni(en, { kuyruk: 0, bu: false, saat: "08:19" }), "All sent as of 08:19");
  assert.equal(kuyrukMetni(tr, { kuyruk: 0, bu: false, saat: "08:19" }), "Son gönderimde (08:19) hepsi gönderilmişti");
  // Bu cihazın kuyruğu tarayıcıdan okunur: şimdiki hal
  assert.equal(kuyrukMetni(en, { kuyruk: 0, bu: true, saat: "08:19" }), "All sent");
  assert.equal(kuyrukMetni(en, { kuyruk: 3, bu: false, saat: "08:19" }), "3 scans waiting on the phone");
  assert.equal(kuyrukMetni(en, { kuyruk: null, bu: false, saat: "08:19" }), "Waiting scans unknown");
  for (const om of [tr, en]) assert.ok(om.cevrimdisiNotu.length > 20);
  assert.match(en.cevrimdisiNotu, /offline/);
  assert.match(tr.cevrimdisiNotu, /Çevrimdışı/);
  // Pencere notu ve zamanlı ifadeyi gösterir
  const pencere = readFileSync(join(process.cwd(), "src/components/magaza/sayim-bitir.tsx"), "utf8");
  assert.match(pencere, /om\.cevrimdisiNotu/);
  assert.match(pencere, /kuyrukMetni\(om, \{ kuyruk, bu, saat \}\)/);
  assert.doesNotMatch(pencere, /: om\.hepsiGonderildi\}/);
});
