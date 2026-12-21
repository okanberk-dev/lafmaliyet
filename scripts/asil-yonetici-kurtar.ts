// Asıl yönetici kilitlenirse son çare (docs/DEPLOY.md › Asıl yönetici kilitlenirse; docs/ROLLER.md › Yönetici
// hesapları). Yalnız yazılımcı, komut satırından, hedef veritabanının adresiyle çalıştırır; panelde karşılığı yok.
// Asıl yöneticinin adresindeki hesapta (LADMIN_ANA_ADMIN, yoksa info@nextgenlab.com.tr):
//   - iki adımlı doğrulamayı sıfırlar (anahtar ve kurtarma kodları silinir; kişi Hesabım'dan yeniden kurar),
//   - hesap kilidini ve cihaz kilitlerini açar,
//   - oturum sürümünü artırır: panelde ve Yönetim konsolunda açık bütün oturumlar kapanır,
//   - işlem geçmişine "Asıl yönetici hesabı kurtarıldı (komut satırı)" yazar.
// Parolaya dokunmaz: parola konsolun "Parolamı unuttum" sayfasında parola kurtarma koduyla, "Parolamı unuttum" ile
// e-postadan ya da aşağıdaki --sifirlama-baglantisi ile yenilenir. Hesap yoksa ya da yönetici değilse açık bir iletiyle
// durur, hiçbir şey yazmaz. Varsayılan KURU ÇALIŞMA: ne yapılacağını yazar, veritabanına dokunmaz; yalnız --uygula ile
// yazar. Ekrana sır yazılmaz (parola, anahtar, kod, veritabanı parolası); tek istisna --sifirlama-baglantisi'nin
// bağlantısı: yalnız terminale, yalnız --uygula ile.
//
// İki ayrı iş (biri seçilince yukarıdaki kurtarma yapılmaz; ikisi birlikte verilemez):
//   --sifirlama-baglantisi   asıl yöneticiye 2 saatlik tek kullanımlık parola sıfırlama bağlantısı üretir (e-posta
//                            gönderimi kapalıyken ve parola kurtarma kodu da yokken). Bağlantı YALNIZ terminale yazılır;
//                            önceki bağlantıların süresi biter. Bağlantıyla parola belirlenince açık oturumlar kapanır.
//   --eposta <yeni adres>    asıl yöneticinin hesabının adresini değiştirir (yeni adres başka bir hesapta olmamalı).
//                            Ardından Vercel'de LADMIN_ANA_ADMIN yeni adrese çevrilip yeniden yayınlanır; arada geçen
//                            sürede asıl yönetici işleri kapalıdır (docs/DEPLOY.md › Asıl yöneticinin e-postasını değiştirmek).
//
// Kullanım:
//   DATABASE_URL=postgres://… npx tsx scripts/asil-yonetici-kurtar.ts            -> kuru çalışma
//   DATABASE_URL=postgres://… npx tsx scripts/asil-yonetici-kurtar.ts --uygula   -> yazar
//   DATABASE_URL=postgres://… npx tsx scripts/asil-yonetici-kurtar.ts --sifirlama-baglantisi [--uygula]
//   DATABASE_URL=postgres://… npx tsx scripts/asil-yonetici-kurtar.ts --eposta yeni@ornek.com [--uygula]
// --uygula her kipte LADMIN_ANA_ADMIN ister: canlıdaki değeri komut satırında da verin (LADMIN_ANA_ADMIN=… DATABASE_URL=… …).
// Asıl yönetici başka hesaba devredildiyse kodun varsayılanı (info@nextgenlab.com.tr) artık asıl yönetici değildir; değişkensiz
// --uygula yanlış hesaba yazardı (docs/DEPLOY.md › Asıl yöneticiyi başka hesaba devretmek). Kuru çalışma değişkensiz de olur.
// Bağlantıdaki adres APP_URL'den (yoksa https://ladmin.laffogato.net).

import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";

import { accessLink } from "../src/app/panel/kullanicilar/access";
import { anaAdminEmail } from "../src/lib/asilpos/kurulum";
import { databaseTarget, databaseUrl } from "../src/lib/backup/format";
import { appUrl, generateToken, hashToken, TOKEN_HOURS, tokenExpiry } from "../src/server/auth/tokens";
import { createDb, type DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const USAGE = "Kullanım: DATABASE_URL=postgres://… npx tsx scripts/asil-yonetici-kurtar.ts [--sifirlama-baglantisi | --eposta <yeni adres>] [--uygula]";

/** İşlem geçmişinin satırı (tests/asil-yonetici-kurtar-db.test.ts) */
export const KURTARMA_KAYDI = "Asıl yönetici hesabı kurtarıldı (komut satırı)";
/** İşlem geçmişinde işlemi yapanın adı (hesap yok: yazılımcı komut satırından) */
export const KURTARMA_YAPAN = "Komut satırı";

/** --sifirlama-baglantisi ve --eposta'nın işlem geçmişi satırları (bağlantı ve anahtar yazılmaz) */
export const BAGLANTI_KAYDI = "Parola sıfırlama bağlantısı oluşturuldu (komut satırı)";
export const EPOSTA_KAYDI = "Asıl yöneticinin e-postası değiştirildi (komut satırı)";

/** Betiğin durduğu, hiçbir şey yazılmadan dönen hata */
export class KurtarmaHatasi extends Error {}

export interface KurtarArgs {
  uygula: boolean;
  /** Kurtarma yerine 2 saatlik sıfırlama bağlantısı */
  sifirlamaBaglantisi: boolean;
  /** Kurtarma yerine hesabın adresini bu adrese çevir (küçük harf) */
  eposta: string | null;
}

const EPOSTA_BICIMI = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseKurtarArgs(argv: string[]): KurtarArgs {
  let uygula = false;
  let sifirlamaBaglantisi = false;
  let eposta: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--uygula") uygula = true;
    else if (a === "--sifirlama-baglantisi") sifirlamaBaglantisi = true;
    else if (a === "--eposta" || a.startsWith("--eposta=")) {
      const v = a === "--eposta" ? argv[++i] : a.slice("--eposta=".length);
      if (!v || v.startsWith("--")) throw new KurtarmaHatasi(`--eposta yeni adresi ister. ${USAGE}`);
      const temiz = v.trim().toLowerCase();
      if (!EPOSTA_BICIMI.test(temiz) || temiz.length > 200) throw new KurtarmaHatasi(`Geçerli bir e-posta değil: ${v}. ${USAGE}`);
      eposta = temiz;
    } else throw new KurtarmaHatasi(`Bilinmeyen seçenek: ${a}. ${USAGE}`);
  }
  if (sifirlamaBaglantisi && eposta) throw new KurtarmaHatasi(`--sifirlama-baglantisi ve --eposta birlikte verilemez; ayrı ayrı çalıştırın. ${USAGE}`);
  return { uygula, sifirlamaBaglantisi, eposta };
}

export interface KurtarmaSonucu {
  /** Veritabanına yazıldı mı (kuru çalışmada false) */
  yazildi: boolean;
  email: string;
  userId: number;
}

/**
 * Asıl yöneticinin hesabını kurtarır (`uygula`) ya da yalnız ne yapılacağını yazar. Hesap yoksa ya da yönetici değilse
 * KurtarmaHatasi atar, hiçbir şey yazmaz. Okuma ve yazma tek işlemde, satır kilidiyle
 */
export async function asilYoneticiyiKurtar(
  db: DB,
  o: { uygula: boolean; env?: Record<string, string | undefined>; log?: (line: string) => void; now?: Date },
): Promise<KurtarmaSonucu> {
  const log = o.log ?? (() => {});
  const now = o.now ?? new Date();
  const env = o.env ?? process.env;
  ladminSart({ uygula: o.uygula, env }, "Hesap kurtarma");
  const email = anaAdminEmail(env);
  const sonuc = await db.transaction(async (tx): Promise<KurtarmaSonucu> => {
    const [u] = await tx.select().from(s.users).where(eq(s.users.email, email)).for("update").limit(1);
    if (!u) throw new KurtarmaHatasi(`${email} adresinde hesap yok. Hiçbir şey yazılmadı. (Adres doğru mu? Canlıda LADMIN_ANA_ADMIN tanımlıysa aynısını verin.)`);
    if (u.role !== "admin") throw new KurtarmaHatasi(`${email} hesabı yönetici değil (rol: ${u.role}). Hiçbir şey yazılmadı.`);
    const cihazKilidi = await tx.$count(s.loginDeviceLocks, eq(s.loginDeviceLocks.userId, u.id));
    const kilitli = Boolean(u.lockedUntil && u.lockedUntil > now);
    log(`Hesap: ${u.name} <${u.email}> · yönetici · ${u.active ? "etkin" : "pasif"}`);
    log(
      u.totpEnabled
        ? `- İki adımlı doğrulama kapatılır; ${u.recoveryCodes?.length ?? 0} kurtarma kodu silinir. Kişi Hesabım'dan yeniden kurar.`
        : u.totpSecret
          ? "- İki adımlı doğrulama zaten kapalı; yarım kalmış kurulum silinir."
          : "- İki adımlı doğrulama zaten kapalı.",
    );
    log(kilitli || u.failedLogins > 0 ? `- Hesap kilidi açılır (${kilitli ? "kilitli" : "kilitli değil"}, ${u.failedLogins} hatalı deneme sıfırlanır).` : "- Hesap kilitli değil.");
    log(cihazKilidi ? `- ${cihazKilidi} cihaz kilidi silinir.` : "- Cihaz kilidi yok.");
    log(`- Oturum sürümü ${u.sessionVersion} → ${u.sessionVersion + 1}: panelde ve Yönetim konsolunda açık bütün oturumlar kapanır.`);
    log("- Parolaya dokunulmaz: parola konsolun \"Parolamı unuttum\" sayfasında parola kurtarma koduyla, e-postayla ya da --sifirlama-baglantisi ile yenilenir.");
    if (!u.active) log("! Hesap pasif: bu betik etkinleştirmez. Etkinleştirmek ayrı bir karar (veritabanından).");
    if (!o.uygula) {
      log("Kuru çalışma: hiçbir şey yazılmadı. Uygulamak için --uygula ekleyin.");
      return { yazildi: false, email: u.email, userId: u.id };
    }
    await tx
      .update(s.users)
      .set({
        totpEnabled: false,
        totpSecret: null,
        totpLastStep: null,
        recoveryCodes: null,
        failedLogins: 0,
        lockedUntil: null,
        sessionVersion: sql`${s.users.sessionVersion} + 1`,
      })
      .where(eq(s.users.id, u.id));
    await tx.delete(s.loginDeviceLocks).where(eq(s.loginDeviceLocks.userId, u.id));
    await tx.insert(s.activityLog).values({ userName: KURTARMA_YAPAN, userId: null, action: KURTARMA_KAYDI, detail: u.email, branchId: null });
    return { yazildi: true, email: u.email, userId: u.id };
  });
  // İşlem tamamlandıktan sonra (yazım geri alınırsa "uygulandı" denmesin)
  if (sonuc.yazildi) log(`✓ Uygulandı: ${KURTARMA_KAYDI}. Parola gerekirse yenileyin (parola kurtarma kodu, "Parolamı unuttum" ya da --sifirlama-baglantisi), girip iki adımlıyı yeniden kurun.`);
  return sonuc;
}

/**
 * --uygula ile yazarken (hesap kurtarma, --sifirlama-baglantisi, --eposta) hedef adres kabukta açıkça verilmeli:
 * LADMIN_ANA_ADMIN yoksa varsayılan adrese (info@nextgenlab.com.tr) yazılabilirdi; asıl yönetici başka hesaba
 * devredildiyse o hesap artık asıl yönetici değildir. Kuru çalışma serbest
 */
function ladminSart(o: { uygula: boolean; env: Record<string, string | undefined> }, is: string) {
  if (o.uygula && !o.env.LADMIN_ANA_ADMIN?.trim()) {
    throw new KurtarmaHatasi(`${is} --uygula ile LADMIN_ANA_ADMIN ister: canlıdaki değeri komut satırında verin (LADMIN_ANA_ADMIN=… DATABASE_URL=… npx tsx …). Hiçbir şey yazılmadı.`);
  }
}

export interface BaglantiSonucu {
  yazildi: boolean;
  email: string;
  userId: number;
  /** Üretilen bağlantı (yalnız --uygula ile; YALNIZ terminale yazılır) */
  link: string | null;
  expiresAt: Date | null;
}

/**
 * Asıl yöneticiye 2 saatlik tek kullanımlık parola sıfırlama bağlantısı (`uygula`) ya da yalnız ne yapılacağı. Bağlantı
 * panelin "Parolamı unuttum" bağlantısıyla aynı (/davet; user_tokens, kind reset, özetiyle): önceki kullanılmamış
 * bağlantıların süresi biter. Kuru çalışmada bağlantı ÜRETİLMEZ. Hesap yoksa, yönetici değilse ya da pasifse durur (pasif
 * hesabın bağlantısı çalışmaz). İşlem geçmişine yazılır (bağlantı yazılmaz). Bağlantının kendisi `log`'a yazılmaz:
 * çağıran (komut satırı) dönen değeri terminale yazar
 */
export async function sifirlamaBaglantisiUret(
  db: DB,
  o: { uygula: boolean; env?: Record<string, string | undefined>; log?: (line: string) => void; now?: Date },
): Promise<BaglantiSonucu> {
  const log = o.log ?? (() => {});
  const now = o.now ?? new Date();
  const env = o.env ?? process.env;
  ladminSart({ uygula: o.uygula, env }, "--sifirlama-baglantisi");
  const email = anaAdminEmail(env);
  return db.transaction(async (tx): Promise<BaglantiSonucu> => {
    const [u] = await tx.select().from(s.users).where(eq(s.users.email, email)).for("update").limit(1);
    if (!u) throw new KurtarmaHatasi(`${email} adresinde hesap yok. Hiçbir şey yazılmadı. (Adres doğru mu? Canlıda LADMIN_ANA_ADMIN tanımlıysa aynısını verin.)`);
    if (u.role !== "admin") throw new KurtarmaHatasi(`${email} hesabı yönetici değil (rol: ${u.role}). Hiçbir şey yazılmadı.`);
    if (!u.active) throw new KurtarmaHatasi(`${email} hesabı pasif: sıfırlama bağlantısı pasif hesapta çalışmaz. Hiçbir şey yazılmadı.`);
    const acik = await tx.$count(s.userTokens, and(eq(s.userTokens.userId, u.id), isNull(s.userTokens.usedAt), gt(s.userTokens.expiresAt, now)));
    log(`Hesap: ${u.name} <${u.email}> · yönetici · etkin`);
    log(`- ${TOKEN_HOURS.forgot} saat geçerli, tek kullanımlık parola sıfırlama bağlantısı üretilir; yalnız bu terminale yazılır.`);
    log(acik ? `- Geçerli ${acik} bağlantının süresi hemen biter.` : "- Geçerli başka bağlantı yok.");
    log("- Bağlantıyla yeni parola belirlenince hesap kilidi kalkar, açık bütün oturumlar kapanır. İki adımlı doğrulamaya dokunulmaz.");
    if (!o.uygula) {
      log("Kuru çalışma: bağlantı üretilmedi, hiçbir şey yazılmadı. Üretmek için --uygula ekleyin.");
      return { yazildi: false, email: u.email, userId: u.id, link: null, expiresAt: null };
    }
    const raw = generateToken();
    const expiresAt = tokenExpiry(TOKEN_HOURS.forgot, now);
    await tx
      .update(s.userTokens)
      .set({ expiresAt: now })
      .where(and(eq(s.userTokens.userId, u.id), isNull(s.userTokens.usedAt), gt(s.userTokens.expiresAt, now)));
    await tx.insert(s.userTokens).values({ userId: u.id, kind: "reset", tokenHash: hashToken(raw), expiresAt });
    await tx.insert(s.activityLog).values({ userName: KURTARMA_YAPAN, userId: null, action: BAGLANTI_KAYDI, detail: `${u.email} · ${TOKEN_HOURS.forgot} saat`, branchId: null });
    return { yazildi: true, email: u.email, userId: u.id, link: accessLink(appUrl(), raw), expiresAt };
  });
}

export interface EpostaSonucu {
  yazildi: boolean;
  eski: string;
  yeni: string;
  userId: number;
}

/**
 * Asıl yöneticinin hesabının adresini değiştirir (`uygula`) ya da yalnız ne yapılacağını yazar. Hesap LADMIN_ANA_ADMIN'in
 * (eski adres) gösterdiği hesaptır. Yeni adres aynıysa ya da başka bir hesapta kayıtlıysa durur. Yazınca: adres değişir,
 * bekleyen davet / sıfırlama bağlantılarının süresi biter (eski posta kutusundaki bağlantı çalışmaz), oturum sürümü artar
 * (açık oturumlar kapanır), işlem geçmişine yazılır. Yetki LADMIN_ANA_ADMIN'e bağlı: Vercel'de yeni adrese çevrilip
 * yeniden yayınlanana kadar asıl yönetici işleri ve Yönetim konsolu kapalıdır
 */
export async function asilEpostayiDegistir(
  db: DB,
  o: { yeni: string; uygula: boolean; env?: Record<string, string | undefined>; log?: (line: string) => void },
): Promise<EpostaSonucu> {
  const log = o.log ?? (() => {});
  const env = o.env ?? process.env;
  ladminSart({ uygula: o.uygula, env }, "--eposta");
  const eski = anaAdminEmail(env);
  const yeni = o.yeni.trim().toLowerCase();
  const sonuc = await db.transaction(async (tx): Promise<EpostaSonucu> => {
    const [u] = await tx.select().from(s.users).where(eq(s.users.email, eski)).for("update").limit(1);
    if (!u) throw new KurtarmaHatasi(`${eski} adresinde hesap yok. Hiçbir şey yazılmadı. (Adres doğru mu? LADMIN_ANA_ADMIN'in BUGÜNKÜ değerini verin.)`);
    if (u.role !== "admin") throw new KurtarmaHatasi(`${eski} hesabı yönetici değil (rol: ${u.role}). Hiçbir şey yazılmadı.`);
    if (yeni === u.email) throw new KurtarmaHatasi(`Hesabın adresi zaten ${yeni}. Hiçbir şey yazılmadı.`);
    const [baska] = await tx.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.email, yeni), ne(s.users.id, u.id))).limit(1);
    if (baska) throw new KurtarmaHatasi(`${yeni} başka bir hesapta kayıtlı. Önce o hesabın adresini değiştirin ya da başka bir adres seçin. Hiçbir şey yazılmadı.`);
    log(`Hesap: ${u.name} <${u.email}> · yönetici · ${u.active ? "etkin" : "pasif"}`);
    log(`- Giriş e-postası ${u.email} → ${yeni}.`);
    log("- Bekleyen davet ve sıfırlama bağlantılarının süresi biter; açık bütün oturumlar kapanır.");
    log(`- Sonra Vercel › Settings › Environment Variables'da LADMIN_ANA_ADMIN = ${yeni} yapın ve yeniden yayınlayın (Redeploy).`);
    log("! O ana kadar asıl yönetici işleri ve Yönetim konsolu kapalıdır (yetki LADMIN_ANA_ADMIN'deki adrese bağlı).");
    if (!o.uygula) {
      log("Kuru çalışma: hiçbir şey yazılmadı. Uygulamak için --uygula ekleyin.");
      return { yazildi: false, eski: u.email, yeni, userId: u.id };
    }
    const now = new Date();
    await tx.update(s.users).set({ email: yeni, sessionVersion: sql`${s.users.sessionVersion} + 1` }).where(eq(s.users.id, u.id));
    await tx
      .update(s.userTokens)
      .set({ expiresAt: now })
      .where(and(eq(s.userTokens.userId, u.id), isNull(s.userTokens.usedAt), gt(s.userTokens.expiresAt, now)));
    await tx.insert(s.activityLog).values({ userName: KURTARMA_YAPAN, userId: null, action: EPOSTA_KAYDI, detail: `${u.email} → ${yeni}`, branchId: null });
    return { yazildi: true, eski: u.email, yeni, userId: u.id };
  });
  if (sonuc.yazildi) log(`✓ Uygulandı: ${EPOSTA_KAYDI}. Şimdi Vercel'de LADMIN_ANA_ADMIN = ${sonuc.yeni} yapıp yeniden yayınlayın; sonra yeni adresle girin.`);
  return sonuc;
}

if (process.argv[1]?.endsWith("asil-yonetici-kurtar.ts")) {
  // Hedef yalnız komut satırından (.env.local okunmaz: yerel ayar canlıya ya da tersi karışmasın)
  const main = async () => {
    const { uygula, sifirlamaBaglantisi, eposta } = parseKurtarArgs(process.argv.slice(2));
    const url = databaseUrl(process.env);
    if (!url) throw new KurtarmaHatasi(`DATABASE_URL tanımlı değil. ${USAGE}`);
    const target = databaseTarget(url);
    const is = sifirlamaBaglantisi ? "sıfırlama bağlantısı" : eposta ? "e-posta değişikliği" : "hesap kurtarma";
    console.log(`Hedef: ${target.label}${target.local ? " (bu bilgisayar)" : ""} · ${is} · ${uygula ? "UYGULA (yazar)" : "kuru çalışma (yazmaz)"}`);
    console.log(`Asıl yöneticinin adresi: ${anaAdminEmail(process.env)}`);
    const db = createDb(url, 1);
    const log = (l: string) => console.log(l);
    try {
      if (sifirlamaBaglantisi) {
        const r = await sifirlamaBaglantisiUret(db, { uygula, log });
        if (r.link && r.expiresAt) {
          // Bağlantı yalnız bu terminale: kimseyle paylaşmayın, ekran görüntüsü almayın; kullanılınca ya da süresi dolunca geçersiz
          console.log(`✓ Bağlantı (${TOKEN_HOURS.forgot} saat, tek kullanımlık; yalnız asıl yönetici açsın):`);
          console.log(r.link);
        }
      } else if (eposta) {
        await asilEpostayiDegistir(db, { yeni: eposta, uygula, log });
      } else {
        await asilYoneticiyiKurtar(db, { uygula, log });
      }
    } finally {
      await db.$client.end();
    }
  };
  main().catch((e) => {
    console.error(`✗ ${(e as Error).message}`);
    process.exit(1);
  });
}
