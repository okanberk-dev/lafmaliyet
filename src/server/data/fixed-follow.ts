import "server-only";

import { and, eq, inArray, like, ne, or, type SQL } from "drizzle-orm";
import { z } from "zod";

import { kitMetin } from "@/components/ui/kit-metin";
import { type EslesenHatirlatici, foldName, giderSuruyor, giderTutarlari, hatirlaticiGiderleri, paidFixedRatesOf } from "@/lib/cash-plan";
import { shiftMonth } from "@/lib/calc/engine";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { ayDegeriMetin } from "@/lib/month-settings-metin";
import { FIXED_REMINDER_NOTE, fixedReminderFollow, fixedReminderFollows, fixedReminderGross, fixedReminderNextAmount, nextOccurrence, postponedFrom, postponeNote, todayTR, type ReminderRow } from "@/lib/reminders";
import type { GiderKaydi } from "@/lib/sabit-gider-kaydi";
import { schema as s, type DB } from "@/server/db";
import { satirGorunur } from "@/server/kapsam-kosulu";

import { ESLESME_ALANLARI, eslesmeKayitlari } from "./hatirlatici-giderleri";

type Tx = Pick<DB, "select" | "update">;

// Sabit gideri izleyen hatırlatıcılar (denetim E-46): Giderler'de tutar, dönem, KDV ya da ev sahibi türü değişince (costs.ts
// saveFixedExpense) aynı kuralla, adı değişince adları da güncellenir. Asistanın kartı öngörüsünü aynı işlevden alır (hatirlaticiEtkileri).

type Gider = Omit<GiderKaydi, "surumler">;
type Surumler = GiderKaydi["surumler"];

/** Tutarı gideri izleyebilen: "Sabit giderlerden ekle" ile açılmış */
const tutariIzler = (r: Pick<EslesenHatirlatici, "note">) => Boolean(r.note?.startsWith(FIXED_REMINDER_NOTE));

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
  /** Giderin eski adını taşıyanlar: adı da yeni ada (`yeniAd`) geçer, yoksa plan aynı ödemeyi iki kez sayar */
  adlanan: (Hatirlatici & { yeniAd: string; vade: string })[];
  /** Eski adı taşıyan öbür gideri de karşılayanlar: adı yenisiyle gitti (`tasindi`) ya da eski adıyla o giderde kaldı */
  komsulu: (Hatirlatici & { yeniAd: string; tasindi: boolean })[];
  /** Kayıttan önce gideri izleyenlerin hepsi, tutarı ve günüyle: Geri al bunlara bakar */
  izleyen: { id: number; from: number; vade: string }[];
}
export const BOS_ETKI: FollowResult = { updated: [], manual: [], later: [], adlanan: [], komsulu: [], izleyen: [] };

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
  const gideri = (satirlar: readonly EslesenHatirlatici[]) => {
    const giderOf = new Map(adlar.map((ad) => [foldName(ad), hatirlaticiGiderleri(satirlar, [...digerleri, { ...bu, name: ad }])]));
    return (r: Pick<EslesenHatirlatici, "id" | "title">, ay: string) => giderOf.get(foldName(r.title))?.(r, ay)?.id;
  };
  return {
    hatirlaticilar,
    digerleri,
    gideri,
    sahibi: (satirlar: readonly EslesenHatirlatici[]) => {
      const giderOf = gideri(satirlar);
      return (r: Pick<EslesenHatirlatici, "id" | "title">, ay: string) => giderOf(r, ay) === giderId;
    },
  };
}

/**
 * Giderin etkin hatırlatıcıları: sıradaki ödeme ayında sahibi bu gider (giderinMi) ve "Sabit giderlerden ekle" ile açılmış
 * (notu FIXED_REMINDER_NOTE; tutarı izler) ya da giderin değişen adının eskisini taşıyan (`adiTasinir`; biten giderin yerine
 * eski adla başlayan varsa `kalir`). `komsulu`: eski adı taşıyan öbür gideri de karşılayanlar, bağlarının biri kopar.
 * `sahibi`: hatırlatıcı o ay da bu giderin mi. `yabanci`: "Tümü" dışındaki şubeler (kalemleri lira hatırlatıcısıyla
 * eşleşmez). `kilitle`: kimlik sırasıyla kilitli okur (restoreFixedReminders
 * ile aynı sıra; ters sıra ölü kilit olurdu)
 */
async function giderinHatirlaticilari(tx: Tx, giderId: number, once: Gider, onceSurumler: Surumler, sonra: Gider, yabanci: readonly string[], kilitle: boolean) {
  const buAy = todayTR().slice(0, 7);
  const { hatirlaticilar, digerleri, gideri } = await giderinMi(tx, giderId, [once.name, sonra.name], sonra, once, onceSurumler, yabanci, Number(buAy.slice(0, 4)));
  const eskiAd = foldName(once.name);
  const adiTasinir = (r: Pick<EslesenHatirlatici, "title">) => eskiAd !== foldName(sonra.name) && foldName(r.title) === eskiAd;
  const suz = (hepsi: readonly EslesenHatirlatici[]) => {
    const giderOf = gideri(hepsi);
    const bunun = (r: Pick<EslesenHatirlatici, "id" | "title">, ay: string) => giderOf(r, ay) === giderId;
    /** Hatırlatıcı gideri bu ay ya da başlayınca (ay içinde devirde ertesi ay) karşılıyor mu */
    const karsilar = (r: EslesenHatirlatici, d: { id: number; startMonth: string | null; endMonth: string | null }) =>
      [buAy, ...(d.startMonth ? [d.startMonth, shiftMonth(d.startMonth, 1)] : [])].some((m) => m >= buAy && giderSuruyor(d, m) && giderOf(r, m) === d.id);
    // Şubelerle sınırlı yöneticinin kaydı öbür şubenin aynı adlı hatırlatıcısını değiştirmez
    const gorunen = hepsi.filter((r) => (tutariIzler(r) || adiTasinir(r)) && satirGorunur(r.branchId));
    const rows = gorunen.filter((r) => bunun(r, r.dueDate.slice(0, 7)));
    const kalir = new Set<number>();
    const komsulu: { r: EslesenHatirlatici; tasindi: boolean }[] = [];
    for (const r of gorunen.filter(adiTasinir)) {
      const benim = rows.includes(r);
      const obur = digerleri.find((d) => foldName(d.name) === eskiAd && (benim ? karsilar(r, d) : giderOf(r, r.dueDate.slice(0, 7)) === d.id && karsilar(r, { ...sonra, id: giderId })));
      if (!obur) continue;
      if (benim && sonra.endMonth && obur.startMonth && obur.startMonth >= sonra.endMonth) kalir.add(r.id);
      // Ertelenmiş ödeme serisiyle gider: ayrıca söylenmez
      if (r.repeat !== "none" && satirGorunur(obur.branchId)) komsulu.push({ r, tasindi: benim && !kalir.has(r.id) });
    }
    return { sahibi: bunun, rows, kalir, komsulu };
  };
  const ilk = suz(hatirlaticilar);
  if (!kilitle || !ilk.rows.length) return { ...ilk, adiTasinir };
  const r = s.reminders;
  const kilitli = await tx
    .select(ESLESME_ALANLARI)
    .from(r)
    .where(and(eq(r.active, true), inArray(r.id, ilk.rows.map((x) => x.id))))
    .orderBy(r.id)
    .for("update");
  const okunan = new Set(ilk.rows.map((x) => x.id));
  const son = suz([...hatirlaticilar.filter((x) => !okunan.has(x.id)), ...kilitli]);
  return { ...son, rows: son.rows.filter((x) => okunan.has(x.id)), adiTasinir };
}

/** Giderin değişikliğinin hatırlatıcılara etkisi, yazmadan: kayıt da kart da bunu sorar, kartın gösterdiği yazılandır */
export async function hatirlaticiEtkileri(
  tx: Tx,
  giderId: number,
  once: Gider,
  onceSurumler: Surumler,
  sonra: Gider,
  sonraSurumler: Surumler,
  yabanci: readonly string[],
  kilitle = false,
): Promise<FollowResult> {
  const out: FollowResult = { updated: [], manual: [], later: [], adlanan: [], komsulu: [], izleyen: [] };
  const { rows, sahibi, adiTasinir, kalir, komsulu } = await giderinHatirlaticilari(tx, giderId, once, onceSurumler, sonra, yabanci, kilitle);
  out.komsulu = komsulu.map(({ r, tasindi }) => ({ id: r.id, title: r.title, branchId: r.branchId ?? null, yeniAd: sonra.name, tasindi }));
  for (const r of rows) {
    const h: Hatirlatici = { id: r.id, title: r.title, branchId: r.branchId ?? null };
    if (adiTasinir(r) && !kalir.has(r.id)) out.adlanan.push({ ...h, yeniAd: sonra.name, vade: r.dueDate });
    if (!tutariIzler(r)) continue;
    if (fixedReminderFollows(r, oranli(once, r.dueDate), onceSurumler)) out.izleyen.push({ id: r.id, from: r.amount!, vade: r.dueDate });
    const f = fixedReminderFollow(r, oranli(once, r.dueDate), onceSurumler, oranli(sonra, r.dueDate), sonraSurumler);
    if (f.kind === "manual") {
      out.manual.push({ ...h, amount: r.amount!, expected: f.expected });
      continue;
    }
    if (f.kind === "update") out.updated.push({ ...h, from: r.amount!, to: f.amount });
    if (f.later && !kalir.has(r.id) && sahibi(r, f.later.month)) out.later.push({ ...h, from: f.kind === "update" ? f.amount! : r.amount!, ...f.later });
  }
  return out;
}

/**
 * Sabit gider değişince giderin hatırlatıcıları (giderinHatirlaticilari; denetim E-46): otomatik tutarı sıradaki ödeme
 * ayının yeni sürümüne uyar (sonraki bir aydan değişiyorsa bu ayınki kalır; hatırlatıcı gideri izler, nakit planı zamdan
 * sonra yeni tutarı öder, mesaj söyler; dönemi değişirse boşalır); elle başka tutar yazılmışsa dokunulmaz, sonuç
 * mesajında uyarılır. Giderin eski adını taşıyanlar yeni adı alır (giderinHatirlaticilari `kalir` dışında). Kaydın işleminde
 */
export async function followFixedReminders(tx: Tx, giderId: number, before: Gider, beforeVersions: Surumler, after: Gider, yabanci: readonly string[]): Promise<FollowResult> {
  const afterVersions = await tx.select().from(s.fixedExpenseVersions).where(eq(s.fixedExpenseVersions.fixedExpenseId, giderId));
  const out = await hatirlaticiEtkileri(tx, giderId, before, beforeVersions, after, afterVersions, yabanci, true);
  for (const u of out.updated) await tx.update(s.reminders).set({ amount: u.to }).where(eq(s.reminders.id, u.id));
  for (const a of out.adlanan) await tx.update(s.reminders).set({ title: a.yeniAd }).where(eq(s.reminders.id, a.id));
  return out;
}

/**
 * Geri al'ın hatırlatıcıları: kayıttan önce gideri izleyenler, o günkü tutarı (`eski`) ve günüyle (`vade`); `yazilan` kaydın
 * bıraktığı tutar (null: boşaldı; değişmediyse `eski`). `adlar`: adı giderle değişenler. Alanı olmayan eski kayıtta
 * hiçbirine dokunulmaz
 */
const geriSatiri = { id: z.number().int().positive(), vade: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) };
export const geriHatirlaticilar = {
  hatirlaticilar: z.array(z.object({ ...geriSatiri, eski: z.number().min(0), yazilan: z.number().nullable() })).max(500).default([]),
  adlar: z.array(z.object({ ...geriSatiri, eski: z.string().min(1).max(120), yazilan: z.string().min(1).max(120) })).max(500).default([]),
};
export type GeriHatirlaticilar = z.output<z.ZodObject<typeof geriHatirlaticilar>>;
type GeriKaydi = GeriHatirlaticilar["hatirlaticilar"][number];

export const geriAlinacaklar = (r: FollowResult): GeriHatirlaticilar => ({
  hatirlaticilar: r.izleyen.map(({ id, from, vade }) => {
    const u = r.updated.find((x) => x.id === id);
    return { id, eski: from, yazilan: u ? u.to : from, vade };
  }),
  adlar: r.adlanan.map(({ id, title, yeniAd, vade }) => ({ id, eski: title, yazilan: yeniAd, vade })),
});

export interface RestoreResult {
  donen: (Hatirlatici & { eski: number; yazilan: number | null })[];
  /** Tutarı bu arada elle değişmiş: dokunulmadı */
  kalan: Hatirlatici[];
  /** Adı eski ada (`eskiAd`) dönenler; bu arada elle değişmiş adlara dokunulmaz */
  adiDonen: (Hatirlatici & { eskiAd: string })[];
  adiKalan: Hatirlatici[];
}

/**
 * Sabit gider değişikliği geri alınınca (costs.ts restoreFixedExpense): yalnız verilen hatırlatıcılar ve onların kayıttan sonra
 * ertelenmiş tek seferlik ödemeleri. Tutarı kaydın bıraktığıysa, dönem ilerlediyse "Ödendi"nin geri alınan giderden
 * (`beklenen`) o döneme taşıdığıysa eski giderin (`eski`) o dönemin ayındaki tutarı yazılır; başka her tutar elle yazılmıştır,
 * kalır. Silinmiş olan ve o dönemde başka gidere geçen (bitenin yerine başlayan) geçilir. Giderle değişen ad (`adlar`) hâlâ
 * kaydın yazdığıysa, sonradan ertelenen kopyalarda da, eskisine döner. Geri alma işleminin içinde
 */
export async function restoreFixedReminders(tx: Tx, giderId: number, { hatirlaticilar, adlar }: GeriHatirlaticilar, beklenen: GiderKaydi, eski: GiderKaydi, yabanci: readonly string[]): Promise<RestoreResult> {
  const out: RestoreResult = { donen: [], kalan: [], adiDonen: [], adiKalan: [] };
  if (!hatirlaticilar.length && !adlar.length) return out;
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
    const seri = asil && x.note!.startsWith(postponeNote(FIXED_REMINDER_NOTE, asil)) && hepsi.find((y) => kayitlar.has(y.id) && foldName(y.title) === foldName(x.title) && y.branchId === x.branchId && kayitlar.get(y.id)!.vade <= asil && asil < y.dueDate);
    return seri ? { kayit: kayitlar.get(seri.id)!, gun: asil, seri, ertelenen: x.dueDate } : null;
  };
  const adi = new Map(adlar.map((x) => [x.id, x]));
  const adaylar = await oku(
    or(
      inArray(r.id, [...kayitlar.keys(), ...adi.keys()]),
      and(eq(r.active, true), or(and(eq(r.repeat, "none"), like(r.note, `${postponeNote(null, "____-__-__")}%`)), and(ne(r.repeat, "none"), inArray(r.title, adlar.map((x) => x.yazilan))))),
    ),
  );
  /** Satırın ad kaydı: kendisinin ya da kayıttan sonra ertelendiği serinin */
  const adKaydi = (x: Satir, hepsi: readonly Satir[]) => {
    const asil = x.repeat === "none" ? postponedFrom(x.note) : null;
    // Aynı ad ve şubede başka tekrar eden hatırlatıcı da varsa ertelenen ödeme onun olabilir: adına dokunulmaz
    const belirsiz = asil !== null && adaylar.some((y) => y.repeat !== "none" && !adi.has(y.id) && y.title === x.title && y.branchId === x.branchId);
    return adi.get(x.id) ?? (asil && !belirsiz ? adlar.find((a) => a.yazilan === x.title && a.vade <= asil && hepsi.some((y) => y.id === a.id && y.repeat !== "none" && y.branchId === x.branchId)) : undefined);
  };
  const kimlikler = adaylar.filter((x) => donemi(x, adaylar) || adKaydi(x, adaylar)).map((x) => x.id);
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
  for (const x of satirlar.filter((x) => satirGorunur(x.branchId))) {
    const ad = adKaydi(x, satirlar);
    // Adı zaten eski ya da gideri bu arada değişmiş (bitenin yerine başlayan): geçilir
    if (!ad || x.title === ad.eski || (x.dueDate.slice(0, 7) > ad.vade.slice(0, 7) && etkin.has(x.id) && !bunun(x, x.dueDate.slice(0, 7)))) continue;
    const h: Hatirlatici = { id: x.id, title: x.title, branchId: x.branchId, ...(x.id === ad.id ? {} : { ertelenen: x.dueDate }) };
    if (x.title !== ad.yazilan) {
      out.adiKalan.push(h);
      continue;
    }
    await tx.update(r).set({ title: ad.eski }).where(eq(r.id, x.id));
    out.adiDonen.push({ ...h, eskiAd: ad.eski });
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
export function fixedReminderMessage(r: Pick<FollowResult, "updated" | "later" | "manual"> & Partial<FollowResult>, dil: Dil = "tr", subeler: SubeAdlari = new Map()): string | null {
  const soz = ayDegeriMetin(dil);
  const { monthLabel, tl } = bicim(dil);
  const adlanan = r.adlanan ?? [];
  const komsulu = r.komsulu ?? [];
  const eskiAdi = adlandir([...adlanan, ...komsulu, ...r.updated, ...r.later, ...r.manual], subeler, dil);
  // Adı da değişenin öbür cümleleri yeni adıyla
  const yeniAdlar = new Map(adlanan.map((a) => [a.id, a.yeniAd]));
  const ad = (h: Hatirlatici) => eskiAdi({ ...h, title: yeniAdlar.get(h.id) ?? h.title });
  const parts = [
    ...adlanan.map((a) => soz.hatirlaticiAdlandi(eskiAdi(a), a.yeniAd)),
    ...komsulu.map((k) => soz.hatirlaticiKomsusu(k.tasindi, eskiAdi(k), k.title, k.yeniAd)),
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
export function restoredReminderMessage(r: Pick<RestoreResult, "donen" | "kalan"> & Partial<RestoreResult>, dil: Dil = "tr", subeler: SubeAdlari = new Map(), gizli = false): string[] {
  const soz = ayDegeriMetin(dil);
  const { tl } = bicim(dil);
  const [adiDonen, adiKalan] = [r.adiDonen ?? [], r.adiKalan ?? []];
  const ad = adlandir([...r.donen, ...r.kalan, ...adiDonen, ...adiKalan], subeler, dil);
  // Adı da dönenin öbür cümleleri eski adıyla
  const eskiAdlar = new Map(adiDonen.map((h) => [h.id, h.eskiAd]));
  const simdi = (h: Hatirlatici) => ad({ ...h, title: eskiAdlar.get(h.id) ?? h.title });
  return [
    ...adiDonen.map((h) => soz.hatirlaticiAdiDondu(ad(h), h.eskiAd)),
    ...r.donen.map((h) => soz.hatirlaticiGeriDondu(simdi(h), gizli ? null : tl(h.eski))),
    ...r.kalan.map((h) => soz.hatirlaticiDokunulmadi(simdi(h))),
    ...adiKalan.map((h) => soz.hatirlaticiAdinaDokunulmadi(ad(h))),
  ];
}
