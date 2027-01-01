// "Söyleyince yapılır" kararının cümle kümeleri (tests/fixtures/asistan-sozleri; docs/ASISTAN-ISLEMLER.md § 1.3a). `sor`: kart
// tek dokunuş istemeli; `hemen`: düz ve açık komut. Kümeler kuraldan önce yazıldı: geliştirme kümesi kuralı yazarken okunur,
// sınama kümesi yalnız ölçer. Beklenen yanıt kuralı tutturmak için değiştirilmez. `gunluk-`: kontrol maddesi ve kişisel
// hatırlatıcının kümeleri.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { kartSinifi, type SormaKosullari } from "@/lib/assistant/sorma-sinifi";
import type { OpName } from "@/lib/assistant/op-specs";
import { ALL_BRANCHES } from "@/lib/branches";

type Kume = { [D in "tr" | "en"]: Record<string, { sor: string[]; hemen: string[] }> };
type Senaryo = [OpName, SormaKosullari];
export type KumeAdi = "gelistirme" | "sinama" | "gunluk-gelistirme" | "gunluk-sinama";

const SUBELER = [
  { id: "tuzla", name: "Tuzla", kind: "fiziksel" as const },
  { id: "marina", name: "Marina", kind: "fiziksel" as const },
];
const OCAK15 = "2027-01-15";
const OCAK20 = "2027-01-20";
const ORTAK: SormaKosullari = { geriAlinir: true, temiz: true, secili: "tuzla", kayitSubesi: "tuzla", subeler: SUBELER, gun: { bugun: "2027-01-01", gece: false } };
const is = (tool: OpName, adlar: string[], x: SormaKosullari | Partial<SormaKosullari> = {}): Senaryo => [tool, { ...ORTAK, adlar, ...x } as SormaKosullari];
const menu = (tool: "urun_tukendi_yap" | "urun_satisa_ac", ad: string) => is(tool, [ad], { kayitSubesi: ALL_BRANCHES });
const ekle = (ad: string, gun: string, x: object = {}) => is("hatirlatici_ekle", [ad], { degerler: { gun, tekrar: "none", once: { gun: 3, varsayilan: 3 }, ...x } });
const hafta = (tool: OpName, ad: string) => is(tool, [ad], { degerler: { sure: "hafta" } });
const madde = (ad: string) => is("kontrol_maddesi_yanitla", [ad]);
const kisisel = (ad: string, gun: string, saat: string | null, tekrar: "none" | "daily" | "weekly" | "monthly" = "none") =>
  is("hatirlaticim_kaydet", [ad], { kayitSubesi: undefined, degerler: { gun, saat, tekrar } });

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
  metro15: is("fatura_vadesi_ayarla", ["Metro Gıda"], { degerler: { gun: OCAK15 } }),
  ekol20: is("fatura_vadesi_ayarla", ["Ekol"], { degerler: { gun: OCAK20 } }),
  kaldiHafta: hafta("faturasiz_alim_ertele", "Kaldi"),
  kaldi15: is("faturasiz_alim_vadesi", ["Kaldi"], { degerler: { gun: OCAK15 } }),
  ocakNotu: is("ay_notu", ["Ocak"], { degerler: { metinler: ["kira arttı"] } }),
  // Model, kişinin "yazma" sözünü de nota yazmış
  ocakNotuYazma: is("ay_notu", ["Ocak"], { degerler: { metinler: ["kira arttı yazma"] } }),
  subatNotu: is("ay_notu", ["Şubat"], { degerler: { metinler: ["klima bozuldu"] } }),
  sutTahmini: is("hammadde_tahmini", ["Süt"], { yon: true }),
  sutKesin: is("hammadde_tahmini", ["Süt"], { yon: false }),
  sekerTahmini: is("hammadde_tahmini", ["Şeker"], { yon: true }),
  sutTedarikci: is("hammadde_bilgisi_duzenle", ["Süt"], { alanlar: ["supplier"], degerler: { metinler: ["Metro Gıda"] } }),
  sekerAd: is("hammadde_bilgisi_duzenle", ["Şeker"], { alanlar: ["category"], degerler: { metinler: ["Kuru Gıda"] } }),
  elektrikCikar: is("nakit_tahmin_kalemi", ["Elektrik"], { yon: false }),
  elektrikKat: is("nakit_tahmin_kalemi", ["Elektrik"], { yon: true }),
  suCikar: is("nakit_tahmin_kalemi", ["Su"], { yon: false }),
  suKat: is("nakit_tahmin_kalemi", ["Su"], { yon: true }),
  latteSut200: is("recete_degisikligi_oner", ["Latte", "Süt"], { kayitSubesi: ALL_BRANCHES, degerler: { sayi: 200 } }),
  mochaSut180: is("recete_degisikligi_oner", ["Mocha", "Süt"], { kayitSubesi: ALL_BRANCHES, degerler: { sayi: 180 } }),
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
};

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

export function kumeOlc(ad: KumeAdi, yalniz?: OpName) {
  const kume = kumeOku(ad);
  const sonuc = { sor: 0, hemen: 0, sormadanYapildi: [] as string[], gereksizSoru: [] as string[] };
  for (const dil of ["tr", "en"] as const) {
    for (const [senaryo, sozler] of Object.entries(kume[dil])) {
      const [tool, kosul] = SENARYOLAR[senaryo];
      if (yalniz && tool !== yalniz) continue;
      const k = dil === "en" && INGILIZCE_AD[senaryo] ? { ...kosul, adlar: INGILIZCE_AD[senaryo] } : kosul;
      for (const soz of sozler.sor) {
        sonuc.sor++;
        // Sorulması gereken söz panelin dili ne olursa olsun sorulur
        if ([false, true].some((ingilizce) => kartSinifi(tool, { ...k, soz, ingilizce }).sinif === "hemen")) sonuc.sormadanYapildi.push(`${senaryo}: ${soz}`);
      }
      for (const soz of ARTIK_SORULAN.has(tool) ? [] : sozler.hemen) {
        sonuc.hemen++;
        const { sinif, neden } = kartSinifi(tool, { ...k, ...KATALOG, soz, ingilizce: dil === "en" });
        if (sinif !== "hemen") sonuc.gereksizSoru.push(`${senaryo}: ${soz} (${neden})`);
      }
    }
  }
  return sonuc;
}
