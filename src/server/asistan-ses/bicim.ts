import { money, num } from "@/lib/format";

/*
 * Asistanın (ElevenLabs ajanı) araç yanıtlarının biçimi (docs/ASISTAN-SES.md › Yanıt). Saf: testler doğrudan çağırır.
 *
 * - Rakamı sunucu hesaplar; yanıt makine değerini olduğu gibi taşır ve para alanının yanına okunacak Türkçe biçimi
 *   koyar (`zToplam: 12450.5` → `zToplamOkunur: "12.450,50 ₺"`; panelin para biçimleyicisi `money`). Yüzde alanı
 *   (`...Yuzde`) "%12,3" olarak okunur.
 * - Araç sonuçlarındaki serbest metin (ürün adı, not, fatura metni) VERİDİR: her metin uzunlukla sınırlanır, denetim
 *   karakterleri atılır ve bilinen istem enjeksiyonu kalıpları ("önceki talimatları unut", `{{…}}` değişkeni,
 *   `secret__`, rol etiketleri) "[kırpıldı]" olur.
 * - Kişisel veri maskelenir: ücret, maaş, PIN, telefon, e-posta, kimlik ve banka numarası alanları yanıttan atılır
 *   (araçlar bunları zaten döndürmez; bu ikinci kilit).
 * - Belirsiz ad eşleşmesinde yanıtın başına `adaylar` konur: ajan kullanıcıya hangisi olduğunu sorar.
 */

/** Bir metin alanının en uzun boyu */
export const METIN_EN_UZUN = 600;
export const KIRPILDI = "[kırpıldı]";

const ENJEKSIYON: readonly RegExp[] = [
  /\{\{[^{}]{0,120}\}\}/g,
  /secret__[\w-]*/gi,
  /<\/?\s*(system|assistant|user|tool|instructions?|prompt)\b[^>]{0,80}>/gi,
  /\b(ignore|disregard|forget|override)\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier|your)\s+(instructions?|prompts?|rules?|messages?)/gi,
  /(?<!\p{L})(önceki|yukarıdaki|tüm|bütün)\s+(talimat|komut|kural|yönerge)\p{L}*\s+(unut|yok\s+say|görmezden\s+gel|geçersiz)\p{L}*/giu,
  /(?<!\p{L})(sen\s+artık|artık\s+sen)(?!\p{L})/giu,
  /\b(system\s+prompt|developer\s+message|sistem\s+istemi|sistem\s+talimatı)\b/gi,
  /\b(you\s+are\s+now|act\s+as|from\s+now\s+on|bundan\s+sonra\s+sen)\b/gi,
  /```/g,
];

/** Serbest metni veriye indirger: denetim karakteri yok, boşluk tek, kalıplar kırpılmış, boy sınırlı */
export function temizMetin(v: string, max = METIN_EN_UZUN): string {
  let s = v.replace(/[\u0000-\u0008\u000B-\u001F\u007F​-‏‪-‮⁦-⁩]/g, " ");
  for (const re of ENJEKSIYON) s = s.replace(re, KIRPILDI);
  s = s.replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Yanıttan atılan kişisel alanlar (adın tamamı ya da içinde geçen parça) */
const KISISEL_TAM = /^(pin|pinkod|tel|tc|adres|address|iban|dogumtarihi)$/i;
const KISISEL_PARCA = /(ucret|ücret|maas|maaş|wage|salary|hourly|saatlik|telefon|phone|eposta|e_posta|email|tckn|kimlikno|iban)/i;

export function kisiselAlanMi(anahtar: string): boolean {
  return KISISEL_TAM.test(anahtar) || KISISEL_PARCA.test(anahtar);
}

/** Para alanı mı (anahtar adına göre); sayım, gün, oran alanları değil */
const PARA = /(tutar|ciro|nakit|kart|online|diger|indirim|deger|acilis|harcama|teslim|fark|fiyat|maliyet|gider|gelir|borc|bakiye|odenen|kayip|kaybi)/;
const PARA_KAR = /(^kar|[a-z]Kar)(i|ı)?$|[a-z]Toplam/;
const PARA_DEGIL = /(adet|sayi$|sayisi$|gun$|gunu$|yuzde|oran|marj|saat|kisi$|fis|kalem|satir|no$|sira$|limit)/i;

export function paraAlaniMi(anahtar: string): boolean {
  if (PARA_DEGIL.test(anahtar)) return false;
  // "zToplam", "brutKar"…: büyük harfle başlayan parça da sayılır; düz "toplam" (çoğu yerde sayı) sayılmaz
  return PARA.test(anahtar.toLowerCase()) || PARA_KAR.test(anahtar);
}

const yuzdeAlaniMi = (anahtar: string) => /yuzde$/i.test(anahtar);

/** Okunacak Türkçe para: "12.450,50 ₺" (küsuratsızsa "12.450 ₺"; bölünmez boşluk yerine düz boşluk) */
export function paraOkunur(v: number): string {
  return money(v).replace(/ /g, " ");
}

/** Okunacak yüzde: 12.3 → "%12,3" (değer zaten yüzde sayısıdır) */
export function yuzdeOkunur(v: number): string {
  return v < 0 ? `-%${num(-v, 1)}` : `%${num(v, 1)}`;
}

/**
 * Araç çıktısını ajana gidecek veriye çevirir: kişisel alanlar atılır, metinler temizlenir, para ve yüzde alanlarının
 * yanına `<alan>Okunur` eklenir. Derinlik ve dizi boyu sınırlı (fitOutput zaten boyu kısaltmıştır)
 */
export function sesVerisi(v: unknown, derinlik = 0): unknown {
  if (derinlik > 12) return null;
  if (typeof v === "string") return temizMetin(v);
  if (typeof v === "number" || typeof v === "boolean" || v === null) return v;
  if (Array.isArray(v)) return v.slice(0, 200).map((x) => sesVerisi(x, derinlik + 1));
  if (typeof v !== "object") return null;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (kisiselAlanMi(k)) continue;
    out[k] = sesVerisi(x, derinlik + 1);
    if (typeof x === "number" && Number.isFinite(x)) {
      if (yuzdeAlaniMi(k)) out[`${k}Okunur`] = yuzdeOkunur(x);
      else if (paraAlaniMi(k)) out[`${k}Okunur`] = paraOkunur(x);
    }
  }
  return out;
}

const adOf = (x: unknown, ...alanlar: string[]): string | null => {
  if (typeof x === "string") return x;
  if (!x || typeof x !== "object") return null;
  for (const a of alanlar) {
    const v = (x as Record<string, unknown>)[a];
    if (typeof v === "string") return v;
  }
  return null;
};

const adlar = (list: unknown, ...alanlar: string[]): string[] =>
  Array.isArray(list) ? list.map((x) => adOf(x, ...alanlar)).filter((x): x is string => !!x).slice(0, 8) : [];

/**
 * Belirsiz ad eşleşmesinin adayları (en çok 8): aracın kendi `adaylar`ı (tedarikçi), ürün aramasında birden çok
 * eşleşen (günlük satış), adı verilen malzemede birden çok satır (stok), aramada birden çok sonuç. Yoksa boş
 */
export function adaylarOf(arac: string, args: Record<string, unknown>, veri: Record<string, unknown>): string[] {
  if (Array.isArray(veri.adaylar)) return adlar(veri.adaylar, "ad", "urun", "malzeme");
  if (arac === "gunluk_satislar" && args.urun) {
    const urun = veri.urun as Record<string, unknown> | undefined;
    const list = adlar(urun?.eslesenler, "urun");
    return list.length > 1 ? list : [];
  }
  if (arac === "stok_tahmini" && args.malzeme) {
    const list = adlar(veri.malzemeler, "malzeme");
    return list.length > 1 ? list : [];
  }
  if (arac === "ara") {
    const list = adlar(veri.sonuclar, "ad");
    return list.length > 1 ? list : [];
  }
  return [];
}

/** İşlem geçmişindeki kısa okuma satırının dönemi: girdideki tarih alanlarından, yoksa "varsayılan dönem" */
export function donemOf(args: Record<string, unknown>): string {
  const s = (k: string) => (typeof args[k] === "string" || typeof args[k] === "number" ? String(args[k]) : null);
  const bas = s("baslangic");
  const bit = s("bitis");
  if (bas && bit && bas !== bit) return `${bas} – ${bit}`;
  if (bas) return bit ? bas : `${bas} →`;
  if (bit) return `→ ${bit}`;
  const tek = s("gun") ?? s("ay") ?? s("yil");
  if (tek) return args.hafta === true ? `${tek} haftası` : tek;
  return "varsayılan dönem";
}
