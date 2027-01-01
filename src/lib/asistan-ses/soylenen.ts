import { moneyLines, OP_META } from "@/lib/assistant/op-contract";
import { isOpName, PLAN_TOOL, type OpName } from "@/lib/assistant/op-specs";
import { confirmAmountsOf, planStepsOf, type OpCard, type OpCardState } from "@/lib/assistant/ops";
import type { Question } from "@/lib/assistant/question";
import { tabloSinifi } from "@/lib/assistant/sorma-sinifi";
import { DILLER, type Dil } from "@/lib/dil";

import { isAdlari } from "./is-adlari-metin";
import { birimSozu } from "./miktar-metin";
import { soyleMetin } from "./soyle-metin";

/*
 * Sesle söylenen cümle (saf; docs/ASISTAN-SES.md › Sesle iş yapma). Modelin metninden değil kartın YAPISINDAN kurulur: işin adı,
 * konusu, şubesi ve durumu. Tutar hiçbir cümlede yoktur; mal girişi, sayım, zayi ve ikramda miktar söylenir; ödeme, cari, kasadan çıkan ve nakit planı işlerinde konunun adı
 * (tedarikçi, kişi) da söylenmez. Kartın başlığı, satırları, uyarıları, iletisi ve notu buraya hiç girmez.
 */

/** Konusu söylenmeyen işler: ödeme, cari hesap, kasadan çıkan para, nakit planı. Ücret işleri sözleşmeden (moneyPersonal) eklenir */
const KONUSU_GIZLI: ReadonlySet<string> = new Set<OpName>([
  "fatura_odendi",
  "tedarikci_odemesi_ekle",
  "faturasiz_alim_odendi",
  "hatirlatici_odendi",
  "tedarikci_borcu_ekle",
  "faturasiz_alim_ertele",
  "faturasiz_alim_vadesi",
  "faturasiz_alim_bekle",
  "aday_fatura_ayri_alim",
  "kasadan_cikan_ekle",
  "kasadan_alim_gidere_yaz",
  "kasadan_alim_listeden_cikar",
  "kasa_satiri_ayri_tut",
  "nakit_bakiye",
  "nakit_tahmin_kalemi",
]);
const ODEME: ReadonlySet<string> = new Set<OpName>(["fatura_odendi", "tedarikci_odemesi_ekle", "faturasiz_alim_odendi", "hatirlatici_odendi"]);
/** Ödeme mi yazıyor; faturada yalnız ödemesi istendiyse ("istendi") hayır */
const odemeYazar = ({ tool, soz }: Pick<OpCard, "tool" | "soz">): boolean => ODEME.has(tool) && soz?.tur !== "istendi";

/** İki kez sorulup SON onayı da sesle verilebilen işler: miktar ya da durum yazar, tutar yazmaz. Burada olmayanın son onayı ekrandan */
const SESLE_KESIN: ReadonlySet<string> = new Set<OpName>(["mal_girisi_ekle", "sayim_miktari", "urun_kapali_tut", "karaoke_uzat"]);

/** Fiyat yazan ama para etkisi göstermeyen işler (yeni ürün, yeni hammadde): onayı ekrandan */
const FIYAT_YAZAN: ReadonlySet<string> = new Set<OpName>(["urun_ac", "hammadde_ac"]);

export const konusuGizli = (tool: string): boolean => !isOpName(tool) || KONUSU_GIZLI.has(tool) || OP_META[tool].moneyPersonal === true;

// dil-sabit: söz ve ad tanıma
const PARA_KODU = "tl|kes|try|usd|eur|gbp";
const PARA_BIRIMI = `(?:${PARA_KODU}|(?:l[iıİ]ra|kuruş|ş[iİ]l[iİ]n|euro|avro|dolar|sterl[iİ]n|pound)\\p{L}*|shillings?|dollars?|cents?)(?!\\p{L})`;
/** Sayıya bitişen büyüklük: "50 bin", "1,2 milyon", "50k" */
const BUYUKLUK = "(?:k|\\s*(?:b[iİ]n(?:[eiİ]|er|le|den|de|l[iİ]k)?|(?:m[iİ]lyon|m[iİ]lyar)\\p{L}*|thousand|m[iİ]ll[iİ]on))(?!\\p{L})";
const SAYI_ADI =
  "(?:b[iİ]r|[iİ]k[iİ]|üç|dört|beş|altı|yed[iİ]|sek[iİ]z|dokuz|on|y[iİ]rm[iİ]|otuz|kırk|ell[iİ]|altmış|yetm[iİ]ş|seksen|doksan|yüz|b[iİ]n|m[iİ]lyon|m[iİ]lyar|buçuk|yarım|one|two|three|four|five|s[iİ]x|seven|e[iİ]ght|n[iİ]ne|ten|twenty|th[iİ]rty|forty|f[iİ]fty|s[iİ]xty|seventy|e[iİ]ghty|n[iİ]nety|hundred|thousand|m[iİ]ll[iİ]on)";
/** Rakamla ya da yazıyla sayı ve para birimi; yazıyla sayıda birim şart ("Binbir Gıda" ve "iki bin adet" tutar değil) */
const PARA_SOZU = new RegExp(
  `[₺$€£]|(?<![\\p{L}\\d])\\d[\\d.,]*(?:\\s*${PARA_BIRIMI}|${BUYUKLUK})|(?<!\\p{L})(?:${PARA_KODU})\\s*\\d|(?<!\\p{L})${SAYI_ADI}+\\s*${PARA_BIRIMI}`,
  "iu",
);
/** Kuruşlu ya da binlik ayraçlı sayı */
const TUTAR_BICIMI = /\d{1,3}(?:[.,]\d{3})+|\d+[.,]\d{2}(?!\d)/;
/** Ayraçsız büyük sayı ("45000"); yıl ve "KS-2027001" gibi numara değil */
const BUYUK_SAYI = /(?<![\p{L}\d.,:/-])(?!(?:19|20)\d\d(?!\d))\d{4,}(?![\p{L}\d:/-])/u;
/** Birimiyle yazılan miktar ("12,25 kg", "1.500 ml") tutar değildir */
const MIKTAR = /(?<![\p{L}\d.,₺$€£])\d[\d.,]*\s*(?:mg|g|gr|gram|grams?|kg|kilos?|kilogram|ml|cl|dl|l|lt|(?:mili|santi)?litre|(?:milli|centi)?litres?|adet|tane|dilim|paket|koli|kutu|şişe|tepsi|poşet|rulo|demet|porsiyon|pieces?|pcs|slices?|packs?|boxe?s?|cases?|bottles?|trays?|bags?|rolls?|bunch(?:es)?|portions?)(?!\p{L})/giu;
/** Metinde tutar olabilir mi: kararsız kalınca evet (söylenmez) */
export function tutarli(metin: string): boolean {
  const t = metin.replace(MIKTAR, " ");
  return PARA_SOZU.test(t) || TUTAR_BICIMI.test(t) || BUYUK_SAYI.test(t);
}

/** Söylenebilecek ad: parantezi atılmış, kısa; tutar taşıyabiliyorsa boş */
function soylenir(metin: string, enUzun = 80): string {
  const t = metin.replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
  return !t || tutarli(t) || t.length > enUzun ? "" : t;
}

/** İşin söylenen adı; kart işin yönünü söylüyorsa (`soz.tur`) o yönün adı */
function isAdi({ tool, soz }: Pick<OpCard, "tool" | "soz">, dil: Dil): string {
  const adlar = isAdlari(dil) as Readonly<Record<string, string>>;
  const yonlu = `${tool}_${soz?.tur}`;
  return Object.hasOwn(adlar, yonlu) ? adlar[yonlu] : Object.hasOwn(adlar, tool) ? adlar[tool] : soyleMetin(dil).plan;
}

/** Miktarı da duyulan işler: kişi miktarı duymadan son sözünü söylemesin. Tutar değil; birimi tanınmayan miktar söylenmez */
const MIKTARLI: ReadonlySet<string> = new Set<OpName>(["mal_girisi_ekle", "sayim_miktari", "zayi_ikram_ekle"]);
function miktarSozu({ tool, soz }: Pick<OpCard, "tool" | "soz">, dil: Dil): string {
  const m = MIKTARLI.has(tool) ? soz?.miktar : undefined;
  // dil-sabit: kayıttaki birimin anahtarı
  const birim = m?.birim.toLocaleLowerCase("tr-TR") ?? "";
  const adlar = birimSozu(dil);
  if (!m || !/^\d[\d.,]*$/.test(m.sayi) || !Object.hasOwn(adlar, birim)) return "";
  return soylenir(`${m.sayi} ${adlar[birim][m.sayi === "1" ? 0 : 1]}`);
}

/**
 * Son onayı sesle verilebilir mi: kart tutar yazmıyor, tutar yazdırmıyor ve para etkisi göstermiyor. İki kez sorulan işte ayrıca
 * işin listede olması gerekir; planda bütün adımlar
 */
export function sesleKesinlesir(card: Pick<OpCard, "tool" | "subject" | "money" | "confirmAmounts" | "steps">): boolean {
  if (confirmAmountsOf(card).length || moneyLines(card.money).length) return false;
  // Adı söylenemeyen malzemenin ("Bardak 5 binlik") miktarı da sesle kesinleşmez: kişi neyi onayladığını duymaz
  if (MIKTARLI.has(card.tool) && !soylenir(card.subject)) return false;
  if (card.tool === PLAN_TOOL) {
    const adimlar = planStepsOf(card);
    return adimlar.length > 0 && adimlar.every((a) => a.tool !== PLAN_TOOL && sesleKesinlesir({ ...a, steps: undefined }));
  }
  if (!isOpName(card.tool) || OP_META[card.tool].money || FIYAT_YAZAN.has(card.tool)) return false;
  return tabloSinifi(card.tool) !== "ikiKez" || SESLE_KESIN.has(card.tool);
}

/** Sınıfı sunucu yazar; yazmadıysa tablodan */
const ikiKezMi = (card: Pick<OpCard, "tool" | "sinif">): boolean => (card.sinif ? card.sinif === "ikiKez" : card.tool !== PLAN_TOOL && tabloSinifi(card.tool) === "ikiKez");

/** İlk onayı sesle verilebilir mi: iki kez sorulan işte ilk "evet" hiçbir şey yazmaz; bir kez sorulan işte o "evet" son onaydır */
export const sesleOnaylanir = (card: Pick<OpCard, "tool" | "subject" | "sinif" | "money" | "confirmAmounts" | "steps">): boolean => ikiKezMi(card) || sesleKesinlesir(card);

/** "Geri al" sözüyle geri alınabilir mi: yalnız `hemen` türden iş; ötekiler ekrandan */
export const sesleGeriAlinir = (card: Pick<OpCard, "tool">): boolean => tabloSinifi(card.tool) === "hemen";

/** Bir şeyi açan, açık duruma getiren işler ("iş" ya da "iş_yön"): "açayım mı?" sorusuna "evet aç" denir */
const ACAN: ReadonlySet<string> = new Set<OpName | `${OpName}_evet` | `${OpName}_hayir`>(["urun_satisa_ac", "urun_ac", "hammadde_ac", "kontrol_listesi_ac", "kontrol_listesi_etkinlik_evet", "hammadde_aktiflik_evet", "bulgu_cozuldu_hayir"]);
export const acanIs = ({ tool, soz }: Pick<OpCard, "tool" | "soz">): boolean => ACAN.has(tool) || ACAN.has(`${tool}_${soz?.tur}`);

export interface SoylemeBaglami {
  dil: Dil;
  /** Panelin dili: karttaki düğmenin adı ekranda yazdığı gibi söylenir. Verilmezse `dil` */
  panel?: Dil;
  /** Kart ikinci kez soruyor */
  ikinci: boolean;
  /** Kartta Geri al duruyor */
  geriAlinir: boolean;
  /** Yazılı görüşme: konuşma düğmesi yok, kişi yazar */
  yazili?: boolean;
}

/** Kartın şubesi, söylenecek dilde: kart panelin dilinde yazılır, şubenin kendi adı olduğu gibi kalır */
function subeSozu(sube: string, dil: Dil): string {
  const ad = soylenir(sube);
  const sabit = soyleMetin(dil).sabitSube;
  const anahtar = DILLER.flatMap((d) => Object.entries(soyleMetin(d).sabitSube)).find(([, x]) => x === ad)?.[0];
  return anahtar ? sabit[anahtar as keyof typeof sabit] : ad;
}

/** İş, söylenecek hâliyle: adı, konusu, miktarı ve şubesi */
function isSozu(card: OpCard, dil: Dil): string {
  const konu = konusuGizli(card.tool) ? "" : soylenir(card.subject);
  return soyleMetin(dil).is(isAdi(card, dil), [konu, miktarSozu(card, dil), subeSozu(card.branch, dil)].filter(Boolean).join(", "));
}

/** Dokunulacak düğme, cümledeki hâliyle */
const dugmeye = (ad: "onayla" | "kesin", dil: Dil, panel: Dil = dil): string => (panel === dil ? soyleMetin(dil).dugmeye[ad] : soyleMetin(dil).baskaDugmeye(soyleMetin(panel).dugmeAdi[ad]));

/** Bekleyen kart, onay olmayan bir sözden sonra: işin adı, henüz yapılmadığı ve onayın nereden verileceği */
export function bekliyorSozu(card: OpCard, { dil, panel, ikinci, yazili }: Omit<SoylemeBaglami, "geriAlinir">): string {
  const m = soyleMetin(dil);
  const is = isSozu(card, dil);
  if (ikinci ? sesleKesinlesir(card) : sesleOnaylanir(card)) return m[yazili ? "yazili" : "sesli"].bekliyor(is);
  return ikinci ? m.bekliyorKesin(is, dugmeye("kesin", dil, panel)) : m.bekliyorEkran(is, dugmeye("onayla", dil, panel));
}

/** Onay ya da geri alma sunucuda reddedildi, kart eski hâlinde: yapılmadığı ve nedenin ekranda olduğu */
export const reddedildiSozu = (card: OpCard, is: "onay" | "geri", dil: Dil): string => soyleMetin(dil)[is === "geri" ? "geriAlinamadi" : "olmadi"](isSozu(card, dil));

/** Kartın o anki durumunun cümlesi: bekliyorsa soru, bittiyse sonuç. Her zaman kartın DURUMUNDAN; ajanın söylediğinden değil */
export function kartSozu({ card, status, verify }: Pick<OpCardState, "card" | "status" | "verify">, { dil, panel, ikinci, geriAlinir, yazili }: SoylemeBaglami): string {
  const m = soyleMetin(dil);
  const k = m[yazili ? "yazili" : "sesli"];
  const is = isSozu(card, dil);
  switch (status) {
    case "pending":
      if (ikinci) return sesleKesinlesir(card) ? k.kesin(is) : m.kesinEkran(is, dugmeye("kesin", dil, panel));
      // Bir kez sorulan işte bu soru son onaydır: tutar yazıyorsa ekrandan
      if (!ikiKezMi(card) && !sesleKesinlesir(card)) return m.soruEkran(is);
      return odemeYazar(card) ? m.soruOdeme(subeSozu(card.branch, dil)) : m.soru(is);
    case "done":
      if (verify === "mismatch" || verify === "unread") return m.yapildi(is) + m.dogrulanamadi;
      return m.yapildi(is) + (geriAlinir && sesleGeriAlinir(card) ? k.geriAlSozu : "");
    case "failed":
      return m.olmadi(is);
    case "cancelled":
      return m.vazgecildi(is);
    case "expired":
      return m.suresiDoldu(is);
    case "undone":
      return m.geriAlindi(is);
    case "unknown":
      return m.belirsiz(is);
    default:
      return m.suruyor(is);
  }
}

/** Seçenekli soruda okunan seçenek sayısı */
const OKUNAN_SECENEK = 4;

/** Seçenekli sorunun cümlesi: seçenekler kısa ve tutarsızsa okunur, değilse ekrana yollar */
export function soruSozu(q: Pick<Question, "text" | "options">, tool: string, dil: Dil): string {
  const m = soyleMetin(dil);
  const soru = soylenir(q.text, 160);
  const adlar = q.options.map((o) => soylenir(o.label, 40));
  if (!soru || konusuGizli(tool) || !adlar.length || adlar.length > OKUNAN_SECENEK || adlar.some((a) => !a)) return m.secenekEkranda;
  return m.secenekler(soru, adlar.join(", "));
}

/** Seçenekleri yalnız gün olan soru: girdide karşılığı olmadığı için (`vade`, `ilkTarih`) ajan seçileni görüp kendi yazar */
const GUN_SORUSU = "gun";

/** Sorunun düğmesindeki metin ajana gitmez mi: tutarlı bir seçenek, ya da konusu sese kapalı işin gün olmayan sorusu */
export const secenekGizli = (q: Pick<Question, "field" | "options">, tool: string): boolean => (q.field !== GUN_SORUSU && konusuGizli(tool)) || q.options.some((o) => tutarli(o.label) || tutarli(o.value));

/** Kartın açılmama nedeni: sunucunun metni tutarsız, kısa ve konusu sese açık işinse; değilse sabit cümle */
export function retSozu(metin: string, tool: string, dil: Dil): string {
  return (!konusuGizli(tool) && soylenir(metin, 300)) || soyleMetin(dil).ret;
}
