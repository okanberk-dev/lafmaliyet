import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { KURULUM_SIFRE_AMACI } from "@/lib/asilpos/eski-adlar";

/**
 * Veritabanında duran gizli değerler (Paraşüt belirteçleri ve panelden girilen client_secret, iki adımlı doğrulama
 * anahtarları, Web Push'un VAPID özel anahtarı, karaoke hatırlatması gidene kadar misafirin e-posta adresi, şube başına
 * ayarların gizli alanları, şubenin paket servis bağlantıları (Trendyol, Yemeksepeti, Getir), kasaya teslim edilene kadar ilk personelin PIN'leri) AES-256-GCM ile şifrelenir. Anahtar AUTH_SECRET'tan, kullanım amacına göre ayrı türetilir; AUTH_SECRET değişirse bu değerler
 * okunamaz (Paraşüt belirteci yeniden alınır, client_secret panelden yeniden girilir, iki adımlı doğrulama yeniden
 * kurulur, bildirim anahtarı yenilenir ve cihazlar bir sonraki açılışta yeniden abone olur; bekleyen karaoke
 * hatırlatmaları gönderilmeden düşer).
 */
export type SealPurpose = "parasut-token" | "parasut-connect" | "parasut-settings" | "totp" | "webpush" | "access-mail" | "backup" | "mcp-request" | "cashout-undo" | "cari-undo" | "settings-undo" | "karaoke-reminder" | "branch-settings" | "paket-servis" | "asilpos-ilk-personel" | typeof KURULUM_SIFRE_AMACI;

function key(purpose: SealPurpose): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET tanımlı değil");
  return createHash("sha256").update(`${purpose}:${secret}`).digest();
}

export function seal(plain: string, purpose: SealPurpose = "parasut-token"): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(purpose), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}

export function open(sealed: string, purpose: SealPurpose = "parasut-token"): string | null {
  try {
    const [iv, tag, data] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", key(purpose), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
