// Şubenin AsilPOS'taki etiketi. Saf (tests/uzaktan-anahtari.test.ts, tests/kasa-guncelleme.test.ts); tarayıcıya giden
// ekranlar da kullanır, bu yüzden ortam değişkeni okuyan modülden ayrı durur.

const TR_ASCII: Record<string, string> = { ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U" };

/**
 * Şubenin ortam değişkenindeki adı: büyük harf, yalnız harf ve rakam ("mağaza-2" → "MAGAZA2"). Uzaktan ve kasayla aynı
 * kural (kasa deposu shared/baglanti.ts subeEtiketi). "ONCEKI" şube adı olamaz (ortak anahtarın önceki değeri)
 */
export function subeEtiketi(branchId: string): string | null {
  const s = branchId
    .trim()
    .replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => TR_ASCII[c] ?? c)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return /^[A-Z0-9]{1,32}$/.test(s) && s !== "ONCEKI" ? s : null;
}

/**
 * Merkez'deki şube kodunun boyu: kasa kendini etiketinin ilk 12 karakteriyle tanıtır (kasa deposu server/sync/merkez.ts
 * `kayitSube`, shared/baglanti.ts `subeKoduMu`)
 */
const MERKEZ_KODU_BOYU = 12;

/** Merkez'deki şube kodu ("MAGAZANAIROB") bu şubenin mi: etiketlerin ilk 12 karakteri aynıysa; "TZL" gibi kısaltma sayılmaz */
export function merkezKoduMu(kod: string, branchId: string): boolean {
  const k = subeEtiketi(kod)?.slice(0, MERKEZ_KODU_BOYU);
  return !!k && k === subeEtiketi(branchId)?.slice(0, MERKEZ_KODU_BOYU);
}
