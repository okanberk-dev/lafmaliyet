import type { PosCompanyCardExpense } from "./day";
import type { Dil } from "@/lib/dil";
import { zMetin } from "@/lib/dil/hata";
import { giderHata } from "@/lib/giderler-hata-metin";
import { asilposKasaMetin } from "./kasa-metin";

/**
 * AsilPOS'ta şirket kartıyla girilen harcamalar → Aylık harcamalar (AsilPOS 0.35.0, 6 Aralık 2026; sahibin isteği
 * "harcamaya kredi kartı da ekle, kasadaki şirket kartı yaz"). Saf kısım: gövdenin `companyCardExpenses`'ıyla şubenin
 * kayıtlarının planı. Yazımı src/server/asilpos/card-expenses.ts yapar; testleri tests/asilpos-sirket-karti.test.ts.
 *
 * - Kart harcaması kasadan çıkmaz: Kasadan çıkanlar'a (cash_outs) hiç girmez, kasa raporunun nakdine, "Gün içinde
 *   çıkan"a ve fişsiz çıkışa dokunmaz. Gider olarak Aylık harcamalar'a "Kart" ödemesiyle yazılır
 *   (`expense_entries.asilpos_id` = hareketin kimliği, benzersiz).
 * - Aynı gün yeniden gönderilince aynı kimlikli kayıt güncellenir (yalnız tutar ve gün kasanındır; kategori, açıklama,
 *   ödeme şekli ve not panelde düzeltilir, ezilmez).
 * - Listeyi taşıyan gövdede olmayan, o günün AsilPOS kart kaydı kaldırılır. Alan gelmezse (kart harcaması yok ya da eski
 *   AsilPOS) kayıtlara dokunulmaz.
 */

/** Notu: ödeme yolu ve kaynağı listede görünsün ("Şirket kartı · AsilPOS · 7 Aralık Pazartesi") */
export const ASILPOS_CARD_NOTE = "Şirket kartı · AsilPOS";

/** Kaydın ödeme şekli (Aylık harcamalar'da "Kart") */
export const ASILPOS_CARD_PAYMENT = "kart" as const;

/** Panelde AsilPOS kart kaydının kilitli alanlarının iletisi */
export const ASILPOS_CARD_TEXT = {
  edit: zMetin(giderHata, (m) => m.sirketKartiDuzeltme),
  delete: zMetin(giderHata, (m) => m.sirketKartiSilme),
} as const;

/** Şubenin, planın gördüğü kaydı */
export interface AsilposCardRow {
  id: number;
  asilposId: string;
  date: string;
  amount: number;
}

export interface AsilposCardPlan {
  /** Yeni kayıt olacak harcamalar (gövdedeki sırayla) */
  insert: PosCompanyCardExpense[];
  /** Kimliği bilinen kaydın tutarı ya da günü değişti */
  update: { rowId: number; move: PosCompanyCardExpense }[];
  /** Günün, gövdede olmayan AsilPOS kart kayıtları */
  remove: number[];
}

const sameAmount = (a: number, b: number) => Math.round(a * 100) === Math.round(b * 100);

/**
 * `rows`: şubenin o günkü AsilPOS kart kayıtları ve (olmaması gereken) başka güne düşmüş aynı kimlikli kayıtları. Başka
 * güne düşmüş kayıt bu güne döner (güncellenir), silinmez
 */
export function planAsilposCardExpenses(date: string, moves: readonly PosCompanyCardExpense[], rows: readonly AsilposCardRow[]): AsilposCardPlan {
  const byId = new Map(rows.map((r) => [r.asilposId, r]));
  const ids = new Set(moves.map((m) => m.id));
  const plan: AsilposCardPlan = { insert: [], update: [], remove: [] };
  for (const m of moves) {
    const row = byId.get(m.id);
    if (!row) plan.insert.push(m);
    else if (!sameAmount(row.amount, m.amount) || row.date !== date) plan.update.push({ rowId: row.id, move: m });
  }
  for (const r of rows) if (r.date === date && !ids.has(r.asilposId)) plan.remove.push(r.id);
  return plan;
}

/**
 * Yazımın kategori kararı (#420 incelemesinin kalanları, 7 Aralık 2026). Mevcut kalıplarla:
 * - Kategorisiz ya da panelde olmayan kategori: yazılmaz (`expense_entries.category_id` zorunlu; kasa hareketinde de
 *   kategorisiz harcama gider yazılmaz, kategoriyi yönetici seçer). Panelde bilinen sabit bir "varsayılan" kategori yok
 *   (adları yönetici değiştirir); tahminle yanlış kategoriye yazmak Gelir-gider'in kalemlerini bozardı. Yazılamayan
 *   harcama sessiz kalmaz: işlem geçmişine, gün görünümüne ve gün sonu e-postasına "yazılamadı" diye düşer.
 * - Pasif kategori: yazılır ama işaretlenir. Kartla ödenmiş para gider sayılmalı (atlamak gideri eksik gösterirdi);
 *   kategorilerde üst kategori yok (düşülecek "aktif üst" olmaz); pasif kategori "yeni harcamada listelenmez, geçmiş
 *   korunur" kuralıyla kayıtlarını tutar ve düzenlemede kategori değişmedikçe kalır. Kasa yalnız etkin kategorileri
 *   önerir: pasif gelmesi, kasanın listeyi aldıktan sonra kategorinin pasif yapıldığı demektir. İşaret: Aylık
 *   harcamalar'da "Pasif kategori" rozeti, gün görünümünde ve e-postada satırın notu, işlem geçmişinde sayısı.
 */
export type CardCategoryDecision = "yaz" | "pasif" | "kategorisiz" | "kategori-yok";

export function cardCategoryDecision(categoryId: number | null, categories: ReadonlyMap<number, { active: boolean }>): CardCategoryDecision {
  if (categoryId === null) return "kategorisiz";
  const c = categories.get(categoryId);
  if (!c) return "kategori-yok";
  return c.active ? "yaz" : "pasif";
}

/** Aynı harcamanın elle de girilmiş olabileceği kayıtlar için gereken alanlar */
export interface CardTwinEntry {
  id: number;
  date: string;
  /** null: işletme geneli */
  branchId: string | null;
  amount: number;
  categoryId: number;
  /** AsilPOS şirket kartı kaydı ise kimliği */
  asilposId: string | null;
  /** Kasadan çıkan satırın yazdığı kayıt (nakit; elle girilmiş sayılmaz) */
  cashOutId: number | null;
}

/**
 * Olası çift kayıt (#420 incelemesi): AsilPOS'un şirket kartı kaydıyla aynı gün, aynı tutarda (kuruşta) ve aynı
 * kategoride elle girilmiş kayıt (kasadan gelmeyen, AsilPOS kimliği olmayan; şubesi kartınki ya da işletme geneli). İkisi
 * de işaretlenir; hiçbiri silinmez ya da birleştirilmez (hangisinin fazla olduğuna yönetici karar verir). Eşleme yalnız
 * işarettir: aynı gün aynı tutarda gerçekten iki harcama da olabilir
 */
export function cardTwinIds(entries: readonly CardTwinEntry[]): Set<number> {
  const key = (e: CardTwinEntry) => `${e.date}|${Math.round(e.amount * 100)}|${e.categoryId}`;
  const manual = new Map<string, CardTwinEntry[]>();
  for (const e of entries) {
    if (e.asilposId !== null || e.cashOutId !== null) continue;
    const k = key(e);
    manual.set(k, [...(manual.get(k) ?? []), e]);
  }
  const out = new Set<number>();
  for (const e of entries) {
    if (e.asilposId === null) continue;
    // yönetici-kapsamı: isletme şubesiz elle girilen harcama kasanınkiyle eşlenir; okuma çağıranın kapsamıyla
    const twins = (manual.get(key(e)) ?? []).filter((m) => m.branchId === null || m.branchId === e.branchId);
    if (!twins.length) continue;
    out.add(e.id);
    for (const m of twins) out.add(m.id);
  }
  return out;
}

/** Gün görünümündeki ve gün sonu e-postasındaki satırın durumu */
export type CardLineState = "yazildi" | "kategorisiz" | "kategori-yok" | "baska-sube" | "yazilmadi";

export interface CardExpenseLine {
  /** Hareketin kimliği */
  id: string;
  amount: number;
  description: string;
  /** Kategorinin adı (yazılmışsa kaydınki, panelde düzeltilen); bilinmiyorsa null */
  category: string | null;
  state: CardLineState;
  /** Yazıldı ama kategori pasif */
  passive: boolean;
  /** Aynı gün, aynı tutar ve kategoride elle girilmiş kayıt var (cardTwinIds) */
  twin: boolean;
}

/** Kaydın, satırın gördüğü alanları */
export interface CardLineEntry {
  id: number;
  asilposId: string;
  amount: number;
  description: string | null;
  categoryId: number;
}

/**
 * Günün şirket kartı satırları: gövdenin listesi (`moves`, saklı; yoksa undefined) ve şubenin o günkü AsilPOS kart
 * kayıtları birlikte. Listedeki her harcama bir satır (yazılmışsa kaydın tutarı, açıklaması ve kategorisiyle); listede
 * olmayan kayıt (alanı taşımayan gövdeden önce yazılmış, ya da bu sütundan önceki gün) de satır olur: Aylık harcamalar'da
 * duran her kart kaydı görünür. `foreign`: kimliği başka şubenin kaydında olanlar
 */
export function cardExpenseLines(
  moves: readonly PosCompanyCardExpense[] | undefined,
  entries: readonly CardLineEntry[],
  categories: ReadonlyMap<number, { name: string; active: boolean }>,
  twins: ReadonlySet<number>,
  foreign: ReadonlySet<string> = new Set(),
): CardExpenseLine[] {
  const byId = new Map(entries.map((e) => [e.asilposId, e]));
  const fromEntry = (e: CardLineEntry, fallback = ""): CardExpenseLine => ({
    id: e.asilposId,
    amount: e.amount,
    description: e.description ?? fallback,
    category: categories.get(e.categoryId)?.name ?? null,
    state: "yazildi",
    passive: categories.get(e.categoryId)?.active === false,
    twin: twins.has(e.id),
  });
  const out: CardExpenseLine[] = [];
  const seen = new Set<string>();
  for (const m of moves ?? []) {
    seen.add(m.id);
    const e = byId.get(m.id);
    if (e) {
      out.push(fromEntry(e, m.description));
      continue;
    }
    const decision = cardCategoryDecision(m.categoryId, categories);
    const state: CardLineState = foreign.has(m.id) ? "baska-sube" : decision === "kategorisiz" || decision === "kategori-yok" ? decision : "yazilmadi";
    out.push({ id: m.id, amount: m.amount, description: m.description, category: m.categoryId !== null ? (categories.get(m.categoryId)?.name ?? null) : null, state, passive: false, twin: false });
  }
  for (const e of [...entries].sort((a, b) => a.id - b.id)) if (!seen.has(e.asilposId)) out.push(fromEntry(e));
  return out;
}

/** Satırın durum metni (gün görünümü ve e-posta aynı metni yazar) */
export function cardLineStateText(l: CardExpenseLine, dil: Dil = "tr"): string {
  const soz = asilposKasaMetin(dil);
  switch (l.state) {
    case "yazildi":
      return [
        soz.cardExpenses.aylikHarcamalar,
        l.passive ? soz.cardExpenses.kategoriPasifDuzeltin : null,
        l.twin ? soz.cardExpenses.ayniGunAyniTutarda : null,
      ]
        .filter(Boolean)
        .join(" · ");
    case "kategorisiz":
      return soz.cardExpenses.yazilamadiKategorisiz;
    case "kategori-yok":
      return soz.cardExpenses.yazilamadiKategorisiPaneldeYok;
    case "baska-sube":
      return soz.cardExpenses.yazilmadiKimligiBaskaSubenin;
    case "yazilmadi":
      return soz.cardExpenses.aylikHarcamalarYazilmadi;
  }
}

/** Aylık harcamalar'a yazılmamış şirket kartı harcamasının nedeni */
export type UnwrittenCardReason = "kategorisiz" | "kategori-yok" | "yazilmadi";

/** Aylık harcamalar'ın uyarısındaki satır */
export interface UnwrittenCardExpense {
  date: string;
  branchId: string;
  /** Hareketin kimliği */
  id: string;
  amount: number;
  description: string;
  reason: UnwrittenCardReason;
}

/**
 * Ayın Aylık harcamalar'a yazılmamış şirket kartı harcamaları (kategorisiz kart harcaması uyarısı, 14 Aralık 2026).
 * Kategorisiz ya da panelde olmayan kategorideki harcama yazılamaz (cardCategoryDecision) ve yalnız gün görünümünde, gün
 * sonu e-postasında ve işlem geçmişinde görünüyordu: ayın harcamaları tam görünürken kartla ödenen para Gelir-gider'de
 * eksikti. Bu liste Aylık harcamalar'da uyarı olur; hiçbir toplamı değiştirmez.
 *
 * `days`: sayılan AsilPOS günlerinin saklı listeleri (`pos_day_reports.company_card_expenses`; süzgeç yükleyicide).
 * `writtenIds`: herhangi bir şubede kaydı olan kimlikler (başka şubeye yazılmış harcama işletmenin giderinde sayılır,
 * eksik değildir). Kategorisi bugün panelde olan ama yazılmamış harcama "yazilmadi" (kategori gönderimden sonra eklendi):
 * gün yeniden gönderilince yazılır. Sıra: gün, şube, listedeki sıra
 */
export function unwrittenCardExpenses(
  days: readonly { date: string; branchId: string; moves: readonly PosCompanyCardExpense[] }[],
  writtenIds: ReadonlySet<string>,
  categories: ReadonlyMap<number, { active: boolean }>,
): UnwrittenCardExpense[] {
  const out: UnwrittenCardExpense[] = [];
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date) || a.branchId.localeCompare(b.branchId));
  for (const d of sorted) {
    for (const m of d.moves) {
      if (writtenIds.has(m.id)) continue;
      const decision = cardCategoryDecision(m.categoryId, categories);
      const reason: UnwrittenCardReason = decision === "kategorisiz" || decision === "kategori-yok" ? decision : "yazilmadi";
      out.push({ date: d.date, branchId: d.branchId, id: m.id, amount: m.amount, description: m.description, reason });
    }
  }
  return out;
}

/** Uyarı satırının neden metni */
export function unwrittenCardReasonText(reason: UnwrittenCardReason, dil: Dil = "tr"): string {
  const m = asilposKasaMetin(dil).kartHarcamasi;
  switch (reason) {
    case "kategorisiz":
      return m.kategorisiz;
    case "kategori-yok":
      return m.kategorisiPaneldeYok;
    case "yazilmadi":
      return m.gunYenidenGonderilince;
  }
}
