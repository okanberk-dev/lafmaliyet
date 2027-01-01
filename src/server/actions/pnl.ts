"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { companyPnlKey, monthWriteLock, yabanciParaKapsami, zFormBranch, kapsamIcerir } from "@/lib/branches";
import { daysInMonth } from "@/lib/calc/engine";
import { dilli, hataKaydet, ikiDilde, zMetin } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { fixedCellRefusal, fixedIdOfKey } from "@/lib/fixed-expense-rules";
import { monthLabel, tl } from "@/lib/format";
import { gelirGiderKural } from "@/lib/gelir-gider-kural-metin";
import { KESIRSIZ_TUTAR, kesirAsar } from "@/lib/para";
import { YABANCI_PNL_HUCRESI, YABANCI_SABIT_HUCRESI } from "@/lib/yabanci-rapor";
import { requireAdmin, type CurrentUser } from "@/server/auth/dal";
import { currentBranchScope, formBranch } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { assertMonthOpen } from "@/server/closed-period";
import { getDb, schema as s } from "@/server/db";
import { kapsamKaydiKapisi, kapsamliKisiOf } from "@/server/kapsam-kosulu";
import { kayitParasi, paraKaydiKilidi } from "@/server/para";

import { logActivity } from "./log";
import { attempt, UserError, zAylikCiro, zHucreTutari, zMonth } from "./util";

const zKey = z.string().regex(/^(manual|fixed|stopaj|personnel|commission|stock):[\wçğıöşüÇĞİÖŞÜ:.\- ]{1,80}$/, zMetin(gelirGiderKural, (m) => m.gecersizSatir));
const zNote = z
  .string()
  .trim()
  .max(500, zMetin(gelirGiderKural, (m) => m.notUzun(500)))
  .nullable()
  .transform((v) => (v ? v : null));

const zGorulenHucre = z.object({ amount: z.number().nullable(), note: z.string().nullable() }).optional();

/**
 * Gelir-gider tablosunda bir hücreyi elle girer (amount null = hesaplanan değere dön / boşalt; not da silinir).
 * note: undefined = var olan notu koru, null ya da "" = notu sil, metin = notu yaz (hücrenin açıklaması).
 * Bitmiş (bitiş ayı geçmiş) ya da silinmiş sabit giderin satırına (`fixed:<id>`, `stopaj:<id>`) o ay kayıtlı değer yoksa
 * yeni tutar yazılmaz (fixed-expense-rules.ts; 23 Kasım 2026): kayıtlı değeri düzeltmek ve silmek serbest.
 * `gorulen`: asistanın kartı gördüğü hücreyi verir (tutar null: boştu); bu arada değiştiyse ya da ay kapandıysa yazılmaz
 * (ekran vermez).
 */
export async function setPnlCell(month: string, rowKey: string, amount: number | null, note?: string | null, gorulen?: { amount: number | null; note: string | null }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const m = zMonth.parse(month);
    const key = zKey.parse(rowKey);
    // Elle hücreler şubesizdir, işletmenindir; yalnız sabit giderin hücresi kaleminin şubesinindir (şubelerle sınırlı yönetici,
    // docs/ROLLER.md). Silinmiş kalemin hücresi de işletme geneli
    await hucreKapisi(key, me);
    // Elle hücreler (pnl_entries) şubesiz ve Türk lirasıdır: yabancı para birimli şube seçiliyken yazılmaz (P10a; o şubenin
    // Gelir-gider'i salt okunur). Ekran "hazir" olduğu için P3'ün para kapısı (paraAcikOlmali) reddetmez: kapı burada
    if (yabanciParaKapsami(await currentBranchScope(), await listBranches())) throw new UserError(YABANCI_PNL_HUCRESI);
    // Devir, personel ve POS komisyonu işletmenin toplamıdır (pnl_entries şubesiz): şube seçiliyken yazılan tutar
    // "Tümü"ye girerdi, şubede görünmezdi (docs/SUBE.md › Şube görünümünde maliyet)
    if (companyPnlKey(key) && !kapsamIcerir(await currentBranchScope(), null)) throw new UserError(dilli(gelirGiderKural, (m) => m.toplamSatiri));
    const n = note === undefined ? undefined : zNote.parse(note);
    const gordu = zGorulenHucre.parse(gorulen);
    const db = getDb();
    const fixedId = fixedIdOfKey(key);
    // Yabancı para birimli şubenin sabit giderinin hücresi (`fixed:<id>`, `stopaj:<id>`) hiçbir kapsamda yazılmaz ve
    // silinmez (P10b): elle hücre şubesiz ve Türk lirasıdır, Tuzla ya da "Tümü" seçiliyken yazılan lira o şube seçiliyken
    // şubenin para birimiyle sayılırdı (data-months.ts dataMonths, Gelir-gider'in yabancı görünümü)
    if (fixedId !== null) {
      const [sahibi] = await db.select({ branchId: s.fixedExpenses.branchId }).from(s.fixedExpenses).where(eq(s.fixedExpenses.id, fixedId)).limit(1);
      if (sahibi?.branchId && yabanciParaKapsami(sahibi.branchId, await listBranches())) throw new UserError(YABANCI_SABIT_HUCRESI);
    }
    if (fixedId !== null && amount !== null) {
      const [[item], [entry]] = await Promise.all([
        db.select({ name: s.fixedExpenses.name, endMonth: s.fixedExpenses.endMonth }).from(s.fixedExpenses).where(eq(s.fixedExpenses.id, fixedId)).limit(1),
        db
          .select({ month: s.pnlEntries.month })
          .from(s.pnlEntries)
          .where(and(eq(s.pnlEntries.month, m), eq(s.pnlEntries.rowKey, key)))
          .limit(1),
      ]);
      const refusal = fixedCellRefusal({ key, month: m, item: item ?? null, hasEntry: entry !== undefined, amount });
      if (refusal) throw new UserError(refusal);
    }
    if (amount === null) {
      await db.delete(s.pnlEntries).where(and(eq(s.pnlEntries.month, m), eq(s.pnlEntries.rowKey, key)));
    } else {
      const v = zHucreTutari.parse(amount);
      const ekle = (x: Pick<typeof db, "insert">) => x.insert(s.pnlEntries).values({ month: m, rowKey: key, amount: v, note: n ?? null });
      const ustuneYaz = { target: [s.pnlEntries.month, s.pnlEntries.rowKey], set: { amount: v, updatedAt: new Date(), ...(n !== undefined ? { note: n } : {}) } };
      if (gordu) {
        await db.transaction(async (tx) => {
          await assertMonthOpen(tx, m);
          const [simdi] = await tx.select({ amount: s.pnlEntries.amount, note: s.pnlEntries.note }).from(s.pnlEntries).where(and(eq(s.pnlEntries.month, m), eq(s.pnlEntries.rowKey, key))).for("update");
          const ayni = (simdi?.amount ?? null) === gordu.amount && (simdi?.note ?? null) === gordu.note;
          // Boş görülen hücreye bu arada başkası yazdıysa üstüne yazılmaz
          const yazilan = ayni ? await (simdi ? ekle(tx).onConflictDoUpdate(ustuneYaz) : ekle(tx).onConflictDoNothing()).returning({ month: s.pnlEntries.month }) : [];
          if (!yazilan.length) throw new UserError(dilli(gelirGiderKural, (m) => m.hucreDegisti));
        });
      } else await ekle(db).onConflictDoUpdate(ustuneYaz);
    }
    await logActivity(
      me,
      "Gelir-gider hücresi",
      `${monthLabel(m)} · ${key}: ${amount === null ? "otomatiğe döndü" : tl(amount)}${n ? ` · not: ${n}` : n === null ? " · not silindi" : ""}`,
    );
    refresh();
    return null;
  });
}

/** Şubelerle sınırlı yönetici: sabit giderin hücresi yalnız onun şubesinin kaleminde, öbür elle hücreler yalnız işletme geneli onunsa */
async function hucreKapisi(key: string, me: CurrentUser): Promise<void> {
  if (!kapsamliKisiOf(me)) return;
  const id = fixedIdOfKey(key);
  const [kalem] = id === null ? [] : await getDb().select({ branchId: s.fixedExpenses.branchId }).from(s.fixedExpenses).where(eq(s.fixedExpenses.id, id)).limit(1);
  kapsamKaydiKapisi(kalem?.branchId ?? null, me);
}

/**
 * Gelir-gider'in ay hücresinin şubesi (ciro, açık gün, ay notu; docs/SUBE.md › Yazarken hangi şube): formun gösterdiği
 * şube (`branchId`; sayfa `monthWriteBranch` ile verir), gönderim anındaki seçime değil. Şubeyi göndermeyen eski sekmede
 * seçim: "Tümü"de birden çok kasa açıkken şubelerin toplamıdır, yazılmaz (monthTotalsLocked; denetim 13 Kasım HM-02);
 * online kanalın kasa satışı yok (formBranch "sales" reddeder)
 */
async function monthCellBranch(raw: unknown): Promise<string> {
  const branchId = zFormBranch.parse(raw);
  if (!branchId) {
    const lock = monthWriteLock(await currentBranchScope(), await listBranches());
    if (lock) throw new UserError(lock);
  }
  return formBranch(branchId, "sales", { requireExplicit: true });
}

/**
 * Ayın notu (ör. "1-16 Ekim, ay bitince güncelleyin"); Satışlar ve Gelir-gider sayfası aynı alanı kullanır. Ay satırı
 * şube başınadır (anahtar ay + şube): not formun şubesinin satırına yazılır (monthCellBranch; Satışlar'daki saveMonthInfo
 * ile aynı kural). Şubesiz yazılsaydı sütunun varsayılanı Tuzla'yı ezerdi (denetim 21 Kasım #6); "Tümü"nde sessizce
 * Tuzla'ya inmesi de kalktı (24 Kasım şube kapsamı). `gorulen`: asistanın kartı gördüğü notu verir; bu arada değiştiyse ya
 * da ay kapandıysa yazılmaz (ekran vermez)
 */
export async function setMonthNote(month: string, note: string | null, branchId?: string | null, gorulen?: { note: string | null }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const m = zMonth.parse(month);
    const sube = await monthCellBranch(branchId);
    const n = z
      .string()
      .trim()
      .max(1000, zMetin(gelirGiderKural, (m) => m.notUzun(1000)))
      .nullable()
      .transform((v) => (v ? v : null))
      .parse(note);
    const gordu = z.object({ note: z.string().nullable() }).optional().parse(gorulen);
    const ekle = (x: Pick<ReturnType<typeof getDb>, "insert">) => x.insert(s.months).values({ month: m, branchId: sube, note: n });
    const ustuneYaz = { target: [s.months.month, s.months.branchId], set: { note: n, updatedAt: new Date() } };
    if (gordu) {
      await getDb().transaction(async (tx) => {
        await assertMonthOpen(tx, m);
        const [simdi] = await tx.select({ note: s.months.note }).from(s.months).where(and(eq(s.months.month, m), eq(s.months.branchId, sube))).for("update");
        const yazilan = (simdi?.note ?? null) === gordu.note ? await (simdi ? ekle(tx).onConflictDoUpdate(ustuneYaz) : ekle(tx).onConflictDoNothing()).returning({ month: s.months.month }) : [];
        if (!yazilan.length) throw new UserError(dilli(gelirGiderKural, (m) => m.ayNotuDegisti));
      });
    } else await ekle(getDb()).onConflictDoUpdate(ustuneYaz);
    await logActivity(me, "Ay notu", `${monthLabel(m)} · ${await branchName(sube)}: ${n ?? "silindi"}`);
    refresh();
    return null;
  });
}

/**
 * Ayın cirosu (KDV dahil) ya da açık gün sayısı; boş (null): kasa raporlarından (varsa). Formun şubesinin ay satırına
 * yazılır (monthCellBranch; setMonthNote gibi; okuma da şubenin satırını okur, dataset.ts). Birden çok kasa açıkken
 * "Tümü" şubelerin toplamıdır, yazılmaz (monthTotalsLocked; denetim 13 Kasım HM-02): yazılan (ya da "kasaya dön") yalnız
 * Tuzla'nın ay satırına inerdi, öteki şubenin cirosu iki kez sayılırdı. Ekran hücreyi kilitler
 */
export async function setMonthField(month: string, field: "posRevenue" | "openDays", value: number | null, branchId?: string | null) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const m = zMonth.parse(month);
    // Alan adı istemciden gelir: tür yalnız derlemede denetlenir, burada da doğrulanır (başka sütuna yazılamaz)
    const openDays = z.enum(["posRevenue", "openDays"]).parse(field) === "openDays";
    const sube = await monthCellBranch(branchId);
    // Gelir-gider P10a'dan beri yabancı para birimli şubede de açık ("hazir"; P3'ün para kapısı yok): ciro o şubenin kendi
    // ay satırına, kendi para biriminde yazılır (Satışlar'ın ay bilgisi gibi); kuruşsuz para biriminde (KES) küsurat
    // reddedilir
    const para = await kayitParasi(sube);
    const dim = daysInMonth(m);
    const v =
      value === null
        ? null
        : openDays
          ? z
              .number()
              .int()
              .min(0, zMetin(gelirGiderKural, (m) => m.acikGunNegatif))
              .max(dim, hataKaydet(ikiDilde((dil) => gelirGiderKural(dil).enFazlaGun(dim, ortakBicim(dil).monthLabel(m)))))
              .parse(Math.round(value))
          : zAylikCiro.parse(value);
    if (!openDays && v !== null && kesirAsar(v, para)) throw new UserError(KESIRSIZ_TUTAR);
    const cell = openDays ? { openDays: v } : { posRevenue: v };
    const yaz = (x: Pick<ReturnType<typeof getDb>, "insert">) =>
      x
        .insert(s.months)
        .values({ month: m, branchId: sube, ...cell })
        .onConflictDoUpdate({ target: [s.months.month, s.months.branchId], set: { ...cell, updatedAt: new Date() } });
    // Elle yazılan ciro şubenin para kaydıdır: şube satırı kilitli, para birimi yazılan tutarınki (K-05). Açık gün ve
    // silinen ciro tutar yazmaz, bugünkü gibi
    if (!openDays && v !== null) {
      await getDb().transaction(async (tx) => {
        await paraKaydiKilidi(tx, para.birim, sube);
        await yaz(tx);
      });
    } else await yaz(getDb());
    await logActivity(me, openDays ? "Açık gün" : "Aylık ciro", `${monthLabel(m)} · ${await branchName(sube)}: ${v === null ? "boş (kasa raporu varsa oradan)" : openDays ? `${v} gün` : para.tl(v)}`);
    refresh();
    return null;
  });
}

/** İşlem geçmişinde şubenin adı */
async function branchName(id: string): Promise<string> {
  return (await listBranches()).find((b) => b.id === id)?.name ?? id;
}
