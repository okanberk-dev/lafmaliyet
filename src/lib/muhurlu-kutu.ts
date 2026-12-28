import { createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, type KeyObject } from "node:crypto";

/**
 * Mühürlü kutu, sürüm 1: bir metni yalnız alıcısının açabileceği biçimde yazar. Veritabanı taşınırken adresler
 * (parolalarıyla) panel ile taşıma görevi arasında böyle gider: aradaki günlükte, ayar ekranında ve taşımayı yürüten
 * kişide yalnız kutu görünür (docs/planlar/coolify-tasima.md). Görev kendi kopyasını taşır (scripts/tasima/gorev.mjs, tek
 * dosya, bağımlılıksız); iki kopyanın birbirini okuduğunu tests/muhurlu-kutu.test.ts sınar. Biçim değişirse sürüm de değişir.
 *
 * - Açık anahtar: `acik1.<base64url, 32 bayt>` (X25519).
 * - Kutu: `v1.<base64url: gecici açık anahtar 32 | nonce 12 | etiket 16 | şifreli metin>`.
 * - Anahtar: HKDF-SHA256(X25519(gecici özel, alıcı açık), tuz = gecici açık | alıcı açık, bilgi = "asil-panel/tasima/v1/" + amaç).
 * - Şifre: AES-256-GCM; amaç ek veri olarak da girer. Bir amaç için mühürlenen kutu ötekinin yerine açılmaz.
 *
 * Kutu metni gizler ve bozulduğunu anlar; kimin mühürlediğini söylemez (açık anahtarı bilen herkes mühürleyebilir). Bu yüzden
 * açılan adres kullanılmadan önce ayrıca denetlenir (src/server/db/adres.ts; derlemede taşımanın bitiş işareti).
 *
 * Yalnız sunucuda ve betiklerde (node:crypto). "server-only" yazılmaz: derleme betiği ve taşıma testleri Next'in dışında çalışır.
 */

/** Kutunun ne taşıdığı: Neon'un adresi (panel → görev), yeni sunucunun adresi (görev → panel) */
export const MUHUR_AMACLARI = ["eski-adres", "yeni-adres"] as const;
export type MuhurAmaci = (typeof MUHUR_AMACLARI)[number];

/** Mühür ya da anahtar anlaşılmadı. İletisi kutuyu, metni ve anahtarı hiçbir zaman taşımaz */
export class MuhurHatasi extends Error {
  constructor(ileti: string) {
    super(ileti);
    this.name = "MuhurHatasi";
  }
}

/** `ozel` anahtar nesnesidir: günlüğe yazılsa ya da JSON'a dökülse içeriği görünmez */
export interface AnahtarCifti {
  acik: string;
  ozel: KeyObject;
}

const ACIK_ON_EKI = "acik1.";
const KUTU_ON_EKI = "v1.";
const BILGI = "asil-panel/tasima/v1/";
const ANAHTAR_BOYU = 32;
const NONCE_BOYU = 12;
const ETIKET_BOYU = 16;
const BASLIK_BOYU = ANAHTAR_BOYU + NONCE_BOYU + ETIKET_BOYU;
/** Panelin oturum anahtarıyla aynı alt sınır (src/server/auth/session.ts) */
const EN_KISA_GIZLI = 32;

/** Ham 32 baytlık X25519 anahtarının DER sarmalı (RFC 8410): Node ham anahtarı doğrudan okumaz */
const OZEL_SARMAL = Buffer.from("302e020100300506032b656e04220420", "hex");
const ACIK_SARMAL = Buffer.from("302a300506032b656e032100", "hex");

const hamAcik = (anahtar: KeyObject): Buffer => anahtar.export({ format: "der", type: "spki" }).subarray(ACIK_SARMAL.length);

/** Katı base64url: Node'un çözücüsü yabancı karakteri sessizce atlar, bozuk metin geçerliymiş gibi çözülürdü */
function base64urlCoz(metin: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(metin)) return null;
  const baytlar = Buffer.from(metin, "base64url");
  return baytlar.toString("base64url") === metin ? baytlar : null;
}

function acikAnahtarNesnesi(metin: string): KeyObject {
  const temiz = metin.trim();
  const ham = temiz.startsWith(ACIK_ON_EKI) ? base64urlCoz(temiz.slice(ACIK_ON_EKI.length)) : null;
  if (!ham || ham.length !== ANAHTAR_BOYU) throw new MuhurHatasi("Açık anahtar anlaşılmadı: \"acik1.\" ile başlayan 49 karakter olmalı");
  return createPublicKey({ key: Buffer.concat([ACIK_SARMAL, ham]), format: "der", type: "spki" });
}

function amacDenetle(amac: MuhurAmaci): void {
  if (!MUHUR_AMACLARI.includes(amac)) throw new MuhurHatasi("Mühür amacı bilinmiyor");
}

function kutuAnahtari(ozel: KeyObject, acik: KeyObject, geciciAcik: Buffer, aliciAcik: Buffer, amac: MuhurAmaci): Buffer {
  let ortak: Buffer;
  try {
    // OpenSSL sonucu sıfır olan (etkisiz) açık anahtarı burada reddeder
    ortak = diffieHellman({ privateKey: ozel, publicKey: acik });
  } catch {
    throw new MuhurHatasi("Açık anahtar kullanılamıyor");
  }
  return Buffer.from(hkdfSync("sha256", ortak, Buffer.concat([geciciAcik, aliciAcik]), BILGI + amac, 32));
}

/** Özel anahtarın karşılığı olan açık anahtarın metni */
export function acikAnahtar(ozel: KeyObject): string {
  return ACIK_ON_EKI + hamAcik(createPublicKey(ozel)).toString("base64url");
}

/** Yeni bir anahtar çifti */
export function anahtarCifti(): AnahtarCifti {
  const { privateKey } = generateKeyPairSync("x25519");
  return { ozel: privateKey, acik: acikAnahtar(privateKey) };
}

/** Metni alıcının açık anahtarına mühürler; yalnız özel anahtarın sahibi açar (mühürleyen de açamaz) */
export function muhurle(acik: string, amac: MuhurAmaci, metin: string): string {
  amacDenetle(amac);
  if (!metin) throw new MuhurHatasi("Boş metin mühürlenmez");
  const alici = acikAnahtarNesnesi(acik);
  const gecici = generateKeyPairSync("x25519");
  const geciciAcik = hamAcik(gecici.publicKey);
  const nonce = randomBytes(NONCE_BOYU);
  const sifre = createCipheriv("aes-256-gcm", kutuAnahtari(gecici.privateKey, alici, geciciAcik, hamAcik(alici), amac), nonce);
  sifre.setAAD(Buffer.from(amac, "utf8"));
  const govde = Buffer.concat([sifre.update(metin, "utf8"), sifre.final()]);
  return KUTU_ON_EKI + Buffer.concat([geciciAcik, nonce, sifre.getAuthTag(), govde]).toString("base64url");
}

/** Kutuyu açar. Açılmazsa `MuhurHatasi`; boş ya da yarım metin hiçbir zaman dönmez */
export function muhruAc(ozel: KeyObject, amac: MuhurAmaci, kutu: string): string {
  amacDenetle(amac);
  const temiz = kutu.trim();
  const baytlar = temiz.startsWith(KUTU_ON_EKI) ? base64urlCoz(temiz.slice(KUTU_ON_EKI.length)) : null;
  if (!baytlar || baytlar.length <= BASLIK_BOYU) throw new MuhurHatasi("Mühürlü kutu anlaşılmadı: \"v1.\" ile başlamalı ve eksiksiz olmalı");
  const geciciAcik = baytlar.subarray(0, ANAHTAR_BOYU);
  const nonce = baytlar.subarray(ANAHTAR_BOYU, ANAHTAR_BOYU + NONCE_BOYU);
  const etiket = baytlar.subarray(ANAHTAR_BOYU + NONCE_BOYU, BASLIK_BOYU);
  const gonderen = acikAnahtarNesnesi(ACIK_ON_EKI + geciciAcik.toString("base64url"));
  const anahtar = kutuAnahtari(ozel, gonderen, geciciAcik, hamAcik(createPublicKey(ozel)), amac);
  try {
    const cozucu = createDecipheriv("aes-256-gcm", anahtar, nonce, { authTagLength: ETIKET_BOYU });
    cozucu.setAAD(Buffer.from(amac, "utf8"));
    cozucu.setAuthTag(etiket);
    return Buffer.concat([cozucu.update(baytlar.subarray(BASLIK_BOYU)), cozucu.final()]).toString("utf8");
  } catch {
    // Nedeni ayırt edilmez (başka anahtar, başka amaç, bozuk metin): GCM üçünde de aynı şeyi söyler
    throw new MuhurHatasi("Mühür açılmadı: kutu başka bir anahtara ya da amaca mühürlenmiş ya da kopyalanırken bozulmuş");
  }
}

/**
 * Panelin anahtar çifti: AUTH_SECRET'tan türer, ayrı bir sır saklanmaz. AUTH_SECRET değişirse anahtar da değişir ve eski
 * kutular açılmaz. 32 karakterden kısa gizliyle ve geliştirmenin herkesin bildiği yedek anahtarıyla türetilmez: o anahtara
 * mühürlenen adresi herkes açabilirdi.
 */
export function panelAnahtari(authSecret: string | undefined): AnahtarCifti {
  if (!authSecret || authSecret.length < EN_KISA_GIZLI) throw new MuhurHatasi("Panelin anahtarı türetilemedi: AUTH_SECRET tanımlı değil ya da 32 karakterden kısa");
  const ham = Buffer.from(hkdfSync("sha256", Buffer.from(authSecret, "utf8"), Buffer.alloc(0), `${BILGI}panel-anahtari`, ANAHTAR_BOYU));
  const ozel = createPrivateKey({ key: Buffer.concat([OZEL_SARMAL, ham]), format: "der", type: "pkcs8" });
  return { ozel, acik: acikAnahtar(ozel) };
}
