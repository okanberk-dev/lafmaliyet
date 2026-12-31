import "server-only";

import { and, eq, inArray, like, ne } from "drizzle-orm";
import { z } from "zod";

import { kitMetin } from "@/components/ui/kit-metin";
import { ayniOdeme, foldName, paidFixedRatesOf } from "@/lib/cash-plan";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { ayDegeriMetin } from "@/lib/month-settings-metin";
import { FIXED_REMINDER_NOTE, fixedReminderAt, fixedReminderFollow, fixedReminderFollows } from "@/lib/reminders";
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
}

export interface FollowResult {
  updated: (Hatirlatici & { from: number; to: number | null })[];
  manual: (Hatirlatici & { amount: number; expected: number })[];
  /** Gideri izleyen hatırlatıcı: sonraki bir aydan değişen tutar (hatırlatıcı o aydan yeni tutarla sayılır); `from` bugünkü tutarı */
  later: (Hatirlatici & { from: number; month: string; amount: number })[];
}

/** Ödemeden bankadan çıkan net: stopajlı kalemde stopajı muhasebeci muhtasarla öder, yurt dışı hizmette KDV yok */
const oranli = (g: Gider, r: { dueDate: string }) => paidFixedRatesOf(g, Number(r.dueDate.slice(0, 4)));

/**
 * Giderin hatırlatıcıları: "Sabit giderlerden ekle" ile açılmış (notu FIXED_REMINDER_NOTE), etkin, adı eski ya da yeni adla
 * aynı, şubesi giderinki (ya da ikisinden biri işletme geneli: ayniOdeme). Hatırlatıcının kendi şubesinde (şubesizse
 * işletme genelinde) aynı adlı, bitmemiş başka gider varsa onundur. `kilitle`: kimlik sırasıyla kilitli okur
 * (restoreFixedReminders ile aynı sıra; ters sıra ölü kilit olurdu)
 */
async function giderinHatirlaticilari(tx: Tx, giderId: number, once: Gider, sonra: Gider, kilitle: boolean) {
  const adlar = new Set([foldName(once.name), foldName(sonra.name)]);
  const oku = (kimlikler?: number[]) =>
    tx
      .select({ id: s.reminders.id, title: s.reminders.title, amount: s.reminders.amount, dueDate: s.reminders.dueDate, repeat: s.reminders.repeat, note: s.reminders.note, branchId: s.reminders.branchId })
      .from(s.reminders)
      .where(and(eq(s.reminders.active, true), like(s.reminders.note, `${FIXED_REMINDER_NOTE}%`), kimlikler && inArray(s.reminders.id, kimlikler)))
      .orderBy(s.reminders.id);
  type Satir = Awaited<ReturnType<typeof oku>>[number];
  // Şubelerle sınırlı yöneticinin kaydı öbür şubenin aynı adlı hatırlatıcısını değiştirmez
  const aday = (r: Satir) => adlar.has(foldName(r.title)) && ayniOdeme({ ad: r.title, branchId: r.branchId }, { ad: r.title, branchId: once.branchId }) && satirGorunur(r.branchId);
  let rows = (await oku()).filter(aday);
  if (rows.some((r) => r.branchId !== once.branchId)) {
    const f = s.fixedExpenses;
    // para-kapsamı: yalnız ad, şube ve bitiş ayı okunur
    const digerleri = await tx.select({ name: f.name, branchId: f.branchId, endMonth: f.endMonth }).from(f).where(ne(f.id, giderId));
    rows = rows.filter((r) => r.branchId === once.branchId || !digerleri.some((d) => d.branchId === r.branchId && foldName(d.name) === foldName(r.title) && (d.endMonth === null || d.endMonth >= r.dueDate.slice(0, 7))));
  }
  return kilitle && rows.length ? (await oku(rows.map((r) => r.id)).for("update")).filter(aday) : rows;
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
  kilitle = false,
): Promise<FollowResult & { eslesen: Hatirlatici[] }> {
  const out: FollowResult & { eslesen: Hatirlatici[] } = { updated: [], manual: [], later: [], eslesen: [] };
  for (const r of await giderinHatirlaticilari(tx, giderId, once, sonra, kilitle)) {
    const h: Hatirlatici = { id: r.id, title: r.title, branchId: r.branchId };
    out.eslesen.push(h);
    const f = fixedReminderFollow(r, oranli(once, r), onceSurumler, oranli(sonra, r), sonraSurumler);
    if (f.kind === "manual") {
      out.manual.push({ ...h, amount: r.amount!, expected: f.expected });
      continue;
    }
    if (f.kind === "update") out.updated.push({ ...h, from: r.amount!, to: f.amount });
    if (f.later) out.later.push({ ...h, from: f.kind === "update" ? f.amount! : r.amount!, ...f.later });
  }
  return out;
}

/**
 * Sabit gider değişince giderin hatırlatıcıları (giderinHatirlaticilari; denetim E-46): otomatik tutarı sıradaki ödeme
 * ayının yeni sürümüne uyar (sonraki bir aydan değişiyorsa bu ayınki kalır; hatırlatıcı gideri izler, nakit planı zamdan
 * sonra yeni tutarı öder, mesaj söyler; dönemi değişirse boşalır); elle başka tutar yazılmışsa dokunulmaz, sonuç
 * mesajında uyarılır. Kaydın işleminde
 */
export async function followFixedReminders(tx: Tx, giderId: number, before: Gider, beforeVersions: Surumler, after: Gider): Promise<FollowResult> {
  const afterVersions = await tx.select().from(s.fixedExpenseVersions).where(eq(s.fixedExpenseVersions.fixedExpenseId, giderId));
  const out = await hatirlaticiEtkileri(tx, giderId, before, beforeVersions, after, afterVersions, true);
  for (const u of out.updated) await tx.update(s.reminders).set({ amount: u.to }).where(eq(s.reminders.id, u.id));
  return out;
}

/** Kaydın değiştirdiği hatırlatıcı: önceki tutarı ve yazılan (null: tutar boşaldı) */
const zDegisenHatirlatici = z.object({ id: z.number().int().positive(), eski: z.number().min(0), yazilan: z.number().nullable() });

/**
 * Geri al'ın hatırlatıcıları: `hatirlaticilar` kaydın değiştirdikleri; `sonrakiler` tutarı ileriki bir aydan değişecek
 * olanlar ("Ödendi" o aya gelince yeni tutarı yazar). Alanı olmayan eski kayıtta hiçbirine dokunulmaz
 */
export const geriHatirlaticilar = {
  hatirlaticilar: z.array(zDegisenHatirlatici).max(500).default([]),
  sonrakiler: z.array(zDegisenHatirlatici.omit({ yazilan: true })).max(500).default([]),
};
export type GeriHatirlaticilar = z.output<z.ZodObject<typeof geriHatirlaticilar>>;

export const geriAlinacaklar = (r: FollowResult): GeriHatirlaticilar => ({
  hatirlaticilar: r.updated.map((u) => ({ id: u.id, eski: u.from, yazilan: u.to })),
  sonrakiler: r.later.filter((l) => !r.updated.some((u) => u.id === l.id)).map((l) => ({ id: l.id, eski: l.from })),
});

export interface RestoreResult {
  donen: (Hatirlatici & { eski: number; yazilan: number | null })[];
  /** Tutarı bu arada elle değişmiş: dokunulmadı */
  kalan: Hatirlatici[];
}

/**
 * Sabit gider değişikliği geri alınınca (costs.ts restoreFixedExpense): yalnız verilen hatırlatıcılar. Tutarı hâlâ kaydın
 * bıraktığıysa ya da arada "Ödendi" denip geri alınan giderin (`beklenen`) o ayki tutarına geçtiyse eski giderin (`eski`)
 * sıradaki ödeme ayındaki tutarı yazılır. Silinmiş olan geçilir. Geri alma işleminin içinde
 */
export async function restoreFixedReminders(tx: Tx, { hatirlaticilar, sonrakiler }: GeriHatirlaticilar, beklenen: GiderKaydi, eski: GiderKaydi): Promise<RestoreResult> {
  const out: RestoreResult = { donen: [], kalan: [] };
  const kayitlar = new Map([...sonrakiler.map((x) => ({ ...x, yazilan: x.eski })), ...hatirlaticilar].map((x) => [x.id, x]));
  if (!kayitlar.size) return out;
  const r = s.reminders;
  const satirlar = await tx
    .select({ id: r.id, title: r.title, branchId: r.branchId, amount: r.amount, dueDate: r.dueDate, repeat: r.repeat, note: r.note })
    .from(r)
    .where(inArray(r.id, [...kayitlar.keys()]))
    .orderBy(r.id)
    .for("update");
  // Şubelerle sınırlı yönetici öbür şubenin hatırlatıcısını değiştirmez (followFixedReminders gibi)
  for (const x of satirlar.filter((x) => satirGorunur(x.branchId))) {
    const kayit = kayitlar.get(x.id)!;
    const h: Hatirlatici = { id: x.id, title: x.title, branchId: x.branchId };
    if (x.amount === kayit.eski) continue;
    const izler = fixedReminderFollows(x, oranli(beklenen, x), beklenen.surumler);
    if (!izler && x.amount !== kayit.yazilan) {
      out.kalan.push(h);
      continue;
    }
    // Eski giderin bu aydaki tutarı; dönemi başkaysa ya da eskisiyle aynıysa (±1 ₺) hatırlatıcının kendi yazılı tutarı
    const buAy = fixedReminderAt(oranli(eski, x), eski.surumler, x.dueDate.slice(0, 7)).gross;
    const tutar = izler && Math.abs(buAy - kayit.eski) > 1 && fixedReminderFollows({ ...x, amount: buAy }, oranli(eski, x), eski.surumler) ? buAy : kayit.eski;
    if (tutar === x.amount) continue;
    await tx.update(r).set({ amount: tutar }).where(eq(r.id, x.id));
    out.donen.push({ ...h, eski: tutar, yazilan: x.amount });
  }
  return out;
}

/** Şubelerin adı (kimliğiyle); iletide birden çok hatırlatıcı varsa adın yanına yazılır */
type SubeAdlari = ReadonlyMap<string, string>;
function adlandir(hepsi: readonly Hatirlatici[], subeler: SubeAdlari, dil: Dil): (h: Hatirlatici) => string {
  const cok = new Set(hepsi.map((h) => h.id)).size > 1;
  // yönetici-kapsamı: muaf yalnız ad yazılır; satırlar satirGorunur ile süzüldü
  return (h) => (cok ? `${h.title} · ${h.branchId === null ? kitMetin(dil).isletmeGeneli : (subeler.get(h.branchId) ?? h.branchId)}` : h.title);
}

/** Sonuç mesajının hatırlatıcı cümlesi: "Ödemeler'deki “Kira” hatırlatıcısı 192.000 ₺ → 240.000 ₺." */
export function fixedReminderMessage(r: FollowResult, dil: Dil = "tr", subeler: SubeAdlari = new Map()): string | null {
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
