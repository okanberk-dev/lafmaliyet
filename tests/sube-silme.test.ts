// Şube silme ve Silinenler'in saf kuralları (src/lib/sube-silme.ts; docs/SUBE.md › Şube işlemleri › Silme) ve kütüğün
// Silinenler yardımcıları (src/lib/branches.ts silinmemisler, tumuDisindakiSubeIdleri, silinenAdi).
// Veritabanında: tests/sube-silinenler-db.test.ts. Çalıştırma: npx tsx --test tests/sube-silme.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { seciliKalanlar, silinenAdi, silinmemisler, tumuDisindakiSubeIdleri, yabanciParaSubeIdleri, type BranchRow } from "../src/lib/branches";
import {
  AD_TUTMUYOR,
  adOnayiTutar,
  FATURA_ENGELI,
  geriAlmaHatasi,
  KAPALI_AY_ENGELI,
  ONCE_KAPATIN,
  SILINENLER_GUN,
  silinenGecenGun,
  silinenKalanGun,
  silinenSureMetni,
  silinenSuresiDoldu,
  SILINENLERDE_CAKISMA,
  silmeYolu,
  tasimaHatasi,
} from "../src/lib/sube-silme";

const B = (id: string, o: Partial<BranchRow> = {}): BranchRow => ({ id, name: id[0].toUpperCase() + id.slice(1), kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 1, ...o });
const T0 = new Date("2026-12-01T09:00:00Z");
const gunSonra = (n: number, saat = 0) => new Date(T0.getTime() + n * 86_400_000 + saat * 3_600_000);

test("silme yolu: sabit kayıt silinmez; kaydı yoksa hemen; kaydı varsa Silinenler'e taşıma", () => {
  assert.equal(silmeYolu(B("tuzla"), 0), "sabit");
  assert.equal(silmeYolu(B("online"), 5), "sabit");
  assert.equal(silmeYolu(B("kas"), 0), "hemen");
  assert.equal(silmeYolu(B("kas"), 1), "tasima");
});

test("ad onayı: baş/son boşluk ve Türkçe büyük-küçük harf farkı yok sayılır; boş ve farklı ad tutmaz", () => {
  assert.equal(adOnayiTutar("Kaş", "Kaş"), true);
  assert.equal(adOnayiTutar("  kAŞ  ", "Kaş"), true);
  assert.equal(adOnayiTutar("ISPARTA", "Isparta"), true);
  assert.equal(adOnayiTutar("izmir", "İzmir"), true);
  assert.equal(adOnayiTutar("IZMIR", "İzmir"), false, "tr: I'nın küçüğü ı");
  assert.equal(adOnayiTutar("Kas", "Kaş"), false);
  assert.equal(adOnayiTutar("Laffogato  Bodrum", "Laffogato Bodrum"), false, "ortadaki boşluk tam aynı olmalı");
  assert.equal(adOnayiTutar("", ""), false);
  assert.equal(adOnayiTutar("   ", " "), false);
  assert.equal(adOnayiTutar(undefined, "Kaş"), false);
  assert.equal(AD_TUTMUYOR, "Yazdığınız ad şubenin adıyla aynı değil");
});

test("taşıma: sabit kayıt, zaten silinmiş ve açık şube reddedilir; kapalı şube taşınır", () => {
  assert.equal(tasimaHatasi(B("tuzla", { name: "Tuzla", active: false })), "Tuzla silinemez");
  assert.equal(tasimaHatasi(B("kas", { active: false, deletedAt: T0 })), "Kas zaten Silinenler'de");
  assert.equal(tasimaHatasi(B("kas", { active: true })), ONCE_KAPATIN);
  assert.equal(ONCE_KAPATIN, "Önce şubeyi kapatın");
  assert.equal(tasimaHatasi(B("kas", { active: false })), null);
});

test("geri alma: yalnız Silinenler'deki şube; aynı adda silinmemiş şube varsa önce o yeniden adlandırılır", () => {
  const sil = B("kas", { name: "Kaş", active: false, deletedAt: T0 });
  assert.equal(geriAlmaHatasi(B("kas", { name: "Kaş" }), []), "Kaş Silinenler'de değil");
  assert.equal(geriAlmaHatasi(sil, [sil, B("tuzla")]), null);
  assert.equal(geriAlmaHatasi(sil, [sil, B("kas2", { name: "KAŞ" })]), "“KAŞ” adında başka bir şube var: önce onu yeniden adlandırın");
  assert.equal(geriAlmaHatasi(sil, [sil, B("kas2", { name: "Kaş", active: false, deletedAt: T0 })]), null, "öbürü de Silinenler'deyse engel değil");
});

test("30 gün: geçen ve kalan gün tam günle; süre dolunca kalıcı silinebilir", () => {
  assert.equal(SILINENLER_GUN, 30);
  assert.equal(silinenGecenGun(T0, T0), 0);
  assert.equal(silinenKalanGun(T0, T0), 30);
  assert.equal(silinenKalanGun(T0, gunSonra(0, 23)), 30, "aynı 24 saat içinde 30");
  assert.equal(silinenKalanGun(T0, gunSonra(1)), 29);
  assert.equal(silinenKalanGun(T0, gunSonra(29, 23)), 1);
  assert.equal(silinenSuresiDoldu(T0, gunSonra(29, 23)), false);
  assert.equal(silinenKalanGun(T0, gunSonra(30)), 0);
  assert.equal(silinenSuresiDoldu(T0, gunSonra(30)), true);
  assert.equal(silinenKalanGun(T0, gunSonra(400)), 0);
  assert.equal(silinenGecenGun(T0, gunSonra(-2)), 0, "gelecekteki tarih 0");
  assert.equal(silinenSureMetni(T0, gunSonra(3)), "27 gün kaldı");
  assert.equal(silinenSureMetni(T0, gunSonra(31)), "Kalıcı silinebilir");
});

test("kütük yardımcıları: silinmemişler, 'Tümü'nün dışındakiler (yabancı ∪ silinen), seçili kalsın adı", () => {
  const TR = [B("tuzla", { sortOrder: 1 }), B("marina", { sortOrder: 2 }), B("kapali", { active: false, sortOrder: 5 })];
  const SIL = B("bodrum", { active: false, sortOrder: 4, deletedAt: T0 });
  const KE = B("nairobi", { sortOrder: 3, country: "KE", currency: "KES" });
  assert.deepEqual(silinmemisler([...TR, SIL]), TR);
  assert.deepEqual(tumuDisindakiSubeIdleri(TR), [], "silinen ve yabancı yokken boş");
  assert.deepEqual(tumuDisindakiSubeIdleri([...TR, KE]), yabanciParaSubeIdleri([...TR, KE]), "silinen yokken yabancılarla aynı");
  assert.deepEqual(tumuDisindakiSubeIdleri([...TR, SIL, KE]), ["nairobi", "bodrum"], "ekrandaki sırayla");
  assert.equal(silinenAdi(SIL), "Bodrum (Silinenler'de)");
  assert.equal(silinenAdi(SIL, "en"), "Bodrum (deleted)");
  assert.equal(silinenAdi(TR[2]), "Kapali");
  assert.equal(SILINENLERDE_CAKISMA("kimlik"), "Bu kimlik Silinenler'deki bir şubede: önce geri alın ya da kalıcı silin");
});

test("seçili kalanlar: Silinenler'deki şube yalnız ona bağlı kaydın seçicisinde; işaretli yokken liste aynı nesne", () => {
  const acik = [{ id: "tuzla" }, { id: "marina" }];
  assert.equal(seciliKalanlar(acik, "bodrum"), acik);
  const liste = [...acik, { id: "bodrum", silinen: true as const }];
  assert.deepEqual(seciliKalanlar(liste, "bodrum").map((b) => b.id), ["tuzla", "marina", "bodrum"]);
  assert.deepEqual(seciliKalanlar(liste, "marina").map((b) => b.id), ["tuzla", "marina"]);
  assert.deepEqual(seciliKalanlar(liste, null).map((b) => b.id), ["tuzla", "marina"]);
});

test("taşıma engellerinin metni: kapanmış aylar adıyla ve yapılacak işle; fatura sayısıyla", () => {
  assert.equal(KAPALI_AY_ENGELI(["2026-10"]), "Bu şubenin kapanmış ayda kaydı var (Ekim 2026) ve kapanmış ay değişmez: önce o ayı Ayarlar › Dönem kapanışı'ndan açın ya da şubeyi kapalı bırakın");
  assert.match(KAPALI_AY_ENGELI(["2026-10", "2026-11"], "geri-alma"), /\(Ekim 2026, Kasım 2026\).* önce o ayları .* açın, sonra geri alın$/);
  assert.match(KAPALI_AY_ENGELI(["2026-10"], "kalici-silme"), /ya da şubeyi Silinenler'de bırakın$/);
  assert.match(FATURA_ENGELI.sube(3), /^Bu şubeye yazılmış 3 fatura var: /);
  assert.match(FATURA_ENGELI.parasut(2), /^2 fatura bu şubenin Paraşüt hesabından geldi: /);
});
