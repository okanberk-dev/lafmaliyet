import "server-only";

import { and, eq, inArray, like, or, type SQL } from "drizzle-orm";
import { z } from "zod";

import { kitMetin } from "@/components/ui/kit-metin";
import { type EslesenHatirlatici, foldName, giderSuruyor, giderTutarlari, hatirlaticiGiderleri, paidFixedRatesOf } from "@/lib/cash-plan";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { ayDegeriMetin } from "@/lib/month-settings-metin";
import { FIXED_REMINDER_NOTE, fixedReminderFollow, fixedReminderFollows, fixedReminderGross, fixedReminderNextAmount, nextOccurrence, postponedFrom, postponeNote, todayTR, type ReminderRow } from "@/lib/reminders";
import type { GiderKaydi } from "@/lib/sabit-gider-kaydi";
import { schema as s, type DB } from "@/server/db";
import { satirGorunur } from "@/server/kapsam-kosulu";

import { eslesmeKayitlari } from "./hatirlatici-giderleri";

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
 * Hatırlatıcının verilen ayda sahibi bu gider mi (hatirlaticiGiderleri: nakit planının ödediği de odur). Gider `adlar`daki her
 * adıyla eşleşir (ad değişince hatırlatıcınınki eski kalır); ayları ve şubesi `kayit`ınki, tutarları hatırlatıcılara yazılı olandır
 */
async function giderinMi(tx: Tx, giderId: number, adlar: readonly string[], kayit: Pick<Gider, "branchId" | "startMonth" | "endMonth">, yazili: Gider, surumler: Surumler, yabanci: readonly string[], yil: number) {
  const { hatirlaticilar, giderler } = await eslesmeKayitlari(tx, yabanci, yil);
  const digerleri = giderler.filter((d) => d.id !== giderId);
  const tutarlar = giderTutarlari(paidFixedRatesOf(yazili, yil), surumler);
  const bu = { id: giderId, branchId: kayit.branchId, startMonth: kayit.startMonth, endMonth: kayit.endMonth, tutarlar };
  return {
    hatirlaticilar,
    sahibi: (satirlar: readonly EslesenHatirlatici[]) => {
      const giderOf = new Map(adlar.map((ad) => [foldName(ad), hatirlaticiGiderleri(satirlar, [...digerleri, { ...bu, name: ad }])]));
      return (r: Pick<EslesenHatirlatici, "id" | "title">, ay: string) => giderOf.get(foldName(r.title))?.(r, ay)?.id === giderId;
    },
  };
}

/**
 * Giderin hatırlatıcıları: "Sabit giderlerden ekle" ile açılmış (notu FIXED_REMINDER_NOTE), etkin, adı eski ya da yeni adla
 * aynı ve sıradaki ödeme ayında sahibi bu gider (giderinMi). `sahibi`: hatırlatıcı o ay da bu giderin mi. `yabanci`: "Tümü"
 * dışındaki şubeler (kalemleri lira hatırlatıcısıyla eşleşmez). `kilitle`: kimlik sırasıyla kilitli okur (restoreFixedReminders
 * ile aynı sıra; ters sıra ölü kilit olurdu)
 */
async function giderinHatirlaticilari(tx: Tx, giderId: number, once: Gider, onceSurumler: Surumler, sonra: Gider, yabanci: readonly string[], kilitle: boolean) {
  const { hatirlaticilar, sahibi } = await giderinMi(tx, giderId, [once.name, sonra.name], sonra, once, onceSurumler, yabanci, Number(todayTR().slice(0, 4)));
  const suz = (hepsi: readonly EslesenHatirlatici[]) => {
    const bunun = sahibi(hepsi);
    // Şubelerle sınırlı yöneticinin kaydı öbür şubenin aynı adlı hatırlatıcısını değiştirmez
    return { sahibi: bunun, rows: hepsi.filter((r) => r.note?.startsWith(FIXED_REMINDER_NOTE) && satirGorunur(r.branchId) && bunun(r, r.dueDate.slice(0, 7))) };
  };
  const ilk = suz(hatirlaticilar);
  if (!kilitle || !ilk.rows.length) return ilk;
  const r = s.reminders;
  const kilitli = await tx
    .select({ id: r.id, title: r.title, branchId: r.branchId, amount: r.amount, repeat: r.repeat, dueDate: r.dueDate, anchorDate: r.anchorDate, note: r.note })
    .from(r)
    .where(and(eq(r.active, true), inArray(r.id, ilk.rows.map((x) => x.id))))
    .orderBy(r.id)
    .for("update");
  const okunan = new Set(ilk.rows.map((x) => x.id));
  const son = suz([...hatirlaticilar.filter((x) => !okunan.has(x.id)), ...kilitli]);
  return { sahibi: son.sahibi, rows: son.rows.filter((x) => okunan.has(x.id)) };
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
  const { rows, sahibi } = await giderinHatirlaticilari(tx, giderId, once, onceSurumler, sonra, yabanci, kilitle);
  for (const r of rows) {
    const h: Hatirlatici = { id: r.id, title: r.title, branchId: r.branchId ?? null };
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
 * ertelenmiş tek seferlik ödemeleri. Tutarı kaydın bıraktığıysa, dönem ilerlediyse "Ödendi"nin geri alınan giderden
 * (`beklenen`) o döneme taşıdığıysa eski giderin (`eski`) o dönemin ayındaki tutarı yazılır; başka her tutar elle yazılmıştır,
 * kalır. Silinmiş olan ve o dönemde başka gidere geçen (bitenin yerine başlayan) geçilir. Geri alma işleminin içinde
 */
export async function restoreFixedReminders(tx: Tx, giderId: number, { hatirlaticilar }: GeriHatirlaticilar, beklenen: GiderKaydi, eski: GiderKaydi, yabanci: readonly string[]): Promise<RestoreResult> {
  const out: RestoreResult = { donen: [], kalan: [] };
  if (!hatirlaticilar.length) return out;
  const r = s.reminders;
  const oku = (kosul: SQL | undefined) =>
    tx
      .select({ id: r.id, title: r.title, branchId: r.branchId, amount: r.amount, dueDate: r.dueDate, anchorDate: r.anchorDate, repeat: r.repeat, note: r.note })
      .from(r)
      .where(kosul)
      .orderBy(r.id);
  type Satir = Awaited<ReturnType<typeof oku>>[number];
  const kayitlar = new Map(hatirlaticilar.map((x) => [x.id, x]));
  /** Satırın kaydı, ödediği dönemin günü ve serinin tekrarı; kaydın hatırlatıcısı değilse null */
  const donemi = (x: Satir, hepsi: readonly Satir[]): { kayit: GeriKaydi; gun: string; seri: Satir; ertelenen?: string } | null => {
    const kendi = kayitlar.get(x.id);
    if (kendi) return { kayit: kendi, gun: x.dueDate, seri: x };
    const asil = x.repeat === "none" ? postponedFrom(x.note) : null;
    const seri = asil && hepsi.find((y) => kayitlar.has(y.id) && foldName(y.title) === foldName(x.title) && y.branchId === x.branchId && kayitlar.get(y.id)!.vade <= asil && asil < y.dueDate);
    return seri ? { kayit: kayitlar.get(seri.id)!, gun: asil, seri, ertelenen: x.dueDate } : null;
  };
  const adaylar = await oku(or(inArray(r.id, [...kayitlar.keys()]), and(eq(r.active, true), eq(r.repeat, "none"), like(r.note, ERTELENEN_NOTU))));
  const kimlikler = adaylar.filter((x) => donemi(x, adaylar)).map((x) => x.id);
  const satirlar = kimlikler.length ? await oku(inArray(r.id, kimlikler)).for("update") : [];
  const gecti = await giderinMi(tx, giderId, [beklenen.name, eski.name], beklenen, beklenen, beklenen.surumler, yabanci, Number(todayTR().slice(0, 4)));
  const bunun = gecti.sahibi(gecti.hatirlaticilar);
  const etkin = new Set(gecti.hatirlaticilar.map((x) => x.id));
  const tutari = (g: GiderKaydi, gun: string, repeat: ReminderRow["repeat"]) => fixedReminderGross(oranli(g, gun), g.surumler, gun.slice(0, 7), repeat);
  // Şubelerle sınırlı yönetici öbür şubenin hatırlatıcısını değiştirmez (followFixedReminders gibi)
  for (const x of satirlar.filter((x) => satirGorunur(x.branchId))) {
    const d = donemi(x, satirlar);
    if (!d) continue;
    const { kayit, gun, seri, ertelenen } = d;
    const repeat = seri.repeat;
    // Bitenin yerine başlayan gidere geçmiş hatırlatıcı artık bu giderin değil
    if (gun.slice(0, 7) > kayit.vade.slice(0, 7) && etkin.has(x.id) && !bunun(x, gun.slice(0, 7))) continue;
    const h: Hatirlatici = { id: x.id, title: x.title, branchId: x.branchId, ...(ertelenen ? { ertelenen } : {}) };
    // Panelin bu dönemde bırakacağı tutar: kaydın yazdığı, dönem ilerlediyse "Ödendi"nin taşıdığıyla (taşıyamadığında aynı kalır)
    let yazilan = kayit.yazilan;
    for (let g = kayit.vade; g < gun; ) {
      const n = nextOccurrence(g, repeat, seri.anchorDate);
      const sonraki = !n || n > gun ? gun : n;
      if (giderSuruyor(beklenen, sonraki.slice(0, 7)))
        yazilan =
          fixedReminderNextAmount({ note: FIXED_REMINDER_NOTE, amount: yazilan, dueDate: g, repeat }, oranli(beklenen, g), beklenen.surumler, sonraki, { f: oranli(beklenen, sonraki), versions: beklenen.surumler }) ?? yazilan;
      g = sonraki;
    }
    // Eski giderin bu dönemdeki tutarı; dönemi başkaysa ya da eskisiyle aynıysa (±1 ₺) hatırlatıcının kendi yazılı tutarı
    const buAy = gun.slice(0, 7) === kayit.vade.slice(0, 7) ? null : tutari(eski, gun, repeat);
    const tutar = buAy !== null && Math.abs(buAy - kayit.eski) > 1 ? buAy : kayit.eski;
    if (x.amount === tutar) continue;
    if (x.amount !== yazilan) {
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
