import "server-only";

// yönetici-kapsamı: kapali dosya: okuduğu kartların hiçbiri şubelerle sınırlı yöneticiye açık değil (arac-kapsami.ts › SINIRLI_ARACLAR)

import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { checklistDay, inRange, type ChecklistItemSnap } from "@/lib/checklists";
import { siteOverlaps } from "@/lib/karaoke/overlap";
import { noShowAtOf } from "@/lib/karaoke/no-show";
import { phase, sessionEnd, sessionStart, timeRange, type KaraokeSessionDTO } from "@/lib/karaoke/session";
import { loadRunView, loadTemplates, openRunView, type TemplateDTO } from "@/server/checklists/store";
import { getDb, schema as s } from "@/server/db";
import { getSession, liveWindow, loadSessions } from "@/server/karaoke/board";
import { photoStorage } from "@/server/storage/photos";

/*
 * Kontrol listesi, karaoke ve kişisel hatırlatıcı kartlarının kayıtları (T25, docs/ASISTAN-ISLEMLER.md § 2.8; SALT OKUR):
 * önizleme, bayatlık, uygulama ve doğrulama aynı işlevle okur.
 */

// ---------------------------------------------------------------- Kontrol listeleri

/** Bütün listeler, maddeleriyle ("Listeler" sekmesindeki gibi seçili şubeye bakmaz) */
export const kontrolListeleri = (): Promise<TemplateDTO[]> => loadTemplates(getDb());

export const zListe = z.object({
  name: z.string(),
  description: z.string().nullable(),
  opensAt: z.string(),
  dueAt: z.string(),
  weekdays: z.array(z.number().int()),
  staffAllowed: z.boolean(),
  active: z.boolean(),
  branchId: z.string().nullable(),
});
export type Liste = z.output<typeof zListe>;
/** Kartın gördüğü kayıt: Geri al listenin başlangıç, kapanış ve personele açılış anlarını da döndürür */
export const zListeKaydi = zListe.extend({ activeFrom: z.string(), inactiveFrom: z.string().nullable(), staffSince: z.string().nullable() });
export type ListeKaydi = z.output<typeof zListeKaydi>;
export async function listeOku(id: number): Promise<ListeKaydi | null> {
  const [t] = await loadTemplates(getDb(), { ids: [id] });
  return t ? zListeKaydi.parse(t) : null;
}

export const zMadde = z.object({
  label: z.string(),
  type: z.enum(["check", "photo", "number", "text"]),
  section: z.string().nullable(),
  hint: z.string().nullable(),
  required: z.boolean(),
  unit: z.string().nullable(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  active: z.boolean(),
});
export type Madde = z.output<typeof zMadde>;
export async function maddeOku(id: number): Promise<Madde | null> {
  const [i] = await getDb().select().from(s.checklistItems).where(eq(s.checklistItems.id, id)).limit(1);
  return i ? zMadde.parse(i) : null;
}

/** Maddenin bölümündeki etkin maddelerin kimlikleri, sırasıyla (ekran bölüm bölüm gösterir); madde kaldırıldıysa null */
export async function bolumSirasi(maddeId: number): Promise<number[] | null> {
  const i = s.checklistItems;
  const [m] = await getDb().select({ templateId: i.templateId, section: i.section, active: i.active }).from(i).where(eq(i.id, maddeId)).limit(1);
  if (!m?.active) return null;
  const rows = await getDb()
    .select({ id: i.id, section: i.section })
    .from(i)
    .where(and(eq(i.templateId, m.templateId), eq(i.active, true)))
    .orderBy(asc(i.sortOrder), asc(i.id));
  const bolum = (v: string | null) => v?.trim() || null;
  return rows.filter((r) => bolum(r.section) === bolum(m.section)).map((r) => r.id);
}

export const zYanit = z.object({ status: z.enum(["ok", "issue"]), value: z.number().nullable(), textValue: z.string().nullable(), note: z.string().nullable() });
export type Yanit = z.output<typeof zYanit>;
/** Günün maddesi (kaydın açıldığı andaki hâliyle) ve yanıtı; `sorunlu`: yanıtın şimdiki ya da önceki bir hâli sorun (kayıt silinmez) */
export const zGunMaddesi = z.object({
  madde: zMadde.pick({ label: true, type: true, unit: true, min: true, max: true }),
  yanit: zYanit.nullable(),
  sorunlu: z.boolean(),
});
export type GunMaddesi = z.output<typeof zGunMaddesi>;

/** Kartın yazacağı yanıt; `text`: sorunun ya da ölçümün notu, kısa not maddesinde yanıtın kendisi */
export interface YanitIsi {
  op: "ok" | "issue" | "value" | "text";
  value: number | null;
  text: string | null;
}
/** Eylemin yazacağı hâl (src/server/checklists/store.ts › writeAnswer ile aynı) */
export const yeniYanit = (a: YanitIsi, madde: { min: number | null; max: number | null }): Yanit => ({
  status: a.op === "issue" || (a.op === "value" && !inRange(madde, a.value!)) ? "issue" : "ok",
  value: a.op === "value" ? a.value : null,
  textValue: a.op === "text" ? a.text : null,
  note: a.op === "issue" || a.op === "value" ? a.text : null,
});
/** Yazılmış bir yanıtı yeniden yazan iş (Geri al) */
export function yanitinIsi(y: Yanit): YanitIsi {
  if (y.value !== null) return { op: "value", value: y.value, text: y.note };
  if (y.textValue !== null) return { op: "text", value: null, text: y.textValue };
  return y.status === "issue" ? { op: "issue", value: null, text: y.note } : { op: "ok", value: null, text: null };
}

/** Komşusuyla yer değiştirmiş sıra; ucundaysa aynı sıra */
export function tasinmisSira(sira: readonly number[], id: number, yukari: boolean): number[] {
  const at = sira.indexOf(id);
  const to = yukari ? at - 1 : at + 1;
  const yeni = [...sira];
  if (at >= 0 && to >= 0 && to < sira.length) [yeni[at], yeni[to]] = [yeni[to], yeni[at]];
  return yeni;
}

/** Doldurma ekranının verisi: listenin o gün o şubedeki kaydı */
const gununListesi = (templateId: number, day: string, branchId: string) =>
  loadRunView(getDb(), templateId, day, { today: day, photos: photoStorage().available }, branchId);
/** Ekranın açtığı gün: bugün, 05.00–05.30 arasında dünün yarım kalan kaydı varsa dün */
export async function acikListe(templateId: number, now: Date, branchId: string) {
  const today = checklistDay(now);
  const bugun = await gununListesi(templateId, today, branchId);
  return bugun && openRunView(getDb(), bugun, now, { today, photos: photoStorage().available });
}
export const gunMaddesi = (v: NonNullable<Awaited<ReturnType<typeof gununListesi>>>, item: ChecklistItemSnap): GunMaddesi => {
  const a = v.answers.find((x) => x.itemId === item.id);
  return zGunMaddesi.parse({ madde: item, yanit: a ?? null, sorunlu: a?.status === "issue" || (a?.history ?? []).some((h) => h.status === "issue") });
};
export async function gunMaddesiOku(templateId: number, day: string, branchId: string, itemId: number): Promise<GunMaddesi | null> {
  const v = await gununListesi(templateId, day, branchId);
  const item = v?.items.find((i) => i.id === itemId);
  return v && item && !v.refusal ? gunMaddesi(v, item) : null;
}

// ---------------------------------------------------------------- Karaoke

export const zSeans = z.object({ startsAt: z.string(), endsAt: z.string(), extraMinutes: z.number().int(), endedAt: z.string().nullable(), iptal: z.boolean(), gelmedi: z.boolean() });
export type Seans = z.output<typeof zSeans>;
export async function seansOku(id: number): Promise<Seans | null> {
  const r = await getSession(id);
  return r
    ? { startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString(), extraMinutes: r.extraMinutes, endedAt: r.endedAt?.toISOString() ?? null, iptal: r.status === "cancelled", gelmedi: noShowAtOf(r) !== null }
    : null;
}

/** "20:00–22:30" (uzatmalar dahil); misafirin adı kartın hiçbir yerine girmez */
export const seansAraligi = (x: Pick<KaraokeSessionDTO, "startsAt" | "endsAt" | "extraMinutes">) => timeRange(sessionStart(x), sessionEnd(x));

/** Şu an süren ya da süresi dolup bitirilmemiş oturumlar */
export async function surenSeanslar(now: Date): Promise<KaraokeSessionDTO[]> {
  const { from, to } = liveWindow(now.getTime());
  return (await loadSessions(from, to, { admin: false })).filter((x) => ["active", "overtime"].includes(phase(x, now.getTime())));
}

/** Aralıkla çakışan site rezervasyonları ve kapatılan saatler ("20:00–22:00, …"; panelin kopyasından, adsız); yoksa null */
export async function karaokeCakismasi(start: number, end: number, haric?: number): Promise<string | null> {
  const rows = siteOverlaps({ start, end }, await loadSessions(new Date(start), new Date(end), { admin: false }), haric);
  return rows.length ? rows.map(seansAraligi).join(", ") : null;
}

// ---------------------------------------------------------------- Kişisel hatırlatıcılar

export const zHatirlaticim = z.object({
  title: z.string(),
  note: z.string().nullable(),
  dueDate: z.string(),
  dueTime: z.string().nullable(),
  anchorDate: z.string(),
  anchorTime: z.string().nullable(),
  repeat: z.enum(["none", "daily", "weekly", "monthly"]),
  sound: z.enum(["tek", "surekli", "yok"]),
  active: z.boolean(),
  doneAt: z.string().nullable(),
});
export type Hatirlaticim = z.output<typeof zHatirlaticim>;
const hatirlaticiHali = (r: typeof s.userReminders.$inferSelect): Hatirlaticim => zHatirlaticim.parse({ ...r, doneAt: r.doneAt?.toISOString() ?? null });

/** Kişinin KENDİ hatırlatıcıları, önce açık olanlar. Başkasının kaydı hiçbir kartta aranmaz */
export async function hatirlaticilarim(userId: number): Promise<({ id: number } & Hatirlaticim)[]> {
  const r = s.userReminders;
  const rows = await getDb().select().from(r).where(eq(r.userId, userId)).orderBy(desc(r.active), asc(r.dueDate), asc(r.id));
  return rows.map((x) => ({ id: x.id, ...hatirlaticiHali(x) }));
}
export async function hatirlaticimOku(id: number, userId: number): Promise<Hatirlaticim | null> {
  const r = s.userReminders;
  const [x] = await getDb().select().from(r).where(and(eq(r.id, id), eq(r.userId, userId))).limit(1);
  return x ? hatirlaticiHali(x) : null;
}
