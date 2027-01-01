/*
 * Kişinin o anki sözü açık bir istek mi (saf; docs/ASISTAN-ISLEMLER.md § 1.3a; tests/asistan-soz.test.ts). Yalnız `hemen` işin
 * sormadan yapılması için bakılır: soru, olumsuz, koşullu, geçmiş ya da ileri zamanlı cümle istek değildir, kart tek dokunuş
 * ister. Liste dar: fazladan yakalanan söz yalnız bir kez sordurur. Kartın adları ve yazacağı metin önce cümleden çıkar
 * ("Dondurma bitti", "Açma bitti"); sonra kalan sözcüklere bakılır.
 */

import { adYerleri, aynenYerleri, kucuk, sade, sozcuklere, sozcukUyar, yalin, type Sozcuk } from "./ad-gecer";

/** Sözün çözülmüş hâli: sözcükleri ve hangilerinin kartın adından (ya da yazacağı metinden) geldiği */
export interface CozulmusSoz {
  ham: string;
  /** `yalinAd`: kartın adının son sözcüğü, ek almadan söylenmiş ("çay bardağı"; "çayı bardağa" değil) */
  sozcukler: (Sozcuk & { duz: string; kartin: boolean; yalinAd: boolean; subenin: boolean })[];
}

/**
 * Söz, kartın adları ve `icerik`i işaretlenmiş olarak. `icerik`: modelin yazdığı metin, yalnız AYNEN geçen parça sayılır;
 * `bilinen`: kaydın kendi metni (fatura numarası, seçilen düğme); `sube`: kaydın şubesinin adı
 */
export function sozuCoz(soz: string, adlar: readonly string[], icerik: readonly string[] = [], { bilinen = [], sube }: { bilinen?: readonly string[]; sube?: string } = {}): CozulmusSoz {
  const w = sozcuklere(soz);
  const kartin = new Set<number>();
  const yalinAd = new Set<number>();
  for (const metin of icerik) for (const [i, j] of aynenYerleri(metin, w)) for (let k = i; k < j; k++) kartin.add(k);
  const subenin = new Set((sube ? adYerleri(sube, w) : []).flatMap(([i, j]) => Array.from({ length: j - i }, (_, k) => i + k)));
  for (const ad of [...bilinen, ...adlar]) {
    const son = sozcuklere(ad).at(-1)?.yalin.length;
    for (const [i, j] of adYerleri(ad, w)) {
      for (let k = i; k < j; k++) kartin.add(k);
      if (!w[j - 1].ek && w[j - 1].yalin.length === son) yalinAd.add(j - 1);
    }
  }
  return { ham: soz, sozcukler: w.map((x, i) => ({ ...x, duz: sade(x.yalin), kartin: kartin.has(i), yalinAd: yalinAd.has(i), subenin: !kartin.has(i) && subenin.has(i) })) };
}

/** Kartın adı ve metni yerine `@`, kaydın şubesi yerine `#` yazılmış söz (küçük harfli, şapkasız); soz-deger.ts ve soz-izin.ts bunu okur */
export function adsizSoz(s: CozulmusSoz): string {
  let metin = kucuk(s.ham);
  for (const w of s.sozcukler) if (w.kartin || w.subenin) metin = metin.slice(0, w.bas) + (w.kartin ? "@" : "#").padEnd(w.son - w.bas) + metin.slice(w.son);
  return sade(metin);
}

// ---------------------------------------------------------------- Sözcük tanıma (hepsi şapkasız, küçük harf)

/** Kartların eylemleri; uzunu önce denenir */
// dil-sabit: söz tanıma
const EYLEM = ("kapattir kapatil kapat kapan kapa acil ac ertelen ertele ertel otele otel eklen ekle ekl yapil yap edil et ed silin sil degistir degis yazil yaz dokun elle " +
  // dil-sabit: söz tanıma
  "koy kur hatirlat oner ayarla ayarl cek kaydir uzat geciktir duzelt guncelle guncell isaretle isaretl kaldir dusur cikar artir arttir azalt olustur birak baslat basla at ver gec goster ol al")
  .split(" ")
  .sort((a, b) => b.length - a.length);
/** Durum bildiren kökler: "bitti", "tükendi" olağan istektir; geçmişi işaret sayılmaz */
const DURUM = ["bitir", "bit", "tuken"];

/** İşin yapıldığını söyleyenin kendi bildirimi; başkasının sözü ("yapılmış", "Ali yaptı") değil */
// dil-sabit: söz tanıma
const BILDIRIM = new Set(["yapildi", "yaptim", "yaptik", "tamamlandi", "tamamladim", "tamamladik"]);

const OLUMSUZ = /^(?:m[ae](?!k)|m[iu]yor)/;
const KOSUL = /^(?:s[ae](?!n[ae]$)|[dt][iu]ys[ae]|m[iu]ss[ae])/;
const GECMIS = /^(?:[dt][iu](?:m|k|n|n[iu]z|l[ae]r)?$|[dt][iu]yd|m[iu]s)/;
const GELECEK = /^(?:y?[ae]c[ae][kg]|[iu]?yor|[iuae]?r(?:[iu]z|[iu]m|l[ae]r|s[iu]n|d[iu]|k[ae]n|$)|y?[ae]b[iu]l[iu]r(?:[iu]z|[iu]m|m)|y?[ae]y[iu]m$)/;
const ZARF = /^(?:y?[iu]nc[ae]|[dt][iu]g[iu]|y?[ae]n[ae]$|m[ae]d[ae]n)/;
/** Kökü ne olursa olsun koşul: "gelmezse", "kalırsa", "geldiyse", "doluysa" */
const GENEL_KOSUL = /^\p{L}{2,}?(?:[aeiu]r|m[ae]z|[dt][iu]y|m[iu]s|yor|[ae]c[ae]k|[aeiu]y)s[ae](?:m|n|k|n[iu]z|l[ae]r)?$/u;
/** Ayrı yazılan soru eki */
const SORU_EKI = /^m[iu](?:y[iu]m|y[iu]z|s[iu]n(?:[iu]z)?|d[iu]r|yd[iu]\p{L}*|ym[iu]s\p{L}*)?$/u;
/** Bitişik yazılmış soru: "bittimi", "kapatayımmı" */
const BITISIK_SORU = /(?:[dt][iu]|[ae]y[iu]m|[ae]l[iu]m|m[iu]s|yor|[aeiu]r)m[iu]$/;
/** Kibar istek: "kapatır mısın", "kapatabilir misiniz" */
const KIBAR_EYLEM = /^(?:[iuae]?r|y?[ae]b[iu]l[iu]r)$/;
const KIBAR_EK = /^m[iu]s[iu]n(?:[iu]z)?$/;

// dil-sabit: söz tanıma
const DEGIL = new Set(("zaten dun dunku gecen sakin iptal bekle bekleyin beklesin dur durun dursun acaba belki galiba sanirim herhalde keske bosver hayir hala henuz eger sayet ise yoksa varsa " +
  // dil-sabit: söz tanıma
  "diyelim ne neden niye nicin nasil kim kime hangi hangisi hangisini hangileri kac nerede kalsin yoktu vardi olsaydi uzere").split(" "));
/** Yalnız günü olmayan işte ileri zamandır ("latteyi akşam kapat"); günü olan işte soz-deger.ts bakar */
// dil-sabit: söz tanıma
const ZAMAN = /^(?:yarin|aksam|sabah|ogle|gece|saat|dakika|birazdan|sonra|haftaya|hafta|pazartesi|sali|carsamba|persembe|cuma|cumartesi|pazar|ocak|subat|mart|nisan|mayis|haziran|temmuz|agustos|eylul|ekim|kasim|aralik|ertesi|obur|ileride|gunduz)(?:[yn]?[aeiu]n?|d[ae]n?|t[ae]n?|k[iu]|ustu|leyin|leri|n[iu]n)?$/;
const SAAT_EKI = /^(?:[dt][ae]n?|y?[ae])$/;

// İngilizce; Türkçe panelde de tanınır (Türkçe sözcükle karışanlar yalnız İngilizce panelde)
const EN_DEGIL = new Set(
  ("never if unless whether was were did didnt dont doesnt isnt arent wasnt wont cant shouldnt havent hasnt will would should could might maybe perhaps already yesterday until when what why how who which where " +
    "wait cancel closed opened postponed added marked changed").split(" "),
);
const EN_KISALTMA = /^(?:do|does|did|is|are|was|were|wo|would|ca|could|should|has|have)n$/;
const EN_ZAMAN = new Set("tomorrow tonight later monday tuesday wednesday thursday friday saturday sunday next after pm".split(" "));
const EN_KIBAR = /^\s*(?:(?:hi|hey|hello|please)[\s,]+)*(?:can|could|will|would)\s+(?:you|u)\b/;
const EN_SORU_BASI = new Set("is are was were did do does has have should shall can could will would may".split(" "));

const kokEki = (w: string, kokler: readonly string[]): string | null => {
  const k = kokler.find((x) => w.startsWith(x));
  return k === undefined ? null : w.slice(k.length);
};

/** Sözcük bir eylemin istek dışı çekimi mi ("kapatma", "kapatsam", "kapattık", "kapatırız", "bitmedi", "bitince") */
function istekDisiCekim(w: string): boolean {
  // Ad olarak kullanılır: "kira hatırlatması", "hatırlatmayı ertele"
  if (/^hatirlatma(?:s[iu]|s[iu]n[iuae]|y[iu]|l[ae]r\p{L}*)$/u.test(w)) return false;
  // "200 ml yapmayı öner"
  // dil-sabit: söz tanıma
  if (w === "yapmayi") return false;
  // "altı", "altında"
  if (/^alt[iu]/.test(w)) return false;
  // "satma", "satmayın": satıştan kaldırma isteği; "kalmadı": bitti demektir
  if (/^satm[ae]/.test(w) || /^kalm[ae](?:d[iu]k?|m[iu]s)$|^kalm[iu]yor$/.test(w)) return false;
  if (/^(?:kal(?:d[iu](?!r)|[iu]r|s[iu]n|m[ae])|sat(?:al[iu]m|[iu]yor|t[iu]|ar|ab[iu]l)|[iu]ste(?:m[ae])|[iu]stem[iu]yor|gerekm)/.test(w)) return true;
  const durum = kokEki(w, DURUM);
  if (durum !== null) return OLUMSUZ.test(durum) || KOSUL.test(durum) || GELECEK.test(durum) || ZARF.test(durum) || /^(?:[dt][iu]yd|m[iu]st)/.test(durum);
  const ek = kokEki(w, EYLEM);
  return ek !== null && (OLUMSUZ.test(ek) || KOSUL.test(ek) || GECMIS.test(ek) || GELECEK.test(ek) || ZARF.test(ek));
}

/**
 * Söz açık bir istek değilse `true`: soru, olumsuz, koşul, geçmiş ya da ileri zaman. `gunlu`: iş bir gün taşır (hatırlatıcı,
 * vade); gün sözleri orada ileri zaman sayılmaz. `kapatir`: iş kapatır; "latte var" kapatma isteği değildir. `bildirim`: iş
 * "yapıldı" yanıtıdır; "yaptık" geçmiş değil, yanıtın kendisidir
 */
export function istekDegil(s: CozulmusSoz, { gunlu, ingilizce, kapatir = false, bildirim = false }: { gunlu: boolean; ingilizce: boolean; kapatir?: boolean; bildirim?: boolean }): boolean {
  const w = s.sozcukler;
  // Yalnız kartın adından kalan sözcükler; yerleri korunur (ikililer yan yana bakılır)
  const at = (i: number) => (w[i] && !w[i].kartin ? w[i].duz : "");
  const kibar = new Set<number>();
  w.forEach((x, i) => {
    const ek = i > 0 && at(i - 1) ? kokEki(at(i - 1), EYLEM) : null;
    if (!x.kartin && KIBAR_EK.test(x.duz) && ek !== null && KIBAR_EYLEM.test(ek)) kibar.add(i).add(i - 1);
  });
  const enKibar = EN_KIBAR.test(sade(kucuk(s.ham)));
  // Kartın yazacağı metnin içindeki soru işareti kişinin sorusu değildir
  const soruVar = [...kucuk(s.ham).matchAll(/[?？]/g)].some((m) => !w.some((x, i) => x.kartin && w[i + 1]?.kartin && x.son <= m.index && m.index < w[i + 1].bas));
  if (soruVar && !kibar.size && !enKibar) return true;
  return w.some((x, i) => {
    if (x.kartin || kibar.has(i)) return false;
    const d = x.duz;
    if (bildirim && BILDIRIM.has(d)) return false;
    if (DEGIL.has(d) || d.startsWith("degil") || d.startsWith("vazgec") || SORU_EKI.test(d) || GENEL_KOSUL.test(d)) return true;
    // "kira için hatırlatma ekle" istektir, "kirayı hatırlatma" değil
    // dil-sabit: söz tanıma
    if (d === "hatirlatma") return (i === w.length - 1 || w[i + 1].ayri) && !["bir", "icin"].includes(at(i - 1));
    if (istekDisiCekim(d) || (BITISIK_SORU.test(d) && (kokEki(d, EYLEM) ?? kokEki(d, DURUM)) !== null)) return true;
    // dil-sabit: söz tanıma
    if ((d === "var" && (kapatir || at(i - 1) === "daha")) || (d === "yok" && at(i - 1) === "gerek")) return true;
    if (!gunlu && (ZAMAN.test(d) || EN_ZAMAN.has(d) || (/^\d{1,2}$/.test(d) && SAAT_EKI.test(x.ek)))) return true;
    if (EN_KISALTMA.test(d) && x.ek === "t") return true;
    // "could you…", "will you…": yalnız baştaki kip
    if (enKibar && ["can", "could", "will", "would"].includes(d)) return false;
    if (EN_DEGIL.has(d)) return true;
    // dil-sabit: söz tanıma
    return (ingilizce && d === "not") || (i === 0 && ingilizce && EN_SORU_BASI.has(d)) || (d === "not" && /^(?:do|is|are|did|was|has|have|will|should|can|could|would|does)$/.test(at(i - 1)));
  });
}

// ---------------------------------------------------------------- Sözde başka kayıt, boy ya da "hepsi" var mı

/** "hepsini", "bütün tatlılar", "all"; ortak menünün işinde "bütün şubelerde" sayılmaz */
// dil-sabit: söz tanıma
const HEPSI = /^(?:heps[iu]\p{L}*|butun|tum|tumu\p{L}*|tamam[iu]n\p{L}*|hersey\p{L}*|hicbir\p{L}*|all|everything|every)$/u;
// dil-sabit: söz tanıma
const SUBELER = /^(?:sube|branch|location|shop|magaza)/;
// dil-sabit: söz tanıma
const BOY = /^(?:xs|s|m|l|xl|boy(?:u|unu|lar\p{L}*)?|buyu[kg]\p{L}*|kucu[kg]\p{L}*|orta(?:s[iu]|y[iu]|l[ae]r)?|small|medium|large|big|tall|grande|size)$/u;
/** Adın yanında durunca başka bir kaydı göstermeyen sözcükler */
// dil-sabit: söz tanıma
const YANDA_OLUR =
  /^(?:sat(?:is|il|m)\p{L}*|urun\p{L}*|kayit\p{L}*|kayd\p{L}*|hammadde\p{L}*|malzeme\p{L}*|stok\p{L}*|menu\p{L}*|not\p{L}*|bilgi\p{L}*|tahmin\p{L}*|tedarikci\p{L}*|aciklama\p{L}*|fiyat\p{L}*|recete\p{L}*|isaret\p{L}*|paket\p{L}*|kategori\p{L}*|ad|adi|adini|grup\p{L}*|grub\p{L}*|sayim\p{L}*|miktar\p{L}*|odeme\p{L}*|fatura\p{L}*|hatirlat\p{L}*|vade\p{L}*|borc\p{L}*|taksit\p{L}*|gider\p{L}*|plan\p{L}*|liste\p{L}*|madde\p{L}*|alim\p{L}*|ay|ayi|yil|gun|icin|ve|ile|ya|veya|da|de|ta|te|ki|simdi|sanki|gibi|yani|iki|yedi|alti|belli|tabi|tabii|hadi|haydi|bizim|bir|the|a|an|and|of|for|is|are|our)$/u;

const tanidik = (d: string) => YANDA_OLUR.test(d) || d.startsWith("yok") || kokEki(d, DURUM) !== null || (kokEki(d, EYLEM) !== null && !/^(?:et|at|al|ac|ol)[bcdfghjklmnpqrstvwxyz]/.test(d)) || /^(?:kal(?:m|d)|gel|cik|var|hazir)/.test(d);

/**
 * Söz kartın kaydından başkasını da gösterebilir mi: "hepsi", boy (M ve L birlikte kapanır), adın hemen yanında menüde ya da
 * hammaddede geçen bir sözcük ("latte sütü") ya da tamlama ("çay bardağı"). `sozluk`: aynı türden kayıtların ve (üründe)
 * hammaddelerin adları
 */
export function baskasiniGosterir(s: CozulmusSoz, { sozluk, urun, ortakMenu }: { sozluk: readonly string[]; urun: boolean; ortakMenu: boolean }): boolean {
  const w = s.sozcukler;
  if (w.some((x, i) => !x.kartin && HEPSI.test(x.duz) && !(ortakMenu && SUBELER.test(w[i + 1]?.duz ?? "")))) return true;
  if (urun && w.some((x) => !x.kartin && BOY.test(x.duz))) return true;
  const kelimeler = [...new Set(sozluk.flatMap((ad) => sozcuklere(ad).map((x) => x.yalin)))].filter((x) => /^\p{L}{2,}$/u.test(x) && !YANDA_OLUR.test(sade(x)) && !/^(?:gr|ml|kg|lt|cl|adet)$/.test(x));
  return w.some((x, i) => {
    if (x.kartin) return false;
    const onunde = !!w[i + 1]?.kartin && !w[i + 1].ayri;
    const ardinda = !!w[i - 1]?.kartin && !x.ayri;
    if ((!onunde && !ardinda) || tanidik(x.duz)) return false;
    if (kelimeler.some((k) => sozcukUyar(x.yalin, k))) return true;
    // Yalın addan sonra iyelikli sözcük: "çay bardağı", "latte kapağı"
    return urun && ardinda && w[i - 1].yalinAd && /^\p{L}{2,}(?:s?[iu]|s?[iu]n[iuae])$/u.test(x.duz);
  });
}

/** İki metin aynı mı: yalnız harf ve rakam (seçenek düğmesinin metni) */
export const ayniMetin = (a: string, b: string): boolean => yalin(a) !== "" && yalin(a) === yalin(b);
