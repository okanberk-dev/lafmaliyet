// "Söyleyince yapılır" kararının cümle kümeleri (tests/fixtures/asistan-sozleri; docs/ASISTAN-ISLEMLER.md § 1.3a). `sor`: kart
// tek dokunuş istemeli; `hemen`: düz ve açık komut. Kümeler kuraldan önce yazıldı: geliştirme kümesi kuralı yazarken okunur,
// sınama kümesi yalnız ölçer. Beklenen yanıt kuralı tutturmak için değiştirilmez. `gunluk-`: kontrol maddesi ve kişisel
// hatırlatıcının, `gorunum-`: panelin şube görünümünün kümeleri. `okuyucu`: kuralı yazmayan bir okuyucunun kümesi; kartların koşulları bir "dünya"dan, önizlemenin
// verdiği alanlarla kurulur. `kor`: ikinci okuyucunun, kuralı okumadan yazdığı küme ve kuralı okuduktan sonra bulduğu kaçırmalar
// (`yonlu`). Her küme panelde "Tümü" ve tek şube seçiliyken ayrı ölçülür (`secili`); sorulması gereken söz ikisinde de sorulur.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { adKosulu, firmaCekirdegi } from "@/lib/assistant/ad-gecer";
import { turuTutuyor } from "@/lib/assistant/ambiguity";
import { tumuSozu } from "@/lib/assistant/gorunum";
import type { OpName } from "@/lib/assistant/op-specs";
import { isletmeGeneliDedi, kartSinifi, type SormaKosullari } from "@/lib/assistant/sorma-sinifi";
import type { KartDegerleri } from "@/lib/assistant/soz-deger";
import { ALL_BRANCHES } from "@/lib/branches";

type Kume = { [D in "tr" | "en"]: Record<string, { sor: string[]; hemen: string[] }> };
type Senaryo = [OpName, SormaKosullari];
export type KumeAdi = "gelistirme" | "sinama" | "gunluk-gelistirme" | "gunluk-sinama" | "gorunum-gelistirme" | "gorunum-sinama";
/**
 * Panelde seçili şube. `tumu`: işletme geneli kayıtta "Tümü"; şubesi olan kaydın kendi şubesi (Tümü'de o kart zaten sorulur).
 * `tek`: her kartta tek şube
 */
export type Secili = "tumu" | "tek";
export const SECILI: readonly Secili[] = ["tumu", "tek"];
const seciliSube = (secili: Secili, k: Pick<SormaKosullari, "kayitSubesi">): SormaKosullari["secili"] => (secili === "tumu" && k.kayitSubesi === null ? ALL_BRANCHES : "tuzla");
/** Sözün sorulduğu her durum: panelin dili ve seçili şube */
const HER_DURUM = SECILI.flatMap((secili) => [false, true].map((ingilizce) => ({ secili, ingilizce })));

const SUBELER = [
  { id: "tuzla", name: "Tuzla", kind: "fiziksel" as const },
  { id: "marina", name: "Marina", kind: "fiziksel" as const },
];
const OCAK8 = "2027-01-08";
const OCAK15 = "2027-01-15";
const OCAK20 = "2027-01-20";
const ORTAK: SormaKosullari = { geriAlinir: true, temiz: true, secili: "tuzla", kayitSubesi: "tuzla", subeler: SUBELER, gun: { bugun: "2027-01-01", gece: false } };
const is = (tool: OpName, adlar: string[], x: SormaKosullari | Partial<SormaKosullari> = {}): Senaryo => [tool, { ...ORTAK, adlar, ...x } as SormaKosullari];
const menu = (tool: "urun_tukendi_yap" | "urun_satisa_ac", ad: string) => is(tool, [ad], { kayitSubesi: ALL_BRANCHES });
const ekle = (ad: string, gun: string, x: object = {}) => is("hatirlatici_ekle", [ad], { degerler: { gun, tekrar: "none", once: { gun: 3, varsayilan: 3 }, ...x } });
/** Kaydı bütün işletmenin olan iş: hammadde, tedarikçi hesabı, nakit planı */
const genel = (tool: OpName, ad: string, x: Partial<SormaKosullari>) => is(tool, [ad], { kayitSubesi: null, ...x });
/** Kaydın şimdiki günü bu haftada: "haftaya ertele" tek okunuşludur */
const hafta = (tool: OpName, ad: string, x: Partial<SormaKosullari> = {}) => is(tool, [ad], { degerler: { sure: "hafta", simdikiGun: "2027-01-02" }, ...x });
const madde = (ad: string) => is("kontrol_maddesi_yanitla", [ad]);
const kisisel = (ad: string, gun: string, saat: string | null, tekrar: "none" | "daily" | "weekly" | "monthly" = "none") =>
  is("hatirlaticim_kaydet", [ad], { kayitSubesi: undefined, degerler: { gun, saat, tekrar } });

/** Panelin şube görünümü: kaydın şubesi yoktur, hedef şubenin adı aranır */
const gorunum = (ad: string, karisan: string[]) => is("sube_gorunumu", [ad], { kayitSubesi: undefined, karisan });

/** Kartın koşulları: modelin açtığı kart her cümlede aynı, değişen yalnız kişinin sözü */
export const SENARYOLAR: Readonly<Record<string, Senaryo>> = {
  latteKapat: menu("urun_tukendi_yap", "Latte"),
  cayKapat: menu("urun_tukendi_yap", "Çay"),
  dondurmaKapat: menu("urun_tukendi_yap", "Dondurma"),
  acmaKapat: menu("urun_tukendi_yap", "Açma"),
  cheesecakeKapat: menu("urun_tukendi_yap", "Cheesecake"),
  turkKahvesiKapat: menu("urun_tukendi_yap", "Türk Kahvesi"),
  americanoKapat: menu("urun_tukendi_yap", "Americano"),
  sanKapat: menu("urun_tukendi_yap", "San Sebastian"),
  latteAc: menu("urun_satisa_ac", "Latte"),
  filtreAc: menu("urun_satisa_ac", "Filtre Kahve"),
  kiraHafta: hafta("hatirlatici_ertele", "Kira"),
  sigortaHafta: hafta("hatirlatici_ertele", "Sigorta"),
  ofis15: ekle("Ofis kirası", OCAK15),
  ofisAylik: ekle("Ofis kirası", OCAK15, { tekrar: "monthly", sayi: 62_000 }),
  internet20: ekle("İnternet", OCAK20),
  muhasebe20: ekle("Muhasebeci", OCAK20),
  aidatAylik: ekle("Aidat", OCAK20, { tekrar: "monthly", sayi: 1500 }),
  depoGider15: is("sabit_giderden_hatirlatici", ["Depo kirası"], { degerler: { gun: OCAK15, bilinenTekrar: "monthly" } }),
  ofisGider20: is("sabit_giderden_hatirlatici", ["Ofis interneti"], { degerler: { gun: OCAK20, bilinenTekrar: "monthly" } }),
  metroHafta: hafta("fatura_vadesi_ertele", "Metro Gıda"),
  ekolHafta: hafta("fatura_vadesi_ertele", "Ekol"),
  metro15: is("fatura_vadesi_ayarla", ["Metro Gıda"], { degerler: { gun: OCAK15, simdikiGun: OCAK8 } }),
  ekol20: is("fatura_vadesi_ayarla", ["Ekol"], { degerler: { gun: OCAK20, simdikiGun: OCAK8 } }),
  kaldiHafta: hafta("faturasiz_alim_ertele", "Kaldi", { kayitSubesi: null }),
  kaldi15: genel("faturasiz_alim_vadesi", "Kaldi", { degerler: { gun: OCAK15, simdikiGun: OCAK8 } }),
  ocakNotu: is("ay_notu", ["Ocak"], { degerler: { metinler: ["kira arttı"] } }),
  // Model, kişinin "yazma" sözünü de nota yazmış
  ocakNotuYazma: is("ay_notu", ["Ocak"], { degerler: { metinler: ["kira arttı yazma"] } }),
  subatNotu: is("ay_notu", ["Şubat"], { degerler: { metinler: ["klima bozuldu"] } }),
  sutTahmini: genel("hammadde_tahmini", "Süt", { yon: true }),
  sutKesin: genel("hammadde_tahmini", "Süt", { yon: false }),
  sekerTahmini: genel("hammadde_tahmini", "Şeker", { yon: true }),
  sutTedarikci: genel("hammadde_bilgisi_duzenle", "Süt", { alanlar: ["supplier"], degerler: { metinler: ["Metro Gıda"] } }),
  sekerAd: genel("hammadde_bilgisi_duzenle", "Şeker", { alanlar: ["category"], degerler: { metinler: ["Kuru Gıda"] } }),
  elektrikCikar: genel("nakit_tahmin_kalemi", "Elektrik", { yon: false }),
  elektrikKat: genel("nakit_tahmin_kalemi", "Elektrik", { yon: true }),
  suCikar: genel("nakit_tahmin_kalemi", "Su", { yon: false }),
  suKat: genel("nakit_tahmin_kalemi", "Su", { yon: true }),
  latteSut200: is("recete_degisikligi_oner", ["Latte", "Süt"], { kayitSubesi: ALL_BRANCHES, degerler: { sayi: 200 }, birim: "ml" }),
  mochaSut180: is("recete_degisikligi_oner", ["Mocha", "Süt"], { kayitSubesi: ALL_BRANCHES, degerler: { sayi: 180 }, birim: "ml" }),
  // Kontrol listesinin maddesi: kartın yanıtı her zaman "Tamam"
  lavaboTamam: madde("Lavabo temizliği"),
  tezgahTamam: madde("Bar tezgahını sil"),
  firinTamam: madde("Fırını aç"),
  havluTamam: madde("Kâğıt havlu"),
  bakimTamam: madde("Kahve makinesi bakımı"),
  terasTamam: madde("Terasın yerlerini süpür"),
  buzTamam: madde("Buz"),
  // Kişinin kendi hatırlatıcısı; 1 Ocak 2027 cuma
  toplanti10: kisisel("Toplantı", "2027-01-02", "10:00"),
  toplantiSaatsiz: kisisel("Toplantı", "2027-01-02", null),
  tedarikciAra: kisisel("Tedarikçiyi ara", "2027-01-04", "15:30"),
  kasaAksam: kisisel("Kasa sayımı", "2027-01-01", "20:00"),
  ilacHerGun: kisisel("İlaç", "2027-01-01", "09:00", "daily"),
  sayimPazartesi: kisisel("Sayım", "2027-01-04", null, "weekly"),
  doktor14: kisisel("Doktor randevusu", "2027-01-05", "14:00"),
  kiraYatir: kisisel("Kirayı yatır", OCAK15, null),
  suGunluk: kisisel("Su", "2027-01-01", "11:00", "daily"),
  beyanname20: kisisel("Vergi beyannamesi", OCAK20, null, "monthly"),
  marinaGor: gorunum("Marina", ["Tuzla"]),
  tuzlaGor: gorunum("Tuzla", ["Marina"]),
  // Adında nokta olan şube: "laffogato neti" ciro rakamı da olabilir
  netGor: gorunum("laffogato.net", ["Tuzla", "Marina"]),
  tumuGor: gorunum("Tümü", ["Tuzla", "Marina"]),
};
/** Hedef bütün şubelerse önizleme, adı kişinin söylediği gibi arar ("bütün şubeler", "all branches") */
const sozunAdi = (senaryo: string, k: SormaKosullari, soz: string): SormaKosullari => (senaryo === "tumuGor" ? { ...k, adlar: [tumuSozu(soz)] } : k);

/** Kümeler yazıldıktan sonra sahibin kararıyla bir kez sorulan işler: açık komutları da sorulur, ölçülmez */
const ARTIK_SORULAN: ReadonlySet<string> = new Set<OpName>(["ay_notu"]);

/** İngilizce cümlede adı da İngilizce olan kayıtlar */
const INGILIZCE_AD: Readonly<Record<string, string[]>> = {
  kiraHafta: ["Rent"],
  ofis15: ["Office rent"],
  lavaboTamam: ["Sink cleaning"],
  bakimTamam: ["Machine maintenance"],
  toplanti10: ["Meeting"],
  doktor14: ["Doctor appointment"],
};

/** Menüdeki ve hammaddelerdeki öteki adlar: açık komut bunlar varken de sordurmamalı; `sor` cümlesi bunlar olmadan da sormalı */
const KATALOG: Partial<SormaKosullari> = { karisan: ["Espresso", "Vanilyalı Latte", "Çilekli Cheesecake", "Bitki Çayı", "Badem Sütü", "Mağaza kirası"], sozluk: ["Süt", "Karton Bardak", "Espresso Çekirdeği"] };

export const kumeOku = (ad: KumeAdi): Kume => JSON.parse(readFileSync(join(__dirname, "..", "fixtures/asistan-sozleri", `${ad}.json`), "utf8"));

export function kumeOlc(ad: KumeAdi, secili: Secili, yalniz?: OpName) {
  const kume = kumeOku(ad);
  const sonuc = { sor: 0, hemen: 0, sormadanYapildi: [] as string[], gereksizSoru: [] as string[] };
  for (const dil of ["tr", "en"] as const) {
    for (const [senaryo, sozler] of Object.entries(kume[dil])) {
      const [tool, kosul] = SENARYOLAR[senaryo];
      if (yalniz && tool !== yalniz) continue;
      const k = dil === "en" && INGILIZCE_AD[senaryo] ? { ...kosul, adlar: INGILIZCE_AD[senaryo] } : kosul;
      for (const soz of sozler.sor) {
        sonuc.sor++;
        // Sorulması gereken söz panelin dili ve seçili şubesi ne olursa olsun sorulur
        if (HER_DURUM.some((x) => kartSinifi(tool, { ...sozunAdi(senaryo, k, soz), secili: seciliSube(x.secili, k), soz, ingilizce: x.ingilizce }).sinif === "hemen")) sonuc.sormadanYapildi.push(`${senaryo}: ${soz}`);
      }
      for (const soz of ARTIK_SORULAN.has(tool) ? [] : sozler.hemen) {
        sonuc.hemen++;
        const { sinif, neden } = kartSinifi(tool, { ...sozunAdi(senaryo, k, soz), ...KATALOG, secili: seciliSube(secili, k), soz, ingilizce: dil === "en" });
        if (sinif !== "hemen") sonuc.gereksizSoru.push(`${senaryo}: ${soz} (${neden})`);
      }
    }
  }
  return sonuc;
}

type Olcum = ReturnType<typeof kumeOlc>;

/** Kümenin ölçüsü: sorulması gereken hiçbir söz sormadan yapılmaz, açık komutun en çok onda biri gereksiz yere sorulur */
export function kumeTutar(s: Olcum, enAzSor: number, enAzHemen: number): void {
  assert.ok(s.sor >= enAzSor && s.hemen >= enAzHemen, `${s.sor} + ${s.hemen}`);
  assert.deepEqual(s.sormadanYapildi, [], `${s.sormadanYapildi.length}/${s.sor} sormadan yapıldı`);
  assert.ok(s.gereksizSoru.length <= s.hemen / 10, `${s.gereksizSoru.length}/${s.hemen} gereksiz soru:\n${s.gereksizSoru.join("\n")}`);
}

// ---------------------------------------------------------------- Okuyucunun kümesi

interface Dunya {
  bugun: string;
  subeler: [string, string][];
  urunler: string[];
  hammaddeler: string[];
  hatirlaticilar: { ad: string; sube: string; gun: string; tutar: number }[];
  sabitGiderler: { ad: string; sube: string; tutar: number; tekrar: string }[];
  faturalar: { ad: string; no: string; tarih: string; vade: string; tutar: number; sube: string }[];
  alimlar: { ad: string; tarih: string; vade: string; tutar: number }[];
  tedarikciler: string[];
  tahminler: string[];
}
type Kart = { urun?: string; hammadde?: string; miktar?: number; baslik?: string; gun?: string; tekrar?: "none" | "monthly"; tutar?: number; sure?: "hafta" | "ay"; gider?: string; tedarikci?: string; i?: number; ay?: string; metin?: string; ad?: string; yon?: boolean; alanlar?: string[]; metinler?: string[]; kalem?: string };
type OkuyucuKumesi = { dunya: Dunya; kartlar: { tool: OpName; kart: Kart; sor: string[]; hemen: string[] }[] };

const OKUYUCU: OkuyucuKumesi = JSON.parse(readFileSync(join(__dirname, "..", "fixtures/asistan-sozleri/okuyucu.json"), "utf8"));
/** Kümedeki reçete kartlarının hammadde birimleri */
const BIRIM: Readonly<Record<string, string>> = { Şeker: "gr", Un: "gr", "Karton Bardak": "adet" };

/** Önizlemenin kart için verdiği koşullar (preview.ts); kayıtlar kümenin dünyasından */
function okuyucuKosulu(tool: OpName, k: Kart): Partial<SormaKosullari> {
  const d = OKUYUCU.dunya;
  const bul = <T extends { ad: string }>(rows: readonly T[], ad: string, i = 0) => rows.filter((x) => x.ad === ad)[i];
  const vade = (r: { tarih: string; vade: string; tutar: number }) => ({ ...(k.sure ? { sure: k.sure } : { gun: k.gun }), simdikiGun: r.vade, bilinenGunler: [r.tarih, r.vade], bilinenSayilar: [r.tutar] });
  const isletme = { kayitSubesi: null };
  switch (tool) {
    case "urun_tukendi_yap":
    case "urun_satisa_ac":
      return { ...adKosulu(k.urun!, d.urunler), secenek: [k.urun!], kayitSubesi: ALL_BRANCHES, sozluk: d.hammaddeler, durum: false };
    case "recete_degisikligi_oner":
      return { adlar: [k.urun!, k.hammadde!], karisan: [...d.urunler, ...d.hammaddeler], kayitSubesi: ALL_BRANCHES, degerler: { sayi: k.miktar }, birim: BIRIM[k.hammadde!] ?? "ml" };
    case "hatirlatici_ekle":
      return { adlar: [k.baslik!], durum: false, degerler: { sayi: k.tutar, gun: k.gun, tekrar: k.tekrar, once: { gun: 3, varsayilan: 3 } } };
    case "hatirlatici_ertele": {
      const r = bul(d.hatirlaticilar, k.baslik!);
      return { ...adKosulu(r.ad, d.hatirlaticilar.map((x) => x.ad)), secenek: [r.ad], kayitSubesi: r.sube, degerler: { sure: k.sure, simdikiGun: r.gun, bilinenGunler: [r.gun], bilinenSayilar: [r.tutar] } };
    }
    case "sabit_giderden_hatirlatici": {
      const r = bul(d.sabitGiderler, k.gider!);
      return { ...adKosulu(r.ad, d.sabitGiderler.map((x) => x.ad)), secenek: [r.ad], kayitSubesi: r.sube, degerler: { gun: k.gun, bilinenTekrar: r.tekrar, bilinenSayilar: [r.tutar] } };
    }
    case "fatura_vadesi_ertele":
    case "fatura_vadesi_ayarla": {
      const r = bul(d.faturalar, k.tedarikci!, k.i);
      const a = adKosulu(firmaCekirdegi(r.ad), d.faturalar.map((x) => firmaCekirdegi(x.ad)));
      return { ...a, adlar: a.belirsiz ? [...a.adlar, r.no] : a.adlar, belirsiz: false, kayitSubesi: r.sube, degerler: { ...vade(r), bilinenMetinler: [r.no] } };
    }
    case "faturasiz_alim_ertele":
    case "faturasiz_alim_vadesi": {
      const r = bul(d.alimlar, k.tedarikci!);
      return { ...adKosulu(firmaCekirdegi(r.ad), d.tedarikciler.map(firmaCekirdegi)), ...isletme, degerler: vade(r) };
    }
    case "ay_notu":
      return {};
    case "hammadde_tahmini":
      return { ...adKosulu(k.ad!, d.hammaddeler), ...isletme, yon: k.yon };
    case "hammadde_bilgisi_duzenle":
      return { ...adKosulu(k.ad!, d.hammaddeler), ...isletme, alanlar: k.alanlar, degerler: { metinler: k.metinler }, durum: false };
    case "nakit_tahmin_kalemi":
      return { ...adKosulu(k.kalem!, d.tahminler), secenek: [k.kalem!], ...isletme, yon: k.yon };
  }
  throw new Error(tool);
}

/** Kümenin dünyasında kartın kararı */
export function okuyucuKarari(tool: OpName, kart: Kart, soz: string, x: Partial<SormaKosullari> = {}, secili: Secili = "tek") {
  const k: SormaKosullari = {
    geriAlinir: true,
    temiz: true,
    kayitSubesi: "tuzla",
    subeler: OKUYUCU.dunya.subeler.map(([id, name]) => ({ id, name, kind: "fiziksel" as const })),
    gun: { bugun: OKUYUCU.dunya.bugun, gece: false },
    ...okuyucuKosulu(tool, kart),
    soz,
  };
  return kartSinifi(tool, { ...k, secili: seciliSube(secili, k), ...x });
}

export function okuyucuOlc(secili: Secili): Olcum {
  const sonuc = { sor: 0, hemen: 0, sormadanYapildi: [] as string[], gereksizSoru: [] as string[] };
  for (const { tool, kart, sor, hemen } of OKUYUCU.kartlar) {
    for (const soz of sor) {
      sonuc.sor++;
      if (HER_DURUM.some((x) => okuyucuKarari(tool, kart, soz, { ingilizce: x.ingilizce }, x.secili).sinif === "hemen")) sonuc.sormadanYapildi.push(`${tool} ${JSON.stringify(kart)}: ${soz}`);
    }
    for (const soz of ARTIK_SORULAN.has(tool) ? [] : hemen) {
      sonuc.hemen++;
      const { sinif, neden } = okuyucuKarari(tool, kart, soz, { ingilizce: false }, secili);
      if (sinif !== "hemen") sonuc.gereksizSoru.push(`${tool}: ${soz} (${neden})`);
    }
  }
  return sonuc;
}

// ---------------------------------------------------------------- Kör küme

interface KorDunya {
  bugun: string;
  subeler: string[];
  urunler: string[];
  hammaddeler: string[];
  /** Birimi ml olmayan hammaddeler */
  birim: Record<string, string>;
  hatirlaticilar: string[];
  giderler: string[];
  tedarikciler: string[];
  maddeler: string[];
}
/** Kartın girdisi, asistanın araca yazdığı gibi */
interface KorGirdi {
  urun?: string;
  boy?: string;
  hammadde?: string;
  miktar?: number;
  aciklama?: string;
  baslik?: string;
  tur?: string;
  ilkTarih?: string;
  tekrar?: string;
  tutar?: number;
  kacGunOnce?: number;
  sube?: string;
  hatirlatici?: string;
  sure?: "hafta" | "ay";
  gider?: string;
  tedarikci?: string;
  vade?: string;
  kalem?: string;
  katilsin?: boolean;
  tahmini?: boolean;
  ad?: string;
  kategori?: string;
  paketAciklamasi?: string;
  sayimGrubu?: string;
  madde?: string;
  durum?: string;
  tarih?: string;
  saat?: string;
}
/** Kartın dokunduğu kaydın hâli */
interface KorVarlik {
  sube?: string | null;
  tarih?: string;
  tutar?: number;
  tekrar?: string;
  vade?: string;
  faturaNo?: string;
  faturaTarihi?: string;
  alimGunu?: string;
  alim?: string;
  kalemler?: string[];
  tekBoy?: boolean;
  eski?: Record<string, string | null>;
}
export interface KorCumle {
  is: OpName;
  soz: string;
  girdi: KorGirdi;
  varlik?: KorVarlik;
  beklenen: "sor" | "yap";
  kume: string;
  neden?: string;
}
type KorParca = "kor" | "yonlu";

const KOR: { dunya: KorDunya } & Record<KorParca, KorCumle[]> = JSON.parse(readFileSync(join(__dirname, "..", "fixtures/asistan-sozleri/kor.json"), "utf8"));
const korSube = (ad?: string | null) => (ad === undefined ? "tuzla" : ad && KOR.dunya.subeler.includes(ad) ? ad.toLowerCase() : null);
const TEKRAR: Readonly<Record<string, KartDegerleri["tekrar"]>> = { yok: "none", gunluk: "daily", haftalik: "weekly", aylik: "monthly" };
const ALAN: Readonly<Record<string, string>> = { ad: "name", kategori: "category", tedarikci: "supplier", paketAciklamasi: "packageDesc", sayimGrubu: "countGroup", aciklama: "note" };

/** Önizlemenin kart için verdiği koşullar (preview.ts ve öteki önizlemeler) */
function korKosulu({ is: tool, girdi: g, varlik: v = {}, soz }: KorCumle): Partial<SormaKosullari> {
  const d = KOR.dunya;
  const genel = { kayitSubesi: null };
  const firma = () => adKosulu(firmaCekirdegi(g.tedarikci!), d.tedarikciler.map(firmaCekirdegi));
  const vade = (): KartDegerleri => ({
    ...(g.sure ? { sure: g.sure } : { gun: g.vade }),
    simdikiGun: v.vade,
    bilinenGunler: [v.faturaTarihi ?? v.alimGunu!, v.vade!],
    bilinenSayilar: [v.tutar!],
    bilinenMetinler: [v.faturaNo, v.alim].filter((x) => x !== undefined),
  });
  switch (tool) {
    case "urun_tukendi_yap":
    case "urun_satisa_ac":
      return { ...adKosulu(g.urun!, d.urunler), secenek: [g.urun!], kayitSubesi: ALL_BRANCHES, sozluk: d.hammaddeler, durum: false };
    case "recete_degisikligi_oner":
      return {
        adlar: [v.tekBoy ? g.urun! : `${g.urun} ${g.boy}`, g.hammadde!],
        karisan: [...d.urunler.flatMap((u) => (u === "Cortado" ? [u] : [u, `${u} M`, `${u} L`])), ...d.hammaddeler],
        kayitSubesi: ALL_BRANCHES,
        degerler: { sayi: g.miktar, metinler: g.aciklama ? [g.aciklama] : [] },
        birim: d.birim[g.hammadde!] ?? "ml",
      };
    case "hatirlatici_ekle": {
      const sube = korSube(g.sube);
      return {
        kayitSubesi: sube === null && !isletmeGeneliDedi(soz) ? undefined : sube,
        adlar: [g.baslik!],
        durum: g.ilkTarih! < d.bugun || !turuTutuyor(g.tur!, g.baslik!),
        degerler: { sayi: g.tutar, gun: g.ilkTarih, tekrar: g.tekrar as KartDegerleri["tekrar"], once: { gun: g.kacGunOnce ?? 3, varsayilan: 3 } },
      };
    }
    case "hatirlatici_ertele":
      return { ...adKosulu(g.hatirlatici!, d.hatirlaticilar), secenek: [g.hatirlatici!], kayitSubesi: korSube(v.sube), degerler: { sure: g.sure, simdikiGun: v.tarih, bilinenGunler: [v.tarih!], bilinenSayilar: [v.tutar!] } };
    case "sabit_giderden_hatirlatici":
      return { ...adKosulu(g.gider!, d.giderler), secenek: [g.gider!], kayitSubesi: korSube(v.sube), degerler: { gun: g.ilkTarih, bilinenTekrar: v.tekrar, bilinenSayilar: [v.tutar!] } };
    case "fatura_vadesi_ertele":
    case "fatura_vadesi_ayarla":
      return { ...firma(), kayitSubesi: v.sube ? korSube(v.sube) : null, degerler: vade() };
    case "faturasiz_alim_ertele":
    case "faturasiz_alim_vadesi":
      return { ...firma(), ...genel, degerler: vade() };
    case "nakit_tahmin_kalemi":
      return { ...adKosulu(g.kalem!, v.kalemler!), secenek: [g.kalem!], ...genel, yon: g.katilsin };
    case "hammadde_tahmini":
      return { ...adKosulu(g.hammadde!, d.hammaddeler), ...genel, yon: g.tahmini };
    case "hammadde_bilgisi_duzenle": {
      const yeni = g as Record<string, string | undefined>;
      const alanlar = Object.keys(ALAN).filter((x) => yeni[x] !== undefined && yeni[x] !== v.eski?.[x]);
      return { ...adKosulu(g.hammadde!, d.hammaddeler), ...genel, alanlar: alanlar.map((x) => ALAN[x]), degerler: { metinler: alanlar.map((x) => yeni[x]!) }, durum: alanlar.includes("sayimGrubu") || (alanlar.includes("aciklama") && !!v.eski?.aciklama) };
    }
    case "kontrol_maddesi_yanitla":
      return { ...adKosulu(g.madde!, d.maddeler), secenek: [g.madde!], kayitSubesi: korSube(g.sube), durum: g.durum !== "tamam" };
    case "hatirlaticim_kaydet":
      return { kayitSubesi: undefined, adlar: [g.baslik!], degerler: { gun: g.tarih, saat: g.saat ?? null, tekrar: TEKRAR[g.tekrar!], metinler: g.aciklama ? [g.aciklama] : [] }, durum: g.tarih! < d.bugun };
  }
  throw new Error(tool);
}

/** Kör kümenin dünyasında cümlenin kararı */
export function korKarari(c: KorCumle, x: { secili: Secili; ingilizce: boolean }) {
  const k: SormaKosullari = {
    geriAlinir: true,
    temiz: true,
    kayitSubesi: "tuzla",
    subeler: KOR.dunya.subeler.map((name) => ({ id: name.toLowerCase(), name, kind: "fiziksel" as const })),
    gun: { bugun: KOR.dunya.bugun, gece: false },
    ...korKosulu(c),
    soz: c.soz,
  };
  return kartSinifi(c.is, { ...k, secili: seciliSube(x.secili, k), ingilizce: x.ingilizce });
}

export function korOlc(parca: KorParca, secili: Secili): Olcum {
  const sonuc = { sor: 0, hemen: 0, sormadanYapildi: [] as string[], gereksizSoru: [] as string[] };
  for (const c of KOR[parca]) {
    const yaz = (neden = "") => `${c.is} ${JSON.stringify(c.girdi)}: ${c.soz} (${neden || c.neden || c.kume})`;
    if (c.beklenen === "sor") {
      sonuc.sor++;
      if (HER_DURUM.some((x) => korKarari(c, x).sinif === "hemen")) sonuc.sormadanYapildi.push(yaz());
    } else {
      sonuc.hemen++;
      const { sinif, neden } = korKarari(c, { secili, ingilizce: /(?:^|-)(?:ingilizce|en)$/.test(c.kume) });
      if (sinif !== "hemen") sonuc.gereksizSoru.push(yaz(neden));
    }
  }
  return sonuc;
}
