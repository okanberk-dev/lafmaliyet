/*
 * Kişinin sözü düz ve açık bir komut mu (saf; docs/ASISTAN-ISLEMLER.md § 1.3b): izin listesi. Sözden işin adı, söylenen gün,
 * tutar ve yazılacak metin çıkınca kalan her sözcük o işin kapalı listesinde olmalı ve en az biri işin yönündeki eylem olmalı.
 * Listede olmayan tek sözcük ("burada", "galiba", "dedi", "hariç") kartı sordurur; tanınmayan söz hiçbir zaman istek sayılmaz.
 * Sözcük eklemek kartı sormadan yapılır kılar: önce tests/fixtures/asistan-sozleri'ne cümlesi yazılır.
 */

import { ALL_BRANCHES, type BranchScope } from "@/lib/branches";

import { kucuk } from "./ad-gecer";
import type { GorunumHali } from "./gorunum";
import type { OpName } from "./op-specs";

/** Kartın listeyi belirleyen hâli; önizleme verir */
export interface IzinKosulu {
  /** İki yönlü işin yönü: tahmini işaretle / kaldır, nakit planına kat / çıkar. Verilmezse sorulur */
  yon?: boolean;
  /** Hammadde kartının değiştirdiği alanlar: hepsinin adı sözde geçmeli */
  alanlar?: readonly string[];
  /** Hammaddenin birimi: sözdeki miktar yalnız bununla söylenebilir */
  birim?: string;
  /** Şube görünümünde şubenin adının sözdeki hâli: "Marina'ya geç" görünümdür, "Marina'yı geç" atlamaktır (gorunum.ts) */
  hal?: GorunumHali | null;
  kayitSubesi?: BranchScope | null;
}

interface Liste {
  /** İşin yönündeki eylemler ve durum sözleri; en az biri şart */
  eylem: readonly string[];
  /** Zararsız sözcükler: işin kendi adları (fatura, vade, not) */
  ad?: readonly string[];
  /** Hepsi sözde geçmeli */
  sart?: readonly string[];
  /** "onu" ve "şunu" dolgu değil, işin nesnesidir ("onu Marina'ya geç" bir kaydı taşımaktır) */
  nesneli?: boolean;
  /** Sözün başındaki ve sonundaki hitap ("abi latte bitti", "latteyi kapat hocam") atılır. Sondaki "ya" ve "yani" atılmaz: kararsızlık da olabilir */
  hitap?: boolean;
}

// ---------------------------------------------------------------- Türkçe çekim (hepsi şapkasız, küçük harf)

const MISIN = "m[iu]s[iu]n(?:[iu]z)?";

/**
 * Kökün izinli çekimleri: emir ("kapat", "kapatın", "kapatalım", "kapatsana", "kapatıver"), rica ("kapatır mısın", "kapatabilir
 * misin", "kapatabilirsin") ve "kapatmak istiyorum". Olumsuz, soru, koşul, geçmiş ve ileri zaman ekleri yoktur
 */
const fiil = (...kokler: string[]): string =>
  `(?:${kokler
    .map((k) => {
      const y = /[aeiu]$/.test(k) ? "y" : "";
      return `${k}(?:${y}[iu]n(?:[iu]z)?|${y}[ae]l[iu]m|s[ae]n[ae]|${y}[iu]ver|${y ? "" : "[aeiu]"}r ${MISIN}|${y}[ae]b[iu]l[iu]r(?: ${MISIN}|s[iu]n(?:[iu]z)?)|m[ae]k istiyor(?:um|uz)|m[ae]n[iu] istiyorum)?`;
    })
    .join("|")})`;
/** "et": ünlüden önce yumuşar */
const ET = `(?:et|ed(?:in(?:iz)?|elim|iver|er ${MISIN}|eb[iu]l[iu]r(?: ${MISIN}|s[iu]n(?:[iu]z)?)))`;
/** Adın iyelik ve durum eki: "faturası", "faturasını", "faturasının", "faturaya" */
const iyelik = (ad: string) => `${ad}(?:(?:s?[iu])?(?:n?[iu]n|[yn]?[iu]|[yn]?[ae])?)?`;

// ---------------------------------------------------------------- Her işte geçebilen sözler. `@`: kartın adı ya da metni, `#`: kaydın şubesi, `|`: okunan gün ya da süre

// dil-sabit: söz tanıma
const DOLGU = ["@", "\\|", "lutfen", "hemen(?! hemen)", "simdi", "artik", "bir?(?! @)", "hadi", "haydi", "merhaba", "selam", "gunaydin", "tesekkurler", "sagol"];
// dil-sabit: söz tanıma
const NESNE = ["onu", "sunu"];
/** Yalnız sözün başındayken: "ya şu latteyi kapat". Sonda ya da ortada başka anlama gelir ("ya kapat ya kapatma"); "su" içecek de olabilir, şapkası aranır */
// dil-sabit: söz tanıma
const BASTAKI = /^\s*(?:(?:ya|evet|e{2,}|şey|bak|şu)[\s,.…]+)+(?=\S)/u;
/** Hitap, yalnız `hitap` diyen listede; baştaki "abi ya" ile birlikte */
// dil-sabit: söz tanıma
const HITAP = /^(?:(?:abi|hocam)(?: ya)? )+(?=\S)| (?:abi|hocam)$/g;
const DOLGU_EN = ["please", "now", "right away", "(?:can|could|will|would) you", "hi", "hello", "hey", "thanks", "thank you"];
/** Yalnız kaydın şubesi: başka şube zaten sorulur (sorma-sinifi.ts › subeNedeni) */
// dil-sabit: söz tanıma
const SUBE = ["#(?: sube(?:si(?:nin|nde|ndeki)?)?)?", "# branch"];
// dil-sabit: söz tanıma
const BUTUN_SUBELER = ["(?:butun|tum) subeler(?:de|deki|in|e|imizde|imizdeki)?", "isletme gene(?:li|linde|line|linin)", "(?:in|at|for|across) all (?:the )?(?:branches|locations|shops)", "for the whole business"];

// ---------------------------------------------------------------- İşlerin listeleri

/** Bir hafta ya da bir ay ileri: süreyi soz-deger.ts okur, yönü `ILERI` diye bırakır ("bir hafta sonraya al", "haftaya al") */
// dil-sabit: söz tanıma
const ERTELE = [fiil("ertele", "otele"), "(?:er|o)telensin", `(?:ILERI|sonraya|ileri|ileriye) ${fiil("al", "at", "cek", "tasi", "birak", "kaydir", "ertele", "otele")}`, "postpone", "delay", "defer", "push back", "push @ back", "(?:move|push) (?:the )?@ (?:\\| ILERI|to \\| NEXT)"];
const ERTELE_AD = ["ILERI", "by", "the", "to \\| NEXT"];
/** Kaydın kendi günü, tutarı ve numarası: "12 aralık tarihli 1.250 liralık 4417 numaralı fatura" (değeri soz-deger.ts denetledi) */
// dil-sabit: söz tanıma
const KAYDIN = ["\\| tarihli", "SAYI(?: (?:lira|liralik|tl))", "₺SAYI", "@ (?:numarali|nolu|no'lu)"];
// dil-sabit: söz tanıma
const HATIRLATICI = [...KAYDIN, iyelik("hatirlatici"), "hatirlatma(?:si|sini|yi)", "reminder"];
// dil-sabit: söz tanıma
const FATURA = [...KAYDIN, iyelik("fatura"), iyelik("vade"), iyelik("odeme"), "invoice", "payment", "due date"];
// dil-sabit: söz tanıma
const ALIM = [...KAYDIN, "faturasiz", iyelik("alim"), iyelik("vade"), iyelik("odeme"), iyelik("borc"), "purchase", "payment", "due date"];
// dil-sabit: söz tanıma
const HATIRLAT = [fiil("hatirlat"), `hatirlat(?:ma|ic[iu](?:s[iu])?) (?:${fiil("ekle", "kur", "olustur", "koy", "ac", "yaz", "ayarla")}|olsun|istiyorum)`, "remind me(?: \\|)?(?: about| of| to pay| to(?= @))?", "(?:add|set|create) (?:a |the )?(?:@ )?reminder(?: for| about)?"];
/** Günün, tekrarın ve tutarın yanında: "15 ocak günü", "her ay 62 bin liralık", "10 gün sonra başlayan" */
// dil-sabit: söz tanıma
const GUN_TUTAR = ["gunu", "gunune", "\\| s?[iu]n(?:d[ae]|[ae])", "tarih(?:inde|ine|li)", "icin", "bana", "baslayan", "ilki", "SAYI(?: (?:lira|liralik|liralik bir|tl|tl'lik|₺))?", "₺SAYI", "for", "the"];
// dil-sabit: söz tanıma
const VADE_YAZ = [`\\| ${fiil("yap", "al", "cek", "ertele", "kaydir")}`, "\\| olsun", fiil("ayarla", "ertele"), "(?:set|move|change) (?:the )?(?:@ )?(?:invoice |purchase )?due date (?:for @ |of @ )?to \\|"];
// dil-sabit: söz tanıma
const VADE_SART = [`(?:${iyelik("vade")}|${fiil("ertele")}|due date)`];

/**
 * Maddenin yapıldığını bildiren söz. "tamam" yalnız adın ardında ("tamam, sonra yaparız" onaylamaktır); "tamam yap" yalnız "maddesini" ile
 * ("tamam, yap" işi yaptırmaktır); "bitti" yok: malzeme de biter
 */
// dil-sabit: söz tanıma
const YAPILDI = [
  // dil-sabit: söz tanıma
  "@ (?:maddesi(?:ni)? )?(?:tamam|tamamdir|yapildi|yaptim|yaptik|tamamlandi|tamamladim|tamamladik)", `@ (?:maddesi(?:ni)? )?(?:tamam|yapildi|tamamlandi)(?: olarak)? ${fiil("isaretle")}`, `@ (?:maddesini tamam|(?:maddesini )?(?:yapildi|tamamlandi|tamam olarak)) ${fiil("yap")}`,
  "(?:the )?@ (?:is |has been )?(?:done|completed)", "mark (?:the )?@ (?:as )?(?:done|complete|completed)", "(?:i|we)(?: have|'ve)? (?:did|done|completed) (?:the )?@",
];

/** Ürünün bittiğini bildiren söz ya da kapatma emri. "yok" yalnız adın ardında: "kapat yok" vazgeçmedir */
// dil-sabit: söz tanıma
const KAPAT = [
  // dil-sabit: söz tanıma
  "bitti", "bitmis", "tukendi", "tukenmis", "kalmadi", "kalmamis", "@ (?:artik )?yok", `(?:satisa )?(?:${fiil("kapat", "kapa")}|kapansin|kapatilsin)`, `satistan ${fiil("kaldir", "cek", "al", "cikar")}`, `satis(?:i|ini) ${fiil("kapat", "durdur")}`,
  // dil-sabit: söz tanıma
  `(?:tukendi|bitti)(?: olarak)? ${fiil("yap", "isaretle")}`, `tukendiye ${fiil("al", "cek", "gecir")}`, "satma(?:yin(?:iz)?|yalim)?",
  "(?:the )?@ (?:is |are )?(?:now |all )?(?:sold out|out|finished|gone)", "(?:the )?@ (?:has |have )?run out", "(?:we are |we're )?(?:all )?out of @", "(?:we )?ran out of @", "we(?:'ve| have) run out of @", "(?:there is |there's |we have )?no (?:more )?@ left", "(?:there is|there's|we have) no (?:more )?@", "no more @",
  "close (?:the )?@", "close it", "mark (?:the )?@ (?:as )?(?:sold out|out of stock)", "stop selling (?:the )?@", "take (?:the )?@ off sale",
];
// dil-sabit: söz tanıma
const AC = [
  // dil-sabit: söz tanıma
  "geldi", "gelmis", "@ (?:(?:artik|yine) )?var", `(?:(?:satisa|tekrar|yeniden|geri|yine) )*(?:${fiil("ac")}|acilsin)`, `satisa ${fiil("koy", "al", "sun", "cikar")}`, `satis(?:i|ini) ${fiil("ac", "baslat")}`, `tukendiden ${fiil("cikar", "al", "kaldir")}`, `tukendi isaretini ${fiil("kaldir", "sil")}`,
  "(?:open|reopen) (?:the )?@(?: again)?", "@ is back(?: in stock| on sale)?", "@ is (?:available|in stock)(?: again)?", "put (?:the )?@ back on sale", "bring (?:back (?:the )?@|(?:the )?@ back)",
];

/** Hammadde alanlarının sözdeki adları (önizlemenin `alanlar`ı) */
// dil-sabit: söz tanıma
const ALANLAR: Readonly<Record<string, string>> = { name: "(?:adi|adini|ismi|ismini|name)", category: `(?:${iyelik("kategori")}|category)`, supplier: `(?:${iyelik("tedarikci")}|supplier)`, packageDesc: "(?:paket aciklamasi(?:ni|na)?|package description)", countGroup: "(?:sayim grubu(?:nu|na)?|count group)", note: "(?:not(?:u|unu|una)|aciklamasi(?:ni|na)?|note)" };

/** Hammadde biriminin sözdeki yazılışları */
// dil-sabit: söz tanıma
const BIRIMLER: Readonly<Record<string, string>> = { ml: "ml", gr: "(?:gr|gram)", adet: "adet", dilim: "dilim" };

/** Panelin şube görünümü: eylem adın hâline göredir. Rakam, liste ya da kayıt adı ("marina'nın cirosunu göster") listede yoktur */
// dil-sabit: söz tanıma
const GORUNUM: Readonly<Record<GorunumHali, readonly string[]>> = {
  belirtme: [fiil("goster", "sec")],
  // dil-sabit: söz tanıma
  yonelme: [fiil("gec", "don"), `(?:paneli|ekrani|gorunumu) @ ${fiil("gecir", "al", "cevir")}`],
  yalin: [
    // dil-sabit: söz tanıma
    `@ (?:subesini )?${fiil("goster", "sec")}`, `@ subesine ${fiil("gec", "don")}`, `@ gorunumune ${fiil("gec", "don")}`, `@ gorunumunu ${fiil("goster", "sec")}`,
    "show (?:me )?(?:the )?@(?: branch| view)?", "(?:switch|go) to (?:the )?@(?: branch| view)?", "(?:switch|change|set) the (?:view|panel) to (?:the )?@(?: branch)?",
  ],
};

const LISTELER: { readonly [N in OpName]?: (k: IzinKosulu) => Liste | null } = {
  // dil-sabit: söz tanıma
  urun_tukendi_yap: () => ({ eylem: KAPAT, ad: ["@ urunu(?:nu)?"], hitap: true }),
  // dil-sabit: söz tanıma
  urun_satisa_ac: () => ({ eylem: AC, ad: ["@ urunu(?:nu)?"], hitap: true }),
  hatirlatici_ertele: () => ({ eylem: ERTELE, ad: [...HATIRLATICI, ...ERTELE_AD] }),
  fatura_vadesi_ertele: () => ({ eylem: ERTELE, ad: [...FATURA, ...ERTELE_AD] }),
  faturasiz_alim_ertele: () => ({ eylem: ERTELE, ad: [...ALIM, ...ERTELE_AD] }),
  hatirlatici_ekle: () => ({ eylem: HATIRLAT, ad: GUN_TUTAR }),
  // dil-sabit: söz tanıma
  hatirlaticim_kaydet: () => ({ eylem: HATIRLAT, ad: ["gunu", "gunune", "\\| s?[iu]n(?:d[ae]|[ae])", "icin", "bana", "for", "the"] }),
  // dil-sabit: söz tanıma
  kontrol_maddesi_yanitla: () => ({ eylem: YAPILDI, ad: ["bugun(?:ku)?", "(?:kontrol )?listesi(?:nde(?:ki)?)", "on the checklist", "today'?s?"] }),
  // dil-sabit: söz tanıma
  sabit_giderden_hatirlatici: () => ({ eylem: HATIRLAT, ad: [...GUN_TUTAR, "(?:sabit )?gider(?:i|ini|inin|inden|den)", "expense"] }),
  fatura_vadesi_ayarla: () => ({ eylem: VADE_YAZ, ad: [...FATURA, "\\| s?[iu]n[ae]", "the"], sart: VADE_SART }),
  faturasiz_alim_vadesi: () => ({ eylem: VADE_YAZ, ad: [...ALIM, "\\| s?[iu]n[ae]", "the"], sart: VADE_SART }),
  hammadde_tahmini: ({ yon }) =>
    yon === undefined
      ? null
      : yon
        ? // dil-sabit: söz tanıma
          { eylem: [`tahmini(?: olarak)? ${fiil("yap", "isaretle")}`, "mark (?:the )?@ as (?:an )?estimate"], ad: ["fiyati(?:ni)?"] }
        : // dil-sabit: söz tanıma
          { eylem: [`tahmini isareti(?:ni)? ${fiil("kaldir", "sil")}`, `tahmini(?:den|likten) ${fiil("cikar")}`, `kesin olarak ${fiil("yap", "isaretle")}`], ad: ["fiyati(?:ni)?"] },
  hammadde_bilgisi_duzenle: ({ alanlar = [] }) => {
    const sart = alanlar.map((a) => (Object.hasOwn(ALANLAR, a) ? ALANLAR[a] : null));
    if (!sart.length || sart.includes(null)) return null;
    // dil-sabit: söz tanıma
    return { eylem: [`(?:olarak )?${fiil("yap", "yaz", "degistir", "guncelle")}`, "olsun", "(?:set|change)"], ad: [...(sart as string[]), "to", "the", "of"], sart: sart as string[] };
  },
  // dil-sabit: söz tanıma
  sube_gorunumu: ({ hal }) => (hal ? { eylem: GORUNUM[hal], ad: ["bana", "panelde", "ekranda", "geri", "tekrar", "yeniden"], nesneli: hal !== "belirtme" } : null),
  nakit_tahmin_kalemi: ({ yon }) =>
    yon === undefined
      ? null
      : yon
        ? // dil-sabit: söz tanıma
          { eylem: [`(?:nakit )?plan(?:a|ina) (?:@ )?(?:geri |tekrar )?(?:${fiil("ekle", "kat", "al")}|dahil ${ET})`, "(?:add|include) (?:the )?@ (?:to|in) the cash plan"], ad: ["tahmini(?:ni)?"] }
        : // dil-sabit: söz tanıma
          { eylem: [`(?:nakit )?plan(?:dan|indan) (?:@ )?${fiil("cikar", "cek")}`, "(?:remove|exclude) (?:the )?@ from the cash plan"], ad: ["tahmini(?:ni)?"] },
  // Öneri "ekle" ya da "artır" ile sormadan açılmaz: eklenecek miktar mı, yeni miktar mı belli değil
  // dil-sabit: söz tanıma
  recete_degisikligi_oner: ({ birim = "" }) => {
    const miktar = Object.hasOwn(BIRIMLER, birim) ? `SAYI(?: ${BIRIMLER[birim]})?` : "SAYI";
    // dil-sabit: söz tanıma
    return { eylem: [`${miktar} (?:(?:yapmayi |olsun diye |olmasini )?${fiil("oner")}|${fiil("yap")}|olsun)`], ad: [miktar, "recete(?:si|sini|sinde|sine|sindeki)", "miktar(?:i|ini)", "icin"] };
  },
};

/** Kapalı listesi olan işler; olmayan iş sormadan yapılmaz (test: her `hemen` işin listesi var) */
export const IZIN_LISTESI_OLAN: readonly string[] = Object.keys(LISTELER);

// ---------------------------------------------------------------- Karar

/** Emoji ya da başka bir işaret: sözün tonunu okumayız, sorulur */
const TANINMAYAN_ISARET = /[^\p{L}\p{M}\p{N}\s.,!?？;:'"’‘“”ʼ`…()·₺/\-]|[:;]-?[()]/u;

/** Tırnak içindeki söz alıntıdır; tırnakta yalnız kartın adı olabilir ("latte" bitti) */
const alinti = (soz: string, kalan: string): boolean => /^\s*['‘’]/.test(soz) || /["“”]/.test(kalan.replace(/["“”][\s@]*["“”]/g, " "));

/** Kalan söz tek boşlukla ayrılmış sözcükler olarak; `@ @` tek ada iner */
const duzMetin = (kalan: string): string =>
  (kalan.replace(/[’‘ʼ`]/g, "'").match(/\{~?(?:[\d.]+|NaN)\}|[\p{L}\p{N}]+(?:'[\p{L}]+)*|[@#|₺]/gu) ?? []).join(" ").replace(/₺ SAYI/g, "₺SAYI").replace(/@(?: @)+/g, "@").replace(/\|(?: \|)+/g, "|");

/** `soz`: kişinin sözü; `kalan`: kartın adı `@`, kaydın şubesi `#`, okunan gün ve süre `|` yazılmış hâli */
export function acikKomut(tool: string, soz: string, kalan: string, k: IzinKosulu): boolean {
  const liste = Object.hasOwn(LISTELER, tool) ? LISTELER[tool as OpName]!(k) : null;
  if (!liste || TANINMAYAN_ISARET.test(soz) || alinti(soz, kalan)) return false;
  // `kalan` sözün sade hâlidir: baştaki dolgu asıl sözde aranır, kalanın başından o kadar sözcük atılır
  const dolgu = BASTAKI.exec(kucuk(soz))?.[0].match(/\p{L}+/gu)?.length ?? 0;
  const sozcukler = duzMetin(kalan).split(" ");
  // dil-sabit: söz tanıma
  const ham = sozcukler.slice(0, dolgu).every((w) => /^(?:ya|evet|e{2,}|sey|bak|su)$/.test(w)) ? sozcukler.slice(dolgu).join(" ") : sozcukler.join(" ");
  const metin = liste.hitap ? ham.replace(HITAP, "") : ham;
  if (!(liste.sart ?? []).every((x) => new RegExp(`(?:^| )${x}(?= |$)`).test(metin))) return false;
  // yönetici-kapsamı: kapali şubesiz ve bütün şubelere yazan kart ona kapalı (arac-kapsami.ts)
  const genel = k.kayitSubesi === null || k.kayitSubesi === ALL_BRANCHES ? BUTUN_SUBELER : [];
  const kalip = (x: readonly string[]) => new RegExp(`(?:${x.join("|")})(?= |$)`, "y");
  const eylemler = liste.eylem.map((x) => kalip([x]));
  const dolgular = [...DOLGU, ...(liste.nesneli ? [] : NESNE), ...DOLGU_EN, ...SUBE, ...genel, ...(liste.ad ?? [])].map((x) => kalip([x]));
  // Söz baştan sona listedeki parçalarla örtülmeli; iki işaret: o yere eylemsiz ve eylemli varılabiliyor mu
  const varilan = new Map<number, Set<boolean>>([[0, new Set([false])]]);
  for (let i = 0; i < metin.length; i++) {
    const gelen = varilan.get(i);
    if (!gelen) continue;
    for (const [liste, eylem] of [[eylemler, true], [dolgular, false]] as const) {
      for (const r of liste) {
        r.lastIndex = i;
        const m = r.exec(metin);
        if (!m?.[0]) continue;
        const son = Math.min(i + m[0].length + 1, metin.length);
        const yer = varilan.get(son) ?? new Set<boolean>();
        for (const g of gelen) yer.add(g || eylem);
        varilan.set(son, yer);
      }
    }
  }
  return varilan.get(metin.length)?.has(true) === true;
}

// ---------------------------------------------------------------- Modelin yazdığı metin

/** Asistana söylenen yazma sözleri: modelin metninde geçiyorsa kişinin komutu metne karışmış olabilir ("kira arttı yazma") */
// dil-sabit: söz tanıma
const YAZMA = /^(?:yaz|ekle|not(?:u|a|la|$)|kaydet|sil|degistir|cikar|yap|hatirlat|ertele|kapat|kur$|koy|iste|unut|de(?:me|yin|$)|et(?:$|me)|write|add|remind|don$|dont$)/;
// dil-sabit: söz tanıma
const OLUMSUZ = /^(?:degil|yok|sakin$|iptal|vazgec|hayir$|dur$|bekle|asla$|not$|never$|cancel)/;

/** Metnin bir sözcüğü eylem ya da olumsuz söz mü; öyleyse sözden çıkarılıp yok sayılmaz, sorulur */
export const komutKarismis = (sozcukler: readonly string[]): boolean => sozcukler.some((w) => YAZMA.test(w) || OLUMSUZ.test(w));
