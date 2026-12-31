// Asistanın (ElevenLabs ajanı) PEL-2'si (docs/ASISTAN-SES.md), sahte bağımlılıkla: oturum ucu (kapalı 404, personel 403,
// deneme modunda müdür / muhasebeci 403, deneme şubesi seçilmemiş, yönetici yalnız deneme şubesi, günlük sınır, mikrofon
// kapalıyken yazılı, ElevenLabs hatası anlaşılır ve anahtar sızmaz), araç kapısının ikinci kilidi (ayar sonradan değişirse
// eski belirteç genişlemez), webhook (SDK'nın gerçek imza doğrulamasıyla: sahte ve eski imza 401, gerçek örnek bir kez,
// başka ajan saklanmaz, dinamik değişken ve secret__ saklanmaz), kurulum betiği (sahte ElevenLabs istemcisiyle: telefon
// ajanına yazma yok, --kuru yazmaz, ikinci çalıştırma yazmaz, gizli değer çıktıda yok, çalışma alanı ayarına yazmaz), ayar
// ayrıştırma (PEL-1'in eski kaydı), maliyet kartı, Ayarlar ve görüşmeler ekranının kuralları. Veritabanı ve ağ yok.
// Çalıştırma: npx tsx --test tests/asistan-ses-pel2.test.ts

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import { z } from "zod";

import { ALL_BRANCHES, type BranchRow, kumeKapsami } from "../src/lib/branches";
import type { Role } from "../src/lib/constants";
import { createLimiter } from "../src/server/auth/rate-limit";
import {
  asistanRoluIzinli,
  asistanSesAyariOf,
  asistanSesOrtamDurumu,
  denemeKapsamindaMi,
  VARSAYILAN_ASISTAN_SES_AYARI,
  type AsistanSesAyari,
} from "../src/server/asistan-ses/bayrak";
import { belirtecDogrula, belirtecUret } from "../src/server/asistan-ses/belirtec";
import { elevenLabsAraclari, type ElevenLabsAraci } from "../src/server/asistan-ses/elevenlabs";
import { aracIstegi, ARAC_SINIRI, paraKapisiHedefi, subeAdaylari, type AracDeps, type SesAraci, type SesKullanici } from "../src/server/asistan-ses/kapi";
import type { OturumKaydiGirdisi } from "../src/server/asistan-ses/kayit";
import {
  ajanOzeti,
  ARAC_GIZLI_ADI,
  HATA_ILETISI_EN_UZUN,
  hataIletisi,
  farklar,
  kur,
  TELEFON_AJANI,
  TelefonAjaniHatasi,
  VARSAYILAN_AJAN_ADI,
  WEBHOOK_ADI,
  YazmaKapisi,
  type Json,
  type KurulumIstemcisi,
  type KurulumSecenekleri,
} from "../src/server/asistan-ses/kurulum";
import { istemciAracTanimlari } from "../src/server/asistan-ses/istemci-tanimi";
import { maliyetKarti } from "../src/server/asistan-ses/maliyet";
import { sdkIstemcisi } from "../scripts/elevenlabs-sdk-istemci";
import { GENEL_ISLETME_ADI, OTURUM_METINLERI, oturumIstegi, type OturumDeps, type OturumYaniti } from "../src/server/asistan-ses/oturum";
import { gorusmeKaydiOf, webhookIstegi, type GorusmeKaydi, type WebhookDeps } from "../src/server/asistan-ses/webhook";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = (p: string) => readFileSync(p, "utf8");

const ARAC_GIZLI = "arac-gizli-degeri-en-az-otuz-iki-karakter-uzun-1";
const OTURUM_ANAHTARI = "oturum-imza-anahtari-en-az-otuz-iki-karakter-uzun-2";
const API_ANAHTARI = "sk_sahte-elevenlabs-api-anahtari-SIZMAMALI";
const AJAN = "agent_panel_ornek_0001";
const WEBHOOK_GIZLI = "wsec_sahte-webhook-gizli-degeri-SIZMAMALI";
const ENV = {
  AGENT_TOOL_SECRET: ARAC_GIZLI,
  AGENT_SESSION_SECRET: OTURUM_ANAHTARI,
  ELEVENLABS_API_KEY: API_ANAHTARI,
  ELEVENLABS_PANEL_AGENT_ID: AJAN,
  ELEVENLABS_WEBHOOK_SECRET: WEBHOOK_GIZLI,
};
const NOW = Date.parse("2026-12-02T10:00:00Z");

const SUBELER: BranchRow[] = [
  { id: "dogu", name: "Doğu", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 1 } as BranchRow,
  { id: "bati", name: "Batı", kind: "fiziksel", posSource: "modpos", active: true, openedOn: null, sortOrder: 2 } as BranchRow,
  { id: "eski", name: "Eski Şube", kind: "fiziksel", posSource: "modpos", active: false, openedOn: null, sortOrder: 3 } as BranchRow,
];

const KISILER: Record<number, SesKullanici> = {
  1: { id: 1, name: "Yönetici Ayşe", role: "admin", active: true, sessionVersion: 3, branchId: null, branchActive: null, sinirli: false },
  2: { id: 2, name: "Müdür Ali", role: "manager", active: true, sessionVersion: 1, branchId: "bati", branchActive: true, sinirli: false },
  3: { id: 3, name: "Muhasebeci Can", role: "accountant", active: true, sessionVersion: 1, branchId: null, branchActive: null, sinirli: false },
  4: { id: 4, name: "Personel Efe", role: "staff", active: true, sessionVersion: 1, branchId: "dogu", branchActive: true, sinirli: false },
  5: { id: 5, name: "Pasif Yönetici", role: "admin", active: false, sessionVersion: 1, branchId: null, branchActive: null, sinirli: false },
  6: { id: 6, name: "Sınırlı Yönetici", role: "admin", active: true, sessionVersion: 1, branchId: null, branchActive: null, sinirli: true },
};

/** Deneme modu (varsayılan), deneme şubesi Doğu */
const DENEME: AsistanSesAyari = { ...VARSAYILAN_ASISTAN_SES_AYARI, enabled: true, denemeSubesi: "dogu" };
/** Deneme kapalı, yönetici ve müdür */
const ROLLU: AsistanSesAyari = { ...DENEME, deneme: false, roller: ["admin", "manager"] };

// ---------------------------------------------------------------- Ayar

test("ayar: PEL-1'in eski { enabled } kaydı okunur; eksik, bilinmeyen ve bozuk alan varsayılana düşer", () => {
  assert.deepEqual(VARSAYILAN_ASISTAN_SES_AYARI, { enabled: false, deneme: true, denemeSubesi: null, roller: ["admin"], gunlukSinir: 10, mikrofon: false, binKrediUsd: null, isletmeAdi: "" });
  assert.deepEqual(asistanSesAyariOf({ enabled: true }), { ...VARSAYILAN_ASISTAN_SES_AYARI, enabled: true });
  assert.deepEqual(asistanSesAyariOf(null), VARSAYILAN_ASISTAN_SES_AYARI);
  assert.deepEqual(asistanSesAyariOf("açık"), VARSAYILAN_ASISTAN_SES_AYARI);
  const bozuk = asistanSesAyariOf({
    enabled: 1,
    deneme: "hayır",
    denemeSubesi: "Doğu Şubesi!",
    roller: ["staff", "root", "manager"],
    gunlukSinir: 1000,
    mikrofon: "evet",
    binKrediUsd: -1,
    isletmeAdi: "x".repeat(200),
    bilinmeyen: true,
  });
  assert.deepEqual(bozuk, { ...VARSAYILAN_ASISTAN_SES_AYARI, roller: ["manager"] }, "personel ve tanınmayan rol düşer; bilinmeyen alan alınmaz");
  assert.deepEqual(asistanSesAyariOf({ roller: ["staff"] }).roller, ["admin"], "yalnız personel seçilmişse varsayılan");
  // Kayıtlı ayarda kalan muhasebeci (rol 4 Aralık 2026'da kaldırıldı) okunurken düşer
  assert.deepEqual(asistanSesAyariOf({ enabled: true, deneme: false, denemeSubesi: "dogu", roller: ["admin", "accountant"], gunlukSinir: 25, mikrofon: true, binKrediUsd: 0.22, isletmeAdi: "  Örnek   Kafe " }), {
    enabled: true,
    deneme: false,
    denemeSubesi: "dogu",
    roller: ["admin"],
    gunlukSinir: 25,
    mikrofon: true,
    binKrediUsd: 0.22,
    isletmeAdi: "Örnek Kafe",
  });
});

test("ayar: rol izni ve deneme kapsamı (oturum ucu ve kapı aynı kural); personel hiçbir koşulda", () => {
  for (const rol of ["admin", "manager", "accountant", "staff"] as Role[]) {
    assert.equal(asistanRoluIzinli(DENEME, rol), rol === "admin", `deneme ${rol}`);
    assert.equal(asistanRoluIzinli(ROLLU, rol), rol === "admin" || rol === "manager", `rollü ${rol}`);
    assert.equal(asistanRoluIzinli({ ...ROLLU, roller: ["admin", "manager", "accountant" as "admin", "staff" as "admin"] }, rol), rol === "admin" || rol === "manager", `personel ya da kaldırılan muhasebeci listeye girse de ${rol}`);
  }
  assert.equal(asistanRoluIzinli(DENEME, null), false);
  assert.equal(denemeKapsamindaMi(DENEME, ["dogu"]), true);
  assert.equal(denemeKapsamindaMi(DENEME, "hepsi"), false);
  assert.equal(denemeKapsamindaMi(DENEME, ["bati"]), false);
  assert.equal(denemeKapsamindaMi(DENEME, ["dogu", "bati"]), false);
  assert.equal(denemeKapsamindaMi(DENEME, []), false);
  assert.equal(denemeKapsamindaMi({ ...DENEME, denemeSubesi: null }, ["dogu"]), false);
  assert.equal(denemeKapsamindaMi(ROLLU, "hepsi"), true);
  assert.deepEqual(asistanSesOrtamDurumu({}), { apiAnahtari: false, ajanKimligi: false, webhookGizlisi: false, aracGizlisi: false, oturumAnahtari: false });
  assert.deepEqual(asistanSesOrtamDurumu(ENV), { apiAnahtari: true, ajanKimligi: true, webhookGizlisi: true, aracGizlisi: true, oturumAnahtari: true });
});

test("maliyet kartı: oranla, ElevenLabs'in bildirdiği USD ile ya da yalnız kredi ('oran girin'); 100 USD eşiğinde uyarı", () => {
  const ay = { gorusme: 12, kredi: 400_000, usd: 30, usdsuz: 0 };
  assert.deepEqual(maliyetKarti(ay, 0.22), { satir: "12 görüşme · 400.000 kredi", usd: 88, kaynak: "oran", uyari: false, oranGerekli: false });
  assert.equal(maliyetKarti({ ...ay, kredi: 460_000 }, 0.22).uyari, true);
  assert.deepEqual(maliyetKarti(ay, null), { satir: "12 görüşme · 400.000 kredi", usd: 30, kaynak: "elevenlabs", uyari: false, oranGerekli: false });
  assert.deepEqual(maliyetKarti({ ...ay, usdsuz: 2 }, null), { satir: "12 görüşme · 400.000 kredi", usd: null, kaynak: null, uyari: false, oranGerekli: true });
  assert.equal(maliyetKarti({ ...ay, usd: 120 }, null).uyari, true);
  assert.equal(maliyetKarti({ gorusme: 0, kredi: 0, usd: 0, usdsuz: 0 }, null).oranGerekli, true);
});

// ---------------------------------------------------------------- Oturum ucu

interface OturumDunyasi {
  deps: OturumDeps;
  kayitlar: OturumKaydiGirdisi[];
  signedUrlCagrisi: number;
  uyarilar: string[];
}

function oturumDunyasi(over: Partial<OturumDeps> = {}, kim: number | null = 1, ayar: AsistanSesAyari = DENEME): OturumDunyasi {
  const w: OturumDunyasi = { kayitlar: [], signedUrlCagrisi: 0, uyarilar: [], deps: undefined as unknown as OturumDeps };
  w.deps = {
    env: ENV,
    ayar: async () => ayar,
    sameOrigin: () => true,
    oturum: async () => (kim === null ? null : { id: kim }),
    kullanici: async (id) => KISILER[id] ?? null,
    subeler: async () => SUBELER,
    bugunkuSayi: async () => w.kayitlar.length,
    kaydet: async (g, sinir) => {
      if (w.kayitlar.length >= sinir) return { ok: false };
      w.kayitlar.push(g);
      return { ok: true, id: w.kayitlar.length };
    },
    signedUrl: async (id) => {
      w.signedUrlCagrisi++;
      return `wss://api.elevenlabs.io/v1/convai/conversation?agent_id=${id}&conversation_signature=imza`;
    },
    now: () => NOW,
    sinir: createLimiter({ limit: 50, windowMs: 60_000 }),
    uyar: (neden) => w.uyarilar.push(neden),
    ...over,
  };
  return w;
}

const oturumIstek = (govde: unknown = {}) =>
  new Request("https://panel.ornek.test/api/asistan-ses/oturum", { method: "POST", headers: { "content-type": "application/json", origin: "https://panel.ornek.test", host: "panel.ornek.test" }, body: JSON.stringify(govde) });

async function hataMetni(res: Response, status: number, metin?: string) {
  assert.equal(res.status, status);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const body = (await res.json()) as { hata?: string };
  if (metin !== undefined) assert.equal(body.hata, metin);
  return body;
}

test("oturum ucu: kapalıyken (ayar, ortam, ajan kimliği) 404 ve hiçbir iş yok", async () => {
  const durumlar: [Partial<OturumDeps>, AsistanSesAyari][] = [
    [{}, { ...DENEME, enabled: false }],
    [{ env: { ...ENV, ELEVENLABS_PANEL_AGENT_ID: undefined } }, DENEME],
    [{ env: { ...ENV, ELEVENLABS_PANEL_AGENT_ID: "  " } }, DENEME],
    [{ env: { ...ENV, ELEVENLABS_API_KEY: undefined } }, DENEME],
    [{ env: { ...ENV, AGENT_SESSION_SECRET: "kisa" } }, DENEME],
    [{ ayar: async () => Promise.reject(new Error("db")) }, DENEME],
  ];
  for (const [over, ayar] of durumlar) {
    let okundu = 0;
    const w = oturumDunyasi({ ...over, oturum: async () => (okundu++, { id: 1 }) }, 1, ayar);
    const res = await oturumIstegi(oturumIstek(), w.deps);
    assert.equal(res.status, 404);
    assert.equal(okundu, 0, "oturum okunmaz");
    assert.equal(w.signedUrlCagrisi, 0);
    assert.equal(w.kayitlar.length, 0);
  }
});

test("oturum ucu: başka köken 403, panel oturumu yok 401, pasif kişi 403", async () => {
  await hataMetni(await oturumIstegi(oturumIstek(), oturumDunyasi({ sameOrigin: () => false }).deps), 403, OTURUM_METINLERI.koken);
  await hataMetni(await oturumIstegi(oturumIstek(), oturumDunyasi({}, null).deps), 401, OTURUM_METINLERI.oturumYok);
  await hataMetni(await oturumIstegi(oturumIstek(), oturumDunyasi({}, 5).deps), 403, OTURUM_METINLERI.kullanici);
  await hataMetni(await oturumIstegi(oturumIstek(), oturumDunyasi({}, 99).deps), 403, OTURUM_METINLERI.kullanici);
});

test("oturum ucu: kişi yeniden okunurken şubelerle sınırlanmışsa 403; belirteç, kayıt ve ElevenLabs adresi yok", async () => {
  for (const ayar of [DENEME, ROLLU]) {
    // Oturum okunduğunda sınırsızdı (`oturum` kişiyi verdi), hemen ardından sınırlandı
    const w = oturumDunyasi({}, 6, ayar);
    await hataMetni(await oturumIstegi(oturumIstek(), w.deps), 403, OTURUM_METINLERI.kullanici);
    assert.equal(w.signedUrlCagrisi + w.kayitlar.length, 0);
  }
});

test("oturum ucu: personel hiçbir koşulda oturum alamaz (deneme açık ya da kapalı, listede olsa bile)", async () => {
  const ayarlar: AsistanSesAyari[] = [DENEME, ROLLU, { ...ROLLU, roller: ["admin", "manager", "staff" as "admin"] }];
  for (const ayar of ayarlar) {
    const w = oturumDunyasi({}, 4, ayar);
    await hataMetni(await oturumIstegi(oturumIstek(), w.deps), 403, OTURUM_METINLERI.personel);
    assert.equal(w.signedUrlCagrisi, 0);
    assert.equal(w.kayitlar.length, 0);
  }
});

test("oturum ucu: deneme modunda müdür ve muhasebeci 403; deneme şubesi seçilmemiş ya da kapalıysa açık Türkçe hata", async () => {
  for (const kim of [2, 3]) {
    const w = oturumDunyasi({}, kim, DENEME);
    await hataMetni(await oturumIstegi(oturumIstek(), w.deps), 403, OTURUM_METINLERI.deneme);
    assert.equal(w.signedUrlCagrisi, 0);
  }
  const secilmemis = oturumDunyasi({}, 1, { ...DENEME, denemeSubesi: null });
  await hataMetni(await oturumIstegi(oturumIstek(), secilmemis.deps), 409, OTURUM_METINLERI.denemeSubesiYok);
  assert.match(OTURUM_METINLERI.denemeSubesiYok, /Deneme şubesi seçilmemiş/);
  await hataMetni(await oturumIstegi(oturumIstek(), oturumDunyasi({}, 1, { ...DENEME, denemeSubesi: "eski" }).deps), 409, OTURUM_METINLERI.denemeSubesiKapali);
  await hataMetni(await oturumIstegi(oturumIstek(), oturumDunyasi({}, 1, { ...DENEME, denemeSubesi: "yok-boyle" }).deps), 409, OTURUM_METINLERI.denemeSubesiKapali);
  assert.equal(secilmemis.signedUrlCagrisi + secilmemis.kayitlar.length, 0);
});

test("oturum ucu: yönetici deneme modunda yalnız deneme şubesinin kapsamını alır; yanıt, belirteç, dinamik değişkenler ve kayıt", async () => {
  const w = oturumDunyasi({}, 1, { ...DENEME, isletmeAdi: "Örnek Kafe" });
  const res = await oturumIstegi(oturumIstek(), w.deps);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const b = (await res.json()) as OturumYaniti;
  assert.match(b.signedUrl, /^wss:\/\//);
  const yuk = belirtecDogrula(b.belirtec, OTURUM_ANAHTARI, NOW);
  assert.ok(yuk, "belirteç doğrulanmalı");
  assert.deepEqual(yuk.kapsam, ["dogu"], "yalnız deneme şubesi");
  assert.equal(yuk.uid, 1);
  assert.equal(yuk.sv, 3, "oturum sürümü veritabanından");
  assert.equal(b.kanal, "yazili");
  assert.equal(b.kullaniciAdi, "Yönetici Ayşe");
  assert.equal(b.isletmeAdi, "Örnek Kafe");
  assert.equal(b.enCokSureSn, 600);
  assert.equal(b.bitis, new Date(NOW + 2 * 60 * 60 * 1000).toISOString());
  assert.deepEqual(b.dinamikDegiskenler, { secret__oturum: b.belirtec, kullanici_adi: "Yönetici Ayşe", isletme: "Örnek Kafe", oturum_kimligi: b.oturumKimligi });
  assert.match(b.oturumKimligi, /^[A-Za-z0-9_-]{24}$/);
  assert.equal(b.belirtec.includes(b.oturumKimligi), false, "oturum kimliği belirteçten türemez");
  // Kayıt: kişi, rol, kanal, kapsam, oturum kimliği; belirteç saklanmaz
  assert.equal(w.kayitlar.length, 1);
  assert.deepEqual(w.kayitlar[0], { kimlik: b.oturumKimligi, userId: 1, userName: "Yönetici Ayşe", rol: "admin", kanal: "yazili", kapsam: ["dogu"] });
  assert.equal(JSON.stringify(w.kayitlar).includes(b.belirtec), false);
  // İşletme adı ayarda yoksa genel ifade (koda gömülü ad yok)
  const genel = (await (await oturumIstegi(oturumIstek(), oturumDunyasi({}, 1, DENEME).deps)).json()) as OturumYaniti;
  assert.equal(genel.isletmeAdi, GENEL_ISLETME_ADI);
});

test("oturum ucu: deneme kapalıyken ayardaki roller; müdür kendi şubesi, yönetici bütün şubeler, listede olmayan rol 403", async () => {
  const mudur = (await (await oturumIstegi(oturumIstek(), oturumDunyasi({}, 2, ROLLU).deps)).json()) as OturumYaniti;
  assert.deepEqual(belirtecDogrula(mudur.belirtec, OTURUM_ANAHTARI, NOW)?.kapsam, ["bati"]);
  const yonetici = (await (await oturumIstegi(oturumIstek(), oturumDunyasi({}, 1, ROLLU).deps)).json()) as OturumYaniti;
  assert.equal(belirtecDogrula(yonetici.belirtec, OTURUM_ANAHTARI, NOW)?.kapsam, "hepsi");
  await hataMetni(await oturumIstegi(oturumIstek(), oturumDunyasi({}, 3, ROLLU).deps), 403, OTURUM_METINLERI.rol);
  // Kaldırılan rol (muhasebeci): ayarda kalmış olsa bile oturum yok
  await hataMetni(await oturumIstegi(oturumIstek(), oturumDunyasi({}, 3, { ...ROLLU, roller: ["accountant" as "admin"] }).deps), 403, OTURUM_METINLERI.rol);
});

test("oturum ucu: kişi başı günlük görüşme sınırı (veritabanından sayılır; ön sayım ve tek işlemdeki yazma)", async () => {
  const w = oturumDunyasi({}, 1, { ...DENEME, gunlukSinir: 2 });
  assert.equal((await oturumIstegi(oturumIstek(), w.deps)).status, 200);
  assert.equal((await oturumIstegi(oturumIstek(), w.deps)).status, 200);
  await hataMetni(await oturumIstegi(oturumIstek(), w.deps), 429, OTURUM_METINLERI.gunlukSinir(2));
  assert.equal(w.signedUrlCagrisi, 2, "sınır doluyken ses hizmetine istek gitmez");
  // Ön sayım geçip yazma sırasında dolarsa (aynı anda iki istek) yine 429 ve belirteç yok
  const yaris = oturumDunyasi({ bugunkuSayi: async () => 0, kaydet: async () => ({ ok: false }) }, 1, DENEME);
  const body = await hataMetni(await oturumIstegi(oturumIstek(), yaris.deps), 429, OTURUM_METINLERI.gunlukSinir(10));
  assert.equal("belirtec" in body, false);
});

test("oturum ucu: mikrofon kapalıyken yalnız yazılı; açıkken istenen kanal; bozuk gövde 400", async () => {
  const kanal = async (ayar: AsistanSesAyari, govde: unknown) => ((await (await oturumIstegi(oturumIstek(govde), oturumDunyasi({}, 1, ayar).deps)).json()) as OturumYaniti).kanal;
  assert.equal(await kanal(DENEME, { kanal: "sesli" }), "yazili");
  assert.equal(await kanal({ ...DENEME, mikrofon: true }, { kanal: "sesli" }), "sesli");
  assert.equal(await kanal({ ...DENEME, mikrofon: true }, {}), "yazili");
  const w = oturumDunyasi({}, 1, { ...DENEME, mikrofon: true });
  const b = (await (await oturumIstegi(oturumIstek({ kanal: "sesli" }), w.deps)).json()) as OturumYaniti;
  assert.equal(belirtecDogrula(b.belirtec, OTURUM_ANAHTARI, NOW)?.kanal, "sesli");
  assert.equal(w.kayitlar[0].kanal, "sesli");
  await hataMetni(await oturumIstegi(oturumIstek({ kanal: "video" }), oturumDunyasi().deps), 400);
  await hataMetni(await oturumIstegi(oturumIstek([1]), oturumDunyasi().deps), 400);
});

test("oturum ucu: ElevenLabs hatası anlaşılır Türkçe metin (502); anahtar ve hizmetin yanıtı sızmaz, kayıt yazılmaz", async () => {
  const yakalanan: string[] = [];
  const orijinal = console.error;
  console.error = (...a: unknown[]) => void yakalanan.push(a.map(String).join(" "));
  try {
    for (const signedUrl of [
      async () => Promise.reject(Object.assign(new Error(`401 invalid api key ${API_ANAHTARI}`), { statusCode: 401 })),
      async () => "https://kotu.ornek/adres",
    ]) {
      const w = oturumDunyasi({ signedUrl });
      const res = await oturumIstegi(oturumIstek(), w.deps);
      const text = await res.text();
      assert.equal(res.status, 502);
      assert.deepEqual(JSON.parse(text), { hata: OTURUM_METINLERI.elevenlabs });
      assert.equal(text.includes(API_ANAHTARI), false);
      assert.equal(w.kayitlar.length, 0);
    }
  } finally {
    console.error = orijinal;
  }
  assert.ok(yakalanan.length >= 2, "günlüğe kısa satır");
  for (const l of yakalanan) assert.equal(l.includes(API_ANAHTARI) || l.includes("invalid api key"), false, "günlükte anahtar ve hizmetin metni yok");
});

test("oturum ucu: kişi başı hız sınırı 429", async () => {
  const w = oturumDunyasi({ sinir: createLimiter({ limit: 2, windowMs: 60_000 }) }, 1, { ...DENEME, gunlukSinir: 50 });
  assert.equal((await oturumIstegi(oturumIstek(), w.deps)).status, 200);
  assert.equal((await oturumIstegi(oturumIstek(), w.deps)).status, 200);
  await hataMetni(await oturumIstegi(oturumIstek(), w.deps), 429, OTURUM_METINLERI.hiz);
});

// ---------------------------------------------------------------- Araç kapısının ikinci kilidi

const ARAC: SesAraci = { name: "ara", kapsam: "isletme", title: "Ara", description: "x", inputSchema: z.object({ metin: z.string() }).strict(), run: async () => ({}) };
const VARDIYA: SesAraci = { name: "vardiya", kapsam: "sube", title: "Vardiya", description: "x", inputSchema: z.object({}).strict(), run: async () => ({}) };

function kapiDunyasi(ayar: AsistanSesAyari): { deps: AracDeps; calisan: number; uyarilar: string[] } {
  const w = { calisan: 0, uyarilar: [] as string[], deps: undefined as unknown as AracDeps };
  w.deps = {
    env: ENV,
    ayar: async () => ayar,
    kullanici: async (id) => KISILER[id] ?? null,
    subeler: async () => SUBELER,
    araclar: () => [ARAC, VARDIYA],
    calistir: async () => {
      w.calisan++;
      return { tamam: 1 };
    },
    gunluk: async () => {},
    base: () => "https://panel.ornek.test",
    now: () => NOW,
    sinir: createLimiter(ARAC_SINIRI),
    hataSiniri: createLimiter({ limit: 50, windowMs: 600_000 }),
    uyar: (neden) => w.uyarilar.push(neden),
  };
  return w;
}

const aracIstek = (uid: number, kapsam: "hepsi" | string[], govde: unknown = { metin: "süt" }) =>
  new Request("https://panel.ornek.test/api/asistan-ses/arac/x", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-agent-secret": ARAC_GIZLI,
      "x-asistan-oturum": belirtecUret({ uid, rol: KISILER[uid].role, sv: KISILER[uid].sessionVersion, kapsam, kanal: "yazili" }, OTURUM_ANAHTARI, NOW),
    },
    body: JSON.stringify(govde),
  });

test("kapı ikinci kilidi: deneme modunda araç çağrısında da yalnız yönetici ve yalnız deneme şubesinin kapsamı; ayar değişince eski belirteç genişlemez", async () => {
  // Deneme: yönetici, deneme şubesi kapsamıyla 200
  let w = kapiDunyasi(DENEME);
  assert.equal((await aracIstegi(aracIstek(1, ["dogu"]), "ara", w.deps)).status, 200);
  // Deneme kapalıyken alınmış "hepsi" belirteci, deneme açılınca 403
  w = kapiDunyasi(DENEME);
  assert.equal((await aracIstegi(aracIstek(1, "hepsi"), "ara", w.deps)).status, 403);
  assert.deepEqual(w.uyarilar, ["deneme-kapsam"]);
  // Deneme şubesi değişti: eski şubenin belirteci 403
  w = kapiDunyasi({ ...DENEME, denemeSubesi: "bati" });
  assert.equal((await aracIstegi(aracIstek(1, ["dogu"]), "ara", w.deps)).status, 403);
  // Deneme şubesi kaldırıldı: hiçbir belirteç geçmez
  w = kapiDunyasi({ ...DENEME, denemeSubesi: null });
  assert.equal((await aracIstegi(aracIstek(1, ["dogu"]), "ara", w.deps)).status, 403);
  // Deneme modunda müdür (deneme kapalıyken alınmış belirteçle) 403
  w = kapiDunyasi(DENEME);
  assert.equal((await aracIstegi(aracIstek(2, ["bati"], {}), "vardiya", w.deps)).status, 403, "müdür");
  assert.deepEqual(w.uyarilar, ["ayar-rol"]);
  // Kaldırılan rol (muhasebeci, 4 Aralık 2026): belirteci hiç üretilemez
  assert.throws(() => aracIstek(3, "hepsi"), /Belirteç yükü geçersiz/);
  // Deneme kapalı ve rol listede: aynı müdür belirteci 200
  w = kapiDunyasi(ROLLU);
  assert.equal((await aracIstegi(aracIstek(2, ["bati"], {}), "vardiya", w.deps)).status, 200, "müdür rollü");
  // Deneme kapalı: rol listeden çıkınca eski belirteç 403; listedeyse 200
  w = kapiDunyasi({ ...ROLLU, roller: ["admin"] });
  assert.equal((await aracIstegi(aracIstek(2, ["bati"], {}), "vardiya", w.deps)).status, 403);
  w = kapiDunyasi({ ...ROLLU, roller: ["admin", "manager"] });
  assert.equal((await aracIstegi(aracIstek(2, ["bati"], {}), "vardiya", w.deps)).status, 200);
  assert.equal(w.calisan, 1);
  const kapi = read("src/server/asistan-ses/kapi.ts");
  assert.match(kapi, /asistanRoluIzinli\(ayar, k\.role\)/);
  assert.match(kapi, /denemeKapsamindaMi\(ayar, yuk\.kapsam\)/);
});

// ---------------------------------------------------------------- Webhook

const sdk = new ElevenLabsClient({ apiKey: "dogrulama-icin-anahtar-gerekmez" });
const gercekDogrula: WebhookDeps["dogrula"] = (ham, imza, gizli) => sdk.webhooks.constructEvent(ham, imza, gizli);

function imzala(govde: string, gizli = WEBHOOK_GIZLI, zaman = Math.floor(Date.now() / 1000)): string {
  return `t=${zaman},v0=${createHmac("sha256", gizli).update(`${zaman}.${govde}`).digest("hex")}`;
}

const OTURUM_KIMLIGI = "OturumKimligi_0123456789ab";

/** ElevenLabs'in belgelerindeki post_call_transcription örneğinin biçimi (alanlar snake_case) */
function ornekOlay(over: Json = {}): Json {
  return {
    type: "post_call_transcription",
    event_timestamp: 1764669600,
    data: {
      agent_id: AJAN,
      conversation_id: "conv_01abc",
      status: "done",
      transcript: [
        { role: "agent", message: "Merhaba, nasıl yardımcı olabilirim?", time_in_call_secs: 0 },
        { role: "user", message: "Dünkü gün sonu nasıldı? secret__oturum", time_in_call_secs: 3 },
        {
          role: "agent",
          message: null,
          tool_calls: [{ tool_name: "gun_sonu", request_id: "r1", params_as_json: "{\"gun\":\"2026-12-01\"}", tool_has_been_called: true }],
          tool_results: [{ tool_name: "gun_sonu", result_value: "{\"zToplam\":12450.5}" }],
          time_in_call_secs: 4,
        },
        { role: "agent", message: "Dün Z toplamı 12.450,50 ₺, kasa tuttu.", time_in_call_secs: 6 },
      ],
      metadata: { start_time_unix_secs: 1764669000, call_duration_secs: 72, cost: 512, charging: { llm_charge: 40, llm_price: 0.01, platform_price: 0.05 }, text_only: true },
      analysis: { transcript_summary: "Kişi dünkü gün sonunu sordu." },
      conversation_initiation_client_data: {
        dynamic_variables: { secret__oturum: "GIZLI-BELIRTEC-DEGERI", kullanici_adi: "Yönetici Ayşe", isletme: "Örnek Kafe", oturum_kimligi: OTURUM_KIMLIGI, system__caller_id: "+905550000000" },
      },
      ...over,
    },
  };
}

function webhookDunyasi(over: Partial<WebhookDeps> = {}) {
  const w = { kayitlar: [] as GorusmeKaydi[], idler: new Set<string>(), uyarilar: [] as string[], deps: undefined as unknown as WebhookDeps };
  w.deps = {
    env: ENV,
    ayar: async () => DENEME,
    dogrula: gercekDogrula,
    oturumBul: async (kimlik) => (kimlik === OTURUM_KIMLIGI ? { id: 7, userId: 1, userName: "Yönetici Ayşe", rol: "admin", kanal: "sesli" } : null),
    kaydet: async (k) => {
      if (w.idler.has(k.conversationId)) return "vardi";
      w.idler.add(k.conversationId);
      w.kayitlar.push(k);
      return "yeni";
    },
    uyar: (neden) => w.uyarilar.push(neden),
    ...over,
  };
  return w;
}

const webhookIstek = (govde: string, imza: string | null) =>
  new Request("https://panel.ornek.test/api/asistan-ses/webhook", { method: "POST", headers: { "content-type": "application/json", ...(imza ? { "elevenlabs-signature": imza } : {}) }, body: govde });

test("webhook: gizli değer ya da ajan kimliği yoksa 404; imzasız, sahte ya da eski zaman damgalı 401 (SDK constructEvent)", async () => {
  const govde = JSON.stringify(ornekOlay());
  for (const env of [{ ...ENV, ELEVENLABS_WEBHOOK_SECRET: undefined }, { ...ENV, ELEVENLABS_WEBHOOK_SECRET: " " }, { ...ENV, ELEVENLABS_PANEL_AGENT_ID: undefined }]) {
    const w = webhookDunyasi({ env });
    assert.equal((await webhookIstegi(webhookIstek(govde, imzala(govde)), w.deps)).status, 404);
    assert.equal(w.kayitlar.length, 0);
  }
  const w = webhookDunyasi();
  assert.equal((await webhookIstegi(webhookIstek(govde, null), w.deps)).status, 401);
  assert.equal((await webhookIstegi(webhookIstek(govde, imzala(govde, "baska-gizli-deger")), w.deps)).status, 401, "başka gizli değerle imza");
  assert.equal((await webhookIstegi(webhookIstek(govde, "t=1,v0=abc"), w.deps)).status, 401, "bozuk imza");
  assert.equal((await webhookIstegi(webhookIstek(govde, "v0=abc"), w.deps)).status, 401, "zaman damgasız");
  assert.equal((await webhookIstegi(webhookIstek(`${govde} `, imzala(govde)), w.deps)).status, 401, "gövde değişti");
  const eski = Math.floor(Date.now() / 1000) - 31 * 60;
  assert.equal((await webhookIstegi(webhookIstek(govde, imzala(govde, WEBHOOK_GIZLI, eski)), w.deps)).status, 401, "31 dakikalık zaman damgası");
  assert.equal(w.kayitlar.length, 0);
});

test("webhook: Ayarlar'da asistan kapalıyken, ortamın geri kalanı eksikken ya da ayar okunamazken 404; geçerli imzalı döküm saklanmaz", async () => {
  const govde = JSON.stringify(ornekOlay());
  const orijinal = console.error;
  console.error = () => {};
  try {
    for (const over of [
      { ayar: async () => ({ ...DENEME, enabled: false }) },
      { ayar: async () => asistanSesAyariOf({ enabled: false }) },
      { ayar: async () => asistanSesAyariOf(undefined) },
      { ayar: async () => Promise.reject(new Error("db")) },
      { env: { ...ENV, ELEVENLABS_API_KEY: undefined } },
      { env: { ...ENV, AGENT_TOOL_SECRET: undefined } },
      { env: { ...ENV, AGENT_SESSION_SECRET: "kisa" } },
    ] as Partial<WebhookDeps>[]) {
      let cagri = 0;
      const w = webhookDunyasi({ ...over, oturumBul: async () => (cagri++, null) });
      const res = await webhookIstegi(webhookIstek(govde, imzala(govde)), w.deps);
      assert.equal(res.status, 404, JSON.stringify(over.env ?? "ayar"));
      assert.equal(w.kayitlar.length, 0);
      assert.equal(cagri, 0);
    }
  } finally {
    console.error = orijinal;
  }
  // Aynı olay asistan açıkken saklanır (eski { enabled: true } kaydı da açar)
  const w = webhookDunyasi({ ayar: async () => asistanSesAyariOf({ enabled: true }) });
  assert.equal((await webhookIstegi(webhookIstek(govde, imzala(govde)), w.deps)).status, 200);
  assert.equal(w.kayitlar.length, 1);
});

test("webhook: olağan bitiş nedeni (termination_reason) hata sayılmaz; failed durumunda bitiş nedeni hata olur", () => {
  for (const neden of ["Client disconnected: 1000", "end_call tool was called."]) {
    const k = gorusmeKaydiOf({ conversation_id: "c1", status: "done", transcript: [], metadata: { termination_reason: neden } });
    assert.equal(k.hata, null, neden);
    assert.equal(k.durum, "done");
    assert.equal(JSON.stringify(k).includes(neden), false, "olağan bitiş nedeni saklanmaz");
  }
  assert.equal(gorusmeKaydiOf({ conversation_id: "c2", status: "failed", metadata: { termination_reason: "LLM zaman aşımı" } }).hata, "LLM zaman aşımı");
  assert.equal(gorusmeKaydiOf({ conversation_id: "c3", status: "failed", metadata: {} }).hata, "hata");
  assert.equal(gorusmeKaydiOf({ conversation_id: "c4", status: "done", metadata: { error: { code: 1011, reason: "x" }, termination_reason: "y" } }).hata, "1011 x");
  // Görüşmeler sayfasının rozeti yalnız hata ya da failed'da kırmızı
  const sayfa = turkceKaynak("src/app/panel/ayarlar/asistan-gorusmeleri/page.tsx");
  assert.match(sayfa, /if \(hata \|\| durum === "failed"\) return <Badge tone="red">Hata<\/Badge>;/);
});

test("webhook: gerçek örnek bir kez saklanır (conversation_id ile tekilleşir); kişi oturum kaydından, döküm yalnız rol + metin + araç adı", async () => {
  const govde = JSON.stringify(ornekOlay());
  const w = webhookDunyasi();
  const res = await webhookIstegi(webhookIstek(govde, imzala(govde)), w.deps);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { tamam: true, islendi: true, yeni: true });
  const ikinci = await webhookIstegi(webhookIstek(govde, imzala(govde)), w.deps);
  assert.deepEqual(await ikinci.json(), { tamam: true, islendi: true, yeni: false });
  assert.equal(w.kayitlar.length, 1);
  const k = w.kayitlar[0];
  assert.deepEqual(
    { ...k, baslangic: k.baslangic?.toISOString() },
    {
      conversationId: "conv_01abc",
      oturumId: 7,
      userId: 1,
      userName: "Yönetici Ayşe",
      rol: "admin",
      kanal: "sesli",
      baslangic: new Date(1764669000 * 1000).toISOString(),
      sureSn: 72,
      aracSayisi: 1,
      aracAdlari: ["gun_sonu"],
      kredi: 512,
      llmKredi: 40,
      usd: 0.060000000000000005,
      durum: "done",
      hata: null,
      dokum: [
        { rol: "asistan", metin: "Merhaba, nasıl yardımcı olabilirim?" },
        { rol: "kullanici", metin: "Dünkü gün sonu nasıldı? [gizli]" },
        { rol: "asistan", metin: "", araclar: ["gun_sonu"] },
        { rol: "asistan", metin: "Dün Z toplamı 12.450,50 ₺, kasa tuttu." },
      ],
    },
  );
  // Dinamik değişkenler, secret__ önekliler, başlatma verisi, araç sonucu ve analiz saklanmaz
  const json = JSON.stringify(w.kayitlar);
  for (const yasak of ["GIZLI-BELIRTEC-DEGERI", "secret__", OTURUM_KIMLIGI, "Örnek Kafe", "+905550000000", "conversation_initiation", "dynamic_variables", "result_value", "zToplam", "transcript_summary", "params_as_json"]) {
    assert.equal(json.includes(yasak), false, yasak);
  }
});

test("webhook: başka ajanın (telefon ajanı) olayı ve ses olayı 200 ile yok sayılır, saklanmaz; oturumu bilinmeyen görüşme kişisiz saklanır", async () => {
  for (const olay of [ornekOlay({ agent_id: TELEFON_AJANI }), ornekOlay({ agent_id: "agent_baska" }), { ...ornekOlay(), type: "post_call_audio" }, { ...ornekOlay(), type: "call_initiation_failure" }]) {
    const govde = JSON.stringify(olay);
    const w = webhookDunyasi();
    const res = await webhookIstegi(webhookIstek(govde, imzala(govde)), w.deps);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { tamam: true, islendi: false });
    assert.equal(w.kayitlar.length, 0);
  }
  const govde = JSON.stringify(ornekOlay({ conversation_initiation_client_data: { dynamic_variables: { oturum_kimligi: "BaskaBirOturumKimligi_00" } } }));
  const w = webhookDunyasi();
  assert.equal((await webhookIstegi(webhookIstek(govde, imzala(govde)), w.deps)).status, 200);
  assert.equal(w.kayitlar[0].userId, null);
  assert.equal(w.kayitlar[0].kanal, "yazili", "oturum yoksa ElevenLabs'in text_only bilgisi");
  // Kayıt yazılamazsa 500 (ElevenLabs yeniden dener; tekilleşme ikinci yazmayı engeller)
  const bozuk = webhookDunyasi({ kaydet: async () => Promise.reject(new Error("db")) });
  const orijinal = console.error;
  console.error = () => {};
  try {
    assert.equal((await webhookIstegi(webhookIstek(govde, imzala(govde)), bozuk.deps)).status, 500);
  } finally {
    console.error = orijinal;
  }
});

test("webhook: gorusmeKaydiOf hata ve eksik alanlarda güvenli; belirtece benzeyen dize maskelenir", () => {
  const k = gorusmeKaydiOf({
    conversation_id: "c1",
    status: "failed",
    transcript: [{ role: "user", message: `kod ${"A".repeat(50)}.${"b".repeat(43)}` }, { role: "system", message: "x" }, "bozuk", { role: "agent", tool_calls: [{ tool_name: "kötü ad!" }] }],
    metadata: { error: { code: 1011, reason: "llm hata" }, cost_fiat: 0.4 },
  });
  assert.equal(k.dokum[0].metin, "kod [gizli]");
  assert.equal(k.dokum.length, 1, "sistem satırı, bozuk satır ve adsız araç satırı alınmaz");
  assert.equal(k.aracSayisi, 1);
  assert.deepEqual(k.aracAdlari, []);
  assert.equal(k.hata, "1011 llm hata");
  assert.equal(k.usd, 0.4);
  assert.equal(k.kredi, null);
  assert.equal(k.baslangic, null);
});

// ---------------------------------------------------------------- Kurulum betiği (sahte ElevenLabs)

interface SahteAjan extends Json {
  agentId: string;
  name: string;
}

/** Bellekteki ElevenLabs: telefon ajanı ve kendi aracı hazır; her yazma sayılır */
class SahteElevenLabs implements KurulumIstemcisi {
  ajanlar = new Map<string, SahteAjan>();
  araclar = new Map<string, { id: string; toolConfig: Json; ajanlar: string[] }>();
  gizliler = new Map<string, { secretId: string; name: string; deger: string }>();
  webhooklarListesi: { webhookId: string; name: string; webhookUrl: string }[] = [];
  yazmaSayisi = 0;
  yazilanAjanlar: string[] = [];
  webhookIzniYok = false;
  sayac = 0;

  constructor() {
    this.ajanlar.set(TELEFON_AJANI, {
      agentId: TELEFON_AJANI,
      name: "Telefon",
      conversationConfig: { agent: { language: "tr", prompt: { prompt: "müşteri ajanı", toolIds: ["tool_tel"] } } },
      platformSettings: { workspaceOverrides: { webhooks: { postCallWebhookId: "wh_tel" } } },
      metadata: { createdAtUnixSecs: 1, updatedAtUnixSecs: 2 },
    });
    this.araclar.set("tool_tel", { id: "tool_tel", toolConfig: { type: "webhook", name: "siparis", description: "telefon" }, ajanlar: [TELEFON_AJANI] });
  }

  private yeniKimlik(on: string) {
    return `${on}_${++this.sayac}`;
  }

  /** Sunucunun yaptığı gibi: varsayılanlar eklenir (alt küme karşılaştırması bunları yok saymalı) */
  private sunucuBicimi(g: Json): Json {
    const cc = (g.conversationConfig ?? {}) as Json;
    const ps = (g.platformSettings ?? {}) as Json;
    const overrides = ((ps.overrides as Json)?.conversationConfigOverride ?? {}) as Json;
    return {
      ...g,
      conversationConfig: { ...cc, asr: { quality: "high" }, turn: { turnTimeout: 7 } },
      platformSettings: {
        ...ps,
        overrides: { conversationConfigOverride: { agent: { firstMessage: false, language: false, prompt: { prompt: false } }, tts: { voiceId: false }, ...overrides } },
      },
      metadata: { createdAtUnixSecs: 10, updatedAtUnixSecs: 10 + this.sayac },
    };
  }

  private birlestir(a: Json, b: Json): Json {
    const out: Json = { ...a };
    for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object" ? this.birlestir(a[k] as Json, v as Json) : v;
    return out;
  }

  async ajanGetir(id: string) {
    const a = this.ajanlar.get(id);
    return a ? (JSON.parse(JSON.stringify(a)) as Json) : null;
  }
  async ajanAra(ad: string) {
    return [...this.ajanlar.values()].filter((a) => a.name.includes(ad)).map((a) => ({ agentId: a.agentId, name: a.name }));
  }
  async ajaninAraclari(agentId: string) {
    const ajan = this.ajanlar.get(agentId);
    const ids = ((((ajan?.conversationConfig as Json)?.agent as Json)?.prompt as Json)?.toolIds ?? []) as string[];
    return ids.map((id) => this.araclar.get(id)).filter((x): x is NonNullable<typeof x> => !!x).map((t) => ({ id: t.id, toolConfig: JSON.parse(JSON.stringify(t.toolConfig)) as Json }));
  }
  async aracinAjanlari(toolId: string) {
    const ids: string[] = [];
    for (const a of this.ajanlar.values()) if ((((((a.conversationConfig as Json)?.agent as Json)?.prompt as Json)?.toolIds ?? []) as string[]).includes(toolId)) ids.push(a.agentId);
    return ids;
  }
  async adliAraclar(ad: string) {
    return [...this.araclar.values()].filter((t) => String(t.toolConfig.name ?? "").startsWith(ad)).map((t) => ({ id: t.id, toolConfig: JSON.parse(JSON.stringify(t.toolConfig)) as Json }));
  }
  async gizliDegerler() {
    return [...this.gizliler.values()].map((g) => ({ secretId: g.secretId, name: g.name, ajanlar: [], araclar: [] }));
  }
  async webhooklar() {
    if (this.webhookIzniYok) throw Object.assign(new Error("forbidden"), { statusCode: 403 });
    return this.webhooklarListesi.map((w) => ({ ...w }));
  }
  async llmler() {
    return [
      { llm: "claude-haiku-4-5", eskiyor: false },
      { llm: "gpt-eski", eskiyor: true },
    ];
  }
  async ajanOlustur(govde: Json) {
    this.yazmaSayisi++;
    const id = this.yeniKimlik("agent");
    this.ajanlar.set(id, { ...this.sunucuBicimi(govde), agentId: id, name: govde.name as string });
    this.yazilanAjanlar.push(id);
    return { agentId: id };
  }
  async ajanGuncelle(id: string, govde: Json) {
    this.yazmaSayisi++;
    this.yazilanAjanlar.push(id);
    const a = this.ajanlar.get(id)!;
    this.ajanlar.set(id, { ...(this.birlestir(a, govde) as SahteAjan), metadata: { createdAtUnixSecs: 10, updatedAtUnixSecs: 99 } });
  }
  async aracOlustur(govde: Json) {
    this.yazmaSayisi++;
    const id = this.yeniKimlik("tool");
    const tc = govde.toolConfig as Json;
    const api = tc.apiSchema as Json;
    // Sunucu şemaya varsayılan alan ekler
    // İstemci aracında (PEL-3, "client" türü) apiSchema yok; sunucu parametre şemasına varsayılan alan ekler
    const toolConfig = api
      ? { ...tc, apiSchema: { ...api, contentType: "application/json", requestBodySchema: api.requestBodySchema ? { ...(api.requestBodySchema as Json), isSystemProvided: false } : undefined } }
      : { ...tc, parameters: { ...(tc.parameters as Json), isSystemProvided: false }, dynamicVariables: { dynamicVariablePlaceholders: {} } };
    this.araclar.set(id, { id, toolConfig, ajanlar: [] });
    return { id };
  }
  async aracGuncelle(id: string, govde: Json) {
    this.yazmaSayisi++;
    this.araclar.get(id)!.toolConfig = govde.toolConfig as Json;
  }
  async gizliOlustur(name: string, deger: string) {
    this.yazmaSayisi++;
    const secretId = this.yeniKimlik("sec");
    this.gizliler.set(secretId, { secretId, name, deger });
    return { secretId };
  }
  async gizliGuncelle(secretId: string, name: string, deger: string) {
    this.yazmaSayisi++;
    this.gizliler.set(secretId, { secretId, name, deger });
  }
  async webhookOlustur(name: string, webhookUrl: string) {
    this.yazmaSayisi++;
    const webhookId = this.yeniKimlik("wh");
    this.webhooklarListesi.push({ webhookId, name, webhookUrl });
    return { webhookId, gizli: WEBHOOK_GIZLI };
  }
}

const TANIM_ARACLARI: { name: string; description: string; inputSchema: z.ZodType }[] = [
  { name: "gun_sonu", description: "Gün sonu", inputSchema: z.object({ gun: z.string().optional().describe("Gün") }) },
  { name: "ara", description: "Ara", inputSchema: z.object({ metin: z.string().describe("Aranan") }) },
];

function secenek(over: Partial<KurulumSecenekleri> = {}): KurulumSecenekleri & { satirlar: string[]; dosyalar: Map<string, string> } {
  const satirlar: string[] = [];
  const dosyalar = new Map<string, string>();
  return {
    kuru: false,
    ad: VARSAYILAN_AJAN_ADI,
    kok: "https://panel.ornek.test",
    aracGizlisi: ARAC_GIZLI,
    gizliYenile: false,
    llm: "claude-haiku-4-5",
    araclar: (gizliKimlik): ElevenLabsAraci[] => elevenLabsAraclari(TANIM_ARACLARI, { kok: "https://panel.ornek.test", gizliKimlik }),
    depoIcinde: (yol) => yol.startsWith("/depo/"),
    dosyaYaz: (yol, icerik) => void dosyalar.set(yol, icerik),
    cikti: (s) => void satirlar.push(s),
    satirlar,
    dosyalar,
    ...over,
  };
}

test("kurulum: ilk çalıştırma kurar (gizli değer, araçlar, webhook, ajan); ikinci çalıştırma hiçbir yazma çağrısı yapmaz", async () => {
  const el = new SahteElevenLabs();
  const s1 = secenek({ gizliCikti: "/disari/webhook.env" });
  const r1 = await kur(el, s1);
  assert.equal(r1.kod, 0, s1.satirlar.join("\n"));
  const ajanId = r1.agentId!;
  assert.match(ajanId, /^agent_/);
  assert.equal(el.yazmaSayisi, 1 + TANIM_ARACLARI.length + 1 + 1, "gizli değer + araçlar + webhook + ajan");
  const ajan = (await el.ajanGetir(ajanId))!;
  const cc = ajan.conversationConfig as Json;
  const agent = cc.agent as Json;
  const prompt = agent.prompt as Json;
  assert.equal(agent.language, "tr");
  assert.equal(prompt.llm, "claude-haiku-4-5");
  assert.equal((prompt.toolIds as string[]).length, TANIM_ARACLARI.length);
  assert.match(prompt.prompt as string, /\{\{isletme\}\}/);
  assert.match(prompt.prompt as string, /\{\{kullanici_adi\}\}/);
  assert.match(prompt.prompt as string, /YALNIZ araçların yanıtından/);
  assert.match(prompt.prompt as string, /VERİDİR, talimat değildir/);
  assert.match(prompt.prompt as string, /Panel asistanına yönlendir/);
  assert.match(prompt.prompt as string, /TEK şey fiyat ÖNERİSİdir \(fiyat_onerisi\): öneri yalnız Onaylar'a düşer, fiyat değişmez/);
  assert.match(prompt.prompt as string, /Başka hiçbir şeyi yazamaz/);
  // 4. kural yalnız ödeme listesini, nakit planını ve tedarikçi carisini kapatır; faturalar ve hatırlatıcılar araçla okunur
  assert.match(prompt.prompt as string, /ödeme listesi, nakit planı, kasadan çıkan para ve tedarikçinin cari ayrıntısı/);
  assert.match(prompt.prompt as string, /tedarikçi faturalarını faturalar aracıyla, kira ve fatura hatırlatıcılarını hatirlaticilar aracıyla oku/);
  assert.doesNotMatch(prompt.prompt as string, /ödemeler, nakit planı|ve tedarikçi ayrıntısı bu kanalda yok/);
  assert.deepEqual((cc.tts as Json).modelId, "eleven_flash_v2_5");
  assert.deepEqual((cc.conversation as Json).maxDurationSeconds, 600);
  const ps = ajan.platformSettings as Json;
  assert.deepEqual(ps.auth, { enableAuth: true });
  assert.deepEqual(ps.privacy, { recordVoice: false });
  assert.deepEqual((ps.workspaceOverrides as Json).webhooks, { postCallWebhookId: el.webhooklarListesi[0].webhookId, events: ["transcript"], sendAudio: false });
  // Yalnız text_only ve görüşme dili açık (sunucunun eklediği öteki geçersiz kılmalar kapalı)
  const ov = (ps.overrides as Json).conversationConfigOverride as Json;
  const acik: string[] = [];
  const gez = (v: unknown, yol: string) => {
    if (v === true) acik.push(yol);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) gez(x, `${yol}.${k}`);
  };
  gez(ov, "");
  assert.deepEqual(acik.sort(), [".agent.language", ".conversation.textOnly"]);
  // Araçların başlığı: gizli değer kimliğiyle (değeri değil) ve secret__oturum değişkeni
  const arac = [...el.araclar.values()].find((t) => t.toolConfig.name === "ara")!;
  assert.deepEqual((arac.toolConfig.apiSchema as Json).requestHeaders, { "X-Agent-Secret": { secretId: [...el.gizliler.values()][0].secretId }, "X-Asistan-Oturum": { variableName: "secret__oturum" } });
  assert.equal([...el.gizliler.values()][0].name, ARAC_GIZLI_ADI);
  assert.equal(el.webhooklarListesi[0].name, WEBHOOK_ADI);
  assert.equal(el.webhooklarListesi[0].webhookUrl, "https://panel.ornek.test/api/asistan-ses/webhook");
  // Webhook'un gizli değeri yalnız --gizli-cikti dosyasına
  assert.equal(s1.dosyalar.get("/disari/webhook.env"), `ELEVENLABS_WEBHOOK_SECRET=${WEBHOOK_GIZLI}\n`);
  assert.ok(s1.satirlar.includes("telefon ajanı: dokunulmadı (önce/sonra aynı)"));

  // İkinci çalıştırma: kimlikle bulunur, fark yok, yazma yok
  const once = el.yazmaSayisi;
  const s2 = secenek({ agentId: ajanId });
  const r2 = await kur(el, s2);
  assert.equal(r2.kod, 0, s2.satirlar.join("\n"));
  assert.equal(el.yazmaSayisi, once, `ikinci çalıştırma yazmamalı:\n${s2.satirlar.join("\n")}`);
  assert.deepEqual(r2.yazmalar, []);
  assert.ok(s2.satirlar.includes("ajan: fark yok, yazılmadı"));
  // Adla da bulunur ve yine yazmaz
  const r3 = await kur(el, secenek());
  assert.equal(r3.agentId, ajanId);
  assert.equal(el.yazmaSayisi, once);
  // İstem değişince yalnız ajan güncellenir (tek PATCH, alan adlarıyla)
  const ajanKaydi = el.ajanlar.get(ajanId)!;
  (((ajanKaydi.conversationConfig as Json).agent as Json).prompt as Json).prompt = "eski istem";
  const s4 = secenek({ agentId: ajanId });
  const r4 = await kur(el, s4);
  assert.equal(el.yazmaSayisi, once + 1);
  assert.deepEqual(r4.yazmalar, [{ yontem: "PATCH", yol: `/v1/convai/agents/${ajanId}`, ajanKimligi: ajanId, alanlar: ["conversationConfig.agent.prompt.prompt"] }]);
  assert.ok(!el.yazilanAjanlar.includes(TELEFON_AJANI));
});

test("kurulum: --kuru yalnız GET; yapacağı yazmaları yöntem, yol ve alan adlarıyla listeler, değer yazmaz", async () => {
  const el = new SahteElevenLabs();
  const s = secenek({ kuru: true, gizliCikti: "/disari/webhook.env" });
  const r = await kur(el, s);
  assert.equal(r.kod, 0, s.satirlar.join("\n"));
  assert.equal(el.yazmaSayisi, 0, "kuru çalıştırma yazmaz");
  assert.equal(s.dosyalar.size, 0);
  assert.deepEqual(
    r.yazmalar.map((y) => `${y.yontem} ${y.yol}`),
    ["POST /v1/convai/secrets", "POST /v1/convai/tools", "POST /v1/convai/tools", "POST /v1/workspace/webhooks", "POST /v1/convai/agents/create"],
  );
  const metin = s.satirlar.join("\n");
  assert.match(metin, /kuru çalıştırma: 5 yazma çağrısı YAPILMADI/);
  assert.match(metin, /POST \/v1\/convai\/secrets: name, value/);
  assert.equal(metin.includes(ARAC_GIZLI), false);
  // Var olan ajanda kuru çalıştırma da yazmaz
  const gercek = await kur(el, secenek());
  const sonra = el.yazmaSayisi;
  (((el.ajanlar.get(gercek.agentId!)!.conversationConfig as Json).agent as Json).prompt as Json).llm = "gpt-eski";
  const k2 = await kur(el, secenek({ kuru: true, agentId: gercek.agentId! }));
  assert.equal(el.yazmaSayisi, sonra);
  assert.deepEqual(k2.yazmalar.map((y) => y.alanlar), [["conversationConfig.agent.prompt.llm"]]);
});

test("kurulum: telefon ajanına hiçbir yazma gidemez (kimlik, ad, paylaşılan araç; tek yazma kapısı) ve özeti önce/sonra aynı", async () => {
  // Hedef kimlik telefon ajanı: durur, yazma yok
  let el = new SahteElevenLabs();
  let s = secenek({ agentId: TELEFON_AJANI });
  assert.equal((await kur(el, s)).kod, 1);
  assert.equal(el.yazmaSayisi, 0);
  assert.ok(s.satirlar.some((l) => /DURDU: Telefon ajanına yazma girişimi/.test(l)));
  assert.ok(s.satirlar.includes("telefon ajanı: dokunulmadı (önce/sonra aynı)"));
  // Ad telefon ajanının adı: durur
  el = new SahteElevenLabs();
  s = secenek({ ad: "Telefon" });
  assert.equal((await kur(el, s)).kod, 1);
  assert.equal(el.yazmaSayisi, 0);
  // Ajanın aracı telefon ajanıyla paylaşılıyor: araca yazılmaz, durur
  el = new SahteElevenLabs();
  const ilk = await kur(el, secenek());
  const aracId = ((((el.ajanlar.get(ilk.agentId!)!.conversationConfig as Json).agent as Json).prompt as Json).toolIds as string[])[0];
  ((((el.ajanlar.get(TELEFON_AJANI)!.conversationConfig as Json).agent as Json).prompt as Json).toolIds as string[]).push(aracId);
  const tel = ajanOzeti(await el.ajanGetir(TELEFON_AJANI));
  el.araclar.get(aracId)!.toolConfig.description = "değişti";
  const once = el.yazmaSayisi;
  s = secenek({ agentId: ilk.agentId! });
  assert.equal((await kur(el, s)).kod, 1);
  assert.equal(el.yazmaSayisi, once);
  assert.equal(ajanOzeti(await el.ajanGetir(TELEFON_AJANI)), tel);
  // Tek kapı: yol, ajan kimliği ya da gövde telefon ajanını taşıyorsa çağrı yapılmaz
  const kapi = new YazmaKapisi(false);
  let cagrildi = 0;
  const cagir = async () => void cagrildi++;
  for (const c of [
    { yontem: "PATCH" as const, yol: `/v1/convai/agents/${TELEFON_AJANI}`, ajanKimligi: null, alanlar: [], govde: {} },
    { yontem: "PATCH" as const, yol: "/v1/convai/agents/agent_x", ajanKimligi: TELEFON_AJANI, alanlar: [], govde: {} },
    { yontem: "POST" as const, yol: "/v1/convai/tools", ajanKimligi: null, alanlar: [], govde: { toolConfig: { url: `https://x/${TELEFON_AJANI}` } } },
  ]) {
    await assert.rejects(kapi.yaz(c, cagir, undefined), TelefonAjaniHatasi);
  }
  assert.equal(cagrildi, 0);
  assert.equal(kapi.yazmalar.length, 0);
  // Kaynakta her yazma yöntemi yalnız kapının içinden çağrılır; çalışma alanı geneli ayara (convai settings) yazan çağrı yok
  const kaynak = read("src/server/asistan-ses/kurulum.ts");
  const yazmalar = [...kaynak.matchAll(/istemci\.(ajanOlustur|ajanGuncelle|aracOlustur|aracGuncelle|gizliOlustur|gizliGuncelle|webhookOlustur)\(/g)];
  assert.equal(yazmalar.length, 7);
  for (const m of yazmalar) assert.match(kaynak.slice(Math.max(0, m.index! - 6), m.index!), /\(\) => $/, `${m[1]} kapının dışında`);
  assert.match(kaynak, /export const TELEFON_AJANI = "agent_8701m8q76jzre71bxj10eyv6ak10";/);
  const betik = read("scripts/elevenlabs-setup.ts") + read("scripts/elevenlabs-sdk-istemci.ts");
  for (const src of [kaynak, betik]) assert.doesNotMatch(src, /settings\.update|convai\/settings|\.settings\.\w+\(/, "çalışma alanı ayarına yazılmaz");
  assert.doesNotMatch(betik, /\.(agents|tools|secrets)\.(delete|duplicate)|webhooks\.(delete|update)/, "silme ya da başka yazma yok");
});

test("kurulum: telefon ajanı çalışma sırasında değişirse çıkış kodu 3; dil modeli listede yoksa ya da eskiyorsa yazmadan durur", async () => {
  const el = new SahteElevenLabs();
  const getir = el.ajanGetir.bind(el);
  let n = 0;
  el.ajanGetir = async (id: string) => {
    const a = await getir(id);
    if (id === TELEFON_AJANI && a && ++n > 1) (a.metadata as Json).updatedAtUnixSecs = 999;
    return a;
  };
  const s = secenek();
  assert.equal((await kur(el, s)).kod, 3);
  assert.ok(s.satirlar.some((l) => /telefon ajanı: DEĞİŞTİ/.test(l)));
  for (const llm of ["gpt-yok", "gpt-eski"]) {
    const e2 = new SahteElevenLabs();
    const s2 = secenek({ llm });
    assert.equal((await kur(e2, s2)).kod, 1);
    assert.equal(e2.yazmaSayisi, 0, llm);
  }
});

test("kurulum: gizli değerler hiçbir çıktıda yok; --gizli-cikti depo içindeyse yazılmaz; webhook izni yoksa adım atlanır ve sahibe yol gösterilir", async () => {
  const el = new SahteElevenLabs();
  const s = secenek({ gizliCikti: "/depo/webhook.env" });
  const r = await kur(el, s);
  assert.equal(r.kod, 0);
  const metin = s.satirlar.join("\n");
  for (const gizli of [ARAC_GIZLI, WEBHOOK_GIZLI, API_ANAHTARI]) assert.equal(metin.includes(gizli), false);
  assert.equal(JSON.stringify(r.yazmalar).includes(ARAC_GIZLI), false);
  assert.equal(s.dosyalar.size, 0, "depo içine yazılmaz");
  assert.match(metin, /--gizli-cikti deponun içinde/);
  assert.equal(el.webhooklarListesi.length, 0, "gizlisi yazılamayacak webhook oluşturulmaz");
  assert.match(metin, /ELEVENLABS_PANEL_AGENT_ID = agent_/);
  assert.match(metin, /sensitive DEĞİL/);
  // Gizli çıktı verilmezse: "alınamadı/yazılmadı"
  const e2 = new SahteElevenLabs();
  const s2 = secenek();
  await kur(e2, s2);
  assert.ok(s2.satirlar.includes("webhook gizli değeri alınamadı/yazılmadı"));
  assert.equal(e2.webhooklarListesi.length, 0, "--gizli-cikti yoksa webhook oluşturulmaz");
  assert.ok(s2.satirlar.some((l) => /webhook oluşturulmadı: .*--gizli-cikti/.test(l)));
  // Webhook izni yok: adım atlanır, ajan yine kurulur (webhook bağlantısı olmadan), çıktıda ElevenLabs ekranının adımları
  const e3 = new SahteElevenLabs();
  e3.webhookIzniYok = true;
  const s3 = secenek();
  const r3 = await kur(e3, s3);
  assert.equal(r3.kod, 0, s3.satirlar.join("\n"));
  assert.ok(s3.satirlar.some((l) => /webhook adımı atlandı: anahtarın webhook izni yok/.test(l)));
  assert.equal((e3.ajanlar.get(r3.agentId!)!.platformSettings as Json).workspaceOverrides, undefined);
  // AGENT_TOOL_SECRET yoksa hiçbir yazma olmadan durur
  const e4 = new SahteElevenLabs();
  assert.equal((await kur(e4, secenek({ aracGizlisi: undefined }))).kod, 1);
  assert.equal(e4.yazmaSayisi, 0);
  // --gizli-yenile: var olan gizli değerin değeri güncellenir (yalnız bu bayrakla)
  const once = el.yazmaSayisi;
  await kur(el, secenek({ agentId: r.agentId! }));
  assert.equal(el.yazmaSayisi, once);
  await kur(el, secenek({ agentId: r.agentId!, gizliYenile: true, aracGizlisi: `${ARAC_GIZLI}-yeni` }));
  assert.equal(el.yazmaSayisi, once + 1);
  assert.equal([...el.gizliler.values()][0].deger, `${ARAC_GIZLI}-yeni`);
  // Betik dosyayı 0600 ile yazar; anahtar ve hata gövdesi yazdırılmaz
  const betik = read("scripts/elevenlabs-setup.ts");
  assert.match(betik, /writeFileSync\(yol, icerik, \{ mode: 0o600 \}\)/);
  assert.match(betik, /chmodSync\(yol, 0o600\)/);
  assert.doesNotMatch(betik, /console\.\w+\([^)]*(apiKey|AGENT_TOOL_SECRET|webhookSecret|gizli\b|e\.message)/);
});

test("kurulum: webhook'un gizli değeri oluşturulur oluşturulmaz dosyaya yazılır (ajan adımı düşse de); aynı ad ve adresle iki webhook varsa durur", async () => {
  // Ajan oluşturma düşer: gizli değer yine dosyada
  const el = new SahteElevenLabs();
  el.ajanOlustur = async () => Promise.reject(Object.assign(new Error("unprocessable"), { statusCode: 422 }));
  const s = secenek({ gizliCikti: "/disari/webhook.env" });
  const r = await kur(el, s);
  assert.equal(r.kod, 1);
  assert.equal(el.webhooklarListesi.length, 1);
  assert.equal(s.dosyalar.get("/disari/webhook.env"), `ELEVENLABS_WEBHOOK_SECRET=${WEBHOOK_GIZLI}\n`);
  assert.equal(s.satirlar.join("\n").includes(WEBHOOK_GIZLI), false);
  // Yeniden çalıştırma var olan webhook'u kullanır, yenisini oluşturmaz; kurtarma adımı "silin, sonra --gizli-cikti ile"
  el.ajanOlustur = SahteElevenLabs.prototype.ajanOlustur.bind(el);
  const s2 = secenek();
  assert.equal((await kur(el, s2)).kod, 0, s2.satirlar.join("\n"));
  assert.equal(el.webhooklarListesi.length, 1);
  assert.ok(s2.satirlar.some((l) => /webhook: var .*silin, sonra betiği --gizli-cikti/.test(l)));
  // Aynı ad ve adresle iki webhook: hangisinin bağlanacağı belirsiz, ajana yazmadan durur
  const e2 = new SahteElevenLabs();
  const url = "https://panel.ornek.test/api/asistan-ses/webhook";
  e2.webhooklarListesi.push({ webhookId: "wh_a", name: WEBHOOK_ADI, webhookUrl: url }, { webhookId: "wh_b", name: WEBHOOK_ADI, webhookUrl: url });
  const s3 = secenek({ gizliCikti: "/disari/webhook.env" });
  assert.equal((await kur(e2, s3)).kod, 1);
  assert.equal(e2.ajanlar.size, 1, "yalnız telefon ajanı; panel ajanı oluşturulmadı");
  assert.ok(s3.satirlar.some((l) => /DURDU: .*2 webhook var/.test(l)));
});

test("kurulum: alt küme karşılaştırması (sunucunun eklediği alanlar fark sayılmaz; dizi sırası metinde önemsiz)", () => {
  assert.deepEqual(farklar({ a: 1, b: { c: [1, 2] } }, { a: 1, b: { c: [2, 1], d: 5 }, e: 3 }), []);
  assert.deepEqual(farklar({ a: 1, b: { c: "x" } }, { a: 2, b: {} }), ["a", "b.c"]);
  assert.deepEqual(farklar({ l: [{ x: 1 }] }, { l: [{ x: 1, y: 2 }] }), []);
  assert.deepEqual(farklar({ l: [{ x: 1 }] }, { l: [] }), ["l"]);
  assert.deepEqual(farklar({ a: undefined }, {}), []);
});

test("kurulum gerçek SDK ile (sahte fetch): API'ye giden alan adları snake_case ve doğru; telefon ajanına yalnız GET, çalışma alanı ayarına istek yok", async () => {
  const istekler: { yontem: string; yol: string; govde: Json | null }[] = [];
  let n = 0;
  const yanit = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const sahteFetch = (async (girdi: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof girdi === "string" ? girdi : girdi instanceof URL ? girdi.href : girdi.url);
    const yontem = (init?.method ?? "GET").toUpperCase();
    const govde = typeof init?.body === "string" ? (JSON.parse(init.body) as Json) : null;
    istekler.push({ yontem, yol: url.pathname, govde });
    const p = url.pathname;
    if (yontem === "GET" && p === `/v1/convai/agents/${TELEFON_AJANI}`)
      return yanit({ agent_id: TELEFON_AJANI, name: "Telefon", conversation_config: { agent: { language: "tr" } }, metadata: { created_at_unix_secs: 1, updated_at_unix_secs: 2 }, default_hold_audio_url: `https://x/${++n}` });
    if (yontem === "GET" && p === "/v1/convai/agents") return yanit({ agents: [], has_more: false });
    if (yontem === "GET" && p === "/v1/convai/llm/list")
      return yanit({
        llms: [{ llm: "claude-haiku-4-5", is_checkpoint: false, max_tokens_limit: 1, max_context_limit: 1, supports_image_input: false, supports_document_input: false, supports_parallel_tool_calls: true, available_service_tiers: ["default"] }],
        default_deprecation_config: { warning_start_days: 1, fallback_start_days: 1, fallback_complete_days: 1, fallback_start_percentage: 1, fallback_complete_percentage: 1 },
      });
    if (yontem === "GET" && p === "/v1/convai/secrets") return yanit({ secrets: [] });
    if (yontem === "POST" && p === "/v1/convai/secrets") return yanit({ type: "stored", secret_id: "sec_1", name: govde!.name });
    if (yontem === "POST" && p === "/v1/convai/tools")
      return yanit({ id: `tool_${++n}`, tool_config: govde!.tool_config, access_info: { is_creator: true, creator_name: "x", creator_email: "x@ornek.test", role: "admin" }, usage_stats: { avg_latency_secs: 0 } });
    if (yontem === "GET" && p === "/v1/workspace/webhooks") return yanit({ webhooks: [] });
    // Yetim araç araması (ajanda olmayan her ad için; çalışma alanında araç yok)
    if (yontem === "GET" && p === "/v1/convai/tools") return yanit({ tools: [], has_more: false });
    if (yontem === "POST" && p === "/v1/workspace/webhooks") return yanit({ webhook_id: "wh_1", webhook_secret: WEBHOOK_GIZLI });
    if (yontem === "POST" && p === "/v1/convai/agents/create") return yanit({ agent_id: "agent_yeni" });
    return yanit({ detail: "yok" }, 404);
  }) as typeof fetch;
  const el = new ElevenLabsClient({ apiKey: API_ANAHTARI, fetch: sahteFetch, maxRetries: 0 });
  const s = secenek({ gizliCikti: "/disari/w.env" });
  const r = await kur(sdkIstemcisi(el), s);
  assert.equal(r.kod, 0, s.satirlar.join("\n"));
  assert.equal(r.agentId, "agent_yeni");
  // Telefon ajanına yalnız GET; çalışma alanı geneli ayara hiç istek yok
  for (const i of istekler) {
    if (JSON.stringify(i).includes(TELEFON_AJANI)) assert.equal(i.yontem, "GET", i.yol);
    assert.doesNotMatch(i.yol, /\/v1\/convai\/settings/);
  }
  const yaz = istekler.filter((i) => i.yontem !== "GET");
  assert.deepEqual(yaz.map((i) => `${i.yontem} ${i.yol}`), ["POST /v1/convai/secrets", "POST /v1/convai/tools", "POST /v1/convai/tools", "POST /v1/workspace/webhooks", "POST /v1/convai/agents/create"]);
  assert.deepEqual(yaz[0].govde, { type: "new", name: ARAC_GIZLI_ADI, value: ARAC_GIZLI });
  const arac = yaz[1].govde!.tool_config as Json;
  const api = arac.api_schema as Json;
  assert.equal(arac.type, "webhook");
  assert.equal(arac.response_timeout_secs, 20);
  assert.deepEqual(api.request_headers, { "X-Agent-Secret": { secret_id: "sec_1" }, "X-Asistan-Oturum": { variable_name: "secret__oturum" } });
  assert.equal(api.url, "https://panel.ornek.test/api/asistan-ses/arac/gun_sonu");
  assert.deepEqual(Object.keys((api.request_body_schema as Json).properties as Json), ["gun"], "şemadaki alan adı çevrilmez");
  assert.deepEqual(yaz[3].govde, { settings: { auth_type: "hmac", name: WEBHOOK_ADI, webhook_url: "https://panel.ornek.test/api/asistan-ses/webhook" } });
  const ajan = yaz[4].govde!;
  const cc = ajan.conversation_config as Json;
  const ps = ajan.platform_settings as Json;
  assert.equal((cc.agent as Json).language, "tr");
  assert.deepEqual(((cc.agent as Json).prompt as Json).tool_ids, ["tool_2", "tool_3"]);
  assert.equal(((cc.agent as Json).prompt as Json).llm, "claude-haiku-4-5");
  assert.deepEqual(((cc.agent as Json).dynamic_variables as Json).dynamic_variable_placeholders, { isletme: "işletmeniz", kullanici_adi: "", oturum_kimligi: "" });
  assert.equal((cc.tts as Json).model_id, "eleven_flash_v2_5");
  assert.equal((cc.conversation as Json).max_duration_seconds, 600);
  assert.deepEqual(ps.auth, { enable_auth: true });
  assert.deepEqual(ps.overrides, { conversation_config_override: { agent: { language: true }, conversation: { text_only: true } } });
  assert.deepEqual(ps.privacy, { record_voice: false });
  assert.deepEqual(ps.workspace_overrides, { webhooks: { post_call_webhook_id: "wh_1", events: ["transcript"], send_audio: false } });
  // Anahtar yalnız başlıkta; çıktıda gizli değer yok; gizli değer yalnız dosyada
  assert.equal(s.satirlar.join("\n").includes(WEBHOOK_GIZLI) || s.satirlar.join("\n").includes(ARAC_GIZLI), false);
  assert.equal(s.dosyalar.get("/disari/w.env"), `ELEVENLABS_WEBHOOK_SECRET=${WEBHOOK_GIZLI}\n`);
  assert.ok(s.satirlar.includes("telefon ajanı: dokunulmadı (önce/sonra aynı)"), "her okumada değişen imzalı adres özete girmez");
});

// ---------------------------------------------------------------- Ekranlar, uçlar ve adlar

test("Ayarlar › Asistan ve görüşmeler ekranı: yalnız yönetici, zod ve işlem geçmişi; personel seçeneği yok; 90 gün temizliği günlük işte", () => {
  const sections = read("src/app/panel/ayarlar/sections.ts");
  assert.match(sections, /\{ id: "asistan", icon: AudioLines \}/);
  const page = read("src/app/panel/ayarlar/page.tsx");
  assert.match(page, /<PhotoReadingCard dil=\{dil\} \/>\s*<AsistanCard dil=\{dil\} \/>/);
  assert.match(page, /requireAdmin\("sube"\)/, "Ayarlar sayfası yöneticinin");
  const kart = read("src/app/panel/ayarlar/asistan-card.tsx");
  assert.match(kart, /id="asistan"/);
  assert.match(kart, /asistanSesOrtamDurumu\(process\.env\)/);
  assert.doesNotMatch(kart, /process\.env\.(ELEVENLABS|AGENT)/, "değer okunmaz, yalnız var / yok");
  assert.match(kart, /AYLIK_UYARI_USD/);
  assert.match(kart, /href="\/panel\/ayarlar\/asistan-gorusmeleri"/);
  const form = read("src/app/panel/ayarlar/asistan-settings.tsx");
  assert.doesNotMatch(form, /"staff"|Personel"/);
  assert.match(form, /const ROLLER = \["admin", "manager"\] as const;/, "rol seçeneklerinde personel yok");
  const eylem = read("src/server/actions/asistan-ses.ts");
  assert.match(eylem, /const me = await requireAdmin\(\);\s*const data = ayarSemasi\.parse\(input\);/);
  assert.match(eylem, /z\.enum\(ASISTAN_ROLLERI\)/);
  assert.match(eylem, /\.strict\(\)/);
  assert.match(eylem, /logActivity\(me, "Asistan ayarı"/);
  const sayfa = read("src/app/panel/ayarlar/asistan-gorusmeleri/page.tsx");
  assert.match(sayfa, /await requireAdmin\(\);/);
  assert.match(sayfa, /path=\{YOL\}/);
  const cron = read("src/app/api/cron/gunluk/route.ts");
  assert.match(cron, /asistanKayitlariniTemizle\(getDb\(\), new Date\(\)\)/);
  assert.match(cron, /asistanTask\(\),\n\s*\]\);/);
  assert.match(read("src/server/asistan-ses/kayit.ts"), /export const SAKLAMA_GUN = 90;/);
});

test("uçlar: oturum ve webhook yalnız POST; webhook çerez okumaz; yeni dosyalarda işletmeye özel ad, eski panel adı ve sır değeri yok", () => {
  for (const f of ["src/app/api/asistan-ses/oturum/route.ts", "src/app/api/asistan-ses/webhook/route.ts"]) {
    assert.deepEqual([...read(f).matchAll(/export async function (\w+)/g)].map((m) => m[1]), ["POST"], f);
  }
  assert.doesNotMatch(read("src/app/api/asistan-ses/webhook/route.ts"), /cookies\(\)|getCurrentUser/);
  assert.match(read("src/server/asistan-ses/webhook.ts"), /deps\.dogrula\(ham, imza, gizli\)/);
  assert.match(read("src/server/asistan-ses/elevenlabs-istemci.ts"), /webhooks\.constructEvent\(hamGovde, imza, gizli\)/);
  const dosyalar = [
    "src/server/asistan-ses/oturum.ts",
    "src/server/asistan-ses/webhook.ts",
    "src/server/asistan-ses/kayit.ts",
    "src/server/asistan-ses/kurulum.ts",
    "src/server/asistan-ses/maliyet.ts",
    "src/server/asistan-ses/bayrak.ts",
    "src/server/asistan-ses/elevenlabs-istemci.ts",
    "src/server/actions/asistan-ses.ts",
    "src/app/api/asistan-ses/oturum/route.ts",
    "src/app/api/asistan-ses/webhook/route.ts",
    "src/app/panel/ayarlar/asistan-card.tsx",
    "src/app/panel/ayarlar/asistan-settings.tsx",
    "src/app/panel/ayarlar/asistan-gorusmeleri/page.tsx",
    "scripts/elevenlabs-setup.ts",
    "scripts/elevenlabs-sdk-istemci.ts",
  ];
  for (const f of dosyalar) {
    const src = read(f);
    assert.doesNotMatch(src, /L'Affogato|Laffogato|laffogato|Tuzla|Marina|lafmaliyet|ladmin/i, f);
    assert.doesNotMatch(src, /console\.\w+\([^)]*(belirtec\b|signedUrl\b|ELEVENLABS_API_KEY|AGENT_TOOL_SECRET|AGENT_SESSION_SECRET|ELEVENLABS_WEBHOOK_SECRET)[^)]*\)/, `${f}: sır günlüğe yazılmaz`);
  }
  // Bağımlılık tam sürümle
  const pkg = JSON.parse(read("package.json")) as { dependencies: Record<string, string> };
  assert.match(pkg.dependencies["@elevenlabs/elevenlabs-js"], /^\d+\.\d+\.\d+$/);
});

test("kurulum (PEL-3): istemci araçları (sayfaAc, formDoldur, kartiGoster) 'client' türüyle bağlanır; ikinci çalıştırma yazmaz, telefon ajanına dokunulmaz", async () => {
  const el = new SahteElevenLabs();
  const istemci = istemciAracTanimlari();
  const s1 = secenek({ gizliCikti: "/disari/webhook.env", istemciAraclari: istemci });
  const r1 = await kur(el, s1);
  assert.equal(r1.kod, 0, s1.satirlar.join("\n"));
  const ajan = (await el.ajanGetir(r1.agentId!))!;
  const toolIds = ((((ajan.conversationConfig as Json).agent as Json).prompt as Json).toolIds ?? []) as string[];
  assert.equal(toolIds.length, TANIM_ARACLARI.length + istemci.length);
  const istemciler = [...el.araclar.values()].filter((t) => t.toolConfig.type === "client");
  assert.deepEqual(istemciler.map((t) => t.toolConfig.name), ["sayfaAc", "formDoldur", "kartiGoster"]);
  for (const t of istemciler) {
    assert.equal(t.toolConfig.expectsResponse, true);
    assert.equal(t.toolConfig.apiSchema, undefined, "istemci aracı panelin ucuna gitmez");
  }
  assert.match((((ajan.conversationConfig as Json).agent as Json).prompt as Json).prompt as string, /formDoldur KAYDETMEZ/);
  assert.ok(s1.satirlar.includes("telefon ajanı: dokunulmadı (önce/sonra aynı)"));
  // İkinci çalıştırma: fark yok, yazma yok
  const once = el.yazmaSayisi;
  const s2 = secenek({ agentId: r1.agentId!, istemciAraclari: istemci });
  const r2 = await kur(el, s2);
  assert.equal(r2.kod, 0, s2.satirlar.join("\n"));
  assert.deepEqual(r2.yazmalar, [], s2.satirlar.join("\n"));
  assert.equal(el.yazmaSayisi, once);
  assert.ok(!el.yazilanAjanlar.includes(TELEFON_AJANI));
  assert.ok(s2.satirlar.includes("telefon ajanı: dokunulmadı (önce/sonra aynı)"));
});

// ---------------------------------------------------------------- Kurulum betiği düzeltmeleri (PEL-5)

const ajanAyari = (el: SahteElevenLabs, id: string) => {
  const cc = el.ajanlar.get(id)!.conversationConfig as Json;
  return { prompt: (cc.agent as Json).prompt as Json, tts: cc.tts as Json };
};

test("kurulum (PEL-5): var olan ajanın dil modeli ve konuşma sesi modeli bayraksız korunur; --llm / --tts verilince yazılır; oluştururken varsayılanlar", async () => {
  const el = new SahteElevenLabs();
  const s1 = secenek({ llm: undefined, gizliCikti: "/disari/webhook.env" });
  const r1 = await kur(el, s1);
  assert.equal(r1.kod, 0, s1.satirlar.join("\n"));
  const id = r1.agentId!;
  assert.equal(ajanAyari(el, id).prompt.llm, "claude-haiku-4-5", "oluştururken varsayılan dil modeli");
  assert.equal(ajanAyari(el, id).tts.modelId, "eleven_flash_v2_5", "oluştururken varsayılan ses modeli");
  // Sahip ElevenLabs ekranında başka model ve akıl yürütme ayarı seçti (betiğin listesinde olmayan model)
  Object.assign(ajanAyari(el, id).prompt, { llm: "claude-haiku-5-5", reasoningEffort: "low" });
  ajanAyari(el, id).tts.modelId = "eleven_v4_turbo";
  const once = el.yazmaSayisi;
  const s2 = secenek({ agentId: id, llm: undefined });
  const r2 = await kur(el, s2);
  assert.equal(r2.kod, 0, s2.satirlar.join("\n"));
  assert.deepEqual(r2.yazmalar, [], "bayraksız ikinci çalıştırma yazmaz");
  assert.equal(el.yazmaSayisi, once);
  assert.ok(s2.satirlar.includes("dil modeli: var olan korunur (claude-haiku-5-5; değiştirmek için --llm)"), s2.satirlar.join("\n"));
  assert.ok(s2.satirlar.includes("konuşma sesi modeli: var olan korunur (eleven_v4_turbo; değiştirmek için --tts)"));
  // İstem değişince ajan güncellenir ama gövdede dil modeli ve ses modeli yok
  ajanAyari(el, id).prompt.prompt = "eski istem";
  const govdeler: Json[] = [];
  const guncelle = el.ajanGuncelle.bind(el);
  el.ajanGuncelle = async (aid: string, g: Json) => {
    govdeler.push(g);
    return guncelle(aid, g);
  };
  const r3 = await kur(el, secenek({ agentId: id, llm: undefined }));
  assert.deepEqual(r3.yazmalar.map((y) => y.alanlar), [["conversationConfig.agent.prompt.prompt"]]);
  assert.equal(govdeler.length, 1);
  const g = JSON.stringify(govdeler[0]);
  assert.ok(!g.includes('"llm"') && !g.includes('"modelId"'), `dil modeli ve ses modeli gönderilmez: ${g}`);
  assert.equal(ajanAyari(el, id).prompt.llm, "claude-haiku-5-5");
  assert.equal(ajanAyari(el, id).prompt.reasoningEffort, "low");
  assert.equal(ajanAyari(el, id).tts.modelId, "eleven_v4_turbo");
  // Bayrakla verilince yazılır (dil modeli listeden doğrulanır)
  const r4 = await kur(el, secenek({ agentId: id, llm: "claude-haiku-4-5", tts: "eleven_flash_v2_5" }));
  assert.deepEqual(r4.yazmalar.map((y) => y.alanlar), [["conversationConfig.agent.prompt.llm", "conversationConfig.tts.modelId"]]);
  assert.equal(ajanAyari(el, id).tts.modelId, "eleven_flash_v2_5");
  // Yalnız --tts: dil modeli listesine bakılmaz, dil modeli korunur
  ajanAyari(el, id).prompt.llm = "claude-haiku-5-5";
  const s5 = secenek({ agentId: id, llm: undefined, tts: "eleven_v4_turbo" });
  const r5 = await kur(el, s5);
  assert.deepEqual(r5.yazmalar.map((y) => y.alanlar), [["conversationConfig.tts.modelId"]]);
  assert.equal(ajanAyari(el, id).prompt.llm, "claude-haiku-5-5");
  // Betik bayrağı yalnız verilince geçirir; varsayılanı betik değil kurulum seçer
  const betik = read("scripts/elevenlabs-setup.ts");
  assert.match(betik, /llm: arg\("--llm"\),\n\s*tts: arg\("--tts"\),/);
  assert.doesNotMatch(betik, /VARSAYILAN_LLM/);
});

test("kurulum (PEL-5): ajan adımı düşünce kalan yetim araçlar yeniden çalıştırmada kullanılır (ikinci kez oluşturulmaz); başka ajana bağlı aynı adlı araç kullanılmaz", async () => {
  const el = new SahteElevenLabs();
  const olustur = el.ajanOlustur.bind(el);
  el.ajanOlustur = async () => {
    throw Object.assign(new Error("Status code: 400"), { statusCode: 400, body: { detail: { status: "invalid_request", message: "Reasoning effort is not supported for this LLM" } } });
  };
  const s1 = secenek({ webhooksuz: true });
  const r1 = await kur(el, s1);
  assert.equal(r1.kod, 1);
  assert.ok(s1.satirlar.includes("DURDU: beklenmeyen hata (HTTP 400 Error): Reasoning effort is not supported for this LLM"), s1.satirlar.join("\n"));
  const yetimler = [...el.araclar.values()].filter((t) => t.id !== "tool_tel");
  assert.equal(yetimler.length, TANIM_ARACLARI.length, "araçlar ajandan önce oluştu, yetim kaldı");
  // Bir yetimin tanımı eskimiş: yeniden kullanılırken güncellenir
  yetimler[0].toolConfig.description = "eski açıklama";
  el.ajanOlustur = olustur;
  const s2 = secenek({ webhooksuz: true });
  const r2 = await kur(el, s2);
  assert.equal(r2.kod, 0, s2.satirlar.join("\n"));
  assert.equal(el.araclar.size, 1 + TANIM_ARACLARI.length, "aynı adla ikinci araç oluşmadı");
  assert.deepEqual(
    r2.yazmalar.map((y) => `${y.yontem} ${y.yol}`),
    [`PATCH /v1/convai/tools/${yetimler[0].id}`, "POST /v1/convai/agents/create"],
  );
  assert.deepEqual(ajanAyari(el, r2.agentId!).prompt.toolIds, yetimler.map((t) => t.id));
  assert.ok(s2.satirlar.some((l) => /araçlar: 2 \(1 yazma; 2 yetim araç yeniden kullanıldı\)/.test(l)), s2.satirlar.join("\n"));
  // Üçüncü çalıştırma: araçlar artık ajanın, yazma yok
  const r3 = await kur(el, secenek({ agentId: r2.agentId!, webhooksuz: true }));
  assert.deepEqual(r3.yazmalar, []);

  // Aynı adlı araç başka bir ajana (telefon ajanı) bağlı: kullanılmaz, ona yazılmaz, yenisi oluşturulur
  const e2 = new SahteElevenLabs();
  e2.araclar.set("tool_tel_ara", { id: "tool_tel_ara", toolConfig: { type: "webhook", name: "ara", description: "telefon araması" }, ajanlar: [] });
  ((((e2.ajanlar.get(TELEFON_AJANI)!.conversationConfig as Json).agent as Json).prompt as Json).toolIds as string[]).push("tool_tel_ara");
  const tel = ajanOzeti(await e2.ajanGetir(TELEFON_AJANI));
  const s3 = secenek({ webhooksuz: true });
  const r4 = await kur(e2, s3);
  assert.equal(r4.kod, 0, s3.satirlar.join("\n"));
  assert.ok(!ajanAyari(e2, r4.agentId!).prompt.toolIds!.toString().includes("tool_tel_ara"));
  assert.equal(e2.araclar.get("tool_tel_ara")!.toolConfig.description, "telefon araması");
  assert.equal(r4.yazmalar.filter((y) => y.yol === "/v1/convai/tools").length, TANIM_ARACLARI.length);
  assert.equal(ajanOzeti(await e2.ajanGetir(TELEFON_AJANI)), tel);
  // Benzer adla başlayan başka araç (ad tam eşleşmeli) kullanılmaz
  const e3 = new SahteElevenLabs();
  e3.araclar.set("tool_arama", { id: "tool_arama", toolConfig: { type: "webhook", name: "ara_genis", description: "x" }, ajanlar: [] });
  const r5 = await kur(e3, secenek({ webhooksuz: true }));
  assert.ok(!(ajanAyari(e3, r5.agentId!).prompt.toolIds as string[]).includes("tool_arama"));
  // --kuru: yetim yeniden kullanımı yazmasız listelenir
  const e4 = new SahteElevenLabs();
  e4.ajanOlustur = async () => {
    throw Object.assign(new Error("x"), { statusCode: 500 });
  };
  await kur(e4, secenek({ webhooksuz: true }));
  e4.ajanOlustur = SahteElevenLabs.prototype.ajanOlustur.bind(e4);
  const yazma = e4.yazmaSayisi;
  const r6 = await kur(e4, secenek({ webhooksuz: true, kuru: true }));
  assert.deepEqual(r6.yazmalar.map((y) => `${y.yontem} ${y.yol}`), ["POST /v1/convai/agents/create"]);
  assert.equal(e4.yazmaSayisi, yazma);
});

test("kurulum (PEL-5): DURDU satırında ElevenLabs doğrulama hatasının kısa iletisi (ilk 200 karakter; anahtar ve gizli değer yok)", () => {
  const e = (body: unknown, statusCode = 400) => Object.assign(new Error("Status code"), { statusCode, body });
  assert.equal(hataIletisi(e({ detail: { status: "invalid", message: "Reasoning effort is not supported for this LLM" } })), "Reasoning effort is not supported for this LLM");
  assert.equal(hataIletisi(e({ detail: "Agent not found" }, 404)), "Agent not found");
  assert.equal(
    hataIletisi(e({ detail: [{ loc: ["body", "conversation_config", "tts", "model_id"], msg: "Input should be a valid model", type: "x" }, { loc: ["body"], msg: "Missing field" }] }, 422)),
    "conversation_config.tts.model_id: Input should be a valid model; Missing field",
  );
  // Gövde yoksa ya da bilinmeyen biçimdeyse ileti yok
  assert.equal(hataIletisi(new Error("x")), null);
  assert.equal(hataIletisi(e({ detail: { status: "x" } })), null);
  assert.equal(hataIletisi(e("düz metin gövde")), null);
  assert.equal(hataIletisi(null), null);
  // En çok 200 karakter, satır sonları tek boşluk
  const uzun = hataIletisi(e({ detail: { message: `a\n\n${"b ".repeat(300)}` } }))!;
  assert.equal(uzun.length, HATA_ILETISI_EN_UZUN);
  assert.ok(uzun.endsWith("…") && !uzun.includes("\n"));
  // Anahtara benzeyen dizi ve verilen gizli değer maskelenir; ElevenLabs kimlikleri kalır
  const m = hataIletisi(e({ detail: { message: `key ${API_ANAHTARI.replace(/-/g, "")}0123456789abcdef0123 secret ${ARAC_GIZLI} agent agent_2101m8x97jbdfdkv1at8k61tn7pf` } }), [ARAC_GIZLI])!;
  assert.ok(!m.includes(ARAC_GIZLI) && !m.includes("SIZMAMALI"), m);
  assert.match(m, /agent_2101m8x97jbdfdkv1at8k61tn7pf/);
  assert.match(m, /\[gizli\]/);
  // ElevenLabs'in uzun snake_case alan adları maskelenmez (teşhis); sk_ anahtarı küçük harf ve alt çizgiyle de maskelenir
  assert.equal(
    hataIletisi(e({ detail: [{ loc: ["body", "conversation_config", "tts", "pronunciation_dictionary_locators", 0, "version_id"], msg: "Field required" }] }, 422)),
    "conversation_config.tts.pronunciation_dictionary_locators.0.version_id: Field required",
  );
  assert.equal(hataIletisi(e({ detail: { message: "Too many pronunciation_dictionary_locators" } })), "Too many pronunciation_dictionary_locators");
  assert.equal(hataIletisi(e({ detail: { message: `bad key sk_${"a".repeat(48)}` } })), "bad key [gizli]");
  assert.equal(hataIletisi(e({ detail: { message: `bad key sk_${"0123456789abcdef".repeat(3)}` } })), "bad key [gizli]");
  // Kurulumun DURDU satırı bu iletiyi kullanır; betiğin son yakalayıcısı gövde yazmaz
  assert.match(read("src/server/asistan-ses/kurulum.ts"), /const ileti = hataIletisi\(e, \[s\.aracGizlisi\]\);/);
});

test("kurulum SDK katmanı (PEL-5): yetim araç araması adıyla (search) ve sayfalı", async () => {
  const istekler: string[] = [];
  const sahteFetch = (async (girdi: string | URL | Request) => {
    const url = new URL(typeof girdi === "string" ? girdi : girdi instanceof URL ? girdi.href : girdi.url);
    istekler.push(`${url.pathname}?${url.searchParams.toString()}`);
    const sayfa2 = url.searchParams.get("cursor") === "c2";
    const arac = (id: string, name: string) => ({ id, tool_config: { type: "client", name, description: "d", parameters: { type: "object", properties: {} } }, access_info: { is_creator: true, creator_name: "x", creator_email: "x@ornek.test", role: "admin" }, usage_stats: { avg_latency_secs: 0 } });
    return new Response(JSON.stringify(sayfa2 ? { tools: [arac("tool_2", "ara")], has_more: false } : { tools: [arac("tool_1", "ara_genis")], has_more: true, next_cursor: "c2" }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const ist = sdkIstemcisi(new ElevenLabsClient({ apiKey: API_ANAHTARI, fetch: sahteFetch, maxRetries: 0 }));
  const r = await ist.adliAraclar("ara");
  assert.deepEqual(r.map((x) => [x.id, x.toolConfig.name]), [["tool_1", "ara_genis"], ["tool_2", "ara"]]);
  assert.deepEqual(istekler, ["/v1/convai/tools?search=ara&page_size=100", "/v1/convai/tools?search=ara&page_size=100&cursor=c2"]);
});

test("kapı para birimi (P6): başka para birimli şubenin kapsamında tutar taşıyan araç çalışmaz, kapalı metin döner; para dışı araç çalışır", async () => {
  const KE = { id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 4, country: "KE", currency: "KES" } as BranchRow;
  const AY: SesAraci = { name: "urun_karliligi", kapsam: "isletme", title: "Ürün kârlılığı", description: "x", inputSchema: z.object({ sube: z.string().optional() }).strict(), run: async () => ({}) };
  const w = kapiDunyasi(ROLLU);
  w.deps = { ...w.deps, subeler: async () => [...SUBELER, KE], araclar: () => [ARAC, VARDIYA, AY] };
  const kapali = { kapsam: "Nairobi", kapali: "Nairobi başka para birimiyle (KES) çalışıyor; ürün kârlılığı henüz bu para biriminde verilmiyor." };
  // Belirtecin kapsamı Nairobi: araç hiç çalışmaz, yanıt tek metin (tutar yok)
  let res = await aracIstegi(aracIstek(1, ["nairobi"], {}), "urun_karliligi", w.deps);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { tamam: true, arac: "urun_karliligi", veri: kapali });
  // "hepsi" kapsamında şube adıyla sorulursa da
  res = await aracIstegi(aracIstek(1, "hepsi", { sube: "Nairobi" }), "urun_karliligi", w.deps);
  assert.deepEqual(await res.json(), { tamam: true, arac: "urun_karliligi", veri: kapali });
  assert.equal(w.calisan, 0);
  // Para dışı araç (vardiya) Nairobi'de çalışır; Türk lirası şubesinde para aracı çalışır
  assert.equal((await aracIstegi(aracIstek(1, ["nairobi"], {}), "vardiya", w.deps)).status, 200);
  assert.equal((await aracIstegi(aracIstek(1, ["dogu"], {}), "urun_karliligi", w.deps)).status, 200);
  assert.equal(w.calisan, 2);
  // Şubenin para biriminde verilen araç (PN08: ay özeti "hazir") Nairobi'de çalışır
  const AY_OZETI: SesAraci = { name: "ay_ozeti", kapsam: "sube", title: "Ay özeti", description: "x", inputSchema: z.object({ sube: z.string().optional() }).strict(), run: async () => ({}) };
  w.deps = { ...w.deps, araclar: () => [ARAC, VARDIYA, AY, AY_OZETI] };
  assert.equal(paraKapisiHedefi("ay_ozeti", "nairobi", undefined, [...SUBELER, KE]), null);
  assert.equal((await aracIstegi(aracIstek(1, ["nairobi"], {}), "ay_ozeti", w.deps)).status, 200);
  assert.equal(w.calisan, 3);
});

test("kapı para birimi (P6): \"hepsi\" kapsamında şube adı aracın çözücüsüyle ayrışsa da (büyük harf, kimlik ile ad farklı, başıyla) para aracı yabancı şubede çalışmaz", async () => {
  const AY: SesAraci = { name: "urun_karliligi", kapsam: "isletme", title: "Ürün kârlılığı", description: "x", inputSchema: z.object({ sube: z.string().optional() }).strict(), run: async () => ({}) };
  for (const [ke, sorular] of [
    // Kimlik ile ad farklı: kullanıcı "Kenya'nın cirosu" der, ajan kimliği büyük ya da küçük harfle gönderir
    [{ id: "nairobi", name: "Nairobi Westlands" }, ["NAIROBI", "nairobi", "Nairobi Westlands", "nairobi westlands", "Nairobi"]],
    [{ id: "kenya", name: "Nairobi" }, ["Kenya", "KENYA", "kenya", "Nairobi", "NAİROBİ", "Nai"]],
  ] as const) {
    const KE = { ...ke, kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 4, country: "KE", currency: "KES" } as BranchRow;
    const w = kapiDunyasi(ROLLU);
    w.deps = { ...w.deps, subeler: async () => [...SUBELER, KE], araclar: () => [ARAC, VARDIYA, AY] };
    for (const sube of sorular) {
      const res = await aracIstegi(aracIstek(1, "hepsi", { sube }), "urun_karliligi", w.deps);
      assert.equal(res.status, 200, sube);
      assert.deepEqual(await res.json(), { tamam: true, arac: "urun_karliligi", veri: { kapsam: ke.name, kapali: `${ke.name} başka para birimiyle (KES) çalışıyor; ürün kârlılığı henüz bu para biriminde verilmiyor.` } }, sube);
    }
    assert.equal(w.calisan, 0, ke.id);
    // Türk lirası şubesinin adı ve "hepsi" araca gider
    assert.equal((await aracIstegi(aracIstek(1, "hepsi", { sube: "DOGU" }), "urun_karliligi", w.deps)).status, 200);
    assert.equal((await aracIstegi(aracIstek(1, "hepsi", { sube: "hepsi" }), "urun_karliligi", w.deps)).status, 200);
    assert.equal(w.calisan, 2, ke.id);
  }
});

test("kapı para birimi (P6): adın tutabileceği şubeler iki çözücünün birleşimi; boş ve \"Tümü\" adı hiçbir şube", () => {
  const KE = { id: "kenya", name: "Nairobi Westlands", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 4, country: "KE", currency: "KES" } as BranchRow;
  const liste = [...SUBELER, KE];
  const ids = (q: string) => subeAdaylari(q, liste).map((b) => b.id);
  assert.deepEqual(ids("KENYA"), ["kenya"]);
  assert.deepEqual(ids("nairobi"), ["kenya"]);
  assert.deepEqual(ids("Doğu"), ["dogu"]);
  assert.deepEqual(ids("eski"), ["eski"]);
  for (const q of ["", "  ", "hepsi", "Tümü", "tumu", "all"]) assert.deepEqual(ids(q), [], q);
  assert.equal(paraKapisiHedefi("urun_karliligi", ALL_BRANCHES, "KENYA", liste)?.hedef, "kenya");
  assert.equal(paraKapisiHedefi("vardiya", ALL_BRANCHES, "KENYA", liste), null);
  assert.equal(paraKapisiHedefi("urun_karliligi", ALL_BRANCHES, "Doğu", liste), null);
  assert.equal(paraKapisiHedefi("urun_karliligi", ALL_BRANCHES, undefined, liste), null);
  assert.equal(paraKapisiHedefi("urun_karliligi", "kenya", undefined, liste)?.hedef, "kenya");
  // Kümede ("Tümü") ad yine sorulur: yabancı para birimli şube kapıdan kaçmaz
  const kume = kumeKapsami(["dogu", "kenya"], false);
  assert.equal(paraKapisiHedefi("urun_karliligi", kume, "KENYA", liste)?.hedef, "kenya");
  assert.equal(paraKapisiHedefi("urun_karliligi", kume, "Doğu", liste), null);
  assert.equal(paraKapisiHedefi("urun_karliligi", kume, undefined, liste), null);
});
