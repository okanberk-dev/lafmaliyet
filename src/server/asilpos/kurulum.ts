import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";

import { accessLink, formatExpiry } from "@/app/panel/kullanicilar/access";
import type { BaglantiKimlik } from "@/lib/asilpos/baglanti-kimlik";
import { KURULUM_SIFRE_AMACI } from "@/lib/asilpos/eski-adlar";
import { kasaProfili, type KasaProfili, type ProfilSubesi } from "@/lib/asilpos/profil";
import { isBranchAccount, kurulumBaglantilari, kurulumDurumu, kurulumLink, KURULUM_GUN, type KurulumDurumu } from "@/lib/asilpos/kurulum";
import { kurulumMail } from "@/lib/asilpos/kurulum-mail";
import { uzaktanDurumu, type UzaktanSubesi } from "@/lib/asilpos/uzaktan-anahtari";
import { siteBagli } from "@/lib/branch-features";
import { subeDili, type Dil } from "@/lib/dil";
import { epostaMarkasi, markaliGonderen } from "@/lib/eposta-marka";
import { subeIslemHata } from "@/lib/sube-islem-hata-metin";
import { appUrl } from "@/server/auth/tokens";
import { KASA_PROFILI_SUTUNLARI } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { open, seal } from "@/server/secret-box";
import { adresDilleri } from "@/server/notify/recipients";
import { isEmailConfigured, resolveFrom, sendEmail } from "@/server/notify/resend";
import { loadNotifySettings } from "@/server/notify/settings";
import { ensurePosKey, forgetPosKeys } from "@/server/asilpos/branch";
import { personelForKasa, type KasaPersoneli } from "@/server/asilpos/ilk-personel";
import { buKasaMi, zatenKuruluMesaji } from "@/lib/asilpos/kasa-acilis";
import { loadKasaDurumu, readKasaKaydi, writeKasaKaydi } from "@/server/asilpos/kasa-durumu";
import { kasaKimligi } from "@/server/asilpos/kimlik";
import { baglantiMenu } from "@/server/asilpos/menu";
import type { MenuKaynagi } from "@/lib/menu/pos-menu";

// Şube kurulumu (docs/ASILPOS.md › Şube kurulumu): kodu üretir, e-postayla gönderir, şube hesabına gösterir ve kasa
// verince (POST /api/asilpos/kurulum) şubeyi ve bağlantı bilgilerini döner. Kurallar saf dosyada (src/lib/asilpos/kurulum.ts).

const hashOf = (raw: string) => createHash("sha256").update(raw).digest("hex");

export interface KurulumView {
  id: number;
  branchId: string;
  email: string;
  durum: KurulumDurumu;
  /** Bağlantı (yalnız bekliyorken; kullanılan ya da süresi dolan bağlantı gösterilmez) */
  link: string | null;
  expiresAt: string;
  usedAt: string | null;
  downloads: number;
  createdAt: string;
}

/**
 * Şubeye yeni kurulum kodu: bekleyen eski kodlar iptal olur (tek geçerli bağlantı). Ham kod döner (e-posta ve ekran);
 * veritabanında özeti ve mühürlü kopyası durur. Şubenin kullanılabilen AsilPOS anahtarı yoksa aynı işlemde üretilip şubenin
 * ayarına saklanır (çok şube: her kasanın kendi anahtarı; kasa kodu verince yalnız bunu alır)
 */
export async function issueInstallCode(db: DB, o: { branchId: string; email: string; by: number | null }, now = new Date()): Promise<{ raw: string; expiresAt: Date; link: string }> {
  const raw = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + KURULUM_GUN * 86_400_000);
  await db.transaction(async (tx) => {
    await tx
      .update(s.asilposInstalls)
      .set({ revokedAt: now })
      .where(and(eq(s.asilposInstalls.branchId, o.branchId), isNull(s.asilposInstalls.usedAt), isNull(s.asilposInstalls.revokedAt)));
    await tx.insert(s.asilposInstalls).values({ branchId: o.branchId, email: o.email, tokenHash: hashOf(raw), tokenSealed: seal(raw, KURULUM_SIFRE_AMACI), expiresAt, createdBy: o.by, createdAt: now });
    await ensurePosKey(tx, o.branchId, "kurulum kodu"); // dil-sabit: kayıtta anahtarı üreten
  });
  forgetPosKeys();
  return { raw, expiresAt, link: kurulumLink(appUrl(), raw) };
}

/**
 * Şubenin bekleyen kurulum kodlarını iptal eder (şube kapatıldı; asıl yönetici, 28 Kasım 2026): bağlantı indirmez,
 * kasa kodu veremez. Kullanılmış kodlar olduğu gibi kalır (kurulu kasa çalışmaya devam eder; anahtar değişmez). Döner:
 * iptal edilen kod sayısı. Eylemin işleminin içinden çağrılır
 */
export async function revokePendingInstalls(tx: Pick<DB, "update">, branchId: string, now = new Date()): Promise<number> {
  const rows = await tx
    .update(s.asilposInstalls)
    .set({ revokedAt: now })
    .where(and(eq(s.asilposInstalls.branchId, branchId), isNull(s.asilposInstalls.usedAt), isNull(s.asilposInstalls.revokedAt)))
    .returning({ id: s.asilposInstalls.id });
  return rows.length;
}

/**
 * Kurulum e-postası: indirme bağlantısı ve (varsa) şube hesabının davet bağlantısı (`davet.dil`: hesabın dili). E-posta kurulu değilse gönderilmez.
 * `sube` (ülkesi ve iş türüyle): mağaza ve yurt dışı şubesinde e-posta L'Affogato markası taşımaz (src/lib/eposta-marka.ts)
 * ve şubenin Uzaktan anahtarı beklenirken uzaktan yönetimi vaat etmez
 */
export async function sendInstallMail(o: { to: string; branchName: string; sube: UzaktanSubesi & { locale?: string | null }; link: string; expiresAt: Date; davet: { raw: string; dil?: Dil } | null; db?: DB }): Promise<{ ok: boolean; error?: string }> {
  if (!isEmailConfigured()) return { ok: false, error: subeIslemHata.tr.kasa.epostaKurulmamis };
  const base = appUrl();
  const marka = epostaMarkasi(o.sube);
  // Alıcının dili: hesabının dili, hesapsız adreste şubenin dili (docs/BILDIRIMLER.md › Alıcının dili)
  const dil = (await adresDilleri(o.db ?? getDb(), [o.to], subeDili(o.sube.locale)))(o.to);
  const mail = kurulumMail({ branchName: o.branchName, downloadUrl: o.link, inviteUrl: o.davet ? accessLink(base, o.davet.raw, o.davet.dil) : null, loginUrl: `${base}/giris`, until: formatExpiry(o.expiresAt.toISOString(), dil), marka, uzaktanBekliyor: uzaktanDurumu(o.sube).durum === "bekliyor", dil });
  const notify = await loadNotifySettings();
  const res = await sendEmail({ from: markaliGonderen(resolveFrom(notify.from), marka), to: [o.to], subject: mail.subject, html: mail.html, text: mail.text });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

/** Şubenin kurulum bağlantıları (en yenisi önce); bağlantı yalnız bekleyende */
export async function listInstalls(db: DB, branchId: string, now = new Date()): Promise<KurulumView[]> {
  const rows = await db.select().from(s.asilposInstalls).where(eq(s.asilposInstalls.branchId, branchId)).orderBy(desc(s.asilposInstalls.createdAt)).limit(10);
  const base = appUrl();
  return rows.map((r) => {
    const durum = kurulumDurumu(r, now);
    const raw = durum === "bekliyor" ? open(r.tokenSealed, KURULUM_SIFRE_AMACI) : null;
    return {
      id: r.id,
      branchId: r.branchId,
      email: r.email,
      durum,
      link: raw ? kurulumLink(base, raw) : null,
      expiresAt: r.expiresAt.toISOString(),
      usedAt: r.usedAt?.toISOString() ?? null,
      downloads: r.downloads,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

/**
 * Hesabım'daki AsilPOS kurulumu kartı: şubenin son bağlantısı, yalnız şubenin kendi hesabına (`isBranchAccount`); öbür
 * herkese null. Bağlantıdaki ham kod (kasanın anahtarını verir) yalnız bu denetimden sonra sayfaya gider
 */
export async function installForAccount(db: DB, user: { role: string; email: string; branchId?: string | null }, now = new Date()): Promise<KurulumView | null> {
  // yönetici-kapsamı: muaf kart yalnız şubenin kendi personel hesabında
  if (user.role !== "staff" || !user.branchId) return null;
  const [last] = await listInstalls(db, user.branchId, now);
  return last && isBranchAccount(user, last) ? last : null;
}

/**
 * Şubenin kendi Uzaktan anahtarı bekleniyor mu (mağaza, yurt dışı; src/lib/asilpos/uzaktan-anahtari.ts): Hesabım'daki
 * kurulum kartı. Kafede ve panel Uzaktan'ı hiç dağıtmıyorken false
 */
export async function uzaktanAnahtariBekliyor(db: DB, branchId: string): Promise<boolean> {
  const [b] = await db.select({ id: s.branches.id, country: s.branches.country, businessType: s.branches.businessType }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
  return b ? uzaktanDurumu(b).durum === "bekliyor" : false;
}

/** İndirme: kod geçerliyse şube (sayaç artar); değilse null */
export async function installForDownload(raw: string, db: DB = getDb(), now = new Date()) {
  const [row] = await db
    .update(s.asilposInstalls)
    .set({ downloads: sql`${s.asilposInstalls.downloads} + 1` })
    .where(and(eq(s.asilposInstalls.tokenHash, hashOf(raw)), isNull(s.asilposInstalls.usedAt), isNull(s.asilposInstalls.revokedAt), gt(s.asilposInstalls.expiresAt, now)))
    .returning({ branchId: s.asilposInstalls.branchId });
  return row ?? null;
}

/** Kasa kendi cümlesini ekler ("…. Asil yönetim paneli › Şubeler'den …"): sondaki nokta atılır */
const kuruluHatasi = (ad: string) => zatenKuruluMesaji(ad).replace(/\.$/, "");

export type RedeemResult =
  | { status: 200; body: { ok: true; sube: { id: string; ad: string }; baglanti: Record<string, string>; personel?: KasaPersoneli; kimlik?: BaglantiKimlik; profil?: KasaProfili } & KurulumKipi }
  | { status: 404 | 410; body: { ok: false; error: string } }
  /**
   * Şubede kurulu kasa var (Kasa açılışının kuralı; G2): kod tüketilmez, anahtar verilmez. 410: kasa 404 ve 410'u kalıcı
   * sayar, nedeni ekranda gösterip yeniden denemez (409'u "anlaşılmadı" diye yeniden denerdi); bilgisayar değişikliği
   * "Kasayı serbest bırak" ister ve o bekleyen kodları iptal eder
   */
  | { status: 410; body: { ok: false; error: string; kod: "zaten_kurulu" } };

/** Kapalı şubenin kodu (kasaya 410, "geçersiz / süresi geçmiş kod"la aynı biçim; kasa 404 ve 410'u kalıcı sayar) */
export const KURULUM_SUBE_KAPALI = "Şube kapatıldı; bu kurulum bağlantısı geçersiz"; // dil-sabit: kasaya giden söz

/**
 * Kasa kodu verir: kod bir kez geçer (koşullu güncelleme; aynı anda iki kasa veremez). Yanıt: şube (kimlik, ad) ve
 * bağlantılar (lafmaliyet adresi ve şubenin kendi anahtarı; ortamda tanımlıysa AsilPOS Uzaktan ve site; mağaza ve yurt
 * dışı şubesinde Uzaktan yalnız şubenin kendi anahtarıyla, yoksa hiç). Başka şubenin
 * anahtarı hiçbir zaman verilmez (çok şube): şubenin anahtarı yoksa (kod göç öncesi üretildi) burada üretilir. 404 kod
 * yok, 410 kullanılmış, iptal, süresi dolmuş ya da şubesi kapalı (asıl yönetici, 28 Kasım 2026: şube kapatılınca bekleyen
 * kodları iptal olur, kapalı şubenin kodu hiçbir koşulda geçmez). Yanıtın yolu, biçimi ve durum kodları değişmedi.
 *
 * Kasa açılışı (docs/ASILPOS.md › Kasa açılışı): başarıda şubenin kasa kaydı yazılır (`yol: "kod"`; yeni kasa isteğe bağlı
 * `kimlik` ve `surum` gönderirse onlarla, eski kasa için de yazılır). Yeni kasa `acikAnahtar` gönderirse ve şubenin ilk
 * personeli ayarlıysa yanıta ek alan `personel` girer (PIN'ler kasanın açık anahtarıyla şifreli); göndermeyen eski
 * kasanın yanıtı bugünküyle birebir aynı.
 *
 * DS-1 (yalnız ekleme; docs/ASILPOS.md › Şube kurulumu): yanıtın üst düzeyinde `site` (şube siteye bağlı mı, siteBagli)
 * ve `kip` (şubenin menü kaynağı: `site`, `karma`, `panel`; okunamazsa alan yok). Bugünkü kasa yanıttan yalnız `ok`,
 * `sube`, `baglanti` ve `personel`'i okur, yeni alanları yok sayar; `baglanti` beyaz listesine (kasanın ayarlar dosyası)
 * girmez. Kasa payı DS-2'de: sitesiz kurulumda menüsüz tohum ve `panel` kipi
 */
export async function redeemInstallCode(
  raw: string,
  db: DB = getDb(),
  now = new Date(),
  kasa: { kimlik: string | null; surum: string | null; acikAnahtar: string | null } = { kimlik: null, surum: null, acikAnahtar: null },
): Promise<RedeemResult> {
  const hash = hashOf(raw);
  // Kasa kurulmadan ÖNCE verilmiş kod, kurulumdan sonra başka kasaya anahtar vermez (G2): kasa kasa açılışıyla bağlandıysa
  // e-postada ya da şube hesabında kalan kodla koda erişen kişi çalışan kasanın anahtarını alıp kaydı kendi kimliğiyle
  // değiştirirdi. Kurulumdan SONRA verilen kod yöneticinin bilerek gönderdiği yerine geçirmedir ("Yeni kurulum eski kasanın
  // yerine geçer" onayı, confirmReplace): eskisi gibi çalışır. Aynı kasa (kimliği kayıttakiyle aynı) her zaman. Kod tüketilmez
  const [pending] = await db
    .select({ branchId: s.asilposInstalls.branchId, name: s.branches.name, createdAt: s.asilposInstalls.createdAt })
    .from(s.asilposInstalls)
    .innerJoin(s.branches, eq(s.branches.id, s.asilposInstalls.branchId))
    .where(and(eq(s.asilposInstalls.tokenHash, hash), isNull(s.asilposInstalls.usedAt), isNull(s.asilposInstalls.revokedAt), gt(s.asilposInstalls.expiresAt, now)))
    .limit(1);
  if (pending && (await loadKasaDurumu(pending.branchId, db, now)).durum === "kurulu") {
    const kayit = await readKasaKaydi(pending.branchId, db);
    const kuruldu = kayit?.durum === "kurulu" ? Date.parse(kayit.at) : Number.NaN;
    const oncedenVerilmis = Number.isFinite(kuruldu) && pending.createdAt.getTime() <= kuruldu;
    if (oncedenVerilmis && (!kasa.kimlik || !buKasaMi({ kayit, kimlik: kasa.kimlik, imzaSubesi: null, subeId: pending.branchId }))) {
      return { status: 410, body: { ok: false, error: kuruluHatasi(pending.name), kod: "zaten_kurulu" } };
    }
  }
  const openBranches = db.select({ id: s.branches.id }).from(s.branches).where(eq(s.branches.active, true));
  const [row] = await db
    .update(s.asilposInstalls)
    .set({ usedAt: now })
    .where(
      and(
        eq(s.asilposInstalls.tokenHash, hash),
        isNull(s.asilposInstalls.usedAt),
        isNull(s.asilposInstalls.revokedAt),
        gt(s.asilposInstalls.expiresAt, now),
        inArray(s.asilposInstalls.branchId, openBranches),
      ),
    )
    .returning({ branchId: s.asilposInstalls.branchId });
  if (!row) {
    const [known] = await db
      .select({
        usedAt: s.asilposInstalls.usedAt,
        revokedAt: s.asilposInstalls.revokedAt,
        expiresAt: s.asilposInstalls.expiresAt,
        active: s.branches.active,
        branchId: s.asilposInstalls.branchId,
        branchName: s.branches.name,
      })
      .from(s.asilposInstalls)
      .leftJoin(s.branches, eq(s.branches.id, s.asilposInstalls.branchId))
      .where(eq(s.asilposInstalls.tokenHash, hash))
      .limit(1);
    if (!known) return { status: 404, body: { ok: false, error: "Kurulum kodu bulunamadı" } }; // dil-sabit: kasaya giden söz
    // Kasa açılışıyla iptal edilen kod (G2): asıl neden "şubede kurulu kasa var", yeni bir bağlantı değil
    if (known.revokedAt && !known.usedAt && known.branchId) {
      const kayit = await readKasaKaydi(known.branchId, db);
      if (kayit?.durum === "kurulu" && kayit.yol === "acilis" && known.revokedAt.getTime() >= Date.parse(kayit.at)) {
        return { status: 410, body: { ok: false, error: kuruluHatasi(known.branchName ?? known.branchId), kod: "zaten_kurulu" } };
      }
    }
    const d = kurulumDurumu(known, now);
    if (d !== "kuruldu" && known.active !== true) return { status: 410, body: { ok: false, error: KURULUM_SUBE_KAPALI } };
    return { status: 410, body: { ok: false, error: d === "kuruldu" ? "Bu kurulum bağlantısı kullanılmış" : d === "iptal" ? "Bu kurulum bağlantısı yenisiyle değiştirildi" : "Kurulum bağlantısının süresi dolmuş" } }; // dil-sabit: kasaya giden söz
  }
  const [branch] = await db
    .select({ id: s.branches.id, name: s.branches.name, kind: s.branches.kind, active: s.branches.active, features: s.branches.features, ...KASA_PROFILI_SUTUNLARI })
    .from(s.branches)
    .where(eq(s.branches.id, row.branchId))
    .limit(1);
  if (!branch) return { status: 404, body: { ok: false, error: "Şube bulunamadı" } }; // dil-sabit: kasaya giden söz
  // Anahtar işlemin içinden (grubun kilidinin altında okunan ya da üretilen): aynı anda üretilen kod onu ezemez, kasaya
  // panelin sakladığı anahtar gider
  const { key, created } = await db.transaction((tx) => ensurePosKey(tx, branch.id, "kurulum kodu")); // dil-sabit: kayıtta anahtarı üreten
  if (created) forgetPosKeys();
  // Site adresi ve anahtarı yalnız site bağı olan şubenin kasasına (Tuzla, Marina; src/lib/branch-features.ts siteBagli)
  // Mağaza ve yurt dışı şubesi Uzaktan'a kendi anahtarıyla bağlanır (src/lib/asilpos/uzaktan-anahtari.ts)
  const baglanti = kurulumBaglantilari({ panelUrl: appUrl(), syncSecret: key, site: siteBagli(branch), sube: branch });
  // Kod harcandı: kayıt ya da personel yazılamazsa da kasa yanıtını alır (kod ikinci kez geçmez). Kayıt yoksa durum
  // eski ölçütle (kullanılmış kod ve anahtar) yine "kurulu" çıkar
  let personel: KasaPersoneli | null = null;
  try {
    await writeKasaKaydi(db, branch.id, { durum: "kurulu", kimlik: kasa.kimlik, surum: kasa.surum, at: now.toISOString(), by: "kurulum kodu", yol: "kod" }); // dil-sabit: kasanın kaydı
    personel = await personelForKasa(db, branch.id, kasa.acikAnahtar, now);
  } catch (e) {
    console.error("[asilpos] kurulum kodu: kasa kaydı ya da ilk personel yazılamadı", e);
  }
  const kipi = await kurulumKipi(db, branch);
  // KP-3 (yalnız ekleme): `profil` en sonda, varsayılan dışı ya da profili bir kez değişmiş şubede; Tuzla ve Marina'nın yanıtı bayt bayt aynı
  const kimlik = await kurulumKimligi(db, branch.id);
  return { status: 200, body: { ok: true, sube: { id: branch.id, ad: branch.name }, baglanti, ...(personel ? { personel } : {}), ...kipi, ...kimlik, ...kurulumProfili(branch) } };
}

/**
 * Kurulum kodu ve kasa açılışı yanıtının `profil` alanı (KP-3; src/lib/asilpos/profil.ts): şube varsayılan profildeyse
 * (TR, TRY, kafe, tr) ve profili hiç değişmediyse alan yok, yanıt bugünkü gibi. Şube (damgasıyla) yukarıda okunmuştur:
 * yeni sorgu yok
 */
export function kurulumProfili(branch: ProfilSubesi): { profil?: KasaProfili } {
  const profil = kasaProfili(branch);
  return profil ? { profil } : {};
}

/**
 * Kurulum yanıtının kimlik alanı (TUT-1 PR-4; yalnız ekleme): bağlantı yanıtıyla aynı `kimlik` (şube ayarı İşletme adı ve
 * fiş, yalnız dolu alanlar). Boş ya da okunamazsa gitmez (bugünkü yanıt). Üst düzey `isletme` BİLEREK gönderilmez: kasa o
 * alanı (AsilPOS `server/sync/sitesiz-kurulum.ts`) sitesiz kurulumda yerel ayarına kalıcı yazar (işletme adı ve varsayılan
 * fiş başlığı) ve DS-8'in işletme profiline ayrılmıştır. Kimlik bindirmesi kasaya ilk bağlantı sorusunda gelir (en geç 10
 * dakika); kart boşaltılınca kasa kendi değerine döner
 */
export async function kurulumKimligi(db: DB, branchId: string): Promise<{ kimlik?: BaglantiKimlik }> {
  const kimlik = await kasaKimligi(db, branchId);
  return kimlik ? { kimlik } : {};
}

/** Kurulum yanıtının DS-1 alanları (yalnız ekleme): `site` her zaman, `kip` okunabildiyse */
export interface KurulumKipi {
  site: boolean;
  kip?: MenuKaynagi;
}

/**
 * Kurulum kodu ve kasa açılışı yanıtının `site` ve `kip` alanları (DS-1). Kip bağlantı yanıtının `menu` alanıyla aynı
 * yoldan okunur (baglantiMenu: okunamazsa null, hata fırlatmaz): kod bu noktada harcanmıştır, yanıt her durumda döner
 */
export async function kurulumKipi(db: DB, branch: Parameters<typeof siteBagli>[0]): Promise<KurulumKipi> {
  const menu = await baglantiMenu(db, branch.id);
  return { site: siteBagli(branch), ...(menu ? { kip: menu.kaynak } : {}) };
}
