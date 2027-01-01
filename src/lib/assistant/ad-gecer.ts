/*
 * İşin adı kişinin o anki sözünde geçiyor mu (saf; docs/ASISTAN-ISLEMLER.md § 1.3a; tests/asistan-sorma-sinifi.test.ts).
 * Yalnız `hemen` işin sormadan yapılması için: kararsız kalınca "geçmiyor" denir ve kart tek dokunuş ister. Bu yüzden ek
 * listesi dardır, ad bütün sözcükleriyle ve sırayla aranır. Karşılaştırma yalnız burada: aramalar (resolve.ts) daha geniştir.
 */

/** Bundan uzun ya da çok satırlı ileti kısa bir istek değil, yapıştırılmış metin olabilir */
export const SOZ_EN_UZUN = 300;
/** Kısa, tek satırlık söz mü */
export const kisaSoz = (soz: string): boolean => soz.trim().length <= SOZ_EN_UZUN && !/[\r\n]/.test(soz.trim());

export const kucuk = (s: string) => s.normalize("NFC").toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFC");
export const sade = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

/** Sözün bir sözcüğü; kesme işaretinden sonraki ek ayrı durur (Latte'yi → latte + yi) */
export interface Sozcuk {
  /** Küçük harfli, eksiz */
  yalin: string;
  /** Kesme işaretinden sonraki ek, şapkasız */
  ek: string;
  /** `kucuk(söz)` içindeki yeri */
  bas: number;
  son: number;
  /** Öncekiyle arasında noktalama var (yan yana sayılmaz) */
  ayri: boolean;
}

export function sozcuklere(s: string): Sozcuk[] {
  const metin = kucuk(s);
  let onceki = 0;
  return [...metin.matchAll(/([\p{L}\p{M}\p{N}]+)(?:['’ʼ`](\p{L}*))?/gu)].map((m, i) => {
    const bas = m.index;
    const ayri = i > 0 && /\S/.test(metin.slice(onceki, bas));
    onceki = bas + m[0].length;
    return { yalin: m[1], ek: sade(m[2] ?? ""), bas, son: onceki, ayri };
  });
}
const sozcukler = (s: string): string[] => sozcuklere(s).map((w) => w.yalin);

/** Harf aynı ya da kişi noktasız, şapkasız yazmış (cilek → çilek). Tersi tutmaz: "şu", "Su" değildir */
const harfUyar = (soz: string, ad: string) => soz === ad || soz === sade(ad);
const basiUyar = (soz: readonly string[], ad: readonly string[]) => soz.length >= ad.length && ad.every((h, i) => harfUyar(soz[i], h));

/** Çoğul, iyelik, durum eki (sadeleştirilmiş: ı → i, ü → u) */
const EK = /^(?:l[ae]r)?(?:[iu]?m[iu]z|[iu]?n[iu]z|[iu]?m|s?[iu]|l[ae]ri)?(?:[yn]?[iu]|[iu]n|[yn][iu]n|[yn]?[ae]|n?[dt][ae]n?|y?l[ae]|n?[dt][ae]k[iu](?:l[ae]r)?(?:n?[iu]n?)?)?$/;
/** Tek sözcüklük, üç harf ve altındaki adda yalnız karışmayan ekler: "Su" + "nu", "şunu"nun şapkasız yazımıdır */
const KISA_EK_UNLU = /^(?:l[ae]r(?:[iu](?:m[iu]z)?(?:[iuae]|n[iuae])?)?|y[iu]m[iu]z(?:[iuae]|[iu]n)?|y[iuae]|d[ae]n?)$/;
const KISA_EK_UNSUZ = /^(?:l[ae]r(?:[iu](?:m[iu]z)?(?:[iuae]|n[iuae])?)?|[iu]m[iu]z(?:[iuae]|[iu]n)?|[iuae]|[iu]n|[dt][ae]n?)$/;
/** Rakamla biten adın eki, kesmesiz yazılınca ("v60ı") */
const RAKAM_EKI = /^(?:y?[iuae]|n?[iu]n|l[ae]r[iu]?|[dt][ae]n?)$/;
const UNLU = /[aeiou]$/;
const YUMUSAR: Readonly<Record<string, readonly string[]>> = { k: ["ğ", "g"], p: ["b"], ç: ["c"], t: ["d"] };
const SERTI: Readonly<Record<string, string>> = { ğ: "k", b: "p", c: "ç", d: "t" };

/** Adın son sözcüğü ek almış olabilir; yumuşama yalnız ünlüyle başlayan ekten önce (ekmek → ekmeği) */
function ekliUyar(soz: string, ad: string, tek: boolean): boolean {
  const s = [...soz];
  const a = [...ad];
  if (basiUyar(s, a)) {
    const ek = sade(s.slice(a.length).join(""));
    if (!ek) return true;
    if (/\d$/.test(ad)) return RAKAM_EKI.test(ek);
    // İngilizce çoğul ("lattes", "cookies")
    if (a.length > 2 && (ek === "s" || (ek === "es" && /(?:s|x|ch|sh)$/.test(sade(ad))))) return true;
    return a.length > 3 || !tek ? EK.test(ek) : (UNLU.test(sade(ad)) ? KISA_EK_UNLU : KISA_EK_UNSUZ).test(ek);
  }
  const son = a.at(-1)!;
  if (a.length <= 3 || !Object.hasOwn(YUMUSAR, son) || s.length <= a.length || !basiUyar(s, a.slice(0, -1)) || !YUMUSAR[son].includes(s[a.length - 1])) return false;
  const ek = sade(s.slice(a.length).join(""));
  return /^[aiue]/.test(ek) && EK.test(ek);
}

/** Tamlamanın iyeliği düşmüş hâlleri ("kahvesi" → "kahve", "çayi" → "çay", "tabaği" → "tabağ", "tabak") */
function iyeliksiz(ad: string): string[] {
  const m = /^(.+?)(?:(?<=[aeiouöü])s)?[iuü]$/u.exec(ad);
  if (!m || [...m[1]].length < 3) return [];
  const son = [...m[1]].at(-1)!;
  return Object.hasOwn(SERTI, son) ? [m[1], m[1].slice(0, -son.length) + SERTI[son]] : [m[1]];
}

/** Çok sözcüklü adın sonundaki iyelik başka ekle söylenebilir: "Türk Kahvesi" ← "türk kahvemiz", "türk kahveleri" */
const sonSozcukUyar = (soz: string, ad: string, tek: boolean): boolean => ekliUyar(soz, ad, tek) || (!tek && iyeliksiz(ad).some((x) => ekliUyar(soz, x, false)));
const tamUyar = (soz: string, ad: string) => basiUyar([...soz], [...ad]) && [...soz].length === [...ad].length;

/** `ad`ın sözcüklerde geçtiği yerler: [ilk, son) sözcük sırası; bütün sözcükleriyle, sırayla ve yan yana, yalnız son sözcük ek alır */
export function adYerleri(ad: string, soz: readonly Pick<Sozcuk, "yalin">[]): [number, number][] {
  const a = sozcukler(ad);
  if (!a.length) return [];
  const yer: [number, number][] = [];
  for (let i = 0; i + a.length <= soz.length; i++) {
    if (a.every((w, j) => (j === a.length - 1 ? sonSozcukUyar(soz[i + j].yalin, w, a.length === 1) : tamUyar(soz[i + j].yalin, w)))) yer.push([i, i + a.length]);
  }
  return yer;
}

/** `metin`in sözde AYNEN geçtiği yerler: ek almadan, bütün sözcükleriyle; büyük harf ve noktalama sayılmaz */
export function aynenYerleri(metin: string, soz: readonly Pick<Sozcuk, "yalin" | "ek">[]): [number, number][] {
  const a = sozcuklere(metin);
  const yer: [number, number][] = [];
  for (let i = 0; a.length && i + a.length <= soz.length; i++) {
    if (a.every((w, j) => tamUyar(soz[i + j].yalin, w.yalin) && soz[i + j].ek === w.ek)) yer.push([i, i + a.length]);
  }
  return yer;
}

/** Adın sözdeki ekleri: kesmeden sonraki ya da adın (tamlamada iyeliği düşmüş, sert ünsüzü yumuşamış hâlinin) ardındaki */
export function adinEkleri(ad: string, soz: string): { ek: string; sonraki: string }[] {
  const w = sozcuklere(soz);
  const a = sozcukler(ad);
  const son = a.at(-1) ?? "";
  const govdeler = [son, ...(a.length > 1 ? iyeliksiz(son) : [])].flatMap((g) => [g, ...(YUMUSAR[g.at(-1)!] ?? []).map((y) => g.slice(0, -1) + y)]).map(sade).sort((x, y) => y.length - x.length);
  return adYerleri(ad, w).map(([, j]) => {
    const s = sade(w[j - 1].yalin);
    const govde = govdeler.find((g) => s.startsWith(g));
    return { ek: w[j - 1].ek || (govde === undefined ? "" : s.slice(govde.length)), sonraki: sade(w[j]?.yalin ?? "") };
  });
}

/** Ad sözde yönelme, bulunma, ayrılma ya da birliktelik ekiyle geçiyor mu ("latteye", "latteyle"): o söz adın kendisine yapılacak işi söylemez */
export const halEkli = (ad: string, soz: string): boolean => adinEkleri(ad, soz).some(({ ek }) => /^(?:l[ae]r(?:[iu]m[iu]z)?)?(?:[yn]?[ae]|n?[dt][ae]n?|y?l[ae])$/.test(ek));

/**
 * Kesmesiz yazılmış özel ada yönelme mi ("mehmete toplantıyı hatırlat"): ilk sözcük "-e / -a" ile biter, son sözcük iyelik almamıştır
 * ("kahve siparişini" bir tamlamadır), iş adı ("sigorta yenilemeyi") da değildir
 */
export function adaYonelme(ad: string, soz: string): boolean {
  const a = sozcukler(ad).map(sade);
  // dil-sabit: söz tanıma
  if (a.length < 2 || !/[^aeiouy][ae]$/.test(a[0]) || /^(?:ile|icin|ve)$/.test(a[1]) || /m[ae]$/.test(a.at(-1)!) || !new RegExp(`\\b${a[0]}\\b.*\\bhatirlat`).test(sade(kucuk(soz)))) return false;
  return adinEkleri(ad, soz).some(({ ek }) => (/[iu]$/.test(a.at(-1)!) ? /^y[iu]$/ : /^(?:y?[iu])?$/).test(ek));
}

/** Ad sözde çoğul mu ("latteleri", "temizlikler", "lattes") */
export const cogulEkli = (ad: string, soz: string): boolean => adinEkleri(ad, soz).some(({ ek }) => /^(?:l[ae]r|e?s$)/.test(ek));

/**
 * Ad sözde kişinin ya da karşısındakinin malı olarak mı geçiyor ("lattem", "latteniz", "lattesi", "çayın bitti"); "lattemiz" işletmenindir.
 * Tamlamanın kendi iyeliği ("türk kahvesini") ve tamlayan ("çayın satışını") sayılmaz
 */
export function iyelikEkli(ad: string, soz: string): boolean {
  const a = sozcukler(ad);
  const son = sade(a.at(-1) ?? "");
  const tamlama = a.length > 1 && /[iu]$/.test(son);
  return adinEkleri(ad, soz).some(({ ek, sonraki }) => {
    if (/^(?:l[ae]r[iu])?[iu]?m(?![iu]z)|^(?:l[ae]r)?[iu]?n[iu]z/.test(ek)) return true;
    if (!tamlama && /^(?:s[iu]|n[iu]?$)/.test(ek)) return true;
    return !UNLU.test(son) && /^[iu]n$/.test(ek) && !/^(?:sati[sc]|urun)/.test(sonraki);
  });
}

/** Fiille biten ad sözde olumsuz mu ("Fırını aç" ← "fırını açma"); "aramayı" (arama işi) olumsuz değildir */
export function olumsuzAd(ad: string, soz: string): boolean {
  const w = sozcuklere(soz);
  const son = sade(sozcukler(ad).at(-1) ?? "");
  return adYerleri(ad, w).some(([, j]) => {
    const s = sade(w[j - 1].yalin);
    return s.startsWith(son) && /^m[ae]/.test(s.slice(son.length));
  });
}

/** Aynı sözcük ve aynı ek; yalnız birinde kesme yazılmış olabilir ("Metro'yu" ile "metroyu") */
const ekiyleUyar = (soz: Sozcuk, ad: Sozcuk): boolean => (soz.ek === ad.ek ? tamUyar(soz.yalin, ad.yalin) : (!soz.ek || !ad.ek) && sade(soz.yalin + soz.ek) === sade(ad.yalin + ad.ek));

/** Adın son sözcüğü yerine `haller`den biri sözde aynen geçiyorsa adın o hâli (kişinin yazdığı gibi), yoksa adın kendisi */
function sondakiHali(ad: string, soz: string, haller: (son: string) => readonly string[]): string {
  const a = sozcuklere(ad);
  const son = a.at(-1)?.yalin;
  if (!son) return ad;
  const w = sozcuklere(soz);
  const i = w.findIndex((_, i) => {
    const sonu = w[i + a.length - 1];
    return sonu !== undefined && !sonu.ek && haller(son).some((x) => tamUyar(sonu.yalin, x)) && a.slice(0, -1).every((x, j) => ekiyleUyar(w[i + j], x));
  });
  return i < 0 ? ad : w.slice(i, i + a.length).map((x) => (x.ek ? `${x.yalin}'${x.ek}` : x.yalin)).join(" ");
}

/**
 * Adın sözdeki iş hâli: "Sütçüyü ara" ya da "Sütçüyü aramak" ← "sütçüyü aramayı / aramamı hatırlat"; sözde öyle geçmiyorsa adın
 * kendisi. "aramamayı" (aramama işi) tutmaz
 */
export const mastarHali = (ad: string, soz: string): string => sondakiHali(ad, soz, (son) => [son, son.replace(/m[ae]k$/, "")].flatMap((k) => ["mayi", "meyi", "mami", "memi"].map((ek) => k + ek)));

/** Üç harfli hammaddenin iyelik ve durum ekini birlikte almış hâli: "latte M'nin sütünü 200 ml yap". Yalnız reçetede: tek başına "sutunu" başka sözdür */
export const tamlananHali = (ad: string, soz: string): string =>
  sozcukler(ad).length === 1 && /^\p{L}{2,3}$/u.test(ad) && !UNLU.test(sade(kucuk(ad))) ? sondakiHali(ad, soz, (son) => ["inu", "unu", "ini", "ünü"].map((ek) => son + ek)) : ad;

/** Sözcük, adın bir sözcüğü mü (ek almış olabilir) */
export const sozcukUyar = (soz: string, ad: string): boolean => sonSozcukUyar(soz, ad, true);

/** `ad` bütün sözcükleriyle, sırayla ve yan yana `soz`de geçiyor mu; yalnız son sözcük ek alır */
export function adGeciyor(ad: string, soz: string): boolean {
  const metin = soz.trim();
  return !!metin && kisaSoz(metin) && adYerleri(ad, sozcuklere(metin)).length > 0;
}

/** `ad`ın bütün sözcükleri sözde geçiyor mu, sırası ve yeri önemli değil ("cheesecake'in çileklisi" → "Çilekli Cheesecake") */
export function sozcukleriGeciyor(ad: string, soz: string): boolean {
  const kalan = sozcukler(soz);
  const a = sozcukler(ad);
  return (
    a.length > 0 &&
    a.every((w) => {
      const i = kalan.findIndex((x) => sonSozcukUyar(x, w, false));
      if (i >= 0) kalan.splice(i, 1);
      return i >= 0;
    })
  );
}

/** `uzun`, `ad`ın bütün sözcüklerini ve fazlasını taşıyor mu ("Çay (Büyük)" ⊃ "Çay") */
export const dahaUzunAd = (uzun: string, ad: string): boolean => sozcukler(uzun).length > sozcukler(ad).length && sozcukleriGeciyor(ad, uzun);

/** Karşılaştırma için ad: yalnız sözcükleri, şapkasız */
export const yalin = (x: string): string => sozcukler(x).map(sade).join(" ");

/**
 * Kartın adı ve aynı türden kayıtların adları (kartınki dahil) → sözde aranacaklar (types.ts Plan). Aynı ad birden çok kayıttaysa
 * söz hangisi olduğunu söylemez
 */
export function adKosulu(ad: string, hepsi: readonly string[]): { adlar: string[]; karisan: string[]; belirsiz: boolean } {
  const ayni = hepsi.filter((x) => yalin(x) === yalin(ad)).length;
  return { adlar: [ad], karisan: hepsi.filter((x) => yalin(x) !== yalin(ad)), belirsiz: ayni > 1 };
}

const SIRKET_EKI = new Set(["san", "sanayi", "sanayii", "tic", "ticaret", "ltd", "limited", "sti", "sirketi", "as", "anonim", "ve", "ith", "ithalat", "ihr", "ihracat", "paz", "pazarlama"]);

/** Tedarikçinin adı, sonundaki şirket ekleri olmadan ("Metro Gıda San. ve Tic. Ltd. Şti." → "Metro Gıda"): kişi eki söylemez */
export function firmaCekirdegi(ad: string): string {
  const p = ad.trim().split(/\s+/);
  while (p.length && SIRKET_EKI.has(sade(kucuk(p.at(-1)!)).replace(/[^\p{L}\p{N}]/gu, ""))) p.pop();
  return p.length ? p.join(" ") : ad.trim();
}
