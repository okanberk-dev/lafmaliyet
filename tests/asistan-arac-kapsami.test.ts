// Asistan araçlarının şube kapsamı (T37; src/lib/assistant/arac-kapsami.ts), veritabanısız: yazılı asistanın, müdürün, Claude
// bağlantısının ve sesli kanalın her aracı `kapsam` taşır; işlem kartınınki elle yazılmaz, asıl eylemin kayıtlı sınıfından gelir
// (KAPSAMLI_EYLEMLER; kaydı olmayan eylem kapalı). Tek kapı `aracAcik`: bütün şubeleri gören kişide her araç açık, şubelerle
// sınırlı yöneticide yalnız ilk sürümün listesi. `kapsam` hiçbir modele gitmez. Asistan ona bugün kapalıdır: kapı henüz
// hiçbir uçta bir şey açmaz (tests/asistan-kapsam-cekirdek-db.test.ts).
// Çalıştırma: npx tsx --test tests/asistan-arac-kapsami.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { ARAC_KAPSAMLARI, aracAcik, asistanKanaliAcik, eylemKapsami, kartlarinKapsami, SINIRLI_ARACLAR, SINIRLI_KANALLAR, type AracKapsami, type KapsamliArac } from "../src/lib/assistant/arac-kapsami";
import { OP_META } from "../src/lib/assistant/op-contract";
import { isOpGrup, isOpName, OP_GRUPLARI, OP_NAMES, OP_SPECS, type OpName, PLAN_TOOL } from "../src/lib/assistant/op-specs";
import { STANDING_TOOLS } from "../src/lib/assistant/kalici-izin";
import { SORMA_SINIFI } from "../src/lib/assistant/sorma-sinifi";
import { ISTEMCI_ARAC_TANIMLARI } from "../src/lib/asistan-ses/istemci-araclari";
import { DOGRUDAN_ARACLAR, KOPRU_TANIMLARI, opAracTanimlari } from "../src/lib/asistan-ses/op-araclari";
import { KAPSAMLI_EYLEMLER, type KapsamKisisi } from "../src/lib/yonetici-kapsami";
import { turkceKaynak } from "./helpers/turkce-kaynak";

type Arac = KapsamliArac & { title: string; description: string; inputSchema: import("zod").ZodType };

let yonetici: Arac[];
let mudur: Arac[];
let mcp: Arac[];
let ses: Arac[];
/** Sesli asistanın kişinin tarayıcısında çalışan araçları: ekran araçları, köprü, kart durumu ve doğrudan kart araçları */
let tarayici: Arac[];
let toolParams: typeof import("../src/server/ai/assistant/tool-adapter").toolParams;
let elevenLabsAraclari: typeof import("../src/server/asistan-ses/elevenlabs").elevenLabsAraclari;

before(async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const araclar = await import("../src/server/ai/assistant/tools");
  yonetici = araclar.ASSISTANT_TOOLS as unknown as Arac[];
  mudur = araclar.MANAGER_TOOLS as unknown as Arac[];
  mcp = (await import("../src/server/mcp/tools")).TOOLS as unknown as Arac[];
  // Okuyucular çağrılmaz: yalnız tanımlar
  const okuyucu = new Proxy({}, { get: () => () => assert.fail("okuyucu çağrıldı") });
  ses = (await import("../src/server/asistan-ses/araclar")).sesAraclari(okuyucu as never, mcp as never) as unknown as Arac[];
  tarayici = [...ISTEMCI_ARAC_TANIMLARI, ...KOPRU_TANIMLARI, ...opAracTanimlari().map((t) => ({ ...t, kapsam: kartlarinKapsami([t.name]) }))] as unknown as Arac[];
  ({ toolParams } = await import("../src/server/ai/assistant/tool-adapter"));
  ({ elevenLabsAraclari } = await import("../src/server/asistan-ses/elevenlabs"));
});

/**
 * Kart olmayan araçların kapsamı. Yeni araç burada da yazılır: hangi verinin okunduğuna bakılıp karar verilsin.
 * `isletme`: işletmenin ortak kaydı (cari, katalog maliyeti, Paraşüt, komisyon, firma nakdi); `kapali`: metni bugün başka
 * şubelerin adını taşıyan (rehberler) ya da adımları ayrı ayrı denetlenmesi gereken (plan) araç
 */
const TABLO: Readonly<Record<string, AracKapsami>> = {
  // Claude bağlantısı ve yazılı asistan
  ay_ozeti: "sube",
  urun_karliligi: "isletme",
  zam_etkisi: "isletme",
  tedarikci_ozeti: "isletme",
  odemeler: "sube",
  kasa_raporlari: "sube",
  ara: "isletme",
  zayi_ikram: "sube",
  karaoke_ozeti: "sube",
  hammadde_fiyat_gecmisi: "isletme",
  // Yalnız yazılı asistan
  panel_rehberi: "kapali",
  parasut_bekleyenler: "isletme",
  islem_rehberi: "kapali",
  cok_adimli_plan: "kapali",
  hafiza_ekle: "kendi",
  stok_durumu: "sube",
  stok_donemi: "sube",
  stok_hareketleri: "sube",
  kasadan_cikanlar: "sube",
  komisyon_kanallari: "isletme",
  gunluk_ciro_kiyas: "sube",
  bugunun_icgoruleri: "isletme",
  // Yazılı ve sesli
  gun_sonu: "sube",
  gunluk_satislar: "sube",
  asilpos_durumu: "sube",
  menu_durumu: "sube",
  vardiya: "sube",
  bugun_ozeti: "sube",
  bekleyen_isler: "sube",
  stok_tahmini: "sube",
  // Yalnız sesli
  gelir_gider: "sube",
  faturalar: "sube",
  receteler: "isletme",
  kacak_kayip: "sube",
  hammadde_stok: "sube",
  zayi: "sube",
  onaylar_bekleyen: "sube",
  hatirlaticilar: "sube",
  ozel_gunler: "sube",
  neden_dustu: "sube",
  fiyat_onerisi: "isletme",
  // Sesli asistanın tarayıcıda çalışan araçları: kanal sınırlı yöneticiye kapalı; iş ucu ve köprü kişiyi yeniden sorar (islem.ts)
  sayfaAc: "kapali",
  formDoldur: "kapali",
  kartiGoster: "kapali",
  panelAsistani: "kapali",
  kartDurumu: "kapali",
};

/** Asıl eylemi sınıfsız kapıdan geçen, yani sınırlı yöneticiye kapalı kartlar: Tutarlılık'ın bulguları bütün şubelerin ortak defteri */
const KAPALI_KARTLAR: readonly OpName[] = ["bulgu_yaz", "bulgu_cozuldu"];

const kart = (ad: string) => isOpName(ad) || isOpGrup(ad);
const kartlari = (ad: string): readonly OpName[] => (isOpGrup(ad) ? (Object.values(OP_GRUPLARI[ad].isler) as OpName[]) : [ad as OpName]);
const hepsi = () => [...yonetici, ...mudur, ...mcp, ...ses, ...tarayici];

/** Kapsamı olmayan ya da tanınmayan araçlar (tip denetimini `as` ile aşan tanım da yakalanır) */
const kapsamsizlar = (araclar: readonly Partial<Arac>[]) => araclar.filter((a) => !(ARAC_KAPSAMLARI as readonly unknown[]).includes(a.kapsam)).map((a) => a.name);
/** Asıl eylemi KAPSAMLI_EYLEMLER'de olmayan kartlar */
const kayitsizKartlar = (meta: Readonly<Record<string, { action: string }>>) => Object.keys(meta).filter((k) => eylemKapsami(meta[k].action) === "kapali");

const ASIL: KapsamKisisi = { role: "admin", subeKapsami: null, anaIsletme: false };
const MUDUR: KapsamKisisi = { role: "manager", subeKapsami: null, anaIsletme: false };
const SINIRLI: KapsamKisisi = { role: "admin", subeKapsami: ["tuzla"], anaIsletme: false };
const BUTUN_TL: KapsamKisisi = { role: "admin", subeKapsami: ["online", "tuzla", "marina"], anaIsletme: true };

test("her araç kapsam taşır (yazılı, müdür, Claude bağlantısı, ses, tarayıcı); kapsamsız araç yakalanır", () => {
  for (const [ad, liste] of Object.entries({ yonetici, mudur, mcp, ses, tarayici })) {
    assert.ok(liste.length > 0, ad);
    assert.deepEqual(kapsamsizlar(liste), [], ad);
  }
  assert.deepEqual(kapsamsizlar([{ name: "yeni_arac" }, { name: "yanlis", kapsam: "hepsi" as AracKapsami }, { name: "iyi", kapsam: "sube" }]), ["yeni_arac", "yanlis"]);
});

test("tablo: kart olmayan her aracın kapsamı; listede olmayan araç testi düşürür, aynı ad her kanalda aynı kapsam", () => {
  const gorulen: Record<string, AracKapsami> = {};
  for (const a of hepsi().filter((x) => !kart(x.name))) {
    assert.equal(gorulen[a.name] ?? a.kapsam, a.kapsam, `${a.name}: iki kanalda ayrı kapsam`);
    gorulen[a.name] = a.kapsam;
  }
  assert.deepEqual(gorulen, TABLO);
});

test("işlem kartı: kapsamı asıl eylemin kayıtlı sınıfı; kaydı olmayan eylem kapalı ve testi düşürür", () => {
  assert.deepEqual(kayitsizKartlar(OP_META), KAPALI_KARTLAR, "asıl eylemi KAPSAMLI_EYLEMLER'de olmayan kart");
  assert.deepEqual(kayitsizKartlar({ yeni_kart: { action: "yok.ts:olmayan" } }), ["yeni_kart"]);
  for (const ad of ["yok.ts:olmayan", "", "cash-outs.ts", "cash-outs.ts:", "__proto__", "constructor"]) assert.equal(eylemKapsami(ad), "kapali", ad);
  for (const n of OP_NAMES) {
    const [dosya, eylem] = OP_META[n].action.split(":");
    assert.equal(kartlarinKapsami([n]), KAPSAMLI_EYLEMLER[`src/server/actions/${dosya}#${eylem}`] ?? "kapali", n);
  }
  const kartAraclari = yonetici.filter((a) => kart(a.name));
  assert.ok(kartAraclari.length > 30, `${kartAraclari.length} kart aracı`);
  for (const a of [...kartAraclari, ...mudur.filter((x) => kart(x.name))]) assert.equal(a.kapsam, kartlarinKapsami(kartlari(a.name)), a.name);
  // Elle yazılmaz: kartın ve grubun tanımında, sözleşmesinde `kapsam` alanı yok (kartın girdisindeki aynı adlı alan başka iş)
  for (const t of [...OP_SPECS, ...Object.values(OP_GRUPLARI), ...Object.values(OP_META)]) assert.equal("kapsam" in t, false, JSON.stringify(t).slice(0, 80));
});

test("grup aracı en dar kartının kapsamını alır; kartsız grup kapalı", () => {
  const sube = OP_NAMES.find((n) => kartlarinKapsami([n]) === "sube")!;
  const isletme = OP_NAMES.find((n) => kartlarinKapsami([n]) === "isletme")!;
  assert.equal(kartlarinKapsami([sube, isletme]), "isletme");
  assert.equal(kartlarinKapsami([isletme, sube]), "isletme");
  assert.equal(kartlarinKapsami([sube, "olmayan_kart" as OpName]), "kapali");
  assert.equal(kartlarinKapsami([]), "kapali");
});

test("aracAcik: bütün şubeleri gören yönetici ve müdürde her araç açık; kişi yoksa kapalı", () => {
  for (const k of [ASIL, MUDUR]) for (const a of hepsi()) assert.equal(aracAcik(a, k), true, `${k.role} ${a.name}`);
  // Alanı hiç taşımayan tanım da onlarda bugünkü gibi çalışır
  assert.equal(aracAcik({ name: "yeni", kapsam: undefined as unknown as AracKapsami }, ASIL), true);
  for (const k of [null, undefined]) assert.equal(aracAcik({ name: "gun_sonu", kapsam: "sube" }, k), false);
});

test("aracAcik: sınırlı yöneticide yalnız ilk sürümün listesi; bütün Türk lirası şubeleri onunsa da aynı", () => {
  const kartlar = ["harcama_ekle", "kasadan_cikan_ekle", "mal_girisi_ekle", "sayim_miktari", "vardiya_gun_bosalt", "vardiya_hafta_kopyala", "vardiya_hafta_yaz", "vardiya_hucre_yaz", "zayi_ikram_ekle"];
  const okumalar = Object.keys(TABLO).filter((ad) => TABLO[ad] === "sube");
  const beklenen = [...kartlar, ...okumalar].sort();
  for (const k of [SINIRLI, BUTUN_TL]) assert.deepEqual([...new Set(hepsi().filter((a) => aracAcik(a, k)).map((a) => a.name))].sort(), beklenen);
  // Liste gerçek araçları sayar; işletme geneli ve kapalı araç listeye yanlışlıkla girse de açılmaz
  assert.deepEqual([...SINIRLI_ARACLAR].sort(), beklenen);
  assert.equal(aracAcik({ name: "gun_sonu", kapsam: "kapali" }, BUTUN_TL), false);
  assert.equal(aracAcik({ name: "gun_sonu", kapsam: "isletme" }, SINIRLI), false);
  assert.equal(aracAcik({ name: "gun_sonu", kapsam: undefined as unknown as AracKapsami }, BUTUN_TL), false);
  // Listede olmayan araç kapsamı uygun olsa da kapalı (yeni araç kendiliğinden açılmaz)
  assert.equal(aracAcik({ name: "yeni_arac", kapsam: "sube" }, BUTUN_TL), false);
});

test("sorulmadan yapılan iş, kalıcı iznin işi ve çok adımlı plan sınırlı yöneticiye kapalı; açılan her kart en az bir kez sorulur", () => {
  const acikKartlar = [...SINIRLI_ARACLAR].filter(isOpName);
  assert.equal(acikKartlar.length, 9);
  for (const n of acikKartlar) assert.notEqual(SORMA_SINIFI[n], "hemen", n);
  for (const n of OP_NAMES.filter((x) => SORMA_SINIFI[x] === "hemen")) assert.equal(SINIRLI_ARACLAR.has(n), false, n);
  // İzne açık işin kartı (vardiya kopyası) sohbette açılabilir; izni vermek, çalıştırmak ve kartını açmak asıl yöneticinindir
  assert.deepEqual(STANDING_TOOLS.filter((n) => SINIRLI_ARACLAR.has(n)), ["vardiya_hafta_kopyala"]);
  assert.equal(SINIRLI_ARACLAR.has(PLAN_TOOL), false);
  // Grup aracının içinden kapalı karta yol yok: açık listede grup adı yok
  assert.deepEqual([...SINIRLI_ARACLAR].filter(isOpGrup), []);
});

test("sesin doğrudan kart araçları yazılı asistanın kartlarıyla aynı kapsamda; tarayıcı aracının tanımında kapsam yok", async () => {
  assert.deepEqual(opAracTanimlari().map((t) => t.name), [...DOGRUDAN_ARACLAR]);
  for (const n of DOGRUDAN_ARACLAR) assert.equal(tarayici.find((t) => t.name === n)!.kapsam, kartlarinKapsami([n]), n);
  const { istemciAracTanimlari } = await import("../src/server/asistan-ses/istemci-tanimi");
  const tanimlar = istemciAracTanimlari();
  assert.deepEqual(tanimlar.map((t) => t.name).sort(), tarayici.map((t) => t.name).sort());
  for (const t of tanimlar) assert.equal("kapsam" in t, false, t.name);
});

test("kapsam modele gitmez: yazılı asistanın araç tanımında ve ElevenLabs tanımında alan yok, Claude bağlantısı yalnız kendi alanlarını kaydeder", () => {
  for (const liste of [yonetici, mudur]) {
    for (const t of toolParams(liste as never)) assert.deepEqual(Object.keys(t).filter((k) => !["name", "description", "input_schema", "strict"].includes(k)), [], t.name);
    // Tanım kapsamdan bağımsız: kapsamı olmayan liste aynı baytları verir
    assert.equal(JSON.stringify(toolParams(liste as never)), JSON.stringify(toolParams(liste.map((t) => ({ ...t, kapsam: undefined })) as never)));
  }
  const tanim = elevenLabsAraclari(ses, { kok: "https://panel.ornek.com", gizliKimlik: "x" });
  for (const t of tanim) assert.equal("kapsam" in t, false, t.name);
  assert.match(turkceKaynak("src/server/mcp/server.ts"), /registerTool\(t\.name, \{ title: t\.title, description: t\.description, inputSchema: t\.inputSchema, annotations: \{ title: t\.title, \.\.\.READ_ONLY \} \}/);
});

test("asistanKanaliAcik: bütün şubeleri gören yöneticiye ve müdüre her kanal; sınırlı yöneticiye yalnız yazılı kanal, açık bir kafesi varsa", () => {
  const sube = (id: string, ek: object = {}) => ({ id, active: true, kind: "fiziksel" as const, businessType: "kafe" as const, currency: "TRY", ...ek });
  const kisi = (...subeKapsami: string[]): KapsamKisisi => ({ role: "admin", subeKapsami, anaIsletme: false });
  const hepsi = [sube("tuzla"), sube("marina"), sube("online", { kind: "online" }), sube("nairobi", { businessType: "perakende", currency: "KES" }), sube("magaza", { businessType: "perakende" }), sube("kapali", { active: false })];
  for (const k of [ASIL, MUDUR]) for (const kanal of ["yazili", "ses", "mcp"] as const) assert.equal(asistanKanaliAcik(kanal, k, []), true);
  assert.deepEqual(SINIRLI_KANALLAR, { yazili: true, ses: false, mcp: false });
  for (const [s, acik] of [[["tuzla"], true], [["tuzla", "nairobi"], true], [["online", "marina"], true], [["nairobi"], false], [["magaza"], false], [["online"], false], [["kapali"], false], [[], false]] as const)
    assert.equal(asistanKanaliAcik("yazili", kisi(...s), hepsi), acik, s.join("+"));
  for (const kanal of ["ses", "mcp"] as const) assert.equal(asistanKanaliAcik(kanal, kisi("tuzla", "marina"), hepsi), false);
  // Kişinin olmayan kafe kütükte görünse de sayılmaz
  assert.equal(asistanKanaliAcik("yazili", kisi("nairobi"), [sube("tuzla")]), false);
});
