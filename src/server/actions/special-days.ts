"use server";

import { and, eq, gte, isNull, lte, or } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { dilli, ikiDilde, zMetin } from "@/lib/dil/hata";
import { kasaHata } from "@/lib/kasa-hata-metin";
import { businessDate } from "@/lib/cash-report";
import { tillBranches } from "@/lib/branches";
import { CLOSED_AHEAD_TEXT, closedAheadText, CLOSED_REASON_MAX, closedSpecialTitle } from "@/lib/closed-days";
import { foldTR, specialSummary } from "@/lib/ozel-gun";
import { rangeTR } from "@/lib/takvim";
import { addDays, daysBetween, isCalendarDate } from "@/lib/reminders";
import { requireAdmin, requireCan } from "@/server/auth/dal";
import { formBranch, staffBranchRefusal } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { assertMonthOpen } from "@/server/closed-period";
import { lockSpecialDays, recheckClosedRequests, revokeClosedRequests } from "@/server/closed-days";
import { getDb, schema as s } from "@/server/db";
import { genelKayitKapisi, kapsamliKisiOf } from "@/server/kapsam-kosulu";
import { closedRangeEditable, SPECIAL_MAX_AHEAD_DAYS, SPECIAL_MAX_SPAN_DAYS, SPECIAL_PAST_DAYS } from "@/server/special-days";

import { logActivity } from "./log";
import { attempt, UserError, type ActionResult } from "./util";

// Özel günler (yalnız yönetici; docs/OZEL-GUNLER.md): derbi, AVM etkinliği, kampanya ve kafe kapalı günleri.
// Satış tahmini 4 Kasım 2026'da kaldırıldı; bu eylemler oradan buraya taşındı ve tahmin işini tetiklemiyor.
// Özel günler ekranı 4 Aralık 2026'da kaldırıldı (L5): saveSpecialDay ve deleteSpecialDay'i artık hiçbir ekran
// çağırmıyor (satırlar ve testleri kalır); ileri tarihli kapalı gün aşağıdaki iki eylemle Kasa raporu'ndan.
// Personelin kendi girdileri ayrı dosyada (special-days-staff.ts).

/** Özel gün en çok bu kadar gün sürer */
const MAX_SPAN_DAYS = SPECIAL_MAX_SPAN_DAYS;

/** Gerçek bir gün (2026-02-31 değil) */
const zDay = (empty: string) =>
  z
    .string({ message: empty })
    .regex(/^\d{4}-\d{2}-\d{2}$/, empty)
    .refine(isCalendarDate, empty);

const specialInput = z.object({
  id: z.number().int().positive().optional(),
  kind: z.enum(["derbi", "avm", "kampanya", "kapali", "diger"], { message: zMetin(kasaHata, (m) => m.neOldugunuSecin) }),
  title: z.string({ message: zMetin(kasaHata, (m) => m.adGerekli) }).trim().min(1, zMetin(kasaHata, (m) => m.adGerekli)).max(60, zMetin(kasaHata, (m) => m.adEnCok60Karakter)),
  dateFrom: zDay(zMetin(kasaHata, (m) => m.baslangicGununuSecin)),
  dateTo: z.union([zDay(zMetin(kasaHata, (m) => m.bitisGununuSecin)), z.literal(""), z.null()]).optional(),
  effect: z.union([z.literal(0.3), z.literal(0.15), z.literal(0), z.literal(-0.15), z.literal(-0.3)], { message: zMetin(kasaHata, (m) => m.satisaEtkisiniSecin) }),
  note: z
    .string()
    .trim()
    .max(200, zMetin(kasaHata, (m) => m.notEnCok200Karakter))
    .nullish()
    .transform((v) => v || null),
  /**
   * Günün şubesi (her tür; docs/SUBE.md › Özel günlerin şubesi, şube kapsamı C P1-10): boş = bütün şubeler (işletme
   * geneli). Gönderilmezse (eski sekme) düzenlemede kayıtlı şube kalır, yeni kayıt işletme geneli olur
   */
  branchId: z.string().max(24).nullish(),
});

export type SpecialDayInput = z.input<typeof specialInput>;
export interface SpecialDayValues {
  kind: "derbi" | "avm" | "kampanya" | "kapali" | "diger";
  title: string;
  dateFrom: string;
  dateTo: string;
  effect: 0.3 | 0.15 | 0 | -0.15 | -0.3;
  note: string | null;
  /** Günün şubesi (boş = bütün şubeler): "Geri al" aynı şubeye geri yazar */
  branchId?: string | null;
}

/**
 * Özel gün ekler ya da (id ile) düzenler. Kafe kapalıda etki −1 (tahmin 0). Bitiş boşsa aynı gün; en çok 14 gün. Geriye
 * bitişi en çok 60 gün önce olan (tahmin 60 günün kasa raporunu okur: geçmiş gün normal günlerin ortalamasından çıkar,
 * daha eskisi hiçbir şeyi değiştirmez ve listede görünmez), ileriye 1 yıl.
 */
export async function saveSpecialDay(input: SpecialDayInput): Promise<ActionResult<{ id: number; summary: string }>> {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = specialInput.parse(input);
    const dateTo = d.dateTo || d.dateFrom;
    if (dateTo < d.dateFrom) throw new UserError(dilli(kasaHata, (m) => m.bitisBaslangictanOnceOlamaz));
    if (daysBetween(d.dateFrom, dateTo) + 1 > MAX_SPAN_DAYS) throw new UserError(dilli(kasaHata, (m) => m.enCokGunSecilebilir(MAX_SPAN_DAYS)));
    const today = businessDate();
    if (dateTo < addDays(today, -SPECIAL_PAST_DAYS)) throw new UserError(dilli(kasaHata, (m) => m.enCokGunGeriyeIsaretlenebilir(SPECIAL_PAST_DAYS)));
    if (dateTo > addDays(today, SPECIAL_MAX_AHEAD_DAYS)) throw new UserError(dilli(kasaHata, (m) => m.enCok1YilIleriye));
    const effect = d.kind === "kapali" ? -1 : d.effect;
    const values = { kind: d.kind, title: d.title, dateFrom: d.dateFrom, dateTo, effect, note: d.note };
    // Günün şubesi kasası olan (etkin, fiziksel) bir şube olmalı; boş = işletme geneli (bütün şubeler)
    const sentBranch = d.branchId;
    if (sentBranch && !tillBranches(await listBranches()).some((b) => b.id === sentBranch)) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadiSayfayiYenileyin2));
    // Personelin yazımlarıyla aynı danışma kilidi (src/server/closed-days.ts lockSpecialDays): çakışma ve sınırlar yarışmaz
    const { id, branchId: dayBranch } = await getDb().transaction(async (tx) => {
      await lockSpecialDays(tx);
      // Kapalı gün kapalı ayın açık günlerini değiştirir (docs/DONEM-KAPANISI.md §2a); kilit yazımla aynı işlemde
      if (d.kind === "kapali") await assertMonthOpen(tx, d.dateFrom);
      // Aynı adla üst üste binen ikinci kayıt etkiyi iki kez çarpar (aynı maç yanlışlıkla iki kez girilmiş)
      const overlapping = await tx
        .select({ id: s.specialDays.id, kind: s.specialDays.kind, title: s.specialDays.title, dateFrom: s.specialDays.dateFrom, dateTo: s.specialDays.dateTo, branchId: s.specialDays.branchId })
        .from(s.specialDays)
        .where(and(lte(s.specialDays.dateFrom, dateTo), gte(s.specialDays.dateTo, d.dateFrom)));
      // Şube gönderilmediyse düzenlemede kayıtlı şube kalır; yeni kayıtta işletme geneli
      // Şubelerle sınırlı yönetici: düzenlenen satırın bugünkü şubesi ve yazılacak şube onun olmalı; bütün şubelerin günü kapalı
      if (d.id && kapsamliKisiOf(me)) {
        const [bugun] = await tx.select({ branchId: s.specialDays.branchId }).from(s.specialDays).where(eq(s.specialDays.id, d.id)).limit(1);
        if (bugun) genelKayitKapisi(bugun.branchId, me);
      }
      const [stored] = d.id && sentBranch === undefined ? await tx.select({ branchId: s.specialDays.branchId }).from(s.specialDays).where(eq(s.specialDays.id, d.id)).limit(1) : [];
      const branchId = sentBranch !== undefined ? sentBranch || null : (stored?.branchId ?? null);
      genelKayitKapisi(branchId, me);
      // Aynı adlı gün başka şubedeyse ikiz değil (Tuzla ve Marina aynı gün "Tadilat" ya da ayrı kampanya olabilir)
      const sameBranch = (r: { branchId: string | null }) => r.branchId === branchId;
      const twin = overlapping.find((r) => r.id !== d.id && foldTR(r.title) === foldTR(d.title) && sameBranch(r));
      if (twin) throw new UserError(ikiDilde((dil) => kasaHata(dil).buGunlerdeAyniAdlaBir(rangeTR(twin.dateFrom, twin.dateTo, dil))));
      if (d.id) {
        // Son düzenleyen yazılır: yöneticinin dokunduğu personel satırını personel artık değiştiremez
        const [row] = await tx
          .update(s.specialDays)
          .set({ ...values, branchId, updatedBy: me.id, updatedByName: me.name, updatedAt: new Date() })
          .where(eq(s.specialDays.id, d.id))
          .returning({ id: s.specialDays.id });
        if (!row) throw new UserError(dilli(kasaHata, (m) => m.ozelGunBulunamadiSayfayiYenileyin));
        // Onaylanmış kapalı gün bildiriminin satırı o günü artık kapatmıyor (tür, gün ya da şube değişti): istek silmedeki
        // gibi "geri alındı" olur, eksik rapor uyarıları geri gelir (denetim 13 Kasım SB-04). Bağlı istek yoksa bir şey yapmaz
        await recheckClosedRequests(tx, row.id, "Yönetici kapalı işaretini değiştirdi"); // dil-sabit: isteğin kaydı
        return { id: row.id, branchId };
      }
      const [row] = await tx
        .insert(s.specialDays)
        .values({ ...values, branchId, createdBy: me.id, createdByName: me.name })
        .returning({ id: s.specialDays.id });
      return { id: row.id, branchId };
    });
    const summary = specialSummary(values, "tr");
    // İşlem geçmişinde günün şubesi (şube ayrımı; boş = bütün şubeler)
    await logActivity(me, d.id ? "Özel gün güncellendi" : "Özel gün", summary, { branchId: dayBranch });
    refresh();
    return { id, summary };
  });
}

/** Özel günü siler; önceki değerleri döner (bildirimdeki "Geri al" onlarla yeniden ekler) */
export async function deleteSpecialDay(id: number): Promise<ActionResult<SpecialDayValues>> {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const key = z.number().int().positive().parse(id);
    const row = await getDb().transaction(async (tx) => {
      await lockSpecialDays(tx);
      const [gone] = await tx.delete(s.specialDays).where(eq(s.specialDays.id, key)).returning();
      if (!gone) throw new UserError(dilli(kasaHata, (m) => m.ozelGunBulunamadiSayfayiYenileyin));
      // Reddedilirse işlem geri alınır, satır kalır
      genelKayitKapisi(gone.branchId, me);
      if (gone.kind === "kapali") await assertMonthOpen(tx, gone.dateFrom);
      // Onaylanmış kapalı gün bildiriminin satırı: istek "geri alındı" olur, eksik rapor uyarıları geri gelir
      if (gone.kind === "kapali") await revokeClosedRequests(tx, gone.id, "Yönetici kapalı işaretini kaldırdı"); // dil-sabit: isteğin kaydı
      return gone;
    });
    const values: SpecialDayValues = {
      kind: row.kind,
      title: row.title,
      dateFrom: row.dateFrom,
      dateTo: row.dateTo,
      // Kapalı günün etkisi formda yok (−1 kendiliğinden); öteki değerler formun seçenekleri
      effect: row.kind === "kapali" ? 0 : ([0.3, 0.15, 0, -0.15, -0.3].find((v) => Math.abs(v - row.effect) < 1e-9) as SpecialDayValues["effect"] | undefined) ?? 0,
      note: row.note,
      // Şubeli kapalı gün "Geri al"la aynı şubeye döner (işletme geneline değil)
      branchId: row.branchId,
    };
    await logActivity(me, "Özel gün silindi", specialSummary({ ...values, effect: row.effect }, "tr"), { branchId: row.branchId });
    refresh();
    return values;
  });
}


// ---------------------------------------------------------------- İleri tarihli kapalı gün (Kasa raporu)

/*
 * Özel günler bölümü 4 Aralık 2026'da kaldırıldı (L5): ileri tarihli "kafe kapalı" günü Kasa raporu › İleri tarihli
 * kapalı günler'den eklenir ve silinir. Kasa'daki "Kafe kapalıydı" işaretinin (markClosedDay) yetkisi ve şube kuralı:
 * yönetici ve müdür (`isletme.yonet`); şube formun şubesi (`formBranch(…, "till")`, müdür ve şubesine kilitli hesap
 * kendi şubesinde, "Tümü"de birden çok kasa açıkken şube gönderilmezse "Şubeyi seçin"). Kayıt aynı tablodadır
 * (special_days, kind = 'kapali'); yeni satır hep şubenin (işletme geneli satırı yalnız yönetici siler).
 */

const aheadInput = z.object({
  dateFrom: zDay(zMetin(kasaHata, (m) => m.kapaliOlacagiGunuSecin)),
  dateTo: z.union([zDay(zMetin(kasaHata, (m) => m.sonGunuSecin)), z.literal(""), z.null()]).optional(),
  note: z
    .string()
    .trim()
    .max(CLOSED_REASON_MAX, zMetin(kasaHata, (m) => m.notEnCokKarakter(CLOSED_REASON_MAX)))
    .nullish()
    .transform((v) => v || null),
  branchId: z.string().max(24).nullish(),
});

/**
 * Yönetici ve müdür: yarından itibaren bir ya da birkaç günü (en çok 14) şube için kapalı işaretler; ileriye en çok 1
 * yıl. Günü kapsayan bu şubenin ya da bütün şubelerin kapalı satırı varsa ikinci satır yazılmaz. İşlem geçmişine
 * "Kapalı gün eklendi" (kapalı gün kanıtına girmez).
 */
export async function saveClosedDayAhead(input: z.input<typeof aheadInput>): Promise<ActionResult<{ id: number }>> {
  return attempt(async () => {
    const me = await requireCan("isletme.yonet", "sube");
    const d = aheadInput.parse(input);
    const dateTo = d.dateTo || d.dateFrom;
    const today = businessDate();
    if (d.dateFrom <= today) throw new UserError(CLOSED_AHEAD_TEXT.notFuture);
    if (dateTo < d.dateFrom) throw new UserError(dilli(kasaHata, (m) => m.sonGunIlkGundenOnce));
    if (daysBetween(d.dateFrom, dateTo) + 1 > MAX_SPAN_DAYS) throw new UserError(dilli(kasaHata, (m) => m.enCokGunSecilebilir(MAX_SPAN_DAYS)));
    if (dateTo > addDays(today, SPECIAL_MAX_AHEAD_DAYS)) throw new UserError(dilli(kasaHata, (m) => m.enCok1YilIleriye));
    // Formun kasası (başka sekmede seçici değişse de); müdür ve şubesine kilitli hesap yalnız kendi şubesine yazar
    const branchId = await formBranch(d.branchId, "till", { requireExplicit: true });
    const values = { kind: "kapali" as const, title: closedSpecialTitle(d.note), dateFrom: d.dateFrom, dateTo, effect: -1 };
    const id = await getDb().transaction(async (tx) => {
      await lockSpecialDays(tx);
      const [have] = await tx
        .select({ dateFrom: s.specialDays.dateFrom, dateTo: s.specialDays.dateTo })
        .from(s.specialDays)
        .where(
          and(
            eq(s.specialDays.kind, "kapali"),
            lte(s.specialDays.dateFrom, dateTo),
            gte(s.specialDays.dateTo, d.dateFrom),
            or(eq(s.specialDays.branchId, branchId), isNull(s.specialDays.branchId)),
          ),
        )
        .limit(1);
      if (have) throw new UserError(ikiDilde((dil) => closedAheadText(dil).overlap(rangeTR(have.dateFrom, have.dateTo, dil))));
      const [row] = await tx
        .insert(s.specialDays)
        .values({ ...values, note: null, branchId, createdBy: me.id, createdByName: me.name })
        .returning({ id: s.specialDays.id });
      return row.id;
    });
    await logActivity(me, "Kapalı gün eklendi", specialSummary(values, "tr"), { branchId });
    refresh();
    return { id };
  });
}

/**
 * Yönetici ve müdür: bugünden sonra süren ya da son 60 günde bitmiş çok günlük kapalı aralığı siler (başlamış aralık da: kapalı aralığa rapor girildiyse zil
 * buraya gönderir; aralığın geçmiş günleri yeniden açık gün sayılır, onaylanmış bildirim "geri alındı" olur). Şubenin satırını o şubeyi yöneten siler (müdür
 * yalnız kendi şubesininkini); bütün şubelerin (işletme geneli) satırını yalnız yönetici. İşlem geçmişine "Kapalı gün
 * silindi".
 */
export async function deleteClosedDayAhead(id: number): Promise<ActionResult<null>> {
  return attempt(async () => {
    const me = await requireCan("isletme.yonet", "sube");
    const key = z.number().int().positive().parse(id);
    const today = businessDate();
    const [row] = await getDb().select().from(s.specialDays).where(eq(s.specialDays.id, key)).limit(1);
    if (!row || row.kind !== "kapali") throw new UserError(dilli(kasaHata, (m) => m.kapaliGunBulunamadiSayfayiYenileyin));
    genelKayitKapisi(row.branchId, me);
    if (!closedRangeEditable(row, today)) throw new UserError(CLOSED_AHEAD_TEXT.ended);
    // yönetici-kapsamı: genel bütün şubelerin günü sınırlı yöneticiye yukarıda kapandı
    if (row.branchId === null) {
      // yönetici-kapsamı: genel müdürün kuralı
      if (me.role !== "admin") throw new UserError(CLOSED_AHEAD_TEXT.sharedAdminOnly);
    } else {
      const refusal = await staffBranchRefusal(me, row.branchId);
      if (refusal) throw new UserError(refusal);
    }
    const gone = await getDb().transaction(async (tx) => {
      await lockSpecialDays(tx);
      const [g] = await tx
        .delete(s.specialDays)
        .where(and(eq(s.specialDays.id, key), eq(s.specialDays.kind, "kapali")))
        .returning();
      if (!g) throw new UserError(dilli(kasaHata, (m) => m.kapaliGunBulunamadiSayfayiYenileyin));
      // Başlamış ya da bitmiş aralığın silinmesi geçmiş günleri yeniden açar: kapalı ayda yapılmaz (docs/DONEM-KAPANISI.md
      // §2a); kilit silmeyle aynı işlemde
      await assertMonthOpen(tx, g.dateFrom);
      // Başlamış aralığın onaylanmış bildirimi "geri alındı" olur, eksik rapor uyarıları geri gelir
      await revokeClosedRequests(tx, g.id, "Yönetici kapalı işaretini kaldırdı"); // dil-sabit: isteğin kaydı
      return g;
    });
    await logActivity(me, "Kapalı gün silindi", specialSummary(gone, "tr"), { branchId: gone.branchId });
    refresh();
    return null;
  });
}
