"use server";

import { and, count, eq, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { dilAlani, linkAccessInfo, markaAlani, type AccessInfo } from "@/app/panel/kullanicilar/access";
import { asilAdresRet, asilHesapRet, isAnaAdminEmail, yoneticiDuzenlemeIsi, yoneticiHesabi } from "@/lib/asil-yonetici";
import { authMetin } from "@/lib/auth-metin";
import { bicim } from "@/lib/dil/bicim";
import { cozHata, dilli, ikiDilde, zMetin } from "@/lib/dil/hata";
import { DEFAULT_SETTINGS, FIFO_OFF, ROLES, settingsFromRows, type Role } from "@/lib/constants";
import { currentMonthTR } from "@/lib/calc/engine";
import { monthLabel } from "@/lib/format";
import { kararHata } from "@/lib/karar-hata-metin";
import { CALC_VERSION_KEY, CALC_VERSION_MAX, isMonthSettingKey, isVersionKey } from "@/lib/month-settings";
import { kullaniciHata } from "@/lib/kullanici-hata-metin";
import { blockReasonOf, kapananAdresNotu, oldAddressNotice, userListNotice } from "@/lib/notify-recipients";
import { ASSIGNABLE_ROLES, BRANCH_REQUIRED_ROLES, BRANCH_ROLES, isRetiredRole } from "@/lib/roles";
import { linkedDeleteText } from "@/lib/staff-link";
import { subesizHesapRet } from "@/lib/perakende/magaza-yetkileri";
import { needsStepUp, stepUpWhat, type StepUpCase, type StepUpConfirm } from "@/lib/step-up";
import { kapsamliHesapMi, kapsamliYoneticiSubesiz, kapsamSecimiAdi, type KapsamKisisi, KONSOL_METINLERI, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { accessMailHandle } from "@/server/auth/access-handle";
import { hashPassword, passwordProblem } from "@/server/auth/password";
import { getYonetimUser, kapsamSatirlari, requireAdmin, requireAnaAdmin, startSession } from "@/server/auth/dal";
import { requireStepUp } from "@/server/auth/step-up";
import { appUrl, INVITE_PASSWORD_HASH, TOKEN_HOURS } from "@/server/auth/tokens";
import { expireUserTokens, issueUserToken } from "@/server/auth/user-tokens";
import { hesapMarkasi } from "@/server/notify/hesap-markasi";
import { listBranches, listBranchesTam } from "@/server/branches";
import { lockStaffLinks, staffLinkedTo } from "@/server/data/staff-links";
import { getDb, schema as s } from "@/server/db";
import { iletiDiliOf, istekDili } from "@/server/dil";
import { hesapKapisi, kapsamKaydiKapisi, kapsamliKisiOf, kapsamYazimKapisi } from "@/server/kapsam-kosulu";
import { kapsamDisiListeler, listsWithEmail, sinirliAdresiKapat } from "@/server/notify/recipients";
import { applySettingChange, removeSettingVersion, restoreSettingVersions, type VersionSnapshot } from "@/server/setting-versions";
import { gecerliKapsam, kapsamSatirlariniYaz, zKapsamSecimi } from "@/server/yonetici-kapsami";

import { logActivity } from "./log";
import { attempt, UserError, zMonth, zSettingEffective, zText } from "./util";

const numKey = z.number().finite();

/**
 * Kaydedilen hesap e-posta almıyorsa (personel, müdür ya da pasif) ve adresi kasa raporu alıcılarında, sabah
 * e-postasının bildirim adreslerindeyse yöneticiye uyarı (E-53): gönderim o
 * adresi zaten düşürür, liste temizlensin diye söylenir. Şubelerle sınırlı yöneticide yalnız şubelerinden fazlasını taşıyan
 * liste söylenir.
 * Dışa açılmaz ("use server" dosyasının her dışa verdiği bir uçtur).
 */
async function listNotice(user: { name: string; email: string; role: Role; active: boolean }): Promise<string | null> {
  const reason = blockReasonOf(user);
  if (!reason) {
    const disi = yoneticiHesabi(user.role) ? await kapsamDisiListeler(user.email) : [];
    return disi.length ? userListNotice(user, "kapsamli", disi, await istekDili()) : null;
  }
  const lists = await listsWithEmail(user.email, undefined, { gorunen: true });
  return lists.length ? userListNotice(user, reason, lists, await istekDili()) : null;
}

/**
 * E-posta almayan hesabın eski adresi bir listede kaldı ve artık hiçbir hesaba ait değil (E-53): giriş e-postası
 * değişti (hesap önce ya da sonra personel / müdür / pasif) ya da hesap silindi. Gönderim o adresi hesabı olmayan adres
 * sayar, kasa ve sabah e-postası ona gider; yönetici istemiyorsa listeden
 * kaldırsın diye söylenir. Şubelerle sınırlı yöneticinin adresinde `ayrilan` (sinirliAdresiKapat, yazımın işleminden):
 * kapatılan bildirim adresi de söylenir.
 * Dışa açılmaz.
 */
async function oldAddressListNotice(user: { name: string; email: string }, blocked: boolean, why: "rename" | "delete", ayrilan: { sinirli: boolean; kapandi: boolean }): Promise<string | null> {
  if (!blocked && !ayrilan.sinirli) return null;
  const lists = (await listsWithEmail(user.email, undefined, { gorunen: true })).filter((l) => !(ayrilan.kapandi && l === "digest"));
  const dil = await istekDili();
  return [ayrilan.kapandi ? kapananAdresNotu(user, why, dil) : null, lists.length ? oldAddressNotice(user, lists, why, dil) : null].filter(Boolean).join(" ") || null;
}
const settingsSchema = z.object({
  kdv: numKey.min(0).max(1),
  kdvHizmet: numKey.min(0).max(1),
  komisyon: numKey.min(0).max(1),
  kartOrani: numKey.min(0).max(1),
  hedefMaliyet: numKey.gt(0, "Hedef maliyet oranı 0'dan büyük olmalı").max(1),
  fire: numKey.min(0).max(1),
  shotTek: numKey.min(0),
  shotCift: numKey.min(0),
  pompa: numKey.min(0),
  pompaPure: numKey.min(0),
  potGr: numKey.min(0),
  potMl: numKey.gt(0, "Pottan çıkan miktar 0'dan büyük olmalı"),
  dondurmaTop: numKey.min(0),
  tkGr: numKey.min(0),
  // acikGun (ayda açık gün) şube başına: Şube ayarları › Çalışma takvimi (saveBranchCalendar); eski sekme gönderirse yok sayılır
  // Personel yemek kartı (Faz 5): günlük tutar ve ayda gün
  mealCardDaily: numKey.min(0).max(100_000),
  mealCardDays: numKey.int().min(1).max(31),
  // Sayım gruplarının olağan alış KDV'si (yeni malzemenin önerisi, listede olmayan kalemler; constants.ts groupVatRate)
  alisKdvAmbalaj: numKey.min(0).max(1),
  alisKdvGida: numKey.min(0).max(1),
  fireExcludesPackaging: z.boolean(),
  publicMenu: z.boolean(),
});

/** İşlem geçmişinde okunur ad ve biçim ("Satış KDV: %10 → %20") */
const SETTING_LOG: Record<string, [label: string, kind: "pct" | "num" | "bool"]> = {
  kdv: ["Satış KDV", "pct"],
  kdvHizmet: ["Hizmet satışı KDV", "pct"],
  komisyon: ["POS komisyonu", "pct"],
  kartOrani: ["Kartlı satış oranı", "pct"],
  hedefMaliyet: ["Hedef maliyet oranı", "pct"],
  fire: ["Fire payı", "pct"],
  shotTek: ["Tek shot (gr)", "num"],
  shotCift: ["Çift shot (gr)", "num"],
  pompa: ["Şurup pompası (ml)", "num"],
  pompaPure: ["Püre pompası (ml)", "num"],
  potGr: ["Filtre kahve pot (gr)", "num"],
  potMl: ["Pottan çıkan (ml)", "num"],
  dondurmaTop: ["Dondurma topu (ml)", "num"],
  tkGr: ["Türk kahvesi (gr)", "num"],
  mealCardDaily: ["Yemek kartı günlük (₺)", "num"],
  mealCardDays: ["Yemek kartı ayda gün", "num"],
  alisKdvAmbalaj: ["Ambalajın alış KDV'si", "pct"],
  alisKdvGida: ["Gıdanın alış KDV'si", "pct"],
  fireExcludesPackaging: ["Fire ambalaja uygulanmasın", "bool"],
  publicMenu: ["QR menü yayında", "bool"],
};

function logValue(key: string, value: unknown) {
  const kind = SETTING_LOG[key]?.[1] ?? "num";
  const n = (v: number, digits = 2) => v.toLocaleString("tr-TR", { maximumFractionDigits: digits });
  if (value === null || value === undefined) return "otomatik";
  if (typeof value === "boolean") return value ? "evet" : "hayır";
  if (typeof value !== "number") return String(value);
  return kind === "pct" ? `%${n(value * 100, 4)}` : n(value, 2);
}

/** Aynı değer yeniden gönderilince kayıt ve işlem geçmişi satırı oluşmaz */
function sameValue(a: unknown, b: unknown) {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-12;
  return (a ?? null) === (b ?? null);
}

/**
 * "%10" yerine "0,1" yazılınca oran binde bire düşer (yüzde alanına 0,1 yazmak %0,1 demektir). Satış ve hizmet
 * KDV'si, POS komisyonu ve hedef maliyet oranı için %0,5'in altı (0 hariç) gerçekçi değil: kayıt reddedilir.
 */
const PCT_SANITY = ["kdv", "kdvHizmet", "komisyon", "hedefMaliyet"] as const;

/**
 * Yalnızca gönderilen ve kayıtlı değerden farklı ayarları yazar; işlem geçmişine "Etiket: eski → yeni" olarak
 * düşer. Dönüşteki `changes` aynı metinlerdir (istemci bildirimde gösterir).
 */
export async function saveSettings(input: Partial<z.input<typeof settingsSchema>>, effective?: z.input<typeof zSettingEffective>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const data = settingsSchema.partial().parse(input);
    // Ay bazlı anahtarlar (KDV, komisyon, kartlı oran, fire, yemek kartı, alış KDV'leri) seçilen aydan (ya da yalnız o
    // ay) geçer; verilmezse bu aydan itibaren: geçmiş aylar sessizce değişmez (docs/AYARLAR.md)
    const eff = zSettingEffective.parse(effective ?? { mode: "from", month: currentMonthTR() });
    for (const key of PCT_SANITY) {
      const v = data[key];
      if (v !== undefined && v > 0 && v < 0.005) {
        throw new UserError(ikiDilde((dil) => kararHata(dil).yuzdeOlamaz(cozHata(SETTING_LOG[key][0], dil), dil === "en" ? `${bicim(dil).num(v * 100, 4)}%` : logValue(key, v))));
      }
    }
    const db = getDb();
    const undo: VersionSnapshot[] = [];
    const changes = await db.transaction(async (tx) => {
      const rows = await tx.select().from(s.settings);
      const prev: Record<string, unknown> = { ...DEFAULT_SETTINGS };
      for (const r of rows) if (r.key in DEFAULT_SETTINGS) prev[r.key] = r.value;
      const out: string[] = [];
      for (const [key, value] of Object.entries(data)) {
        if (isMonthSettingKey(key)) {
          if (typeof value !== "number") continue;
          const done = await applySettingChange(tx, { key, value, month: eff.month, mode: eff.mode, by: me.name });
          if (done) {
            out.push(done.text);
            undo.push(done.undo);
          }
          continue;
        }
        if (!(key in DEFAULT_SETTINGS) || value === undefined || sameValue(prev[key], value)) continue;
        if (value === null) await tx.delete(s.settings).where(eq(s.settings.key, key));
        else await tx.insert(s.settings).values({ key, value }).onConflictDoUpdate({ target: s.settings.key, set: { value, updatedAt: new Date() } });
        out.push(`${SETTING_LOG[key]?.[0] ?? key}: ${logValue(key, prev[key])} → ${logValue(key, value)}`);
      }
      return out;
    });
    if (changes.length) {
      await logActivity(me, "Ayarlar", changes.join(", "));
      refresh();
    }
    // "Geri al" ay bazlı ayarların sürümlerini tam önceki hâline döndürür (restoreSettingChanges)
    return { changes, undo };
  });
}

/**
 * Hesap kuralı sürümü (EX1 PR 8): açık en eski aydan "şu aydan itibaren" girilir. "Yalnız bu ay" yoktur, sürüm geriye
 * dönmez ve kapalı aya dokunan giriş reddedilir (applySettingChange). Hiçbir hesap kuralı henüz sürüme bakmaz: kayıt
 * rakamı değiştirmez. Kip dışarıdan alınmaz: hep "şu aydan itibaren". Girilen sürümü kaldırmak için Ay bazlı
 * değişiklikler'den satırı silmek yeter: o aylar tabana (1) döner
 */
export async function saveCalcRuleVersion(version: number, month: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const value = z.number().int("Sürüm tam sayı olmalı").min(1).max(CALC_VERSION_MAX).parse(version);
    const fromMonth = zMonth.parse(month);
    const done = await getDb().transaction((tx) => applySettingChange(tx, { key: CALC_VERSION_KEY, value, month: fromMonth, mode: "from", by: me.name }));
    if (done) {
      await logActivity(me, "Ayarlar", done.text);
      refresh();
    }
    return { change: done?.text ?? null };
  });
}

const zSnapshotList = z.array(z.object({ fromMonth: z.string(), value: z.number().finite() })).max(400);
const zSnapshot = z.object({
  key: z.string().refine(isVersionKey, "Geçersiz ayar"),
  branchId: z.string().max(64),
  before: zSnapshotList,
  after: zSnapshotList,
  affected: z.object({ from: z.string(), through: z.string().nullable() }),
  // Asıl girenler sunucunun mührüyle (setting-versions.ts VersionSnapshot.authors); istemci değiştiremez
  authors: z.string().max(200_000).nullable().optional(),
});

/**
 * "Geri al" (Ayarlar): saveSettings'in yazdığı ay bazlı sürümleri değişiklikten önceki hâline döndürür. Seçilen ayın
 * eski değeri geri gelir; bu arada yeniden değişen ya da kapanan aya dokunan anahtar reddedilir (hiçbiri yazılmaz)
 */
export async function restoreSettingChanges(snapshots: VersionSnapshot[]) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const list = z.array(zSnapshot).min(1).max(20).parse(snapshots) as VersionSnapshot[];
    // Şubenin kendi oranı (branchId dolu) yalnız kişinin şubesininse
    for (const snap of list) kapsamKaydiKapisi(snap.branchId || null, me);
    const texts = await getDb().transaction(async (tx) => {
      const out: string[] = [];
      for (const snap of list) out.push(await restoreSettingVersions(tx, snap, me.name));
      return out;
    });
    await logActivity(me, "Ayarlar", texts.join(", "));
    refresh();
    return { changes: texts };
  });
}

/**
 * Ay bazlı ayarın bir değişikliğini kaldırır (Ayarlar › Ay bazlı ayarlar › geçmiş): o aydan sonraki değişikliğe kadar
 * önceki değer geçer. Kapalı aya dokunuyorsa reddedilir; başlangıç değeri kaldırılmaz
 */
export async function removeSettingChange(id: number) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const vid = z.number().int().positive().parse(id);
    // Şubenin kendi oranı (branchId dolu) yalnız kişinin şubesininse
    if (kapsamliKisiOf(me)) {
      const [v] = await getDb().select({ branchId: s.settingVersions.branchId }).from(s.settingVersions).where(eq(s.settingVersions.id, vid)).limit(1);
      if (v) kapsamKaydiKapisi(v.branchId || null, me);
    }
    const done = await getDb().transaction((tx) => removeSettingVersion(tx, vid));
    await logActivity(me, "Ayarlar", done.text);
    refresh();
    return { text: done.text };
  });
}

// ---------------------------------------------------------------- Stok değerleme

const fifoStartSchema = z.union([z.literal(null), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Geçerli bir ay seçin")]);
const fifoText = (v: string | null) => (v ? `FIFO, başlangıç ${monthLabel(v)}` : "ay sonu fiyatı (FIFO kapalı)");

/**
 * Stok değerleme başlangıcı (FIFO): bu aydan itibaren ay sonu stoğu faturaların sırasıyla değerlenir; null = eski
 * yöntem. Kapalı da kaydedilir ("kapali"): satır silinirse varsayılan ay geri gelirdi. Kapanmış ayların stok değerini ve
 * kârını değiştirir; işlem geçmişine eski → yeni düşer. docs/STOK-DEGERLEME.md
 */
export async function saveStockValuationStart(input: string | null) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const start = fifoStartSchema.parse(input);
    const db = getDb();
    const change = await db.transaction(async (tx) => {
      const prev = settingsFromRows(await tx.select().from(s.settings)).stokFifoBaslangic;
      if (prev === start) return null;
      const value = start ?? FIFO_OFF;
      await tx.insert(s.settings).values({ key: "stokFifoBaslangic", value }).onConflictDoUpdate({ target: s.settings.key, set: { value, updatedAt: new Date() } });
      return `Stok değerleme: ${fifoText(prev)} → ${fifoText(start)}`;
    });
    if (change) {
      await logActivity(me, "Ayarlar", change);
      refresh();
    }
    return { change };
  });
}

// ---------------------------------------------------------------- Kullanıcılar
//
// Yönetici hesapları (docs/ROLLER.md › Yönetici hesapları; 28 Kasım 2026): bir yönetici hesabına dokunan iş (işlemden
// önceki ya da sonraki rol yönetici) yalnız asıl yöneticinindir ve yalnız Yönetim konsolunda yapılır:
// requireAnaAdmin(yonetici…) yalnız konsol oturumunu kabul eder (K-C; asıl yönetici ladmin'den gelirse "Bu iş Yönetim
// konsolunda yapılır"), hedef okunduktan hemen sonra, parola sorusundan ve ilk yazımdan önce. Öteki yöneticiler ve asıl
// yönetici ladmin'de müdür ve personel hesaplarını bugünkü gibi yönetir, başka bir yöneticinin yalnız adını
// değiştirebilir; kendi hesapları Hesabım'da (auth.ts) değişmez. Eylemler iki oturumu da kabul eder (konsol ›
// Yöneticiler bu eylemleri çağırır; panel adresinde konsol çerezi yok): `(await getYonetimUser()) ?? (await requireAdmin("sube"))`.
// Şubelerle sınırlı yönetici (docs/ROLLER.md) yalnız kendi şubelerinin müdür ve personelini yönetir: hedef okununca ilk iş
// `hesapKapisi` (yönetici ya da başka şubenin hesabıysa ret), kişinin yeni şubesi `userBranch`'te onun şubelerinden olmalı.

/** Personelin şubesi: "" / null bütün şubeler; verilmezse (Aktif anahtarı) değişmez */
const zUserBranch = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v === undefined ? undefined : v || null));

/**
 * Personelin ve müdürün şubesi kütükte etkin bir fiziksel şube mi (düzenlemede kişinin şimdiki şubesi pasif olsa da
 * kalabilir). Yönetici şubeye bağlanmaz: bütün şubeleri görür, seçiciyle süzer. Müdürde şube ZORUNLU
 * (docs/ROLLER.md; veritabanı kısıtı users_manager_branch_ck). Personel mağaza ya da yurt dışı şubesinden şubesiz
 * yapılamaz; açık şubelerin hepsi öyleyken yeni personel şubesiz açılamaz (KP-56 kural a,
 * src/lib/perakende/magaza-yetkileri.ts › subesizHesapRet). `keep`: düzenlemede kişinin şimdiki şubesi (yeni hesapta
 * verilmez). Şubenin adı işlem geçmişi için döner. Şubelerle sınırlı yönetici (`me`) kişiyi yalnız kendi şubelerinden birine
 * yazar; şubesiz personel (bütün kafe şubeleri) yalnız o şubelerin hepsi onunsa.
 */
async function userBranch(me: KapsamKisisi, role: Role, branchId: string | null | undefined, keep?: string | null): Promise<{ id: string | null; name: string | null } | undefined> {
  // yönetici-kapsamı: muaf yönetici hesabını yalnız asıl yönetici yazar (requireAnaAdmin)
  if (!(BRANCH_ROLES as readonly Role[]).includes(role)) return { id: null, name: null };
  const required = (BRANCH_REQUIRED_ROLES as readonly Role[]).includes(role);
  if (branchId === undefined) {
    if (required && !keep) throw new UserError(MANAGER_BRANCH_REQUIRED);
    return undefined;
  }
  if (branchId) kapsamYazimKapisi(branchId, me);
  const branches = await listBranches();
  if (!branchId) {
    if (required) throw new UserError(MANAGER_BRANCH_REQUIRED);
    if (!yoneticiSubeyiGorur(me, null)) throw new UserError(STAFF_BRANCH_REQUIRED);
    const onceki = keep === undefined ? undefined : keep ? (branches.find((x) => x.id === keep) ?? null) : null;
    const ret = subesizHesapRet({ role, branchId: null, onceki, subeler: branches });
    if (ret) throw new UserError(ret);
    return { id: null, name: null };
  }
  const b = branches.find((x) => x.id === branchId && x.kind === "fiziksel" && (x.active || x.id === keep));
  if (!b) throw new UserError(dilli(kullaniciHata, (m) => m.subeYok));
  return { id: b.id, name: b.name };
}

/**
 * Rol seçimi: yalnız verilebilen roller (src/lib/roles.ts › ASSIGNABLE_ROLES). Muhasebeci 4 Aralık 2026'da kaldırıldı:
 * yeni hesaba ve rol değişikliğine verilemez
 */
const zRole = z.enum(ASSIGNABLE_ROLES, { message: zMetin(kullaniciHata, (m) => m.muhasebeciKalkti) });

/** Pencere açılırken okunan rol (eski hesabın kaldırılan rolü de olabilir; yalnız karşılaştırılır) */
const zSeenRole = z.enum(["admin", "manager", "staff", "accountant"]);

/** İşlem geçmişinde rolün adı: "müdür", "personel" */
const roleWord = (role: Role) => ROLES[role].toLocaleLowerCase("tr-TR");

/** Müdürün şubesi seçilmeden kayıt */
const MANAGER_BRANCH_REQUIRED = dilli(kullaniciHata, (m) => m.mudurunSubesi);
/** Şubelerle sınırlı yönetici şubesiz (bütün kafe şubelerinde çalışan) personel açamaz */
const STAFF_BRANCH_REQUIRED = dilli(kullaniciHata, (m) => m.personelinSubesi);

/** Şubelerle sınırlı yöneticinin açık şubesi yoksa aktif yapılsa da giremez: önce konsolda açık bir şube eklenir */
async function acikSubesiOlmali(u: { id: number; role: Role; branchScoped: boolean; email: string }) {
  const hesap = { role: u.role, branchScoped: u.branchScoped, asil: isAnaAdminEmail(u.email) };
  if (kapsamliHesapMi(hesap) && kapsamliYoneticiSubesiz(hesap, await kapsamSatirlari(u.id))) throw new UserError(KONSOL_METINLERI.AKTIF_SUBESIZ);
}

/** Kişinin dili (docs/DIL.md): yalnız değiştirildiyse gönderilir. Parola onayı ve pencerenin eski hâl denetimi dışında */
const zKisiDili = z.enum(["tr", "en"]).nullable().optional();

const userSchema = z.object({
  id: z.number().int().positive(),
  name: zText(dilli(authMetin, (m) => m.ad), 80),
  email: z.string().trim().toLowerCase().email(zMetin(authMetin, (m) => m.giris.eposta)),
  role: zRole,
  active: z.boolean(),
  branchId: zUserBranch,
  password: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined)),
  /** Yöneticilik verirken zorunlu: kişinin göreceği şubeler (docs/ROLLER.md › Şubelerle sınırlı yönetici); öbür kayıtlarda bakılmaz */
  kapsam: zKapsamSecimi.optional(),
  /** Düzenleme penceresi açılırken kişinin hâli: veritabanındakiyle tutmazsa kayıt reddedilir (YO-01) */
  seen: z.object({ name: z.string(), email: z.string(), role: zSeenRole, active: z.boolean(), branchId: z.string().nullable() }),
  locale: zKisiDili,
});

/** Pencere açıkken başka sekmede ya da başka bir yöneticinin yaptığı değişiklik eski formla geri yazılmasın */
const STALE_USER = dilli(kullaniciHata, (m) => m.buArada);

/**
 * Kullanıcıyı günceller (eklemek createUser'da). Kendi hesabınızın parolası ve e-postası burada değişmez, Hesabım'da
 * mevcut parolayla değişir: Hesabım'daki parola onayı buradan atlanamasın. Yönetici yapmak, yöneticilikten almak ya da
 * bir yöneticinin erişimini, e-postasını, parolasını değiştirmek işlemi yapanın kendi parolasını ister (needsStepUp;
 * önceki hâl veritabanından okunur): açık kalmış bir yönetici oturumu yönetici hesaplarını ele geçiremesin. Ad
 * değişikliği ve personel işleri sormaz. Başkasına parola verildiyse "Giriş bilgileri"nin e-posta düğmesi için mühürlü
 * kopya döner (accessMailHandle). Pencerenin açıldığı andaki ad, e-posta, rol, erişim ve şube (`seen`) veritabanındakiyle
 * tutmazsa yazılmaz: eski form bu arada yapılan değişikliği sessizce geri almasın (YO-01). Listedeki anahtar
 * setUserActive'i kullanır. Asıl yöneticinin hesabı korunur (docs/ROLLER.md › Asıl yönetici): başka yönetici onun
 * e-postasını, parolasını, rolünü ve erişimini değiştiremez (adı değişebilir); hiçbir hesabın adresi asıl yöneticinin
 * adresine çevrilemez. Yönetici hesabı (önceki ya da yeni rol yönetici): rol, erişim, e-posta ya da parola değişiyorsa
 * yalnız asıl yönetici (yöneticilik vermek, almak, yöneticinin hesabını değiştirmek); yalnız ad serbest. Yöneticilik
 * verirken göreceği şubeler seçilmiş olmalı (`kapsam`; seçilmemişse ret, sessizce bütün şubeler olmaz) ve aynı işlemde
 * yazılır; yöneticilik alınırken şube satırları ve bayrak aynı işlemde gider. Var olan yöneticinin şubeleri burada
 * değişmez (src/server/actions/yonetici-kapsami.ts).
 */
export async function saveUser(input: z.input<typeof userSchema>, confirm?: StepUpConfirm) {
  return attempt(async () => {
    const konsol = await getYonetimUser();
    const me = konsol ?? (await requireAdmin("sube"));
    const data = userSchema.parse(input);
    if (data.password) {
      const problem = passwordProblem(data.password, data.email);
      if (problem) throw new UserError(problem);
    }
    const db = getDb();
    const [current] = await db.select({ email: s.users.email, role: s.users.role, active: s.users.active, branchId: s.users.branchId }).from(s.users).where(eq(s.users.id, data.id)).limit(1);
    if (current) {
      hesapKapisi(me, current);
      const touches = current.email !== data.email || Boolean(data.password) || current.role !== data.role || current.active !== data.active;
      const guarded = touches ? asilHesapRet(me, current, "hesapDuzenleme") : null;
      if (guarded) throw new UserError(guarded);
      // Yönetici hesabı: yalnız ad değişikliği serbest, gerisi asıl yöneticinin (parola sorusundan önce)
      const is = touches ? yoneticiDuzenlemeIsi(current.role, data.role) : null;
      if (is) await requireAnaAdmin(is);
      const address = asilAdresRet({ next: data.email, before: current.email });
      if (address) throw new UserError(address);
    }
    const [{ dup }] = await db
      .select({ dup: count() })
      .from(s.users)
      .where(and(eq(s.users.email, data.email), ne(s.users.id, data.id)));
    if (dup > 0) throw new UserError(dilli(authMetin, (m) => m.hesap.epostaKayitli));
    // yönetici-kapsamı: muaf kendi satırı; şubelerle sınırlı yönetici hesapKapisi'nda durur
    if (data.id === me.id && (data.role !== "admin" || !data.active)) throw new UserError(dilli(kullaniciHata, (m) => m.kendiYetkiniz));
    // yönetici-kapsamı: muaf son etkin yönetici sayımı, kişinin yetkisi değil
    if (data.role !== "admin" || !data.active) {
      const [{ n }] = await db
        .select({ n: count() })
        .from(s.users)
        .where(and(eq(s.users.role, "admin"), eq(s.users.active, true), ne(s.users.id, data.id)));
      if (n === 0) throw new UserError(dilli(kullaniciHata, (m) => m.sonYonetici));
    }
    const [before] = await db.select().from(s.users).where(eq(s.users.id, data.id)).limit(1);
    if (!before) throw new UserError(dilli(kullaniciHata, (m) => m.bulunamadi));
    const { seen } = data;
    if (
      before.name !== seen.name ||
      before.email !== seen.email ||
      before.role !== seen.role ||
      before.active !== seen.active ||
      (before.branchId ?? null) !== seen.branchId
    ) {
      refresh();
      throw new UserError(STALE_USER);
    }
    if (data.id === me.id && (data.password || data.email !== before.email)) throw new UserError(dilli(kullaniciHata, (m) => m.kendiGirisiniz));
    const branch = await userBranch(me, data.role, data.branchId, before.branchId);
    const yoneticiOluyor = !yoneticiHesabi(before.role) && yoneticiHesabi(data.role);
    const yoneticilikAlinir = yoneticiHesabi(before.role) && !yoneticiHesabi(data.role);
    // yönetici-kapsamı: tam-kutuk yöneticilik verilirken kapsam seçimi (yalnız asıl yönetici)
    const kutuk = yoneticiOluyor ? await listBranchesTam() : [];
    const kapsam = yoneticiOluyor ? gecerliKapsam(data.kapsam, kutuk) : null;
    if (yoneticiHesabi(data.role) && data.active && !before.active && !yoneticiOluyor) await acikSubesiOlmali(before);
    // Bütün denetimlerden sonra, ilk yazımdan önce: başarısız olacak işlem için parola sorulmaz
    const change: StepUpCase = { kind: "save", before, after: { role: data.role, active: data.active, email: data.email, password: Boolean(data.password) } };
    if (needsStepUp(change)) await requireStepUp(me, confirm, `${stepUpWhat(change)}: ${before.email}`);
    // Parola, rol ya da erişim değişince o kullanıcının açık oturumları kapanır
    const revoke = Boolean(data.password) || before.role !== data.role || before.active !== data.active;
    const passwordHash = data.password ? await hashPassword(data.password) : null;
    const { after, ayrilan } = await db.transaction(async (tx) => {
      // Hesap eski adresi bırakmadan önce: kapsamı hesabından okunur
      const ayrilan = before.email !== data.email ? await sinirliAdresiKapat(tx, before.email) : { sinirli: false, kapandi: false };
      const [u] = await tx
        .update(s.users)
        .set({
          name: data.name,
          email: data.email,
          role: data.role,
          active: data.active,
          ...(branch ? { branchId: branch.id } : {}),
          // Bayrak rolle aynı güncellemede (veritabanı kısıtı users_branch_scoped_ck: yalnız yönetici sınırlanır)
          ...(kapsam ? { branchScoped: kapsam.tur === "secili" } : {}),
          ...(yoneticilikAlinir ? { branchScoped: false } : {}),
          ...(data.locale === undefined ? {} : { locale: data.locale }),
          ...(passwordHash ? { passwordHash, failedLogins: 0, lockedUntil: null } : {}),
          ...(revoke ? { sessionVersion: sql`${s.users.sessionVersion} + 1` } : {}),
        })
        .where(eq(s.users.id, data.id))
        .returning();
      if (kapsam) await kapsamSatirlariniYaz(tx, data.id, kapsam, me.id);
      if (yoneticilikAlinir) await tx.delete(s.userBranchScopes).where(eq(s.userBranchScopes.userId, data.id));
      return { after: u, ayrilan };
    });
    // Bekleyen davet / sıfırlama bağlantıları artık çalışmaz: parolayı yönetici belirlediyse, giriş e-postası
    // değiştiyse (bağlantı eski ya da yanlış yazılmış adrese gitmiş olabilir) ya da hesap pasif yapıldıysa (yeniden
    // aktif yapılınca eski bağlantı canlanmasın)
    if (data.password || before.email !== data.email || (before.active && !data.active)) await expireUserTokens(data.id);
    // Personelken (parola sorulmadan) oluşturulan bağlantı yönetici girişine dönüşmesin: yöneticiye yeni bağlantı
    // createAccessLink'te parolayla oluşturulur
    // yönetici-kapsamı: muaf yöneticilik verilirken bağlantı kapanır
    if (before.role !== "admin" && data.role === "admin") await expireUserTokens(data.id);
    // Kendi adını buradan değiştiren yönetici bu cihazda oturumda kalır (ad oturum çerezinde de duruyor). Konsoldan
    // gelen istekte panel oturumu açılmaz (konsol çerezi ayrı; panel çerezi konsolun adresine yazılmasın)
    if (after && after.id === me.id && !konsol) await startSession(after);
    const branchChanged = branch && branch.id !== (before.branchId ?? null);
    await logActivity(
      me,
      "Kullanıcı güncellendi",
      // yönetici-kapsamı: muaf işlem geçmişinin metni
      `${data.name} (${roleWord(data.role)})${branchChanged && (BRANCH_ROLES as readonly Role[]).includes(data.role) ? ` · şube ${branch.name ?? "bütün şubeler"}` : ""}${kapsam ? ` · gördüğü şubeler: ${kapsamSecimiAdi(kapsam, kutuk, "tr")}` : ""}`,
    );
    refresh();
    // Yeni adres listede (hesap e-posta almıyorsa) ve eski adres listede kaldıysa (artık hiçbir hesabın değil): ikisi de
    const renamed = before.email !== data.email ? await oldAddressListNotice({ name: data.name, email: before.email }, Boolean(blockReasonOf(before) || blockReasonOf(data)), "rename", ayrilan) : null;
    const notice = [await listNotice(data), renamed].filter(Boolean).join(" ") || null;
    // Parola değiştiyse "Giriş bilgileri" penceresinin mesajı kişinin markasıyla ve dilinde (mağaza personelinde L'Affogato geçmez)
    return { handle: data.password ? accessMailHandle(data.id, data.password) : null, notice, ...(data.password ? { ...markaAlani(await hesapMarkasi(data.id)), ...dilAlani(await iletiDiliOf(data.id)) } : {}) };
  });
}

/**
 * Listedeki aktif / pasif anahtarı: yalnız erişim değişir; ad, e-posta ve rol veritabanında olduğu gibi kalır. Önceden
 * anahtar saveUser'a satırın sayfa açıldığı andaki ad, e-posta ve rolünü gönderiyordu: liste açıkken başka sekmede
 * yapılan değişiklik sessizce geri yazılıyor, bu arada yönetici yapılan kişi personele düşüyordu (denetim YO-01).
 * Parola kuralı veritabanındaki role bakar: kişi bu arada yönetici yapıldıysa parola sorulur. İstenen hâl zaten
 * yazılmışsa (başka sekmede) hiçbir şey değişmez, liste yenilenir. Yönetici hesabını pasif ya da yeniden aktif yapmak
 * yalnız asıl yöneticinin.
 */
export async function setUserActive(id: number, active: boolean, confirm?: StepUpConfirm) {
  return attempt(async () => {
    const me = (await getYonetimUser()) ?? (await requireAdmin("sube"));
    const userId = z.number().int().positive().parse(id);
    const next = z.boolean().parse(active);
    if (userId === me.id) throw new UserError(dilli(kullaniciHata, (m) => m.kendiPasif));
    const db = getDb();
    const [before] = await db.select().from(s.users).where(eq(s.users.id, userId)).limit(1);
    if (!before) throw new UserError(dilli(kullaniciHata, (m) => m.bulunamadi));
    hesapKapisi(me, before);
    const guarded = asilHesapRet(me, before, "hesapErisimi");
    if (guarded) throw new UserError(guarded);
    if (yoneticiHesabi(before.role)) await requireAnaAdmin("yoneticiErisimi");
    if (before.active === next) {
      refresh();
      return { notice: null };
    }
    // Kaldırılan rolün (muhasebeci) eski hesabı yeniden aktif yapılamaz: önce yeni bir rol seçilir (Düzenle)
    if (next && isRetiredRole(before.role)) throw new UserError(dilli(kullaniciHata, (m) => m.muhasebeciKalkti));
    if (next) await acikSubesiOlmali(before);
    // yönetici-kapsamı: muaf hedef yönetici: yalnız asıl yönetici (requireAnaAdmin)
    if (!next && before.role === "admin") {
      const [{ n }] = await db
        .select({ n: count() })
        .from(s.users)
        .where(and(eq(s.users.role, "admin"), eq(s.users.active, true), ne(s.users.id, userId)));
      if (n === 0) throw new UserError(dilli(kullaniciHata, (m) => m.sonYonetici));
    }
    const change: StepUpCase = { kind: "save", before, after: { role: before.role, active: next, email: before.email, password: false } };
    if (needsStepUp(change)) await requireStepUp(me, confirm, `${stepUpWhat(change)}: ${before.email}`);
    // Erişim değişince açık oturumlar kapanır; okunan hâl bu arada değiştiyse (aynı anda iki sekme) yazılmaz
    const [after] = await db
      .update(s.users)
      .set({ active: next, sessionVersion: sql`${s.users.sessionVersion} + 1` })
      .where(and(eq(s.users.id, userId), eq(s.users.active, before.active)))
      .returning();
    refresh();
    if (!after) return { notice: null };
    // Pasif yapılınca bekleyen davet / sıfırlama bağlantısı iptal (yeniden aktif yapılınca eski bağlantı canlanmasın)
    if (!next) await expireUserTokens(userId);
    await logActivity(me, next ? "Kullanıcı yeniden aktif yapıldı" : "Kullanıcı pasif yapıldı", `${after.name} (${roleWord(after.role)})`);
    return { notice: await listNotice(after) };
  });
}

const createSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("password"),
    name: zText(dilli(authMetin, (m) => m.ad), 80),
    email: z.string().trim().toLowerCase().email(zMetin(authMetin, (m) => m.giris.eposta)),
    role: zRole,
    active: z.boolean(),
    branchId: zUserBranch,
    kapsam: zKapsamSecimi.optional(),
    password: z.string().max(200, zMetin(authMetin, (m) => m.parola.enFazla)),
    locale: zKisiDili,
  }),
  z.object({
    mode: z.literal("invite"),
    name: zText(dilli(authMetin, (m) => m.ad), 80),
    email: z.string().trim().toLowerCase().email(zMetin(authMetin, (m) => m.giris.eposta)),
    role: zRole,
    active: z.literal(true, { message: zMetin(kullaniciHata, (m) => m.davetliAktif) }),
    branchId: zUserBranch,
    kapsam: zKapsamSecimi.optional(),
    locale: zKisiDili,
  }),
]);

/**
 * Yeni kullanıcı: parolayı yönetici belirler ("password") ya da kişi tek kullanımlık davet bağlantısından kendisi
 * belirler ("invite", 72 saat; o zamana kadar parola alanında hiçbir parolayla eşleşmeyen işaret durur).
 * Dönen veri "Giriş bilgileri" penceresini doldurur; parola geri gönderilmez (pencere zaten biliyor). Yönetici
 * eklemek (aktif ya da pasif, parolalı ya da davetli) yalnız asıl yöneticinin ve işlemi yapanın kendi parolasını ister.
 * Asıl yöneticinin adresiyle hiçbir koşulda hesap açılamaz. Yönetici açarken göreceği şubeler (`kapsam`) seçilmiş
 * olmalı: "Bütün şubeler" ya da seçili şubeler; seçilmemişse ret. Hesap satırı ve şube satırları tek işlemde yazılır:
 * şubelerle sınırlı yönetici bir an bile bütün şubeleri görmez, şubeleri yazılamazsa hesap da açılmaz.
 */
export async function createUser(input: z.input<typeof createSchema>, confirm?: StepUpConfirm) {
  return attempt(async (): Promise<AccessInfo> => {
    const me = (await getYonetimUser()) ?? (await requireAdmin("sube"));
    const data = createSchema.parse(input);
    if (yoneticiHesabi(data.role)) await requireAnaAdmin("yoneticiAcma");
    if (data.mode === "password") {
      const problem = passwordProblem(data.password, data.email);
      if (problem) throw new UserError(problem);
    }
    const db = getDb();
    const [{ dup }] = await db.select({ dup: count() }).from(s.users).where(eq(s.users.email, data.email));
    // Asıl yöneticinin adresiyle hesap açılamaz, o hesap yokken de (docs/ROLLER.md › Asıl yönetici)
    const address = asilAdresRet({ next: data.email, before: null });
    if (address) throw new UserError(address);
    if (dup > 0) throw new UserError(dilli(authMetin, (m) => m.hesap.epostaKayitli));
    const branch = await userBranch(me, data.role, data.branchId ?? null);
    // yönetici-kapsamı: tam-kutuk yeni yöneticinin kapsam seçimi (yalnız asıl yönetici)
    const kutuk = yoneticiHesabi(data.role) ? await listBranchesTam() : [];
    const kapsam = yoneticiHesabi(data.role) ? gecerliKapsam(data.kapsam, kutuk) : null;
    const change: StepUpCase = { kind: "create", role: data.role };
    if (needsStepUp(change)) await requireStepUp(me, confirm, `${stepUpWhat(change)}: ${data.email}`);
    const passwordHash = data.mode === "password" ? await hashPassword(data.password) : INVITE_PASSWORD_HASH;
    const u = await db.transaction(async (tx) => {
      const [yeni] = await tx
        .insert(s.users)
        .values({ name: data.name, email: data.email, role: data.role, active: data.active, branchId: branch?.id ?? null, passwordHash, branchScoped: kapsam?.tur === "secili", ...(data.locale ? { locale: data.locale } : {}) })
        .returning({ id: s.users.id, name: s.users.name, email: s.users.email });
      if (kapsam) await kapsamSatirlariniYaz(tx, yeni.id, kapsam, me.id);
      return yeni;
    });
    await logActivity(
      me,
      data.mode === "invite" ? "Kullanıcı davet edildi" : "Kullanıcı eklendi",
      `${data.name} (${roleWord(data.role)})${branch?.name ? ` · ${branch.name}` : ""}${kapsam ? ` · gördüğü şubeler: ${kapsamSecimiAdi(kapsam, kutuk, "tr")}` : ""}`,
    );
    refresh();
    const notice = (await listNotice(data)) ?? undefined;
    // Mağazaya ya da yurt dışı şubesine kilitli kişinin mesajında L'Affogato geçmez
    const marka = await hesapMarkasi(u.id);
    if (data.mode === "password") return { kind: "password", userId: u.id, name: u.name, email: u.email, loginUrl: `${appUrl()}/giris`, handle: accessMailHandle(u.id, data.password), notice, ...markaAlani(marka), ...dilAlani(await iletiDiliOf(u.id)) };
    const { raw, expiresAt } = await issueUserToken(u.id, "invite", TOKEN_HOURS.invite);
    return { ...linkAccessInfo(appUrl(), u, "invite", raw, expiresAt, marka, await iletiDiliOf(u.id)), notice };
  });
}

/**
 * Kullanıcıyı kalıcı olarak siler (yanlış e-postayla eklenen ya da daveti hiç kabul edilmeyen kişi için).
 * İşlem geçmişindeki satırları adıyla durur. Kendinizi ve son aktif yöneticiyi silemezsiniz. Yönetici silmek (davetli
 * ve pasif de) yalnız asıl yöneticinin ve işlemi yapanın kendi parolasını ister. Maaşlar'da bir satıra bağlı hesap (biten satır da) silinmez, pasif
 * yapılır (denetim bulgusu 47: bağlantı boşalınca part-time'ın geçmiş ücreti 0'a düşerdi); denetim ve silme maaş satırı
 * bağlantılarının kilidi altında, tek işlemde.
 */
export async function deleteUser(id: number, confirm?: StepUpConfirm) {
  return attempt(async () => {
    const me = (await getYonetimUser()) ?? (await requireAdmin("sube"));
    const userId = z.number().int().positive().parse(id);
    if (userId === me.id) throw new UserError(dilli(kullaniciHata, (m) => m.kendiSilme));
    const db = getDb();
    const [u] = await db.select({ id: s.users.id, name: s.users.name, email: s.users.email, role: s.users.role, active: s.users.active, branchId: s.users.branchId }).from(s.users).where(eq(s.users.id, userId)).limit(1);
    if (!u) throw new UserError(dilli(kullaniciHata, (m) => m.bulunamadi));
    hesapKapisi(me, u);
    const guarded = asilHesapRet(me, u, "hesapSilme");
    if (guarded) throw new UserError(guarded);
    if (yoneticiHesabi(u.role)) await requireAnaAdmin("yoneticiSilme");
    // yönetici-kapsamı: muaf hedef yönetici: yalnız asıl yönetici (requireAnaAdmin)
    if (u.role === "admin" && u.active) {
      const [{ n }] = await db
        .select({ n: count() })
        .from(s.users)
        .where(and(eq(s.users.role, "admin"), eq(s.users.active, true), ne(s.users.id, userId)));
      if (n === 0) throw new UserError(dilli(kullaniciHata, (m) => m.sonYonetici));
    }
    // Parola sorulmadan önce (yönetici hesabında); kesin denetim aşağıda kilit altında
    const linked = await staffLinkedTo(db, userId);
    if (linked.length) throw new UserError(ikiDilde((dil) => linkedDeleteText(linked, dil)));
    const change: StepUpCase = { kind: "delete", targetRole: u.role };
    if (needsStepUp(change)) await requireStepUp(me, confirm, `${stepUpWhat(change)}: ${u.email}`);
    const ayrilan = await db.transaction(async (tx) => {
      // Bağlanmakta olan hesap da görülür: saveStaff aynı kilidi tutar (lockStaffLinks)
      await lockStaffLinks(tx);
      const now = await staffLinkedTo(tx, userId);
      if (now.length) throw new UserError(ikiDilde((dil) => linkedDeleteText(now, dil)));
      const sonuc = await sinirliAdresiKapat(tx, u.email);
      await tx.delete(s.users).where(eq(s.users.id, userId));
      return sonuc;
    });
    await logActivity(me, "Kullanıcı silindi", `${u.name} (${u.email})`);
    refresh();
    // Personel ya da pasif hesabın adresi listede kaldıysa artık hesabı yok: e-posta ona gider, yönetici uyarılır
    return { notice: await oldAddressListNotice(u, Boolean(blockReasonOf(u)), "delete", ayrilan) };
  });
}

/**
 * Telefonunu kaybeden kullanıcının iki adımlı doğrulamasını kapatır (yeniden kendisi kurar); oturumları kapanır.
 * Kendi iki adımlınız Hesabım'da parolayla kapanır. Yöneticininkini sıfırlamak yalnız asıl yöneticinin ve işlemi yapanın
 * kendi parolasını ister: sıfırlama bağlantısından sonra yönetici hesabını koruyan iki adımlı doğrulamadır.
 */
export async function resetUserTwoFactor(id: number, confirm?: StepUpConfirm) {
  return attempt(async () => {
    const me = (await getYonetimUser()) ?? (await requireAdmin("sube"));
    const userId = z.number().int().positive().parse(id);
    if (userId === me.id) throw new UserError(dilli(kullaniciHata, (m) => m.kendiIkiAdim));
    const db = getDb();
    const [target] = await db.select({ email: s.users.email, role: s.users.role, branchId: s.users.branchId }).from(s.users).where(eq(s.users.id, userId)).limit(1);
    if (!target) throw new UserError(dilli(kullaniciHata, (m) => m.bulunamadi));
    hesapKapisi(me, target);
    const guarded = asilHesapRet(me, target, "hesapIkiAdim");
    if (guarded) throw new UserError(guarded);
    if (yoneticiHesabi(target.role)) await requireAnaAdmin("yoneticiIkiAdim");
    const change: StepUpCase = { kind: "2fa", targetRole: target.role };
    if (needsStepUp(change)) await requireStepUp(me, confirm, `${stepUpWhat(change)}: ${target.email}`);
    const [u] = await db
      .update(s.users)
      .set({ totpEnabled: false, totpSecret: null, totpLastStep: null, recoveryCodes: null, sessionVersion: sql`${s.users.sessionVersion} + 1` })
      .where(eq(s.users.id, userId))
      .returning();
    if (!u) throw new UserError(dilli(kullaniciHata, (m) => m.bulunamadi));
    await logActivity(me, "İki adımlı doğrulama sıfırlandı", u.email);
    refresh();
    return null;
  });
}

/**
 * Hatalı denemeler yüzünden kilitlenen hesabı açar: hesabın kilidi ve bilinen cihazların kendi kilitleri (sayaçlarıyla
 * birlikte; src/server/auth/login-locks.ts). Kişi kendi tarayıcısında 10 kez yanlış parola girince kilit yalnız
 * cihazın satırına yazılır; önceden yönetici bunu ne görebiliyor ne açabiliyordu (denetim YO-03). Yöneticinin kilidini
 * yalnız asıl yönetici açar, kendi parolasıyla (kilit kaba kuvvete karşı koruyordur; açık kalmış bir konsol oturumu tek
 * dokunuşla kaldıramasın). Personelin ve müdürün kilidi bugünkü gibi tek dokunuş.
 */
export async function unlockUser(id: number, confirm?: StepUpConfirm) {
  return attempt(async () => {
    const me = (await getYonetimUser()) ?? (await requireAdmin("sube"));
    const userId = z.number().int().positive().parse(id);
    const db = getDb();
    const [target] = await db.select({ email: s.users.email, role: s.users.role, branchId: s.users.branchId }).from(s.users).where(eq(s.users.id, userId)).limit(1);
    if (!target) throw new UserError(dilli(kullaniciHata, (m) => m.bulunamadi));
    hesapKapisi(me, target);
    const guarded = asilHesapRet(me, target, "hesapKilidi");
    if (guarded) throw new UserError(guarded);
    if (yoneticiHesabi(target.role)) await requireAnaAdmin("yoneticiKilidi");
    const change: StepUpCase = { kind: "unlock", targetRole: target.role };
    if (needsStepUp(change)) await requireStepUp(me, confirm, `${stepUpWhat(change)}: ${target.email}`);
    const [u] = await db.update(s.users).set({ failedLogins: 0, lockedUntil: null }).where(eq(s.users.id, userId)).returning({ email: s.users.email });
    if (!u) throw new UserError(dilli(kullaniciHata, (m) => m.bulunamadi));
    await db.delete(s.loginDeviceLocks).where(eq(s.loginDeviceLocks.userId, userId));
    await logActivity(me, "Hesap kilidi açıldı", u.email);
    refresh();
    return null;
  });
}

/** Kullanıcının bütün cihazlardaki oturumlarını kapatır (yöneticininkini yalnız asıl yönetici, kendi parolasıyla) */
export async function signOutUserEverywhere(id: number, confirm?: StepUpConfirm) {
  return attempt(async () => {
    const me = (await getYonetimUser()) ?? (await requireAdmin("sube"));
    const userId = z.number().int().positive().parse(id);
    if (userId === me.id) throw new UserError(dilli(kullaniciHata, (m) => m.kendiOturum));
    const [target] = await getDb().select({ email: s.users.email, role: s.users.role, branchId: s.users.branchId }).from(s.users).where(eq(s.users.id, userId)).limit(1);
    if (!target) throw new UserError(dilli(kullaniciHata, (m) => m.bulunamadi));
    hesapKapisi(me, target);
    const guarded = asilHesapRet(me, target, "hesapOturumlari");
    if (guarded) throw new UserError(guarded);
    if (yoneticiHesabi(target.role)) await requireAnaAdmin("yoneticiOturumlari");
    const change: StepUpCase = { kind: "signout", targetRole: target.role };
    if (needsStepUp(change)) await requireStepUp(me, confirm, `${stepUpWhat(change)}: ${target.email}`);
    const [u] = await getDb()
      .update(s.users)
      .set({ sessionVersion: sql`${s.users.sessionVersion} + 1` })
      .where(eq(s.users.id, userId))
      .returning({ email: s.users.email });
    if (!u) throw new UserError(dilli(kullaniciHata, (m) => m.bulunamadi));
    await logActivity(me, "Oturumlar kapatıldı", u.email);
    refresh();
    return null;
  });
}
