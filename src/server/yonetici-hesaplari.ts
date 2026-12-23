import "server-only";

import { and, asc, gt, isNull, lt } from "drizzle-orm";

import type { UserRow } from "@/app/panel/kullanicilar/users-client";
import type { AdayHesap } from "@/app/yonetim/(konsol)/yoneticiler/yoneticiler-client";
import { adminTwoFactorRequired } from "@/lib/admin-security";
import { asilAdresKaynagi, isAnaAdminEmail, yoneticiHesabi } from "@/lib/asil-yonetici";
import { silinmis, sortBranches } from "@/lib/branches";
import { dateTimeTR } from "@/lib/format";
import { hesapKapsami, kapsamSecimiDogrula, KONSOL_METINLERI, SUBENIN_YONETICILERI, SUBESIZ_ANAHTAR, type KutukSatiri } from "@/lib/yonetici-kapsami";
import { parolaKoduListesi } from "@/server/auth/parola-kurtarma-kodu";
import { isPendingInvite, MAX_TOKEN_ATTEMPTS } from "@/server/auth/tokens";
import { listBranchesTam } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { hasEmailFromEnv, isEmailConfigured } from "@/server/notify/resend";
import { kapsamKimlikleri } from "@/server/yonetici-kapsami";

/*
 * Yönetim konsolu › Yöneticiler'in verisi (docs/ROLLER.md › Yönetici hesapları; sayfa
 * src/app/yonetim/(konsol)/yoneticiler/page.tsx). Satırlar ladmin › Kullanıcılar'ın satırıyla aynı biçimde (UserRow):
 * aynı "Giriş bilgileri" penceresi, aynı onay metinleri. Parola özeti, iki adımlı anahtarı ve kurtarma kodlarının
 * özetleri istemciye gitmez; kalan kurtarma kodu ve parola kurtarma kodu yalnız sayı olarak; e-posta anahtarı ve gönderen
 * yalnız var / yok. "Giriş bilgileri"ndeki panel adresi sunucunun
 * döndürdüğü APP_URL'dir (konsol bağlantıyı kendi adresinden kurmaz).
 */

export interface YoneticiVerisi {
  /** Yönetici rolündeki hesaplar (asıl yönetici başta) */
  yoneticiler: UserRow[];
  adaylar: AdayHesap[];
  /** Müdürün (zorunlu) ve personelin (isteğe bağlı) bağlanabileceği şubeler: etkin fiziksel şubeler */
  subeler: { id: string; name: string }[];
  /** "Gördüğü şubeler" seçiminin şubeleri: silinmemiş bütün şubeler (kapalı ve online olan da), şube sırasıyla */
  kapsamSubeleri: KutukSatiri[];
  /** Dili İngilizce olan şubeler: yeni yöneticinin dil alanı "Varsayılan"ın ne olacağını yazar */
  ingilizceSubeler: string[];
  /**
   * Yönetici olmayan hesapların bekleyen davet ve parola bağlantıları, hesabın şubesine göre sayı (şubesiz: ""): daraltma
   * onayı kaç bağlantının kapanacağını söyler
   */
  bekleyenBaglantilar: Record<string, number>;
  /** Asıl yöneticinin adresi ortam değişkeninden mi, kodun varsayılanından mı (değeri değil) */
  asilAdres: "ortam" | "varsayilan";
  /** Asıl yöneticinin kendi hesabı: iki adımlı açık mı, açıksa kalan kurtarma kodu; kalan parola kurtarma kodu */
  benim: { ikiAdim: boolean; kalanKod: number; parolaKodu: number };
  emailConfigured: boolean;
  /** EMAIL_FROM ortamda tanımlı mı (değeri değil) */
  emailFromSet: boolean;
  twoFactorRequired: boolean;
}

export async function yoneticiHesaplariVerisi(meId: number): Promise<YoneticiVerisi> {
  const db = getDb();
  const now = new Date();
  const u = s.users;
  const [rows, links, deviceLocks, branches] = await Promise.all([
    db
      .select({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        branchId: u.branchId,
        active: u.active,
        lastLoginAt: u.lastLoginAt,
        totpEnabled: u.totpEnabled,
        lockedUntil: u.lockedUntil,
        passwordHash: u.passwordHash,
        recoveryCodes: u.recoveryCodes,
        passwordRecoveryCodes: u.passwordRecoveryCodes,
        branchScoped: u.branchScoped,
        locale: u.locale,
        subeKimlikleri: kapsamKimlikleri(),
      })
      .from(u)
      .orderBy(asc(u.name), asc(u.id)),
    // Kullanılmamış, süresi geçmemiş, deneme sınırına takılmamış bağlantılar (Kullanıcılar sayfasıyla aynı kural)
    db
      .select({ userId: s.userTokens.userId, kind: s.userTokens.kind, until: s.userTokens.expiresAt })
      .from(s.userTokens)
      .where(and(isNull(s.userTokens.usedAt), gt(s.userTokens.expiresAt, now), lt(s.userTokens.attempts, MAX_TOKEN_ATTEMPTS)))
      .orderBy(asc(s.userTokens.expiresAt)),
    db.selectDistinct({ userId: s.loginDeviceLocks.userId }).from(s.loginDeviceLocks).where(gt(s.loginDeviceLocks.lockedUntil, now)),
    // yönetici-kapsamı: tam-kutuk konsol: yöneticinin göreceği şubeler bütün kütükten seçilir
    listBranchesTam(db),
  ]);
  const live = new Map(links.map((l) => [l.userId, { kind: l.kind, until: dateTimeTR(l.until) }]));
  const deviceLocked = new Set(deviceLocks.map((l) => l.userId));
  const yoneticiler: UserRow[] = rows
    // yönetici-kapsamı: muaf konsol (asıl yönetici)
    .filter((r) => r.role === "admin")
    .map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      role: r.role,
      branchId: null,
      active: r.active,
      lastLoginAt: r.lastLoginAt ? dateTimeTR(r.lastLoginAt) : null,
      twoFactor: r.totpEnabled,
      locked: r.lockedUntil && r.lockedUntil > now ? "account" : deviceLocked.has(r.id) ? "device" : null,
      invite: isPendingInvite(r.passwordHash) ? (live.has(r.id) ? "pending" : "expired") : "none",
      liveLink: live.get(r.id) ?? null,
      anaAdmin: isAnaAdminEmail(r.email),
      kapsam: hesapKapsami({ role: r.role, branchScoped: r.branchScoped, asil: isAnaAdminEmail(r.email) }, r.subeKimlikleri, branches),
    }));
  // Asıl yönetici başta, sonra ada göre
  yoneticiler.sort((a, b) => Number(Boolean(b.anaAdmin)) - Number(Boolean(a.anaAdmin)));
  const adaylar: AdayHesap[] = rows.flatMap((r) =>
    // yönetici-kapsamı: muaf konsol (asıl yönetici)
    r.role === "admin" ? [] : [{ id: r.id, name: r.name, email: r.email, role: r.role, active: r.active, branchId: r.branchId ?? null, locale: r.locale }],
  );
  const self = rows.find((r) => r.id === meId);
  const bekleyenBaglantilar: Record<string, number> = {};
  for (const r of rows) {
    if (yoneticiHesabi(r.role) || !live.has(r.id)) continue;
    const sube = r.branchId ?? SUBESIZ_ANAHTAR;
    bekleyenBaglantilar[sube] = (bekleyenBaglantilar[sube] ?? 0) + 1;
  }
  return {
    yoneticiler,
    adaylar,
    subeler: branches.filter((b) => b.kind === "fiziksel" && b.active).map((b) => ({ id: b.id, name: b.name })),
    kapsamSubeleri: sortBranches(branches.filter((b) => !silinmis(b))).map(({ id, name, active, sortOrder, currency }) => ({ id, name, active, sortOrder, currency, deletedAt: null })),
    ingilizceSubeler: branches.filter((b) => !silinmis(b) && b.locale === "en").map((b) => b.id),
    bekleyenBaglantilar,
    asilAdres: asilAdresKaynagi(),
    benim: {
      ikiAdim: Boolean(self?.totpEnabled),
      kalanKod: self?.totpEnabled ? (self.recoveryCodes?.length ?? 0) : 0,
      parolaKodu: parolaKoduListesi(self?.passwordRecoveryCodes).length,
    },
    emailConfigured: isEmailConfigured(),
    emailFromSet: hasEmailFromEnv(),
    twoFactorRequired: adminTwoFactorRequired(),
  };
}

/** Yönetim konsolu › Şubeler › şube › "Şubenin yöneticileri" (docs/ROLLER.md › Şubelerle sınırlı yönetici) */
export interface SubeYoneticileri {
  /** Şubelerinde bu şube olan yöneticiler (etkin olmayan da) */
  sinirli: UserRow[];
  /** Bu şubeyi zaten görenler: asıl yönetici başta, sonra bütün şubeleri gören yöneticiler */
  genel: UserRow[];
  /** Şubelerle sınırlı olup bu şubesi olmayanlar; `engel` doluysa seçilemez (yurt dışı şubesi yalnız tek başına) */
  eklenebilir: { u: UserRow; engel: string | null }[];
  kapsamSubeleri: KutukSatiri[];
  bekleyenBaglantilar: Record<string, number>;
  emailConfigured: boolean;
}

export async function subeYoneticileriVerisi(subeId: string, meId: number): Promise<SubeYoneticileri> {
  const { yoneticiler, kapsamSubeleri, bekleyenBaglantilar, emailConfigured } = await yoneticiHesaplariVerisi(meId);
  const subeleri = (u: UserRow) => (u.kapsam?.tur === "secili" ? u.kapsam.subeler.map((b) => b.id) : null);
  const engel = (ids: string[]) => {
    const r = kapsamSecimiDogrula({ tur: "secili", subeler: [...ids, subeId] }, kapsamSubeleri);
    return r.ok ? null : r.hata === KONSOL_METINLERI.YABANCI_TEK ? SUBENIN_YONETICILERI.YABANCI : r.hata;
  };
  return {
    sinirli: yoneticiler.filter((u) => subeleri(u)?.includes(subeId)),
    genel: yoneticiler.filter((u) => subeleri(u) === null),
    eklenebilir: yoneticiler.flatMap((u) => {
      const ids = subeleri(u);
      return ids && !ids.includes(subeId) ? [{ u, engel: engel(ids) }] : [];
    }),
    kapsamSubeleri,
    bekleyenBaglantilar,
    emailConfigured,
  };
}
