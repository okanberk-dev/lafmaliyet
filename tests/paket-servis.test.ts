// Paket servis bağlantıları (docs/ASILPOS.md › Şube kurulumu › Paket servis bağlantıları), saf kurallar ve kaynak
// denetimi: alan listesi kasadakiyle aynı, değer kuralı kasanınkiyle aynı ve hata iletisi değeri taşımaz, eylemler yalnız
// yönetici, uç yalnız imzadaki kasanın şubesinin değerini verir, tablo yedeğe girmez. Kendiliğinden etkinleşme: kasanın
// raporu (`psurum`, `pdurum`) katı desenle çözülür, kartın satırı sade Türkçedir, eski kasa ve eski panel etkilenmez.
// Veritabanında: paket-servis-db.test.ts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  KASA_ALMADI_METNI,
  OTOMATIK_AC_BASLIGI,
  PAKET_SERVIS_ANAHTARLARI,
  PAKET_SERVIS_PLATFORMLARI,
  PDURUM_MAX,
  PDURUM_OGESI,
  PSURUM_DESENI,
  alanEtiketi,
  durumlariOku,
  kasaRaporuSatiri,
  paketServisDegeri,
  paketServisPlatformu,
  pdurumCoz,
  pdurumYaz,
  psurumCoz,
  raporZamani,
  YEMEKSEPETI_PLUGIN_ADRESI,
  YS_REMOTE_ID,
  yemeksepetiKimligiUret,
  yemeksepetiTalebi,
} from "../src/lib/asilpos/paket-servis";
import { KANAL_ALANI } from "../src/lib/asilpos/eski-adlar";
import { checkAsilposRequest } from "../src/lib/asilpos/request";
import { TABLE_RULES } from "../src/lib/backup/format";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, signedHeaders } from "../src/lib/karaoke/signature";

const read = (f: string) => readFileSync(f, "utf8");

test("alanlar kasanın CLOUD_KEY_GROUPS'u ile aynı ad, sıra ve etiketle (AsilPOS deposu, shared/baglanti.ts)", () => {
  // Kasadaki liste (CLOUD_KEY_GROUPS) ve etiketler (CONN_GROUPS); kasa yalnız bu adları tanır, değişirse ikisi birlikte
  assert.deepEqual(
    PAKET_SERVIS_PLATFORMLARI.map((p) => [p.id, p.label, p.fields.map((f) => f.key)]),
    [
      ["trendyol", "Trendyol", ["TRENDYOL_SUPPLIER_ID", "TRENDYOL_API_KEY", "TRENDYOL_API_SECRET", "TRENDYOL_EXECUTOR_EMAIL"]],
      ["yemeksepeti", "Yemeksepeti", ["YEMEKSEPETI_REMOTE_ID", "YEMEKSEPETI_RESTORAN_KODU"]],
      ["getir", "Getir Yemek", ["GETIR_APP_SECRET_KEY", "GETIR_RESTAURANT_SECRET_KEY"]],
    ],
  );
  const labels = Object.fromEntries(PAKET_SERVIS_PLATFORMLARI.flatMap((p) => p.fields.map((f) => [f.key, f.label])));
  assert.deepEqual(labels, {
    TRENDYOL_SUPPLIER_ID: "Satıcı no",
    TRENDYOL_API_KEY: "API anahtarı",
    TRENDYOL_API_SECRET: "Gizli anahtar",
    TRENDYOL_EXECUTOR_EMAIL: "İşlemi yapan e-posta",
    YEMEKSEPETI_REMOTE_ID: "POS kimliği",
    YEMEKSEPETI_RESTORAN_KODU: "Yemeksepeti restoran kodu",
    GETIR_APP_SECRET_KEY: "Uygulama anahtarı",
    GETIR_RESTAURANT_SECRET_KEY: "Restoran anahtarı",
  });
  assert.equal(PAKET_SERVIS_ANAHTARLARI.length, 8);
  // Çok restoranlı yapı: Yemeksepeti'nin kullanıcı adı, parolası ve Secret'ı entegratörün, şubede alanı yok
  const ys = paketServisPlatformu("yemeksepeti")!;
  assert.ok(ys.fields.every((f) => f.kind !== "secret" && "gorunur" in f && f.gorunur));
  assert.match(ys.note ?? "", /entegratöre \(NextGen Yazılım\)/);
  // Trendyol'un kendi ekranındaki etiket parantez içinde (sahip oradan kopyalar)
  const t = paketServisPlatformu("trendyol")!;
  assert.deepEqual(
    t.fields.map(alanEtiketi),
    ["Satıcı no (Satıcı ID (Cari ID))", "API anahtarı (API Key)", "Gizli anahtar (API Secret)", "İşlemi yapan e-posta"],
  );
  assert.match(t.note ?? "", /Entegrasyon Referans Kodu ve Token gerekmez/);
  // Getir (PS2-Getir): iki sır, API adresi yok (kasa sırları başka adrese göndermesin)
  const g = paketServisPlatformu("getir")!;
  assert.ok(g.fields.every((f) => f.kind === "secret"));
  assert.ok(!PAKET_SERVIS_ANAHTARLARI.includes("GETIR_API_URL"));
  assert.equal(paketServisPlatformu("uber"), null);
  // Sahibin "Uber" dediği Trendyol Go Yemek; doğrulanmamış "Uber Eats siparişleri de buradan" cümlesi ekranda yok
  assert.equal(t.desc, "Trendyol Go Yemek satıcı panelinden");
  assert.doesNotMatch(JSON.stringify(PAKET_SERVIS_PLATFORMLARI), /Uber/);
});

test("değer kuralı kasanınkiyle aynı; boş değer değiştirmez; hata iletisi değeri taşımaz", () => {
  const key = paketServisPlatformu("trendyol")!.fields[1];
  const url = { key: "X_URL", label: "Adres", kind: "url" } as const;
  assert.deepEqual(paketServisDegeri(key, "   "), { value: null });
  assert.deepEqual(paketServisDegeri(key, "  uydurma-anahtar-123  "), { value: "uydurma-anahtar-123" });
  const secret = "gizli deger-uydurma";
  for (const bad of [secret, `"${secret.replace(" ", "")}"`, `${secret.replace(" ", "")}\nikinci`, "x".repeat(501)]) {
    const r = paketServisDegeri(key, bad);
    assert.ok("error" in r, `reddedilir: ${bad.slice(0, 20)}`);
    assert.ok(!r.error.includes("uydurma") && !r.error.includes("xxxx"), `ileti değeri taşımaz: ${r.error}`);
    assert.ok(r.error.startsWith("API anahtarı:"), r.error);
  }
  assert.deepEqual(paketServisDegeri(url, "https://mw.ornek.invalid/"), { value: "https://mw.ornek.invalid" });
  assert.ok("error" in paketServisDegeri(url, "ftp://mw.ornek.invalid"));
  assert.ok("error" in paketServisDegeri(url, "mw.ornek.invalid"));
});

test("eylemler önce yönetici oturumunu ister; ekran yalnız kasası AsilPOS olan şubede", () => {
  const actions = read("src/server/actions/paket-servis.ts");
  const bodies = actions.split("export async function ").slice(1);
  // Kaydet, sil ve "kendiliğinden aç" işareti
  assert.deepEqual(bodies.map((b) => b.slice(0, b.indexOf("("))), ["savePaketServisBaglantisi", "deletePaketServisBaglantisi", "savePaketServisOtomatik", "uretYemeksepetiKimligiAction"]);
  for (const b of bodies) assert.match(b, /^\w+\([^)]*\) \{\s*return attempt\(async \(\) => \{\s*const me = await requireAdmin\((?:"sube")?\);/, b.slice(0, 40));
  const page = read("src/app/panel/subeler/[id]/page.tsx");
  assert.ok(page.search(/await requireAdmin\((?:"sube")?\);/) > 0);
  // Yabancı ve perakende şubede kart yok (KP-10, kartAcik); kafe Türkiye şubesinde koşul bugünkü gibi
  assert.match(page, /const paketServisHere = tillHere && branch\.posSource === "asilpos" && kartAcik\("paketServis"\);/);
  assert.match(page, /\{paketServis \? \(\s*<TurkceKart dil=\{dil\}>\s*<PaketServisCard view=\{paketServis\} \/>\s*<\/TurkceKart>\s*\) : null\}/);
  // Kart sır değerini hiç almaz: görünümdeki tek değer alanı yalnız sır olmayan (`gorunur`) alanlarda dolar
  const server = read("src/server/asilpos/paket-servis.ts");
  assert.match(server, /export interface PaketServisAlanGorunumu \{\s*key: string;[^}]*state: PaketServisDurumu;\s*updatedAt: string \| null;\s*updatedBy: string \| null;[^}]*value: string \| null;\s*\}/);
  assert.match(server, /const value = "gorunur" in f && f\.gorunur && giden && f\.key in giden\.anahtarlar \? giden\.anahtarlar\[f\.key\]! : null;/);
  // Görünümün üst düzeyi: şube, işaret ve platformlar (alan durumları ve hazır rapor satırı); değerlerin özeti (surum) yok
  const view = /export interface PaketServisGorunumu \{([\s\S]*?)\n\}/.exec(server)?.[1] ?? "";
  assert.deepEqual([...view.matchAll(/^  (\w+)[?]?:/gm)].map((m) => m[1]), ["branchId", "branchName", "otomatik", "platforms"]);
  assert.doesNotMatch(view, /surum|anahtarlar|sealed/);
});

test("uç: platform yalnız imzadaki kasanın şubesinin, sorgudaki şubenin değil; önbelleğe girmez; değer günlüğe yazılmaz", () => {
  const route = read("src/app/api/panel/pos/baglanti/route.ts");
  assert.match(route, /const branchId = caller\.branchId;[\s\S]*const dagitim = await paketServisDagitimi\(db, branchId\);/);
  assert.match(route, /\.\.\.\(dagitim \? \{ platform: dagitim \} : \{\}\)/);
  assert.match(route, /"Cache-Control": "no-store"/);
  const logs = route.match(/console\.\w+\([^;]*\);/g) ?? [];
  assert.ok(logs.length >= 1);
  // Günlük satırına yalnız kısa metinler girer: dağıtımın kendisi (değerler, özet) ve ham sorgu alanı girmez
  for (const l of logs) {
    assert.doesNotMatch(l, /dagitim|anahtarlar|kasaRaporu\.psurum|searchParams/, l);
    const vars = [...l.matchAll(/\$\{([^}]+)\}/g)].map((m) => m[1]);
    assert.deepEqual(vars, ["branchId", "sube", 'site ? "1" : "0"', 'uygulanan || "-"', 'out.surum || "-"', "psurum", 'pdurumYaz(kasaRaporu.durum) || "-"', "ksurumLog"], l);
  }
  // Günlükteki `psurum` özet değil, üç sabit sözcükten biri
  assert.match(route, /const psurum = kasaRaporu\.psurum === null \? "-" : kasaRaporu\.psurum === dagitim\?\.surum \? "guncel" : "eski";/);
});

test("uç: kasanın raporu katı desenle çözülür, yanıttan sonra ve yalnız imzadaki şubeye yazılır", () => {
  const route = read("src/app/api/panel/pos/baglanti/route.ts");
  assert.match(route, /const kasaRaporu = \{ psurum: psurumCoz\(url\.searchParams\.get\("psurum"\)\), durum: pdurumCoz\(url\.searchParams\.get\("pdurum"\)\) \};/);
  // Yazım yanıtı bekletmez (after) ve şube sorgudan değil imzadan (branchId = caller.branchId)
  assert.match(route, /if \(paketServisRaporuVar\(kasaRaporu\)\) after\(\(\) => notePaketServisRaporu\(db, branchId, kasaRaporu\)\);/);
  assert.doesNotMatch(route, /await notePaketServisRaporu/);
  // Sorgudan okunan alanlar: var olanlar, paket servisin iki alanı, kasanın sürümü (TUT-1 PR-6) ve mağaza stok seviyesi
  // (KP-46b; yalnız perakende ve stoğu açık şubede saklanır); başka alan okunmaz
  assert.deepEqual([...route.matchAll(/searchParams\.get\("(\w+)"\)/g)].map((m) => m[1]).sort(), ["kbuild", "kdil", "ksurum", "pdurum", "psurum", "stok", "sube", "uygulanan"]);
  // Yazan işlev hata fırlatmaz; günlüğe hatanın iletisi değil kodu düşer (sürücünün iletisi sorgunun değerlerini taşır)
  const server = read("src/server/asilpos/paket-servis.ts");
  const note = server.slice(server.indexOf("export async function notePaketServisRaporu"), server.indexOf("/** Kasaya giden bölüm"));
  assert.match(note, /try \{[\s\S]*\} catch \(e\) \{[\s\S]*console\.error\([^;]*\);\s*return false;/);
  assert.doesNotMatch(note, /e\.message|rapor\.psurum\b[^,]*`/);
  assert.doesNotMatch(note, /autoEnable/, "rapor \"kendiliğinden aç\" işaretine dokunmaz");
});

test("sözleşme: psurum ve pdurum desenleri (kasanın PR'ı aynı adlarla)", () => {
  assert.equal(PSURUM_DESENI.source, "^[0-9a-f]{16}$");
  assert.equal(PDURUM_OGESI.source, "^(trendyol|yemeksepeti|getir):(kapali|deneme|canli):(ok|bekliyor|yetki|ag|eksik|hata|merkez|kayit|elle)$");
  assert.equal(PDURUM_MAX, 200);
  assert.equal(OTOMATIK_AC_BASLIGI, "Anahtar gelince platformu kendiliğinden aç");
});

test("psurum: yalnız 16 onaltılık; bozuk, kısa, büyük harfli ya da boş alan yok sayılır", () => {
  assert.equal(psurumCoz("0123456789abcdef"), "0123456789abcdef");
  for (const bad of [null, undefined, "", "0123456789abcde", "0123456789abcdef0", "0123456789ABCDEF", "0123456789abcdeg", " 0123456789abcdef", "0123456789abcdef\n", "gizli-deger-uydurma"]) {
    assert.equal(psurumCoz(bad), null, JSON.stringify(bad));
  }
});

test("pdurum: desene uyan öğeler alınır; bozuk ve bilinmeyen öğe yok sayılır, hata fırlatılmaz", () => {
  assert.deepEqual(pdurumCoz("trendyol:canli:ok,yemeksepeti:kapali:yetki"), { trendyol: { mod: "canli", sonuc: "ok" }, yemeksepeti: { mod: "kapali", sonuc: "yetki" } });
  // Her mod ve her sonuç tanınır
  for (const mod of ["kapali", "deneme", "canli"]) {
    for (const sonuc of ["ok", "bekliyor", "yetki", "ag", "eksik", "hata", "merkez", "kayit", "elle"]) {
      assert.deepEqual(pdurumCoz(`trendyol:${mod}:${sonuc}`), { trendyol: { mod, sonuc } });
    }
  }
  // Bozuk öğe atılır, yanındaki geçerli öğe kalır
  assert.deepEqual(pdurumCoz("trendyol:canli:ok,uber:canli:ok,yemeksepeti:acik:ok,yemeksepeti:kapali:bilinmiyor,,x"), { trendyol: { mod: "canli", sonuc: "ok" } });
  // Getir (PS2-Getir, kasa 0.28): tanınır
  assert.deepEqual(pdurumCoz("getir:kapali:yetki"), { getir: { mod: "kapali", sonuc: "yetki" } });
  // Aynı platform iki kez: ilki
  assert.deepEqual(pdurumCoz("trendyol:kapali:ag,trendyol:canli:ok"), { trendyol: { mod: "kapali", sonuc: "ag" } });
  // Serbest metin, değer, boşluk, büyük harf, fazladan parça: hiçbiri geçmez
  for (const bad of [null, undefined, "", "trendyol", "trendyol:canli", "trendyol:canli:ok:fazla", "Trendyol:canli:ok", "trendyol:canli:OK", " trendyol:canli:ok", "trendyol:canli:ok ", "trendyol:canli:401 Unauthorized", "trendyol:canli:gizli-deger-uydurma", "trendyol;canli;ok", "{}", "__proto__:canli:ok", "constructor:canli:ok"]) {
    assert.deepEqual(pdurumCoz(bad), {}, JSON.stringify(bad));
  }
  // 200 karakterden uzun alan tümüyle yok sayılır (kesilmez)
  const uzun = `trendyol:canli:ok,${"x".repeat(PDURUM_MAX)}`;
  assert.ok(uzun.length > PDURUM_MAX);
  assert.deepEqual(pdurumCoz(uzun), {});
  assert.deepEqual(pdurumCoz(`trendyol:canli:ok,${"x".repeat(PDURUM_MAX - 18)}`), { trendyol: { mod: "canli", sonuc: "ok" } }, "tam 200 karakter okunur");
  // Yazım: platform sırasıyla, yalnız sabit kodlar
  assert.equal(pdurumYaz(pdurumCoz("yemeksepeti:kapali:yetki,trendyol:canli:ok,getir:canli:ok")), "trendyol:canli:ok,yemeksepeti:kapali:yetki,getir:canli:ok");
  assert.equal(pdurumYaz({}), "");
  // Saklanan kaydın okunuşu da aynı süzgeçten geçer
  assert.deepEqual(durumlariOku({ trendyol: { mod: "canli", sonuc: "ok" }, uber: { mod: "canli", sonuc: "ok" }, yemeksepeti: { mod: "x", sonuc: "ok" } }), { trendyol: { mod: "canli", sonuc: "ok" } });
  for (const bad of [null, undefined, "trendyol:canli:ok", 7, [], [{ mod: "canli", sonuc: "ok" }], { trendyol: null }, { trendyol: "canli:ok" }]) assert.deepEqual(durumlariOku(bad), {}, JSON.stringify(bad));
});

test("kartın satırı: kasa aldı mı, mod ve sınama sonucu, zamanı; sade Türkçe", () => {
  const now = new Date("2026-11-29T13:00:00Z"); // İstanbul 16:00
  const at = new Date("2026-11-29T12:42:00Z"); // İstanbul 15:42
  const satir = (durum: { mod: string; sonuc: string } | null, o: { guncel?: boolean; otomatik?: boolean; kayitli?: boolean } = {}) =>
    kasaRaporuSatiri({ kayitli: o.kayitli ?? true, rapor: { at, guncel: o.guncel ?? true, durum: durum as never }, otomatik: o.otomatik ?? true, now });
  // Panelde bu platformun kasaya giden değeri yoksa satır yok
  assert.equal(satir({ mod: "canli", sonuc: "ok" }, { kayitli: false }), null);
  // Rapor yok ya da önceki değerlerle: kasa henüz almadı
  assert.deepEqual(kasaRaporuSatiri({ kayitli: true, rapor: null, otomatik: true, now }), { metin: KASA_ALMADI_METNI, ton: "gray" });
  assert.deepEqual(satir({ mod: "canli", sonuc: "ok" }, { guncel: false }), { metin: KASA_ALMADI_METNI, ton: "gray" });
  assert.match(KASA_ALMADI_METNI, /^Kasa henüz almadı: en geç 10 dakikada alır/);
  assert.match(KASA_ALMADI_METNI, /kasa programı güncel değilse güncellemeden sonra$/);
  // Sözleşmedeki örnekler
  assert.deepEqual(satir({ mod: "canli", sonuc: "ok" }), { metin: "Kasa aldı · bağlantı kuruldu, platform açık (15:42)", ton: "green" });
  assert.deepEqual(satir({ mod: "kapali", sonuc: "yetki" }), { metin: "Kasa aldı · platform bilgileri kabul etmedi; değerleri kontrol edin (15:42)", ton: "red" });
  // Bağlantı kuruldu ama platform açık değil: nedeni söylenir
  assert.deepEqual(satir({ mod: "kapali", sonuc: "ok" }, { otomatik: false }), {
    metin: "Kasa aldı · bağlantı kuruldu, platform kapalı: kendiliğinden açma kapalı; kasada Yönetim › Paket platformları'ndan açılır (15:42)",
    ton: "amber",
  });
  assert.equal(satir({ mod: "kapali", sonuc: "ok" })?.metin, "Kasa aldı · bağlantı kuruldu, platform kapalı: kasada Yönetim › Paket platformları'ndan açılır (15:42)");
  assert.equal(satir({ mod: "deneme", sonuc: "ok" })?.metin, "Kasa aldı · bağlantı kuruldu, platform deneme modunda: deneme modundaki platform kendiliğinden açılmaz (15:42)");
  // Öbür sonuçlar
  assert.deepEqual(satir({ mod: "kapali", sonuc: "bekliyor" }), { metin: "Kasa aldı · bağlantı henüz sınanmadı (15:42)", ton: "gray" });
  assert.deepEqual(satir({ mod: "kapali", sonuc: "ag" }), { metin: "Kasa aldı · platforma ulaşılamadı; kasa 10 dakikada bir yeniden dener (15:42)", ton: "amber" });
  assert.deepEqual(satir({ mod: "kapali", sonuc: "eksik" }), { metin: "Kasa aldı · zorunlu alan eksik; bütün alanları doldurun (15:42)", ton: "red" });
  assert.deepEqual(satir({ mod: "kapali", sonuc: "hata" }), { metin: "Kasa aldı · bağlantı sınanırken hata oldu; değerleri kontrol edin (15:42)", ton: "red" });
  assert.deepEqual(satir({ mod: "kapali", sonuc: "elle" }), { metin: "Kasa aldı · platform kasada elle kapatıldı; kendiliğinden yeniden açılmaz (kasada açın) (15:42)", ton: "amber" });
  // Sınama geçmedi ama platform zaten açık (önceki değerlerle açılmıştı): mod da söylenir
  assert.equal(satir({ mod: "canli", sonuc: "yetki" })?.metin, "Kasa aldı · platform bilgileri kabul etmedi; değerleri kontrol edin; platform açık (15:42)");
  assert.equal(satir({ mod: "deneme", sonuc: "ag" })?.metin, "Kasa aldı · platforma ulaşılamadı; kasa 10 dakikada bir yeniden dener; platform deneme modunda (15:42)");
  // Kasa değerleri aldı ama bu platformu listelemedi
  assert.deepEqual(satir(null), { metin: "Kasa aldı · bu platformun durumunu henüz bildirmedi (15:42)", ton: "gray" });
  // Getir'i bildirmeyen kasa (0.28'den önce): panelden almıyor olabilir (kasa değerleri süzgeçte atar)
  assert.deepEqual(kasaRaporuSatiri({ platform: "getir", kayitli: true, rapor: { at, guncel: true, durum: null }, otomatik: true, now }), {
    metin: "Kasa aldı · Getir durumunu bildirmedi: kasa programı Getir'i panelden almıyor olabilir, güncellenince sınar (15:42)",
    ton: "amber",
  });
  // Zaman: bugünse saat, değilse günüyle (İstanbul saati; gece yarısından sonraki rapor ertesi günün)
  assert.equal(raporZamani(at, now), "15:42");
  assert.equal(raporZamani(new Date("2026-11-28T20:10:00Z"), now), "28.11.2026 23:10");
  assert.equal(raporZamani(new Date("2026-11-28T21:30:00Z"), now), "00:30", "İstanbul'da 29 Kasım 00:30: bugün");
});

test("eski sürümler: imza sorgunun tamamını kapsar (eski panel yeni alanlı isteği doğrular); eski kasa yeni alanı okumaz", () => {
  // Kasa imzayı gönderdiği adresle atar: yeni sorgu alanları imzaya girer, panel aynı adresten doğrular. Eski panel
  // (yalnız `sube` ve `uygulanan` okuyan) alanları yok sayar, imza yine tutar
  const key = "uydurma-kasa-anahtari-0123456789-abcdefghijkl";
  const url = new URL("https://ladmin.ornek.invalid/api/panel/pos/baglanti?sube=marina&uygulanan=0123456789abcdef&psurum=fedcba9876543210&pdurum=trendyol:canli:ok,yemeksepeti:kapali:yetki");
  const now = Date.UTC(2026, 10, 29, 12, 0, 0);
  const h = signedHeaders(key, "GET", url, "", now) as Record<string, string>;
  const check = (u: URL) => checkAsilposRequest({ secret: key, method: "GET", url: u, body: "", timestamp: h[TIMESTAMP_HEADER], signature: h[SIGNATURE_HEADER], maxBytes: 0, now });
  assert.deepEqual(check(url), { ok: true });
  // Yüzde kodlu yazım (":" ve ",") aynı imzayı verir: iki taraf sorguyu çözülmüş hâliyle imzalar
  assert.deepEqual(check(new URL(url.href.replace(/:(?=canli|kapali|ok|yetki)/g, "%3A").replace(",yemeksepeti", "%2Cyemeksepeti"))), { ok: true });
  // Alan yolda değişirse imza tutmaz (rapor başkasınca değiştirilemez)
  const tampered = new URL(url.href.replace("kapali:yetki", "canli:ok"));
  assert.deepEqual(check(tampered), { ok: false, status: 401, error: "unauthorized" });
  // Yanıt: `platform` ve `otomatik` var olan alanların yanına eklenir; adları değişmedi (eski kasa yalnız ok, surum,
  // baglanti okur: AsilPOS deposu server/sync/baglanti-dagitim.ts › dagitimFarki)
  const route = read("src/app/api/panel/pos/baglanti/route.ts");
  // (30 Kasım 2026: `menu` de aynı kuralla eklendi, tests/kasa-menu-ucu.test.ts; 11 Aralık 2026: mağaza stoğunun `stok`'u en
  // sonda, KP-46b; eski alanlar yerinde ve aynı sırada)
  assert.match(route, /Response\.json\(\{ ok: true, \.\.\.out, \.\.\.\(dagitim \? \{ platform: dagitim \} : \{\}\), \.\.\.\(menu \? \{ menu \} : \{\}\), \.\.\.\(modpos \? \{ modpos \} : \{\}\), \.\.\.\(ozellikler \? \{ ozellikler \} : \{\}\), \.\.\.\(kimlik \? \{ kimlik \} : \{\}\), \.\.\.\(profil \? \{ profil \} : \{\}\), \.\.\.\(stok \? \{ stok \} : \{\}\), \.\.\.\(kisiler \? \{ kisiDilleri: kisiler \} : \{\}\) \}, \{ headers: NO_STORE \}\)/);
  const server = read("src/server/asilpos/paket-servis.ts");
  assert.match(server, /return \{ sube: branchId, surum: giden\.surum, anahtarlar: giden\.anahtarlar, otomatik \};/);
  // `otomatik` özete girmez: özet yalnız değerlerden
  assert.match(server, /return \{ surum: createHash\("sha256"\)\.update\(JSON\.stringify\(sorted\)\)\.digest\("hex"\)\.slice\(0, 16\), anahtarlar: sorted \};/);
});

test("yedek: paket servis tablosu dosyaya yazılmaz (şifreli, başka AUTH_SECRET'la açılmaz); işaret girer, kasanın raporu girmez", () => {
  assert.ok(TABLE_RULES.pos_platform_keys?.skip);
  assert.deepEqual(TABLE_RULES.pos_platform_state, { dropColumns: ["reported_surum", "reported_status", "reported_at"] });
});

test("göç 0103: iki tablo tek göçte, main'in 0102'sinin ardında; işaretin varsayılanı açık", () => {
  const sql = read("drizzle/0103_paket_servis_anahtarlari.sql");
  assert.match(sql, /CREATE TABLE "pos_platform_keys" \(/);
  assert.match(sql, /CREATE TABLE "pos_platform_state" \(\s*"branch_id" text PRIMARY KEY NOT NULL,\s*"auto_enable" boolean DEFAULT true NOT NULL,\s*"reported_surum" text,\s*"reported_status" jsonb,\s*"reported_at" timestamp with time zone\s*\);/);
  // Şube silinince ikisi de gider; var olan tabloya dokunulmaz (eski sürümün kodu etkilenmez)
  assert.equal([...sql.matchAll(/REFERENCES "public"\."branches"\("id"\) ON DELETE cascade/g)].length, 2);
  assert.doesNotMatch(sql, /ALTER TABLE "(?!pos_platform_(keys|state)")|DROP |^(UPDATE|DELETE|INSERT) /m);
  const journal = JSON.parse(read("drizzle/meta/_journal.json")) as { entries: { idx: number; tag: string }[] };
  assert.deepEqual(journal.entries.filter((e) => e.idx >= 102 && e.idx <= 103).map((e) => [e.idx, e.tag]), [[102, "0102_yeni_sube_sitesiz"], [103, "0103_paket_servis_anahtarlari"]]);
});

test("Yemeksepeti: tek plugin adresi, POS kimliği üretimi, Delivery Hero talebi ve merkez sonuçları", () => {
  assert.equal(YEMEKSEPETI_PLUGIN_ADRESI, `https://${KANAL_ALANI}/api/yemeksepeti`);
  const sifir = (n: number) => new Uint8Array(n);
  assert.equal(yemeksepetiKimligiUret("tuzla", sifir), "ASILPOS-TUZLA-AAAAAA");
  assert.equal(yemeksepetiKimligiUret("Kadıköy-2", (n) => new Uint8Array(n).fill(33)), "ASILPOS-KADIKOY2-BBBBBB");
  const id = yemeksepetiKimligiUret("marina");
  assert.match(id, /^ASILPOS-MARINA-[A-HJ-NP-Z2-9]{6}$/);
  assert.match(id, YS_REMOTE_ID);
  assert.notEqual(yemeksepetiKimligiUret("marina"), id);
  // Desen: geçersiz kimlik ve kod reddedilir, ileti değeri taşımaz
  const [kimlik, kod] = paketServisPlatformu("yemeksepeti")!.fields;
  assert.deepEqual(paketServisDegeri(kimlik, "ASILPOS-TUZLA-K7M3QX"), { value: "ASILPOS-TUZLA-K7M3QX" });
  for (const bad of ["ab", "a/b-uydurma", "x".repeat(65)]) assert.ok("error" in paketServisDegeri(kimlik, bad));
  assert.deepEqual(paketServisDegeri(kod, "a83x"), { value: "a83x" });
  assert.ok("error" in paketServisDegeri(kod, "a83x_uydurma"));
  const t = yemeksepetiTalebi({ restoran: "L'Affogato Tuzla", kod: "a83x", adres: "Örnek Mah. 1", remoteId: "ASILPOS-TUZLA-K7M3QX" });
  assert.equal(t.alici, "pos-tr-support@deliveryhero.com");
  assert.equal(t.konu, "POS entegrasyonu talebi: L'Affogato Tuzla (a83x)");
  for (const parca of ["Restoran adı: L'Affogato Tuzla", "Yemeksepeti restoran kodu: a83x", "Adres: Örnek Mah. 1", "POS kimliği (remoteId): ASILPOS-TUZLA-K7M3QX", "Entegratör: NextGen Yazılım", `Plugin adresi: https://${KANAL_ALANI}/api/yemeksepeti`, "Indirect Flow"]) assert.ok(t.metin.includes(parca), parca);
  assert.match(yemeksepetiTalebi({ restoran: " ", kod: null, adres: " ", remoteId: "X-1" }).metin, /\[restoranın Yemeksepeti'ndeki adı\][\s\S]*\[Yemeksepeti restoran kodu\][\s\S]*\[restoranın açık adresi\]/);
  // Yemeksepeti'nde reddeden entegratörün merkezdeki bilgileri; merkez eksikse sarı, başka şubeye kayıtlı kırmızı
  const now = new Date("2026-11-29T12:42:00Z");
  const ys = (sonuc: "yetki" | "eksik" | "merkez" | "kayit") => kasaRaporuSatiri({ platform: "yemeksepeti", kayitli: true, rapor: { at: now, guncel: true, durum: { mod: "kapali", sonuc } }, otomatik: true, now });
  assert.match(ys("yetki")!.metin, /entegratör bilgilerini kabul etmedi; AsilPOS Uzaktan/);
  assert.match(ys("eksik")!.metin, /POS kimliği eksik/);
  assert.deepEqual([ys("merkez")!.ton, ys("kayit")!.ton], ["amber", "red"]);
  assert.match(ys("merkez")!.metin, /AsilPOS Uzaktan'da henüz tanımlı değil/);
  assert.match(ys("kayit")!.metin, /başka bir şubeye kayıtlı/);
});
