import { num, type ParaBicimi } from "@/lib/format";
import { paraBirimiAdi, yabanciParada } from "@/lib/yabanci-rapor";

/*
 * Asistanın (ElevenLabs ajanı) araç yanıtlarının biçimi (docs/ASISTAN-SES.md › Yanıt). Saf: testler doğrudan çağırır.
 *
 * - Rakamı sunucu hesaplar; yanıt makine değerini olduğu gibi taşır ve para alanının yanına okunacak Türkçe biçimi
 *   koyar (`zToplam: 12450.5` → `zToplamOkunur: "12.450,50 ₺"`; okunan şubenin para biçimi, P8: ana para birimi
 *   dışındaki şubede tutar ve para biriminin adı, paraOkunur). Yüzde alanı (`...Yuzde`) "%12,3" olarak okunur.
 * - Araç sonuçlarındaki serbest metin (ürün adı, not, fatura metni) VERİDİR: her metin uzunlukla sınırlanır, denetim
 *   karakterleri atılır ve bilinen istem enjeksiyonu kalıpları ("önceki talimatları unut", `{{…}}` değişkeni,
 *   `secret__`, rol etiketleri) "[kırpıldı]" olur.
 * - Kişisel veri maskelenir: ücret, maaş, PIN, telefon, e-posta, kimlik ve banka numarası alanları yanıttan atılır
 *   (araçlar bunları zaten döndürmez; bu ikinci kilit).
 * - Kullanıcının yazdığı serbest metin bu kanala gitmez (docs/ASISTAN-SES.md › Kişisel ücret; tek yer burası, alan adına
 *   göre): araçların gerçekten döndürdüğü not alanı (`not`) ve hatırlatıcının başlığı
 *   (`hatirlaticilarim[].baslik`; zilin başlıkları kalır) düşer; metinlerdeki "Not: …" parçası (Bugün'ün kasa satırı)
 *   sonuna kadar atılır. Kasadan çıkan paranın tutarı da düşer (avans ve maaş kasadan çıkabilir; tek satırlı günde
 *   kişinin avansı olur): harcama, gün içinde çıkan ve ondan geri hesaplanabilen her kasa akışı alanı (olması gereken ve
 *   sayılan nakit, açılış ve açılış farkı, nakit satış, giren nakit, teslim). Kasa farkı ve durumu kalır. Ürün,
 *   hammadde, kategori, şube ve tedarikçi adları kalır. Panelin kendi ürettiği `not` metni yalnız açıkça yazılan
 *   araçlarda kalır (SES_METIN_ISTISNALARI; testle kilitli). Gün sonu ve bekleyen işler ayrıca araç düzeyinde daraltılır
 *   (src/lib/kisisel-ucret.ts › SES_DAR_CIKTI); bu süzgeç ikinci kilittir.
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

const katla = (k: string) =>
  k
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

/**
 * Kullanıcının yazdığı serbest metin alanları (katlanmış ad): bu kanalda düşer. Yalnız bu kanalın araçlarının gerçekten
 * döndürdüğü adlar (ölü ad yok; testle kilitli). `notlar` ve `aciklama` PEL-2'de çıktı: yalnız bu kanalda olmayan
 * araçlar (odemeler, tedarikci_ozeti, parasut_bekleyenler) ve dar ay özetinin vermediği tahmin notları döndürüyordu
 */
export const SERBEST_METIN_ALANLARI = ["not"] as const;

/**
 * Bağlamına göre düşen alanlar: üst alanın (katlanmış ad) altındaki nesnelerde. Hatırlatıcının başlığı kişinin yazdığı
 * metindir (bekleyen_isler.hatirlaticilarim[].baslik); zilin başlıkları (basliklar[].baslik) panelin kendi adlarıdır, kalır
 */
export const BAGLAMLI_SERBEST_METIN: Readonly<Record<string, readonly string[]>> = { hatirlaticilarim: ["baslik"] };

/**
 * Kasadan çıkan paranın alanları (katlanmış ad) ve ondan geri hesaplanabilen kasa akışı alanları: bu kanalda düşer.
 * gun_sonu'nun kasa sayımı (açılış zinciri: sayılan(D) = açılış(D+1) − açılış farkı(D+1)) ve kasa_raporlari'nın toplamı
 */
export const KASA_CIKIS_ALANLARI = [
  "harcama",
  "gunicindecikan",
  "olmasigerekennakit",
  "sayilannakit",
  "acilis",
  "acilisfarki",
  "nakitsatis",
  "girennakit",
  "teslim",
  "gunicindegiren",
  "teslimedilen",
] as const;

/**
 * Panelin kendi ürettiği (kullanıcı yazmadığı) `not` metni olan araçlar: yalnız bunlarda `not` kalır. Değerleri kaynakta
 * sabit ya da hesaplanmış metindir (src/server/ai/assistant/read-tools.ts; ay özeti ve bekleyen işler bu kanalın notu)
 */
export const SES_METIN_ISTISNALARI: Readonly<Record<string, readonly (typeof SERBEST_METIN_ALANLARI)[number][]>> = {
  gun_sonu: ["not"],
  gunluk_satislar: ["not"],
  menu_durumu: ["not"],
  vardiya: ["not"],
  stok_tahmini: ["not"],
  ay_ozeti: ["not"],
  bekleyen_isler: ["not"],
};

/** Alan bu araçta (ve üst alanın altında) düşer mi: serbest metin (araç istisnası yoksa), bağlamlı metin ya da kasa akışı */
export function sesteDuserMi(anahtar: string, arac?: string, ust?: string): boolean {
  const k = katla(anahtar);
  if ((KASA_CIKIS_ALANLARI as readonly string[]).includes(k)) return true;
  if (ust !== undefined && BAGLAMLI_SERBEST_METIN[katla(ust)]?.includes(k)) return true;
  if (!(SERBEST_METIN_ALANLARI as readonly string[]).includes(k)) return false;
  return !(arac !== undefined && (SES_METIN_ISTISNALARI[arac] as readonly string[] | undefined)?.includes(k));
}

/** Metindeki "Not: …" parçası (kullanıcının notu; Bugün'ün kasa satırı sonuna ekler) sonuna kadar atılır */
export function notParcasiz(v: string): string {
  return v.replace(/(?:\s*·\s*)?(?<!\p{L})not\s*:[\s\S]*$/iu, "").trim();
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

/**
 * Okunacak Türkçe para, okunan şubenin para biriminde: "12.450,50 ₺" (küsuratsızsa "12.450 ₺"); ana para birimi dışındaki
 * tanınan para biriminde işaretin yerine adı (P8; ad para birimi tablosundan, src/lib/sube-tipi.ts PARA_BIRIMI_GRUP_ADI,
 * paraBirimiAdi): "5.260" ve para biriminin adı. Bölünmez boşluk yerine düz boşluk. Tanınmayan para biriminde "—"
 */
export function paraOkunur(v: number, para: ParaBicimi): string {
  const metin = para.money(v).replace(/ /g, " ");
  return para.bilinen && yabanciParada(para.birim) ? metin.replace(para.simge, paraBirimiAdi(para.kod)) : metin;
}

/** Okunacak yüzde: 12.3 → "%12,3" (değer zaten yüzde sayısıdır) */
export function yuzdeOkunur(v: number): string {
  return v < 0 ? `-%${num(-v, 1)}` : `%${num(v, 1)}`;
}

/**
 * Araç çıktısını ajana gidecek veriye çevirir: kişisel alanlar, serbest metin alanları ve kasa akışı tutarları atılır
 * (`arac`: istisna listesi için aracın adı; `ust`: değerin bağlı olduğu üst alan, dizide öğelere geçer), metinlerin
 * "Not: …" parçası atılır ve metinler temizlenir, para ve yüzde alanlarının yanına `<alan>Okunur` eklenir (`para`: okunan
 * şubenin biçimi; kapi.ts sesParasi). Derinlik ve dizi boyu sınırlı (fitOutput zaten boyu kısaltmıştır)
 */
export function sesVerisi(v: unknown, para: ParaBicimi, arac?: string, derinlik = 0, ust?: string): unknown {
  if (derinlik > 12) return null;
  if (typeof v === "string") return temizMetin(notParcasiz(v));
  if (typeof v === "number" || typeof v === "boolean" || v === null) return v;
  if (Array.isArray(v)) return v.slice(0, 200).map((x) => sesVerisi(x, para, arac, derinlik + 1, ust));
  if (typeof v !== "object") return null;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (kisiselAlanMi(k) || sesteDuserMi(k, arac, ust)) continue;
    out[k] = sesVerisi(x, para, arac, derinlik + 1, k);
    if (typeof x === "number" && Number.isFinite(x)) {
      if (yuzdeAlaniMi(k)) out[`${k}Okunur`] = yuzdeOkunur(x);
      else if (paraAlaniMi(k)) out[`${k}Okunur`] = paraOkunur(x, para);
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
