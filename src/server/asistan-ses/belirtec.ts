import { createHmac, randomBytes, timingSafeEqual, createHash } from "node:crypto";

import { z } from "zod";

import { ALL_BRANCHES } from "@/lib/branches";
import type { Role } from "@/lib/constants";

/*
 * Asistanın (ElevenLabs ajanı) oturum belirteci (docs/ASISTAN-SES.md › Oturum belirteci). Saf: "server-only" yok,
 * veritabanına dokunmaz; testler doğrudan çağırır. Kimlik ve rol istemcinin gönderdiği düz değişkenle DEĞİL, sunucunun
 * imzaladığı bu belirteçle taşınır (ajan onu `secret__oturum` değişkeninde tutar, yalnız araç başlığına koyar).
 *
 * Biçim: `<yük base64url>.<HMAC-SHA256 base64url>`; anahtar AGENT_SESSION_SECRET (AGENT_TOOL_SECRET'tan türetilmez).
 * Yük: sürüm, kullanıcı kimliği, rol, oturum sürümü (parola değişince eski belirteç düşer), şube kapsamı ("hepsi" ya da
 * şube kimlikleri), kanal (sesli / yazılı), bitiş (en çok 2 saat) ve rastgele nonce. İmza sabit sürede karşılaştırılır;
 * biçimsiz, imzası bozuk, başka anahtarla imzalı, süresi geçmiş ya da sürümü bilinmeyen belirteç null döner (nedeni
 * dışarı söylenmez). Belirteci üreten uç (/api/asistan-ses/oturum) PEL-2'de.
 */

/** Belirtecin biçim sürümü: yük değişirse artar, eskisi reddedilir */
export const BELIRTEC_SURUMU = 1;
/** Belirtecin ömrü: 2 saat */
export const BELIRTEC_OMRU_MS = 2 * 60 * 60 * 1000;
/** İmza anahtarının en kısa boyu (daha kısası tanımsız sayılır: özellik kapalı) */
export const ANAHTAR_EN_KISA = 32;
/** Belirtecin en uzun boyu (daha uzunu ayrıştırılmadan reddedilir) */
const BELIRTEC_EN_UZUN = 4096;

export type AsistanKanali = "sesli" | "yazili";

/** Şube kapsamı: bütün şubeler ya da şube kimlikleri */
export type OturumKapsami = typeof ALL_BRANCHES | string[];

export interface OturumYuku {
  /** Biçim sürümü */
  v: typeof BELIRTEC_SURUMU;
  /** Kullanıcı kimliği (users.id) */
  uid: number;
  rol: Role;
  /** Kullanıcının oturum sürümü (users.session_version) */
  sv: number;
  kapsam: OturumKapsami;
  kanal: AsistanKanali;
  /** Bitiş (ms, Unix) */
  exp: number;
  /** Rastgele değer (aynı saniyede verilen iki belirteç ayrı olsun) */
  n: string;
}

const yukSemasi = z
  .object({
    v: z.literal(BELIRTEC_SURUMU),
    uid: z.number().int().positive(),
    rol: z.enum(["admin", "manager", "staff"]),
    sv: z.number().int().min(0),
    kapsam: z.union([z.literal(ALL_BRANCHES), z.array(z.string().min(1).max(64)).min(1).max(50)]),
    kanal: z.enum(["sesli", "yazili"]),
    exp: z.number().int().positive(),
    n: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  })
  .strict();

const imza = (govde: string, anahtar: string) => createHmac("sha256", anahtar).update(`asistan-ses:${govde}`).digest("base64url");

/** İmza anahtarı kullanılabilir mi (tanımlı ve yeterince uzun) */
export function anahtarHazir(anahtar: string | undefined | null): anahtar is string {
  return typeof anahtar === "string" && anahtar.trim().length >= ANAHTAR_EN_KISA;
}

export interface BelirtecGirdisi {
  uid: number;
  rol: Role;
  sv: number;
  kapsam: OturumKapsami;
  kanal: AsistanKanali;
}

/** Yeni belirteç: bitiş `now + 2 saat`, rastgele nonce */
export function belirtecUret(girdi: BelirtecGirdisi, anahtar: string, now = Date.now()): string {
  if (!anahtarHazir(anahtar)) throw new Error("AGENT_SESSION_SECRET tanımsız ya da kısa");
  const yuk: OturumYuku = {
    v: BELIRTEC_SURUMU,
    uid: girdi.uid,
    rol: girdi.rol,
    sv: girdi.sv,
    // Sınırlı yöneticiye belirteç verilmez (oturum.ts › oturumIzni). Sonradan sınırlanan hesabın belirteci imzaca geçerli kalır:
    // her araç çağrısı onu kişiden reddeder (kapi.ts › sesKisisi). Kimlik listesi aynen imzalanır
    // yönetici-kapsamı: kapali sınırlı yöneticinin belirteci bu kanalda geçmez (kapi.ts › sesKisisi)
    kapsam: girdi.kapsam === ALL_BRANCHES ? ALL_BRANCHES : [...girdi.kapsam],
    kanal: girdi.kanal,
    exp: now + BELIRTEC_OMRU_MS,
    n: randomBytes(16).toString("base64url"),
  };
  const parsed = yukSemasi.safeParse(yuk);
  if (!parsed.success) throw new Error("Belirteç yükü geçersiz");
  const govde = Buffer.from(JSON.stringify(yuk), "utf8").toString("base64url");
  return `${govde}.${imza(govde, anahtar)}`;
}

/** Sabit süreli eşitlik: iki değerin özeti karşılaştırılır (boy farkı da sızmaz) */
export function sabitSureliEsit(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a, "utf8").digest();
  const hb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ha, hb);
}

/** Belirteci doğrular: geçerliyse yük, değilse null (biçimsiz, imza, süre, sürüm) */
export function belirtecDogrula(belirtec: unknown, anahtar: string | undefined | null, now = Date.now()): OturumYuku | null {
  if (!anahtarHazir(anahtar)) return null;
  if (typeof belirtec !== "string" || belirtec.length === 0 || belirtec.length > BELIRTEC_EN_UZUN) return null;
  const parcalar = belirtec.split(".");
  if (parcalar.length !== 2) return null;
  const [govde, verilen] = parcalar;
  if (!/^[A-Za-z0-9_-]+$/.test(govde) || !/^[A-Za-z0-9_-]{43}$/.test(verilen)) return null;
  const beklenen = Buffer.from(imza(govde, anahtar), "base64url");
  const gelen = Buffer.from(verilen, "base64url");
  if (gelen.length !== beklenen.length || !timingSafeEqual(gelen, beklenen)) return null;
  let ham: unknown;
  try {
    ham = JSON.parse(Buffer.from(govde, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const parsed = yukSemasi.safeParse(ham);
  if (!parsed.success) return null;
  const yuk = parsed.data as OturumYuku;
  // Bitiş geçmişse ya da ömürden uzun bir bitiş yazılmışsa (anahtar sızmadıkça olmaz; yine de) reddedilir
  if (yuk.exp <= now || yuk.exp > now + BELIRTEC_OMRU_MS) return null;
  return yuk;
}
