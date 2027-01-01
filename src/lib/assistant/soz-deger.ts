/*
 * Karttaki gün, tutar ve metin kişinin o anki sözünde geçiyor mu (saf; docs/ASISTAN-ISLEMLER.md § 1.3a;
 * tests/asistan-soz.test.ts). Yalnız `hemen` işin sormadan yapılması için: kartın yazacağı her değer söylenmiş olmalı ve sözde
 * karta uymayan sayı ya da gün kalmamalı; model bir değer uydurduysa ya da söyleneni atladıysa kart tek dokunuş ister. Emin
 * olunmayan söz ("gelecek ay", "haftaya" sınırında "cuma") tutmuyor sayılır.
 */

import { addDays, isCalendarDate } from "@/lib/reminders";
import { weekStart } from "@/lib/vardiya";

/** Kartın kişinin sözünden gelmesi gereken değerleri (önizleme yazar; types.ts › Plan) */
export interface KartDegerleri {
  /** Yazılacak tutar ya da miktar */
  sayi?: number;
  /** Yazılacak gün (YYYY-AA-GG) */
  gun?: string;
  /**
   * Kaydın şimdiki günü. Vade yazan işte bugünden sayılan süre ("haftaya", "bir ay sonra") gün sayılmaz, erteleme vadeyi öne
   * çekemez; erteleyen işte "haftaya", kaydın günü bu haftadan ilerideyse iki okunur (gelecek haftaya mı, bir hafta ileri mi)
   */
  simdikiGun?: string;
  /** Erteleme süresi */
  sure?: "hafta" | "ay";
  tekrar?: "none" | "daily" | "weekly" | "monthly" | "quarterly" | "yearly";
  /** Yazılacak saat ("10:00"); null: saatsiz. Verilmezse iş saat taşımaz */
  saat?: string | null;
  /** Tekrarı kayıttan gelen iş: söylenmesi gerekmez, söylendiyse bu olmalı */
  bilinenTekrar?: string;
  /** Kaç gün önce hatırlatılacağı; söylenmediyse yalnız `varsayilan` */
  once?: { gun: number; varsayilan: number };
  /** Yazılacak metinler: kişi bunları söylemiş olmalı */
  metinler?: readonly string[];
  /** Kaydın şimdiki değerleri: sözde geçebilir ("15 Ocak tarihli 1.250 liralık faturayı…"), yazılmaz */
  bilinenSayilar?: readonly number[];
  bilinenGunler?: readonly string[];
  bilinenMetinler?: readonly string[];
}

export interface DegerBaglami {
  /** Takvim günü */
  bugun: string;
  /** Gece yarısı ile 05:00 arası: "bugün" ve "yarın" iki günden biri olabilir, tutmuyor sayılır */
  gece: boolean;
}

// ---------------------------------------------------------------- Sayılar

const BIRLER: Readonly<Record<string, number>> = {
  // dil-sabit: söz tanıma
  sifir: 0, bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, yirmi: 20, otuz: 30, kirk: 40, elli: 50, altmis: 60, yetmis: 70, seksen: 80, doksan: 90,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
// dil-sabit: söz tanıma
const CARPAN: Readonly<Record<string, number>> = { yuz: 100, bin: 1000, milyon: 1_000_000, hundred: 100, k: 1000, thousand: 1000, million: 1_000_000 };
// dil-sabit: söz tanıma
const KESIR: Readonly<Record<string, number>> = { bucuk: 0.5, yarim: 0.5 };
const SAYI_SOZU = [...Object.keys(BIRLER), ...Object.keys(CARPAN).filter((x) => x.length > 1), ...Object.keys(KESIR)].sort((a, b) => b.length - a.length);
const SAYI_EKI = /^(?:s?[iu]|[yn]?[iuae]|n?[iu]n|s?[iu]?n?[dt][ae]n?|s?[iu]n[iuae]|l[iu]k|l[iu]r[ae]\p{L}*|er|ar)?$/u;
/** Tek başına sayı olmayabilen sözler ("bir hatırlatıcı", "onu", İngilizce "on"): beklenen sayıya uyar, karşılığı aranmaz */
// dil-sabit: söz tanıma
const YUMUSAK = new Set(["bir", "on", "yuz", "bin", "kirk", "one", "alti"]);

type Parca = { rakam: number } | { birim: number } | { carpan: number } | { kesir: number };

/** "onikibin" → parçaları ve eki; sayı sözü değilse null */
function sozdenParcalar(w: string): { parcalar: Parca[]; ek: string; yumusak: boolean } | null {
  const parcalar: Parca[] = [];
  let kalan = w;
  let ilk = "";
  for (;;) {
    const k = SAYI_SOZU.find((x) => kalan.startsWith(x));
    if (!k) break;
    ilk ||= k;
    parcalar.push(Object.hasOwn(BIRLER, k) ? { birim: BIRLER[k] } : Object.hasOwn(CARPAN, k) ? { carpan: CARPAN[k] } : { kesir: KESIR[k] });
    kalan = kalan.slice(k.length);
  }
  return parcalar.length && SAYI_EKI.test(kalan) ? { parcalar, ek: kalan, yumusak: parcalar.length === 1 && YUMUSAK.has(ilk) } : null;
}

/** "12.500,50", "12,500.50", "12,5", "12500"; okunamayan yazım ("0.200") NaN */
function rakamdan(s: string): number {
  const binlik = /^([1-9]\d{0,2}(?:[.,]\d{3})+)(?:[.,](\d{1,2}))?$/.exec(s);
  if (binlik) return Number(`${binlik[1].replace(/[.,]/g, "")}.${binlik[2] ?? 0}`);
  const ondalik = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(s);
  return ondalik ? Number(`${ondalik[1]}.${ondalik[2] ?? 0}`) : Number.NaN;
}

/** Art arda gelen sayı parçaları → sayılar: [12, bin, 500] → 12500; [500, 200] → 500 ve 200 */
function topla(parcalar: readonly Parca[]): number[] {
  const sayilar: number[] = [];
  let toplam = 0;
  let simdiki: number | null = null;
  let carpan = Number.POSITIVE_INFINITY;
  const bitir = () => {
    if (simdiki !== null || toplam) sayilar.push(toplam + (simdiki ?? 0));
    toplam = 0;
    simdiki = null;
    carpan = Number.POSITIVE_INFINITY;
  };
  for (const p of parcalar) {
    if ("rakam" in p) {
      if (simdiki !== null || p.rakam >= carpan) bitir();
      simdiki = p.rakam;
    } else if ("birim" in p) {
      // "iki yüz" + "elli" birleşir, "beş" + "on" ayrı sayılardır
      if (simdiki !== null && (simdiki === 0 || simdiki % (p.birim < 10 ? 10 : 100))) bitir();
      simdiki = (simdiki ?? 0) + p.birim;
    } else if ("kesir" in p) simdiki = (simdiki ?? 0) + p.kesir;
    else if (p.carpan === 100) simdiki = (simdiki ?? 1) * 100;
    else {
      if (p.carpan >= carpan) bitir();
      toplam += (simdiki ?? 1) * p.carpan;
      simdiki = null;
      carpan = p.carpan;
    }
  }
  bitir();
  return sayilar.length ? sayilar : [0];
}

/** Yazılmış sayı: `{12500}`; tek başına sayı olmayabilen `{~1}` */
const SAYI = String.raw`\{(~?)([\d.]+|NaN)\}`;
/** Yazılmış sayının ardında durum eki: "19'una" → `{19}»`, "19'undan" → `{19}«`; günü okuyan bakar, sonra silinir */
const YONELEN = "»";
const AYRILAN = "«";
const DURUM_EKI = `[${YONELEN}${AYRILAN}]`;
const durumEki = (ek: string) => (/^(?:s?[iu]n|[yn])?[ae]$/.test(ek) ? YONELEN : /^(?:s?[iu])?n?[dt][ae]n$/.test(ek) ? AYRILAN : "");

/** Art arda yazılmış sayı sözcükleri; `kapali`: ek aldı, sonraki sözcük yeni sayıdır */
interface Grup {
  bas: number;
  son: number;
  parcalar: Parca[];
  yumusak: boolean;
  kapali: boolean;
  ek: string;
}

/**
 * Metindeki sayıları `{12500}` yazar ("12 bin 500", "on iki bin beş yüz", "12.500 TL", "10'unda"); harfe bitişik rakam ("v60")
 * sayı değildir. Sonraki okumalar (gün, süre, tekrar) bu yazımla çalışır
 */
function sayilariYaz(ham: string): string {
  const metin = ham.replace(/[{}~»«]/g, " ");
  let cikti = "";
  let yer = 0;
  let grup: Grup | null = null;
  const bitir = () => {
    if (!grup) return;
    const sayilar = topla(grup.parcalar).map((n) => `{${grup!.yumusak ? "~" : ""}${Math.round(n * 1000) / 1000}}`);
    cikti += `${metin.slice(yer, grup.bas)}${sayilar.join(" ")}${durumEki(grup.ek)} `;
    yer = grup.son;
    grup = null;
  };
  for (const m of metin.matchAll(/(?<![\p{L}\p{N}])(?:(\d+(?:[.,]\d+)*)(?:['’]?(\p{L}+))?|(\p{L}[\p{L}\p{N}]*)(?:['’](\p{L}*))?)/gu)) {
    const son = m.index + m[0].length;
    const soz = m[3] ? sozdenParcalar(m[3]) : null;
    if (!m[1] && !soz) {
      bitir();
      continue;
    }
    const carpan = m[2] && Object.hasOwn(CARPAN, m[2]) ? CARPAN[m[2]] : null;
    // "ayın 20'lerinde": yaklaşık sayı okunmaz
    const parcalar: Parca[] = soz ? soz.parcalar : [{ rakam: /^l[ae]r/.test(m[2] ?? "") ? Number.NaN : rakamdan(m[1]) }, ...(carpan ? [{ carpan }] : [])];
    // İngilizce "on 5 march": rakamın önündeki "on" ayrı durur; sayıysa ("on 5 martta") karşılığı bulunmaz, söz yine sorulur
    if (grup && (grup.kapali || /\S/.test(metin.slice(grup.son, m.index)) || (!soz && metin.slice(grup.bas, grup.son) === "on"))) bitir();
    const ek = soz ? soz.ek || (m[4] ?? "") : carpan ? "" : (m[2] ?? "");
    const kapali = ek !== "";
    const onceki = grup as Grup | null;
    grup = onceki ? { ...onceki, son, parcalar: [...onceki.parcalar, ...parcalar], yumusak: false, kapali, ek } : { bas: m.index, son, parcalar, yumusak: soz?.yumusak === true, kapali, ek };
  }
  bitir();
  return cikti + metin.slice(yer);
}

// ---------------------------------------------------------------- Günler

// dil-sabit: söz tanıma
const AYLAR = ["oca[kg]", "subat", "mart", "nisan", "mayis", "haziran", "temmuz", "agustos", "eylul", "ekim", "kasim", "arali[kg]"];
const AYLAR_EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
// dil-sabit: söz tanıma
const GUNLER = ["pazartesi", "sali", "carsamba", "persembe", "cuma(?!rtesi)", "cumartesi", "pazar(?!tesi)"];
const GUNLER_EN = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

/**
 * `ayrilma`: "15 ocaktan"; eski gündür, yazılacak gün olamaz. `yonelme`: "15 ocağa", "cumaya"; yeni gündür, kaydın şimdiki günü
 * olamaz: süreyle birlikte söylenirse ("cumaya bir hafta ertele") çelişir.
 * `sureli`: "iki hafta sonra"; vadeden mi bugünden mi sayıldığı belli değil
 */
type GunSozu = { uyar: (gun: string) => boolean; haftaGunu?: number; ayrilma?: boolean; yonelme?: boolean; sureli?: boolean };

const ayinSonu = (ay: string) => addDays(`${ayEkle(ay, 1)}-01`, -1);
function ayEkle(ay: string, n: number): string {
  const k = Number(ay.slice(0, 4)) * 12 + Number(ay.slice(5, 7)) - 1 + n;
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}`;
}
const gunAdi = (g: string) => (new Date(`${g}T00:00:00Z`).getUTCDay() + 6) % 7;
const fark = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
/** Ayın aynı günü; kısa ayda son günü */
const ayIleri = (gun: string, n: number) => {
  const ay = ayEkle(gun.slice(0, 7), n);
  const g = `${ay}-${gun.slice(8)}`;
  return isCalendarDate(g) ? g : ayinSonu(ay);
};
const YOK: GunSozu = { uyar: () => false };
const AYRILMA = new RegExp(`(?:[dt][ae]n|${AYRILAN})$`);
/** "15 ocağa", "ayın 19'una", "cumaya", "cuma gününe", "ay sonuna", "yarına"; "marta" da yönelmedir, "martta" değil */
// dil-sabit: söz tanıma
const YONELME = new RegExp(`${YONELEN}$|^\\{.*(?:mart|[^dt])[ae]$|(?:^|\\s)(?:(?:pazartesi|sali|carsamba|persembe|cuma|cumartesi)y[ae]|pazara|yarin[ae])$|(?:son|bas|gun)[iu]n[ae]$`);

/** Metindeki gün sözleri; okunanlar metinden çıkar. Gün belli değilse ("gelecek ay") hiçbir güne uymayan söz döner */
function gunleriOku(metin: string, { bugun, gece }: DegerBaglami): { gunler: GunSozu[]; kalan: string } {
  const gunler: GunSozu[] = [];
  let kalan = metin;
  const oku = (r: RegExp, f: (m: RegExpExecArray) => GunSozu | null) => {
    kalan = kalan.replace(r, (...a) => {
      const g = f(a as unknown as RegExpExecArray);
      if (!g) return a[0] as string;
      const ham = (a[0] as string).trim();
      gunler.push({ ...g, ayrilma: AYRILMA.test(ham), yonelme: YONELME.test(ham) });
      return " | ";
    });
  };
  const ay = bugun.slice(0, 7);
  const tam = (g: string): GunSozu => ({ uyar: (x) => x === g });
  const goreli = (g: string): GunSozu => (gece ? YOK : tam(g));
  const ayGun = (a: number, g: number, yil?: string): GunSozu => {
    const son = `${String(a).padStart(2, "0")}-${String(g).padStart(2, "0")}`;
    return { uyar: (x) => x.slice(5) === son && (yil ? x.slice(0, 4) === yil : Math.abs(fark(x, bugun)) <= 300) };
  };
  /** "ayın 15'i": bu ay, geçtiyse gelecek ay; bugünün sayısıysa bugün mü gelecek ay mı belli değil. `buAy`: "bu ayın 15'i" */
  const ayinGunu = (g: number, buAy = false): GunSozu => {
    const bugunku = Number(bugun.slice(8));
    return buAy ? tam(`${ay}-${String(g).padStart(2, "0")}`) : g === bugunku ? YOK : tam(`${ayEkle(ay, g < bugunku ? 1 : 0)}-${String(g).padStart(2, "0")}`);
  };
  const tamSayi = (s: string) => (/^\d+$/.test(s) ? Number(s) : 0);
  const gunMu = (s: string) => tamSayi(s) >= 1 && tamSayi(s) <= 31;
  const N = SAYI;
  /** İngilizcede "on" sayı değil, edattır: yalnız İngilizce günün önünde okunup geçilir ("on, beş kasım"da sayıdır) */
  const E = SAYI.replace("~?", "");
  const ON_EN = String.raw`(?:\{~10\}\s+)?`;
  const YIL = String.raw`(?:\s*,?\s*\{(20\d\d)\})?`;
  const EKI = `${DURUM_EKI}?`;

  // "15 ocak 2027", "15 ocakta"; İngilizce "january 15", "15 january"
  AYLAR.forEach((ad, i) =>
    oku(new RegExp(`${N}\\s*${ad}(?!\\p{L}{6})\\p{L}*${YIL}${EKI}`, "gu"), (m) => (gunMu(m[2]) ? ayGun(i + 1, tamSayi(m[2]), m[3]) : YOK)),
  );
  // "ocağın 15'inde"
  AYLAR.forEach((ad, i) => oku(new RegExp(`\\b${ad}[iu]n\\s+${N}${EKI}`, "gu"), (m) => (gunMu(m[2]) ? ayGun(i + 1, tamSayi(m[2])) : YOK)));
  AYLAR_EN.forEach((ad, i) => {
    oku(new RegExp(`${ON_EN}(?:\\bthe\\s+)?${E}\\s*(?:of\\s+)?${ad}\\b${YIL}`, "gu"), (m) => (gunMu(m[2]) ? ayGun(i + 1, tamSayi(m[2]), m[3]) : YOK));
    oku(new RegExp(`${ON_EN}\\b${ad}\\s+(?:the\\s+)?${E}${YIL}`, "gu"), (m) => (gunMu(m[2]) ? ayGun(i + 1, tamSayi(m[2]), m[3]) : YOK));
  });
  // dil-sabit: söz tanıma
  const GELECEK_AY = "(?:gelecek|onumuzdeki|haftaya)\\s+ay";
  // dil-sabit: söz tanıma
  oku(new RegExp(`\\b${GELECEK_AY}in\\s+(?:son(?:u\\p{L}*|\\s+gun\\p{L}*)|${N}${EKI})|\\b${GELECEK_AY}\\s+sonu\\p{L}*`, "gu"), (m) => {
    if (!m[2]) return tam(ayinSonu(ayEkle(ay, 1)));
    return gunMu(m[2]) ? { uyar: (x) => x.slice(0, 7) === ayEkle(ay, 1) && Number(x.slice(8)) === tamSayi(m[2]) } : YOK;
  });
  // dil-sabit: söz tanıma
  oku(/\b(?:bu\s+)?ay(?:in)?\s+son(?:u\p{L}*|\s+gun\p{L}*)|\bend\s+of\s+(?:the|this)\s+month\b/gu, () => tam(ayinSonu(ay)));
  // dil-sabit: söz tanıma
  oku(/\b(?:bu\s+)?yil(?:in)?\s+son(?:u\p{L}*|\s+gun\p{L}*)|\bend\s+of\s+(?:the|this)\s+year\b/gu, () => tam(`${bugun.slice(0, 4)}-12-31`));
  // dil-sabit: söz tanıma
  oku(/\bay(?:in)?\s+(?:bas(?:i|inda|ina)|ilk\s+gun\p{L}*)(?!\p{L})/gu, () => (bugun.endsWith("-01") ? YOK : tam(`${ayEkle(ay, 1)}-01`)));
  oku(new RegExp(`\\b(bu\\s+)?ayin\\s+${N}${EKI}`, "gu"), (m) => (gunMu(m[3]) ? ayinGunu(tamSayi(m[3]), !!m[1]) : YOK));
  oku(new RegExp(`${ON_EN}\\bthe\\s+${E}(?:\\s+of\\s+(next|this|the|every|each)\\s+month)?|${E}\\s+of\\s+(next|this|the|every|each)\\s+month`, "gu"), (m) => {
    const g = tamSayi(m[2] ?? m[5]);
    if (!gunMu(String(g))) return YOK;
    const ayi = m[3] ?? m[6];
    return ayi === "next" ? { uyar: (x) => x.slice(0, 7) === ayEkle(ay, 1) && Number(x.slice(8)) === g } : ayinGunu(g, ayi === "this");
  });
  // "3 gün sonra", "bir ay sonra", "in 2 weeks"
  // dil-sabit: söz tanıma
  const BIRIM = "(gun|hafta|ay|days?|weeks?|months?)";
  const ileri = (n: number, b: string): GunSozu => (n < 1 || n % 1 ? YOK : goreli(/^(?:gun|day)/.test(b) ? addDays(bugun, n) : /^(?:hafta|week)/.test(b) ? addDays(bugun, n * 7) : ayIleri(bugun, n)));
  oku(new RegExp(`${N}\\s*${BIRIM}\\s+(?:sonra\\p{L}*|later|from\\s+now)|\\bin\\s+(?:a\\s+)?(?:${N}\\s*)?(days?|weeks?|months?)\\b`, "gu"), (m) => ({ ...ileri(m[2] ? Number(m[2]) : m[5] ? Number(m[5]) : 1, m[3] ?? m[6]), sureli: true }));
  // dil-sabit: söz tanıma
  oku(/\b(?:obur\s+gun|yarindan\s+sonra\p{L}*|day\s+after\s+tomorrow)\b/gu, () => goreli(addDays(bugun, 2)));
  // "öbür hafta", "öteki ayın 15'i", "sonraki cuma": gelecek olan mı, ondan sonraki mi belli değil
  // dil-sabit: söz tanıma
  oku(/\b(?:obur|oteki|sonraki|ertesi)\b(?:\s+(?:gun|hafta|ay|yil)\p{L}*)?/gu, () => YOK);
  // dil-sabit: söz tanıma
  oku(/\bhaftaya\s+bugun\b/gu, () => ({ ...goreli(addDays(bugun, 7)), sureli: true }));
  // dil-sabit: söz tanıma
  oku(/\b(?:bugun|today|tonight|bu\s+(?:aksam|gece|sabah))(?:k[iu])?\b/gu, () => goreli(bugun));
  // dil-sabit: söz tanıma
  oku(/\b(?:yarin(?:k[iu]|[ae])?|tomorrow)\b/gu, () => goreli(addDays(bugun, 1)));
  // Hafta günü: yalın gün 1–6 gün sonrası; "haftaya" gelecek hafta; "gelecek cuma" ancak iki okunuş aynı güne düşüyorsa
  // dil-sabit: söz tanıma
  const ON = "(?:(her|bu|gelecek\\s+hafta|onumuzdeki\\s+hafta|haftaya|gelecek|onumuzdeki|every|each|this|next)\\s+)?";
  [GUNLER, GUNLER_EN].forEach((liste) =>
    liste.forEach((ad, i) =>
      oku(new RegExp(`${liste === GUNLER_EN ? ON_EN : ""}\\b${ON}${ad}(?!\\p{L}{6})\\p{L}*(?:\\s+gun(?:u|une|unde)?)?(?!\\p{L})`, "gu"), (m) => {
        const on = (m[1] ?? "").replace(/\s+/g, " ");
        const gelecekHafta = (x: string) => weekStart(x) === addDays(weekStart(bugun), 7);
        const uyar = (x: string) => {
          const f = fark(x, bugun);
          if (gunAdi(x) !== i || gece) return false;
          // dil-sabit: söz tanıma
          if (["haftaya", "gelecek hafta", "onumuzdeki hafta"].includes(on)) return gelecekHafta(x);
          if (on === "bu" || on === "this") return f >= 0 && weekStart(x) === weekStart(bugun);
          // dil-sabit: söz tanıma
          if (["gelecek", "onumuzdeki", "next"].includes(on)) return f > 0 && f < 7 && gelecekHafta(x);
          return f > 0 && f < 7;
        };
        return { uyar, haftaGunu: i };
      }),
    ),
  );
  // "haftaya kirayı hatırlat": gelecek haftanın hangi günü olduğu söylenmedi
  // dil-sabit: söz tanıma
  oku(/\bhaftaya\b/gu, () => YOK);
  // dil-sabit: söz tanıma
  oku(/\b(?:(?:gelecek|onumuzdeki)\s+(?:ay|hafta|yil)|next\s+(?:week|month|year))\p{L}*/gu, () => YOK);
  return { gunler, kalan };
}

/** Rakamla yazılmış gün ("15.01.2027", "15/01", "2027-01-15"; İngilizce "on 15/01"); sayılardan önce okunur */
function yazilmisGunler(metin: string, bugun: string): { gunler: GunSozu[]; kalan: string } {
  const gunler: GunSozu[] = [];
  const iki = (x: string) => x.padStart(2, "0");
  const ekle = (gun: string) => {
    gunler.push(isCalendarDate(gun) ? { uyar: (x) => x === gun } : YOK);
    return " | ";
  };
  const kalan = metin
    .replace(/(?:\bon\s+)?(?<![\d.,/-])(\d{4})-(\d{2})-(\d{2})(?!\d)/g, (_, y: string, a: string, g: string) => ekle(`${y}-${a}-${g}`))
    .replace(/(?:\bon\s+)?(?<![\d.,/-])(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?!\d)/g, (_, g: string, a: string, y: string) => ekle(`${y.length === 2 ? `20${y}` : y}-${iki(a)}-${iki(g)}`))
    .replace(/(?:\bon\s+)?(?<![\d.,/-])(0?[1-9]|[12]\d|3[01])(?:\.(0[1-9]|1[0-2])|\/(0?[1-9]|1[0-2]))(?![\d]|[.,/]\d)/g, (_, g: string, a1?: string, a2?: string) => {
      const son = `${iki(a1 ?? a2!)}-${iki(g)}`;
      gunler.push({ uyar: (x) => x.slice(5) === son && Math.abs(fark(x, bugun)) <= 300 });
      return " | ";
    });
  return { gunler, kalan };
}

// ---------------------------------------------------------------- Günün saati

// dil-sabit: söz tanıma
const SAAT_SOZU: readonly string[] = ["on\\s?iki", "on\\s?bir", "bir", "iki", "uc", "dort", "bes", "alti", "yedi", "sekiz", "dokuz", "on"];
// dil-sabit: söz tanıma
const SAAT_SAYISI: Readonly<Record<string, number>> = { oniki: 12, onbir: 11, bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10 };
/** Günün bölümü: o bölümde okunan saatler; öğleden sonrakiler 12 saatlik de söylenir ("akşam 8") */
// dil-sabit: söz tanıma
const BOLUM: Readonly<Record<string, readonly [number, number]>> = { sabah: [5, 11], "ogleden once": [9, 11], ogle: [11, 14], oglen: [11, 14], ogleyin: [11, 14], "ogleden sonra": [13, 18], aksamustu: [16, 19], aksam: [17, 23], gece: [21, 23] };
// dil-sabit: söz tanıma
const BOLUM_KALDI = /\b(?:sabah|aksam|gece|ogle|saat|dakika|morning|evening|afternoon|night|tonight|noon|midnight|o'?clock|am\b|pm\b)/;

/**
 * Sözdeki saatler ("HH:MM"; kesin değilse "?") ve kalan söz. Bölümü ya da iki haneli yazılışı olmayan saat iki türlü okunur
 * ("8'de" sabah mı, akşam mı): yalnız 10–12 arası ve gün bugün değilken tek okunuşludur, 13'ten sonrası zaten tektir
 */
function saatOku(metin: string, bugun: boolean): { saatler: string[]; kalan: string } {
  const saatler: string[] = [];
  const ekle = (sa: number, dk: number, bolum: string | undefined, yazili: boolean) => {
    const iki = (n: number) => String(n).padStart(2, "0");
    let h: number | null = sa;
    if (bolum) {
      const [bas, son] = BOLUM[bolum];
      h = [sa, sa + 12].find((x) => x >= bas && x <= son) ?? null;
    } else if (!yazili && sa < 13 && (sa < 10 || bugun)) h = null;
    saatler.push(h === null || h > 23 || dk > 59 ? "?" : `${iki(h)}:${iki(dk)}`);
  };
  // dil-sabit: söz tanıma
  const BAS = `(?<![\\p{L}\\d.,:])(?:(bu|her)\\s+)?(?:(${Object.keys(BOLUM).sort((a, b) => b.length - a.length).join("|")})\\s+)?(?:(saat|at)\\s+)?`;
  // "bu akşam 8'de" günü, "her sabah 9'da" tekrarı da söyler
  // dil-sabit: söz tanıma
  const yerine = (on?: string) => ` ${on === "bu" ? "bugun" : on === "her" ? "her gun" : ""} | `;
  const kalan = metin
    .replace(/(?<![\d.,:])(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.?|p\.m\.?)(?!\p{L})/gu, (_, n: string, dk: string | undefined, y: string) => {
      const sa = Number(n);
      saatler.push(sa < 1 || sa > 12 ? "?" : `${String((sa % 12) + (y.startsWith("p") ? 12 : 0)).padStart(2, "0")}:${dk ?? "00"}`);
      return " | ";
    })
    // "10:00'da", "14:30'a"
    .replace(new RegExp(`${BAS}(\\d{1,2})[:.](\\d{2})(?![\\d:]|[.,]\\d)\\s*['’]?(?:[dt][ae]|y?[ae])?(?!\\p{L})`, "gu"), (ham, on: string | undefined, bolum: string | undefined, _s, sa: string, dk: string) => {
      if (on && !bolum) return ham as string;
      ekle(Number(sa), Number(dk), bolum, sa.length === 2);
      return yerine(on);
    })
    // "10'da", "saat dokuzda", "akşam 8 buçukta", "saat 10'a", "at 10"
    .replace(new RegExp(`${BAS}(\\d{1,2}|${SAAT_SOZU.join("|")})(\\s?bucuk)?(?:\\s*['’]?\\s*([dt][ae]|y?[ae]))?(?!['’]?[\\p{L}\\d]|[:.,]\\d)`, "gu"), (ham, on: string | undefined, bolum: string | undefined, saat: string | undefined, n: string, bucuk: string | undefined, ek: string | undefined) => {
      // dil-sabit: söz tanıma
      const okunur = ek ? /^[dt]/.test(ek) || saat === "saat" : saat === "at";
      if (!okunur || (on && !bolum)) return ham as string;
      ekle(/^\d/.test(n) ? Number(n) : SAAT_SAYISI[n.replace(/\s/g, "")], bucuk ? 30 : 0, bolum, false);
      return yerine(on);
    });
  return { saatler, kalan };
}

// ---------------------------------------------------------------- Süre, tekrar, kaç gün önce

const sayisi = (m: string | undefined) => (m === undefined ? undefined : Number(m));

/** "her ay", "3 ayda bir", "yılda bir"; okunan söz metinden çıkar ("her ayın 10'u"nda gün kalır) */
function tekrarOku(metin: string): { tekrar: Set<string>; kalan: string } {
  const tekrar = new Set<string>();
  let kalan = metin;
  const oku = (r: RegExp, f: (m: string[]) => string, yerine = " ") => {
    kalan = kalan.replace(r, (...a) => {
      tekrar.add(f(a as string[]));
      return yerine;
    });
  };
  // dil-sabit: söz tanıma
  oku(new RegExp(`(?:${SAYI}\\s*)?(haftada|ayda|yilda)\\s+\\{~?1\\}`, "gu"), (m) => {
    const n = sayisi(m[2]) ?? 1;
    // dil-sabit: söz tanıma
    return m[3] === "ayda" ? (n === 1 ? "monthly" : n === 3 ? "quarterly" : n === 12 ? "yearly" : "?") : n !== 1 ? "?" : m[3] === "haftada" ? "weekly" : "yearly";
  });
  oku(new RegExp(`\\b(?:every|each)\\s+${SAYI}\\s+months?\\b`, "gu"), (m) => (m[2] === "3" ? "quarterly" : "?"));
  // dil-sabit: söz tanıma
  oku(/\bher\s+(?=ayin\b)/gu, () => "monthly");
  oku(/\b(?=(?:the\s+)?\{~?\d+\}\s+of\s+(?:every|each)\s+month)/gu, () => "monthly", "");
  // dil-sabit: söz tanıma
  oku(/\bher\s+ay\b|\baylik\b|\b(?:every|each)\s+month\b(?<!of\s+(?:every|each)\s+month)|\bmonthly\b/gu, () => "monthly");
  // dil-sabit: söz tanıma
  oku(/\bher\s+hafta\b(?!nin)|\bhaftalik\b|\b(?:every|each)\s+week\b|\bweekly\b/gu, () => "weekly");
  // dil-sabit: söz tanıma
  oku(/\bher\s+yil\b|\byillik\b|\b(?:every|each)\s+year\b|\byearly\b|\bannual(?:ly)?\b/gu, () => "yearly");
  // dil-sabit: söz tanıma
  oku(/\b(?:uc\s+aylik|ceyreklik|quarterly)\b/gu, () => "quarterly");
  // dil-sabit: söz tanıma
  oku(new RegExp(`\\b(?:her|every|each)\\s+(?=(?:${[...GUNLER, ...GUNLER_EN].join("|")}))`, "gu"), () => "weekly");
  // Çoğul hafta günü her haftadır: "cumaları", "cuma günleri", "on fridays"; gün sözü kalır
  // dil-sabit: söz tanıma
  kalan = kalan.replace(new RegExp(`\\b(?:(${GUNLER.join("|")})(?:l[ae]r\\p{L}*|\\s+gunler\\p{L}*)|(${GUNLER_EN.join("|")})s)(?!\\p{L})`, "gu"), (_, tr?: string, en?: string) => {
    tekrar.add("weekly");
    return `${tr ?? en} `;
  });
  // dil-sabit: söz tanıma
  oku(/\bher\s+gun\b|\b(?:every|each)\s+day\b|\bdaily\b/gu, () => "daily");
  // Yalın "once" okunmaz: "15 ocaktan önce"nin şapkasız hâlidir
  // dil-sabit: söz tanıma
  oku(/\btek\s+sefer\p{L}*|\b(?:yalniz(?:ca)?|sadece)\s+bu\s+ay\b|\bbir\s+kerelik\b|\{~1\}\s+(?:kere|defa|sefer)\p{L}*|\bjust\s+once\b|\bonly\s+this\s+month\b/gu, () => "none");
  return { tekrar, kalan };
}

/**
 * "bir hafta", "bi hafta", "1 ay", "haftaya", "gelecek aya"; süre olarak okunan söz metinden çıkar, yönü kalır: `ILERI` (sonraya), `SONRA`, `NEXT`
 * (soz-izin.ts). `takvimli`: süre değil, takvimdeki hafta ya da ay söylendi ("haftaya", "gelecek ay", "next week")
 */
function sureOku(metin: string): { sureler: string[]; takvimli: boolean; kalan: string } {
  const sureler: string[] = [];
  let takvimli = false;
  const birim = (n: number, b: string) => {
    // dil-sabit: söz tanıma
    const ad = /^(?:hafta|week)/.test(b) ? "hafta" : /^(?:ay|month)/.test(b) ? "ay" : "gun";
    return n === 1 && ad !== "gun" ? ad : n === 7 && ad === "gun" ? "hafta" : "?";
  };
  const ekle = (n: number, b: string, yon = "") => {
    sureler.push(birim(n, b));
    return ` | ${yon} `;
  };
  // dil-sabit: söz tanıma
  const yonu = (x = "") => (/^(?:sonraya|ileri|ileriye|later)$/.test(x) ? "ILERI" : x === "daha" ? "" : x && "SONRA");
  const kalan = metin
    // "bir haftaya ertele": bugünden bir hafta sonra mı, kaydın gününden mi belli değil
    // dil-sabit: söz tanıma
    .replace(new RegExp(`(?:${SAYI}|\\bbi)\\s*(?:haftaya|aya)(?!\\p{L})`, "gu"), () => {
      sureler.push("?");
      return " ";
    })
    // dil-sabit: söz tanıma
    .replace(new RegExp(`(?:${SAYI}|\\bbi)\\s*(gun|hafta|ay|days?|weeks?|months?)(?:l[iu]k|l[iu]g[iu]na)?(?:\\s+(sonra\\p{L}*|daha|ileri\\p{L}*|later))?(?!\\p{L})`, "gu"), (_, __, n: string | undefined, b: string, y?: string) => ekle(Number(n ?? 1), b, yonu(y)))
    // dil-sabit: söz tanıma
    .replace(/\b(?:(?:gelecek|onumuzdeki)\s+)?(haftaya|aya)\b|\b(?:gelecek|onumuzdeki)\s+(hafta|ay)\b|\b(a|next|another)\s+(week|month)(?:\s+(later))?\b/gu, (_, a?: string, b?: string, on?: string, c?: string, y?: string) => {
      takvimli ||= !!(a ?? b) || on === "next";
      return ekle(1, a ?? b ?? c!, a ? "ILERI" : b ? "SONRA" : on === "next" ? "NEXT" : yonu(y));
    });
  return { sureler, takvimli, kalan };
}

// ---------------------------------------------------------------- Karar

/** Erteleme sözü: yeni gün şimdikinden sonra olmalı */
// dil-sabit: söz tanıma
const ERTELEME = /\b(?:ertele|otele|sonraya|ileri|postpone|delay|defer|push)/;

/**
 * Kartın değerleri sözde geçiyor ve sözde karta uymayan sayı ya da gün kalmıyorsa sözün kalanı, yoksa null. `soz`: adsizSoz'un
 * çıktısı. Kalanda okunan gün ve süre `|`, tutar `SAYI`, "bir" olduğu gibi yazılır; öteki sayı sözleri `{~10}` kalır
 */
export function degerleriOku(soz: string, k: KartDegerleri, b: DegerBaglami): string | null {
  // Yazılacak gün geçmişte olamaz: "28 aralıkta" geçen ayın değil, gelecek aralığın günüdür
  if (k.gun !== undefined && k.gun < b.bugun) return null;
  if (k.gun !== undefined && k.simdikiGun !== undefined && k.gun <= k.simdikiGun && ERTELEME.test(soz)) return null;
  const yazilmis = yazilmisGunler(soz, b.bugun);
  let ham = yazilmis.kalan;
  if (k.saat !== undefined) {
    const s = saatOku(ham, k.gun === b.bugun && k.tekrar !== "daily");
    if (k.saat === null ? s.saatler.length : !s.saatler.length || s.saatler.some((x) => x !== k.saat)) return null;
    if (BOLUM_KALDI.test(s.kalan)) return null;
    ham = s.kalan;
  }
  let metin = sayilariYaz(ham);
  const t = tekrarOku(metin);
  metin = t.kalan;
  if (k.tekrar !== undefined) {
    const soylenen = [...t.tekrar];
    if (k.tekrar === "none" ? soylenen.some((x) => x !== "none") : soylenen.length !== 1 || soylenen[0] !== k.tekrar) return null;
    // Kartta tekrar yok: "her ay" söylenen iş kartın yazacağından başkadır. "yalnız bu ay" ertelemenin kendisidir
  } else if ([...t.tekrar].some((x) => x !== k.bilinenTekrar && !(x === "none" && k.sure !== undefined))) return null;

  let once: number | undefined;
  // dil-sabit: söz tanıma
  metin = metin.replace(new RegExp(`${SAYI}\\s*(gun|hafta|days?|weeks?)\\s+(?:once\\p{L}*|onceden|before|ahead|earlier|early)`, "gu"), (_, __, n: string, birim: string) => {
    once = Number(n) * (/^(?:hafta|week)/.test(birim) ? 7 : 1);
    return " | ";
  });
  // dil-sabit: söz tanıma
  metin = metin.replace(/\b(?:ayni|o)\s+gun\b|\b(?:same|on\s+the)\s+day\b/gu, () => {
    once = 0;
    return " | ";
  });
  if (once !== undefined ? once !== k.once?.gun : k.once !== undefined && k.once.gun !== k.once.varsayilan) return null;

  if (k.sure !== undefined) {
    const s = sureOku(metin);
    if (!s.sureler.length || s.sureler.some((x) => x !== k.sure)) return null;
    if (s.takvimli && !(k.simdikiGun !== undefined && (k.sure === "hafta" ? weekStart(k.simdikiGun) <= weekStart(b.bugun) : k.simdikiGun.slice(0, 7) <= b.bugun.slice(0, 7)))) return null;
    metin = s.kalan;
  }

  const g = gunleriOku(metin, b);
  const gunler = [...yazilmis.gunler, ...g.gunler];
  const tutan = k.gun === undefined ? [] : gunler.filter((x) => !x.ayrilma && !(x.sureli && k.simdikiGun !== undefined) && x.uyar(k.gun!));
  // "her gün ilacı hatırlat": ilk gün söylenmez, bugün ya da yarındır
  const herGun = k.tekrar === "daily" && !gunler.length && !b.gece && (k.gun === b.bugun || k.gun === addDays(b.bugun, 1));
  if (k.gun !== undefined && !tutan.length && !herGun) return null;
  const bilinenGun = k.bilinenGunler ?? [];
  // Günü ayrıca söylenmişse hafta günü onu yineler: "18 Aralık Cuma"
  const aciklanir = (x: GunSozu) => tutan.includes(x) || (!x.yonelme && bilinenGun.some((d) => x.uyar(d))) || (k.gun !== undefined && !x.ayrilma && x.haftaGunu === gunAdi(k.gun));
  if (!gunler.every(aciklanir)) return null;

  const esit = (a: number, c: number) => Math.abs(a - c) < 0.005;
  const sayilar = [...g.kalan.matchAll(new RegExp(SAYI, "g"))].map((m) => ({ deger: Number(m[2]), yumusak: m[1] === "~" }));
  if (k.sayi !== undefined && !sayilar.some((x) => esit(x.deger, k.sayi!))) return null;
  const bilinen = [...(k.bilinenSayilar ?? []), ...(k.sayi === undefined ? [] : [k.sayi])];
  if (!sayilar.every((x) => x.yumusak || bilinen.some((y) => esit(x.deger, y)))) return null;
  // "öne" şapkasız yazılınca İngilizce "one" olur: "bir hafta öne al"daki söz "bir" sayılmaz
  const one = /\bone\b/.test(soz);
  // dil-sabit: söz tanıma
  return g.kalan.replace(new RegExp(DURUM_EKI, "g"), "").replace(new RegExp(SAYI, "g"), (ham, yumusak: string, n: string) => (bilinen.some((y) => esit(Number(n), y)) ? " SAYI " : yumusak && n === "1" && !one ? " bir " : ham));
}

export const degerleriSoyledi = (soz: string, k: KartDegerleri, b: DegerBaglami): boolean => degerleriOku(soz, k, b) !== null;
