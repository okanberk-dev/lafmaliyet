// Asistanın (ElevenLabs ajanı) PEL-3'ü: panelin sağ panosundaki "Sesli asistan" sekmesi (docs/ASISTAN-SES.md › Ekran).
// Sekmenin görünürlüğü oturum ucunun kurallarıyla aynı (personel hiçbir koşulda, deneme modunda yalnız yönetici ve
// deneme şubesi, ayar kapalıyken yok), istemci araçları (sayfaAc yalnız rolün açabildiği panel yolu; formDoldur
// kaydetmez, parola / PIN / gizli alana yazmaz; kartiGoster), oturum yanıtının işlenmesi (belirteç günlüğe, konsola ve
// tarayıcı deposuna yazılmaz; hata metinleri), ElevenLabs paketi kapalıyken yüklenmez, ses işleme modülleri kurulu
// sürümle aynı, ElevenLabs'in istemci aracı tanımı. Veritabanı, ağ ve tarayıcı yok.
// Çalıştırma: npx tsx --test tests/asistan-ses-pel3.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { ISTEMCI_ARAC_ADLARI, ISTEMCI_ARAC_TANIMLARI, ARAC_METINLERI, alanSec, alanYasakMi, istemciAraclari, sayfaAcKarari, type FormAlani, type IstemciOrtami } from "../src/lib/asistan-ses/istemci-araclari";
import {
  baslatSecenekleri,
  gezinmeHedefi,
  kalanSure,
  MIKROFON_HATA_METINLERI,
  mikrofonHataMetni,
  mikrofonIzniAl,
  oturumHataMetni,
  oturumIste,
  oturumOzeti,
  SES_ISLEME_YOLLARI,
  SESLI_AG_HATASI,
  SESLI_HATA_METINLERI,
  sesliDestekli,
} from "../src/lib/asistan-ses/istemci";
import type { BranchRow } from "../src/lib/branches";
import type { Role } from "../src/lib/constants";
import { VARSAYILAN_ASISTAN_SES_AYARI, type AsistanSesAyari } from "../src/server/asistan-ses/bayrak";
import { sesliSekmeKarari, type GorunumDeps } from "../src/server/asistan-ses/gorunum";
import { istemciAracTanimlari } from "../src/server/asistan-ses/istemci-tanimi";
import type { SesKullanici } from "../src/server/asistan-ses/kapi";
import { sdkIstemciAracGovdesi } from "../src/server/asistan-ses/kurulum";
import { OTURUM_METINLERI } from "../src/server/asistan-ses/oturum";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = turkceKaynak;
/** Yorumlar atılmış kaynak (yorumdaki sözcükler denetime girmesin) */
const kod = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'])\/\/.*$/gm, "$1");

const ENV = {
  AGENT_TOOL_SECRET: "arac-gizli-degeri-en-az-otuz-iki-karakter-uzun-1",
  AGENT_SESSION_SECRET: "oturum-imza-anahtari-en-az-otuz-iki-karakter-uzun-2",
  ELEVENLABS_API_KEY: "sk_sahte",
  ELEVENLABS_PANEL_AGENT_ID: "agent_panel_ornek_0001",
};

const sube = (id: string, name: string, active = true): BranchRow => ({ id, name, kind: "kafe", posSource: "asilpos", active, openedOn: null, sortOrder: 0 }) as unknown as BranchRow;
const SUBELER = [sube("deneme", "Deneme Şubesi"), sube("ikinci", "İkinci Şube"), sube("eski", "Eski", false)];

const kisi = (id: number, role: Role, over: Partial<SesKullanici> = {}): SesKullanici => ({ id, name: `Kişi ${id}`, role, active: true, sessionVersion: 1, branchId: role === "manager" ? "ikinci" : null, branchActive: role === "manager" ? true : null, sinirli: false, ...over });
const KISILER: Record<number, SesKullanici> = { 1: kisi(1, "admin"), 2: kisi(2, "manager"), 3: kisi(3, "accountant"), 4: kisi(4, "staff"), 5: kisi(5, "admin", { active: false }) };

const DENEME: AsistanSesAyari = { ...VARSAYILAN_ASISTAN_SES_AYARI, roller: ["admin"], enabled: true, deneme: true, denemeSubesi: "deneme" };
const ACIK_ROLLU: AsistanSesAyari = { ...DENEME, deneme: false, roller: ["admin", "manager"] };

function deps(ayar: AsistanSesAyari, over: Partial<GorunumDeps> = {}): GorunumDeps {
  return { env: ENV, ayar: async () => ayar, kullanici: async (id) => KISILER[id] ?? null, subeler: async () => SUBELER, ...over };
}

// ---------------------------------------------------------------- görünürlük

test("sekme: personel HİÇBİR koşulda görmez (deneme açık ya da kapalı, ayarda roller ne olursa olsun)", async () => {
  const ayarlar: AsistanSesAyari[] = [DENEME, ACIK_ROLLU, { ...ACIK_ROLLU, roller: ["admin", "manager", "staff" as never] }, { ...DENEME, mikrofon: true }];
  for (const a of ayarlar) assert.equal(await sesliSekmeKarari(deps(a), 4), null, JSON.stringify(a));
});

test("sekme: ayar kapalı, ortam eksik ya da ajan kimliği yoksa kimse görmez; ayar okunamazsa da yok", async () => {
  assert.equal(await sesliSekmeKarari(deps({ ...DENEME, enabled: false }), 1), null, "Ayarlar'da kapalı");
  assert.equal(await sesliSekmeKarari(deps(DENEME, { env: { ...ENV, ELEVENLABS_PANEL_AGENT_ID: "" } }), 1), null, "ajan kimliği yok");
  assert.equal(await sesliSekmeKarari(deps(DENEME, { env: { ...ENV, ELEVENLABS_API_KEY: undefined } }), 1), null, "API anahtarı yok");
  assert.equal(await sesliSekmeKarari(deps(DENEME, { env: { ...ENV, AGENT_SESSION_SECRET: "kisa" } }), 1), null, "oturum anahtarı kısa");
  const sessiz = console.error;
  console.error = () => {};
  try {
    assert.equal(await sesliSekmeKarari(deps(DENEME, { ayar: async () => Promise.reject(new Error("db")) }), 1), null, "ayar okunamadı");
    assert.equal(await sesliSekmeKarari(deps(DENEME, { kullanici: async () => Promise.reject(new Error("db")) }), 1), null, "kişi okunamadı: kabuk düşmez");
  } finally {
    console.error = sessiz;
  }
});

test("sekme: deneme modunda yalnız yönetici ve yalnız deneme şubesi; şube seçilmemiş ya da kapalıysa yok", async () => {
  assert.deepEqual(await sesliSekmeKarari(deps(DENEME), 1), { rol: "admin", mikrofon: false, deneme: true, kapsamAdi: "Deneme Şubesi" });
  for (const uid of [2, 3]) assert.equal(await sesliSekmeKarari(deps(DENEME), uid), null, `deneme: rol ${uid}`);
  assert.equal(await sesliSekmeKarari(deps({ ...DENEME, denemeSubesi: null }), 1), null, "deneme şubesi seçilmemiş");
  assert.equal(await sesliSekmeKarari(deps({ ...DENEME, denemeSubesi: "eski" }), 1), null, "deneme şubesi kapalı");
  assert.equal(await sesliSekmeKarari(deps(DENEME), 5), null, "pasif hesap");
  assert.equal(await sesliSekmeKarari(deps(DENEME), 99), null, "olmayan hesap");
  // Mikrofon ayarı ekrana geçer (bas-konuş düğmesi)
  assert.equal((await sesliSekmeKarari(deps({ ...DENEME, mikrofon: true }), 1))?.mikrofon, true);
});

test("sekme: deneme kapalıyken ayardaki roller; müdür kendi şubesi, yönetici bütün şubeler; şubesiz müdür ve kaldırılan muhasebeci yok", async () => {
  assert.deepEqual(await sesliSekmeKarari(deps(ACIK_ROLLU), 2), { rol: "manager", mikrofon: false, deneme: false, kapsamAdi: "İkinci Şube" });
  assert.deepEqual(await sesliSekmeKarari(deps(ACIK_ROLLU), 1), { rol: "admin", mikrofon: false, deneme: false, kapsamAdi: null });
  assert.equal(await sesliSekmeKarari(deps({ ...ACIK_ROLLU, roller: ["admin", "manager", "accountant" as "admin"] }), 3), null, "kaldırılan muhasebeci");
  assert.equal(await sesliSekmeKarari(deps({ ...ACIK_ROLLU, roller: ["admin"] }), 2), null, "müdür listede değil");
  assert.equal(await sesliSekmeKarari(deps({ ...ACIK_ROLLU, roller: ["manager"] }), 1), null, "yönetici listeden çıkarıldı");
  const subesiz = deps(ACIK_ROLLU, { kullanici: async () => kisi(2, "manager", { branchId: null, branchActive: null }) });
  assert.equal(await sesliSekmeKarari(subesiz, 2), null, "şubesiz müdür");
});

test("sekme: karar oturum ucunun kurallarından türer (kod kopyası yok); kapı yalnız yöneticide çizer, ElevenLabs kodu yalnız izinliyken ve görüşmede yüklenir", () => {
  const gorunum = kod("src/server/asistan-ses/gorunum.ts");
  assert.match(gorunum, /oturumIzni\(ayar, await deps\.kullanici\(userId\)/);
  assert.match(gorunum, /asistanSesAyariOku\(deps\.env, deps\.ayar\)/);
  assert.doesNotMatch(gorunum, /"staff"|role ===|deneme \?/, "rol kuralı burada yeniden yazılmaz");
  const oturum = kod("src/server/asistan-ses/oturum.ts");
  assert.match(oturum, /const izin = await oturumIzni\(ayar, await deps\.kullanici\(ben\.id\), deps\.subeler\);/);
  assert.match(oturum, /if \(k\.role === "staff"\) return \{ ok: false, status: 403, metin: OTURUM_METINLERI\.personel/);
  assert.match(oturum, /if \(!asistanRoluIzinli\(ayar, k\.role\)\)/);
  // Kapı: yönetici, ASISTAN_KAPALI değil; sekme kararı sunucuda. Müdürün asistanı (AS1-6) sesli sekmesiz döner: karar
  // yalnız bütün şubeleri gören yöneticide okunur (müdüre ve şubelerle sınırlı yöneticiye sekme ayrı adım)
  const kapi = kod("src/components/panel/assistant/assistant-gate.tsx");
  assert.match(kapi, /if \(!user \|\| \(user\.role !== "admin" && user\.role !== "manager"\)\) return null;/);
  assert.match(kapi, /if \(user\.role === "manager" \|\| kapsamliMi\(user\)\)\s*return \(\s*<DilKoku>\s*<PanelAssistant /);
  assert.ok(kapi.indexOf('if (user.role === "manager" || kapsamliMi(user))') < kapi.indexOf("const sesli = await sesliSekmeKarari("), "müdür ve sınırlı yönetici sekme kararından önce döner");
  assert.doesNotMatch(kapi.slice(kapi.indexOf('if (user.role === "manager" || kapsamliMi(user))'), kapi.indexOf("const sesli")), /sesli=/);
  assert.match(kapi, /const sesli = await sesliSekmeKarari\(/);
  // Pano: sekme yalnız `sesli` doluyken, bileşen yalnız seçilince (next/dynamic), paket yalnız görüşmede (import())
  const pano = kod("src/components/panel/assistant/panel-assistant.tsx");
  assert.match(pano, /const SesliAsistan = dynamic\(\(\) => import\("\.\/sesli-asistan"\)\.then\(\(m\) => m\.SesliAsistan\), \{ ssr: false \}\);/);
  assert.match(pano, /\{sesli \? \(\s*<div className="[^"]*">\s*<div role="tablist"/);
  assert.match(pano, /\{sesli && sesliYuklendi \? \(/);
  assert.doesNotMatch(pano, /@elevenlabs|from "\.\/sesli-asistan"/, "pano ElevenLabs'i ve sekmeyi doğrudan içe aktarmaz");
  const sekme = kod("src/components/panel/assistant/sesli-asistan.tsx");
  assert.match(sekme, /await import\("@elevenlabs\/client"\)/);
  assert.doesNotMatch(sekme, /^import .*@elevenlabs/m, "ElevenLabs paketi dosya başında içe aktarılmaz");
  // ElevenLabs paketini başka hiçbir dosya içe aktarmaz
  for (const f of ["src/components/panel/assistant/sesli-dom.ts", "src/lib/asistan-ses/istemci.ts", "src/lib/asistan-ses/istemci-araclari.ts", "src/components/panel/assistant/op-card.tsx"]) {
    assert.doesNotMatch(read(f), /@elevenlabs\/client/, f);
  }
  // Sekme tam sürümle eklenmiş paket
  const pkg = JSON.parse(read("package.json")) as { dependencies: Record<string, string> };
  assert.match(pkg.dependencies["@elevenlabs/client"], /^\d+\.\d+\.\d+$/, "tam sürüm (^ yok)");
});

// ---------------------------------------------------------------- sayfaAc

test("sayfaAc: dış adres, protokol, //, ters bölü, .., /api ve panel dışı yol reddedilir", () => {
  const kotu = [
    "https://kotu.example/panel",
    "//kotu.example/panel",
    "javascript:alert(1)",
    "data:text/html,x",
    "/api/asistan-ses/oturum",
    "/api",
    "/giris",
    "/",
    "panel/kasa",
    "/panel/../api/x",
    "/panel/%2e%2e/api",
    "/panel\\..\\api",
    "/panel//kotu.example",
    "/panelx",
    "/panel/kasa?next=//kotu",
    " /panel/\nkasa",
    "",
  ];
  for (const y of kotu) {
    const k = sayfaAcKarari("admin", y);
    assert.equal(k.ok, false, y);
    if (!k.ok) assert.equal(k.metin, ARAC_METINLERI.yolGecersiz, y);
  }
});

test("sayfaAc: yalnız rolün açabildiği panel yolu (openableHref); sorgu ve çapa korunur", () => {
  assert.deepEqual(sayfaAcKarari("admin", "/panel/kasa"), { ok: true, yol: "/panel/kasa" });
  assert.deepEqual(sayfaAcKarari("admin", "/panel/harcamalar?ay=2026-11#liste"), { ok: true, yol: "/panel/harcamalar?ay=2026-11#liste" });
  assert.deepEqual(sayfaAcKarari("admin", "/panel"), { ok: true, yol: "/panel" });
  // Müdür ve muhasebeci Ayarlar'ı açamaz
  for (const rol of ["manager", "accountant", "staff"] as const) {
    const k = sayfaAcKarari(rol, "/panel/ayarlar");
    assert.equal(k.ok, false, rol);
    if (!k.ok) assert.equal(k.metin, ARAC_METINLERI.yolIzinsiz);
  }
  assert.equal(sayfaAcKarari("staff", "/panel/maaslar").ok, false, "personel maaş görmez");
});

test("sayfaAc aracı: girdi zod'la; ret yönlendirmez, geçerli yol yönlendiricisiyle", async () => {
  const gidilen: string[] = [];
  const araclar = istemciAraclari(ortam({ git: (y) => gidilen.push(y) }));
  assert.equal(await araclar.sayfaAc({ yol: "https://kotu.example" }), ARAC_METINLERI.yolGecersiz);
  assert.equal(await araclar.sayfaAc({ yol: "/api/asistan" }), ARAC_METINLERI.yolGecersiz);
  assert.equal(await araclar.sayfaAc({}), ARAC_METINLERI.girdi);
  assert.equal(await araclar.sayfaAc({ yol: 42 }), ARAC_METINLERI.girdi);
  assert.equal(await araclar.sayfaAc(null), ARAC_METINLERI.girdi);
  assert.equal(gidilen.length, 0);
  assert.equal(await araclar.sayfaAc({ yol: "/panel/kasa" }), ARAC_METINLERI.acildi);
  assert.deepEqual(gidilen, ["/panel/kasa"]);
  const mudur = istemciAraclari(ortam({ rol: "manager", git: (y) => gidilen.push(y) }));
  assert.equal(await mudur.sayfaAc({ yol: "/panel/ayarlar" }), ARAC_METINLERI.yolIzinsiz);
  assert.deepEqual(gidilen, ["/panel/kasa"]);
});

// ---------------------------------------------------------------- formDoldur

const ALANLAR: FormAlani[] = [
  { kimlik: 1, tur: "number", ad: "amount", etiket: "Tutar", salt: false, formda: true },
  { kimlik: 2, tur: "text", ad: "note", etiket: "Açıklama", salt: false, formda: true },
  { kimlik: 3, tur: "password", ad: "password", etiket: "Parola", salt: false, formda: true },
  { kimlik: 4, tur: "hidden", ad: "token", etiket: "", salt: false, formda: true },
  { kimlik: 5, tur: "text", ad: "pin", etiket: "PIN kodu", salt: false, formda: true },
  { kimlik: 6, tur: "file", ad: "belge", etiket: "Belge", salt: false, formda: true },
  { kimlik: 7, tur: "text", ad: "kdv", etiket: "KDV oranı", salt: true, formda: true },
  { kimlik: 8, tur: "select", ad: "kategori", etiket: "Kategori", salt: false, formda: true },
  { kimlik: 9, tur: "text", ad: "tedarikci_ad", etiket: "Tedarikçi adı", salt: false, formda: true },
  { kimlik: 10, tur: "text", ad: "tedarikci_not", etiket: "Tedarikçi notu", salt: false, formda: true },
  { kimlik: 11, tur: "text", ad: "iban", etiket: "IBAN", salt: false, formda: true },
];

/** Sahte ortam: yazılanı kaydeder; kaydetme / gönderme işlevi yok (arayüzde de yok) */
function ortam(over: Partial<IstemciOrtami> = {}): IstemciOrtami & { yazilan: [number, string][]; cagrilar: string[] } {
  const yazilan: [number, string][] = [];
  const cagrilar: string[] = [];
  return {
    rol: "admin",
    git: () => cagrilar.push("git"),
    alanlar: () => {
      cagrilar.push("alanlar");
      return ALANLAR;
    },
    yaz: (kimlik, deger) => {
      cagrilar.push("yaz");
      yazilan.push([kimlik, deger]);
      return true;
    },
    kartiGoster: () => {
      cagrilar.push("kart");
      return true;
    },
    yazilan,
    cagrilar,
    ...over,
  };
}

test("formDoldur: parola, PIN, gizli, dosya ve IBAN alanına yazmaz; salt okunur alanı değiştirmez", async () => {
  for (const a of ALANLAR.filter((x) => [3, 4, 5, 6, 11].includes(x.kimlik))) assert.equal(alanYasakMi(a), true, a.ad);
  for (const a of ALANLAR.filter((x) => [1, 2, 8, 9].includes(x.kimlik))) assert.equal(alanYasakMi(a), false, a.ad);
  const o = ortam();
  const araclar = istemciAraclari(o);
  assert.equal(await araclar.formDoldur({ alan: "Parola", deger: "123456" }), ARAC_METINLERI.alanYasak);
  assert.equal(await araclar.formDoldur({ alan: "password", deger: "x" }), ARAC_METINLERI.alanYasak);
  assert.equal(await araclar.formDoldur({ alan: "token", deger: "x" }), ARAC_METINLERI.alanYasak);
  assert.equal(await araclar.formDoldur({ alan: "PIN kodu", deger: "1234" }), ARAC_METINLERI.alanYasak);
  assert.equal(await araclar.formDoldur({ alan: "Belge", deger: "x" }), ARAC_METINLERI.alanYasak);
  assert.equal(await araclar.formDoldur({ alan: "IBAN", deger: "TR00" }), ARAC_METINLERI.alanYasak);
  assert.equal(await araclar.formDoldur({ alan: "KDV oranı", deger: "20" }), ARAC_METINLERI.alanSalt);
  assert.deepEqual(o.yazilan, [], "hiçbir yasak alana yazılmadı");
});

test("formDoldur: eşleşen alana yazar ve KAYDETMEZ (yalnız yaz çağrılır); bulunamazsa ya da birden çok eşleşirse yazmaz", async () => {
  const o = ortam();
  const araclar = istemciAraclari(o);
  assert.equal(await araclar.formDoldur({ alan: "tutar", deger: "125,50" }), ARAC_METINLERI.yazildi);
  assert.equal(await araclar.formDoldur({ alan: "ACIKLAMA", deger: "Süt" }), ARAC_METINLERI.yazildi, "büyük harf ve Türkçe harf sadeleşir");
  assert.equal(await araclar.formDoldur({ alan: "amount", deger: "10" }), ARAC_METINLERI.yazildi, "adla");
  assert.deepEqual(o.yazilan, [
    [1, "125,50"],
    [2, "Süt"],
    [1, "10"],
  ]);
  assert.deepEqual([...new Set(o.cagrilar)].sort(), ["alanlar", "yaz"], "git, kart ya da başka iş yok");
  assert.equal(await araclar.formDoldur({ alan: "Fatura no", deger: "1" }), ARAC_METINLERI.alanYok);
  assert.match(await araclar.formDoldur({ alan: "Tedarikçi", deger: "A" }), /^birden çok alan eşleşti: Tedarikçi adı, Tedarikçi notu/);
  assert.equal(await araclar.formDoldur({ alan: "", deger: "x" }), ARAC_METINLERI.girdi);
  assert.equal(await araclar.formDoldur({ alan: "Tutar" }), ARAC_METINLERI.girdi);
  assert.equal(o.yazilan.length, 3);
  // Ortam yazamazsa "alan bulunamadı"
  assert.equal(await istemciAraclari(ortam({ yaz: () => false })).formDoldur({ alan: "Tutar", deger: "1" }), ARAC_METINLERI.alanYok);
  // Seçim kuralı
  assert.deepEqual(alanSec(ALANLAR, "Kategori"), { tur: "bulundu", alan: ALANLAR[7] });
  assert.deepEqual(alanSec([], "Tutar"), { tur: "yok" });
});

test("formDoldur: tarayıcı tarafı formu göndermez, düğmeye basmaz; yalnız alanın değeri ve input / change olayı", () => {
  const dom = kod("src/components/panel/assistant/sesli-dom.ts");
  assert.doesNotMatch(dom, /\.submit\(|requestSubmit|\.click\(|new Event\("submit"|new SubmitEvent|\bform\b\.|fetch\(|localStorage|sessionStorage/);
  assert.match(dom, /Object\.getOwnPropertyDescriptor\(proto, "value"\)\?\.set\?\.call\(el, deger\)/, "React'in kontrollü girdisi için yerel setter");
  assert.match(dom, /el\.dispatchEvent\(new Event\("input", \{ bubbles: true \}\)\)/);
  assert.match(dom, /document\.getElementById\("icerik"\)/, "yalnız sayfanın içeriği (asistanın penceresi değil)");
  assert.deepEqual([...dom.matchAll(/dispatchEvent\(new Event\("(\w+)"/g)].map((m) => m[1]), ["input", "change"]);
});

test("formDoldur: Kaydet düğmeli formun dışındaki alana (kendiliğinden kaydeden seçim kutusu) yazmaz", async () => {
  // Ör. tedarikçinin "Hep hammadde değil kuralı" seçim kutusu: formun dışında, değişince sunucu eylemiyle kaydeder
  const alanlar: FormAlani[] = [
    { kimlik: 1, tur: "select", ad: "", etiket: "Hep hammadde değil kuralı", salt: false, formda: false },
    { kimlik: 2, tur: "select", ad: "", etiket: "Şube seçimi", salt: false, formda: false },
    { kimlik: 3, tur: "text", ad: "sube_not", etiket: "Şube notu", salt: false, formda: true },
    { kimlik: 4, tur: "password", ad: "parola", etiket: "Parola", salt: false, formda: false },
  ];
  const o = ortam({ alanlar: () => alanlar });
  const araclar = istemciAraclari(o);
  assert.equal(await araclar.formDoldur({ alan: "Hep hammadde değil kuralı", deger: "Sarf" }), ARAC_METINLERI.alanFormDisi);
  assert.equal(await araclar.formDoldur({ alan: "hammadde", deger: "Sarf" }), ARAC_METINLERI.alanFormDisi);
  assert.equal(await araclar.formDoldur({ alan: "Parola", deger: "x" }), ARAC_METINLERI.alanYasak, "yasak alan önce yasak olarak döner");
  assert.deepEqual(o.yazilan, [], "formun dışındaki alana hiç yazılmadı");
  // Biri formda, öteki değilse yalnız formdaki aday sayılır
  assert.deepEqual(alanSec(alanlar, "Şube"), { tur: "bulundu", alan: alanlar[2] });
  assert.equal(await araclar.formDoldur({ alan: "Şube", deger: "A" }), ARAC_METINLERI.yazildi);
  assert.deepEqual(o.yazilan, [[3, "A"]]);
  // Tarayıcı tarafı: formda bilgisi Kaydet (gönder) düğmesinden; yazarken yeniden denetlenir; işaretli alan hiçbir zaman
  const dom = kod("src/components/panel/assistant/sesli-dom.ts");
  assert.match(dom, /if \(el\.closest\('\[data-asistan-yazma="hayir"\]'\)\) return false;/);
  assert.match(dom, /const f = el\.form;\s*if \(!f\) return false;/, "formun dışındaki alan yazılmaz");
  assert.match(dom, /x instanceof HTMLButtonElement && x\.type === "submit"/, "düğmesiz form da yazılmaz");
  assert.match(dom, /formda: gonderilenFormda\(el\),/);
  assert.match(dom, /if \(!el \|\| !el\.isConnected \|\| !gonderilenFormda\(el\)\) return false;/);
});

// ---------------------------------------------------------------- kartiGoster

test("kartiGoster: bilinen kart gösterilir, yoksa 'bulunamadı'; biçimsiz kimlik ortamı çağırmaz", async () => {
  const o = ortam({ kartiGoster: (id) => id === "kart-1" });
  const araclar = istemciAraclari(o);
  assert.equal(await araclar.kartiGoster({ kartId: "kart-1" }), ARAC_METINLERI.gosterildi);
  assert.equal(await araclar.kartiGoster({ kartId: "kart-2" }), ARAC_METINLERI.kartYok);
  assert.equal(await araclar.kartiGoster({ kartId: '"]<img>' }), ARAC_METINLERI.kartYok);
  assert.equal(await araclar.kartiGoster({}), ARAC_METINLERI.girdi);
  // Onay kartı ve araç sonucu kartı kimliğini taşır
  assert.match(read("src/components/panel/assistant/op-card.tsx"), /data-kart-id=\{card\.id\}/);
  assert.match(read("src/components/panel/assistant/sesli-asistan.tsx"), /data-kart-id=\{s\.kartId\}/);
  assert.deepEqual(Object.keys(istemciAraclari(ortam())).sort(), [...ISTEMCI_ARAC_ADLARI].sort());
});

// ---------------------------------------------------------------- oturum ve belirteç

const BELIRTEC = "eyJzYWh0ZSI6dHJ1ZX0.SAHTE-IMZA-SIZMAMALI";
const YANIT = {
  signedUrl: "wss://api.elevenlabs.io/v1/convai/conversation?agent_id=a&conversation_signature=imza",
  belirtec: BELIRTEC,
  oturumKimligi: "otr_1",
  kanal: "yazili",
  kullaniciAdi: "Yönetici",
  isletmeAdi: "işletmeniz",
  bitis: "2026-12-03T12:00:00.000Z",
  enCokSureSn: 600,
  dinamikDegiskenler: { secret__oturum: BELIRTEC, kullanici_adi: "Yönetici", isletme: "işletmeniz", oturum_kimligi: "otr_1" },
};

const sahteFetch = (status: number, govde: unknown, gelen: { url: string; init: RequestInit }[] = []) =>
  (async (url: string, init: RequestInit) => {
    gelen.push({ url, init });
    return new Response(JSON.stringify(govde), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;

test("oturum: yazılı varsayılan; dinamik değişkenler aynen ve yalnız başlatma seçeneklerine; belirteç günlüğe, konsola ve depoya yazılmaz", async () => {
  const yazilanlar: string[] = [];
  const kayit = (...a: unknown[]) => yazilanlar.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
  const eski = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };
  const depo = new Map<string, string>();
  const sahteDepo = { getItem: (k: string) => depo.get(k) ?? null, setItem: (k: string, v: string) => void depo.set(k, v), removeItem: (k: string) => void depo.delete(k), clear: () => depo.clear(), key: () => null, length: 0 };
  const g = globalThis as Record<string, unknown>;
  const eskiDepo = { localStorage: g.localStorage, sessionStorage: g.sessionStorage };
  Object.assign(console, { log: kayit, info: kayit, warn: kayit, error: kayit, debug: kayit });
  Object.defineProperty(globalThis, "localStorage", { value: sahteDepo, configurable: true, writable: true });
  Object.defineProperty(globalThis, "sessionStorage", { value: sahteDepo, configurable: true, writable: true });
  try {
    const gelen: { url: string; init: RequestInit }[] = [];
    const r = await oturumIste(sahteFetch(200, YANIT, gelen), "yazili");
    assert.equal(r.ok, true);
    assert.equal(gelen[0].url, "/api/asistan-ses/oturum");
    assert.equal(gelen[0].init.method, "POST");
    assert.deepEqual(JSON.parse(String(gelen[0].init.body)), { kanal: "yazili" });
    if (!r.ok) return;
    const araclar = istemciAraclari(ortam());
    const s = baslatSecenekleri(r.yanit, araclar, { onMessage: () => {} });
    assert.equal(s.signedUrl, YANIT.signedUrl);
    assert.equal(s.textOnly, true, "yazılı kanal: yalnız metin");
    assert.equal(s.connectionType, "websocket");
    assert.deepEqual(s.dynamicVariables, YANIT.dinamikDegiskenler, "dinamik değişkenler aynen (secret__oturum dahil)");
    // Yanıtları ajana giden metnin kapısından geçer (tests/asistan-ses-p3-kapi.test.ts)
    assert.deepEqual(Object.keys(s.clientTools), Object.keys(araclar));
    assert.equal(await s.clientTools.kartiGoster({ kartId: "?" }), await araclar.kartiGoster({ kartId: "?" }));
    assert.deepEqual(s.workletPaths, SES_ISLEME_YOLLARI);
    // Ekranın tuttuğu özet belirteci ve imzalı adresi taşımaz
    const ozet = oturumOzeti(r.yanit);
    assert.deepEqual(ozet, { kanal: "yazili", enCokSureSn: 600, oturumKimligi: YANIT.oturumKimligi, sube: null, tavan: false });
    assert.equal(JSON.stringify(ozet).includes(BELIRTEC), false);
    assert.equal(JSON.stringify(ozet).includes("conversation_signature"), false);
    // Sesli kanalda (sunucu izin verdiyse) ses kipi
    assert.equal(baslatSecenekleri({ ...r.yanit, kanal: "sesli" }, araclar, {}).textOnly, false);
  } finally {
    Object.assign(console, eski);
    Object.defineProperty(globalThis, "localStorage", { value: eskiDepo.localStorage, configurable: true, writable: true });
    Object.defineProperty(globalThis, "sessionStorage", { value: eskiDepo.sessionStorage, configurable: true, writable: true });
  }
  assert.equal(yazilanlar.some((x) => x.includes(BELIRTEC)), false, "konsola belirteç yazılmadı");
  assert.equal(depo.size, 0, "tarayıcı deposuna hiçbir şey yazılmadı");
});

test("oturum: sekmenin kodu belirteci saklamaz ve günlüğe yazmaz; giden / gelen olay dinleyicisi yok", () => {
  for (const f of ["src/components/panel/assistant/sesli-asistan.tsx", "src/components/panel/assistant/sesli-dom.ts", "src/lib/asistan-ses/istemci.ts", "src/lib/asistan-ses/istemci-araclari.ts"]) {
    const s = kod(f);
    assert.doesNotMatch(s, /localStorage|sessionStorage|indexedDB|document\.cookie/, `${f}: tarayıcı deposu yok`);
    assert.doesNotMatch(s, /console\.\w+\(/, `${f}: konsol yok`);
    assert.doesNotMatch(s, /onOutgoingEvent|onIncomingEvent|onDebug/, `${f}: ham olay dinleyicisi (belirteç taşır) yok`);
    assert.doesNotMatch(s, /\.belirtec\b|secret__oturum/, `${f}: belirtece adıyla dokunulmaz (değişkenler aynen geçer)`);
  }
  const sekme = kod("src/components/panel/assistant/sesli-asistan.tsx");
  assert.match(sekme, /const ozet = oturumOzeti\(r\.yanit\);/);
  assert.doesNotMatch(sekme, /set\w+\(r\.yanit|set\w+\(r\)/, "yanıt duruma yazılmaz");
});

test("oturum: hata durumları sade Türkçe (404 kapalı, 403, 409 deneme şubesi, 429 sınır, 502); ağ ve biçim hatası da", async () => {
  const kapali = await oturumIste(sahteFetch(404, { error: "not_found" }), "yazili");
  assert.deepEqual(kapali, { ok: false, status: 404, metin: SESLI_HATA_METINLERI[404] });
  assert.match(SESLI_HATA_METINLERI[404], /kapalı/);
  // Sunucunun Türkçe metni aynen
  for (const [status, metin] of [
    [403, OTURUM_METINLERI.personel],
    [403, OTURUM_METINLERI.deneme],
    [409, OTURUM_METINLERI.denemeSubesiYok],
    [429, OTURUM_METINLERI.gunlukSinir(10)],
    [502, OTURUM_METINLERI.elevenlabs],
  ] as const) {
    assert.deepEqual(await oturumIste(sahteFetch(status, { hata: metin }), "yazili"), { ok: false, status, metin });
  }
  // Gövdesiz hatada durumun metni
  for (const status of [403, 409, 429, 502]) assert.equal(oturumHataMetni(status, null), SESLI_HATA_METINLERI[status]);
  assert.equal(oturumHataMetni(404, { hata: "iç ayrıntı" }), SESLI_HATA_METINLERI[404], "404'te sunucu metni gösterilmez");
  // Ağ hatası
  const ag = await oturumIste((async () => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch, "sesli");
  assert.deepEqual(ag, { ok: false, status: 0, metin: SESLI_AG_HATASI });
  // Biçimsiz yanıt (imzalı adres wss değil, değişken metin değil)
  assert.equal((await oturumIste(sahteFetch(200, { ...YANIT, signedUrl: "https://x" }), "yazili")).ok, false);
  assert.equal((await oturumIste(sahteFetch(200, { ...YANIT, dinamikDegiskenler: { a: 1 } }), "yazili")).ok, false);
  assert.equal(kalanSure(600), "10:00");
  assert.equal(kalanSure(61), "1:01");
  assert.equal(kalanSure(-3), "0:00");
});

test("ekran: süre dolunca görüşme kapanır; bas-konuş yalnız mikrofon ayarı açıkken ve sesli kanalda; klavyeyle Boşluk / Enter", () => {
  const s = kod("src/components/panel/assistant/sesli-asistan.tsx");
  assert.match(s, /bitisRef\.current = Date\.now\(\) \+ ozet\.enCokSureSn \* 1000;/);
  assert.match(s, /if \(sn <= 0\) void bitir\("Görüşme süresi doldu/);
  assert.match(s, /const sesliDugme = sesli\.mikrofon && sesDestek;/, "Sesli başlat yalnız mikrofon ayarı açıkken ve tarayıcı destekliyse");
  assert.match(s, /\{sesliDugme && !sesliAcik \? \(/);
  assert.match(s, /const sesliAcik = durum === "bagli" && kanal === "sesli";/, "bas-konuş yalnız sunucunun verdiği sesli kanalda");
  assert.match(s, /if \(ozet\.kanal === "sesli"\) g\.setMicMuted\(true\);/, "sesli görüşme mikrofon kapalı başlar");
  assert.match(s, /if \(e\.key !== " " && e\.key !== "Enter"\) return;/);
  assert.match(s, /aria-pressed=\{konusuyor\}/);
  assert.match(s, /role="status" aria-live="polite"/, "gelen yanıt ekran okuyucuya");
  assert.match(s, /baslat\("yazili"\)/, "yazılı varsayılan");
  // Pano kapanınca görüşme kapanır
  assert.match(s, /etkin\.current = false;\s*const g = gorusmeRef\.current;\s*gorusmeRef\.current = null;\s*void g\?\.endSession\(\)/);
});

test("ekran: sesli görüşmeden önce mikrofon izni (yoksa oturum istenmez, günlük hak düşmez); mikrofon hatası sade metin", async () => {
  // İzin reddedilince sade metin; akış alındıysa hemen bırakılır
  const red = { getUserMedia: async () => Promise.reject(Object.assign(new Error("x"), { name: "NotAllowedError" })) } as unknown as MediaDevices;
  assert.equal(await mikrofonIzniAl(red), MIKROFON_HATA_METINLERI.izin);
  let durdu = 0;
  const iyi = { getUserMedia: async () => ({ getTracks: () => [{ stop: () => durdu++ }, { stop: () => durdu++ }] }) } as unknown as MediaDevices;
  assert.equal(await mikrofonIzniAl(iyi), null);
  assert.equal(durdu, 2, "izin için alınan akış bırakılır");
  assert.equal(await mikrofonIzniAl(undefined), MIKROFON_HATA_METINLERI.yok);
  assert.equal(mikrofonHataMetni({ name: "NotFoundError" }), MIKROFON_HATA_METINLERI.yok);
  assert.equal(mikrofonHataMetni({ name: "NotReadableError" }), MIKROFON_HATA_METINLERI.mesgul);
  assert.equal(mikrofonHataMetni(new Error("ağ")), null, "mikrofonla ilgisiz hata genel bağlantı metnine düşer");
  const s = kod("src/components/panel/assistant/sesli-asistan.tsx");
  assert.match(s, /const izin = await mikrofonIzniAl\(navigator\.mediaDevices\);\s*if \(izin\) \{\s*setHata\(izin\);\s*return;\s*\}[\s\S]*?await baslat\("sesli"\);/, "izin oturumdan önce");
  assert.match(s, /setHata\(mikrofonHataMetni\(e\) \?\? baglantiHatasi\);/);
});

test("ekran: örnekleme hızı kısıtı olmayan tarayıcıda (Firefox) sesli düğme yok; iPhone için kitaplık sekmede önden yüklenir", () => {
  assert.equal(sesliDestekli({ getSupportedConstraints: () => ({ sampleRate: true }) } as unknown as MediaDevices), true);
  assert.equal(sesliDestekli({ getSupportedConstraints: () => ({}) } as unknown as MediaDevices), false, "Firefox: yeniden örnekleme üçüncü taraf adresten yüklenirdi");
  assert.equal(sesliDestekli(undefined), false);
  const s = kod("src/components/panel/assistant/sesli-asistan.tsx");
  assert.match(s, /if \(sesliDugme\) void import\("@elevenlabs\/client"\)\.catch\(\(\) => \{\}\);/, "ses kilidi dinleyicisi dokunuştan önce kurulur");
  // Kitaplık yeniden örnekleme modülünü yalnız bu kısıt yokken cdn.jsdelivr.net'ten yükler (girişte); kural bu varsayıma dayanır
  const giris = read("node_modules/@elevenlabs/client/dist/platform/web/input.js");
  assert.match(giris, /if \(!supportsSampleRateConstraint\) \{\s*await addLibsamplerateModule/);
});

test("pano: sesli sekme kalkınca (Ayarlar'dan kapatıldı, şube değişti) Claude sohbeti görünür; sesli gezinti işareti adresle", () => {
  const pano = kod("src/components/panel/assistant/panel-assistant.tsx");
  assert.match(pano, /const sekme = sesli \? secilenSekme : "claude";/, "etkin sekme `sesli` yokken Claude");
  assert.doesNotMatch(pano, /const \[sekme, setSekme\]/, "seçim durumu doğrudan kullanılmaz");
  assert.match(pano, /hidden=\{sekme !== "claude"\}/);
  assert.match(pano, /sesliGezinme\.current = gezinmeHedefi\(yol, window\.location\.pathname\);/);
  assert.match(pano, /sesliGezinme\.current = null;\s*if \(hedef !== null && hedef === pathname\) return;/);
  // Aynı ekranda yalnız sorgu değişiyorsa işaret kurulmaz (adres değişmez, sonraki gezintide pano kapanmalı)
  assert.equal(gezinmeHedefi("/panel/harcamalar?ay=2026-11", "/panel/harcamalar"), null);
  assert.equal(gezinmeHedefi("/panel/harcamalar#ozet", "/panel/harcamalar"), null);
  assert.equal(gezinmeHedefi("/panel/kasa?gun=1", "/panel/harcamalar"), "/panel/kasa");
});

// ---------------------------------------------------------------- ses işleme ve ElevenLabs tanımı

test("ses işleme modülleri: public/asistan-ses kopyaları kurulu @elevenlabs/client sürümüyle aynı (CSP'de blob: gerekmez)", () => {
  for (const [ad, yol] of Object.entries(SES_ISLEME_YOLLARI)) {
    const kopya = read(`public${yol}`);
    const kurulu = read(`node_modules/@elevenlabs/client/worklets/${ad}.js`);
    assert.equal(kopya, kurulu, `${ad}: paket güncellenince public/asistan-ses yeniden kopyalanır`);
    assert.match(kopya, new RegExp(`registerProcessor\\("${ad}@`));
  }
});

test("ElevenLabs tanımı: istemci araçları (ilk üçü ekranın), yanıt beklenir, şema zod'dan; SDK gövdesi 'client' türü", () => {
  const t = istemciAracTanimlari();
  assert.deepEqual(
    t.slice(0, 3).map((x) => x.name),
    ["sayfaAc", "formDoldur", "kartiGoster"],
  );
  assert.deepEqual(t.slice(0, 3).map((x) => x.name), ISTEMCI_ARAC_TANIMLARI.map((x) => x.name));
  for (const a of t) {
    assert.equal(a.type, "client");
    assert.equal(a.expects_response, true);
    assert.ok(a.response_timeout_secs >= 1 && a.response_timeout_secs <= 120);
    assert.equal(a.parameters.type, "object");
  }
  assert.deepEqual(t[0].parameters.required, ["yol"]);
  assert.deepEqual(Object.keys(t[1].parameters.properties ?? {}), ["alan", "deger"]);
  assert.match(t[1].description, /KAYDETMEZ/);
  const govde = sdkIstemciAracGovdesi(t[0]) as { toolConfig: Record<string, unknown> };
  assert.deepEqual(Object.keys(govde.toolConfig).sort(), ["description", "expectsResponse", "name", "parameters", "responseTimeoutSecs", "type"]);
  assert.equal(govde.toolConfig.type, "client");
  // Kurulum betiği istemci araçlarını ajana bağlar
  assert.match(read("scripts/elevenlabs-setup.ts"), /istemciAraclari: tanim\.istemciAraclari,/);
});
