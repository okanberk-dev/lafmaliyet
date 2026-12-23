// Yönetim konsolu › Genel durum (src/lib/konsol-durum.ts; docs/planlar/yonetim-konsolu.md › 10 Aralık 2026). Saf: veri
// sayfanın bugün okuduğu üç kaynaktan gelir (Şubeler ve kasalar, Yöneticiler, Lisans ve güncelleme); burada yalnız sayılar,
// "Dikkat isteyenler" ve şube kartları türetilir. Eşikler adlı sabitler; her madde düzeltildiği yere tek bağlantı verir.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { KasaKurulumu } from "../src/lib/asilpos/kasa-guncelleme";
import {
  KASA_SESSIZ_SAAT,
  KONSOL_SIHIRBAZLARI,
  KURTARMA_KODU_AZ,
  genelDurum,
  type GenelDurumGirdisi,
} from "../src/lib/konsol-durum";
import { KONSOL_EPOSTA_YOLU, KONSOL_IKI_ADIM_YOLU, KONSOL_LISANS_YOLU, KONSOL_PAROLA_KODLARI_YOLU, KONSOL_SUBELER_YOLU, KONSOL_YENI_SUBE_YOLU, KONSOL_YONETICILER_YOLU, konsolSubeYolu } from "../src/lib/yonetim-host";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const SAAT = 3_600_000;

const kurulum = (o: Partial<KasaKurulumu> & { id: string; sube: string }): KasaKurulumu => ({
  ad: null,
  surum: "0.47.0",
  build: 470,
  lastSeen: NOW - 60_000,
  online: true,
  gunAcik: false,
  mod: null,
  kod: null,
  lisans: { durum: "aktif", state: "aktif", message: "" },
  hedef: null,
  istekBekliyor: false,
  bekleyen: false,
  kipEngeli: null,
  guncelleme: null,
  sabit: null,
  ...o,
});

function girdi(o: Partial<GenelDurumGirdisi> = {}): GenelDurumGirdisi {
  return {
    now: NOW,
    meId: 1,
    subeler: [
      { id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", active: true },
      { id: "tuzla", name: "Tuzla", kind: "fiziksel", posSource: "modpos", active: true },
      { id: "online", name: "Online", kind: "online", posSource: "yok", active: true },
    ],
    kasa: { marina: { durum: "kurulu", sonGun: "2026-12-09", bekleyen: null }, tuzla: { durum: "yok" } },
    personel: { marina: "teslim", tuzla: "yok" },
    yoneticiler: [{ id: 1, name: "Asil", active: true, twoFactor: true, anaAdmin: true }],
    benim: { ikiAdim: true, kalanKod: 8 },
    uzaktan: { ok: true, kurulumlar: [kurulum({ id: "k".repeat(24), sube: "marina" })], enYeni: { build: 470, version: "0.47.0" } },
    ...o,
  };
}

test("her şey yolundayken: kasalar çevrimiçi, dikkat listesi boş", () => {
  const d = genelDurum(girdi());
  assert.deepEqual(d.kasalar, { cevrimici: 1, toplam: 1 });
  assert.equal(d.kuruluKasa, 1);
  assert.equal(d.acikSube, 3, "açık şubeler (online kanal dahil)");
  assert.equal(d.kapaliSube, 0);
  assert.deepEqual(d.surum, { surum: "0.47.0", kasa: 1, toplam: 1 });
  assert.equal(d.yoneticiSayisi, 1);
  assert.deepEqual(d.dikkat, []);
});

test("Uzaktan'a ulaşılamazsa kasa sayısı yok (tahmin edilmez), neden korunur, kurulu kasa yerelden", () => {
  const d = genelDurum(girdi({ uzaktan: { ok: false, error: "AsilPOS Uzaktan'a ulaşılamadı." } }));
  assert.equal(d.kasalar, null);
  assert.equal(d.uzaktanHatasi, "AsilPOS Uzaktan'a ulaşılamadı.");
  assert.equal(d.kuruluKasa, 1);
  assert.equal(d.surum, null);
  assert.deepEqual(d.dikkat, [], "Uzaktan yokken kasa maddesi uydurulmaz");
});

test("uzun süre görülmeyen kasa: eşik adlı sabit, bağlantı şubenin sayfası", () => {
  assert.equal(KASA_SESSIZ_SAAT, 24);
  const yeni = genelDurum(girdi({ uzaktan: { ok: true, kurulumlar: [kurulum({ id: "k".repeat(24), sube: "marina", online: false, lastSeen: NOW - (KASA_SESSIZ_SAAT - 1) * SAAT })], enYeni: null } }));
  assert.deepEqual(yeni.kasalar, { cevrimici: 0, toplam: 1 });
  assert.deepEqual(yeni.dikkat, [], "eşiğin altında madde yok");
  const eski = genelDurum(girdi({ uzaktan: { ok: true, kurulumlar: [kurulum({ id: "k".repeat(24), sube: "marina", online: false, lastSeen: NOW - (KASA_SESSIZ_SAAT + 1) * SAAT })], enYeni: null } }));
  assert.equal(eski.dikkat.length, 1);
  assert.equal(eski.dikkat[0].tur, "kasa-sessiz");
  assert.equal(eski.dikkat[0].ton, "bad");
  assert.equal(eski.dikkat[0].href, konsolSubeYolu("marina"));
  assert.match(eski.dikkat[0].baslik, /Marina/);
  // Hiç görülmemiş (lastSeen yok) kurulum da sessiz sayılır
  const hic = genelDurum(girdi({ uzaktan: { ok: true, kurulumlar: [kurulum({ id: "k".repeat(24), sube: "marina", online: false, lastSeen: null })], enYeni: null } }));
  assert.equal(hic.dikkat[0]?.tur, "kasa-sessiz");
});

test("eski sürümdeki kasa: Lisans ve güncelleme'ye; sabitlenmiş kasa geride sayılmaz; eski kurulum ve eşleşmeyen kasa sayılmaz", () => {
  const uzaktan = {
    ok: true as const,
    kurulumlar: [
      kurulum({ id: "a".repeat(24), sube: "marina", build: 460, surum: "0.46.0" }),
      kurulum({ id: "b".repeat(24), sube: "marina", build: 400, lastSeen: NOW - 100 * SAAT, online: false }),
      kurulum({ id: "c".repeat(24), sube: "baska-isletme", build: 300, online: false, lastSeen: NOW - 500 * SAAT }),
    ],
    enYeni: { build: 470, version: "0.47.0" },
  };
  const d = genelDurum(girdi({ uzaktan }));
  assert.deepEqual(d.kasalar, { cevrimici: 1, toplam: 1 }, "şube başına güncel kurulum; başka işletmenin kasası sayılmaz");
  assert.deepEqual(d.surum, { surum: "0.47.0", kasa: 0, toplam: 1 });
  assert.deepEqual(
    d.dikkat.map((m) => [m.tur, m.href]),
    [["kasa-eski-surum", KONSOL_LISANS_YOLU]],
  );
  const sabit = genelDurum(
    girdi({ uzaktan: { ...uzaktan, kurulumlar: [kurulum({ id: "a".repeat(24), sube: "marina", build: 460, sabit: { build: 460, surum: "0.46.0", at: NOW, kim: "", neden: "", donus: false, donuldu: false } })] } }),
  );
  assert.deepEqual(sabit.dikkat, [], "sürümü bilerek sabitlenen kasa uyarı değil");
});

test("lisansı etkin olmayan kasa: Lisans ve güncelleme'ye, kırmızı", () => {
  const d = genelDurum(girdi({ uzaktan: { ok: true, kurulumlar: [kurulum({ id: "k".repeat(24), sube: "marina", lisans: { durum: "pasif", state: "pasif", message: "" } })], enYeni: null } }));
  assert.deepEqual(
    d.dikkat.map((m) => [m.tur, m.ton, m.href]),
    [["kasa-lisans", "bad", KONSOL_LISANS_YOLU]],
  );
});

test("kurulumu bitmemiş şube: yalnız açık, fiziksel, kasa programı AsilPOS olan; ilk personel yoksa ayrıca söylenir", () => {
  const d = genelDurum(
    girdi({
      subeler: [
        { id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", active: true },
        { id: "kadikoy", name: "Kadıköy Moda", kind: "fiziksel", posSource: "asilpos", active: true },
        { id: "bostanci", name: "Bostancı", kind: "fiziksel", posSource: "asilpos", active: false },
        { id: "tuzla", name: "Tuzla", kind: "fiziksel", posSource: "modpos", active: true },
        { id: "uskudar", name: "Üsküdar", kind: "fiziksel", posSource: "asilpos", active: true },
      ],
      kasa: {
        marina: { durum: "kurulu", sonGun: null, bekleyen: null },
        kadikoy: { durum: "bekliyor", sonGecerlilik: "2026-12-12T00:00:00Z" },
        bostanci: { durum: "yok" },
        tuzla: { durum: "yok" },
        uskudar: { durum: "yok" },
      },
      personel: { marina: "teslim", kadikoy: "ayarli", bostanci: "yok", tuzla: "yok", uskudar: "yok" },
    }),
  );
  assert.deepEqual(
    d.dikkat.map((m) => [m.tur, m.ton, m.href]),
    [
      ["sube-kasa-yok", "warn", `${KONSOL_SUBELER_YOLU}#sube-uskudar`],
      ["sube-personel-yok", "warn", `${KONSOL_SUBELER_YOLU}#sube-uskudar`],
      ["sube-kurulum-bekliyor", "info", `${KONSOL_SUBELER_YOLU}#sube-kadikoy`],
    ],
  );
  assert.equal(d.acikSube, 4);
  assert.equal(d.kapaliSube, 1);
});

test("geçiş günü girilmemiş mağaza ya da yurt dışı şubesi: kasa kuruluysa söylenir, gerçek gün geliyorsa kırmızı; kafede hiç", () => {
  const nairobi = { id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", businessType: "perakende" };
  const kur = (sonGun: string | null, o: object = {}) => ({ durum: "kurulu" as const, sonGun, bekleyen: null, ...o });
  const gecis = (sube: typeof nairobi, kasa: GenelDurumGirdisi["kasa"][string], gun: string | null | undefined) =>
    genelDurum(girdi({ subeler: [sube], kasa: { [sube.id]: kasa }, personel: { [sube.id]: "teslim" }, gecisGunleri: gun === undefined ? {} : { [sube.id]: gun } })).dikkat.filter((m) => m.tur === "sube-gecis-yok");
  assert.deepEqual(gecis(nairobi, kur(null), null), [
    {
      tur: "sube-gecis-yok",
      ton: "warn",
      baslik: "Nairobi şubesinin geçiş günü girilmedi",
      metin: "Girilene kadar gelen günler deneme sayılır; satışlar ve raporlar boş görünür. İlk gerçek satış gününü seçin.",
      href: konsolSubeYolu("nairobi"),
      eylem: "Günü gir",
    },
  ]);
  // Kasa eğitim gününü göndermez: bugünkü kurulumdan gelen gün gerçek gündür
  const gercek = gecis(nairobi, kur("2026-12-09"), null);
  assert.deepEqual([gercek[0].ton, gercek[0].metin], ["bad", "Kasadan gerçek günler geliyor ama sayılmıyor. İlk gerçek satış gününü seçin."]);
  const an = (kuruldu: string, sonGunAt: string) => gecis(nairobi, kur("2026-12-09", { kuruldu, sonGunAt }), null)[0].ton;
  assert.equal(an("2026-12-08T09:00:00Z", "2026-12-09T20:00:00Z"), "bad");
  assert.equal(an("2026-12-10T09:00:00Z", "2026-12-09T20:00:00Z"), "warn", "son gün eski kurulumdan");
  // Türkiye mağazası ve yurt dışı kafesi de; kafe, kapalı şube, kurulmamış kasa, okunmamış ve girilmiş gün değil
  assert.equal(gecis({ ...nairobi, country: "TR" }, kur(null), null).length, 1);
  assert.equal(gecis({ ...nairobi, businessType: "kafe" }, kur(null), null).length, 1);
  assert.equal(gecis({ ...nairobi, country: "TR", businessType: "kafe" }, kur("2026-12-09"), null).length, 0, "kafede asla");
  assert.equal(gecis({ ...nairobi, active: false }, kur(null), null).length, 0);
  assert.equal(gecis({ ...nairobi, posSource: "yok" }, kur(null), null).length, 0);
  assert.equal(gecis(nairobi, { durum: "yok" }, null).length, 0);
  assert.equal(gecis(nairobi, kur(null), "2026-12-15").length, 0);
  assert.equal(gecis(nairobi, kur(null), undefined).length, 0, "okunmayan gün için madde uydurulmaz");
});

test("iki adımlı doğrulama: kendi hesabı Yöneticiler'deki karta, öbür yöneticiler tek maddede Yöneticiler'e; pasif hesap sayılmaz", () => {
  const d = genelDurum(
    girdi({
      benim: { ikiAdim: false, kalanKod: 0 },
      yoneticiler: [
        { id: 1, name: "Asil", active: true, twoFactor: false, anaAdmin: true },
        { id: 2, name: "Deniz", active: true, twoFactor: false, anaAdmin: false },
        { id: 3, name: "Ece", active: true, twoFactor: false, anaAdmin: false },
        { id: 4, name: "Eski", active: false, twoFactor: false, anaAdmin: false },
      ],
    }),
  );
  assert.equal(d.yoneticiSayisi, 3, "etkin yöneticiler");
  assert.deepEqual(
    d.dikkat.map((m) => [m.tur, m.href, m.dis ?? false]),
    [
      ["iki-adim-ben", KONSOL_IKI_ADIM_YOLU, false],
      ["iki-adim-yonetici", KONSOL_YONETICILER_YOLU, false],
    ],
  );
  assert.match(d.dikkat[1].baslik, /2 yönetici/);
});

test("az kurtarma kodu: eşik adlı sabit (Yöneticiler'deki uyarıyla aynı), bağlantı Yöneticiler'deki iki adımlı kartı", () => {
  assert.equal(KURTARMA_KODU_AZ, 2);
  assert.deepEqual(genelDurum(girdi({ benim: { ikiAdim: true, kalanKod: KURTARMA_KODU_AZ + 1 } })).dikkat, []);
  const d = genelDurum(girdi({ benim: { ikiAdim: true, kalanKod: KURTARMA_KODU_AZ } }));
  assert.deepEqual(
    d.dikkat.map((m) => [m.tur, m.href]),
    [["kurtarma-kodu", KONSOL_IKI_ADIM_YOLU]],
  );
  assert.match(d.dikkat[0].baslik, /2 kurtarma kodu/);
});

test("parola kurtarma kodu ve e-posta: verilmezse madde yok; kod yoksa sarı, e-posta kapalıysa bilgi; bağlantılar Yöneticiler'deki kartlar", () => {
  // Alanlar verilmezse (eski çağıran) hiçbir madde eklenmez
  assert.deepEqual(genelDurum(girdi()).dikkat, []);
  assert.deepEqual(genelDurum(girdi({ benim: { ikiAdim: true, kalanKod: 8, parolaKodu: 1 }, eposta: true })).dikkat, []);
  const d = genelDurum(girdi({ benim: { ikiAdim: true, kalanKod: 8, parolaKodu: 0 }, eposta: false }));
  assert.deepEqual(
    d.dikkat.map((m) => [m.tur, m.ton, m.href]),
    [
      ["parola-kodu", "warn", KONSOL_PAROLA_KODLARI_YOLU],
      ["eposta-kapali", "info", KONSOL_EPOSTA_YOLU],
    ],
  );
  assert.equal(KONSOL_PAROLA_KODLARI_YOLU, "/yonetim/yoneticiler#parola-kurtarma");
  assert.equal(KONSOL_EPOSTA_YOLU, "/yonetim/yoneticiler#eposta");
});

test("sıra: kırmızı önce, sonra sarı, sonra bilgi; aynı tonda geldiği sıra korunur", () => {
  const d = genelDurum(
    girdi({
      benim: { ikiAdim: false, kalanKod: 0 },
      uzaktan: { ok: true, kurulumlar: [kurulum({ id: "k".repeat(24), sube: "marina", online: false, lastSeen: NOW - 48 * SAAT })], enYeni: null },
      subeler: [
        { id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", active: true },
        { id: "kadikoy", name: "Kadıköy Moda", kind: "fiziksel", posSource: "asilpos", active: true },
      ],
      kasa: { marina: { durum: "kurulu", sonGun: null, bekleyen: null }, kadikoy: { durum: "bekliyor", sonGecerlilik: "2026-12-12T00:00:00Z" } },
      personel: { marina: "teslim", kadikoy: "ayarli" },
    }),
  );
  assert.deepEqual(
    d.dikkat.map((m) => m.ton),
    ["bad", "warn", "info"],
  );
});

test("şube kartları: açık fiziksel şubeler; durum metinle (renk tek başına anlam taşımaz), sürüm, son görülme, son gün", () => {
  const d = genelDurum(
    girdi({
      subeler: [
        { id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", active: true },
        { id: "kadikoy", name: "Kadıköy Moda", kind: "fiziksel", posSource: "asilpos", active: true },
        { id: "tuzla", name: "Tuzla", kind: "fiziksel", posSource: "modpos", active: true },
        { id: "bostanci", name: "Bostancı", kind: "fiziksel", posSource: "asilpos", active: false },
        { id: "online", name: "Online", kind: "online", posSource: "yok", active: true },
      ],
      kasa: {
        marina: { durum: "kurulu", sonGun: "2026-12-09", bekleyen: null },
        kadikoy: { durum: "bekliyor", sonGecerlilik: "2026-12-12T00:00:00Z" },
        tuzla: { durum: "yok" },
        bostanci: { durum: "yok" },
      },
    }),
  );
  assert.deepEqual(
    d.subeKartlari.map((k) => [k.id, k.durum, k.ton]),
    [
      ["marina", "Çevrimiçi", "green"],
      ["kadikoy", "Kurulum bekliyor", "blue"],
      ["tuzla", "Eski kasa", "gray"],
    ],
  );
  const m = d.subeKartlari[0];
  assert.equal(m.href, konsolSubeYolu("marina"));
  assert.equal(m.surum, "0.47.0");
  assert.equal(m.sonGorulme, NOW - 60_000);
  assert.equal(m.sonGun, "2026-12-09");
  // Uzaktan yoksa kurulu kasa "Kasa kurulu" (çevrimiçi olup olmadığı bilinmez), sürüm ve görülme yok
  const yerel = genelDurum(girdi({ uzaktan: { ok: false, error: "x" } }));
  assert.deepEqual([yerel.subeKartlari[0].durum, yerel.subeKartlari[0].ton, yerel.subeKartlari[0].surum], ["Kasa kurulu", "green", null]);
  // Çevrimdışı kasa: kısa süre gri, uzun süre sarı
  const kapali = (saat: number) =>
    genelDurum(girdi({ uzaktan: { ok: true, kurulumlar: [kurulum({ id: "k".repeat(24), sube: "marina", online: false, lastSeen: NOW - saat * SAAT })], enYeni: null } })).subeKartlari[0];
  assert.deepEqual([kapali(1).durum, kapali(1).ton], ["Çevrimdışı", "gray"]);
  assert.deepEqual([kapali(KASA_SESSIZ_SAAT + 1).durum, kapali(KASA_SESSIZ_SAAT + 1).ton], ["Çevrimdışı", "amber"]);
});

test("sihirbaz listesi: tek listeden; Yeni şube ve Hızlı ekle başta, adresleri konsolun (öbürleri tests/konsol-sihirbazlari.test.ts)", () => {
  assert.deepEqual(
    KONSOL_SIHIRBAZLARI.slice(0, 2).map((s) => [s.id, s.href]),
    [
      ["yeni-sube", KONSOL_YENI_SUBE_YOLU],
      ["hizli-ekle", `${KONSOL_SUBELER_YOLU}#hizli-ekle`],
    ],
  );
  for (const s of KONSOL_SIHIRBAZLARI) {
    assert.ok(s.baslik.length > 0 && s.aciklama.length > 0, s.id);
    assert.doesNotMatch(s.baslik, /\.$/, "başlıkta sonda nokta yok");
  }
});
