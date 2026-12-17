import "server-only";

import { scrypt as scryptCb, timingSafeEqual } from "node:crypto";

import { generateRecoveryCodes, normalizeRecoveryCode } from "./totp";

/*
 * Asıl yöneticinin parola kurtarma kodları (docs/DEPLOY.md › Asıl yönetici kilitlenirse; docs/ROLLER.md › Asıl yönetici).
 * Veritabanına dokunmayan yardımcılar (yalnız sunucuda; tests/parola-kurtarma.test.ts server-only'yi taklit eder). Biçim iki adımlının
 * kurtarma kodlarıyla aynı ("k7m2p-9xq4t", karışan harfler yok) ama özet AYRI tuzla ve AYRI önekle saklanır
 * (`users.password_recovery_codes`): iki adımlının kurtarma kodu parola kodunun yerine, parola kodu iki adımlının
 * kurtarma kodunun yerine geçmez. AUTH_SECRET'a bağlı değildir: anahtar değişse de kodlar geçer.
 */

export const PAROLA_KODU_SAYISI = 8;
/** Saklanan özetin öneki (iki adımlınınki "v2$"): başka biçimde bir değer hiçbir kodla eşleşmez */
export const PAROLA_KODU_ONEKI = "pk1$";

/** Sekiz yeni kod (bir kez gösterilir; yenilenince eskiler geçersiz) */
export function parolaKodlariUret(count = PAROLA_KODU_SAYISI): string[] {
  return generateRecoveryCodes(count);
}

/** Kodun saklanan özeti: kişiye özel tuzlu scrypt (iki adımlının `laf-recovery:` tuzundan ayrı) */
export async function parolaKoduOzeti(userId: number, code: string): Promise<string> {
  const key = await new Promise<Buffer>((resolve, reject) =>
    scryptCb(normalizeRecoveryCode(code), `laf-parola-kurtarma:${userId}`, 32, { N: 16384, r: 8, p: 1 }, (err, k) => (err ? reject(err) : resolve(k))),
  );
  return `${PAROLA_KODU_ONEKI}${key.toString("hex")}`;
}

/** Saklanan liste (jsonb): yalnız öneki tutan metinler sayılır */
export function parolaKoduListesi(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((h): h is string => typeof h === "string" && h.startsWith(PAROLA_KODU_ONEKI)) : [];
}

/**
 * Kod listede varsa listenin o kod çıkarılmış hâlini döndürür (tek kullanımlık), yoksa null. Biçimi tutmayan kod da
 * özetlenir (yanıt süresi kodun biçiminden okunmasın) ve bütün liste sonuna kadar sabit süreyle karşılaştırılır.
 */
export async function parolaKodunuDus(userId: number, hashes: readonly string[], code: string): Promise<string[] | null> {
  const ozet = await parolaKoduOzeti(userId, code);
  const bicim = normalizeRecoveryCode(code).length === 10;
  let found = -1;
  hashes.forEach((h, i) => {
    if (esit(h, ozet) && found < 0) found = i;
  });
  if (!bicim || found < 0) return null;
  return [...hashes.slice(0, found), ...hashes.slice(found + 1)];
}

function esit(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Kurtarma denemesinin TEK ret metni: hesap yok, asıl yöneticinin değil, pasif, kod yok ya da yanlış, iki adımlı kod
 * eksik ya da yanlış… hepsinde aynı söz ve aynı süre (neyin yanlış olduğu, hesabın var olup olmadığı sızmaz)
 */
export const KURTARMA_RET =
  "Parola yenilenemedi. E-postayı ve parola kurtarma kodunu denetleyin; iki adımlı doğrulamanız açıksa uygulamadaki kodu (ya da iki adımlı kurtarma kodunu) da girin.";
