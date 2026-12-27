import "server-only";

import { eq } from "drizzle-orm";
import { z } from "zod";

import { dilli, zMetin } from "@/lib/dil/hata";
import { kasaHata } from "@/lib/kasa-hata-metin";
import { CASH_OUT_REQUEST_TEXT } from "@/lib/cash-out-requests";
import { cashOutWritesExpense, isInvoiceDoc, staffCategory, staffExpenseLocked, staffToExpenses, type CashOutSnapshot } from "@/lib/cash-outs";
import { ASILPOS_CASH_OUT_TEXT, asilposCashOutChange } from "@/lib/asilpos/cash-moves";
import { expenseDateFor } from "@/lib/photo-read/receipt";
import { linkedUntil, RELEASED_DAYS } from "@/lib/photo-rules";
import type { Role } from "@/lib/constants";
import { longDateTR, todayTR } from "@/lib/reminders";
import { can, linksAnyPhoto, realRoleOf } from "@/lib/roles";
import { zAmount, zDate, zOptText } from "@/server/actions/util";
import { currentTillBranch } from "@/server/branch-scope";
import { loadPendingCashOutInvoices } from "@/server/data/cash-out-invoices";
import { asilposAwaitingCategoryIds } from "@/server/data/cash-outs";
import { schema as s, type DB } from "@/server/db";
import { kayitParasi, paraKaydiKilidi } from "@/server/para";
import { assertNotHeld, supersede } from "@/server/staff-requests/core";
import { getPhoto, keepPhoto, releasePhoto } from "@/server/storage/photos";
import { UserError } from "@/server/user-error";

/*
 * Kasadan çıkanın yazım yolu (docs/KASA-RAPORU.md › Gün içinde kasadan çıkanlar): satırın kaydı (yeni, düzeltme, geri
 * alma) ve bağlı harcama kaydı, fiş fotoğrafının bağı, silme. Personelin ve yöneticinin doğrudan eylemleri
 * (src/server/actions/cash-outs.ts) ve yöneticinin onayladığı istekler (src/server/cash-outs/requests.ts) aynı
 * işlevlerden geçer. Sunucu eylemi değil: oturum, rol ve personelin kapısı (guard.ts staffCashOutGate) çağıranda.
 * İşlemi parametre alır (tests/kasa-istek-db.test.ts doğrudan çalıştırır).
 */

/** Açık bir işlem */
export type CashOutTx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Yazan hesap (CurrentUser'ın gereken alanları) */
export interface CashOutActor {
  id: number;
  name: string;
  role: "admin" | "staff";
  /**
   * Gerçek rol (src/lib/roles.ts › asActor): müdür "admin" düzeyinde yazar ama bütün kategorileri seçemez, başkasının
   * fotoğrafını bağlayamaz. Elle kurulan kişide (AsilPOS, fatura eşleme) yok: düzeyin kendisi sayılır
   */
  realRole?: Role;
}

export type CashOutRow = typeof s.cashOuts.$inferSelect;

export const cashOutSchema = z.object({
  id: z.number().int().positive().nullable(),
  date: zDate,
  kind: z.enum(["harcama", "teslim"]),
  amount: zAmount.refine((v) => v > 0, "Tutar girin"),
  store: zOptText(60),
  description: zOptText(200),
  receiptDate: zDate.nullable(),
  receiptNo: zOptText(40),
  vat: zAmount.nullable(),
  docType: z.enum(["fis", "e_arsiv", "fatura", "yok"]),
  categoryId: z.number().int().positive().nullable(),
  /** Yöneticinin "Aylık harcamalar'a da yaz" anahtarı (personel için sunucu karar verir) */
  toExpenses: z.boolean(),
  photoId: z.number().int().positive().nullable(),
  /** Harcama kaydının notu, açıklaması ve ödeme şekli (yalnız geri almada: silinmeden önceki gibi) */
  expenseNote: zOptText(500).optional(),
  expenseDescription: zOptText(200).optional(),
  expensePaymentMethod: z.enum(["nakit", "kart", "havale", "diger"]).nullish(),
});

export type CashOutInput = z.input<typeof cashOutSchema>;
export type CashOutData = z.output<typeof cashOutSchema>;

const PHOTO_GONE = zMetin(kasaHata, (m) => m.fotografBulunamadiYaDaSuresi);
/** Personel ve müdür personelin kategorileri dışına (maaş, kira, reklam) yazamaz */
const CATEGORY_ADMIN_ONLY =zMetin(kasaHata, (m) => m.buKategoriyeYalnizYoneticiYazabilir);
const EXPENSE_LOCKED_EDIT = zMetin(kasaHata, (m) => m.buSatirYoneticininHarcamaKaydina);

/**
 * Geri al: satır silinince fotoğrafı bırakılır (7 gün). Personel başkasının yüklediği fotoğrafı yalnız az önce
 * bırakılmışsa (geri alma penceresinde) yeniden bağlar.
 */
const UNDO_WINDOW_MS = 15 * 60_000;
const justReleased = (expiresAt: Date | null) => expiresAt !== null && expiresAt.getTime() > Date.now() + RELEASED_DAYS * 86_400_000 - UNDO_WINDOW_MS;

/** Satırı kilitleyerek okur (FOR UPDATE); yoksa null */
export async function lockCashOut(tx: CashOutTx, id: number): Promise<CashOutRow | null> {
  const [row] = await tx.select().from(s.cashOuts).where(eq(s.cashOuts.id, id)).for("update").limit(1);
  return row ?? null;
}

/**
 * Bütün kategorileri (maaş, kira, reklam) yazar mı: düzey "admin" ve gerçek rol `kategori.tum` (yönetici evet, "admin"
 * düzeyindeki müdür hayır). Elle kurulan kişi (AsilPOS, fatura eşleme) yöneticidir
 */
// yönetici-kapsamı: sube yazım düzeyi; kaydın şubesi eylemde ve çekirdekte denetlenir
const writesAllCategories = (me: CashOutActor) => me.role === "admin" && can(realRoleOf(me), "kategori.tum");

/** Satırın bağlı harcama kaydı yöneticinin kategorisinde mi (personelin seçemediği; maaş, avans, kapatılmış kategori) */
export async function adminCategoryOf(tx: CashOutTx | DB, cashOutId: number): Promise<boolean> {
  const [cur] = await tx
    .select({ section: s.expenseCategories.section, panelGroup: s.expenseCategories.panelGroup, active: s.expenseCategories.active })
    .from(s.expenseEntries)
    .innerJoin(s.expenseCategories, eq(s.expenseCategories.id, s.expenseEntries.categoryId))
    .where(eq(s.expenseEntries.cashOutId, cashOutId))
    .limit(1);
  return staffExpenseLocked(cur);
}

/**
 * Müdür ("admin" düzeyinde yazar ama bütün kategorileri yazamaz) yöneticinin kategorisindeki satıra dokunamaz: silmesi
 * ve personelin o satır için isteğine karar (onay da ret de) yöneticinin (docs/ROLLER.md › Kararlar); düzeltmesini
 * writeCashOut reddeder. Yönetici ve personel buradan geçer (personelin kuralı guard.ts: istek). İşlemin içinde, satır
 * kilitlendikten sonra
 */
export async function assertOwnerRowOpen(tx: CashOutTx, me: CashOutActor, cashOutId: number, text: string = CASH_OUT_REQUEST_TEXT.ownerRow): Promise<void> {
  // yönetici-kapsamı: sube yazım düzeyi; kaydın şubesi eylemde ve çekirdekte denetlenir
  if (me.role === "admin" && !writesAllCategories(me) && (await adminCategoryOf(tx, cashOutId))) throw new UserError(text);
}

export interface WriteCashOutOptions {
  /**
   * Satırın şubesi. Verilmezse panelde seçili şubeye iner (`currentTillBranch`). Personelin isteği
   * onaylanırken ve "geri al"da çağıran bunu AÇIKÇA geçer: yoksa yöneticinin o anki seçimi yazılır ve
   * Marina'nın satırı Tuzla'ya kayar (docs/SUBE.md).
   */
  branchId?: string | null;
  /** Silinen satırın geri alınması: harcama kaydı silinmeden önceki gibi, satır eski numarasıyla */
  restore?: boolean;
  restoreId?: number;
  /** Satırı açan kişi (yöneticinin onayladığı ekleme isteğinde isteyen personel); verilmezse yazan hesap */
  author?: { id: number | null; name: string };
  /** Fiş fotoğrafını tutan istek (onayda o isteğin fişi bağlanabilir; başka bir bekleyen isteğinki hiçbir zaman) */
  heldBy?: number;
  /** İşlemin içinde kilitlenmiş satır (düzeltmede; verilmezse burada kilitlenir) */
  prev?: CashOutRow | null;
  /**
   * AsilPOS'un kasa hareketinin eşitlemesi (src/server/asilpos/cash-moves.ts; başka çağıran vermez): AsilPOS satırının
   * kilidi bu yazıma uygulanmaz; yeni satıra hareketin kimliği ve anı yazılır
   */
  asilpos?: { id: string; at: Date };
}

/**
 * Satırı yazar (yeni ya da düzeltme) ve bağlı harcama kaydını kurar, günceller ya da siler; fiş fotoğrafını bağlar
 * (satırın gününden 400 gün) ya da değiştiyse eskisini bırakır. İşlemin içinde. Personelin kuralları yazana göre:
 * kategori yalnız personelin kategorilerinden (satırın şimdiki kategorisi kalabilir), yöneticinin kategorisindeki kaydı
 * kaldıramaz ve taşıyamaz, fotoğraf kendisinin. Yönetici (doğrudan ya da bir isteği onaylarken) serbest. Müdür "admin"
 * düzeyinde yazar ama kategoride personelin kuralına bağlı, doğrudan da bir isteği onaylarken de, ve yöneticinin
 * kategorisindeki satırı hiç düzeltemez (docs/ROLLER.md › Kararlar); geri almada silinen kaydın kategorisi geri gelir.
 */
export async function writeCashOut(tx: CashOutTx, me: CashOutActor, d: CashOutData, o: WriteCashOutOptions = {}): Promise<{ id: number; expenseId: number | null; updated: boolean }> {
  // yönetici-kapsamı: sube yazım düzeyi; kaydın şubesi eylemde ve çekirdekte denetlenir
  const admin = me.role === "admin";
  // Bütün kategoriler (maaş, kira, reklam) gerçek role bakar: yönetici evet, "admin" düzeyindeki müdür hayır
  const allCategories = writesAllCategories(me);
  const harcama = d.kind === "harcama";
  const prev = o.prev !== undefined ? o.prev : d.id ? await lockCashOut(tx, d.id) : null;
  if (d.id && !prev) throw new UserError(dilli(kasaHata, (m) => m.satirBulunamadiSilinmisOlabilir));
  // AsilPOS satırı (Faz 3): tutar, tür ve gün AsilPOS'undur; yönetici de değiştiremez (yeniden gönderim geri yazardı)
  const asilposLock = prev && !o.asilpos ? asilposCashOutChange(prev, d) : null;
  if (asilposLock) throw new UserError(asilposLock);
  const [existing] = prev ? await tx.select().from(s.expenseEntries).where(eq(s.expenseEntries.cashOutId, prev.id)).limit(1) : [];
  const mode = o.restore ? "restore" : prev ? "edit" : "new";
  // Personel faturalı satırı fişe düzeltiyor: satır hâlâ faturasını bekliyorsa kayıt açılır (faturası geldiyse ya da
  // yönetici kapattıysa açılmaz: iki kez sayılırdı). Bakış yazımdan önce, satırın kayıtlı hâliyle
  const leavesInvoice = !admin && mode === "edit" && prev !== null && !existing && isInvoiceDoc(prev.docType) && staffToExpenses(d.kind, d.docType);
  const awaitingInvoice = leavesInvoice ? (await loadPendingCashOutInvoices(tx, { ids: [prev.id] })).length > 0 : undefined;
  // Kategorisini bekleyen AsilPOS harcaması (Faz 3; inceleme LM-3): AsilPOS'un kategorisiz yazdığı harcamada personel
  // kategori seçince kayıt açılır. Kaydı yöneticinin kaldırdığı AsilPOS satırı ve sahiplenilen elle satır beklemez
  const asilposAwaiting =
    !admin && mode === "edit" && prev?.asilposId && !existing && d.kind === "harcama"
      ? (await asilposAwaitingCategoryIds(tx, [{ ...prev, hasExpense: false }])).has(prev.id)
      : false;
  const toExpenses = cashOutWritesExpense({
    admin,
    mode,
    kind: d.kind,
    docType: d.docType,
    requested: d.toExpenses,
    hasExpense: Boolean(existing),
    prevDocType: prev?.docType ?? null,
    awaitingInvoice,
    asilposAwaitingCategory: asilposAwaiting,
  });

  // Yöneticinin kategorisindeki kayıt (maaş, kira; gerçek role göre). Personel tutarı düzeltir, kaydı kaldıramaz
  // (teslime çevirerek) ve taşıyamaz. Müdür ("admin" düzeyinde) satıra hiç dokunmaz: tutarı, metni, türü ve kategorisi
  // yöneticinin, doğrudan da bir isteği onaylarken de (docs/ROLLER.md › Kararlar)
  if (!allCategories && existing && (admin || !toExpenses || d.categoryId !== existing.categoryId)) {
    const [cur] = await tx.select().from(s.expenseCategories).where(eq(s.expenseCategories.id, existing.categoryId)).limit(1);
    if (staffExpenseLocked(cur)) throw new UserError(admin ? CASH_OUT_REQUEST_TEXT.ownerRow : EXPENSE_LOCKED_EDIT);
  }

  // Kategori: personel yalnız alım kategorilerinden (satırın şimdiki kategorisi kalabilir). Geri almada silinen
  // kaydın kategorisi sonradan kapatılmış olsa da geri gelir (kayıt onu taşıyordu)
  if (toExpenses) {
    if (!d.categoryId) throw new UserError(dilli(kasaHata, (m) => m.kategoriSecin));
    const [cat] = await tx.select().from(s.expenseCategories).where(eq(s.expenseCategories.id, d.categoryId)).limit(1);
    const unchanged = existing?.categoryId === d.categoryId;
    if (!cat || (!cat.active && !unchanged && !o.restore)) throw new UserError(dilli(kasaHata, (m) => m.kategoriBulunamadiSayfayiYenileyin));
    if ((!admin || (!allCategories && !o.restore)) && !staffCategory(cat) && !unchanged) throw new UserError(CATEGORY_ADMIN_ONLY);
  }

  if (d.photoId && d.photoId !== prev?.photoId) {
    const p = await getPhoto(d.photoId, tx);
    const expired = !p || (p.expiresAt !== null && p.expiresAt.getTime() <= Date.now());
    // Başkasının fotoğrafı: yalnız yönetici; müdür onayladığı isteğin fişini (heldBy) bağlar (src/lib/roles.ts › linksAnyPhoto)
    // yönetici-kapsamı: sube yazım düzeyi; kaydın şubesi eylemde ve çekirdekte denetlenir
    const foreign = !linksAnyPhoto(me, o.heldBy !== undefined) && p?.createdBy !== me.id && !(o.restore && justReleased(p?.expiresAt ?? null));
    if (expired || p.kind !== "fis" || p.linkedAt !== null || foreign) throw new UserError(PHOTO_GONE);
    // Onay bekleyen bir isteğin tuttuğu fotoğraf (geç kasa raporu, kasadan çıkan isteği) satıra bağlanmaz; onaylanan
    // isteğin kendi fişi (heldBy) bağlanır
    await assertNotHeld(tx, d.photoId, o.heldBy);
  }

  const values = {
    date: d.date,
    kind: d.kind,
    amount: d.amount,
    store: d.store,
    description: d.description,
    receiptDate: harcama ? d.receiptDate : null,
    receiptNo: harcama ? d.receiptNo : null,
    vat: harcama ? d.vat : null,
    docType: harcama ? d.docType : ("yok" as const),
    photoId: d.photoId,
    // AsilPOS'un eşitlemesi: hareketin kimliği ve anı (satırın saati hareketinki)
    ...(o.asilpos ? { asilposId: o.asilpos.id, createdAt: o.asilpos.at } : {}),
  };
  const author = o.author ?? { id: me.id, name: me.name };
  // Yeni satır şubenin para kaydıdır: şube satırı kilitli, para birimi tutarınki (K-05; kaydın şubesinin biçimi,
  // kayitParasi). Şube aşağıdaki yazımınkiyle aynı. AsilPOS'un satırı kasa gününden gelir: şubenin para kaydı (gün) zaten var
  const yeniSube = prev || o.asilpos ? null : (o.branchId ?? (await currentTillBranch()));
  if (yeniSube) await paraKaydiKilidi(tx, (await kayitParasi(yeniSube)).birim, yeniSube);
  const [row] = prev
    ? await tx
        .update(s.cashOuts)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(s.cashOuts.id, prev.id))
        .returning()
    : await tx
        .insert(s.cashOuts)
        // Kasanın şubesi (kasa raporuyla aynı; docs/SUBE.md): seçili şube, "Tümü"nde Tuzla
        .values({ ...values, ...(o.restoreId ? { id: o.restoreId } : {}), branchId: o.branchId ?? (await currentTillBranch()), createdBy: author.id, createdByName: author.name })
        .returning();

  // Harcama kaydı: tarih fişin tarihi (kasanın gününden en çok 3 gün önceyse), nakit, "Kasadan · 21 Ekim Salı"
  let expenseId: number | null = null;
  if (toExpenses) {
    // Satırdan gelenler (tutar ve tarih yalnız buradan düzeltilir)
    const entry = {
      date: expenseDateFor(d.date, values.receiptDate),
      categoryId: d.categoryId!,
      amount: d.amount,
      photoId: d.photoId,
      vat: values.vat,
      cashOutId: row.id,
    };
    const description = [d.store, d.description].filter(Boolean).join(" · ").slice(0, 200) || null;
    if (existing) {
      // Yöneticinin Aylık harcamalar'da yazdığı açıklama, ödeme şekli ve not kalır; açıklama yalnız yer ya da ne
      // alındığı değişince satırdan yeniden yazılır
      const renamed = prev!.store !== d.store || prev!.description !== d.description;
      await tx
        .update(s.expenseEntries)
        .set({ ...entry, ...(renamed ? { description } : {}), updatedAt: new Date() })
        .where(eq(s.expenseEntries.id, existing.id));
      expenseId = existing.id;
    } else {
      // Geri almada silinen kaydın açıklaması, ödeme şekli ve notu olduğu gibi
      const restored = o.restore ? d : null;
      const [e] = await tx
        .insert(s.expenseEntries)
        .values({
          ...entry,
          description: restored?.expenseDescription !== undefined ? restored.expenseDescription : description,
          paymentMethod: restored?.expensePaymentMethod !== undefined ? restored.expensePaymentMethod : "nakit",
          note: restored?.expenseNote !== undefined ? restored.expenseNote : `Kasadan · ${longDateTR(d.date)}`,
          // Kasadan çıkan para o kasanın şubesinin gideri
          branchId: row.branchId,
          createdBy: me.name,
        })
        .returning({ id: s.expenseEntries.id });
      expenseId = e.id;
    }
  } else if (existing) {
    await tx.delete(s.expenseEntries).where(eq(s.expenseEntries.id, existing.id));
  }

  if (d.photoId) await keepPhoto(d.photoId, linkedUntil("fis", d.date, todayTR()), tx);
  if (prev?.photoId && prev.photoId !== d.photoId) await releasePhoto(prev.photoId, RELEASED_DAYS, tx);
  return { id: row.id, expenseId, updated: Boolean(prev) };
}

/**
 * Satırı siler (bağlı harcama kaydıyla, işlemin içinde); fotoğraf 7 gün daha saklanır. Satırın bekleyen istekleri
 * kapanır ("Satır silindi"; silmeyi onaylanan istek `exceptRequestId` hariç). Silinenin kopyası döner ("Geri al" ve
 * işlem geçmişi). Satır kilitli okunmuş olmalı (`row`). AsilPOS satırı silinmez (gün yeniden gönderilince geri gelirdi);
 * yalnız AsilPOS'un eşitlemesi (`asilpos`) gövdeden kalkan hareketin satırını siler.
 */
export async function removeCashOut(tx: CashOutTx, row: CashOutRow, o: { exceptRequestId?: number; asilpos?: boolean } = {}): Promise<CashOutSnapshot> {
  if (row.asilposId && !o.asilpos) throw new UserError(ASILPOS_CASH_OUT_TEXT.delete);
  const [entry] = await tx.delete(s.expenseEntries).where(eq(s.expenseEntries.cashOutId, row.id)).returning();
  await tx.delete(s.cashOuts).where(eq(s.cashOuts.id, row.id));
  if (row.photoId) await releasePhoto(row.photoId, RELEASED_DAYS, tx);
  await supersede(tx, { kinds: ["kasa-cikan"], subject: `cikan:${row.id}`, exceptId: o.exceptRequestId }, "Satır silindi");
  return {
    date: row.date,
    kind: row.kind,
    amount: row.amount,
    store: row.store,
    description: row.description,
    receiptDate: row.receiptDate,
    receiptNo: row.receiptNo,
    vat: row.vat,
    docType: row.docType,
    photoId: row.photoId,
    // Geri alınca satır kendi şubesine dönsün: "Tümü"den ya da başka şubeden geri alma onu kaydırmasın
    branchId: row.branchId,
    expense: entry ? { categoryId: entry.categoryId, note: entry.note, description: entry.description, paymentMethod: entry.paymentMethod } : null,
  };
}

/**
 * Fotoğrafsız alışveriş satırına fiş fotoğrafı ekler (onaysız; yalnız kanıt): fotoğraf ve gerekirse belge türü "fiş"
 * yazılır, bağlı harcama kaydında fotoğraf yoksa ona da. Tutar, tür ve kategori değişmez. Fotoğraf yazanın kendisinin,
 * fiş türünde, bağlanmamış ve bir istekte tutulmuyor olmalı.
 */
export async function attachReceiptPhoto(tx: CashOutTx, me: CashOutActor, row: CashOutRow, photoId: number): Promise<void> {
  if (row.kind !== "harcama" || row.photoId !== null) throw new UserError(dilli(kasaHata, (m) => m.fisYalnizFotografsizAlisverisSatirina));
  const p = await getPhoto(photoId, tx);
  const expired = !p || (p.expiresAt !== null && p.expiresAt.getTime() <= Date.now());
  // yönetici-kapsamı: sube yazım düzeyi; kaydın şubesi eylemde ve çekirdekte denetlenir
  if (expired || p.kind !== "fis" || p.linkedAt !== null || (!linksAnyPhoto(me) && p.createdBy !== me.id)) throw new UserError(PHOTO_GONE);
  await assertNotHeld(tx, photoId);
  await tx
    .update(s.cashOuts)
    .set({ photoId, docType: row.docType === "yok" ? "fis" : row.docType, updatedAt: new Date() })
    .where(eq(s.cashOuts.id, row.id));
  const [entry] = await tx.select({ id: s.expenseEntries.id, photoId: s.expenseEntries.photoId }).from(s.expenseEntries).where(eq(s.expenseEntries.cashOutId, row.id)).limit(1);
  if (entry && entry.photoId === null) await tx.update(s.expenseEntries).set({ photoId, updatedAt: new Date() }).where(eq(s.expenseEntries.id, entry.id));
  await keepPhoto(photoId, linkedUntil("fis", row.date, todayTR()), tx);
}
