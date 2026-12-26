"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import type { Dil } from "@/lib/dil";
import { dilli, ikiDilde } from "@/lib/dil/hata";
import { kasaHata } from "@/lib/kasa-hata-metin";
import { BRANCH_FEATURE_IDS } from "@/lib/branch-features";
import {
  BLIND_COUNT_GROUP,
  BRANCH_IDENTITY_FIELDS,
  BRANCH_IDENTITY_GROUP,
  BRANCH_IDENTITY_MAX,
  type BranchIdentitySetting,
  branchSettingGroup,
  CALENDAR_GROUP,
  EVENING_HOUR_MAX,
  EVENING_HOUR_MIN,
  ASILPOS_GROUP,
  OZET_TABANI_GROUP,
  OZET_TABANI_MAX,
  OZET_TABANI_MIN,
  PARASUT_GROUP,
  SHIFT_PRESET_GROUP,
  STOCK_LEDGER_GROUP,
  TILL_DEVICE_GROUP,
  tillDeviceError,
  tillDeviceLabel,
  type TillDevice,
} from "@/lib/branch-settings/groups";
import { BRANCH_ID_MAX } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { addDays, dayAblativeTR } from "@/lib/reminders";
import { invoiceToStockText, planInvoiceToStock } from "@/lib/stok-defteri/kabul";
import { effectiveKip, STOCK_LEDGER_KIP_LABEL, STOCK_LEDGER_KIPS } from "@/lib/stok-defteri/mal-girisi";
import { ASILPOS_SECRET_MIN } from "@/lib/asilpos/request";
import { LEGACY_POS_BRANCH_ID } from "@/lib/pos/tills";
import { ozetTabaniKartiAcik } from "@/lib/ozet-para";
import { subeParasi } from "@/lib/para";
import type { StepUpConfirm } from "@/lib/step-up";
import { subeAyarHata } from "@/lib/sube-ayar-hata-metin";
import { PRESET_KEYS, PRESET_LABELS, presetHours, presetText, shiftPresetsError, shiftPresetsOf, type SavedShiftPreset } from "@/lib/vardiya";
import { vardiyaOrtakMetin } from "@/lib/vardiya-ortak-metin";
import { VARSAYILAN_OZET_TABANI } from "@/lib/weekly/core";
import { requireAdmin, requireAnaAdmin } from "@/server/auth/dal";
import { requireStepUp } from "@/server/auth/step-up";
import { setBranchFeatureTx } from "@/server/branch-features";
import { linkBranchSetting, lockGroup, logSetting, putBranchSetting, resolveBranchSetting, unlinkBranchSetting } from "@/server/branch-settings";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { kapsamKaydiKapisi, kapsamYazimKapisi } from "@/server/kapsam-kosulu";
import { forgetPosKeys, posKeyTaken } from "@/server/asilpos/branch";
import { loadPosTillIds } from "@/server/pos/tills";
import { beforeParasutLink, invoiceSourceOf } from "@/server/parasut/accounts";

import { attempt, UserError, zDate } from "./util";

// Şube başına ayarların "Diğer şubeyle aynı" seçimi (docs/SUBE.md › Şube başına ayarlar). Yalnız yönetici; şubelerle sınırlı
// yönetici yalnız kendi şubelerinin ayarını yazar (kapsamKaydiKapisi; docs/ROLLER.md). Değerlerin
// kendisi grubun kendi ucundan yazılır (kasa raporu alıcıları: cash-report.ts updateCashSettings).

const linkInput = z.object({
  branchId: z.string().trim().min(1).max(BRANCH_ID_MAX),
  group: z.string().trim().min(1).max(40),
  /** Bağlanacak şube; null: "aynı" kapatılır, o anki değer şubeye kopyalanır */
  sameAs: z.string().trim().min(1).max(BRANCH_ID_MAX).nullable(),
});

/**
 * Şubenin bir gruptaki "Diğer şubeyle aynı" seçimini değiştirir. Açılınca şubenin kendi değeri silinir, değer hedeften
 * okunur; kapatılınca o anki değer şubeye kopyalanır (gizli alanlar kopyalanmaz: `secretsLeft` yeniden girilecekler).
 * Tek işlem; işlem geçmişine yazılır.
 *
 * Paraşüt hesabı (docs/PARASUT.md › Şube başına Paraşüt hesabı) istisnadır: kapatılınca hiçbir şey kopyalanmaz (aynı
 * firma iki hesaptan iki kez eşitlenip faturaları çiftlerdi), şube boş bir hesapla başlar ve bağlanmayı bekler. Açılınca
 * şubenin kendi hesabından fatura geldiyse reddedilir; gelmediyse hesabın ayarları, oturumu ve eşitleme durumu aynı
 * işlemde silinir (beforeParasutLink).
 */
export async function setBranchSettingLink(input: z.input<typeof linkInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = linkInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const group = branchSettingGroup(d.group);
    if (!group) throw new UserError(dilli(kasaHata, (m) => m.ayarGrubuBulunamadi));
    // Bağ yalnız kişinin kendi şubeleri arasında; Paraşüt hesabı işletme genelinin (bütün Türk lirası şubeleri onunsa)
    if (d.sameAs) kapsamYazimKapisi(d.sameAs, me);
    if (group.id === PARASUT_GROUP.id) kapsamKaydiKapisi(null, me);
    const branches = await listBranches();
    const name = (id: string) => branches.find((b) => b.id === id)?.name ?? id;
    const out = await getDb().transaction(async (tx) => {
      if (d.sameAs) {
        if (group.id === PARASUT_GROUP.id) await beforeParasutLink(tx, d.branchId);
        await linkBranchSetting(tx, group, d.branchId, d.sameAs, me.name);
        await logSetting(tx, me, "Şube ayarı", `${name(d.branchId)} · ${group.label}: ${name(d.sameAs)} ile aynı`, d.branchId); // dil-sabit: işlem geçmişi
        return { secretsLeft: [] as string[] };
      }
      const r = await unlinkBranchSetting(tx, group, d.branchId, me.name);
      const what = group.id === PARASUT_GROUP.id ? "ayrı hesap (boş; Paraşüt ekranından bağlanacak)" : "kendi ayarı (değerler kopyalandı)"; // dil-sabit: işlem geçmişi
      await logSetting(tx, me, "Şube ayarı", `${name(d.branchId)} · ${group.label}: ${what}`, d.branchId); // dil-sabit: işlem geçmişi
      return r;
    });
    refresh();
    return out;
  });
}

const featureInput = z.object({
  branchId: z.string().trim().min(1).max(BRANCH_ID_MAX),
  feature: z.enum(BRANCH_FEATURE_IDS),
  on: z.boolean(),
});

/**
 * Şube özelliğini (karaoke, uygulama siparişi, garson çağır, yemek kartı; docs/SUBE.md › Şube özellikleri) açar ya da
 * kapatır. Yalnız yönetici; tek işlem, özellik kilidiyle (karaoke iki şubede açılamaz); işlem geçmişine yazılır. Kapalı
 * özelliğin menüsü, ekranı ve bildirimi o şubede gizlenir.
 */
export async function setBranchFeature(input: z.input<typeof featureInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = featureInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const out = await getDb().transaction((tx) => setBranchFeatureTx(tx, d, me));
    refresh();
    return out;
  });
}

const zBranch = z.string().trim().min(1).max(BRANCH_ID_MAX);
/** İletilerin Türkçesi; İngilizcesi kayıt defterinde (src/lib/sube-ayar-hata-metin.ts) */
const RET = subeAyarHata.tr;

const calendarInput = z.object({
  branchId: zBranch,
  openDays: z.number({ message: RET.takvim.gunYok }).int(RET.takvim.tamGun).min(1, RET.takvim.enAzGun).max(31, RET.takvim.enFazlaGun),
  eveningHour: z
    .number({ message: RET.takvim.saatSecin })
    .int(RET.takvim.saatSecin)
    .min(EVENING_HOUR_MIN, RET.takvim.enErken(String(EVENING_HOUR_MIN)))
    .max(EVENING_HOUR_MAX, RET.takvim.enGec(String(EVENING_HOUR_MAX))),
});

/**
 * Şubenin çalışma takvimi (şube ayarı isletme.takvim; docs/SUBE.md › Şube başına ayarlar): ayda açık gün (başabaş ve
 * günlük giderler) ve kasa raporunun beklendiği saat (zil ve Bugün). Yalnız yönetici; tek işlem, işlem geçmişine eski →
 * yeni. Şube başka şubenin takvimini kullanıyorsa yazılmaz (önce "aynı" kapatılır)
 */
export async function saveBranchCalendar(input: z.input<typeof calendarInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = calendarInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const name = (await listBranches()).find((b) => b.id === d.branchId)?.name ?? d.branchId;
    const changed = await getDb().transaction(async (tx) => {
      await lockGroup(tx, CALENDAR_GROUP.id);
      const prev = (await resolveBranchSetting(CALENDAR_GROUP, d.branchId, tx)).value;
      const parts = [
        prev.openDays !== d.openDays ? `ayda açık gün ${prev.openDays} → ${d.openDays}` : null, // dil-sabit: işlem geçmişi
        prev.eveningHour !== d.eveningHour ? `kasa raporu saati ${prev.eveningHour}:00 → ${d.eveningHour}:00` : null, // dil-sabit: işlem geçmişi
      ].filter((x): x is string => x !== null);
      if (!parts.length) return 0;
      await putBranchSetting(tx, CALENDAR_GROUP, d.branchId, { openDays: d.openDays, eveningHour: d.eveningHour }, me.name);
      await logSetting(tx, me, "Şube ayarı", `${name} · ${CALENDAR_GROUP.label}: ${parts.join(", ")}`, d.branchId); // dil-sabit: işlem geçmişi
      return parts.length;
    });
    if (changed) refresh();
    return { changed };
  });
}

const deviceInput = z.object({
  branchId: zBranch,
  device: z.enum(["pavo", "tokenx", "tokenkablo", "diger"] as const satisfies readonly TillDevice[]).nullable(),
  registerNo: z.string().trim().max(40, RET.cihaz.sicilUzun).nullable(),
  bank: z.string().trim().max(60, RET.cihaz.bankaUzun).nullable(),
});

/**
 * Şubenin banka POS'u ve yazarkasası (şube ayarı kasa.cihaz): cihazın türü, sicil no ve bankası. Kasa raporu
 * e-postasının yazarkasa başlığı, akşam hatırlatmasının metni ve AsilPOS'un cihazı henüz göndermediği gündeki fotoğraf
 * okuması bunu kullanır. Yalnız yönetici; tek işlem, işlem geçmişine yazılır. Ülkesi TR olmayan şubede Türkiye'nin
 * yazarkasası (Pavo, TokenX, Beko) yeni seçilemez (KP-10; tillDeviceError)
 */
export async function saveTillDevice(input: z.input<typeof deviceInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = deviceInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const branch = (await listBranches()).find((b) => b.id === d.branchId);
    const name = branch?.name ?? d.branchId;
    const value = await getDb().transaction(async (tx) => {
      const onceki = (await resolveBranchSetting(TILL_DEVICE_GROUP, d.branchId, tx)).value.device;
      if (tillDeviceError(d.device, branch?.country, onceki, "tr")) throw new UserError(ikiDilde((dil) => tillDeviceError(d.device, branch?.country, onceki, dil)!));
      const v = await putBranchSetting(
        tx,
        TILL_DEVICE_GROUP,
        d.branchId,
        { device: d.device, registerNo: d.registerNo || null, bank: d.bank || null },
        me.name,
      );
      const what = [v.device ? tillDeviceLabel(v.device, "tr") : "cihaz belirtilmedi", v.registerNo ? `sicil ${v.registerNo}` : null, v.bank].filter(Boolean).join(" · "); // dil-sabit: işlem geçmişi
      await logSetting(tx, me, "Şube ayarı", `${name} · ${TILL_DEVICE_GROUP.label}: ${what}`, d.branchId); // dil-sabit: işlem geçmişi
      return v;
    });
    refresh();
    return value;
  });
}

const identityText = (alan: keyof BranchIdentitySetting) => z.string().max(BRANCH_IDENTITY_MAX[alan], RET.kimlik[alan](String(BRANCH_IDENTITY_MAX[alan]))).nullable();
const identityInput = z.object({
  branchId: zBranch,
  isletme: identityText("isletme"),
  adres: identityText("adres"),
  telefon: identityText("telefon"),
  fisUst: identityText("fisUst"),
  fisAlt: identityText("fisAlt"),
});

/** Kimlik alanlarının işlem geçmişindeki adı */
const IDENTITY_LABEL: Record<keyof BranchIdentitySetting, string> = { isletme: "işletme adı", adres: "adres", telefon: "telefon", fisUst: "fiş üstü", fisAlt: "fiş altı" }; // dil-sabit: işlem geçmişi

/**
 * Şubenin kasadaki kimliği (şube ayarı sube.kimlik; TUT-1 PR-4, docs/ASILPOS.md › Kimlik): işletme adı, adres, telefon, fiş
 * üstü ve fiş altı. AsilPOS kasası bağlantı sorusunda (en geç 10 dakika) alır ve kendi ayarının üstüne bindirir; boş alan
 * gitmez, kasa kendi değerini kullanır. Değer grubun okuyucusuyla temizlenir (kasanın sınırları). Yalnız yönetici; tek
 * işlem, işlem geçmişine yalnız değişen alanların adı yazılır (adres ve telefon geçmişe yazılmaz)
 */
export async function saveBranchIdentity(input: z.input<typeof identityInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = identityInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const name = (await listBranches()).find((b) => b.id === d.branchId)?.name ?? d.branchId;
    const res = await getDb().transaction(async (tx) => {
      await lockGroup(tx, BRANCH_IDENTITY_GROUP.id);
      const prev = (await resolveBranchSetting(BRANCH_IDENTITY_GROUP, d.branchId, tx)).value;
      const next = BRANCH_IDENTITY_GROUP.read({ isletme: d.isletme, adres: d.adres, telefon: d.telefon, fisUst: d.fisUst, fisAlt: d.fisAlt }, process.env);
      const changed = BRANCH_IDENTITY_FIELDS.filter((k) => prev[k] !== next[k]);
      if (!changed.length) return { value: prev, changed: 0 };
      const value = await putBranchSetting(tx, BRANCH_IDENTITY_GROUP, d.branchId, next, me.name);
      await logSetting(tx, me, "Şube ayarı", `${name} · ${BRANCH_IDENTITY_GROUP.label}: ${changed.map((k) => IDENTITY_LABEL[k]).join(", ")} değişti`, d.branchId); // dil-sabit: işlem geçmişi
      return { value, changed: changed.length };
    });
    if (res.changed) refresh();
    return res;
  });
}

const blindInput = z.object({ branchId: zBranch, enabled: z.boolean() });

/**
 * Şubenin kör sayım ayarı (şube ayarı kasa.kor; docs/KASA-RAPORU.md › Kör sayım): açıkken personel kasa raporunda önce
 * sayımı kilitler, fark sonra görünür. Yalnız yönetici; tek işlem, işlem geçmişine yazılır. Bugün kilitlenmiş sayımlar
 * yerinde kalır; kapatılınca personelin raporu kilidi beklemez
 */
export async function saveBlindCount(input: z.input<typeof blindInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = blindInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const name = (await listBranches()).find((b) => b.id === d.branchId)?.name ?? d.branchId;
    const value = await getDb().transaction(async (tx) => {
      const v = await putBranchSetting(tx, BLIND_COUNT_GROUP, d.branchId, { enabled: d.enabled }, me.name);
      await logSetting(tx, me, "Şube ayarı", `${name} · ${BLIND_COUNT_GROUP.label}: ${d.enabled ? "açık" : "kapalı"}`, d.branchId); // dil-sabit: işlem geçmişi
      return v;
    });
    refresh();
    return value;
  });
}

/** Taban alanı: tam sayı, şubenin parasıyla; null girilmemiş (bugünkü sayı) */
const tabanAlani = (ret: typeof RET.taban.madde) =>
  z
    .number({ message: ret.yok })
    .int(ret.tamSayi)
    .min(OZET_TABANI_MIN, ret.enAz(String(OZET_TABANI_MIN)))
    .max(OZET_TABANI_MAX, ret.cokBuyuk)
    .nullable();
const ozetTabaniInput = z.object({
  branchId: zBranch,
  madde: tabanAlani(RET.taban.madde),
  /** Verilmezse kayıtlı değer kalır (kartta stok alanı yalnız stok kaynağı açıkken çizilir) */
  stok: tabanAlani(RET.taban.stok).optional(),
});

/**
 * Şubenin haftalık özet tabanı (şube ayarı ozet.taban; PN09-taban, docs/HAFTALIK-OZET.md › Başka para birimli şube): para
 * birimi Türk lirası olmayan şubenin ayrı haftalık özetinde bundan az tutarlı madde yer almaz. Değer şubenin parasıyladır,
 * çevrilmez; null bugünkü sayıya döner (100 ve 500). Yalnız yönetici ve yalnız yabancı para birimli şubede (Türk lirası
 * özeti işletme genelidir; ozetTabaniKartiAcik). Tek işlem, işlem geçmişine eski → yeni (şubenin parasıyla)
 */
export async function saveOzetTabani(input: z.input<typeof ozetTabaniInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = ozetTabaniInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const branch = (await listBranches()).find((b) => b.id === d.branchId);
    if (!branch) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadiSayfayiYenileyin));
    if (!ozetTabaniKartiAcik(branch)) throw new UserError(dilli(subeAyarHata, (m) => m.taban.turkLirasi(branch.name)));
    const para = subeParasi(branch);
    const text = (v: number | null, varsayilan: number) => (v === null ? `varsayılan (${para.tl(varsayilan)})` : para.tl(v)); // dil-sabit: işlem geçmişi
    const changed = await getDb().transaction(async (tx) => {
      await lockGroup(tx, OZET_TABANI_GROUP.id);
      const prev = (await resolveBranchSetting(OZET_TABANI_GROUP, d.branchId, tx)).value;
      const parts = [
        prev.madde !== d.madde ? `madde ${text(prev.madde, VARSAYILAN_OZET_TABANI.madde)} → ${text(d.madde, VARSAYILAN_OZET_TABANI.madde)}` : null, // dil-sabit: işlem geçmişi
        d.stok !== undefined && prev.stok !== d.stok ? `stok farkı ${text(prev.stok, VARSAYILAN_OZET_TABANI.stok)} → ${text(d.stok, VARSAYILAN_OZET_TABANI.stok)}` : null, // dil-sabit: işlem geçmişi
      ].filter((x): x is string => x !== null);
      if (!parts.length) return 0;
      await putBranchSetting(tx, OZET_TABANI_GROUP, d.branchId, { madde: d.madde, ...(d.stok !== undefined ? { stok: d.stok } : {}) }, me.name);
      await logSetting(tx, me, "Şube ayarı", `${branch.name} · ${OZET_TABANI_GROUP.label}: ${parts.join(", ")}`, d.branchId); // dil-sabit: işlem geçmişi
      return parts.length;
    });
    if (changed) refresh();
    return { changed };
  });
}

const invoiceToStockInput = z.object({
  branchId: zBranch,
  on: z.boolean(),
  /** "Şu günden itibaren"; verilmezse bugün (iş günü). Geçmiş gün reddedilir (defterin geçmişi değişmez) */
  from: zDate.optional(),
});

/**
 * Şubenin "Faturayla stok girişi" ayarı (şube ayarı stok.defter; docs/STOK-DEFTERI.md › Faturayla stok girişi; ST1-5a): açıkken
 * şubenin eşlenmiş fatura kalemleri kendi gününde stoğa girer (bugünkü davranış); kapalıyken "Bekleyen girişler"de "Stoğa ekle
 * bekliyor" durur. Ayar TARİHLİ ("şu günden itibaren"): değişince önceki girişler kalır, defterin geçmişi zıplamaz. Yalnız yönetici
 * (personel ayarı ve Bekleyenler'i görmez); yalnız şubeye fatura geliyorsa (kart da öyle). Tek işlem, işlem geçmişine yazılır.
 */
export async function saveInvoiceToStock(input: z.input<typeof invoiceToStockInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = invoiceToStockInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const source = await invoiceSourceOf(d.branchId);
    if (!source.linked) throw new UserError(dilli(subeAyarHata, (m) => m.fatura.baglantiYok));
    const today = businessDate(new Date());
    const from = d.from ?? today;
    if (from > addDays(today, 366)) throw new UserError(dilli(subeAyarHata, (m) => m.fatura.cokIleri));
    const name = (await listBranches()).find((b) => b.id === d.branchId)?.name ?? d.branchId;
    const value = await getDb().transaction(async (tx) => {
      await lockGroup(tx, STOCK_LEDGER_GROUP.id);
      const current = await resolveBranchSetting(STOCK_LEDGER_GROUP, d.branchId, tx);
      const planla = (dil?: Dil) => planInvoiceToStock(current.value.invoiceToStock, today, { from, on: d.on }, dil);
      const plan = planla();
      if ("error" in plan) {
        throw new UserError(
          ikiDilde((dil) => {
            const r = planla(dil);
            return "error" in r ? r.error : "";
          }),
        );
      }
      const v = await putBranchSetting(tx, STOCK_LEDGER_GROUP, d.branchId, { invoiceToStock: plan.changes }, me.name);
      await logSetting(tx, me, "Şube ayarı", `${name} · ${STOCK_LEDGER_GROUP.label}: ${invoiceToStockText(d.on, from, (day) => dayAblativeTR(day, "tr"), "tr")}`, d.branchId); // dil-sabit: işlem geçmişi
      return v;
    });
    refresh();
    return value;
  });
}

const kipInput = z.object({ branchId: zBranch, kip: z.enum(STOCK_LEDGER_KIPS).nullable() });

/**
 * Şubenin stok kipi (şube ayarı stok.defter.kip; ST1-4c, tasarım §9.1): faturalı ya da faturasız; null "varsayılan"
 * (fatura bağlantısı varsa faturalı). Yalnız uyarıların dilini değiştirir, hesap aynıdır. Yalnız yönetici; tek işlem,
 * işlem geçmişine yazılır. Faturayla stok girişi değişiklikleri korunur (putBranchSetting yalnız verilen alanı yazar)
 */
export async function saveStockLedgerKip(input: z.input<typeof kipInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = kipInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const branch = (await listBranches()).find((b) => b.id === d.branchId);
    if (!branch) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadiSayfayiYenileyin));
    const source = await invoiceSourceOf(d.branchId);
    const value = await getDb().transaction(async (tx) => {
      const v = await putBranchSetting(tx, STOCK_LEDGER_GROUP, d.branchId, { kip: d.kip }, me.name);
      const shown = STOCK_LEDGER_KIP_LABEL[effectiveKip(d.kip, source.linked)];
      await logSetting(tx, me, "Şube ayarı", `${branch.name} · Stok kipi: ${d.kip ? shown : `varsayılan (${shown.toLocaleLowerCase("tr")})`}`, d.branchId); // dil-sabit: işlem geçmişi
      return v;
    });
    refresh();
    return value;
  });
}

/** Hazır vardiyanın saatleri ("09:00", "18:00"); null: şubede bu vardiya yok */
const presetClock = z.object({ start: z.string().trim().max(5), end: z.string().trim().max(5) }).nullable();
const presetInput = z.object({ branchId: zBranch, morning: presetClock, evening: presetClock });

/** Hazır vardiyaların işlem geçmişindeki metni: "Sabahçı 09:00–18:00 · Akşamcı 16:00–01:00" ya da "hazır vardiya yok" */
const presetsLogText = (list: readonly SavedShiftPreset[]) => (list.length ? list.map((p) => `${PRESET_LABELS[p.key]} ${presetText(p)}`).join(" · ") : "hazır vardiya yok"); // dil-sabit: işlem geçmişi

/**
 * Şubenin hazır vardiyaları (şube ayarı vardiya.hazir; docs/VARDIYA.md › Hazır vardiyalar): Vardiya ekranındaki S
 * (sabahçı) ve A (akşamcı) düğmelerinin saatleri. Saatler kutunun okuyucusuyla aynı kuralla okunur (bitiş başlangıçtan
 * önceyse ertesi gün, en çok 16 saat, en geç 06:00); iki vardiya aynı saatte olamaz. Yalnız yönetici; tek işlem, işlem
 * geçmişine eski → yeni. Kayıtlı haftaların hücreleri değişmez (yeni saatle eşleşmeyen eski hücre "başka saat" görünür)
 */
export async function saveShiftPresets(input: z.input<typeof presetInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = presetInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const list: SavedShiftPreset[] = [];
    for (const key of PRESET_KEYS) {
      const v = d[key];
      if (!v) continue;
      const hours = presetHours(v.start, v.end, "tr");
      if ("error" in hours) {
        throw new UserError(
          ikiDilde((dil) => {
            const r = presetHours(v.start, v.end, dil);
            return `${vardiyaOrtakMetin(dil).hazir[key]}: ${"error" in r ? r.error : ""}`;
          }),
        );
      }
      list.push({ key, ...hours });
    }
    if (shiftPresetsError(list, "tr")) throw new UserError(ikiDilde((dil) => shiftPresetsError(list, dil)!));
    const name = (await listBranches()).find((b) => b.id === d.branchId)?.name ?? d.branchId;
    const changed = await getDb().transaction(async (tx) => {
      await lockGroup(tx, SHIFT_PRESET_GROUP.id);
      const prev = (await resolveBranchSetting(SHIFT_PRESET_GROUP, d.branchId, tx)).value.presets;
      const before = presetsLogText(shiftPresetsOf(d.branchId, prev));
      const after = presetsLogText(list);
      // Varsayılan saatlerle aynısı da bir kez yazılır (seçim kaydedilir); kayıtlı değerle aynıysa yazılmaz
      if (prev !== null && before === after) return false;
      await putBranchSetting(tx, SHIFT_PRESET_GROUP, d.branchId, { presets: list }, me.name);
      await logSetting(tx, me, "Şube ayarı", `${name} · ${SHIFT_PRESET_GROUP.label}: ${before === after ? after : `${before} → ${after}`}`, d.branchId); // dil-sabit: işlem geçmişi
      return true;
    });
    if (changed) refresh();
    return { changed };
  });
}

const secretInput = z.object({
  branchId: zBranch,
  /**
   * Yeni anahtar; null: panelde saklanan anahtar silinir (Marina'da ortamdaki ASILPOS_SYNC_SECRET kullanılır, öbür şubede
   * kasa bağlantısız kalır)
   */
  secret: z.string().trim().min(ASILPOS_SECRET_MIN, `Anahtar en az ${ASILPOS_SECRET_MIN} karakter olmalı`).max(256, "Anahtar çok uzun").nullable(), // dil-sabit: yalnız Yönetim konsolundan (P4)
});

/**
 * AsilPOS'un imza anahtarı, kasanın şubesinde (şube ayarı SUBE_AYAR_GRUBU; şifreli, secret-box). Eski kurulumun şubesinde
 * (Marina) saklanan anahtar ortamdaki ASILPOS_SYNC_SECRET'ın önüne geçer; öbür şubeye ortamdaki anahtar hiç hizmet etmez
 * (silinirse kasa bağlantısız kalır). AsilPOS'ta aynı anahtar (LAFMALIYET_SYNC_SECRET) yazılmalıdır. Sitenin anahtarıyla
 * (KARAOKE_SYNC_SECRET) aynısı reddedilir. Anahtar hiçbir yere yazılmaz: işlem geçmişine yalnız "değişti" ya da
 * "silindi", istemciye yalnız durumu döner. Yalnız yönetici ve parolasıyla (anahtar makinenin gün sonu yazımlarının
 * güven kökü: açık kalmış bir oturum sahte gün sonu imzalayamasın, gerçek kasayı 401'e düşüremesin). Çok şube: yeni anahtar
 * kasası AsilPOS olan ya da AsilPOS kurulumu yapılmış şubeye yazılır (kurulu kasanın deneme günleri için); başka şubenin
 * anahtarıyla ya da ortamdaki eski kurulum anahtarıyla aynı olamaz (anahtar şubeyi tanıtır: aynı anahtar bir şubenin
 * günlerini öbürüne yazdırırdı). Silme her şubede (kasa kaynağı değiştiyse eski şubede kalan anahtar silinebilsin).
 * Döndürmek ve silmek yalnız asıl yöneticide (docs/ROLLER.md › Asıl yönetici; 28 Kasım 2026)
 */
export async function saveAsilposSecret(input: z.input<typeof secretInput>, confirm?: StepUpConfirm) {
  return attempt(async () => {
    const me = await requireAnaAdmin("kasaAnahtari");
    const d = secretInput.parse(input);
    const db = getDb();
    if (d.secret !== null) {
      const [{ ids }, [install]] = await Promise.all([
        loadPosTillIds(db, Date.now(), true),
        db.select({ id: s.asilposInstalls.id }).from(s.asilposInstalls).where(eq(s.asilposInstalls.branchId, d.branchId)).limit(1),
      ]);
      if (!ids.includes(d.branchId) && !install) throw new UserError("AsilPOS anahtarı yalnız kasası AsilPOS olan (ya da AsilPOS kurulumu yapılmış) şubede saklanır (Ayarlar › Şubeler › kasa kaynağı)"); // dil-sabit: yalnız Yönetim konsolundan (P4)
      const taken = await posKeyTaken(d.branchId, d.secret, db);
      if (taken) {
        const owner = (await listBranches()).find((b) => b.id === taken)?.name ?? taken;
        throw new UserError(`Bu anahtar ${owner} şubesinin AsilPOS anahtarı; her şubenin kasası kendi anahtarını kullanır, yeni bir anahtar üretin`); // dil-sabit: yalnız Yönetim konsolundan (P4)
      }
    }
    if (d.secret && d.secret === process.env.KARAOKE_SYNC_SECRET?.trim()) throw new UserError("Bu, sitenin anahtarı (KARAOKE_SYNC_SECRET); AsilPOS için ayrı bir anahtar üretin"); // dil-sabit: yalnız Yönetim konsolundan (P4)
    if (d.secret === null && (await resolveBranchSetting(ASILPOS_GROUP, d.branchId, db)).secrets.secret === "none") throw new UserError("Bu şubede panelde saklanan AsilPOS anahtarı yok"); // dil-sabit: yalnız Yönetim konsolundan (P4)
    await requireStepUp(me, confirm, `AsilPOS anahtarı ${d.secret ? "değiştirme" : "silme"}`, "AsilPOS"); // dil-sabit: yalnız Yönetim konsolundan (P4)
    const name = (await listBranches()).find((b) => b.id === d.branchId)?.name ?? d.branchId;
    await db.transaction(async (tx) => {
      await putBranchSetting(tx, ASILPOS_GROUP, d.branchId, { secret: d.secret }, me.name);
      // Silinince: ortamdaki anahtar yalnız eski kurulumun şubesine (Marina) hizmet eder; öbür şubenin kasası bağlantısız kalır
      const dropped = d.branchId === LEGACY_POS_BRANCH_ID ? "silindi (ortamdaki anahtar kullanılır)" : "silindi (şubenin kasası bağlantısız kalır)"; // dil-sabit: yalnız Yönetim konsolundan (P4)
      await logSetting(tx, me, "Şube ayarı", `${name} · AsilPOS anahtarı ${d.secret ? "değiştirildi (panelde, şifreli)" : dropped}`, d.branchId); // dil-sabit: yalnız Yönetim konsolundan (P4)
    });
    forgetPosKeys();
    refresh();
    return { saved: d.secret !== null };
  });
}
