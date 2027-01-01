/**
 * İngilizce metnin sözlüğü ve koruyucuların listeleri (docs/DIL.md › Terimler). Yalnız testler ve betikler okur.
 *
 * İngilizce, İngiltere İngilizcesidir ("Till", "Bookings"); kesme işareti kıvrık (’). Resmî terim ekranda ilk geçişinde
 * Türkçesiyle yazılır ("VAT (KDV)"), sonra yalnız İngilizcesi.
 */

/** İngilizce metinde geçebilen Türkçe (Türkçe harfli ya da Türkçe harfsiz) resmî ad ve terimler */
export const KORUNAN_TERIMLER: readonly string[] = [
  "ÖKC", "GİB", "SGK", "KVKK", "KDV", "VKN", "TCKN", "BSMV", "Muhtasar", "stopaj", "tevkifat", "e-Fatura", "e-Arşiv", "e-İrsaliye", "Paraşüt", "cari",
  // Dilin kendi adı
  "Türkçe",
];

/** Çevrilmeyen marka, ürün ve biçim adları; tek başına görünür metin olabilir */
export const MARKALAR: readonly string[] = [
  "AsilPOS", "Asil", "Paraşüt", "Trendyol", "Yemeksepeti", "Getir", "Pavo", "Sodexo", "Multinet", "Ticket", "Edenred", "eTIMS", "KRA", "Claude", "PDF",
  "CSV", "QR", "WhatsApp", "iPhone", "iPad", "Safari", "Chrome", "Android", "Windows", "POS", "Türkçe", "English", "TR", "EN", "USB", "HEIC", "JPG", "PNG", "Enter", "Esc", "Ctrl", "K",
  "KB", "MB", "sha256", "KES", "USD", "Google", "Authenticator", "Garanti", "BBVA", "Gafdigi", "Tuzla", "Marina", "Affogato", "laffogato", "laffogato.net", "net", "Bluetooth", "Edge", "Opera", "Firefox",
];

/**
 * Türkçede de İngilizcede de sözcük olan ya da marka, birim, örnek adı olan harf dizileri: `TURKCE_ASCII`'ye girmez
 * (`npx tsx scripts/turkce-ascii.ts` yeni eklenen sözcükleri yazar; İngilizcesi de olan buraya taşınır)
 */
export const INGILIZCEDE_DE_VAR: readonly string[] = `
ad affogato alarm an anthropic art attributes authenticator bar barista batch beko can caps card checklist code connect cron cup dark dashboard demo
disk drive eats fa false fire go google haccp happy hello her hex home hour http https iban in influencer inspector instagram internet jobs karaoke
kenya kg kilo kilogram latin latte localhost lock log mac mar market may metre metropol microsoft migros mm mode model neon net netplwiz no normal not
null ok online openssl panel param part password pay per pesa pin plan platform pluxee port post production program rand redis ref resend role salon salt
say story time run settings logs lira
self set setcard shift shot site size sku slip spanish tablet tailscale tan ten terminal test tip token transfer true uber update upstash vercel web
agents webhook webhooks xls xlsx
add create domain domains franchise key keys verified espresso gr photos spam form ml model resend deployments environment redeploy sensitive variables
blob haiku cost delivered double food ideal kr limited only orders ping pot report solo top change configuration storage
admin products refresh gram litre
`
  .split(/\s+/)
  .filter(Boolean);

const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const KORUNAN = new Set([...KORUNAN_TERIMLER, ...MARKALAR].map((t) => t.toLowerCase()));

/** Dosya ve ortam değişkeni adı (AsilPOS-Kur.cmd, LADMIN_ANA_ADMIN): iki dilde aynı yazılır, sözcük sayılmaz */
const TEKNIK_AD = /AsilPOS-Kur\b|[\w-]+\.(?:cmd|exe|ps1|csv|xlsx|pdf)\b|\b[A-Z0-9]+(?:_[A-Z0-9]+)+\b/g;

/** Yazarkasanın (ÖKC) fişindeki satır başlıkları: kişi kâğıtta aynısını arar, İngilizce metinde de olduğu gibi yazılır */
const FIS_YAZISI = /\b(?:NET SATIŞ \/ TOPLAM|KÜMÜLATİF|MÜŞTERİ FİŞ ADEDİ|VERGİ DÖKÜMÜ)/g;

/** Ürünün adı, kasanın kendi İngilizcesinde de böyle (kasa deposu shared/dil/en.ts); tek başına "Uzaktan" Türkçe sayılır */
const URUN_ADI = /\bAsilPOS (?:Uzaktan|Merkez)\b/g;

/** Şirket türünün resmî adı, İngilizcesinin yanında parantezle: "Limited company (limited şirket)" */
const SIRKET_TURU = /\((?:şahıs şirketi|limited şirket|anonim şirket)\)/g;

/** Metnin sözcükleri (`{yer}`ler hariç): harf dizileri; kısa çizgili resmî ad ("e-Arşiv") tek sözcük, kesme ve sonrası düşer */
export const sozcukler = (metin: string): string[] => (metin.replace(TEKNIK_AD, " ").replace(FIS_YAZISI, " ").replace(SIRKET_TURU, " ").replace(/\{\p{L}\w*\}/gu, " ").match(/[eE]-\p{L}+|\p{L}+(?:['’]\p{L}+)?/gu) ?? []).map((s) => s.replace(/['’].*/, ""));

/** İngilizce metinde kalmış Türkçe sözcükler: Türkçe harfli ya da listedeki harfsiz Türkçe sözcük; korunan ad sayılmaz */
export function turkceKalanlar(metin: string, turkceAscii: ReadonlySet<string>): string[] {
  return [...new Set(sozcukler(metin.replace(URUN_ADI, " ")))].filter((s) => {
    const k = s.toLowerCase();
    if (KORUNAN.has(k)) return false;
    return TURKCE_HARF.test(s) || turkceAscii.has(k);
  });
}
