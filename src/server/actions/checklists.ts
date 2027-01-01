"use server";

import { and, asc, count, eq, max, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";

import { foldName } from "@/lib/cash-plan";
import { activityChange, listTitle, MAX_ITEMS, MAX_PHOTO_ITEMS, NOTE_MAX, rangeText, staffSinceChange, weekdaysText, windowError } from "@/lib/checklists";
import { zFormBranch } from "@/lib/branches";
import { listeMetin } from "@/lib/checklists-metin";
import { dilli, zMetin } from "@/lib/dil/hata";
import { adminActor } from "@/lib/roles";
import { requireAdmin, requireCan } from "@/server/auth/dal";
import { ChecklistError, logAnswerActivity, writeChecklistAnswer } from "@/server/data/checklists";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { genelKayitKapisi } from "@/server/kapsam-kosulu";
import { deletePhoto } from "@/server/storage/photos";

import { logActivity } from "./log";
import { attempt, UserError, zDate, zOptText, zText } from "./util";

// Kontrol listeleri (docs/KONTROL-LISTELERI.md): maddeyi işaretleme (iki rol; fotoğraflar POST /api/kontrol/foto'dan)
// ve listelerin düzenlenmesi (yalnız yönetici). Yönetici hesabını etkileyen bir şey yok: parolayla onay istenmez.

// `branch`: doldurma ekranının şubesi (bütün şubelerin listesinde kaydın şubesi; şube ayrımı). Şubeli listede yok sayılır
const base = { templateId: z.number().int().positive(), date: zDate, itemId: z.number().int().positive(), branch: zFormBranch };
const note = z
  .string()
  .trim()
  .max(NOTE_MAX, zMetin(listeMetin, (m) => m.notCokUzunEn))
  .nullish()
  .transform((v) => v || null);
const value = z.number({ message: zMetin(listeMetin, (m) => m.sayiyiYazin) }).finite(zMetin(listeMetin, (m) => m.sayiyiYazin)).min(-100, zMetin(listeMetin, (m) => m.deger100Ile1000)).max(1000, zMetin(listeMetin, (m) => m.deger100Ile1000));

const answerSchema = z.discriminatedUnion("op", [
  z.object({ ...base, op: z.literal("ok") }),
  z.object({
    ...base,
    op: z.literal("issue"),
    note: z.string({ message: zMetin(listeMetin, (m) => m.sorunuKisacaYazin) }).trim().min(1, zMetin(listeMetin, (m) => m.sorunuKisacaYazin)).max(NOTE_MAX, zMetin(listeMetin, (m) => m.notCokUzunEn)),
  }),
  z.object({ ...base, op: z.literal("value"), value, note }),
  // Boş yazı yanıtı geri alır
  z.object({ ...base, op: z.literal("text"), text: z.string().trim().max(NOTE_MAX, zMetin(listeMetin, (m) => m.notCokUzunEn)) }),
  z.object({ ...base, op: z.literal("note"), note }),
  z.object({ ...base, op: z.literal("clear") }),
]);

// Asistanın kartının gördüğü kayıt (docs/ASISTAN-ISLEMLER.md § 2.8): satır kilitliyken ondan farklıysa yazılmaz. Ekran göndermez
const zTur = z.enum(["check", "photo", "number", "text"]);
const zYanitKarti = z
  .object({
    gorulen: z.object({
      madde: z.object({ label: z.string(), type: zTur, unit: z.string().nullable(), min: z.number().nullable(), max: z.number().nullable() }),
      yanit: z.object({ status: z.enum(["ok", "issue"]), value: z.number().nullable(), textValue: z.string().nullable(), note: z.string().nullable() }).nullable(),
    }),
    /** Kartın Geri al'ı (src/server/checklists/store.ts › WriteDeps) */
    geri: z.literal(true).optional(),
  })
  .optional();

/**
 * Maddeyi işaretler: Tamam, Sorun var (not zorunlu), ölçüm (aralık dışıysa not zorunlu), kısa not, fotoğrafın notu ya da
 * geri al. Liste ilk yanıtla açılır, bütün zorunlu maddeler yanıtlanınca kendiliğinden tamamlanır. Değişen fotoğraf
 * yanıttan sonra silinir. `kart`: asistanın kartı.
 */
export async function answerChecklistItem(input: z.input<typeof answerSchema>, kart?: z.input<typeof zYanitKarti>) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "sube"));
    const data = answerSchema.parse(input);
    const now = new Date();
    const op = data.op === "text" && !data.text ? { ...data, op: "clear" as const } : data;
    let r;
    try {
      r = await writeChecklistAnswer(me, op, now, zYanitKarti.parse(kart));
    } catch (e) {
      if (e instanceof ChecklistError) throw new UserError(e.dilli ?? e.message);
      throw e;
    }
    const old = r.previousPhotoId;
    // yönetici-kapsamı: kapali fırsatçı iş değil: yalnız bu yanıtın değişen fotoğrafı silinir
    if (old) after(() => deletePhoto(old).catch((e: unknown) => console.error("[kontrol] eski fotoğraf silinemedi", old, e instanceof Error ? e.message : e)));
    await logAnswerActivity(me, r);
    refresh();
    return { answer: r.answer, summary: r.summary, completedNow: r.completedNow };
  });
}

// ---------------------------------------------------------------- Listeler (yalnız yönetici)

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

const templateSchema = z
  .object({
    name: zText(dilli(listeMetin, (m) => m.listeAdi), 60),
    description: zOptText(300),
    opensAt: z.string().regex(CLOCK, zMetin(listeMetin, (m) => m.saati0800Biciminde)),
    dueAt: z.string().regex(CLOCK, zMetin(listeMetin, (m) => m.saati0800Biciminde)),
    weekdays: z
      .array(z.number().int().min(1).max(7))
      .min(1, zMetin(listeMetin, (m) => m.enAzBirGun))
      .transform((d) => [...new Set(d)].sort((a, b) => a - b)),
    staffAllowed: z.boolean(),
    active: z.boolean(),
    /** Listenin şubesi; boş: bütün şubeler (eski istemci alanı göndermezse de bütün şubeler) */
    branchId: z
      .string()
      .trim()
      .nullish()
      .transform((v) => v || null),
  })
  .superRefine((d, ctx) => {
    const error = windowError(d.opensAt, d.dueAt);
    if (error) ctx.addIssue({ code: "custom", message: error, path: ["dueAt"] });
  });

type TemplateInput = z.output<typeof templateSchema>;

const zListeHali = z.object({ name: z.string(), description: z.string().nullable(), opensAt: z.string(), dueAt: z.string(), weekdays: z.array(z.number()), staffAllowed: z.boolean(), active: z.boolean(), branchId: z.string().nullable(), activeFrom: z.iso.datetime(), inactiveFrom: z.iso.datetime().nullable(), staffSince: z.iso.datetime().nullable() });
/** `geri`: kartın Geri al'ı listenin eski başlangıç, kapanış ve personele açılış anlarını da döndürür (yoksa geçmiş günler kaybolur) */
const zListeKarti = z.object({ gorulen: zListeHali, geri: zListeHali.pick({ activeFrom: true, inactiveFrom: true, staffSince: true }).optional() }).optional();
const an = (v: string | null) => v && new Date(v);

/** Listeyi günceller; asistanın kartında satır kilitlenir ve kartın gördüğüyle karşılaştırılır */
async function listeyiYaz(id: number, alanlar: Partial<typeof s.checklistTemplates.$inferInsert>, kart: z.output<typeof zListeKarti>): Promise<void> {
  const t = s.checklistTemplates;
  if (!kart) return void (await getDb().update(t).set(alanlar).where(eq(t.id, id)));
  const { gorulen, geri } = kart;
  const set = geri ? { ...alanlar, activeFrom: new Date(geri.activeFrom), inactiveFrom: an(geri.inactiveFrom) as Date | null, staffSince: an(geri.staffSince) as Date | null } : alanlar;
  await getDb().transaction(async (tx) => {
    const [r] = await tx.select().from(t).where(eq(t.id, id)).for("update");
    const now = r && zListeHali.parse({ ...r, opensAt: r.opensAt ?? "08:00", dueAt: r.dueAt ?? "11:00", activeFrom: r.activeFrom.toISOString(), inactiveFrom: r.inactiveFrom?.toISOString() ?? null, staffSince: r.staffSince?.toISOString() ?? null });
    if (JSON.stringify(now) !== JSON.stringify(gorulen)) throw new UserError(dilli(listeMetin, (m) => m.listeDegisti));
    await tx.update(t).set(set).where(eq(t.id, id));
  });
}

const idSchema = z.number().int().positive();

/** Aynı adda (büyük / küçük harf farkıyla) başka liste var mı */
async function nameTaken(name: string, exceptId?: number): Promise<boolean> {
  const t = s.checklistTemplates;
  const [row] = await getDb()
    .select({ id: t.id })
    .from(t)
    .where(and(sql`lower(${t.name}) = lower(${name})`, exceptId ? ne(t.id, exceptId) : undefined))
    .limit(1);
  return Boolean(row);
}

const windowText = (d: { opensAt: string; dueAt: string }) => `${d.opensAt} – ${d.dueAt}`;

/**
 * Listenin şubesi kütükte bir fiziksel şube mi (online kanalın kafesi yok). Düzenlemede listenin şimdiki şubesi pasife
 * alınmış olsa da kalabilir; yeni seçim etkin olmalı. Ad işlem geçmişine yazılır.
 */
async function checkBranch(branchId: string | null, keep?: string | null): Promise<string | null> {
  if (!branchId) return null;
  const branches = await listBranches();
  const b = branches.find((x) => x.id === branchId && x.kind === "fiziksel" && (x.active || x.id === keep));
  if (!b) throw new UserError(dilli(listeMetin, (m) => m.subeBulunamadiYaDa));
  return b.name;
}

/** Yeni liste: sona eklenir, eklendiği andan etkin (aralığı bugün çoktan açıldıysa bugün beklenmez) */
export async function createChecklistTemplate(input: z.input<typeof templateSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const data = templateSchema.parse(input);
    genelKayitKapisi(data.branchId, me);
    if (await nameTaken(data.name)) throw new UserError(dilli(listeMetin, (m) => m.buAddaBirListe));
    const branchName = await checkBranch(data.branchId);
    const db = getDb();
    const t = s.checklistTemplates;
    const [{ last }] = await db.select({ last: max(t.sortOrder) }).from(t);
    const now = new Date();
    const [row] = await db
      .insert(t)
      .values({ ...data, ...staffSinceChange(false, data.staffAllowed, now), schedule: "daily", sortOrder: (last ?? 0) + 1, activeFrom: now, inactiveFrom: data.active ? null : now })
      .returning({ id: t.id });
    await logActivity(me, "Kontrol listesi eklendi", `${data.name}${branchName ? ` · ${branchName}` : ""} · ${weekdaysText(data.weekdays, "tr")} · ${windowText(data)}`); // dil-sabit: işlem geçmişi Türkçe
    refresh();
    return { id: row.id };
  });
}

/** Listeyi düzenler; etkinlik değişince anlar activityChange'ten (kapatılıp aralık açılmadan geri açılan liste hiç kapanmamış sayılır) */
export async function updateChecklistTemplate(id: number, input: z.input<typeof templateSchema>, kart?: z.input<typeof zListeKarti>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const tid = idSchema.parse(id);
    const data: TemplateInput = templateSchema.parse(input);
    const db = getDb();
    const t = s.checklistTemplates;
    const [prev] = await db.select().from(t).where(eq(t.id, tid)).limit(1);
    if (!prev) throw new UserError(dilli(listeMetin, (m) => m.listeBulunamadiSayfayiYenileyin));
    // Ortak liste ve şubeli listeyi ortak yapmak bütün şubelere yazar: şubelerle sınırlı yöneticiye kapalı
    genelKayitKapisi(prev.branchId, me);
    genelKayitKapisi(data.branchId, me);
    if (await nameTaken(data.name, tid)) throw new UserError(dilli(listeMetin, (m) => m.buAddaBirListe));
    const branchName = await checkBranch(data.branchId, prev.branchId);
    const now = new Date();
    // Personele açılınca an yazılır: personel geçmişte bundan önceki kayıtları görmez (dalga 10 §2.5)
    await listeyiYaz(tid, { ...data, ...activityChange(prev, data, now), ...staffSinceChange(prev.staffAllowed, data.staffAllowed, now), updatedAt: now }, zListeKarti.parse(kart));
    const changes = [
      prev.name !== data.name ? `ad ${prev.name} → ${data.name}` : null,
      (prev.branchId ?? null) !== data.branchId ? `şube ${branchName ?? "bütün şubeler"}` : null, // dil-sabit: işlem geçmişi Türkçe
      prev.opensAt !== data.opensAt || prev.dueAt !== data.dueAt ? `saat ${prev.opensAt} – ${prev.dueAt} → ${windowText(data)}` : null, // dil-sabit: işlem geçmişi Türkçe
      weekdaysText(prev.weekdays, "tr") !== weekdaysText(data.weekdays, "tr") ? `günler ${weekdaysText(prev.weekdays, "tr")} → ${weekdaysText(data.weekdays, "tr")}` : null, // dil-sabit: işlem geçmişi Türkçe
      prev.staffAllowed !== data.staffAllowed ? `personel ${data.staffAllowed ? "doldurabilir" : "dolduramaz"}` : null, // dil-sabit: işlem geçmişi Türkçe
      prev.active !== data.active ? (data.active ? "etkinleştirildi" : "pasife alındı") : null, // dil-sabit: işlem geçmişi Türkçe
      (prev.description ?? null) !== data.description ? "açıklama" : null, // dil-sabit: işlem geçmişi Türkçe
    ].filter(Boolean);
    await logActivity(me, "Kontrol listesi düzenlendi", `${data.name}${changes.length ? ` · ${changes.join(" · ")}` : ""}`);
    refresh();
    return null;
  });
}

/** Listeler'deki Etkin anahtarı (anlar activityChange'ten: yanlışlıkla kapatılıp hemen açılan liste bugünü ve geçmişi kaybetmez) */
export async function setChecklistTemplateActive(id: number, active: boolean, kart?: z.input<typeof zListeKarti>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const tid = idSchema.parse(id);
    const on = z.boolean().parse(active);
    const db = getDb();
    const t = s.checklistTemplates;
    const [prev] = await db.select().from(t).where(eq(t.id, tid)).limit(1);
    if (!prev) throw new UserError(dilli(listeMetin, (m) => m.listeBulunamadiSayfayiYenileyin));
    genelKayitKapisi(prev.branchId, me);
    const now = new Date();
    await listeyiYaz(tid, { ...activityChange(prev, { active: on, weekdays: prev.weekdays, opensAt: prev.opensAt ?? "08:00" }, now), updatedAt: now }, zListeKarti.parse(kart));
    if (prev.active !== on) await logActivity(me, on ? "Kontrol listesi etkinleştirildi" : "Kontrol listesi pasife alındı", prev.name);
    refresh();
    return null;
  });
}

/** Kaydı olmayan liste maddeleriyle silinir; kaydı olan silinmez (geçmiş kayıtlar kalsın), pasife alınır */
export async function deleteChecklistTemplate(id: number) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const tid = idSchema.parse(id);
    const db = getDb();
    const name = await db.transaction(async (tx) => {
      const t = s.checklistTemplates;
      const [prev] = await tx.select().from(t).where(eq(t.id, tid)).for("update").limit(1);
      if (!prev) throw new UserError(dilli(listeMetin, (m) => m.listeBulunamadiSayfayiYenileyin));
      genelKayitKapisi(prev.branchId, me);
      const [{ n }] = await tx.select({ n: count() }).from(s.checklistRuns).where(eq(s.checklistRuns.templateId, tid));
      if (n > 0) throw new UserError(dilli(listeMetin, (m) => m.buListeninKayitlariVar));
      await tx.delete(t).where(eq(t.id, tid));
      return prev.name;
    });
    await logActivity(me, "Kontrol listesi silindi", name);
    refresh();
    return null;
  });
}

// ---------------------------------------------------------------- Maddeler (yalnız yönetici)

const bound = z.number({ message: zMetin(listeMetin, (m) => m.sayiYazin) }).finite(zMetin(listeMetin, (m) => m.sayiYazin)).min(-100, zMetin(listeMetin, (m) => m.sinir100Ile1000)).max(1000, zMetin(listeMetin, (m) => m.sinir100Ile1000)).nullable();

const itemSchema = z
  .object({
    label: zText(dilli(listeMetin, (m) => m.maddeAdi), 120),
    type: zTur,
    section: zOptText(40),
    hint: zOptText(200),
    required: z.boolean(),
    unit: zOptText(10),
    min: bound,
    max: bound,
  })
  .refine((d) => d.type !== "number" || d.min === null || d.max === null || d.min <= d.max, { message: zMetin(listeMetin, (m) => m.enAzEnCoktan), path: ["max"] })
  .transform((d) => (d.type === "number" ? d : { ...d, unit: null, min: null, max: null }));

const zMaddeHali = z.object({ label: z.string(), type: zTur, section: z.string().nullable(), hint: z.string().nullable(), required: z.boolean(), unit: z.string().nullable(), min: z.number().nullable(), max: z.number().nullable(), active: z.boolean() });
type MaddeHali = z.output<typeof zMaddeHali>;
/** Kartın gördüğü madde (düzenlemede) ya da `tek`: aynı bölümde aynı adlı etkin madde bu arada eklendiyse ikincisi açılmaz */
const zMaddeKarti = z.object({ gorulen: zMaddeHali.optional(), tek: z.literal(true).optional() }).optional();

/** Liste kilitliyken madde kartın gördüğünden farklıysa (ya da silindiyse) durur */
function maddeyiKarsilastir(row: typeof s.checklistItems.$inferSelect | undefined, gorulen: MaddeHali | undefined): void {
  if (gorulen && JSON.stringify(row && zMaddeHali.parse(row)) !== JSON.stringify(gorulen)) throw new UserError(dilli(listeMetin, (m) => m.maddeDegisti));
}

/** Madde ekler ya da düzenler (sınırlar: MAX_ITEMS madde, MAX_PHOTO_ITEMS fotoğraflı); değişiklik o gün başlamış listeye değil sonrakilere */
export async function saveChecklistItem(templateId: number, input: z.input<typeof itemSchema>, id?: number | null, kart?: z.input<typeof zMaddeKarti>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const tid = idSchema.parse(templateId);
    const iid = id == null ? null : idSchema.parse(id);
    const data = itemSchema.parse(input);
    const { gorulen, tek } = zMaddeKarti.parse(kart) ?? {};
    const db = getDb();
    const result = await db.transaction(async (tx) => {
      const [tpl] = await tx.select().from(s.checklistTemplates).where(eq(s.checklistTemplates.id, tid)).for("update").limit(1);
      if (!tpl) throw new UserError(dilli(listeMetin, (m) => m.listeBulunamadiSayfayiYenileyin));
      genelKayitKapisi(tpl.branchId, me);
      const i = s.checklistItems;
      if (iid && gorulen) maddeyiKarsilastir((await tx.select().from(i).where(eq(i.id, iid)))[0], gorulen);
      const rows = await tx
        .select({ id: i.id, type: i.type, sortOrder: i.sortOrder, label: i.label, section: i.section })
        .from(i)
        .where(and(eq(i.templateId, tid), eq(i.active, true)))
        .orderBy(asc(i.sortOrder));
      if (tek && rows.some((r) => foldName(r.label) === foldName(data.label) && foldName(r.section ?? "") === foldName(data.section ?? ""))) throw new UserError(dilli(listeMetin, (m) => m.maddeVar));
      const others = rows.filter((r) => r.id !== iid);
      if (others.length + 1 > MAX_ITEMS) throw new UserError(dilli(listeMetin, (m) => m.birListedeEnCok(MAX_ITEMS)));
      if (data.type === "photo" && others.filter((r) => r.type === "photo").length + 1 > MAX_PHOTO_ITEMS) throw new UserError(dilli(listeMetin, (m) => m.birListedeEnCokFotografli(MAX_PHOTO_ITEMS)));
      const now = new Date();
      if (iid) {
        const [row] = await tx
          .update(i)
          .set({ ...data, updatedAt: now })
          .where(and(eq(i.id, iid), eq(i.templateId, tid)))
          .returning({ id: i.id });
        if (!row) throw new UserError(dilli(listeMetin, (m) => m.maddeBulunamadiSayfayiYenileyin));
        return { id: row.id, name: tpl.name, created: false };
      }
      const [{ last }] = await tx.select({ last: max(i.sortOrder) }).from(i).where(eq(i.templateId, tid));
      const [row] = await tx
        .insert(i)
        .values({ ...data, templateId: tid, sortOrder: (last ?? 0) + 1 })
        .returning({ id: i.id });
      await tx.update(s.checklistTemplates).set({ updatedAt: now }).where(eq(s.checklistTemplates.id, tid));
      return { id: row.id, name: tpl.name, created: true };
    });
    const range = data.type === "number" ? rangeText(data, "tr") : ""; // dil-sabit: işlem geçmişi Türkçe
    await logActivity(me, result.created ? "Kontrol maddesi eklendi" : "Kontrol maddesi düzenlendi", `${listTitle(result.name, "tr")} › ${data.label}${range ? ` (${range})` : ""}`); // dil-sabit: işlem geçmişi Türkçe
    refresh();
    return { id: result.id };
  });
}

/**
 * Maddeyi kendi bölümünde bir yukarı / aşağı taşır (bölümdeki komşusuyla yer değiştirir; ekran maddeleri bölüm bölüm gösterir).
 * `gorulen`: asistanın kartının gördüğü bölüm sırası (maddelerin kimlikleri); değiştiyse taşınmaz
 */
export async function moveChecklistItem(id: number, dir: "up" | "down", gorulen?: number[]) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const iid = idSchema.parse(id);
    const d = z.enum(["up", "down"]).parse(dir);
    const sira = z.array(idSchema).optional().parse(gorulen);
    const db = getDb();
    await db.transaction(async (tx) => {
      const i = s.checklistItems;
      const [item] = await tx.select().from(i).where(eq(i.id, iid)).limit(1);
      if (!item || !item.active) throw new UserError(dilli(listeMetin, (m) => m.maddeBulunamadiSayfayiYenileyin));
      // Listenin satırı kilitlenir: aynı anda iki taşıma sırayı bozmasın
      const [tpl] = await tx.select({ id: s.checklistTemplates.id, branchId: s.checklistTemplates.branchId }).from(s.checklistTemplates).where(eq(s.checklistTemplates.id, item.templateId)).for("update");
      genelKayitKapisi(tpl?.branchId, me);
      const rows = await tx
        .select({ id: i.id, section: i.section, sortOrder: i.sortOrder })
        .from(i)
        .where(and(eq(i.templateId, item.templateId), eq(i.active, true)))
        .orderBy(asc(i.sortOrder), asc(i.id));
      const at = rows.findIndex((r) => r.id === iid);
      const sectionOf = (s: string | null) => s?.trim() || null;
      const same = rows.map((r, k) => ({ k, same: sectionOf(r.section) === sectionOf(item.section) })).filter((x) => x.same).map((x) => x.k);
      if (sira && JSON.stringify(same.map((k) => rows[k].id)) !== JSON.stringify(sira)) throw new UserError(dilli(listeMetin, (m) => m.maddeDegisti));
      const pos = same.indexOf(at);
      const to = d === "up" ? same[pos - 1] : same[pos + 1];
      if (at < 0 || pos < 0 || to === undefined) return;
      // Sıra numaraları baştan yazılır (eşit numaralar da düzelir)
      const order = rows.map((r) => r.id);
      [order[at], order[to]] = [order[to], order[at]];
      for (const [k, rid] of order.entries()) await tx.update(i).set({ sortOrder: k + 1 }).where(eq(i.id, rid));
    });
    refresh();
    return null;
  });
}

/** Madde kaldırılır (arşiv; geçmiş kayıtlarda görünmeye devam eder) ya da geri eklenir (listenin sonuna) */
export async function setChecklistItemActive(id: number, active: boolean, gorulen?: MaddeHali) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const iid = idSchema.parse(id);
    const on = z.boolean().parse(active);
    const db = getDb();
    const result = await db.transaction(async (tx) => {
      const i = s.checklistItems;
      const [item] = await tx.select().from(i).where(eq(i.id, iid)).limit(1);
      if (!item) throw new UserError(dilli(listeMetin, (m) => m.maddeBulunamadiSayfayiYenileyin));
      const [tpl] = await tx.select({ name: s.checklistTemplates.name, branchId: s.checklistTemplates.branchId }).from(s.checklistTemplates).where(eq(s.checklistTemplates.id, item.templateId)).for("update").limit(1);
      genelKayitKapisi(tpl?.branchId, me);
      if (gorulen) maddeyiKarsilastir((await tx.select().from(i).where(eq(i.id, iid)))[0], zMaddeHali.parse(gorulen));
      if (item.active === on) return { label: item.label, name: tpl?.name ?? "", changed: false };
      if (on) {
        const rows = await tx
          .select({ type: i.type })
          .from(i)
          .where(and(eq(i.templateId, item.templateId), eq(i.active, true)));
        if (rows.length + 1 > MAX_ITEMS) throw new UserError(dilli(listeMetin, (m) => m.birListedeEnCok(MAX_ITEMS)));
        if (item.type === "photo" && rows.filter((r) => r.type === "photo").length + 1 > MAX_PHOTO_ITEMS) throw new UserError(dilli(listeMetin, (m) => m.birListedeEnCokFotografli(MAX_PHOTO_ITEMS)));
        const [{ last }] = await tx.select({ last: max(i.sortOrder) }).from(i).where(eq(i.templateId, item.templateId));
        await tx
          .update(i)
          .set({ active: true, sortOrder: (last ?? 0) + 1, updatedAt: new Date() })
          .where(eq(i.id, iid));
      } else {
        await tx.update(i).set({ active: false, updatedAt: new Date() }).where(eq(i.id, iid));
      }
      return { label: item.label, name: tpl?.name ?? "", changed: true };
    });
    if (result.changed) await logActivity(me, on ? "Kontrol maddesi geri eklendi" : "Kontrol maddesi kaldırıldı", `${listTitle(result.name, "tr")} › ${result.label}`); // dil-sabit: işlem geçmişi Türkçe
    refresh();
    return null;
  });
}
