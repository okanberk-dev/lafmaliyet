import "server-only";

import { and, eq, inArray, like, ne, or, type SQL } from "drizzle-orm";
import { z } from "zod";

import { kitMetin } from "@/components/ui/kit-metin";
import { foldName, hatirlaticininGideri, paidFixedRatesOf } from "@/lib/cash-plan";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { ayDegeriMetin } from "@/lib/month-settings-metin";
import { FIXED_REMINDER_NOTE, fixedReminderFollow, fixedReminderFollows, fixedReminderGross, postponedFrom, postponeNote, shiftMonth, type ReminderRow } from "@/lib/reminders";
import type { GiderKaydi } from "@/lib/sabit-gider-kaydi";
import { schema as s, type DB } from "@/server/db";
import { satirGorunur } from "@/server/kapsam-kosulu";

type Tx = Pick<DB, "select" | "update">;

// Sabit gideri izleyen hatırlatıcılar (denetim E-46): Giderler'de tutar, dönem, KDV ya da ev sahibi türü değişince (costs.ts
// saveFixedExpense) aynı kuralla güncellenir. Asistanın kartı öngörüsünü aynı işlevden alır (hatirlaticiEtkileri).

type Gider = Omit<GiderKaydi, "surumler">;
type Surumler = GiderKaydi["surumler"];

interface Hatirlatici {
  id: number;
  title: string;
  branchId: string | null;
  /** Tekrar edenin ertelenmiş tek seferlik ödemesi: yeni günü (iletide adın yanında) */
  ertelenen?: string;
}

export interface FollowResult {
  updated: (Hatirlatici & { from: number; to: number | null })[];
  manual: (Hatirlatici & { amount: number; expected: number })[];
  /** Gideri izleyen hatırlatıcı: sonraki bir aydan değişen tutar (hatırlatıcı o aydan yeni tutarla sayılır); `from` bugünkü tutarı */
  later: (Hatirlatici & { from: number; month: string; amount: number })[];
  /** Kayıttan önce gideri izleyenlerin hepsi, tutarı ve günüyle: Geri al bunlara bakar */
  izleyen: { id: number; from: number; vade: string }[];
}
export const BOS_ETKI: FollowResult = { updated: [], manual: [], later: [], izleyen: [] };

/** Ödemeden bankadan çıkan net: stopajlı kalemde stopajı muhasebeci muhtasarla öder, yurt dışı hizmette KDV yok */
const oranli = (g: Gider, gun: string) => paidFixedRatesOf(g, Number(gun.slice(0, 4)));

/**
 * Giderin hatırlatıcıları: "Sabit giderlerden ekle" ile açılmış (notu FIXED_REMINDER_NOTE), etkin, adı eski ya da yeni adla
 * aynı ve sıradaki ödeme ayında sahibi bu gider (hatirlaticininGideri: nakit planının ödediği de odur). `sahibi`: hatırlatıcı o ay
 * da bu giderin mi. `yabanci`: "Tümü" dışındaki şubeler (kalemleri lira hatırlatıcısıyla eşleşmez). `kilitle`: kimlik sırasıyla
 * kilitli okur (restoreFixedReminders ile aynı sıra; ters sıra ölü kilit olurdu)
 */
async function giderinHatirlaticilari(tx: Tx, giderId: number, once: Gider, sonra: Gider, yabanci: readonly string[], kilitle: boolean) {
  const adlar = new Set([foldName(once.name), foldName(sonra.name)]);
  const oku = (kimlikler?: number[]) =>
    tx
      .select({ id: s.reminders.id, title: s.reminders.title, amount: s.reminders.amount, dueDate: s.reminders.dueDate, repeat: s.reminders.repeat, note: s.reminders.note, branchId: s.reminders.branchId })
      .from(s.reminders)
      .where(and(eq(s.reminders.active, true), like(s.reminders.note, `${FIXED_REMINDER_NOTE}%`), kimlikler && inArray(s.reminders.id, kimlikler)))
      .orderBy(s.reminders.id);
  type Satir = Awaited<ReturnType<typeof oku>>[number];
  // Şubelerle sınırlı yöneticinin kaydı öbür şubenin aynı adlı hatırlatıcısını değiştirmez
  const adaylar = (await oku()).filter((r) => adlar.has(foldName(r.title)) && satirGorunur(r.branchId));
  const f = s.fixedExpenses;
  // para-kapsamı: yalnız ad, şube ve aylar okunur; yabancı para birimli şubenin kalemi düşer
  const hepsi = adaylar.length ? await tx.select({ id: f.id, name: f.name, branchId: f.branchId, startMonth: f.startMonth, endMonth: f.endMonth }).from(f).where(ne(f.id, giderId)) : [];
  // yönetici-kapsamı: muaf yalnız eşleşme; değişen hatırlatıcı satirGorunur ile süzülür
  const digerleri = hepsi.filter((d) => d.branchId === null || !yabanci.includes(d.branchId));
  const sahibi = (r: Satir, ay = r.dueDate.slice(0, 7)) =>
    adlar.has(foldName(r.title)) && satirGorunur(r.branchId) && hatirlaticininGideri(r, [...digerleri, { id: giderId, name: r.title, branchId: sonra.branchId, startMonth: sonra.startMonth, endMonth: sonra.endMonth }], ay)?.id === giderId;
  const rows = adaylar.filter((r) => sahibi(r));
  return { sahibi, rows: kilitle && rows.length ? (await oku(rows.map((r) => r.id)).for("update")).filter((r) => sahibi(r)) : rows };
}

/**
 * Giderin değişikliğinin hatırlatıcılara etkisi, yazmadan: kayıt da kart da bunu sorar, kartın gösterdiği yazılandır.
 * `eslesen`: değişmeyenler dahil giderin bütün hatırlatıcıları
 */
export async function hatirlaticiEtkileri(
  tx: Tx,
  giderId: number,
  once: Gider,
  onceSurumler: Surumler,
  sonra: Gider,
  sonraSurumler: Surumler,
  yabanci: readonly string[],
  kilitle = false,
): Promise<FollowResult & { eslesen: Hatirlatici[] }> {
  const out: FollowResult & { eslesen: Hatirlatici[] } = { updated: [], manual: [], later: [], izleyen: [], eslesen: [] };
  const { rows, sahibi } = await giderinHatirlaticilari(tx, giderId, once, sonra, yabanci, kilitle);
  for (const r of rows) {
    const h: Hatirlatici = { id: r.id, title: r.title, branchId: r.branchId };
    out.eslesen.push(h);
    if (fixedReminderFollows(r, oranli(once, r.dueDate), onceSurumler)) out.izleyen.push({ id: r.id, from: r.amount!, vade: r.dueDate });
    const f = fixedReminderFollow(r, oranli(once, r.dueDate), onceSurumler, oranli(sonra, r.dueDate), sonraSurumler);
    if (f.kind === "manual") {
      out.manual.push({ ...h, amount: r.amount!, expected: f.expected });
      continue;
    }
    if (f.kind === "update") out.updated.push({ ...h, from: r.amount!, to: f.amount });
    if (f.later && sahibi(r, f.later.month)) out.later.push({ ...h, from: f.kind === "update" ? f.amount! : r.amount!, ...f.later });
  }
  return out;
}

/**
 * Sabit gider değişince giderin hatırlatıcıları (giderinHatirlaticilari; denetim E-46): otomatik tutarı sıradaki ödeme
 * ayının yeni sürümüne uyar (sonraki bir aydan değişiyorsa bu ayınki kalır; hatırlatıcı gideri izler, nakit planı zamdan
 * sonra yeni tutarı öder, mesaj söyler; dönemi değişirse boşalır); elle başka tutar yazılmışsa dokunulmaz, sonuç
 * mesajında uyarılır. Kaydın işleminde
 */
export async function followFixedReminders(tx: Tx, giderId: number, before: Gider, beforeVersions: Surumler, after: Gider, yabanci: readonly string[]): Promise<FollowResult> {
  const afterVersions = await tx.select().from(s.fixedExpenseVersions).where(eq(s.fixedExpenseVersions.fixedExpenseId, giderId));
  const out = await hatirlaticiEtkileri(tx, giderId, before, beforeVersions, after, afterVersions, yabanci, true);
  for (const u of out.updated) await tx.update(s.reminders).set({ amount: u.to }).where(eq(s.reminders.id, u.id));
  return out;
}

/**
 * Geri al'ın hatırlatıcıları: kayıttan önce gideri izleyenler, o günkü tutarı (`eski`) ve günüyle (`vade`); `yazilan` kaydın
 * bıraktığı tutar (null: boşaldı; değişmediyse `eski`). Alanı olmayan eski kayıtta hiçbirine dokunulmaz
 */
export const geriHatirlaticilar = {
  hatirlaticilar: z
    .array(z.object({ id: z.number().int().positive(), eski: z.number().min(0), yazilan: z.number().nullable(), vade: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
    .max(500)
    .default([]),
};
export type GeriHatirlaticilar = z.output<z.ZodObject<typeof geriHatirlaticilar>>;
type GeriKaydi = GeriHatirlaticilar["hatirlaticilar"][number];

export const geriAlinacaklar = (r: FollowResult): GeriHatirlaticilar => ({
  hatirlaticilar: r.izleyen.map(({ id, from, vade }) => {
    const u = r.updated.find((x) => x.id === id);
    return { id, eski: from, yazilan: u ? u.to : from, vade };
  }),
});

export interface RestoreResult {
  donen: (Hatirlatici & { eski: number; yazilan: number | null })[];
  /** Tutarı bu arada elle değişmiş: dokunulmadı */
  kalan: Hatirlatici[];
}

/** Ertelenmiş "Sabit giderlerden" ödemesinin notu, herhangi bir asıl tarihle (postponeReminder; LIKE kalıbı) */
const ERTELENEN_NOTU = `${postponeNote(FIXED_REMINDER_NOTE, "____-__-__")}%`;

/**
 * Sabit gider değişikliği geri alınınca (costs.ts restoreFixedExpense): yalnız verilen hatırlatıcılar ve onların kayıttan sonra
 * ertelenmiş tek seferlik ödemeleri. Tutarı kaydın bıraktığıysa ya da arada "Ödendi"nin geri alınan giderden (`beklenen`)
 * yazdığıysa eski giderin (`eski`) o dönemin ayındaki tutarı yazılır; başka her tutar elle yazılmıştır, kalır. Silinmiş olan
 * geçilir. Geri alma işleminin içinde
 */
export async function restoreFixedReminders(tx: Tx, { hatirlaticilar }: GeriHatirlaticilar, beklenen: GiderKaydi, eski: GiderKaydi): Promise<RestoreResult> {
  const out: RestoreResult = { donen: [], kalan: [] };
  if (!hatirlaticilar.length) return out;
  const r = s.reminders;
  const oku = (kosul: SQL | undefined) =>
    tx
      .select({ id: r.id, title: r.title, branchId: r.branchId, amount: r.amount, dueDate: r.dueDate, repeat: r.repeat, note: r.note })
      .from(r)
      .where(kosul)
      .orderBy(r.id);
  type Satir = Awaited<ReturnType<typeof oku>>[number];
  const kayitlar = new Map(hatirlaticilar.map((x) => [x.id, x]));
  /** Satırın kaydı, ödediği dönemin günü ve serinin tekrarı; kaydın hatırlatıcısı değilse null */
  const donemi = (x: Satir, hepsi: readonly Satir[]): { kayit: GeriKaydi; gun: string; repeat: ReminderRow["repeat"]; ertelenen?: string } | null => {
    const kendi = kayitlar.get(x.id);
    if (kendi) return { kayit: kendi, gun: x.dueDate, repeat: x.repeat };
    const asil = x.repeat === "none" ? postponedFrom(x.note) : null;
    const seri = asil && hepsi.find((y) => kayitlar.has(y.id) && foldName(y.title) === foldName(x.title) && y.branchId === x.branchId && kayitlar.get(y.id)!.vade <= asil && asil < y.dueDate);
    return seri ? { kayit: kayitlar.get(seri.id)!, gun: asil, repeat: seri.repeat, ertelenen: x.dueDate } : null;
  };
  const adaylar = await oku(or(inArray(r.id, [...kayitlar.keys()]), and(eq(r.active, true), eq(r.repeat, "none"), like(r.note, ERTELENEN_NOTU))));
  const kimlikler = adaylar.filter((x) => donemi(x, adaylar)).map((x) => x.id);
  const satirlar = kimlikler.length ? await oku(inArray(r.id, kimlikler)).for("update") : [];
  const tutari = (g: GiderKaydi, gun: string, repeat: ReminderRow["repeat"]) => fixedReminderGross(oranli(g, gun), g.surumler, gun.slice(0, 7), repeat);
  // Şubelerle sınırlı yönetici öbür şubenin hatırlatıcısını değiştirmez (followFixedReminders gibi)
  for (const x of satirlar.filter((x) => satirGorunur(x.branchId))) {
    const d = donemi(x, satirlar);
    if (!d) continue;
    const { kayit, gun, repeat, ertelenen } = d;
    const h: Hatirlatici = { id: x.id, title: x.title, branchId: x.branchId, ...(ertelenen ? { ertelenen } : {}) };
    // "Ödendi"nin yazabileceği tutarlar: kayıttan bu döneme kadar her ayın yeni tutarı (kuruşu kuruşuna)
    const yazilabilen: (number | null)[] = [kayit.yazilan];
    for (let ay = kayit.vade.slice(0, 7); ay <= gun.slice(0, 7); ay = shiftMonth(ay, 1)) {
      const t = tutari(beklenen, `${ay}-01`, repeat);
      if (t !== null) yazilabilen.push(t);
    }
    // Eski giderin bu dönemdeki tutarı; dönemi başkaysa ya da eskisiyle aynıysa (±1 ₺) hatırlatıcının kendi yazılı tutarı
    const buAy = gun.slice(0, 7) === kayit.vade.slice(0, 7) ? null : tutari(eski, gun, repeat);
    const tutar = buAy !== null && Math.abs(buAy - kayit.eski) > 1 ? buAy : kayit.eski;
    if (x.amount === tutar) continue;
    if (!yazilabilen.includes(x.amount)) {
      // Kaydın bu dönemi değiştirmediği hatırlatıcının sözü edilmez
      if (tutari(beklenen, gun, repeat) !== tutari(eski, gun, repeat)) out.kalan.push(h);
      continue;
    }
    await tx.update(r).set({ amount: tutar }).where(eq(r.id, x.id));
    out.donen.push({ ...h, eski: tutar, yazilan: x.amount });
  }
  return out;
}

/** Şubelerin adı (kimliğiyle); iletide birden çok hatırlatıcı varsa adın yanına yazılır */
type SubeAdlari = ReadonlyMap<string, string>;
function adlandir(hepsi: readonly Hatirlatici[], subeler: SubeAdlari, dil: Dil): (h: Hatirlatici) => string {
  const cok = new Set(hepsi.filter((h) => !h.ertelenen).map((h) => h.id)).size > 1 || new Set(hepsi.map((h) => h.branchId)).size > 1;
  const ad = (h: Hatirlatici) => (h.ertelenen ? `${h.title} (${ayDegeriMetin(dil).ertelenen(bicim(dil).uzunTarih(h.ertelenen))})` : h.title);
  // yönetici-kapsamı: muaf yalnız ad yazılır; satırlar satirGorunur ile süzüldü
  return (h) => (cok ? `${ad(h)} · ${h.branchId === null ? kitMetin(dil).isletmeGeneli : (subeler.get(h.branchId) ?? h.branchId)}` : ad(h));
}

/** Sonuç mesajının hatırlatıcı cümlesi: "Ödemeler'deki “Kira” hatırlatıcısı 192.000 ₺ → 240.000 ₺." */
export function fixedReminderMessage(r: Omit<FollowResult, "izleyen">, dil: Dil = "tr", subeler: SubeAdlari = new Map()): string | null {
  const soz = ayDegeriMetin(dil);
  const { monthLabel, tl } = bicim(dil);
  const ad = adlandir([...r.updated, ...r.later, ...r.manual], subeler, dil);
  const parts = [
    ...r.updated.map((u) =>
      u.to === null
        ? soz.hatirlaticiTutariKalkti(ad(u), tl(u.from))
        : soz.hatirlaticiGuncellendi(ad(u), tl(u.from), tl(u.to)),
    ),
    ...r.later.map((l) => soz.hatirlaticiSonra(ad(l), monthLabel(l.month), tl(l.amount))),
    ...r.manual.map((m) => soz.hatirlaticiElle(ad(m), tl(m.amount), tl(m.expected))),
  ];
  return parts.length ? parts.join(" ") : null;
}

/** Geri alma iletisinin hatırlatıcı cümleleri. `gizli`: personelin kalemi (personelKalemi), tutar yazılmaz */
export function restoredReminderMessage(r: RestoreResult, dil: Dil = "tr", subeler: SubeAdlari = new Map(), gizli = false): string[] {
  const soz = ayDegeriMetin(dil);
  const { tl } = bicim(dil);
  const ad = adlandir([...r.donen, ...r.kalan], subeler, dil);
  return [...r.donen.map((h) => soz.hatirlaticiGeriDondu(ad(h), gizli ? null : tl(h.eski))), ...r.kalan.map((h) => soz.hatirlaticiDokunulmadi(ad(h)))];
}
