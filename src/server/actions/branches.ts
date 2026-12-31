"use server";

import { and, eq, isNull, sql, type AnyColumn, type SQL, type Table } from "drizzle-orm";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";

import { BRANCH_FEATURES, branchFeatures, featureChangeError, isBranchFeature, siteBagli, withFeature } from "@/lib/branch-features";
import { ASILPOS_GROUP, BRANCH_IDENTITY_GROUP, BRANCH_IDENTITY_MAX, BRANCH_SETTING_GROUPS, identityText } from "@/lib/branch-settings/groups";
import {
  BRANCH_EMAIL_TAKEN,
  BRANCH_KINDS,
  BRANCH_NAME_MAX,
  BRANCH_POS_SOURCES,
  branchChangeError,
  branchEmailTaken,
  branchIdError,
  branchSourceError,
  BRANCH_COOKIE,
  epostaGecerli,
  ALL_BRANCHES,
  parseBranchScope,
  posRateError,
  type BranchKind,
  type BranchPosSource,
} from "@/lib/branches";
import { anaAdminEmail } from "@/lib/asil-yonetici";
import type { Dil } from "@/lib/dil";
import { cozHata, dilli, ikiDilde, zMetin, type DilliMetin } from "@/lib/dil/hata";
import { epostaNedeni } from "@/lib/staff-errors";
import { kasaHata } from "@/lib/kasa-hata-metin";
import { subeAcmaRet } from "@/lib/sube-acma-metin";
import { subeAyarHata } from "@/lib/sube-ayar-hata-metin";
import { subeIslemHata } from "@/lib/sube-islem-hata-metin";
import { subeKuralHata } from "@/lib/sube-liste-metin";
import { adOnayiTutar, geriAlmaHatasi, KAPALI_AY_ENGELI, kaliciSilmeHatasi, SILINENLERDE_CAKISMA, silmeYolu, tasimaHatasi } from "@/lib/sube-silme";
import { kaliciSilmeEngelMetin, subeSilmeMetin } from "@/lib/sube-silme-metin";
import { kurulumHesabiBaglanir, seciciSubeleri } from "@/lib/perakende/magaza-yetkileri";
import { KAPSAM_METINLERI, kapsamliMi, OBUR_SUBE } from "@/lib/yonetici-kapsami";
import { profilDegisiyor } from "@/lib/asilpos/profil";
import {
  IS_TURLERI,
  isTuruOf,
  kimlikZorunlu,
  subeHesapAdi,
  paraBirimiOf,
  SAHIPLIKLER,
  sektorHatasi,
  siraliOzellikler,
  subeAcilabilir,
  subeAcilamazMetni,
  SUBE_DILLERI,
  ULKE_KODLARI,
  ulkeCevrilemezMetni,
  ulkeOf,
  varsayilanProfilde,
  yeniSubeOzellikleri,
  type IsTuru,
  type Sahiplik,
  type SubeDili,
  type Ulke,
} from "@/lib/sube-tipi";
import { ESKI_KASA_KAYNAGI } from "@/lib/asilpos/eski-adlar";
import { ilkPersonelRet } from "@/lib/asilpos/ilk-personel-metin";
import { ILK_PERSONEL_ROLLERI, ilkPersonelHatasi, rolEtiketi, type IlkPersonel, type IlkPersonelRolu } from "@/lib/asilpos/kasa-acilis";
import { YENI_KURULUM_ONEKI, yeniKurulumOnayi } from "@/lib/asilpos/kasa-durumu";
import { uzaktanDurumu, type UzaktanDurumu } from "@/lib/asilpos/uzaktan-anahtari";
import { currentMonthTR } from "@/lib/calc/engine";
import { POS_RATE_KEY } from "@/lib/month-settings";
import { POS_OFF_CONFIRM_PREFIX } from "@/lib/pos/tills";
import type { StepUpConfirm } from "@/lib/step-up";
import { getYonetimUser, requireAdmin, requireAnaAdmin, requireUser } from "@/server/auth/dal";
import { requireStepUp } from "@/server/auth/step-up";
import { INVITE_PASSWORD_HASH, TOKEN_HOURS } from "@/server/auth/tokens";
import { issueUserToken } from "@/server/auth/user-tokens";
import { mailReleased, releaseTill } from "@/server/asilpos/acilis";
import { saveIlkPersonel } from "@/server/asilpos/ilk-personel";
import { loadKasaDurumu, writeHazirlik } from "@/server/asilpos/kasa-durumu";
import { issueInstallCode, revokePendingInstalls, sendInstallMail } from "@/server/asilpos/kurulum";
import { yeniSubeKipiniYaz } from "@/server/asilpos/menu";
import { gorunurSubeler, kutukDegisti, staffBranchLock } from "@/server/branch-scope";
import { branchSettingsCloseError, putBranchSetting, resolveBranchSetting } from "@/server/branch-settings";
import { branchUsageCount, getBranch, listBranches, listBranchesTam } from "@/server/branches";
import { gorunenSubeAdi, kapsamKaydiKapisi } from "@/server/kapsam-kosulu";
import { closedMonthsLocked } from "@/server/closed-period";
import { getDb, schema as s } from "@/server/db";
import { iletiDiliOf, istekDili } from "@/server/dil";
import { applySettingChange, settingValueAt } from "@/server/setting-versions";
import { dropStaffDocFiles } from "@/server/staff-docs";
import { subeninKapaliAylari } from "@/server/sube-kapali-ay";
import { forgetPosBranches, asilposInUse } from "@/server/asilpos/branch";
import { ikiDilliEngeller, kaliciSilmeOnizleme, kaliciSilmeUygula, type KaliciSilmeOnizleme } from "@/server/sube-kalici-silme";
import { canliTaslakKosulu } from "@/server/perakende/ice-aktarma";
import { katalogSatiriVar } from "@/server/perakende/katalog";
import { rafOzelligiIsareti } from "@/server/perakende/raf-yeri";
import { stokBelgesiVar } from "@/server/perakende/stok-belgesi";
import { bekleyenTutarliIstek } from "@/server/staff-requests/branch";

import { canliHata } from "./canli-hata-metin";
import { logActivity } from "./log";
import { attempt, UserError, zDate, zSettingEffective, zText } from "./util";

// Şube ve kanal yönetimi (ladmin › Şubeler; Yönetim konsolu › Şubeler ve kasalar; docs/SUBE.md). Yalnız yönetici;
// şubeyi açmak, kapatmak, silmek, kasa programını değiştirmek ve kasa kurmak yalnız asıl yöneticide ve yalnız Yönetim
// konsolunun oturumuyla (requireAnaAdmin; docs/ROLLER.md › Asıl yönetici, docs/planlar/yonetim-konsolu.md › K-C): asıl
// yönetici ladmin'den gelirse "Bu iş Yönetim konsolunda yapılır". Kimlik veriye yazılır: eklendikten sonra değişmez. Kurallar saf dosyada (src/lib/branches.ts) ve
// tests/subeler.test.ts onları doğrudan çalıştırır; buradaki eylemler yalnız yetki, doğrulama, yazma ve işlem geçmişi.
// "use server" dosyasındaki her dışa açık işlev bir uçtur.

const kind = z.enum(BRANCH_KINDS as unknown as [BranchKind, ...BranchKind[]], { message: zMetin(subeAcmaRet, (m) => m.secin.tur) });
const posSource = z.preprocess(
  // Eski sekmenin formu eski değeri gönderebilir (ad değişikliği; ESKI_KASA_KAYNAGI): yenisine çevrilir
  (v) => (v === ESKI_KASA_KAYNAGI ? "asilpos" : v),
  z.enum(BRANCH_POS_SOURCES as unknown as [BranchPosSource, ...BranchPosSource[]], {
    message: zMetin(subeAcmaRet, (m) => m.secin.kasa),
  }),
);
const openedOn = zDate.nullish().transform((v) => v ?? null);
/**
 * Banka POS komisyon oranı (0,02 = %2; branches.pos_rate). İsteğe bağlı: verilmezse eklemede veritabanının varsayılanı
 * (%2), düzenlemede eski değer kalır. Yalnız yönetici (eylemler requireAdmin); banka POS komisyonu şube şube bu oranla
 */
const posRate = z
  .number({ message: subeKuralHata.tr.oranYazin })
  .optional()
  .superRefine((v, ctx) => {
    const hata = v === undefined ? null : posRateError(v, "tr");
    if (hata) ctx.addIssue({ code: "custom", message: hata });
  });
/** Alanın adı iki dilde ("Şube adı gerekli" / "Branch name is required") */
const SUBE_ADI = { tr: "Şube adı", en: "Branch name" }; // dil-sabit: iki dilde yan yana
const scopeInput = z.object({ scope: z.string().trim().max(24) });

/** Şubenin e-postası (isteğe bağlı): verilirse şube hesabı açılır ve AsilPOS kurulum bağlantısı gider */
const branchEmail = z
  .string()
  .trim()
  .toLowerCase()
  .optional()
  .transform((v) => v || null)
  .refine((v) => v === null || epostaGecerli(v), { message: subeAyarHata.tr.sube.epostaGecersiz });

/**
 * İlk personel (patron, müdür, barista: ad + PIN; docs/ASILPOS.md › Kasa açılışı › İlk personel). Kural saf dosyada
 * (ilkPersonelHatasi); PIN hiçbir hata metninde, işlem geçmişinde ya da yanıtta geçmez
 */
const personelInput = z
  .array(
    z.object({
      rol: z.enum(ILK_PERSONEL_ROLLERI.map((r) => r.rol) as [IlkPersonelRolu, ...IlkPersonelRolu[]], { message: zMetin(ilkPersonelRet, (m) => m.rolYok) }),
      ad: z.string().max(200),
      pin: z.string().max(20),
      // Kasadaki dili (isteğe bağlı; docs/ASILPOS.md › İlk personel)
      dil: z.enum(["tr", "en"]).optional(),
    }),
  )
  .max(ILK_PERSONEL_ROLLERI.length)
  .transform((list) => list.map((p) => ({ rol: p.rol, ad: p.ad.trim(), pin: p.pin.trim(), ...(p.dil ? { dil: p.dil } : {}) })));

/** İlk personeli denetler (boş liste: bölüm boş bırakıldı) */
function checkPersonel(list: IlkPersonel[]): IlkPersonel[] {
  if (!list.length) return list;
  const hata = ilkPersonelHatasi(list);
  if (hata) throw new UserError(hata);
  return list;
}

/** İşlem geçmişi satırı: yalnız roller ("Patron, Müdür, Barista"); ad ve PIN yazılmaz */
const rollerMetni = (list: readonly IlkPersonel[]) => list.map((p) => rolEtiketi(p.rol, "tr")).join(", ");

// ---------------------------------------------------------------- Şube profili (KP-2, KP-43, KP-44; src/lib/sube-tipi.ts)

const ulke = z.enum(ULKE_KODLARI as unknown as [Ulke, ...Ulke[]], { message: zMetin(subeAcmaRet, (m) => m.secin.ulke) });
const isTuru = z.enum(IS_TURLERI as unknown as [IsTuru, ...IsTuru[]], { message: zMetin(subeAcmaRet, (m) => m.secin.isTuru) });
const subeDili = z.enum(SUBE_DILLERI as unknown as [SubeDili, ...SubeDili[]], { message: zMetin(subeAcmaRet, (m) => m.secin.dil) });
const sahiplik = z.enum(SAHIPLIKLER as unknown as [Sahiplik, ...Sahiplik[]], { message: zMetin(subeAcmaRet, (m) => m.secin.sahiplik) });
/** Sektör: liste kodda (sektorHatasi); boş metin "sektör yok" */
const sektor = z
  .string()
  .trim()
  .max(24)
  .nullish()
  .transform((v) => v || null);
/** Franchise sahibinin adı (yalnız bilgi; davet gönderilmez) */
const ownerName = z
  .string()
  .trim()
  .max(120, { message: zMetin(subeAcmaRet, (m) => m.sahip.adUzun) })
  .nullish()
  .transform((v) => v || null);
/** Franchise sahibinin e-postası (yalnız bilgi; hesap açılmaz, davet gitmez) */
const ownerEmail = z
  .string()
  .trim()
  .toLowerCase()
  .nullish()
  .transform((v) => v || null)
  .refine((v) => v === null || epostaGecerli(v), { message: zMetin(subeAcmaRet, (m) => m.sahip.eposta) });
/** Kasanın fişindeki kimlik (şube ayarı sube.kimlik): işletme adı, fiş başlığı (fiş üstü), adres */
const kimlikInput = z.object({
  isletme: z.string().max(BRANCH_IDENTITY_MAX.isletme * 2).nullish(),
  fisUst: z.string().max(BRANCH_IDENTITY_MAX.fisUst * 2).nullish(),
  adres: z.string().max(BRANCH_IDENTITY_MAX.adres * 2).nullish(),
});

const createInput = z.object({
  id: z.string().trim(),
  name: zText(SUBE_ADI, BRANCH_NAME_MAX),
  kind,
  posSource,
  openedOn,
  posRate,
  email: branchEmail,
  /** İsteğe bağlı ilk personel (yalnız fiziksel şube); boşsa kasa bugünkü gibi kendi PIN akışını kullanır */
  personel: personelInput.optional(),
  /** Ülke (verilmezse TR); para birimi ülkeden gelir, istemciden alınmaz. Para birimi açılabilir listede olmalı (subeAcilabilir) */
  ulke: ulke.optional(),
  /** İş türü (verilmezse kafe) ve perakendenin sektörü */
  isTuru: isTuru.optional(),
  sektor,
  /** Şubenin (kasanın) varsayılan dili; verilmezse ülkenin varsayılan dili */
  dil: subeDili.optional(),
  /** Açık özellikler (tipin kataloğundan); verilmezse tipin varsayılan kümesi (kafede bugünkü gibi yalnız yemek kartı) */
  ozellikler: z.array(z.string().max(40)).max(64).optional(),
  /** Sahiplik (verilmezse kendi şubemiz); franchise ise sahibin adı (ve isteğe bağlı e-postası) */
  sahiplik: sahiplik.optional(),
  sahipAdi: ownerName,
  sahipEposta: ownerEmail,
  /** Kasanın fişindeki kimlik; ülkesi TR olmayan ya da perakende şubede işletme adı ve fiş başlığı zorunlu */
  kimlik: kimlikInput.optional(),
});

/** Yeni şubenin profili: doğrulanmış, yazılacak sütunlar ve kimlik */
interface YeniSubeProfili {
  /** Yazılacak sütunlar; kafe, TR ve alanlar verilmediyse boş (veritabanının varsayılanları: bugünkü kayıt) */
  sutunlar: {
    country?: Ulke;
    currency?: string;
    businessType?: IsTuru;
    sector?: string | null;
    locale?: SubeDili;
    ownership?: Sahiplik;
    ownerName?: string | null;
    ownerEmail?: string | null;
  };
  /** Fiziksel şubede açıkça yazılan özellikler (online kanalda null: sütunun varsayılanı, bugünkü gibi) */
  features: string[] | null;
  /** Şube ayarı sube.kimlik'e yazılacak kimlik (yalnız dolu alan verildiyse) */
  kimlik: { isletme: string | null; fisUst: string | null; adres: string | null } | null;
  /** İşlem geçmişinin ek satırı (varsayılan profilde boş) */
  ozet: string;
}

/**
 * Yeni şubenin profil alanlarını denetler (KP-2): ülke, iş türü, sektör, dil, özellikler, sahiplik ve kimlik. Online
 * kanal yalnız varsayılan profille (TR, kafe) ve özelliksiz açılır. Özellikler şubenin tipinin kataloğuna karşı
 * denetlenir (featureChangeError: kilitli site, tek şubelik karaoke) ve AÇIKÇA yazılır (sütunun varsayılanı yemek kartı
 * perakendede yanlış olurdu). Ülkesi TR olmayan ya da perakende şube işletme adı ve fiş başlığı olmadan açılamaz
 */
function yeniSubeProfili(d: z.output<typeof createInput>, id: string, mevcut: Awaited<ReturnType<typeof listBranches>>): YeniSubeProfili {
  const country = d.ulke ?? "TR";
  const businessType = d.isTuru ?? "kafe";
  const locale = d.dil ?? ulkeOf(country).varsayilanDil;
  const ownership = d.sahiplik ?? "kendi";
  const tip = { country, businessType, sector: d.sektor, locale, currency: paraBirimiOf(country) };
  if (d.kind !== "fiziksel" && (!varsayilanProfilde(tip) || d.sektor || d.ozellikler?.length || ownership !== "kendi")) {
    throw new UserError(dilli(subeAcmaRet, (m) => m.yalnizFiziksel.profil));
  }
  const sektorHata = sektorHatasi(businessType, d.sektor, "tr");
  if (sektorHata) throw new UserError(sektorHata);
  if (ownership === "franchise" && !d.sahipAdi) throw new UserError(dilli(subeAcmaRet, (m) => m.sahip.adGerekli));
  if (ownership === "kendi" && (d.sahipAdi || d.sahipEposta)) throw new UserError(dilli(subeAcmaRet, (m) => m.sahip.yalnizFranchise));
  let features: string[] | null = null;
  if (d.kind === "fiziksel") {
    const secim = d.ozellikler ?? yeniSubeOzellikleri(businessType, d.sektor, country);
    const yeni = { id, name: d.name.trim(), kind: d.kind, active: true, businessType, sector: d.sektor, country };
    for (const f of secim) {
      const hata = isBranchFeature(f) ? featureChangeError(yeni, f, true, mevcut) : subeAcmaRet.tr.ozellikYok;
      if (hata) throw new UserError(hata);
    }
    features = siraliOzellikler(tip, secim);
  }
  const kimlik = d.kimlik
    ? { isletme: identityText("isletme", d.kimlik.isletme), fisUst: identityText("fisUst", d.kimlik.fisUst), adres: identityText("adres", d.kimlik.adres) }
    : null;
  if (kimlikZorunlu(tip) && (!kimlik?.isletme || !kimlik.fisUst)) throw new UserError(dilli(subeAcmaRet, (m) => m.fis.ikisiDe));
  const varsayilan = varsayilanProfilde(tip) && ownership === "kendi";
  const sutunlar: YeniSubeProfili["sutunlar"] = varsayilan
    ? {}
    : {
        country,
        currency: tip.currency,
        businessType,
        sector: d.sektor,
        locale,
        ownership,
        ownerName: ownership === "franchise" ? d.sahipAdi : null,
        ownerEmail: ownership === "franchise" ? d.sahipEposta : null,
      };
  const ozet = varsayilan
    ? ""
    : [country, businessType + (d.sektor ? ` (${d.sektor})` : ""), locale, ownership === "franchise" ? "franchise" : null].filter(Boolean).join(" · ");
  return { sutunlar, features, kimlik: kimlik && (kimlik.isletme || kimlik.fisUst || kimlik.adres) ? kimlik : null, ozet };
}

/**
 * Yeni şube ya da kanal açar. Kimlik bir daha değişmez: kayıtlar ona bağlanır. Yalnız asıl yönetici (sahibin kararı,
 * 26 Kasım 2026). Fiziksel şubeye e-posta verilirse şube kurulumu da yapılır (docs/ASILPOS.md › Şube kurulumu): şubenin
 * panel hesabı açılır (personel, şubede kilitli, davetle), AsilPOS kurulum bağlantısı üretilir ve ikisi tek e-postayla
 * gider; e-posta gitmese de şube ve bağlantı kalır (Hesabım'da ve konsolun Şubeler ve kasalar sayfasında görünür)
 */
export async function createBranch(input: z.input<typeof createInput>) {
  return attempt(async () => {
    const me = await requireAnaAdmin("subeAcma");
    const d = createInput.parse(input);
    // Para birimi kapısı (src/lib/sube-tipi.ts SUBE_ACILABILIR_PARA_BIRIMLERI; TRY ve KES açık): para birimi açılabilir
    // listede olmayan ülkede şube açılmaz; hiçbir şey okunmadan ve yazılmadan döner
    if (d.ulke && !subeAcilabilir(d.ulke)) throw new UserError(subeAcilamazMetni(d.ulke, "tr"));
    const idHata = branchIdError(d.id);
    if (idHata) throw new UserError(idHata);
    const uyumsuz = branchSourceError(d.kind, d.posSource);
    if (uyumsuz) throw new UserError(uyumsuz);
    const db = getDb();
    const mevcut = await listBranches(db);
    // Silinenler'deki şube kütükte durur: kimliği ve adı yeni şubeye verilmez (geri alınır ya da kalıcı silinir)
    const ayniKimlik = mevcut.find((b) => b.id === d.id);
    if (ayniKimlik) throw new UserError(ayniKimlik.deletedAt ? SILINENLERDE_CAKISMA("kimlik") : subeAcmaRet.tr.kimlik.var);
    // Çok şube (27 Kasım 2026): her fiziksel şubenin kendi AsilPOS kasası olabilir; kasanın anahtarı kurulum kodunda üretilir
    const ayniAd = mevcut.find((b) => b.name.localeCompare(d.name, "tr", { sensitivity: "base" }) === 0);
    if (ayniAd) throw new UserError(ayniAd.deletedAt ? SILINENLERDE_CAKISMA("ad") : subeAyarHata.tr.sube.adVar);
    if (d.email && d.kind !== "fiziksel") throw new UserError(dilli(subeAcmaRet, (m) => m.yalnizFiziksel.eposta));
    const personel = checkPersonel(d.personel ?? []);
    if (personel.length && d.kind !== "fiziksel") throw new UserError(dilli(subeAcmaRet, (m) => m.yalnizFiziksel.personel));
    // Adres reddedilirse şube kaydı da yazılmaz: denetim eklemeden önce
    if (d.email) await assertBranchEmailFree(db, d.email, d.id.trim());
    const sortOrder = Math.max(0, ...mevcut.map((b) => b.sortOrder)) + 1;
    const { posRate: oran, email, personel: _p, ulke: _u, isTuru: _t, sektor: _s, dil: _d, ozellikler: _o, sahiplik: _h, sahipAdi: _a, sahipEposta: _e, kimlik: _k, ...alanlar } = d;
    void [_p, _u, _t, _s, _d, _o, _h, _a, _e, _k];
    const id = d.id.trim();
    // Şube profili (KP-2): ülke, iş türü, sektör, dil, özellikler, sahiplik ve kimlik; varsayılan kafede bugünkü kayıt
    const profil = yeniSubeProfili(d, id, mevcut);
    // Sitesiz şube menünün kaynağı `panel` ile doğar (DS-1; `site` yalnız göçle): şube satırıyla aynı işlemde. Siteli şube
    // ve online kanal bugünkü gibi (kip yazılmaz, varsayılan `site`). Özellikler fiziksel şubede açıkça yazılır (kafede
    // verilmezse bugünkü gibi yalnız yemek kartı); kimlik (sube.kimlik) aynı işlemde
    const kip = await db.transaction(async (tx) => {
      // Tek şubelik özellik (karaoke) seçildiyse özellik kilidi altında kütük yeniden okunur (setBranchFeatureTx ile aynı kilit)
      const tekil = (profil.features ?? []).filter((f) => BRANCH_FEATURES.some((x) => x.single && x.id === f));
      if (tekil.length) {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('branch-features'))`);
        const guncel = await tx
          .select({ id: s.branches.id, name: s.branches.name, kind: s.branches.kind, active: s.branches.active, features: s.branches.features, businessType: s.branches.businessType })
          .from(s.branches);
        const yeni = { id, name: d.name.trim(), kind: d.kind, active: true, businessType: d.isTuru ?? "kafe", sector: d.sektor, country: d.ulke ?? "TR" };
        for (const f of tekil) {
          const hata = isBranchFeature(f) ? featureChangeError(yeni, f, true, guncel) : null;
          if (hata) throw new UserError(hata);
        }
      }
      const [row] = await tx
        .insert(s.branches)
        .values({ ...alanlar, id, email, sortOrder, ...(oran !== undefined ? { posRate: oran } : {}), ...profil.sutunlar, ...(profil.features ? { features: profil.features } : {}) })
        .returning({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, features: s.branches.features });
      if (profil.kimlik) await putBranchSetting(tx, BRANCH_IDENTITY_GROUP, row.id, profil.kimlik, me.name);
      return yeniSubeKipiniYaz(tx, { id: row.id, kind: row.kind, site: siteBagli(row) }, me.name);
    });
    forgetPosBranches();
    // Para yardımcılarının eylemdeki kütüğü de: eylemin kendi içinde yazımdan sonraki okumalar için (ardından gelen
    // yeniden çizimin çerez kabını Next zaten yeniler, o kütüğü baştan okur)
    await kutukDegisti();
    await logActivity(me, "Şube eklendi", `${d.name} (${d.id})${email ? ` · ${email}` : ""}${profil.ozet ? ` · ${profil.ozet}` : ""}`);
    if (kip) await logActivity(me, "Menünün kaynağı", `${d.name}: Asil yönetim paneli (yeni şube; ürünler ve fiyatlar panelde)`, { branchId: id });
    if (personel.length) {
      await saveIlkPersonel(db, id, personel, me.name);
      await logActivity(me, "İlk personel ayarlandı", `${d.name} · ${rollerMetni(personel)}`, { branchId: id });
    }
    const kurulum = email ? await onboard(me, { id, name: d.name.trim(), email }) : null;
    if (kurulum) await logActivity(me, "AsilPOS kurulumu gönderildi", `${d.name} · ${email}${kurulum.mailError ? ` (e-posta gitmedi: ${kurulum.mailError})` : ""}`);
    refresh();
    return { id, kurulum: kurulum && (await ekrandaki(kurulum)) };
  });
}

/**
 * Şubenin e-postası şubenin panel hesabı olabilir mi (src/lib/branches.ts › branchEmailTaken): adres bir hesaptaysa o
 * hesap yalnız şubesiz ya da bu şubedeki personel olabilir. Personel olmayan hesabın adresi reddedilir: kurulum
 * bağlantısı oraya giderdi ve bağlantı kasanın eşitleme anahtarını verir. Dışa açık değil ("use server": dışa açık işlev uçtur)
 */
async function assertBranchEmailFree(db: ReturnType<typeof getDb>, email: string, branchId: string): Promise<void> {
  const [dup] = await db.select({ branchId: s.users.branchId, role: s.users.role }).from(s.users).where(eq(s.users.email, email)).limit(1);
  if (branchEmailTaken(dup, branchId)) throw new UserError(BRANCH_EMAIL_TAKEN);
}

/**
 * Kurulumun sonucu ("Bilgisayara kur" penceresi): bağlantı ve son geçerliliği, şube, şubenin e-postası, kasada girişte
 * kullanılacak hesap (asıl yöneticinin e-postası), e-postanın gidip gitmediği ve şube hesabı açıldı mı
 */
export interface KurulumSonucu {
  link: string;
  /** Bağlantının son geçerliliği (ISO) */
  expiresAt: string;
  mailError: string | null;
  account: "acildi" | "vardi";
  branch: { id: string; name: string };
  /** Şubenin e-postası (bağlantının gittiği adres) */
  email: string;
  /** Kasada ladmin girişinde kullanılacak hesap: asıl yöneticinin e-postası */
  girisHesabi: string;
  /** Kasaya giden AsilPOS Uzaktan anahtarının durumu (değeri değil): mağaza ve yurt dışı şubesinde şubeninki beklenebilir */
  uzaktan: UzaktanDurumu;
}

/**
 * Şube kurulumu: şubenin panel hesabı (yoksa açılır: personel, şubede kilitli, davetle), yeni AsilPOS kurulum bağlantısı
 * ve e-posta. Dönen bağlantı ekranda da gösterilir (e-posta gitmezse elle iletilir). Adres bir hesaptaysa o hesap yeniden
 * kullanılır; çağıran önce `assertBranchEmailFree`'den geçirir, yani bu hep şubesiz ya da bu şubedeki personel hesabıdır.
 * Şubesiz hesap mağaza ya da yurt dışı şubesinin hesabı olacaksa şubeye bağlanır (KP-56 kural d,
 * src/lib/perakende/magaza-yetkileri.ts › kurulumHesabiBaglanir): şubesiz kalsaydı mağaza ekranlarını açamaz, kafeyi görürdü.
 * Kafe şubesinde şubesiz hesap bugünkü gibi şubesiz kalır. Yeni hesabın adı şubenin dilinde (subeHesapAdi)
 */
async function onboard(me: { id: number; name: string }, b: { id: string; name: string; email: string }): Promise<KurulumSonucu> {
  const db = getDb();
  const [existing] = await db.select({ id: s.users.id, name: s.users.name, role: s.users.role, branchId: s.users.branchId }).from(s.users).where(eq(s.users.email, b.email)).limit(1);
  const [tip] = await db.select({ country: s.branches.country, businessType: s.branches.businessType, locale: s.branches.locale }).from(s.branches).where(eq(s.branches.id, b.id)).limit(1);
  if (!tip) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
  const sube = { id: b.id, country: tip.country, businessType: tip.businessType, locale: tip.locale };
  if (existing) {
    if (kurulumHesabiBaglanir(existing, tip)) {
      // Yalnız hâlâ şubesizse (arada başka sekmede şubesi seçildiyse dokunulmaz)
      const [bagli] = await db
        .update(s.users)
        .set({ branchId: b.id })
        .where(and(eq(s.users.id, existing.id), isNull(s.users.branchId)))
        .returning({ id: s.users.id });
      if (bagli) await logActivity(me, "Kullanıcı güncellendi", `${existing.name} (personel) · şube ${b.name} (şube kurulumu: mağaza ve yurt dışı şubesinin hesabı şubesiz kalmaz)`, { branchId: b.id });
    }
  }
  let davet: { raw: string; dil: Dil } | null = null;
  if (!existing) {
    const [u] = await db
      .insert(s.users)
      .values({ name: subeHesapAdi(b.name, tip.locale), email: b.email, role: "staff", active: true, branchId: b.id, passwordHash: INVITE_PASSWORD_HASH })
      .returning({ id: s.users.id });
    davet = { raw: (await issueUserToken(u.id, "invite", TOKEN_HOURS.invite)).raw, dil: await iletiDiliOf(u.id) };
  }
  const code = await issueInstallCode(db, { branchId: b.id, email: b.email, by: me.id });
  // Şube kasa kurulumu için hazırlandı: kasa açılışında seçilebilir (kasa programı ModPOS kalsa da; çekim durmaz)
  await writeHazirlik(db, b.id, me.name);
  const mail = await sendInstallMail({ to: b.email, branchName: b.name, sube, link: code.link, expiresAt: code.expiresAt, davet });
  return {
    link: code.link,
    expiresAt: code.expiresAt.toISOString(),
    mailError: mail.ok ? null : (mail.error ?? subeIslemHata.tr.kasa.gonderilemedi),
    account: existing ? "vardi" : "acildi",
    branch: { id: b.id, name: b.name },
    email: b.email,
    girisHesabi: anaAdminEmail(),
    uzaktan: uzaktanDurumu(sube),
  };
}

/** Kurulumun ekrana dönen hâli: gitmeyen e-postanın nedeni kişinin dilinde (işlem geçmişine Türkçesi yazıldı) */
async function ekrandaki(k: KurulumSonucu): Promise<KurulumSonucu> {
  return { ...k, mailError: k.mailError && epostaNedeni(k.mailError, await istekDili()) };
}

const installInput = z.object({
  id: z.string().trim().min(1),
  email: branchEmail,
  /** Şubede kurulu kasa varken onay (yeniKurulumOnayi; sunucu sorar, ekran onaylatıp yeniden gönderir) */
  confirmReplace: z.boolean().optional(),
});

/**
 * "Bilgisayara kur": var olan şubeye AsilPOS kurulum bağlantısı (yeni bağlantı eskisini iptal eder). E-posta verilirse
 * şubeye yazılır; verilmezse şubenin kayıtlı e-postası. Şubede kurulu bir kasa varsa (src/lib/asilpos/kasa-durumu.ts)
 * önce onay ister. Yalnız asıl yönetici
 */
export async function sendBranchInstall(input: z.input<typeof installInput>) {
  return attempt(async () => {
    const me = await requireAnaAdmin("kasaKurma");
    const d = installInput.parse(input);
    const db = getDb();
    const [b] = await db.select({ id: s.branches.id, name: s.branches.name, kind: s.branches.kind, active: s.branches.active, email: s.branches.email }).from(s.branches).where(eq(s.branches.id, d.id)).limit(1);
    if (!b) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
    if (b.kind !== "fiziksel" || !b.active) throw new UserError(dilli(subeIslemHata, (m) => m.kasa.kurulumYeri));
    const email = d.email ?? b.email;
    if (!email) throw new UserError(dilli(subeIslemHata, (m) => m.kasa.epostaGerekli));
    // Kurulu kasa varken yeni kurulum eskisinin yerine geçer: önce sorulur (bağlantı üretilmeden, adres yazılmadan)
    // Önek her dilde aynı: ekran cümlenin başına bakıp onay sorar
    const kasa = d.confirmReplace ? null : await loadKasaDurumu(b.id, db);
    if (kasa && yeniKurulumOnayi(kasa, "tr")) throw new UserError(ikiDilde((dil) => `${YENI_KURULUM_ONEKI} ${yeniKurulumOnayi(kasa, dil)}`));
    // Şubeye yazılmadan ve bağlantı üretilmeden önce (kayıtlı adres de: eskiden kabul edilmiş olabilir)
    await assertBranchEmailFree(db, email, b.id);
    if (email !== b.email) await db.update(s.branches).set({ email }).where(eq(s.branches.id, b.id));
    const kurulum = await onboard(me, { id: b.id, name: b.name, email });
    await logActivity(me, "AsilPOS kurulumu gönderildi", `${b.name} · ${email}${kurulum.mailError ? ` (e-posta gitmedi: ${kurulum.mailError})` : ""}`);
    refresh();
    return ekrandaki(kurulum);
  });
}

const staffInput = z.object({ id: z.string().trim().min(1), personel: personelInput });

/**
 * "İlk personeli ayarla" (Yönetim konsolu › Şubeler ve kasalar › şube satırı): patron, müdür ve baristanın adı ve PIN'i, mühürlü saklanır ve kasa
 * bağlanınca kasanın açık anahtarıyla şifreli teslim edilir (docs/ASILPOS.md › Kasa açılışı › İlk personel). Eskisinin
 * yerine geçer; boş liste kaydı siler. Yalnız asıl yönetici. Yanıtta PIN yok
 */
export async function saveBranchStaff(input: z.input<typeof staffInput>) {
  return attempt(async () => {
    const me = await requireAnaAdmin("ilkPersonel");
    const d = staffInput.parse(input);
    const personel = checkPersonel(d.personel);
    const db = getDb();
    const [b] = await db.select({ id: s.branches.id, name: s.branches.name, kind: s.branches.kind, active: s.branches.active }).from(s.branches).where(eq(s.branches.id, d.id)).limit(1);
    if (!b) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
    if (b.kind !== "fiziksel" || !b.active) throw new UserError(dilli(subeIslemHata, (m) => m.kasa.personelYeri));
    await saveIlkPersonel(db, b.id, personel, me.name);
    await logActivity(me, personel.length ? "İlk personel ayarlandı" : "İlk personel silindi", personel.length ? `${b.name} · ${rollerMetni(personel)}` : b.name, { branchId: b.id });
    refresh();
    return { saved: personel.length > 0 };
  });
}

const releaseInput = z.object({
  id: z.string().trim().min(1),
  /** Onay: şubenin adı (büyük-küçük harf ve baştaki, sondaki boşluk fark etmez) */
  ad: z.string().max(200),
});

/**
 * "Kasayı serbest bırak" (Yönetim konsolu › Şubeler ve kasalar › şube satırı; docs/ASILPOS.md › Kasa açılışı): bilgisayar değişecekse şubenin
 * kasa bağını çözer. Şubenin kasa anahtarı yeniden üretilir (eski kasa ladmin bağlantısını kaybeder), bekleyen kurulum
 * bağlantıları iptal olur, kasa kaydı "boş" yazılır; yeni bilgisayar şubeyi kasa açılışında seçebilir. Yalnız asıl
 * yönetici, yalnız kasası kurulu şubede; şubenin adı yazılır ve parolayla onaylanır. İşlem geçmişi ve asıl yöneticiye
 * e-posta
 */
export async function releaseBranchTill(input: z.input<typeof releaseInput>, confirm?: StepUpConfirm) {
  return attempt(async () => {
    const me = await requireAnaAdmin("kasaSerbest");
    const d = releaseInput.parse(input);
    const db = getDb();
    const [b] = await db.select({ id: s.branches.id, name: s.branches.name, kind: s.branches.kind, country: s.branches.country, businessType: s.branches.businessType }).from(s.branches).where(eq(s.branches.id, d.id)).limit(1);
    if (!b) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
    if (b.kind !== "fiziksel") throw new UserError(dilli(subeIslemHata, (m) => m.kasa.yalnizFiziksel));
    if ((await loadKasaDurumu(b.id, db)).durum !== "kurulu") throw new UserError(dilli(subeIslemHata, (m) => m.kasa.kuruluDegil));
    if (d.ad.trim().toLocaleLowerCase("tr-TR") !== b.name.trim().toLocaleLowerCase("tr-TR")) throw new UserError(dilli(subeIslemHata, (m) => m.kasa.adTam));
    await requireStepUp(me, confirm, `Kasayı serbest bırak: ${b.name}`, "AsilPOS"); // dil-sabit: işlem geçmişi
    const { iptal } = await releaseTill(db, { branchId: b.id, by: me.name });
    await logActivity(me, "Kasa serbest bırakıldı", `${b.name} · kasa anahtarı yenilendi${iptal ? ` · ${iptal} bekleyen kurulum bağlantısı iptal edildi` : ""}`, { branchId: b.id });
    await mailReleased(me.email, b, me.email);
    refresh();
    return { id: b.id };
  });
}

/**
 * Düzenleme: kimlikten başka her alan isteğe bağlı, verilmeyen alanın eskisi kalır (docs/planlar/yonetim-konsolu.md ›
 * Teknik çerçeve). ladmin'in penceresi açık / kapalı durumu, türü ve kasa programını hiç göndermez (salt okunur; K-C):
 * konsolda kapatılan şubeyi ladmin'deki ad düzenlemesi yeniden açmaz, kimse ad değiştirirken ret almaz. Konsol yalnız
 * kendi alanlarını gönderir (ad ve açılış günü gitmez)
 */
const updateInput = z.object({
  id: z.string().trim().min(1),
  name: zText(SUBE_ADI, BRANCH_NAME_MAX).optional(),
  kind: kind.optional(),
  posSource: posSource.optional(),
  /** Açılış günü: verilmezse (undefined) eskisi kalır, null siler */
  openedOn: zDate.nullish(),
  active: z.boolean().optional(),
  posRate,
  /**
   * Şubenin e-postası (fiziksel şube; her yönetici). Verilmezse (undefined) eskisi kalır; boş metin siler. Hesap açmaz,
   * bağlantı göndermez: kurulum Yönetim konsolu › Şubeler ve kasalar › "Bilgisayara kur"da
   */
  email: branchEmail.optional(),
  /**
   * POS oranının geçerliliği (docs/AYARLAR.md): seçilen aydan itibaren ya da yalnız o ay; verilmezse bu aydan itibaren.
   * Oran ay bazlı saklanır (setting_versions): önceki aylar kendi oranıyla kalır
   */
  posRateFrom: zSettingEffective.optional(),
  /** Kasası AsilPOS olan şube AsilPOS'tan çıkarken onay (posOffConfirmText) */
  confirmPosOff: z.boolean().optional(),
  /**
   * Şube profili (KP-2; yalnız asıl yönetici, konsol oturumuyla): verilmeyen alanın eskisi kalır. Ülke (para birimi
   * ondan gelir) ve iş türü kasa kullanımdayken (asilposInUse) değişmez; sektör, dil ve sahiplik her zaman
   */
  ulke: ulke.optional(),
  isTuru: isTuru.optional(),
  /** Sektör: verilmezse eskisi (iş türü değişince sektörsüz), boş metin ya da null siler */
  sektor: z.string().trim().max(24).nullable().optional(),
  dil: subeDili.optional(),
  sahiplik: sahiplik.optional(),
  /** Franchise sahibinin adı ve e-postası: verilmezse eskisi; boş metin ya da null siler */
  sahipAdi: z.string().trim().max(120, { message: zMetin(subeAcmaRet, (m) => m.sahip.adUzun) }).nullable().optional(),
  sahipEposta: z
    .string()
    .trim()
    .toLowerCase()
    .nullable()
    .optional()
    .refine((v) => !v || epostaGecerli(v), { message: zMetin(subeAcmaRet, (m) => m.sahip.eposta) }),
});

/** Düzenleme profil alanı taşıyor mu (taşımıyorsa bugünkü düzenleme: ek okuma yok) */
function profilAlaniVar(d: z.output<typeof updateInput>): boolean {
  return [d.ulke, d.isTuru, d.sektor, d.dil, d.sahiplik, d.sahipAdi, d.sahipEposta].some((v) => v !== undefined);
}

type MevcutSube = NonNullable<Awaited<ReturnType<typeof getBranch>>>;

/** Şubenin profil sütunları (okunmamış alan varsayılan: TR, TRY, kafe, tr, kendi) */
function profilOf(b: MevcutSube) {
  return {
    country: b.country ?? "TR",
    currency: b.currency ?? "TRY",
    businessType: b.businessType ?? "kafe",
    sector: b.sector ?? null,
    locale: b.locale ?? "tr",
    ownership: b.ownership ?? "kendi",
    ownerName: b.ownerName ?? null,
    ownerEmail: b.ownerEmail ?? null,
  };
}

/** Online kanalın profili kuralı (createBranch'teki gibi): yalnız varsayılan profil (TR, kafe, tr), sektörsüz ve kendi şubemiz */
const PROFIL_YALNIZ_FIZIKSEL = dilli(subeIslemHata, (m) => m.profil.yalnizFiziksel);
function profilOnlineUygun(p: ReturnType<typeof profilOf>): boolean {
  return varsayilanProfilde(p) && !p.sector && p.ownership === "kendi";
}

/**
 * Düzenlemede şube profilinin yeni hâli (KP-2): değişmiyorsa null (bugünkü düzenleme aynen). Değişiyorsa kurallar
 * denetlenir: online kanal (düzenlemenin sonundaki türle) varsayılan profilde kalır; ülke ve iş türü kasa kullanımdayken ve siteye bağlı şubede
 * değişmez, ülke (para birimi) şubede para kaydı varken ve kasası kuruluyken de değişmez, iş türü kasası kuruluyken de (K-04); sektör iş türüne uyar; franchise sahibin adını ister; varsayılan dışına çıkan şubenin kimliği (işletme adı,
 * fiş başlığı) önceden yazılmış olmalı. İş türü değişince özellikler yeni tipin varsayılanına döner, ülke değişince tipte
 * olmayan (ör. M-Pesa) düşer
 */
async function profilDegisimi(db: ReturnType<typeof getDb>, d: z.output<typeof updateInput>, mevcut: MevcutSube, kind: MevcutSube["kind"]) {
  const eski = profilOf(mevcut);
  const country = d.ulke ?? eski.country;
  const businessType = d.isTuru ?? eski.businessType;
  const sector = d.sektor !== undefined ? d.sektor || null : businessType === eski.businessType ? eski.sector : null;
  const locale = d.dil ?? eski.locale;
  const ownership = d.sahiplik ?? eski.ownership;
  const ownerName = ownership === "kendi" ? null : d.sahipAdi !== undefined ? d.sahipAdi || null : eski.ownerName;
  const ownerEmail = ownership === "kendi" ? null : d.sahipEposta !== undefined ? d.sahipEposta || null : eski.ownerEmail;
  const yeni = { country, currency: paraBirimiOf(country), businessType, sector, locale, ownership, ownerName, ownerEmail };
  const degisen = (Object.keys(yeni) as (keyof typeof yeni)[]).filter((k) => yeni[k] !== eski[k]);
  if (!degisen.length) return null;
  // Değişen profil yalnız asıl yöneticide, konsol oturumuyla (kurallardan önce: başka yönetici kuralın metnini değil retti alır)
  await requireAnaAdmin("subeProfili");
  // Para birimi kapısı (createBranch'teki gibi): ülke, para birimi açılabilir listede olmayan bir ülkeye çevrilmez. Ülkesi
  // değişmeyen düzenleme (zaten o ülkedeki şubenin dili, sahipliği) engellenmez. Açık ülkeye çevirmeyi aşağıdaki kilitler
  // sınırlar: siteye bağlı Tuzla ve Marina'nın, kasası kurulu ya da para kaydı olan şubenin ülkesi değişmez
  if (d.ulke !== undefined && d.ulke !== eski.country && !subeAcilabilir(d.ulke)) throw new UserError(ulkeCevrilemezMetni(d.ulke, "tr"));
  if (kind !== "fiziksel" && !profilOnlineUygun(yeni)) throw new UserError(PROFIL_YALNIZ_FIZIKSEL);
  const kilitli = country !== eski.country || yeni.currency !== eski.currency || businessType !== eski.businessType;
  if (kilitli && siteBagli(mevcut)) throw new UserError(dilli(subeIslemHata, (m) => m.profil.siteli));
  if (kilitli && (await asilposInUse(mevcut.id, db))) throw new UserError(dilli(subeIslemHata, (m) => m.profil.kasaKullanimda));
  // Para birimi kilidi (KP-8): şubede para kaydı varken ülke ve para birimi değişmez (tutarlar şubenin para biriminde saklanır)
  const paraDegisir = country !== eski.country || yeni.currency !== eski.currency;
  if (paraDegisir && (await paraKaydiVar(mevcut.id, db))) throw new UserError(PARA_KAYDI_KILIDI);
  // Perakende kataloğu kilidi (KP-20): katalogda ürünü olan şubenin ülkesi, para birimi ve iş türü değişmez (fiyatlar şubenin
  // para biriminde saklanır, katalog yalnız perakende şubede tutulur). Öbür kilitlerden sonra: kataloğu olmayan şubenin
  // (Tuzla, Marina) yanıtı ve sorguları aynı. Ülkesi aynı kalıp perakendeye dönen şube kilitlenmez (kataloğu yeniden açılır).
  // Yazım işleminde şube satırı kilitlenip yeniden sorulur (updateBranch): kataloğun ilk ürünüyle yarışmasın
  const katalogKilidi = kilitli && (paraDegisir || isTuruOf(businessType) !== "perakende");
  if (katalogKilidi && (await katalogSatiriVar(mevcut.id, db))) throw new UserError(KATALOG_KILIDI);
  // Mağaza stok belgesi kilidi (KP-46a; docs/MAGAZA-STOK.md): stok belgesi (iptal ve geri çekilmiş dahil) olan şube aynı
  // koşulla kilitlenir. Belgede ürünsüz okutma (bilinmeyen barkod) da olabildiği için katalogdan ayrı sorulur; kataloğun
  // kilidinden sonra: belgesi olmayan şubenin (Tuzla, Marina) yanıtı aynı
  if (katalogKilidi && (await stokBelgesiVar(mevcut.id, db))) throw new UserError(STOK_BELGESI_KILIDI);
  // Kurulu kasa kilidi (P9): kasası kurulu şubenin ülkesi ve para birimi, kasadan henüz gün gelmemiş olsa da değişmez.
  // Kasa profili kurulumda uygular (ödeme türleri, vergi listesi) ve gerçek kullanımdan sonra ülke ve para birimi
  // değişikliğini reddeder (kasa deposu docs/03-ENTEGRASYON.md §4i "Kilit"): panelde ülke değişip kasada değişmeseydi
  // şubenin günleri para birimi uyuşmazlığıyla beklerdi. Önce kasa serbest bırakılır (Şube işlemleri). Öbür kilitlerden
  // sonra: kurulu kasası olmayan şubenin yanıtı ve sorguları aynı
  if (paraDegisir && (await loadKasaDurumu(mevcut.id, db)).durum === "kurulu") throw new UserError(KASA_KURULU_KILIDI);
  const sektorHata = sektorHatasi(businessType, sector, "tr");
  if (sektorHata) throw new UserError(sektorHata);
  if (ownership === "franchise" && !ownerName) throw new UserError(dilli(subeAcmaRet, (m) => m.sahip.adGerekli));
  if (kimlikZorunlu(yeni) && !kimlikZorunlu(eski)) {
    const k = (await resolveBranchSetting(BRANCH_IDENTITY_GROUP, mevcut.id, db)).value;
    if (!k.isletme || !k.fisUst) throw new UserError(dilli(subeIslemHata, (m) => m.profil.kimlikGerekli));
  }
  // Kurulu kasa kilidi iş türünde de (K-04): kasa iş türünü kurulumda alır (kafe ya da mağaza ekranları, menünün kaynağı).
  // Kullanım kilidi (asilposInUse) yalnız gün gelmiş kasayı tutar; kurulu ama henüz gün göndermemiş kasada da önce kasa
  // serbest bırakılır. Formun kendi hatalarından (sektör, sahip, kimlik) sonra: onların yanıtı bugünkü gibi. Ülke ya da
  // para birimi de değişiyorsa yukarıdaki kilit tutar
  if (businessType !== eski.businessType && !paraDegisir && (await loadKasaDurumu(mevcut.id, db)).durum === "kurulu") {
    throw new UserError(KASA_KURULU_TIP_KILIDI);
  }
  const features =
    businessType !== eski.businessType
      ? yeniSubeOzellikleri(businessType, sector, country)
      : country !== eski.country || sector !== eski.sector
        ? siraliOzellikler(yeni, branchFeatures(mevcut))
        : null;
  const metin = degisen
    .filter((k) => k !== "currency" && k !== "ownerName" && k !== "ownerEmail")
    .map((k) => `${PROFIL_ALAN_ADI[k]}: ${eski[k] ?? "yok"} → ${yeni[k] ?? "yok"}`); // dil-sabit: işlem geçmişi
  if (degisen.includes("ownerName") || degisen.includes("ownerEmail")) metin.push("sahip bilgisi değişti"); // dil-sabit: işlem geçmişi
  return { sutunlar: yeni, features, metin, katalogKilidi, paraDegisir };
}

const PARA_KAYDI_KILIDI = dilli(subeIslemHata, (m) => m.profil.paraKaydi);
const KATALOG_KILIDI = dilli(subeIslemHata, (m) => m.profil.katalog);
const STOK_BELGESI_KILIDI = dilli(subeIslemHata, (m) => m.profil.stokBelgesi);
const KASA_KURULU_KILIDI = dilli(subeIslemHata, (m) => m.profil.kasaKurulu);
const KASA_KURULU_TIP_KILIDI = dilli(subeIslemHata, (m) => m.profil.kasaKuruluTip);

/**
 * Şubede para kaydı var mı (KP-8): tutar taşıyan, şubeye bağlı her kayıt. Liste, silme engelinin tablolarından
 * (src/server/branches.ts branchUsageCount) tutar taşımayanlar çıkarılarak türetildi:
 * - kasa: kasa raporu, kasa sayımı, Kasadan çıkanlar; AsilPOS gün kaydı, gün sonu durumu ve sürüm geçmişi (gün
 *   silinince geçmiş kalır); günün satış satırı; ModPOS kasa föyü ve içe aktarılan günleri;
 * - gelir-gider: aylık satış satırı, Gelir-gider'de elle yazılan aylık ciro, indirim ya da ciro dışı (yalnız biri
 *   doluysa: ay satırı stok ve satış işlemleriyle tutarsız da açılır), gider, sabit gider (kira…; sürümleri ona bağlı),
 *   yatırım, personel (maaş, günlük ücret), şubeye bağlı ya da şubenin Paraşüt hesabından gelmiş fatura;
 * - stok: tutarlı mal girişi, birim fiyatlı ek stok kalemi, stok defteri (açılış değeri, hareketlerin değeri);
 * - menü: şubenin kendi satış fiyatı (yalnız fiyatlı satır; boş satır tabana dönüştür);
 * - P10c: tutarlı ödeme hatırlatıcısı (Ödemeler; tutarsız hatırlatıcı sayılmaz) ve perakende içe aktarmanın ömrü dolmamış
 *   taslağı (dosyanın fiyatları; `canliTaslakKosulu`: ömrü dolmuş taslak uygulanamaz ve atılacak yolu yok, sayılsaydı
 *   önizlenip uygulanmamış dosyası olan kayıtsız şubenin ülkesi hiç düzeltilemezdi; uygulanmış aktarmanın yazdığı
 *   ürünleri katalog kilidi tutar);
 * - bekleyen istek: süresi dolmamış geç kasa raporu ve kasadan çıkan ekleme isteği (tutarı istendiği para biriminde, onayda
 *   yazılır). Öteki kasa istekleri kayıtlı bir raporun ya da satırın isteğidir, onu yukarıdakiler tutar.
 * Tutarlar şubenin para biriminin ana biriminde saklanır, ayrı para birimi sütunu yoktur (branches.currency'den
 * türetilir): kayıt varken para birimi değişirse eski tutarlar yeni birimde okunurdu. Ayarların sürümlü değerleri
 * (setting_versions) kayıt değil ayardır, sayılmaz: şubeye bağlı tek sürümlü ayar POS oranıdır (oran, tutar değil); şube
 * ayarı grupları (src/lib/branch-settings/groups.ts) tutar taşımaz. Kasa işaretleri (pos_marks) ürünün Türk lirası satış
 * fiyatını taşır, şubenin para birimini değil: sayılmaz. Tek sorgu, yalnız exists
 */
async function paraKaydiVar(branchId: string, db: Pick<ReturnType<typeof getDb>, "execute">): Promise<boolean> {
  const varMi = (t: Table & { branchId: AnyColumn }, kosul?: SQL) =>
    sql`exists (select 1 from ${t} where ${t.branchId} = ${branchId}${kosul ? sql` and (${kosul})` : sql``})`;
  const kosullar = [
    varMi(s.cashReports),
    varMi(s.cashCounts),
    varMi(s.cashOuts),
    varMi(s.posDayReports),
    varMi(s.asilposDayEnds),
    varMi(s.posDayRevisions),
    varMi(s.posDailySales),
    varMi(s.modposCashSheets),
    varMi(s.modposImportDays),
    varMi(s.salesLines),
    varMi(s.months, sql`${s.months.posRevenue} is not null or ${s.months.discounts} is not null or ${s.months.offRevenue} is not null`),
    varMi(s.expenseEntries),
    varMi(s.fixedExpenses),
    varMi(s.investments),
    varMi(s.staff),
    varMi(s.invoices),
    sql`exists (select 1 from ${s.invoices} where ${s.invoices.parasutAccount} = ${branchId})`,
    varMi(s.stockEntries, sql`${s.stockEntries.amount} is not null`),
    varMi(s.stockExtras, sql`${s.stockExtras.unitPrice} <> 0`),
    varMi(s.stockLedgerPeriods),
    varMi(s.stockLedgerMoves),
    varMi(s.saleItemBranchPrices, sql`${s.saleItemBranchPrices.priceMinor} is not null or ${s.saleItemBranchPrices.priceMinorL} > 0`),
    varMi(s.reminders, sql`${s.reminders.amount} is not null`),
    varMi(s.perakendeIceAktarmalar, canliTaslakKosulu()),
    sql`exists (select 1 from ${s.staffRequests} where ${bekleyenTutarliIstek(branchId)})`,
  ];
  const [row] = await db.execute<{ var: boolean }>(sql`select (${sql.join(kosullar, sql` or `)}) as "var"`);
  return row?.var === true;
}

/** Alanın işlem geçmişindeki adı. dil-sabit-blok: işlem geçmişi */
const PROFIL_ALAN_ADI: Record<keyof ReturnType<typeof profilOf>, string> = {
  country: "ülke",
  currency: "para birimi",
  businessType: "iş türü",
  sector: "sektör",
  locale: "dil",
  ownership: "sahiplik",
  ownerName: "sahibin adı",
  ownerEmail: "sahibin e-postası",
};

/**
 * Adı, türü, kasa kaynağını, açılış gününü, banka POS oranını, e-postasını ve açık / kapalı durumunu değiştirir (kimlik
 * değişmez). Verilmeyen alanın eskisi kalır. Açık / kapalı durumu ve kasa programı (tür değişikliği de kasa programını
 * değiştirir) yalnız asıl yöneticide ve yalnız konsol oturumuyla (requireAnaAdmin; konsol › Şube işlemleri bu eylemi
 * yalnız açık / kapalı, tür ve kasa programıyla çağırır); öteki alanlar (ad, açılış günü, POS oranı, e-posta) her
 * yöneticide, ladmin'in panel oturumuyla da konsol oturumuyla da. Kasa AsilPOS'tan çıkarken şube AsilPOS'u kullanıyorsa (geçiş günü ya da kayıtlı gün) onay istenir; onaylanınca şubenin geçiş günü aynı
 * işlemde silinir (çok şube, 27 Kasım 2026). Şube kapatılınca bekleyen kurulum kodları aynı işlemde iptal olur (kasa kuramaz).
 * Şubelerle sınırlı yönetici (docs/ROLLER.md) yalnız kendi şubelerini düzenler
 */
export async function updateBranch(input: z.input<typeof updateInput>) {
  return attempt(async () => {
    // Konsolun oturumu (yalnız asıl yönetici; src/server/auth/dal.ts getYonetimUser) varsa o, yoksa panelin yönetici kapısı
    const me = (await getYonetimUser()) ?? (await requireAdmin("sube"));
    const d = updateInput.parse(input);
    // Şubelerle sınırlı yönetici yalnız kendi şubesini düzenler; öbür şubelerin adı hiçbir ret metninde geçmez
    kapsamKaydiKapisi(d.id, me);
    const db = getDb();
    // yönetici-kapsamı: tam-kutuk ad çakışması bütün şubelerle denetlenir
    const hepsi = await listBranchesTam(db);
    const mevcut = hepsi.find((b) => b.id === d.id);
    if (!mevcut) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
    // Silinenler'deki şube düzenlenmez ve açılmaz: önce geri alınır (şube kapalı döner, sonra bugünkü akışla açılır)
    if (mevcut.deletedAt) throw new UserError(dilli(subeAyarHata, (m) => m.sube.silinenlerde(mevcut.name)));
    // Verilmeyen alan eskisi kalır: ladmin'in ad düzenlemesi konsolda kapatılan şubeyi açmaz, kasa programını değiştirmez
    const yeni = {
      name: d.name ?? mevcut.name,
      kind: d.kind ?? mevcut.kind,
      posSource: d.posSource ?? mevcut.posSource,
      active: d.active ?? mevcut.active,
      openedOn: d.openedOn === undefined ? mevcut.openedOn : d.openedOn,
    };
    // Asıl yöneticinin işleri (docs/ROLLER.md › Asıl yönetici): değişmeyen alan sormaz, ad ya da oran değiştiren yönetici
    // geçer; değişen korunan alan yalnız konsol oturumuyla (asıl yönetici ladmin'den gelirse "Bu iş Yönetim konsolunda yapılır")
    if (mevcut.active !== yeni.active) await requireAnaAdmin("subeKapatma");
    if (mevcut.posSource !== yeni.posSource || mevcut.kind !== yeni.kind) await requireAnaAdmin("kasaProgrami");
    // Şube profili (KP-2): değişiyorsa yalnız asıl yönetici, konsol oturumuyla (requireAnaAdmin("subeProfili")); kurallar
    // profilDegisimi'nde. Profil alanı gelmeyen düzenleme bugünkü gibi (ek okuma yok)
    const profilYeni = profilAlaniVar(d) ? await profilDegisimi(db, d, (await getBranch(db, d.id)) ?? mevcut, yeni.kind) : null;
    // Tür online'a dönerken profil değişmiyorsa şubenin bugünkü profili denetlenir (createBranch'in kuralı: Kenya perakende
    // şubesi online kanal olamaz; önce profili varsayılana döner). Profil değişiyorsa kural profilDegisimi'nde yeni türle
    if (!profilYeni && mevcut.kind !== yeni.kind && yeni.kind !== "fiziksel" && !profilOnlineUygun(profilOf(mevcut))) {
      throw new UserError(PROFIL_YALNIZ_FIZIKSEL);
    }
    const emailChange = d.email !== undefined && yeni.kind === "fiziksel";
    const hata = branchChangeError(
      mevcut,
      { kind: yeni.kind, posSource: yeni.posSource, active: yeni.active },
      hepsi.filter((b) => b.id !== d.id),
    );
    if (hata) throw new UserError(hata);
    // AsilPOS'tan çıkış: şube AsilPOS'u kullanıyorsa onay; onaylanınca geçiş günü silinir (günleri deneme olur)
    const posOff = mevcut.posSource === "asilpos" && yeni.posSource !== "asilpos" && (await asilposInUse(d.id, db));
    // Önek her dilde aynı: ekran cümlenin başına bakıp onay sorar (Türkçesi posOffConfirmText)
    if (posOff && !d.confirmPosOff) throw new UserError(ikiDilde((dil) => `${POS_OFF_CONFIRM_PREFIX} ${subeIslemHata(dil).kasa.asilpostanCikis(mevcut.name)}`));
    // Başka şube bu şubenin ayarını kullanıyorsa ("Marina ile aynı") kapatılmaz: bağ tek adımlı, bağlı şube değersiz kalırdı
    if (mevcut.active && !yeni.active) {
      const bagli = await branchSettingsCloseError(db, mevcut, BRANCH_SETTING_GROUPS);
      if (bagli) throw new UserError(bagli);
    }
    const ayniAd = hepsi.find((b) => b.id !== d.id && b.name.localeCompare(yeni.name, "tr", { sensitivity: "base" }) === 0);
    if (ayniAd && gorunenSubeAdi(ayniAd.id, hepsi, "tr") === OBUR_SUBE) throw new UserError(dilli(subeAyarHata, (m) => m.sube.adKullanilamaz));
    if (ayniAd) throw new UserError(ayniAd.deletedAt ? SILINENLERDE_CAKISMA("ad") : subeAyarHata.tr.sube.adVar);
    // Şubenin e-postası şube hesabı olabilecek bir adres olmalı (personel olmayan hesabın değil)
    const [onceki] = emailChange ? await db.select({ email: s.branches.email }).from(s.branches).where(eq(s.branches.id, d.id)).limit(1) : [];
    const yeniEposta = emailChange && (onceki?.email ?? null) !== d.email ? d.email : undefined;
    if (yeniEposta) await assertBranchEmailFree(db, yeniEposta, d.id);
    // Kapatılan şubenin tek şubelik özelliği (karaoke) düşer: başka şubede açılabilsin, şube yeniden açılınca iki şubede
    // birden açık kalmasın (src/lib/branch-features.ts featureChangeError). Aynı çağrıda tip de değişiyorsa taban yeni
    // tipin dizisidir (eski tipin özellikleri yeni iş türüyle kalmaz)
    const closing = mevcut.active && !yeni.active;
    const kept = closing
      ? BRANCH_FEATURES.filter((f) => f.single).reduce((acc, f) => withFeature(acc, f.id, false), profilYeni?.features ?? branchFeatures(mevcut))
      : null;
    // Kasaya giden profil gerçekten değişiyorsa damgası aynı işlemde yazılır (src/lib/asilpos/profil.ts profilDegisiyor):
    // varsayılana dönen şube profili açık varsayılanla göndermeyi sürdürür. Tuzla ve Marina'nın düzenlemesi ve kapanışı
    // (karaoke düşer) varsayılan profilde kaldıkça damga yazmaz
    const sonOzellikler = kept ?? profilYeni?.features ?? null;
    const profilDamgasi = profilDegisiyor(mevcut, { ...mevcut, ...(profilYeni?.sutunlar ?? {}), ...(sonOzellikler ? { features: sonOzellikler } : {}) });
    const { iptal, posChange } = await db.transaction(async (tx) => {
      // Perakende kataloğu kilidi işlemin içinde yeniden (KP-20): şube satırı kilitlenir (katalog yazımı aynı satırı
      // paylaşımlı kilitle okur, src/server/perakende/katalog.ts subeKilitle), denetimden sonra kataloğa ürün eklenemez
      if (profilYeni?.katalogKilidi || profilYeni?.paraDegisir) await tx.select({ id: s.branches.id }).from(s.branches).where(eq(s.branches.id, d.id)).for("update");
      if (profilYeni?.katalogKilidi) {
        if (await katalogSatiriVar(d.id, tx)) throw new UserError(KATALOG_KILIDI);
        // Stok belgesi de (KP-46a): belge açma aynı satırı paylaşımlı kilitle okur (src/server/perakende/stok-belgesi.ts)
        if (await stokBelgesiVar(d.id, tx)) throw new UserError(STOK_BELGESI_KILIDI);
      }
      // Para birimi değişiyorsa para kaydı ve kullanımdaki kasa işlemin içinde yeniden sorulur (P9): denetimle yazım
      // arasında gelen kayıt ya da kasa günü şubenin para birimini değiştirtmesin
      if (profilYeni?.paraDegisir) {
        if (await paraKaydiVar(d.id, tx)) throw new UserError(PARA_KAYDI_KILIDI);
        if (await asilposInUse(d.id, tx)) throw new UserError(dilli(subeIslemHata, (m) => m.profil.kasaKullanimda));
      }
      if (posOff) await putBranchSetting(tx, ASILPOS_GROUP, d.id, { switchDay: null }, me.name);
      // POS oranı ay bazlı (sütun ilk sürümden önceki aylar için taban kalır): seçilen aydan itibaren sürüm yazılır
      const eff = d.posRateFrom ?? { mode: "from" as const, month: currentMonthTR() };
      const rate =
        d.posRate !== undefined && yeni.kind === "fiziksel"
          ? await applySettingChange(tx, { key: POS_RATE_KEY, branchId: d.id, value: d.posRate, month: eff.month, mode: eff.mode, by: me.name }, yeni.name) // para-ağacı: yalnız POS oranını (yüzde) yazar, işlem geçmişinin metninde tutar yok
          : null;
      // Sütun bu ayın oranını gösterir (Şubeler listesi, kurulum); hesap sürümlerden okur (ilk değişiklik başlangıç
      // sürümünü de yazar: sütunun değişmesi geçmiş ayı değiştirmez)
      const shownRate = rate ? await settingValueAt(tx, POS_RATE_KEY, currentMonthTR(), d.id) : undefined;
      await tx
      .update(s.branches)
      .set({
        name: yeni.name,
        kind: yeni.kind,
        posSource: yeni.posSource,
        openedOn: yeni.openedOn,
        active: yeni.active,
        ...(kept ? { features: kept } : profilYeni?.features ? { features: profilYeni.features } : {}),
        ...(profilYeni ? profilYeni.sutunlar : {}),
        ...(profilDamgasi ? { profileChangedAt: new Date() } : {}),
        ...(shownRate !== undefined ? { posRate: shownRate } : {}),
        ...(yeniEposta !== undefined ? { email: yeniEposta } : {}),
        updatedAt: new Date(),
      })
      .where(eq(s.branches.id, d.id));
      // Mağazada stok ya da iç depolar değişiyorsa kasaya giden son bilinen yerler de değişir (kafede ek yazım yok)
      await rafOzelligiIsareti(tx, mevcut, { ...mevcut, kind: yeni.kind, ...(profilYeni?.sutunlar ?? {}), ...(sonOzellikler ? { features: sonOzellikler } : {}) });
      // Kapanan şubenin bekleyen kurulum kodları iptal (kurulu kasanın anahtarı değişmez)
      return { iptal: closing ? await revokePendingInstalls(tx, d.id) : 0, posChange: rate };
    });
    // Kasa kaynağı ya da durum değiştiyse AsilPOS kasaları değişmiş olabilir: bu sunucunun önbelleği hemen düşer
    forgetPosBranches();
    // Para yardımcılarının eylemdeki kütüğü de: eylemin kendi içinde yazımdan sonraki okumalar için (ardından gelen
    // yeniden çizimin çerez kabını Next zaten yeniler, o kütüğü baştan okur)
    await kutukDegisti();
    const degisen = [
      mevcut.name === yeni.name ? null : `ad: ${mevcut.name} → ${yeni.name}`, // dil-sabit: işlem geçmişi
      mevcut.kind === yeni.kind ? null : `tür: ${mevcut.kind} → ${yeni.kind}`, // dil-sabit: işlem geçmişi
      mevcut.posSource === yeni.posSource ? null : `kasa: ${mevcut.posSource} → ${yeni.posSource}`, // dil-sabit: işlem geçmişi
      posChange ? posChange.text : null,
      mevcut.active === yeni.active ? null : yeni.active ? "açıldı" : "kapatıldı", // dil-sabit: işlem geçmişi
      posOff ? "AsilPOS geçiş günü silindi" : null, // dil-sabit: işlem geçmişi
      yeniEposta === undefined ? null : yeniEposta ? `e-posta: ${yeniEposta}` : "e-posta silindi", // dil-sabit: işlem geçmişi
      iptal ? `${iptal} bekleyen kurulum bağlantısı iptal edildi` : null, // dil-sabit: işlem geçmişi
      ...(profilYeni?.metin ?? []),
      profilYeni?.features ? "özellikler şube tipine göre yenilendi" : null, // dil-sabit: işlem geçmişi
    ].filter(Boolean);
    await logActivity(me, "Şube güncellendi", [yeni.name, ...degisen].join(" · "));
    refresh();
    return { id: d.id };
  });
}

const deleteInput = z.object({ id: z.string().trim().min(1) });

/**
 * Silinenler'e taşımanın engeli (docs/SUBE.md › Silme ve Silinenler); yoksa null. Faturası olan şube (fatura "Tümü"de kalır,
 * şubenin cirosu düşer: kâr yanlış çıkardı) ve kapanmış ayda para kaydı olan şube (kapanmış ay değişmez) taşınmaz.
 * İşlemde şube satırı kilitliyken sorulur (şubeye eşzamanlı yazılan fatura kilitte bekler); kapalı aylar çağırandan
 */
async function tasimaEngeli(db: Parameters<typeof closedMonthsLocked>[0], id: string, kapaliAylar: readonly string[]): Promise<DilliMetin | null> {
  const aylar = await subeninKapaliAylari(db, id, kapaliAylar);
  const say = async (kosul: SQL) => Number((await db.select({ n: sql<number>`count(*)::int` }).from(s.invoices).where(kosul))[0]?.n ?? 0);
  const kendi = await say(eq(s.invoices.branchId, id));
  const hesap = await say(and(eq(s.invoices.parasutAccount, id), sql`${s.invoices.branchId} is distinct from ${id}`)!);
  const hatalar = (dil: Dil) => {
    const m = kaliciSilmeEngelMetin(dil);
    return [kendi ? m.fatura(kendi) : null, hesap ? m.parasut(hesap) : null, aylar.length ? KAPALI_AY_ENGELI(aylar, "tasima", dil) : null].filter(Boolean);
  };
  return hatalar("tr").length ? ikiDilde((dil) => hatalar(dil).join("; ")) : null;
}

/** Taşımanın reddi iki dilde (tasimaHatasi Türkçesini verir; öbür ikisinin İngilizcesi kayıt defterinde: subeIslemHata.silme) */
function tasimaReddi(branch: Parameters<typeof tasimaHatasi>[0]): string | DilliMetin | null {
  const hata = tasimaHatasi(branch);
  return hata === subeSilmeMetin.tr.silinemez(branch.name) ? dilli(subeSilmeMetin, (m) => m.silinemez(branch.name)) : hata;
}

/** deleteBranch'in sonucu: hemen silindi ya da şubenin kaydı var, Silinenler'e taşınmalı (ekran ikinci adıma geçer) */
export type SilmeSonucu = { id: string; silindi: true } | { id: string; silindi: false; tasimaGerekir: true; kayit: number };

/**
 * Şubeyi siler (docs/SUBE.md › Şube işlemleri › Silme; kurallar src/lib/sube-silme.ts). Hiç kaydı olmayan, sabit olmayan
 * şube hemen silinir (yanlış açılan kayıt). Kaydı olan şube silinmez: hata yerine "Silinenler'e taşıma gerekir" döner ve
 * ekran ikinci adıma (kayıtları indir, adı yaz, Silinenler'e taşı: moveBranchToTrash) geçer. Başka şubenin kullandığı ayarı
 * olan şube silinmez. Yalnız asıl yönetici, konsol oturumuyla
 */
export async function deleteBranch(input: z.input<typeof deleteInput>) {
  return attempt(async (): Promise<SilmeSonucu> => {
    const me = await requireAnaAdmin("subeSilme");
    const { id } = deleteInput.parse(input);
    const db = getDb();
    const mevcut = await getBranch(db, id);
    if (!mevcut) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
    if (mevcut.deletedAt) throw new UserError(dilli(subeIslemHata, (m) => m.silme.zatenSilinenlerde(mevcut.name)));
    // Şube sütunu taşıyan her tabloda bağlı kayıt aranır (src/server/branches.ts): bir kuruş bile yazılmışsa şube hemen
    // silinmez, Silinenler'e taşınır — yoksa ciro kütükten düşerdi
    const kayit = await branchUsageCount(db, id);
    const yol = silmeYolu(mevcut, kayit);
    if (yol === "sabit") throw new UserError(dilli(subeSilmeMetin, (m) => m.silinemez(mevcut.name)));
    const bagli = await branchSettingsCloseError(db, mevcut, BRANCH_SETTING_GROUPS);
    if (bagli) throw new UserError(bagli);
    if (yol === "tasima") {
      // Taşınamayacak şube ilk adımda söylenir: kayıtlar boşuna indirilmez, ad boşuna yazılmaz
      const engel = await tasimaEngeli(db, id, await closedMonthsLocked(db));
      if (engel) throw new UserError(engel);
      return { id, silindi: false, tasimaGerekir: true, kayit };
    }
    const gecKayit = await db.transaction(async (tx) => {
      // Yarış: kayıt ve ayar bağı şube satırını paylaşımlı tutar; satır kilitlenince ikisi de yeniden sorulur
      const [row] = await tx.select({ id: s.branches.id }).from(s.branches).where(eq(s.branches.id, id)).for("update");
      if (!row) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
      const n = await branchUsageCount(tx, id);
      if (n) return n;
      const bag = await branchSettingsCloseError(tx, mevcut, BRANCH_SETTING_GROUPS);
      if (bag) throw new UserError(bag);
      // Kalıcı silmenin kurallarıyla: sayıma girmeyen satırlar da gider (POS oranının sürümü, bildirim alıcısının listesi, yarım
      // kurulmuş Paraşüt hesabı, kasa kaydı …), aynı kimlikle açılan şube devralmasın. Kapalı ay sorulmaz: kaydı yok
      const engeller = await ikiDilliEngeller(tx, id, []);
      if (engeller.length) throw new UserError(ikiDilde((dil) => `${subeSilmeMetin(dil).silinemez(mevcut.name)}: ${engeller.map((e) => e.metin[dil]).join("; ")}`));
      await kaliciSilmeUygula(tx, id);
      return 0;
    });
    if (gecKayit) return { id, silindi: false, tasimaGerekir: true, kayit: gecKayit };
    forgetPosBranches();
    // Para yardımcılarının eylemdeki kütüğü de: eylemin kendi içinde yazımdan sonraki okumalar için (ardından gelen
    // yeniden çizimin çerez kabını Next zaten yeniler, o kütüğü baştan okur)
    await kutukDegisti();
    await logActivity(me, "Şube silindi", `${mevcut.name} (${id})`);
    refresh();
    return { id, silindi: true };
  });
}

const trashInput = z.object({ id: z.string().trim().min(1), confirmName: z.string().max(BRANCH_NAME_MAX * 2) });

/**
 * Kaydı olan şubeyi Silinenler'e taşır (docs/SUBE.md › Şube işlemleri › Silme). Şube kapalı olmalı (önce kapatma: kasa ve
 * kurulum kodları orada ele alınır), sabit kayıt taşınmaz, şubenin adı yazılarak onaylanır (baş/son boşluk ve büyük-küçük
 * harf farkı yok sayılır), başka şube bu şubenin ayarını kullanıyorsa, şubenin faturası ya da kapanmış ayda para kaydı varsa
 * taşınmaz (tasimaEngeli). Tek işlemde: şube satırı kilitlenir,
 * kurallar kilidin altında yeniden sorulur, silinme anı ve taşıyan yazılır, bekleyen kurulum kodları iptal olur. Kayıtlar
 * durur; şube hiçbir listede, seçicide ve kasada görünmez, para tutarları "Tümü"den düşer. Geri alma restoreBranch'te.
 * Dışa aktarma (kayıtları indir) sunucuda zorlanmaz (indirme kanıtlanamaz): ekran ilk adım olarak sunar. Yalnız asıl
 * yönetici, konsol oturumuyla
 */
export async function moveBranchToTrash(input: z.input<typeof trashInput>) {
  return attempt(async () => {
    const me = await requireAnaAdmin("subeSilme");
    const d = trashInput.parse(input);
    const db = getDb();
    const once = await getBranch(db, d.id);
    if (!once) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
    const hata = tasimaReddi(once);
    if (hata) throw new UserError(hata);
    if (!adOnayiTutar(d.confirmName, once.name)) throw new UserError(dilli(subeSilmeMetin, (m) => m.adTutmuyor));
    const bagli = await branchSettingsCloseError(db, once, BRANCH_SETTING_GROUPS);
    if (bagli) throw new UserError(bagli);
    const { ad, iptal } = await db.transaction(async (tx) => {
      // Önce şube satırı, sonra dönem (ay arada kapanamaz): para kaydının kilit sırası (src/server/para.ts paraKaydiKilidi).
      // Kayıt satırı önce tutarsa taşıma bekler ve kaydı görür; beklerken dönem kilidini tutmaz, ay kapanışı onu beklemez.
      // Yarış: kapatma/açma ve ad değişikliği aynı satırı yazar; kurallar kilidin altında yeniden
      const [row] = await tx
        .select({ id: s.branches.id, name: s.branches.name, active: s.branches.active, deletedAt: s.branches.deletedAt })
        .from(s.branches)
        .where(eq(s.branches.id, d.id))
        .for("update");
      if (!row) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
      const yeniden = tasimaReddi(row);
      if (yeniden) throw new UserError(yeniden);
      if (!adOnayiTutar(d.confirmName, row.name)) throw new UserError(dilli(subeSilmeMetin, (m) => m.adTutmuyor));
      // Arada başka şube bu şubenin ayarına bağlanmış olabilir (same_as yabancı anahtarı kilitte bekler)
      const bag = await branchSettingsCloseError(tx, once, BRANCH_SETTING_GROUPS);
      if (bag) throw new UserError(bag);
      const engel = await tasimaEngeli(tx, d.id, await closedMonthsLocked(tx));
      if (engel) throw new UserError(engel);
      await tx.update(s.branches).set({ deletedAt: new Date(), deletedBy: me.name, updatedAt: new Date() }).where(eq(s.branches.id, d.id));
      return { ad: row.name, iptal: await revokePendingInstalls(tx, d.id) };
    });
    // Kasa listesi ve anahtarlar bu sunucuda hemen düşer: silinen şubenin anahtarı bir sonraki istekte geçmez
    forgetPosBranches();
    await kutukDegisti();
    await logActivity(me, "Şube Silinenler'e taşındı", [`${ad} (${d.id})`, iptal ? `${iptal} bekleyen kurulum bağlantısı iptal edildi` : null].filter(Boolean).join(" · "), { branchId: null });
    refresh();
    return { id: d.id };
  });
}

/**
 * Silinenler'deki şubeyi geri alır: silinme işareti boşalır, şube kapalı kalır (yeniden açma bugünkü kapatma/açma
 * akışıyla). Aynı adda silinmemiş şube varsa ("önce onu yeniden adlandırın") ya da şubenin kapanmış ayda para kaydı varsa
 * geri alınmaz (ay açılınca alınır). Yalnız asıl yönetici, konsol oturumuyla
 */
export async function restoreBranch(input: z.input<typeof deleteInput>) {
  return attempt(async () => {
    const me = await requireAnaAdmin("subeSilme");
    const { id } = deleteInput.parse(input);
    const db = getDb();
    const ad = await db.transaction(async (tx) => {
      // Kilit sırası taşımadaki gibi: önce şube satırı, sonra dönem
      const [row] = await tx.select({ id: s.branches.id, name: s.branches.name, deletedAt: s.branches.deletedAt }).from(s.branches).where(eq(s.branches.id, id)).for("update");
      if (!row) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
      const digerleri = await tx.select({ id: s.branches.id, name: s.branches.name, deletedAt: s.branches.deletedAt }).from(s.branches);
      // Şube Silinenler'deyken kapanan ay onsuz mühürlendi: geri gelince o ayın "Tümü"sü değişirdi
      const aylar = await subeninKapaliAylari(tx, id, await closedMonthsLocked(tx));
      const hata = (dil: Dil) => geriAlmaHatasi(row, digerleri, dil) ?? (aylar.length ? KAPALI_AY_ENGELI(aylar, "geri-alma", dil) : null);
      if (hata("tr")) throw new UserError(ikiDilde((dil) => hata(dil)!));
      await tx.update(s.branches).set({ deletedAt: null, deletedBy: null, updatedAt: new Date() }).where(eq(s.branches.id, id));
      return row.name;
    });
    forgetPosBranches();
    await kutukDegisti();
    await logActivity(me, "Şube Silinenler'den geri alındı", `${ad} (${id}) · kapalı`, { branchId: null });
    refresh();
    return { id };
  });
}

/**
 * Kalıcı silmenin önizlemesi (Silinenler › Kalıcı sil penceresi): engeller, silinecek ve boşaltılacak satırlar tablo tablo.
 * Yazmaz. Yalnız asıl yönetici, konsol oturumuyla
 */
export async function purgePreview(input: z.input<typeof deleteInput>) {
  return attempt(async (): Promise<KaliciSilmeOnizleme & { id: string; name: string }> => {
    await requireAnaAdmin("subeSilme");
    const { id } = deleteInput.parse(input);
    const db = getDb();
    const b = await getBranch(db, id);
    if (!b) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
    if (kaliciSilmeHatasi(b, "tr")) throw new UserError(ikiDilde((dil) => kaliciSilmeHatasi(b, dil)!));
    return { id, name: b.name, ...(await kaliciSilmeOnizleme(db, id, await closedMonthsLocked(db), await istekDili())) };
  });
}

const purgeInput = z.object({ id: z.string().trim().min(1), confirmName: z.string().max(BRANCH_NAME_MAX * 2) });

/**
 * Silinenler'deki şubeyi kalıcı siler (docs/SUBE.md › Kalıcı silme; kurallar src/server/sube-kalici-silme.ts). Şube
 * Silinenler'de ve sabit olmayan bir kayıt olmalı, adı yazılarak onaylanır; başka şubeye ya da işletme geneline dokunan kayıt
 * varsa (fatura, kapanmış ayda para kaydı, kasadan ödenen cari kaydı, şubeler arası transfer, başka şubenin ayar bağı, müdür
 * hesabı …) silinmez ve ne yapılacağı söylenir. Tek işlemde: şube satırı kilitlenir, kurallar ve engeller kilidin altında
 * yeniden sorulur, şubenin durum kayıtları (Paraşüt oturumu, kasa kaydı) ve satırları yabancı anahtar sırasıyla silinir,
 * bağlar boşaltılır, en sonda şube satırı. Geri alınamaz; tablo başına sayılar işlem
 * geçmişine yazılır. Yalnız asıl yönetici, konsol oturumuyla
 */
export async function purgeBranch(input: z.input<typeof purgeInput>) {
  return attempt(async () => {
    const me = await requireAnaAdmin("subeSilme");
    const d = purgeInput.parse(input);
    const db = getDb();
    const once = await getBranch(db, d.id);
    if (!once) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
    if (kaliciSilmeHatasi(once, "tr")) throw new UserError(ikiDilde((dil) => kaliciSilmeHatasi(once, dil)!));
    if (!adOnayiTutar(d.confirmName, once.name)) throw new UserError(dilli(subeSilmeMetin, (m) => m.adTutmuyor));
    const { ad, sonuc } = await db.transaction(async (tx) => {
      // Kilit sırası taşımadaki gibi: önce şube satırı, sonra dönem (ay arada kapanamaz). O anda yazılan para kaydı ya
      // önce biter ve burada görülür ya da şube gidince yabancı anahtarda reddedilir (paraKaydiKilidi)
      const [row] = await tx
        .select({ id: s.branches.id, name: s.branches.name, active: s.branches.active, deletedAt: s.branches.deletedAt })
        .from(s.branches)
        .where(eq(s.branches.id, d.id))
        .for("update");
      if (!row) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
      if (kaliciSilmeHatasi(row, "tr")) throw new UserError(ikiDilde((dil) => kaliciSilmeHatasi(row, dil)!));
      if (!adOnayiTutar(d.confirmName, row.name)) throw new UserError(dilli(subeSilmeMetin, (m) => m.adTutmuyor));
      // Engeller kilidin altında: önizlemeden sonra yazılmış fatura ya da bağ silmeyi durdurur
      const engeller = await ikiDilliEngeller(tx, d.id, await closedMonthsLocked(tx));
      if (engeller.length) throw new UserError(ikiDilde((dil) => subeSilmeMetin(dil).kaliciSilinemez(row.name, engeller.map((e) => e.metin[dil]).join("; "))));
      return { ad: row.name, sonuc: await kaliciSilmeUygula(tx, d.id) };
    });
    // Silinen personelin belge dosyaları (sağlık raporu, kimlik …): satırları cascade ile gitti
    const { belgeler, ...sayilar } = sonuc;
    await dropStaffDocFiles(belgeler);
    forgetPosBranches();
    await kutukDegisti();
    const say = (rows: { tablo: string; sayi: number }[]) => rows.map((r) => `${r.tablo} ${r.sayi}`).join(", ");
    await logActivity(
      me,
      "Şube kalıcı silindi",
      // Toplam ve boşaltılanlar önde: ayrıntı sınırında kesilirse tablo listesinin sonu düşer
      [
        `${ad} (${d.id})`,
        `${sonuc.silinen.reduce((a, r) => a + r.sayi, 0)} satır silindi`,
        sonuc.bosaltilan.length ? `boşaltılan: ${say(sonuc.bosaltilan)}` : null,
        sonuc.silinen.length ? `silinen: ${say(sonuc.silinen)}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      { branchId: null },
    );
    refresh();
    return { id: d.id, ...sayilar };
  });
}

/**
 * Panelin şube seçimini çereze yazar (docs/SUBE.md › Seçici). Yalnız görünümü süzer, YETKİ VERMEZ: her uç ayrıca
 * `requireAdmin`/`requireUser` ile korunur, bu yüzden personel de kendi ekranlarında şube değiştirebilir.
 * Tanınmayan ya da pasif kimlik "hepsi"ye düşer (`parseBranchScope`), yani çerezde hiçbir zaman çöp durmaz.
 * Şubelerle sınırlı yönetici yalnız kendi açık şubelerini ve "Tümü"yü (şubelerinin toplamı) seçer; başka kimlik
 * reddedilir, "Tümü"ye düşürülmez (docs/ROLLER.md › Şubelerle sınırlı yönetici)
 */
export async function chooseBranchScope(input: unknown) {
  return attempt(async () => {
    const me = await requireUser("sube");
    const { scope } = scopeInput.parse(input);
    // Şubesi seçilmiş personel başka şubeye geçemez (seçim zaten kişinin şubesinde kilitli, src/server/branch-scope.ts).
    // Kilitsiz personel mağaza ve yurt dışı şubesini seçemez: seçim "Tümü"ye düşer (KP-56 kural b, seciciSubeleri)
    const kilit = await staffBranchLock();
    const g = kapsamliMi(me) ? await gorunurSubeler() : null;
    // yönetici-kapsamı: sube "Tümü" ya da kişinin açık şubesi; başka kimlik reddedilir
    if (g && scope !== ALL_BRANCHES && !g.subeler.some((b) => b.id === scope)) throw new UserError(KAPSAM_METINLERI[g.kapsamli!.dil].SECIM);
    const secim = parseBranchScope(scope, seciciSubeleri(await listBranches(), me, kilit));
    if (!g && kilit && secim !== kilit) throw new UserError(dilli(canliHata, (m) => m.subeKilitli));
    (await cookies()).set(BRANCH_COOKIE, secim, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    refresh();
    return { scope: secim };
  });
}
