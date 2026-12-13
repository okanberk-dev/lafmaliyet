// Yönetim konsolunun sihirbazları (src/lib/konsol-sihirbazlari.ts; sayfalar src/app/yonetim/(konsol)/sihirbaz/*):
// kasayı yeni bilgisayara taşıma, yönetici ekleme, şubeyi kapatma, kasaları güncelleme ve şubeyi AsilPOS'a geçirme.
// Sihirbazlar var olan sunucu eylemlerinin üstünde arayüzdür: her eylem kendi denetimini (asıl yönetici, konsol oturumu,
// parola onayı) yapar; burada sınanan yalnız ekranın kuralları (adım sırası, adla onay, sonuçlar, uygun kasalar) ve
// sayfaların kapısı. Saf: veritabanı yok.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { KasaKurulumu, KanalSurumu } from "../src/lib/asilpos/kasa-guncelleme";
import type { BranchRow } from "../src/lib/branches";
import { KONSOL_SIHIRBAZLARI } from "../src/lib/konsol-durum";
import {
  adOnayiTutar,
  gecisKontrolListesi,
  guncellemeSatirlari,
  izinliAdim,
  kapatmaDurumu,
  ortakSabitSurumler,
  yoneticiTaslakHatalari,
  type GecisGirdisi,
} from "../src/lib/konsol-sihirbazlari";
import {
  KONSOL_ASILPOS_GECIS_YOLU,
  KONSOL_KASA_GUNCELLE_YOLU,
  KONSOL_KASA_TASI_YOLU,
  KONSOL_LISANS_YOLU,
  KONSOL_SUBE_KAPAT_YOLU,
  KONSOL_SUBELER_YOLU,
  KONSOL_YONETICI_EKLE_YOLU,
  KONSOL_YONETICILER_YOLU,
  konsolYolu,
  sekmeAcik,
  YONETIM_YOLU,
} from "../src/lib/yonetim-host";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

const YENI = ["kasa-tasi", "yonetici-ekle", "sube-kapat", "kasa-guncelle", "asilpos-gecis"] as const;
const SAYFA = (ad: string) => `src/app/yonetim/(konsol)/sihirbaz/${ad}/page.tsx`;

const sube = (o: Partial<BranchRow> & { id: string; name: string }): BranchRow => ({
  kind: "fiziksel",
  posSource: "asilpos",
  active: true,
  openedOn: null,
  sortOrder: 1,
  features: [],
  ...o,
});

// ---------------------------------------------------------------- Liste, adresler, kapı

test("sihirbaz listesi: yeni beş sihirbaz konsolun adresinde, her adresin sayfa dosyası var", () => {
  const ids = KONSOL_SIHIRBAZLARI.map((s) => s.id);
  for (const id of YENI) assert.ok((ids as readonly string[]).includes(id), id);
  assert.deepEqual(
    KONSOL_SIHIRBAZLARI.filter((s) => (YENI as readonly string[]).includes(s.id)).map((s) => [s.id, s.href]),
    [
      ["kasa-tasi", KONSOL_KASA_TASI_YOLU],
      ["yonetici-ekle", KONSOL_YONETICI_EKLE_YOLU],
      ["sube-kapat", KONSOL_SUBE_KAPAT_YOLU],
      ["kasa-guncelle", KONSOL_KASA_GUNCELLE_YOLU],
      ["asilpos-gecis", KONSOL_ASILPOS_GECIS_YOLU],
    ],
  );
  for (const s of KONSOL_SIHIRBAZLARI) {
    assert.ok(s.href.startsWith(`${YONETIM_YOLU}/`), s.id);
    assert.deepEqual(konsolYolu(s.href.split("#")[0]!), { tur: "gec" }, `${s.id}: konsol adresinde açık`);
    // Adresin sayfa dosyası: /yonetim/<yol> → src/app/yonetim/(konsol)/<yol>/page.tsx
    const yol = s.href.split("#")[0]!.slice(YONETIM_YOLU.length + 1);
    assert.ok(existsSync(join(process.cwd(), `src/app/yonetim/(konsol)/${yol}/page.tsx`)), `${s.id}: ${yol}/page.tsx yok`);
    assert.ok(s.aciklama.length > 10 && s.aciklama.length <= 90, `${s.id}: kısa açıklama`);
    assert.doesNotMatch(s.baslik, /\.$/, "başlıkta sonda nokta yok");
  }
  // Genel durum'daki simge eşlemesi her sihirbazın simgesini tanır
  const gd = read("src/app/yonetim/(konsol)/genel-durum.tsx");
  for (const s of KONSOL_SIHIRBAZLARI) assert.match(gd, new RegExp(`\\b${s.simge}: [A-Z]\\w+`), s.simge);
});

test("sihirbaz sayfaları: yalnız asıl yönetici (requireYonetim, veriden önce); ilgili bölüm seçili kalır", () => {
  for (const ad of YENI) {
    const t = read(SAYFA(ad));
    assert.match(t, /await requireYonetim\(\);|const me = await requireYonetim\(\);/, ad);
    // Oturum denetimi verinin okunmasından önce
    const kapi = t.search(/await requireYonetim\(\)/);
    for (const okuma of ["subeEklemeVerisi(", "kasaListesi(", "yoneticiHesaplariVerisi(", "subeIslemVerisi(", "listBranches("]) {
      const i = t.indexOf(okuma);
      if (i >= 0) assert.ok(kapi >= 0 && kapi < i, `${ad}: ${okuma} oturumdan önce okunmaz`);
    }
    // Sayfa gövdesi Suspense içinde (Next 16 cacheComponents: oturum ve veri istek anında)
    assert.match(t, /<Suspense fallback=/, ad);
    assert.match(t, /export const metadata: Metadata = \{ title: "[^".]+" \};/, ad);
  }
  assert.equal(sekmeAcik(KONSOL_SUBELER_YOLU, KONSOL_KASA_TASI_YOLU), true);
  assert.equal(sekmeAcik(KONSOL_SUBELER_YOLU, KONSOL_SUBE_KAPAT_YOLU), true);
  assert.equal(sekmeAcik(KONSOL_SUBELER_YOLU, KONSOL_ASILPOS_GECIS_YOLU), true);
  assert.equal(sekmeAcik(KONSOL_YONETICILER_YOLU, KONSOL_YONETICI_EKLE_YOLU), true);
  assert.equal(sekmeAcik(KONSOL_LISANS_YOLU, KONSOL_KASA_GUNCELLE_YOLU), true);
  assert.equal(sekmeAcik(YONETIM_YOLU, KONSOL_KASA_TASI_YOLU), false, "Genel durum yalnız kendi adresinde");
  assert.equal(sekmeAcik(KONSOL_SUBELER_YOLU, KONSOL_YONETICI_EKLE_YOLU), false);
});

test("sihirbazlar var olan eylemleri çağırır; parola isteyen eylem parolayla, onay sunucunun sorusuyla", () => {
  const dir = "src/components/konsol-sihirbaz";
  const tasi = read(`${dir}/kasa-tasi.tsx`);
  assert.match(tasi, /releaseAction\(\{ id: [^}]+, ad[^}]*\}, \{ password \}\)/, "serbest bırakma adla ve parolayla");
  assert.match(tasi, /installAction\(\{[^}]*confirmReplace/, "kurulu kasada sunucunun onayı");
  assert.match(tasi, /YENI_KURULUM_ONEKI/);
  const kapat = read(`${dir}/sube-kapat.tsx`);
  assert.match(kapat, /updateAction\(\{ id: [^,]+, active: false \}\)/, "kapatma yalnız açık / kapalı alanıyla");
  assert.match(kapat, /adOnayiTutar\(/, "adla onay");
  const gunc = read(`${dir}/kasa-guncelle.tsx`);
  assert.match(gunc, /ConfirmPasswordDialog/);
  assert.match(gunc, /guncelleAction\(\{ kurulum: [^}]+\}, \{ password \}\)/);
  assert.match(gunc, /sabitleAction\(\{ kurulum: [^}]+, build: [^}]+\}, \{ password \}\)/);
  assert.match(gunc, /isStepUpError\(/, "parola hatası pencerede kalır, öteki kasalara gidilmez");
  const yon = read(`${dir}/yonetici-ekle.tsx`);
  assert.match(yon, /ConfirmPasswordDialog/);
  assert.match(yon, /createAction\([^)]*, \{ password \}\)/);
  assert.match(yon, /saveAction\([^)]*, \{ password \}\)/);
  // İki adımlı isteğe bağlı: sihirbaz açmaz, zorlamaz
  assert.doesNotMatch(yon, /konsolIkiAdim|resetUserTwoFactor|totp/i);
  const gecis = read(`${dir}/asilpos-gecis.tsx`);
  assert.match(gecis, /updateAction\(\{ id: [^,]+, posSource: "asilpos" \}\)/);
  assert.match(gecis, /AsilposSwitchDayForm/, "geçiş günü var olan formla");
  // Sayfalar eylemleri sunucu dosyasından verir (yeni sunucu yolu yok)
  assert.match(read(SAYFA("kasa-tasi")), /releaseAction=\{releaseBranchTill\}/);
  assert.match(read(SAYFA("kasa-tasi")), /installAction=\{sendBranchInstall\}/);
  assert.match(read(SAYFA("sube-kapat")), /updateAction=\{updateBranch\}/);
  assert.match(read(SAYFA("asilpos-gecis")), /updateAction=\{updateBranch\}/);
  assert.match(read(SAYFA("kasa-guncelle")), /guncelleAction=\{kasaSimdiGuncelle\}\s*sabitleAction=\{kasaSurumuSabitle\}/);
  assert.match(read(SAYFA("yonetici-ekle")), /createAction=\{createUser\}\s*saveAction=\{saveUser\}/);
});

test("sihirbaz metinleri: başlıklarda sonda nokta yok, uzun tire yok", () => {
  const dosyalar = [
    ...YENI.map(SAYFA),
    ...YENI.map((ad) => `src/components/konsol-sihirbaz/${ad}.tsx`),
    "src/components/konsol-sihirbaz/ortak.tsx",
    "src/lib/konsol-sihirbazlari.ts",
  ];
  for (const f of dosyalar) {
    const t = read(f);
    assert.doesNotMatch(t, /[–—]/, f);
    for (const m of t.matchAll(/<AdimBasi\s+baslik="([^"]+)"/g)) assert.doesNotMatch(m[1]!, /\.$/, `${f}: ${m[1]}`);
    for (const m of t.matchAll(/<h1[^>]*>([^<]+)<\/h1>/g)) assert.doesNotMatch(m[1]!, /\.$/, `${f}: ${m[1]}`);
  }
});

// ---------------------------------------------------------------- Adım sırası

test("izinliAdim: ilk kapanmamış kapıya kadar gidilir, ötesine atlanmaz", () => {
  assert.equal(izinliAdim([]), 0);
  assert.equal(izinliAdim([false, true, true]), 0);
  assert.equal(izinliAdim([true, false, true]), 1);
  assert.equal(izinliAdim([true, true, true]), 3);
});

// ---------------------------------------------------------------- Adla onay

test("adOnayiTutar: şubenin adı büyük-küçük harf ve baştaki, sondaki boşluk fark etmeden (sunucunun serbest bırakma kuralı)", () => {
  assert.equal(adOnayiTutar("marina", "Marina"), true);
  assert.equal(adOnayiTutar("  MARİNA ", "Marina"), true, "Türkçe büyük harfle");
  assert.equal(adOnayiTutar("  marina  ", "Marina"), true);
  assert.equal(adOnayiTutar("İstinye", "istinye"), true, "Türkçe büyük İ");
  assert.equal(adOnayiTutar("ıstinye", "Istinye"), true, "Türkçe küçük ı");
  assert.equal(adOnayiTutar("Marin", "Marina"), false);
  assert.equal(adOnayiTutar("", "Marina"), false);
  assert.equal(adOnayiTutar("", "   "), false, "boş ad hiçbir zaman tutmaz");
});

// ---------------------------------------------------------------- Şubeyi kapat

test("kapatmaDurumu: sabit kayıt, son açık şube, ayar bağı ve kapalı şube engeller; sebep tek cümle", () => {
  const tuzla = sube({ id: "tuzla", name: "Tuzla" });
  const marina = sube({ id: "marina", name: "Marina" });
  const temel = { kasa: null, canli: false, hesaplar: [], ayarBagi: null };
  assert.match(kapatmaDurumu({ ...temel, sube: tuzla, digerleri: [marina] }).engel ?? "", /Tuzla kapatılamaz/);
  assert.equal(kapatmaDurumu({ ...temel, sube: marina, digerleri: [tuzla] }).engel, null);
  const yalniz = sube({ id: "kadikoy", name: "Kadıköy" });
  assert.equal(kapatmaDurumu({ ...temel, sube: yalniz, digerleri: [sube({ id: "x", name: "X", active: false })] }).engel, "En az bir şube açık kalmalı");
  assert.equal(kapatmaDurumu({ ...temel, sube: marina, digerleri: [tuzla], ayarBagi: "Tuzla bu şubenin ayarını kullanıyor" }).engel, "Tuzla bu şubenin ayarını kullanıyor");
  assert.equal(kapatmaDurumu({ ...temel, sube: { ...marina, active: false }, digerleri: [tuzla] }).engel, "Bu şube zaten kapalı");
});

test("kapatmaDurumu: kasa, canlı uyarı, site, müdür ve personel erişimi, karaoke; veriden, tahminsiz", () => {
  const tuzla = sube({ id: "tuzla", name: "Tuzla" });
  const marina = sube({ id: "marina", name: "Marina", features: ["site", "karaoke"] });
  const d = kapatmaDurumu({
    sube: marina,
    digerleri: [tuzla],
    kasa: { durum: "kurulu", sonGun: "2026-12-12", bekleyen: null },
    canli: true,
    hesaplar: [
      { role: "manager", active: true, branchId: "marina" },
      { role: "manager", active: false, branchId: "marina" },
      { role: "staff", active: true, branchId: "marina" },
      { role: "staff", active: true, branchId: "marina" },
      { role: "staff", active: true, branchId: "tuzla" },
      { role: "admin", active: true, branchId: null },
    ],
    ayarBagi: null,
  });
  const turler = d.sonuclar.map((s) => s.tur);
  assert.deepEqual(turler, ["canli", "kasa", "site", "mudur", "personel", "karaoke", "kayit"]);
  assert.equal(d.sonuclar[0]!.ton, "bad", "canlı şube önce ve kırmızı");
  assert.match(d.sonuclar.find((s) => s.tur === "mudur")!.baslik, /^1 müdür/);
  assert.match(d.sonuclar.find((s) => s.tur === "personel")!.baslik, /^2 personel/);
  // Kasası olmayan, sitesiz, hesapsız şube: yalnız kayıtların durduğu söylenir
  const sade = kapatmaDurumu({ sube: sube({ id: "kadikoy", name: "Kadıköy" }), digerleri: [tuzla], kasa: { durum: "yok" }, canli: false, hesaplar: [], ayarBagi: null });
  assert.deepEqual(
    sade.sonuclar.map((s) => s.tur),
    ["kayit"],
  );
  // Bekleyen kurulum bağlantısı iptal olur
  const bekleyen = kapatmaDurumu({ sube: sube({ id: "kadikoy", name: "Kadıköy" }), digerleri: [tuzla], kasa: { durum: "bekliyor", sonGecerlilik: "2026-12-20T00:00:00Z" }, canli: false, hesaplar: [], ayarBagi: null });
  assert.deepEqual(
    bekleyen.sonuclar.map((s) => s.tur),
    ["kurulum", "kayit"],
  );
  for (const s of d.sonuclar) assert.doesNotMatch(s.baslik, /\.$/, s.baslik);
});

// ---------------------------------------------------------------- Kasaları güncelle

const NOW = Date.parse("2026-12-13T09:00:00Z");
const kurulum = (o: Partial<KasaKurulumu> & { id: string }): KasaKurulumu => ({
  ad: null,
  surum: "0.46.0",
  build: 460,
  lastSeen: NOW - 60_000,
  online: true,
  gunAcik: false,
  mod: null,
  kod: null,
  sube: null,
  lisans: { durum: "aktif", state: "aktif", message: "" },
  hedef: null,
  istekBekliyor: false,
  bekleyen: false,
  kipEngeli: null,
  guncelleme: null,
  sabit: null,
  ...o,
});

test("guncellemeSatirlari: yalnız eşleşen, güncel, lisanslı ve sabitlenmemiş kasa seçilir; geride olan önceden seçili", () => {
  const enYeni = { build: 480, version: "0.48.0" };
  const satirlar = guncellemeSatirlari(
    [
      { kurulum: kurulum({ id: "a".repeat(24), sube: "tuzla", build: 470 }), sube: "Tuzla", eski: false },
      { kurulum: kurulum({ id: "b".repeat(24), sube: "marina", build: 480 }), sube: "Marina", eski: false },
      { kurulum: kurulum({ id: "c".repeat(24), sube: "marina", build: 400 }), sube: "Marina", eski: true },
      { kurulum: kurulum({ id: "d".repeat(24), sube: "kadikoy", lisans: { durum: "pasif", state: "pasif", message: "" } }), sube: "Kadıköy", eski: false },
      { kurulum: kurulum({ id: "e".repeat(24), sube: "istinye", sabit: { build: 450, surum: "0.45.0", at: 1, kim: "", neden: "", donus: false, donuldu: true } }), sube: "İstinye", eski: false },
      { kurulum: kurulum({ id: "f".repeat(24) }), sube: null, eski: false },
    ],
    enYeni,
  );
  assert.deepEqual(
    satirlar.map((s) => [s.id[0], s.uygun, s.geride]),
    [
      ["a", true, true],
      ["b", true, false],
      ["c", false, true],
      ["d", false, true],
      ["e", false, false],
      ["f", false, true],
    ],
  );
  for (const s of satirlar.filter((x) => !x.uygun)) assert.ok(s.neden && !s.neden.endsWith("."), `${s.id}: tek cümle neden, sonda nokta yok`);
  assert.match(satirlar.find((s) => s.id[0] === "e")!.neden!, /sabit/i);
});

test("ortakSabitSurumler: seçilen bütün kasalara uyan sürümler (hiçbiri eski sürüme inmez)", () => {
  const surumler: KanalSurumu[] = [
    { build: 480, surum: "0.48.0", tarih: null, not: null },
    { build: 470, surum: "0.47.0", tarih: null, not: null },
    { build: 460, surum: "0.46.0", tarih: null, not: null },
  ];
  assert.deepEqual(
    ortakSabitSurumler([kurulum({ id: "a".repeat(24), build: 460 }), kurulum({ id: "b".repeat(24), build: 470 })], surumler).map((v) => v.build),
    [480, 470],
  );
  assert.deepEqual(ortakSabitSurumler([], surumler), []);
});

// ---------------------------------------------------------------- AsilPOS'a geçiş

const gecis = (o: Partial<GecisGirdisi> = {}): GecisGirdisi => ({
  sube: { active: true, kind: "fiziksel", posSource: "modpos" },
  site: false,
  kasa: { durum: "yok" },
  personel: "yok",
  gecisGunu: null,
  gecisFormu: false,
  anahtarSorunu: null,
  menuKaynagi: "site",
  ...o,
});

test("gecisKontrolListesi: güvenli sıra; kasa kurulmadan ve deneme günü gelmeden kasa programı değişmez", () => {
  const ids = (g: GecisGirdisi) => gecisKontrolListesi(g).maddeler.map((m) => `${m.id}:${m.durum}`);
  // Hiçbir şey yok: önce kasa
  assert.deepEqual(ids(gecis()), ["kasa:sirada", "gunsonu:kapali", "personel:istege-bagli", "program:kapali", "gecisGunu:kapali", "menu:elle", "modpos:bilgi"]);
  // Kurulum bekliyor
  assert.deepEqual(ids(gecis({ kasa: { durum: "bekliyor", sonGecerlilik: "2026-12-20T00:00:00Z" } })).slice(0, 2), ["kasa:bekliyor", "gunsonu:kapali"]);
  // Kurulu ama gün sonu yok
  assert.deepEqual(ids(gecis({ kasa: { durum: "kurulu", sonGun: null, bekleyen: null } })).slice(0, 4), ["kasa:tamam", "gunsonu:bekliyor", "personel:istege-bagli", "program:kapali"]);
  // Deneme günü geldi: kasa programı sırada
  const hazir = gecis({ kasa: { durum: "kurulu", sonGun: "2026-12-12", bekleyen: null }, personel: "teslim" });
  assert.deepEqual(ids(hazir).slice(0, 5), ["kasa:tamam", "gunsonu:tamam", "personel:tamam", "program:sirada", "gecisGunu:kapali"]);
  // Kasa programı AsilPOS, geçiş günü formu var: geçiş günü sırada
  const program = gecis({ ...hazir, sube: { active: true, kind: "fiziksel", posSource: "asilpos" }, gecisFormu: true });
  assert.equal(gecisKontrolListesi(program).maddeler.find((m) => m.id === "gecisGunu")!.durum, "sirada");
  assert.equal(gecisKontrolListesi(program).tamam, false);
  // Anahtar sorunu: geçiş günü yine kaydedilir ama uyarılır
  assert.match(gecisKontrolListesi({ ...program, anahtarSorunu: "x" }).maddeler.find((m) => m.id === "gecisGunu")!.metin, /bağlantı/i);
  // Geçiş günü seçili: tamam
  const bitti = gecisKontrolListesi({ ...program, gecisGunu: "2026-12-14" });
  assert.equal(bitti.maddeler.find((m) => m.id === "gecisGunu")!.durum, "tamam");
  assert.equal(bitti.tamam, true);
  assert.equal(bitti.siradaki, null);
  assert.equal(gecisKontrolListesi(gecis()).siradaki, "kasa");
});

test("gecisKontrolListesi: kapalı ya da online şube geçirilemez; menü kaynağı elle, nerede yapıldığı yazılı", () => {
  assert.equal(gecisKontrolListesi(gecis({ sube: { active: false, kind: "fiziksel", posSource: "modpos" } })).engel, "Şube kapalı: önce şubeyi yeniden açın");
  assert.match(gecisKontrolListesi(gecis({ sube: { active: true, kind: "online", posSource: "yok" } })).engel ?? "", /Online kanal/);
  const menu = gecisKontrolListesi(gecis({ menuKaynagi: "karma" })).maddeler.find((m) => m.id === "menu")!;
  assert.match(menu.metin, /Asil yönetim paneli/);
  for (const m of gecisKontrolListesi(gecis()).maddeler) assert.doesNotMatch(m.baslik, /\.$/, m.baslik);
});

// ---------------------------------------------------------------- Yönetici ekle

test("yoneticiTaslakHatalari: adım adım; parola yalnız parolayla eklemede, kuralı panelinki", () => {
  const bos = { kaynak: "yeni" as const, ad: "", eposta: "", giris: "davet" as const, parola: "" };
  assert.deepEqual(Object.keys(yoneticiTaslakHatalari("kisi", bos)).sort(), ["ad", "eposta"]);
  assert.deepEqual(yoneticiTaslakHatalari("kisi", { ...bos, ad: "Ayşe", eposta: "ayse@ornek.com" }), {});
  assert.deepEqual(yoneticiTaslakHatalari("giris", { ...bos, ad: "Ayşe", eposta: "ayse@ornek.com" }), {}, "davette parola sorulmaz");
  assert.ok(yoneticiTaslakHatalari("giris", { ...bos, ad: "Ayşe", eposta: "ayse@ornek.com", giris: "parola", parola: "123" }).parola);
  // Var olan hesap: ad ve parola sorulmaz, e-posta bir adaya denk gelmeli (çağıran adayı bulur)
  assert.deepEqual(yoneticiTaslakHatalari("kisi", { ...bos, kaynak: "var", eposta: "x@y.co" }, { adayVar: false }), { eposta: "Bu e-postayla müdür ya da personel hesabı yok" });
  assert.deepEqual(yoneticiTaslakHatalari("kisi", { ...bos, kaynak: "var", eposta: "x@y.co" }, { adayVar: true }), {});
});
