// Metin katalogları (docs/DIL.md): her katalogun iki yarısı aynı anahtarlarda, işlevlerle ve aynı `{ad}`
// yerleriyle; boş metin yok; başlıkta sonda nokta yok; İngilizcede Türkçe harf ve Türkçe harfsiz Türkçe sözcük yok;
// sözlükteki terim ve ekran adı her yerde aynı, 1'in yanındaki ad tekil.
// Kataloglar dosya taramasıyla bulunur: yeni katalog kendiliğinden denetlenir.

import assert from "node:assert/strict";
import { test } from "node:test";

import { kabukMetin } from "../src/components/panel/kabuk-metin";
import { navMetin } from "../src/components/panel/nav-metin";
import { ALL_BRANCHES, branchScopeLabel } from "../src/lib/branches";
import { cozHata, dilli, hataKaydet, zMetin } from "../src/lib/dil/hata";
import { katalog, katalogAdi, katalogMu } from "../src/lib/dil/katalog";
import { INGILIZCEDE_DE_VAR, KORUNAN_TERIMLER, MARKALAR, turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { onayKasaEkMetin } from "../src/lib/onaylar-kasa-ek-metin";
import { onayKasaMetin } from "../src/lib/onaylar-kasa-metin";
import { ikramMetin } from "../src/lib/zayi-metin";

import { asciiSozcukler, ciftleri, katalogDosyalari, kataloglar, metinleri, tekilsizler } from "./helpers/dil-katalog";

/** Adı `metin.ts` ile bitmeyen katalog dosyaları: metni kuralıyla aynı dosyada duran eski modüller */
const METIN_ADSIZ = ["src/lib/perakende/magaza-bildirim.ts", "src/lib/perakende/magaza-gunu.ts", "src/lib/yonetici-kapsami.ts"];

/** Metnin tipi ve biçimi: anahtarlar, işlev olup olmadığı (parametreleri tip denetimi eşler), `{ad}` yerleri */
function iskelet(v: unknown): unknown {
  if (typeof v === "function") return "işlev";
  if (typeof v === "string") return `metin ${[...v.matchAll(/\{(\p{L}\w*)(?:\|[^}]*)?\}/gu)].length}`;
  if (Array.isArray(v)) return v.map(iskelet);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, iskelet((v as Record<string, unknown>)[k])]));
  return typeof v;
}

test("katalog: dilin yarısını verir, tanınmayan dilde Türkçe", () => {
  const k = katalog("örnek", { tr: { a: "Kaydet", b: (n: number) => `${n} kayıt` }, en: { a: "Save", b: (n) => `${n} records` } });
  assert.equal(k("en").a, "Save");
  for (const d of ["tr", "de", null, undefined]) assert.equal(k(d), k.tr);
  assert.ok(katalogMu(k) && !katalogMu({ tr: 1, en: 2 }) && !katalogMu(() => 1));
  assert.equal(katalogAdi(k), "örnek");
  // Eski `Record<dil, metinler>` okuması sürer
  assert.equal(k["en"].b(2), "2 records");
});

test("hata iletisi: Türkçesi olduğu gibi kalır, İngilizcesi kayıt defterinden bulunur", () => {
  const k = katalog("örnek hata", { tr: { kapali: (ad: string) => `${ad} kapalı`, tutar: "Örnek tutar girin" }, en: { kapali: (ad) => `${ad} is closed`, tutar: "Enter a sample amount" } });
  assert.deepEqual(dilli(k, (m) => m.kapali("X1")), { tr: "X1 kapalı", en: "X1 is closed" });
  assert.equal(zMetin(k, (m) => m.tutar), "Örnek tutar girin");
  assert.equal(cozHata("Örnek tutar girin", "en"), "Enter a sample amount");
  assert.equal(cozHata("Örnek tutar girin", "tr"), "Örnek tutar girin");
  assert.equal(cozHata("Kayıtsız ileti", "en"), "Kayıtsız ileti");
  assert.equal(hataKaydet({ tr: "Örnek tutar girin", en: "Enter a sample amount" }), "Örnek tutar girin");
  assert.throws(() => hataKaydet({ tr: "Örnek tutar girin", en: "Something else" }), /iki İngilizcesi/);
});

test("katalog dosyalarının adı metin.ts ile biter, kataloglar dışa açık", async () => {
  const dosyalar = katalogDosyalari();
  assert.ok(dosyalar.length > 10);
  assert.deepEqual(dosyalar.filter((f) => !/metin\.ts$/.test(f)).sort(), METIN_ADSIZ);
  const bulunan = new Set((await kataloglar()).map((k) => k.dosya));
  assert.deepEqual(dosyalar.filter((f) => !bulunan.has(f)), [], "dışa açılmamış katalog");
});

test("iki yarı aynı biçimde; boş metin ve başlıkta sonda nokta yok", async () => {
  for (const { dosya, ad, katalog: k } of await kataloglar()) {
    assert.deepEqual(iskelet(k.en), iskelet(k.tr), `${dosya} › ${ad}`);
    for (const yari of ["tr", "en"] as const)
      for (const { yol, metin } of metinleri(k[yari])) {
        if (!yol.includes("()")) assert.ok(metin.trim() || metin === "", `${ad}.${yari}.${yol}: boş`);
        if (/(^|\.)(baslik|title)$/.test(yol)) assert.doesNotMatch(metin, /[^.]\.$/, `${ad}.${yari}.${yol}: sonda nokta`);
      }
  }
});

test("İngilizcede Türkçe harf ve Türkçe sözcük kalmamış", async () => {
  const kalan: string[] = [];
  for (const { ad, katalog: k } of await kataloglar())
    for (const { yol, metin } of metinleri(k.en)) {
      const s = turkceKalanlar(metin, TURKCE_ASCII);
      if (s.length) kalan.push(`${ad}.${yol}: ${s.join(", ")} (${metin.slice(0, 80)})`);
    }
  assert.deepEqual([...new Set(kalan)], []);
});

test("işlevin yeri dolmuş: çıktıda `${` kalmaz", async () => {
  const kalan = (await kataloglar()).flatMap(({ ad, katalog: k }) => [...metinleri(k.tr, "tr"), ...metinleri(k.en, "en")].filter((m) => m.metin.includes("${")).map((m) => `${ad}.${m.yol}: ${m.metin.slice(0, 80)}`));
  assert.deepEqual([...new Set(kalan)], []);
});

/**
 * Sözlük (docs/DIL.md › Terimler): Türkçesi geçen metnin İngilizcesinde karşılığı da geçer. Ekran adları menüdekiyle
 * aynıdır: kişi metinde okuduğu adı menüde bulur
 */
const SOZLUK: readonly [turkcesi: RegExp, ingilizcesi: RegExp][] = [
  [/ödenmez/i, /no[ -]charge/i],
  [/aylık harcama/i, new RegExp(navMetin.en.aylikHarcamalar, "i")],
  [/analiz & senaryo/i, new RegExp(navMetin.en.analizSenaryo, "i")],
  [/asıl yönetici/i, /primary admin/i],
  // Resmî ad ilk geçişinde aslıyla: "VAT (KDV)"; "KDV" tek başına kalmaz
  [/\bKDV\b/, /\bVAT/],
];

test("sözlük: rol, ödenmez ve ekran adları her katalogda aynı", async () => {
  const yanlis: string[] = [];
  for (const { ad, katalog: k } of await kataloglar())
    for (const { yol, tr, en } of ciftleri(k.tr, k.en)) {
      const yaz = () => yanlis.push(`${ad}.${yol}: ${tr.slice(0, 80)} → ${en.slice(0, 80)}`);
      // Yönetici = admin, müdür = manager; mağazada ikisini birden anlatan "yetkili" de manager'dır
      if (/\bmanagers?\b/i.test(en) && !/müdür|yetkili/i.test(tr)) yaz();
      if (SOZLUK.some(([t, i]) => t.test(tr) && !i.test(en))) yaz();
    }
  assert.deepEqual([...new Set(yanlis)], []);
});

/** Şube seçicideki seçeneği anan cümle: "Tümü'yü seçin", "under All". Süzgecin "Tümü"sü ve sütun başlığı tek başına "All" kalır */
const SECIMI_ANAN = /\b(?:[Uu]nder|[Ss]elect|[Cc]hoose|[Ss]how|[Ww]ith|to|or|in|of|for|match|the) All\b(?! branches)|^\W*All(?:’s| is| shows|:)|, All\)/;

test("şube seçicinin seçeneği cümlede seçicideki adıyla: All branches", async () => {
  assert.equal(kabukMetin.en.sube.tumu, "All branches");
  assert.equal(branchScopeLabel(ALL_BRANCHES, [], "en"), kabukMetin.en.sube.tumu);
  const yanlis = (await kataloglar()).flatMap(({ ad, katalog: k }) =>
    ciftleri(k.tr, k.en)
      .filter(({ tr, en }) => /Tümü/.test(tr) && !/status filter/.test(en) && SECIMI_ANAN.test(en))
      .map(({ yol, en }) => `${ad}.${yol}: ${en.slice(0, 120)}`),
  );
  assert.deepEqual([...new Set(yanlis)], []);
});

test("Onaylar: kafenin kapalı olduğu gün ile işlemi bitmiş gün ayrı sözle; gelmeyen gün sonu 'kapatılmadı' değil", () => {
  const { kapaliGun2, kapanmisGun, kilitliGun, asilposUnBuGun } = onayKasaMetin("en");
  assert.equal(new Set([kapaliGun2, kapanmisGun, kilitliGun]).size, 3);
  for (const s of [kapanmisGun, onayKasaEkMetin("en").kapaliyaTeslim, onayKasaEkMetin("en").kapaliyaFissiz]) assert.doesNotMatch(s, /closed day/i);
  for (const s of [asilposUnBuGun, ikramMetin("en").waiting, ikramMetin("en").waitingPast]) {
    assert.match(s, /end of day for this day hasn’t arrived/);
    assert.doesNotMatch(s, /closed/);
  }
});

/** 1'i hiç almayan işlevler: değeri sabit (sınır, gün sayısı) ya da çağıranı 1'i ayrı yazıyor */
const TEKILI_GEREKMEYEN = new Set<string>([
  // Sayı değil: karakter sınırı hep binlerce, "December 2026 expenses"te değişken ayın adı
  "pencereMetin.kutu.uzun()",
  "onizlemeMetin.kasa.gideri()",
  "onizlemeMetin.harcama.gideri()",
  // Değişken şubenin ya da ayarın adı
  "ayniAyarMetin.artikAyni()",
  "ayniAyarMetin.kullanir()",
  "subeAyariMetin.kapatRet()",
  "subeAyariMetin.kapatRetBag()",
  "menuKaynagiMetinleri.kart.aciklama()",
  "subeAyarHata.taban.turkLirasi()",
  "subeListeMetin.liste.ayarlarEtiketi()",
  // Sabit sınır ve süre
  "subeAyarHata.kimlik.isletme()",
  "subeAyarHata.kimlik.adres()",
  "subeAyarHata.kimlik.telefon()",
  "subeAyarHata.kimlik.fisUst()",
  "subeAyarHata.kimlik.fisAlt()",
  "girisMetin.davet.enAzSimdi()",
  "ozetEpostaMetin.belge.bitiyor()",
  "girisMetin.davet.enAz()",
  "hesapMetin.parola.enAzSimdi()",
  "kullanicilarMetin.form.parolaKisa()",
  "kasaHata.enCokGunSecilebilir()",
  "kasaHata.enCokGunGeriyeIsaretlenebilir()",
  "kasaHata.notEnCokKarakter()",
  "kasaHata.birRaporaEnCokFotograf()",
  "kasaHata.birSeferdeEnCokUrun()",
  "kasaRaporuMetin.photoRules.yazarkasaZBolumuneEn()",
  "kasaRaporuMetin.korSayim.sayimiNedenDegistirdiginiziYazin()",
  "kasaFormMetin.cashForm.birRaporaEnCok()",
  "kasaGunIsleriMetin.closedAhead.yarindanItibarenTekGun()",
  "sayimMetin.ekle.adEnAzHarf()",
  "tahminiMetin.sayfa.oneriSonGununGunluk()",
  "tahminiMetin.sayfa.kacGunYetecegiVe()",
  "kalemOneriHata.cap()",
  "defterMetin.kabul.buAyarEnCok()",
  "defterMetin.malGirisi.enCokGunGeriye()",
  "stokHata.birKayittaEnCokSatir()",
  "stokHata.adEnAzHarfOlmali()",
  "onayMetin.gecerlilik()",
  "onayMetin.urunAdiEnAz()",
  "istekSiniriMetin.bugun()",
  "istekSiniriMetin.konu()",
  "siparisMetin.tukenenlerListesiDoluUrun()",
  // "3 / 8": yapılan ve toplam birlikte
  "bugunMetin.sayimiYarimKaldiKalem()",
  "bugunMetin.aySonuSayimiYarim()",
  "bugunMetin.kalemSayildiKalanlariDa()",
  "bugunMetin.maddeSonSaatIdi()",
  "bugunMetin.maddeSonSaat()",
  // Tarih, ad ya da hazır cümle: sayı almaz
  "kasaAyarMetin.cashSettings.alicilariniKullanir()",
  "kasaGunIsleriMetin.closedAhead.yenidenAcikGunSayilir()",
  "subeAyariMetin.bagRet.anaAyar()",
  "subeAyariMetin.bagRet.hedefBagli()",
  "sayimFormMetin.form.gelirGiderdeBuAyin()",
  "sayimMetin.kural.gelirGiderdeIcinOnceki()",
  "defterMetin.muhur.sayimi0500Kesinlesir()",
  "defterMetin.muhur.gunuBuTransferYazilmaz()",
  "defterMetin.muhur.tarihindeAcilanDoneminAcilisi()",
  // Çağıran 1'i ayrı yazar
  "kasaIsleMetin.pos.gunOnce()",
  "kasaIsleMetin.pos.fiyatIsaretlenmediBuSirada()",
  "taramaMetin.scanEditor.parcaSaklandi2()",
  // Ayın ya da dönemin adı
  "gecmisAyMetin.kategoriDegisir()",
  "gecmisAyMetin.giderAzalir()",
  "gecmisAyMetin.giderArtar()",
  "genelBakisDokumMetin.gunSonlarininCirosuKdv()",
  "genelBakisKartMetin.isleri()",
  "ayBilgisiMetin.baslik()",
  // Ayın gün sayısı (28 ile 31 arası)
  "ayBilgisiMetin.enFazla()",
  // Yılın giderleri, ayın gün sayısı ve notun sınırı
  "gelirGiderMetin.yilGiderleri()",
  "gelirGiderMetin.yilGiderler()",
  "gelirGiderTablo.enFazlaGun()",
  "gelirGiderTablo.ayGunCeker()",
  "gelirGiderKural.notUzun()",
  "gelirGiderKural.enFazlaGun()",
  // Değişken para biriminin adı
  "genelBakisHesapMetin.gelirGiderKdvBilinen()",
  "genelBakisHesapMetin.gelirGiderKdvBilinmeyen()",
  "ayBilgisiMetin.devamEden()",
  "ayBilgisiMetin.ceker()",
  // En az iki günde çizilir
  "bugunMetin.sonGun()",
  "onayKasaMetin.gunUstUsteKapali()",
  // Günlük ekranlar (0.146.0): ay, tarih, ad, tutar ya da sürüm; sayı almaz
  "gecmisMetin.veSonrasi()",
  "gecmisMetin.veSonrasindaOncesiEski()",
  "gecmisMetin.veSonrasindaOncekiAylar()",
  "gecmisMetin.veSonrasindaVeOncesi()",
  "gecmisMetin.veSonrasindaYenidenOnceki()",
  "gecmisMetin.veSonrasindaHesabaGirmez()",
  "gecmisMetin.veSonrasindaGirmez()",
  "gecmisMetin.yalnizDegisirOncekiVe()",
  "harcamaMetin.danItibarenSabitGiderlerde()",
  "harcamaMetin.danItibarenSabitGiderlerdeSayilmaz()",
  "odemelerMetin.itibariylaGiderlerDekiYeni()",
  "odemelerMetin.hangiSubeninEPostasini()",
  "karaokeMetin.listeyeBirkacSaniyeIcinde()",
  "kontrolMetin.yarinBaslar()",
  "personelMetin.itibariylaDegisikligiSilinirO()",
  "aliciEkranMetin.haftalikYabanci()",
  "giderHata.sonundaAyrildiVeSonrasinda()",
  "giderHata.sonundaBittiVeSonrasinda()",
  "giderHata.degisikligiGeriAlindiOAydan()",
  "giderKartMetin.gider.itibaren()",
  "giderKartMetin.bitir.uyari()",
  // Değişken kontrol maddesinin adı
  "gunlukKartMetin.yanit.foto()",
  "gunlukKartMetin.madde.tasiBaslik()",
  "ayDegeriMetin.geriyeDonmezAyindaSurum()",
  // Ayın adı ya da günlerin aralığı
  "aySonuKartMetin.zararBaslik()",
  "icgoruMetin.ikram.neden()",
  "icgoruMetin.fire.neden()",
  // Şubenin adı
  "ciktiHata.kapali()",
  "ciktiHata.aylikTurkLirasi()",
  // Mağaza: sabit sınırlar (karakter, bölüm, satır, okutma) ve Silinenler'in günü
  "magazaHata.katalog.adUzun()",
  "magazaHata.katalog.kodUzun.barkod()",
  "magazaHata.katalog.kodUzun.sku()",
  "magazaHata.katalog.kodUzun.grup()",
  "magazaHata.katalog.nitelik.cok()",
  "magazaHata.katalog.nitelik.adUzun()",
  "magazaHata.katalog.nitelik.degerUzun()",
  "magazaHata.katalog.kategori.cok()",
  "magazaHata.katalog.kategori.uzun()",
  "magazaHata.katalog.toplu.cok()",
  "magazaHata.etiket.cok()",
  "magazaHata.etiket.kodCok()",
  "magazaHata.ozet.dosyaCok()",
  "magazaHata.depo.cok()",
  "magazaHata.depo.adUzun()",
  "magazaHata.depo.kodGecersiz()",
  "magazaHata.depoBolumu.adUzun()",
  "magazaHata.depoBolumu.cok()",
  "magazaHata.depoBolumu.cokMagaza()",
  "magazaHata.depoBolumu.satirCok()",
  "magazaHata.raf.cok()",
  "magazaHata.belge.silme.sureDoldu()",
  "magazaHata.belge.bolumSayimi.enCok()",
  "magazaHata.belge.alan.neden.uzun()",
  "magazaHata.belge.alan.not.uzun()",
  "magazaHata.belge.alan.belgeNo.uzun()",
  "magazaHata.belge.alan.tedarikci.uzun()",
  "magazaHata.belge.alan.bolum.uzun()",
  "magazaHata.belge.alan.cihazAdi.uzun()",
  "magazaHata.belge.kategoriEnCok()",
  "magazaHata.belge.okutma.cok()",
  "magazaHata.belge.red.barkodUzun()",
  "magazaHata.belge.red.toplamCok()",
  "magazaHata.belge.duzeltme.cok()",
  "magazaHata.belge.duzeltme.cokDuzeltme()",
  "magazaHata.belge.bitir.cok()",
  "magazaHata.belge.onay.cok()",
  "magazaHata.belge.onay.sifirlaCok()",
  "magazaHata.belge.tamamla.cok()",
  "depoBolumuMetinleri.tasima.ilkler()",
  "iceAktarmaMetin.aciklama()",
  "sayimSilmeMetinleri.sure()",
  "sayimSilmeMetinleri.silinenlerAciklama()",
  "urunMetin.rafListesi.fazla()",
  "urunMetin.adlaSonuc()",
  // "1 after later movements" (stok adedi), "1 goods receipt" (tekil), alanın adı
  "bolumSayimiMetinleri.onay.satirlar.simdi()",
  "MAGAZA_GUNU_METINLERI.malKabul()",
  "urunMetin.tutarHatasi()",
]);

test("sayısı 1 olan İngilizce metin tekil", async () => {
  const kalan = (await kataloglar()).flatMap(({ ad, katalog: k }) => tekilsizler(k.en).map((m) => ({ ad: `${ad}.${m.yol}`, metin: m.metin })));
  assert.deepEqual(kalan.filter((m) => !TEKILI_GEREKMEYEN.has(m.ad)).map((m) => `${m.ad}: ${m.metin.slice(0, 80)}`), []);
  assert.deepEqual([...TEKILI_GEREKMEYEN].filter((a) => !kalan.some((m) => m.ad === a)), [], "gereksiz istisna");
});

test("Türkçe harfsiz sözcük listesi güncel (npx tsx scripts/turkce-ascii.ts)", async () => {
  const dus = new Set([...INGILIZCEDE_DE_VAR, ...KORUNAN_TERIMLER, ...MARKALAR].map((s) => s.toLowerCase()));
  const eksik = new Set<string>();
  for (const { katalog: k } of await kataloglar()) for (const { metin } of metinleri(k.tr)) for (const s of asciiSozcukler(metin)) if (!dus.has(s) && !TURKCE_ASCII.has(s)) eksik.add(s);
  assert.deepEqual([...eksik].sort(), []);
  for (const s of ["kaydet", "tamam", "sil", "ekle", "masa", "kasa", "adet", "tutar"]) assert.ok(TURKCE_ASCII.has(s), s);
  for (const s of ["bar", "online", "site", "transfer"]) assert.ok(!TURKCE_ASCII.has(s), s);
});
