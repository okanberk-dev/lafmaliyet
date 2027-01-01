// Asistan aracının şubelerle sınırlı yöneticideki tek kapısı (T37; src/server/ai/arac-kapisi.ts), veritabanısız: araç listesi
// kurulurken ve araç çalıştırılırken aynı kural; kapalı araç girdisine bakılmadan iki dilde kısa bir cümleyle reddedilir; başka şube
// ile var olmayan ad aynı cümleyi alır; çıktı onun için daraltılır (bir kişinin ücreti ve onu veren toplamlar gitmez). Bütün şubeleri
// gören yöneticide kapı hiçbir şey değiştirmez. Okuyucular gerçek Postgres'te: tests/asistan-kapsam-okuyucu-db.test.ts.
// Çalıştırma: npx tsx --test tests/asistan-arac-kapisi.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { z } from "zod";

import { aracAcik, SINIRLI_ARACLAR } from "../src/lib/assistant/arac-kapsami";
import { kisiselCikis, kisiselOdeme } from "../src/lib/assistant/kisisel-kalem";
import { sinirMetin } from "../src/lib/assistant/sinir-metin";
import { acikAdresler, DARALTMALAR, MALIYET_YOK_NOTU, sinirliCikti } from "../src/lib/assistant/sinirli-cikti";
import { vardiyaAdlari } from "../src/lib/calc/kisi-kalemi";
import { IsletmeGeneliRet, SubeYokHatasi, ToolInputError } from "../src/lib/mcp/answers/common";
import { zayiAyi } from "../src/lib/mcp/answers/zayi";
import { KAPSAM_METINLERI, type KapsamKisisi } from "../src/lib/yonetici-kapsami";
import { type IstekTutucusu, kisiDeposu } from "../src/server/auth/istek-tutucusu";
import { acikAraclar, aracCalistir, kartReddi, OturumDegisti } from "../src/server/ai/arac-kapisi";
import { runToolUse, type AssistantTool } from "../src/server/ai/assistant/tool-adapter";

const BUTUN: KapsamKisisi = { role: "admin", subeKapsami: ["tuzla", "marina", "online"], anaIsletme: true };
const TEK: KapsamKisisi = { role: "admin", subeKapsami: ["tuzla"], anaIsletme: false };
const GENEL: KapsamKisisi = { role: "admin", subeKapsami: null, anaIsletme: false };

let yonetici: AssistantTool[];
let mudur: AssistantTool[];
let mcp: { name: string; kapsam: AssistantTool["kapsam"] }[];

before(async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const t = await import("../src/server/ai/assistant/tools");
  yonetici = [...t.ASSISTANT_TOOLS];
  mudur = [...t.MANAGER_TOOLS];
  mcp = (await import("../src/server/mcp/tools")).TOOLS as never;
});

const kisiyle = <T>(kisi: KapsamKisisi | null, is: () => T): T => kisiDeposu.run(kisi ? { kisi } : { okundu: true }, is);
let calisti = 0;
const sahte = (name: string, run: () => Promise<Record<string, unknown>>, kapsam: AssistantTool["kapsam"] = "sube"): AssistantTool =>
  ({ name, label: name, title: name, kapsam, description: "x", inputSchema: z.object({ sube: z.string().optional() }).strict(), run: async () => (calisti++, run()) }) as AssistantTool;
const cagir = async (araclar: AssistantTool[], name: string, input: unknown, ctx: Record<string, unknown> = {}) => {
  const r = await runToolUse(araclar, { id: "t1", name, input }, { ctx: { base: "", now: new Date(), ...ctx } as never, onError: () => {} });
  return { hata: r.is_error === true, metin: r.content as string };
};

test("liste: sınırlı yöneticide yalnız ona açık araçlar; bütün şubeleri gören yöneticide ve müdürde listenin kendisi", () => {
  for (const kisi of [BUTUN, TEK]) {
    const acik = kisiyle(kisi, () => acikAraclar(yonetici));
    assert.ok(acik.length > 10);
    assert.deepEqual(acik, yonetici.filter((a) => aracAcik(a, kisi)));
    for (const a of ["urun_karliligi", "ara", "tedarikci_ozeti", "panel_rehberi", "islem_rehberi", "hafiza_ekle", "cok_adimli_plan", "bugunun_icgoruleri"]) assert.ok(!acik.some((x) => x.name === a), a);
  }
  for (const kisi of [null, GENEL]) for (const liste of [yonetici, mudur]) assert.equal(kisiyle(kisi, () => acikAraclar(liste)), liste);
});

test("çalıştırma: kapalı araç listede olsa da çalışmaz, girdisine bakılmaz; işletme geneli araç ve öbür kapalı araç iki dilde kendi cümlesiyle", async () => {
  calisti = 0;
  const liste = [sahte("urun_karliligi", async () => ({ sir: 1 }), "isletme"), sahte("islem_rehberi", async () => ({ sir: 1 }), "kapali"), sahte("yeni_arac", async () => ({ sir: 1 }))];
  for (const kisi of [BUTUN, TEK])
    for (const dil of ["tr", "en"] as const) {
      const m = sinirMetin(dil);
      const oku = (ad: string, girdi: unknown) => kisiyle(kisi, () => cagir(liste, ad, girdi, { dil }));
      for (const girdi of [{}, { sube: "Marina" }, { uydurma: 1 }]) {
        assert.deepEqual(await oku("urun_karliligi", girdi), { hata: true, metin: m.isletme });
        assert.deepEqual(await oku("islem_rehberi", girdi), { hata: true, metin: m.kapali });
        // Listeye yazılmamış yeni araç kendiliğinden açılmaz
        assert.deepEqual(await oku("yeni_arac", girdi), { hata: true, metin: m.kapali });
        assert.deepEqual(await oku("boyle_bir_arac_yok", girdi), { hata: true, metin: m.kapali });
      }
      for (const metin of Object.values(m)) assert.doesNotMatch(metin, /tuzla|marina|nairobi|mombasa|\d/i);
    }
  assert.equal(calisti, 0);
  // Dil bağlamda yoksa kişinin tutucudaki dili
  assert.equal((await kisiDeposu.run({ kisi: { ...TEK, locale: "en" } }, () => cagir(liste, "urun_karliligi", {}))).metin, sinirMetin.en.isletme);
});

test("bütün şubeleri gören yöneticide ve tutucusuz istekte kapı yok: çıktı, ret ve bilinmeyen araç bugünkü gibi", async () => {
  const liste = [sahte("urun_karliligi", async () => ({ kar: 5, panelAdresi: "/panel/urunler" }), "isletme"), sahte("vardiya", async () => { throw new SubeYokHatasi("Şube bulunamadı: “X”. Şubeler: Tuzla."); })];
  for (const saran of [<T,>(is: () => T) => kisiyle(null, is), <T,>(is: () => T) => kisiyle(GENEL, is), <T,>(is: () => T) => is()]) {
    assert.deepEqual(await saran(() => cagir(liste, "urun_karliligi", {})), { hata: false, metin: JSON.stringify({ kar: 5, panelAdresi: "/panel/urunler" }) });
    assert.deepEqual(await saran(() => cagir(liste, "vardiya", {})), { hata: true, metin: "Şube bulunamadı: “X”. Şubeler: Tuzla." });
    assert.deepEqual(await saran(() => cagir(liste, "yok", {})), { hata: true, metin: "Böyle bir araç yok: yok. Kullanılabilen araçlar: urun_karliligi, vardiya." });
  }
});

test("tutucu kurulmuş ama oturum okunmamışsa araç kapalı: liste boş, çalıştırma ret (kişi bilinmeden kapı açılmaz)", async () => {
  calisti = 0;
  await kisiDeposu.run({}, async () => {
    assert.deepEqual(acikAraclar(yonetici), []);
    for (const dil of ["tr", "en"] as const) assert.equal(kartReddi({ tool: "zayi_ikram_ekle", branch: "tuzla" }, dil), sinirMetin(dil).kapali);
    assert.deepEqual(await cagir([sahte("vardiya", async () => ({ x: 1 }))], "vardiya", {}), { hata: true, metin: sinirMetin.tr.kapali });
  });
  assert.equal(calisti, 0);
});

test("akış sürerken değişen kişi: sınırlı yöneticide her araçtan önce sorulur, değiştiyse araç çalışmaz ve hata akışa fırlar; sınırsızda sorulmaz", async () => {
  const liste = [sahte("bugun_ozeti", async () => ({ x: 1 })), sahte("gelir_gider", async () => ({ x: 1 }))];
  const oku = (t: IstekTutucusu, ad = "bugun_ozeti") => kisiDeposu.run(t, () => cagir(liste, ad, {}));
  calisti = 0;
  let soruldu = 0;
  const ayni = (v: boolean) => async () => (soruldu++, v);
  assert.equal((await oku({ kisi: TEK, ayniKisi: ayni(true) })).hata, false, "olumlu denetim");
  await assert.rejects(oku({ kisi: TEK, ayniKisi: ayni(false) }), OturumDegisti);
  // Araç oturumu yeniden okuyup kişiyi tutucuda sınırsıza çevirdiyse de ilk kişi sorulur
  await assert.rejects(oku({ okundu: true, ayniKisi: ayni(false) }), OturumDegisti);
  assert.deepEqual([calisti, soruldu], [1, 3]);
  // Kapalı araçta sorgu açılmaz
  assert.deepEqual(await oku({ kisi: TEK, ayniKisi: ayni(false) }, "ara"), { hata: true, metin: sinirMetin.tr.kapali });
  assert.equal(soruldu, 3);
  // Bütün şubeleri gören kişiyle başlayan istekte oturum yeniden okununca sınırlı çıktı
  await assert.rejects(oku({ okundu: true, kisi: TEK }), OturumDegisti);
  assert.equal((await oku({ okundu: true })).hata, false);
  // Aracın kendisi oturumu yeniden okuyup sınırlı çıktıysa onun sonucu da verilmez
  const okuyan = sahte("bugun_ozeti", async () => (Object.assign(kisiDeposu.getStore()!, { kisi: TEK }), { x: 1 }));
  await assert.rejects(kisiDeposu.run({ okundu: true }, () => cagir([okuyan], "bugun_ozeti", {})), OturumDegisti);
  calisti = 2;
  // Okuma patlarsa (veritabanı yok) araç yine çalışmaz; akış sürer
  assert.equal((await oku({ kisi: TEK, ayniKisi: () => Promise.reject(new Error("bağlantı")) })).hata, true);
  assert.equal(calisti, 2);
});

test("ret: başka şube ile var olmayan ad aynı cümle; bütün işletmenin rakamı kendi cümlesiyle; öbür girdi hatası aynen", async () => {
  const atan = (e: Error) => [sahte("vardiya", async () => { throw e; })];
  for (const dil of ["tr", "en"] as const) {
    const oku = (e: Error) => kisiyle(TEK, () => cagir(atan(e), "vardiya", {}, { dil }));
    assert.deepEqual(await oku(new SubeYokHatasi("Şube bulunamadı: “Marina”. Şubeler: Tuzla.")), { hata: true, metin: KAPSAM_METINLERI(dil).SECIM });
    assert.deepEqual(await oku(new SubeYokHatasi("Şube bulunamadı: “Olmayan”. Şubeler: Tuzla.")), { hata: true, metin: KAPSAM_METINLERI(dil).SECIM });
    assert.deepEqual(await oku(new IsletmeGeneliRet("x")), { hata: true, metin: sinirMetin(dil).isletme });
    assert.deepEqual(await oku(new ToolInputError("Bitiş başlangıçtan önce")), { hata: true, metin: "Bitiş başlangıçtan önce" });
  }
});

test("daraltma tablosu: sınırlı yöneticiye açık her yazılı ve Claude aracının kararı var; tabloda olmayan aracın çıktısı verilmez", async () => {
  const yazili = new Set([...yonetici, ...mcp].map((a) => a.name));
  const acik = [...SINIRLI_ARACLAR].filter((a) => yazili.has(a));
  assert.deepEqual(acik.filter((a) => !Object.hasOwn(DARALTMALAR, a)), []);
  assert.deepEqual(Object.keys(DARALTMALAR).filter((a) => !SINIRLI_ARACLAR.has(a)), []);
  // Yalnız sesli kanalın okuyucuları o kanal açılırken yazılır: bugün kapalı
  assert.deepEqual([...SINIRLI_ARACLAR].filter((a) => !Object.hasOwn(DARALTMALAR, a)).sort(), [...SINIRLI_ARACLAR].filter((a) => !yazili.has(a)).sort());
  assert.equal(sinirliCikti("faturalar", { x: 1 }), null);
  await assert.rejects(kisiyle(TEK, () => aracCalistir(sahte("faturalar", async () => ({ tutar: 5 })), {} as never, { base: "", now: new Date() } as never)), (e: Error) => e instanceof ToolInputError && e.message === sinirMetin.tr.kapali);
  // Şubenin kapalı metni olduğu gibi
  assert.deepEqual(sinirliCikti("ay_ozeti", { kapsam: "Nairobi", kapali: "Bu şubede kapalı" }), { kapsam: "Nairobi", kapali: "Bu şubede kapalı" });
});

const UCRET = 17_002;
/** Ücreti ya da onu veren toplamı taşıyan alanlar: hiçbiri çıktıda kalmaz */
const ucretsiz = (v: unknown, ne: string) => assert.doesNotMatch(JSON.stringify(v), /17002|17\.002/, ne);

test("ay_ozeti: yalnız ciro ve mal maliyeti; gider, kâr, tahmin ve hesap satırları yok (ay, yıl, yabancı para birimi); tanınmayan biçim kapalı", () => {
  const gerceklesen = { ciroKdvDahil: 110, ciroKdvHaric: 90, onlineKdvHaric: 10, toplamCiroKdvHaric: 100, malMaliyeti: 30, personel: UCRET, toplamGider: UCRET, kar: UCRET, karMarjiYuzde: 1 };
  const ay = sinirliCikti("ay_ozeti", { kapsam: "Tuzla", ay: "2026-12", ayAdi: "Aralık 2026", durum: "suruyor", acikGun: 3, gerceklesen, tahmin: { buguneKadarKar: UCRET }, teorik: { sabitGider: UCRET }, hesap: [`personel ${UCRET}`], uyarilar: ["17.002"], gelirGiderAdresi: "/panel/gelir-gider" })!;
  ucretsiz(ay, "ay");
  assert.deepEqual(Object.keys(ay), ["kapsam", "ay", "ayAdi", "durum", "acikGun", "ciroKdvDahil", "ciroKdvHaric", "malMaliyeti", "malMaliyetiOraniYuzde", "not", "panelAdresi"]);
  assert.deepEqual([ay.ciroKdvDahil, ay.ciroKdvHaric, ay.malMaliyeti, ay.malMaliyetiOraniYuzde], [110, 100, 30, 30]);
  const yil = sinirliCikti("ay_ozeti", { kapsam: "Tuzla", yil: 2026, aylar: [{ ay: "2026-12", ayAdi: "Aralık", ciroKdvHaric: 5, gider: UCRET, kar: UCRET }], toplam: { ciroKdvHaric: 5, gider: UCRET, kar: UCRET }, hesap: ["17.002"], panelAdresi: "/panel/gelir-gider" })!;
  ucretsiz(yil, "yıl");
  assert.deepEqual([yil.aylar, yil.toplam], [[{ ay: "2026-12", ayAdi: "Aralık", ciroKdvHaric: 5 }], { ciroKdvHaric: 5 }]);
  const yabanci = sinirliCikti("ay_ozeti", { ay: "2026-12", paraBirimi: "KES", gerceklesen: { ciroKdvDahil: 116, ciroKdvHaric: 100, sabitGiderler: UCRET, toplamGider: UCRET, kar: UCRET }, gelirGiderAdresi: "/panel/gelir-gider" })!;
  ucretsiz(yabanci, "yabancı");
  assert.deepEqual([yabanci.paraBirimi, yabanci.ciroKdvHaric, yabanci.malMaliyeti, yabanci.malMaliyetiOraniYuzde], ["KES", 100, null, null]);
  assert.equal(sinirliCikti("ay_ozeti", { ciroKdvHaric: 1, toplamGider: UCRET }), null);
  // Hesaplanamayan maliyet sıfır gelir: "mal maliyeti sıfır" diye okunmaz
  const eksik = sinirliCikti("ay_ozeti", { ay: "2026-12", gerceklesen: { ...gerceklesen, malMaliyeti: 0 } })!;
  assert.deepEqual([eksik.ciroKdvHaric, eksik.malMaliyeti, eksik.malMaliyetiOraniYuzde, eksik.malMaliyetiNotu], [100, null, null, MALIYET_YOK_NOTU]);
});

test("kasa, gün sonu, bekleyen işler, AsilPOS ve menü: kişisel tutarı geri veren alan, satır metni ve kişi adı yok", () => {
  const kasa = sinirliCikti("kasa_raporlari", { toplam: { zToplam: 9, gunIcindeGiren: 1, gunIcindeCikan: UCRET, teslimEdilen: UCRET, kasaFarkiToplam: 0 }, gunluk: [] })!;
  assert.deepEqual(kasa.toplam, { zToplam: 9, gunIcindeGiren: 1, kasaFarkiToplam: 0 });
  assert.equal(sinirliCikti("kasa_raporlari", {}), null);
  const gun = sinirliCikti("gun_sonu", { gunSonlari: [{ zToplam: 9, kasaSayimi: { acilis: 1, harcama: UCRET, teslim: UCRET, sayilanNakit: 5, kasaFarki: 0, durum: "tuttu" } }] })!;
  assert.deepEqual(gun.gunSonlari, [{ zToplam: 9, kasaSayimi: { kasaFarki: 0, durum: "tuttu" } }]);
  const isler = sinirliCikti("bekleyen_isler", { toplam: 3, gosterilen: 2, basliklar: [{ baslik: "Ödemeler", satirlar: [{ baslik: "Derya maaşı 17.002 ₺" }, {}] }], hatirlaticilarim: [{ baslik: "Derya'ya 17.002", saat: "10:00", gecikti: false }, { baslik: "Derya", saat: "09:00", gecikti: true }], panelAdresi: "/panel/bugun" })!;
  ucretsiz(isler, "işler");
  assert.doesNotMatch(JSON.stringify(isler), /Derya/);
  assert.deepEqual([isler.toplam, isler.sayilan, isler.basliklar, isler.hatirlaticilarim], [3, 2, [{ baslik: "Ödemeler", adet: 2 }], { adet: 2, gecikmis: 1, bugun: 1, saatler: ["10:00"] }]);
  const kart = { sube: "Tuzla", retler: [{ gun: "2026-12-01", metin: "z", onarim: "islem_rehberi" }], imzasizIstek: "en az 9 kez" };
  for (const o of [kart, { kasalar: [kart, kart] }]) assert.doesNotMatch(JSON.stringify(sinirliCikti("asilpos_durumu", o)), /onarim|islem_rehberi|imzasiz|9 kez/);
  // Reddi olmayan kasada da: sayaç şubeye bağlanamaz, öbür kasanın arızası olabilir
  assert.deepEqual(sinirliCikti("asilpos_durumu", { kasalar: [{ sube: "Tuzla", imzasizIstek: "en az 9 kez" }], asilposNedir: "x" }), { kasalar: [{ sube: "Tuzla" }], asilposNedir: "x" });
  // Gün sonunun tek uyarısı bütün şubelerin geçiş gününe bakar
  assert.deepEqual(sinirliCikti("gun_sonu", { gunSonlari: [], uyarilar: ["AsilPOS'a geçiş günü seçilmemiş: bütün şubeler eski kasada."] }), { gunSonlari: [] });
  // Kaynakta kafenin markası ve platformları: mağazası olana ilgisiz
  const kaynak = ["Personelin her akşam girdiği gün sonu kasa raporları (Kasa raporu)", "Henüz hiç kasa raporu yok"];
  assert.deepEqual(sinirliCikti("kasa_raporlari", { toplam: {}, kaynak: [kaynak[0], "Z'deki online: platform satışları (Yemeksepeti, Getir, Trendyol); laffogato.net online satışları kasadan geçmez, burada yok", kaynak[1]] })!.kaynak, kaynak);
  assert.deepEqual(sinirliCikti("menu_durumu", { tukendi: [{ urun: "Latte", kapatan: "Derya (personel)" }] }), { tukendi: [{ urun: "Latte" }] });
});

test("zayi ve eldeki stok: katalog maliyetini geri veren tutar, onu anan söz ve sırası yok; miktar, kayıt ve menü değeri kalır", () => {
  const kayit = (name: string, cost: number) => ({ kind: "zayi", name, unit: "ml", qty: 500, date: "2026-12-01", cost });
  const ayOf = (limit: number, kayitSirasi?: boolean) =>
    zayiAyi(
      {
        wasteSummary: () => ({ zayi: { count: 3, asilpos: 1, cost: 62 }, ikram: { count: 1, asilpos: 0, cost: 11, menuValue: 90 }, notCounted: 0 }),
        wasteCost: (e: { cost: number }) => e.cost,
        countedWaste: [],
        monthInfo: new Map(),
        ds: { settings: {} },
      } as never,
      [kayit("Süt", 62), kayit("Çilek", 6), kayit("Çilek", 5), kayit("Ahududu", 4)] as never,
      { ay: "2026-12", limit },
      { base: "", now: new Date(), para: { kod: "TRY", birim: "TRY" }, ...(kayitSirasi ? { kayitSirasi } : {}) } as never,
    );
  const ay = ayOf(15);
  const adlar = (x: Record<string, unknown>) => (x.kalemler as { ad: string }[]).map((k) => k.ad);
  // Bütün şubeleri görende bugünkü gibi: en pahalısı önce, kesilen listede de
  assert.deepEqual([adlar(ay), adlar(ayOf(1))], [["Süt", "Çilek", "Ahududu"], ["Süt"]]);
  assert.match(ayOf(1).uyarilar![0], /\(en pahalı 1 kalem/);
  assert.ok("malzemeMaliyeti" in ay.zayi, "olumlu denetim");
  assert.match(ay.kaynak, /Malzeme maliyeti KDV hariç/, "olumlu denetim");
  const o = ayOf(2, true);
  const s = sinirliCikti("zayi_ikram", o)!;
  assert.doesNotMatch(JSON.stringify(s), /maliyet|pahalı/i);
  assert.deepEqual([s.zayi, s.ikram], [{ kayit: 3, asilpostan: 1 }, { kayit: 1, asilpostan: 0, menuDegeri: 90 }]);
  // En pahalı kalem (Süt) kesilen listede yok: seçim de sıra da maliyeti söylemez, kayıt sayısı, sonra ad
  assert.deepEqual(adlar(s), ["Çilek", "Ahududu"]);
  assert.deepEqual(s.uyarilar, ["1 kalem daha var (en çok kaydı olan 2 kalem gösterildi); toplamlar hepsinin."]);
  // Sırası maliyetten gelen çıktı da (okuyucu sırayı vermese) kayıt sayısına döner
  assert.deepEqual(adlar(sinirliCikti("zayi_ikram", ay)!), ["Çilek", "Ahududu", "Süt"]);
  assert.equal(s.kaynak, ay.kaynak.replace("Malzeme maliyeti KDV hariç ve bugünkü fiyatlarla, menü değeri KDV dahil.", "Menü değeri KDV dahil."));
  // Günün zayisinde maliyet yoktur: aynen
  const gun = { gun: "2026-12-01", kayitlar: [{ ad: "Süt" }], asilpos: [{ satirlar: [{ ad: "Latte", menuDegeri: 9 }] }], kaynak: "Panelin kayıtları. Menü değeri KDV dahil.", uyarilar: ["x"] };
  assert.deepEqual(sinirliCikti("zayi_ikram", gun), gun);

  const stok = { sube: "Tuzla", malzemeSayisi: 1, toplamDegerKdvHaric: 1660, malzemeler: [{ malzeme: "Süt", eldeki: "41,5 LT", degerKdvHaric: 1660, durum: "Yeterli" }], kaynak: "Aynı hesap. Miktar sayım biriminde; değer KDV hariç, FIFO ile. Asgari seviye kritik eşiktir." };
  assert.deepEqual(sinirliCikti("stok_durumu", stok), { sube: "Tuzla", malzemeSayisi: 1, malzemeler: [{ malzeme: "Süt", eldeki: "41,5 LT", durum: "Yeterli" }], kaynak: "Aynı hesap. Miktar sayım biriminde. Asgari seviye kritik eşiktir." });
  const magaza = { sube: "Nairobi", azKalanlar: [{ urun: "Kahve", kalan: "2" }] };
  assert.deepEqual(sinirliCikti("stok_durumu", magaza), magaza);
});

test("adresler: kişiye kapalı ekranın bağlantısı düşer, açık olan ve metin kalır; tam adreste de", () => {
  const v = { a: "/panel/kasa?gun=2026-12-01", b: "/panel/komisyonlar", c: ["/panel/ayarlar#oranlar", "/panel/vardiya"], d: { ekran: "/panel/hatirlaticilar/nakit", is: "Bak: /panel/komisyonlar" }, e: null, f: 3 };
  assert.deepEqual(acikAdresler(v, TEK), { a: v.a, c: ["/panel/vardiya"], d: { is: "Bak: /panel/komisyonlar" }, e: null, f: 3 });
  assert.deepEqual(acikAdresler({ x: "https://p.ornek.com/panel/komisyonlar", y: "https://p.ornek.com/panel/kasa" }, TEK, "https://p.ornek.com"), { y: "https://p.ornek.com/panel/kasa" });
});

test("kişisel kalem: maaş, SGK, muhtasar, ücret sözü ve çalışanın adı elenir; olağan ödeme ve tedarikçi kalır", () => {
  const adlar = ["Derya Yılmaz", "Güneş Ak"];
  const h = (title: string, kind = "diger") => kisiselOdeme({ source: "reminder", kind: kind as never, title }, adlar);
  for (const t of ["Derya'ya ödenecek", "Yılmaz'ın payı", "Avans", "Muhtasar ve prim hizmet beyannamesi", "SGK prim ödemesi", "Barista ücreti"]) assert.equal(h(t), true, t);
  assert.equal(h("Aralık", "maas"), true);
  for (const t of ["Kira", "Elektrik", "KDV beyannamesi ve ödemesi", "Kira · Marina"]) assert.equal(h(t), false, t);
  const f = (title: string) => kisiselOdeme({ source: "invoice", kind: "fatura", title }, adlar);
  for (const t of ["Derya Yılmaz", "YILMAZ Derya", "Derya Yılmaz (kurye)", "Personel servisi"]) assert.equal(f(t), true, t);
  for (const t of ["Güneş Süt", "Yılmaz Gıda", "Metro"]) assert.equal(f(t), false, t);
  const c = (x: Partial<Parameters<typeof kisiselCikis>[0]>) => kisiselCikis({ kind: "harcama", store: null, description: null, categoryName: null, categoryId: null, ...x }, adlar, new Set([7]));
  for (const x of [{ categoryId: 7 }, { categoryName: "Personel yemeği" }, { description: "derya avans" }, { description: "Deryaya verildi" }, { kind: "teslim" as const, store: "Derya" }, { store: "Derya Yılmaz" }]) assert.equal(c(x), true, JSON.stringify(x));
  for (const x of [{}, { categoryId: 3, categoryName: "Temizlik malzemesi" }, { description: "süt" }, { store: "Güneş Market" }, { kind: "teslim" as const, store: "Banka" }]) assert.equal(c(x), false, JSON.stringify(x));
});

test("kişisel kalem, yazıdan: birine ödenecek ya da verilecek para, adı hiçbir listede olmasa da düşer; olağan borç ve ödeme kalır", () => {
  const h = (title: string, kind = "diger") => kisiselOdeme({ source: "reminder", kind: kind as never, title }, []);
  const c = (x: Partial<Parameters<typeof kisiselCikis>[0]>) => kisiselCikis({ kind: "harcama", store: null, description: null, categoryName: null, categoryId: null, ...x }, [], new Set());
  const KISININ = ["Berk'e ödenecek", "Berk’e ödenecek", "Berke ödenecek", "Fatma'ya ödenecek", "Ayşenur'a ödenecek", "Tolga'ya verilecek", "Tolga'ya borç", "Berk'in parası", "Fatma'nın alacağı", "Berk'e ödenecekler",
    // Araya tutar ya da gün girer, boşluk iki kez basılır, kesme yerine benzeri yazılır, ad bir kalemin sözcüğüne benzer
    "Berk'e 5.000 ödenecek", "Berk'e ay sonu ödenecek", "Berk'e (yarın) 3000 TL ödenecek", "Berk'in 3000 alacağı", "Berk'e olan borç", "Berk'e  ödenecek", "Berk´e ödenecek", "Berk`e ödenecek", "Berk‘e ödenecek", "Bulut'a ödenecek", "Kiraz'a ödenecek", "Banka'ya değil Berk'e ödenecek"];
  const OLAGAN = ["Kira ödemesi", "Kredi kartı borcu", "Fatura ödenecek", "Vergi borcu", "Sigorta ödemesi", "Can suyu", "Deniz ürünleri", "Kira ödenecek", "Zemin cilası", "Site aidatı", "Reklam ödemesi",
    "Bankaya ödenecek", "Banka'ya 5000 ödenecek", "Ziraat'in Banka'sı'na ödenecek", "Kart'ı'na ödenecek", "Ziraat Bankası'na ödenecek", "Kredi kartına ödenecek", "Belediyeye ödenecek", "Vergi dairesi'ne ödenecek", "Haftaya ödenecek", "15 Ocak'a kadar ödenecek taksit", "Muhasebe ücreti", "İnternet ücreti", "Kargo ücreti"];
  for (const t of KISININ) {
    for (const tur of ["diger", "odeme"]) assert.equal(h(t, tur), true, `${t} ${tur}`);
    for (const x of [{ categoryName: t }, { description: t }, { kind: "teslim" as const, store: t }]) assert.equal(c(x), true, JSON.stringify(x));
  }
  for (const t of OLAGAN) {
    for (const tur of ["diger", "odeme"]) assert.equal(h(t, tur), false, `${t} ${tur}`);
    for (const x of [{ categoryName: t }, { description: t }, { kind: "teslim" as const, store: t }]) assert.equal(c(x), false, JSON.stringify(x));
  }
  // Türü kira, fatura ya da vergi olan hatırlatıcıda kalıp sorulmaz (alacaklısı dükkân sahibi ya da kurumdur)
  for (const tur of ["kira", "fatura", "vergi"]) assert.equal(h("Mehmet Bey'e ödenecek", tur), false, tur);
  // Bilinen sınır: fiil kesmeden dört sözcük sonra, kesmesiz ve aralıklı yazım
  for (const t of ["Berk'e gelecek ayın ilk günü ödenecek", "Berk e ödenecek", "Berkin alacağı"]) assert.equal(h(t), false, t);
  // Kalıpsız ad ancak listedeyse düşer (bilinen sınır: docs/ROLLER.md)
  for (const t of ["Berk 5000", "Berk borcu", "Berk yol"]) {
    assert.equal(h(t), false, t);
    assert.equal(kisiselOdeme({ source: "reminder", kind: "diger", title: t }, ["Berk Aydın"]), true, t);
  }
});

test("kişisel kalem: asistanın ek ücret sözleri hatırlatıcıda, kasadan çıkanda ve yerde tanınır; benzeyen işletme kalemi kalır", () => {
  const h = (title: string) => kisiselOdeme({ source: "reminder", kind: "diger", title }, []);
  const c = (x: { store?: string; description?: string }) => kisiselCikis({ kind: "harcama", store: null, description: null, ...x }, [], new Set());
  const ucret = ["Ekip ödemesi", "Kadro ödemesi", "Ekip ödemeleri ocak", "İzin parası", "İzin ücreti", "BES kesintisi", "BES ödemesi", "Advance", "Salary advance", "Personnel", "SSK", "Bağkur", "Bağ-Kur", "BAĞ KUR ocak"];
  for (const t of ucret) assert.deepEqual([h(t), c({ description: t }), c({ store: t })], [true, true, true], t);
  for (const t of ["Beş kilo süt", "Ekipman ödemesi", "Kadrolu ajanda", "İzin belgesi harcı", "Advanced Coffee", "Besler un"]) assert.deepEqual([h(t), c({ description: t }), c({ store: t })], [false, false, false], t);
});

test("kişisel kalem, adın yazımı: iki adın bitişik hâli ve üç parçalı adın ilk adı ile soyadı da tutar", () => {
  const h = (title: string, ad: string) => kisiselOdeme({ source: "reminder", kind: "diger", title }, [ad]);
  const f = (title: string, ad: string) => kisiselOdeme({ source: "invoice", kind: "fatura", title }, [ad]);
  for (const [t, ad] of [["Ayşenur 5000", "Ayşe Nur Kaya"], ["Aysenura yol", "Ayşe Nur Kaya"], ["Alican 5000", "Ali Can Demir"]]) assert.equal(h(t, ad), true, t);
  for (const [t, ad] of [["Derya Yılmaz", "Derya Naz Yılmaz"], ["YILMAZ Derya (kurye)", "Derya Naz Yılmaz"]]) assert.equal(f(t, ad), true, t);
  for (const [t, ad] of [["Derya Naz Gıda", "Derya Naz Yılmaz"], ["Yılmaz Gıda", "Derya Naz Yılmaz"], ["Derya Süt", "Derya Yılmaz"]]) assert.equal(f(t, ad), false, t);
  // Tedarikçinin ve yerin adında da
  for (const [t, ad] of [["Ayşenur Kaya", "Ayşe Nur Kaya"], ["Ayşe Nurkaya", "Ayşe Nur Kaya"], ["DeryaYılmaz", "Derya Yılmaz"]]) {
    assert.equal(f(t, ad), true, t);
    assert.equal(kisiselCikis({ kind: "harcama", store: t, description: null }, [ad], new Set()), true, t);
  }
  for (const [t, ad] of [["Ayşenur Gıda", "Ayşe Nur Kaya"], ["Deryayılmaz Süt", "Derya Yılmaz"]]) assert.equal(f(t, ad), false, t);
  // Bilinen sınır: kayıttaki bitişik adın ayrı yazımı
  assert.equal(h("Ali Can 5000", "Alican Demir"), false);
});

test("kişisel kalem, tedarikçi: adı ücreti andıran gerçek firma listede kalır; kişi ödemesi açıkça yazılı olan düşer", () => {
  const f = (title: string, source = "invoice") => kisiselOdeme({ source: source as never, kind: "fatura", title }, []);
  for (const t of ["Avansas", "Primo Kahve", "Ekstra Gıda", "Usta Ekmek", "Şef Gurme", "Huzur Temizlik", "Casual Dining", "Aylık Dergi", "Maaşallah Kebap", "Kıdemli Yazılım", "Elde Örgü", "Bonus Kart", "Mutlu Posholder"])
    for (const kaynak of ["invoice", "cari"]) {
      assert.equal(f(t, kaynak), false, `${t} ${kaynak}`);
      assert.equal(kisiselCikis({ kind: "harcama", store: t, description: null }, [], new Set()), false, t);
    }
  for (const t of ["Personel servisi", "Personele yemek", "Avans hesabı", "Maaş ödemeleri", "Haftalığı Tolga", "Yevmiye", "SGK", "Sosyal Güvenlik Kurumu", "Haftalık", "Selin aylık", "Aylık ödemesi", "Elden", "İşçilik", "Çalışanlar", "Eleman", "Garson ekstra", "Temizlikçi Fatma", "Bulaşıkçı Hatice", "Stajyer Can", "Part time", "Part-time", "Staff", "Casuals", "Casual labour", "Mshahara", "PAYE April", "Kibarua"]) {
    for (const kaynak of ["invoice", "cari"]) assert.equal(f(t, kaynak), true, `${t} ${kaynak}`);
    assert.equal(kisiselCikis({ kind: "harcama", store: t, description: null }, [], new Set()), true, t);
  }
});

test("kişisel kalem, hatırlatıcının türü: kira ve vergide ada bakılmaz, faturada yalnız açık kişi ödemesi düşer; muhtasar her türde düşer, kira stopajı düşmez", () => {
  const h = (title: string, kind: string, muhtasarRolu: "muhtasar" | "kira_stopaji" | "degil" | null = null) => kisiselOdeme({ source: "reminder", kind: kind as never, title, muhtasarRolu }, ["Eylül Demir", "Mert Kaya", "Muhasebe"]);
  for (const [t, tur] of [["Eylül kirası", "kira"], ["Kaya Gayrimenkul kira", "kira"], ["Huzur Apartmanı aidatı", "kira"], ["Eylül KDV", "vergi"], ["Demir Elektrik faturası", "fatura"], ["İnternet ücreti", "fatura"], ["Sigorta primi", "fatura"], ["Muhasebe ücreti", "odeme"], ["Muhasebe", "odeme"], ["Kira stopajı", "vergi"]]) assert.equal(h(t, tur), false, `${t} ${tur}`);
  for (const [t, tur] of [["Eylül 5000", "odeme"], ["Muhasebeci ücreti", "odeme"], ["Eylül avans", "fatura"], ["Maaş ödemesi", "fatura"], ["SGK", "fatura"], ["Muhtasar", "vergi"], ["Muhtasar", "odeme"], ["Stopaj", "vergi"], ["Ücret stopajı", "vergi"]]) assert.equal(h(t, tur), true, `${t} ${tur}`);
  // Rolü formda seçilmiş
  assert.equal(h("Vergi dairesi beyannamesi", "vergi"), false);
  assert.equal(h("Vergi dairesi beyannamesi", "vergi", "muhtasar"), true);
  assert.equal(h("Stopaj", "vergi", "kira_stopaji"), false);
});

test("kişisel kalem, Kenya: ücretin ve kesintisinin yerel sözcükleri yalnız tam sözcükle düşer", () => {
  const c = (x: Partial<Parameters<typeof kisiselCikis>[0]>) => kisiselCikis({ kind: "harcama", store: null, description: null, categoryName: null, categoryId: null, ...x }, [], new Set());
  for (const t of ["Mshahara", "mshahara wa Aprili", "PAYE April", "SHIF", "NHIF", "NSSF", "Kibarua", "Posho ya chakula"]) for (const x of [{ description: t }, { categoryName: t }, { store: t }]) assert.equal(c(x), true, JSON.stringify(x));
  for (const t of ["Payen Hotel", "Shifa Chemist", "Poshomill"]) for (const x of [{ description: t }, { store: t }]) assert.equal(c(x), false, JSON.stringify(x));
});

test("vardiyaya elle yazılmış ad: şubenin adı, sayı, iki harfli söz ve iş sözcüğü düşer, kalanı tek ad kalır", () => {
  assert.deepEqual(
    vardiyaAdlari(["Ayşegül (Marina)", "Temizlik", "Yedek", "Yeni eleman", "Su", "Kasa", "Kerem 10", "Ayşe Nur Kaya", "Gündüz"], ["Tuzla", "Marina"]),
    ["aysegul", "kerem", "ayse nur kaya", "gunduz"],
  );
});
