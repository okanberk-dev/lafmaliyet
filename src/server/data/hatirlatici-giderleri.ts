import "server-only";

import { asc, eq } from "drizzle-orm";

import { type EslesenHatirlatici, giderTutarlari, paidFixedRatesOf } from "@/lib/cash-plan";
import { schema as s, type DB } from "@/server/db";

const h = s.reminders;
/** Eşleşmenin hatırlatıcıdan okuduğu alanlar */
export const ESLESME_ALANLARI = {
  id: h.id,
  title: h.title,
  branchId: h.branchId,
  amount: h.amount,
  repeat: h.repeat,
  dueDate: h.dueDate,
  anchorDate: h.anchorDate,
  note: h.note,
  createdAt: h.createdAt,
  lastDoneAt: h.lastDoneAt,
};

/**
 * Hatırlatıcıların sabit giderlerini bulmanın (src/lib/cash-plan.ts hatirlaticiGiderleri) kayıtları: etkin hatırlatıcıların
 * hepsi, çünkü bir gider tek hatırlatıcınındır, ve sürümleriyle sabit giderler. `yabanci`: "Tümü" dışındaki şubeler; hatırlatıcı
 * Türk lirası, kalemleri aynı adı taşısa da eşleşmez. Şubelerle sınırlı yöneticide de bütünüyle okunur: çağıran, göstereceği
 * ve yazacağı kaydı satirGorunur ile süzer
 */
export async function eslesmeKayitlari(tx: Pick<DB, "select">, yabanci: Iterable<string>, yil: number) {
  const r = s.reminders;
  const hatirlaticilar: EslesenHatirlatici[] = await tx
    .select(ESLESME_ALANLARI)
    .from(r)
    .where(eq(r.active, true))
    .orderBy(asc(r.id));
  // para-kapsamı: küçük tablo, adla eşleşir; yabancı para birimli şubenin kalemi aşağıda düşer
  // şube-ayrımı: hatirlatici.gideri
  const kalemler = await tx.select().from(s.fixedExpenses).orderBy(asc(s.fixedExpenses.id));
  const v = s.fixedExpenseVersions;
  // para-kapsamı: sabit giderin sürümleri, kalemle eşlenir
  const surumler = await tx.select({ fixedExpenseId: v.fixedExpenseId, fromMonth: v.fromMonth, period: v.period, amount: v.amount }).from(v);
  const disarida = new Set(yabanci);
  return {
    hatirlaticilar,
    giderler: kalemler
      // yönetici-kapsamı: muaf yalnız eşleşme; görünmeyen kayıt çağıranda satirGorunur ile düşer
      .filter((f) => f.branchId === null || !disarida.has(f.branchId))
      .map((f) => {
        const kendi = surumler.filter((x) => x.fixedExpenseId === f.id);
        return { ...f, surumler: kendi, tutarlar: giderTutarlari(paidFixedRatesOf(f, yil), kendi) };
      }),
  };
}
