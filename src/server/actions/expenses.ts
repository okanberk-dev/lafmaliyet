"use server";

import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { activeFromRange, currentMonthTR, fixedMonthly, shiftMonth } from "@/lib/calc/engine";
import { panelGroupOf } from "@/lib/calc/insights";
import { FIXED_ESTIMATE_DESCRIPTION } from "@/lib/constants";
import { ASILPOS_CARD_TEXT } from "@/lib/asilpos/card-expenses";
import { EXPENSE_SHARED, zFormBranch } from "@/lib/branches";
import { dilli, ikiDilde, zMetin, type DilliMetin } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { dateTR, monthLabel, type ParaBicimi } from "@/lib/format"; // dil-sabit: işlem geçmişi Türkçe
import { giderHata } from "@/lib/giderler-hata-metin";
import { harcamaKayitMetin, kayitliKategori } from "@/lib/harcama-kayit-metin";
import { KESIRSIZ_TUTAR, kesirAsar, kutukParasi } from "@/lib/para";
import { requireAdmin } from "@/server/auth/dal";
import { currentExpenseBranch, formBranch } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadModel } from "@/server/data/dataset";
import { categoryName, isKnownCategory, isMappableCategory } from "@/lib/invoice-categories";
import { linkedUntil } from "@/lib/photo-rules";
import { linksAnyPhoto } from "@/lib/roles";
import { addDays, todayTR } from "@/lib/reminders";
import { assertPeriodOpen } from "@/server/closed-period";
import { getDb, schema as s } from "@/server/db";
import { lockedInvoiceCategories } from "@/server/invoice-categories";
import { genelYazimKapisi, kapsamKayitlariKapisi, kapsamYazimKapisi, satirGorunur } from "@/server/kapsam-kosulu";
import { ayniParaKaydi, paraKaydiKilidi } from "@/server/para";
import { getPhoto, keepPhoto, releasePhoto } from "@/server/storage/photos";
import { assertNotHeld } from "@/server/staff-requests/core";

import { logActivity } from "./log";
import { attempt, UserError, zAmount, zDate, zMonth, zOptText, zSignedAmount, zText } from "./util";

// ---------------------------------------------------------------- Harcama kayıtları

const entrySchema = z.object({
  id: z.number().int().positive().nullable(),
  date: zDate,
  categoryId: z.number().int().positive({ message: zMetin(giderHata, (m) => m.kategoriSecin) }),
  description: zOptText(200),
  // Eksi tutar bilerek serbest (iade, düzeltme); fazladan yazılmış sıfıra karşı en çok ±100.000.000 ₺ (FC-06)
  amount: zSignedAmount.refine((v) => v !== 0, zMetin(giderHata, (m) => m.tutarGirin)),
  paymentMethod: z.enum(["nakit", "kart", "havale", "diger"]).nullable(),
  note: zOptText(500),
  /**
   * Formda seçilen şube: şube kimliği ya da "isletme" (işletme geneli; EXPENSE_SHARED, yalnız açıkça seçilince). Gönderilmezse
   * (eski sekme, asistan) seçili şube; "Tümü"de tek etkin fiziksel şube varsa o, birden çoksa red (docs/SUBE.md › Yeni
   * kaydın şubesi); düzeltmede şube değişmez
   */
  branchId: zFormBranch,
  /**
   * Yeni kayda bağlanacak fiş fotoğrafı ve fişten okunan KDV (panel asistanının fiş kartı; docs/ASISTAN-ISLEMLER.md ›
   * Fiş fotoğrafı). Fotoğraf fiş türünde, bağlanmamış, süresi işleyen ve bir isteğin tutmadığı olmalı; düzeltmede yok sayılır
   */
  photoId: z.number().int().positive().nullish(),
  vat: zAmount.nullish(),
});

/** Harcamanın en ileri tarihi: bugünden bu kadar gün sonrası (gelecek ayın ödemesi önceden girilebilir; 2030 girilemez) */
const EXPENSE_AHEAD_DAYS = 31;

/** Cari borçtan gelen harcamanın reddi; tedarikçi iyelik ekiyle ("Sütaş tedarikçisinin") */
async function ownerError(yaz: (m: typeof giderHata.tr, sahip: string) => string, supplierEntryId: number): Promise<DilliMetin> {
  const [r] = await getDb()
    .select({ name: s.suppliers.name })
    .from(s.supplierEntries)
    .innerJoin(s.suppliers, eq(s.supplierEntries.supplierId, s.suppliers.id))
    .where(eq(s.supplierEntries.id, supplierEntryId))
    .limit(1);
  return dilli(giderHata, (m) => yaz(m, r ? m.tedarikcisinin(r.name) : m.birTedarikcinin));
}

export async function saveExpenseEntry(input: z.input<typeof entrySchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const { id, branchId: rawBranch, photoId, vat, ...data } = entrySchema.parse(input);
    if (data.date > addDays(todayTR(), EXPENSE_AHEAD_DAYS)) throw new UserError(dilli(giderHata, (m) => m.tarihBirAydanDaha));

    const db = getDb();
    // Şubelerle sınırlı yönetici (docs/ROLLER.md): kayıt onun şubelerinden birinin olmalı (yazılacağı şube formBranch'te)
    await kapsamKayitlariKapisi(db, s.expenseEntries, [id], me);
    const [cat] = await db.select().from(s.expenseCategories).where(eq(s.expenseCategories.id, data.categoryId)).limit(1);
    if (!cat) throw new UserError(dilli(giderHata, (m) => m.kategoriBulunamadiSayfayiYenileyin));
    // Pasif kategoriye yeni harcama yazılmaz (açılır liste yalnız etkinleri gösterir; eski açık form gönderebilir)
    if (!id && !cat.active) throw new UserError(ikiDilde((dil) => giderHata(dil).pasifYeniHarcamaYazilmaz(kayitliKategori(cat.name, dil))));
    const values = { ...data, description: data.description || null, note: data.note || null };
    // Aylık harcamalar P10b'den beri yabancı para birimli şubede de açık ("hazir"; P3'ün para kapısı reddetmez): kaydın
    // şubesi (düzeltmede bugünkü ve yeni şubesi, yeni kayıtta formun şubesi) seçimin para biriminde olmalı (ayniParaKaydi:
    // Tuzla seçiliyken Kenya'nın kaydına lira, Kenya seçiliyken Türkiye'nin ya da işletme genelinin kaydına şilin yazılmaz);
    // kuruşsuz para biriminde (KES) küsurat reddedilir
    let para: ParaBicimi;
    let saved: { id: number };
    /** Yazılan şube (yeni kayıt ya da şubesi değişen düzeltme); null işletme geneli */
    let moved: { branch: string | null } | null = null;
    if (id) {
      // Kasadan çıkan bir fişten yazılan kaydın tutarı ve tarihi kasada düzeltilir (iki yer ayrışmasın)
      const [prev] = await db.select().from(s.expenseEntries).where(eq(s.expenseEntries.id, id)).limit(1);
      // Kaydın bugünkü şubesi seçimin para biriminde olmalı (yukarıdaki kural); kayıt yoksa aşağıda "bulunamadı"
      para = await ayniParaKaydi(prev?.branchId);
      if (kesirAsar(data.amount, para)) throw new UserError(KESIRSIZ_TUTAR);
      if (prev?.cashOutId && (Math.abs(prev.amount - data.amount) >= 0.005 || prev.date !== data.date)) {
        throw new UserError(dilli(giderHata, (m) => m.buHarcamaKasadanCikan));
      }
      // AsilPOS'ta şirket kartıyla girilen harcama (card-expenses.ts): tutarı, günü ve şubesi kasanındır; gün yeniden
      // gönderilince ezilirdi
      if (prev?.asilposId && (Math.abs(prev.amount - data.amount) >= 0.005 || prev.date !== data.date || (rawBranch && rawBranch !== (prev.branchId ?? EXPENSE_SHARED)))) {
        throw new UserError(ASILPOS_CARD_TEXT.edit);
      }
      // Cari borcun gideri: tutarı, günü ve kategorisi borçla birlikte Tedarikçiler'de değişir (açıklama ve not serbest)
      if (prev?.supplierEntryId && (Math.abs(prev.amount - data.amount) >= 0.005 || prev.date !== data.date || prev.categoryId !== data.categoryId)) {
        throw new UserError(await ownerError((m, sahip) => m.buHarcamaFaturasizAlimindan(sahip), prev.supplierEntryId));
      }
      // Dönem kapanışı (docs/DONEM-KAPANISI.md): kapalı ayda sayılan kaydın tutarı, günü, kategorisi ve şubesi değişmez,
      // kayıt kapalı aya da taşınamaz (açıklama ve not serbest). Bekleyen kayıt kilitli değil
      if (
        prev &&
        (Math.abs(prev.amount - data.amount) >= 0.005 || prev.date !== data.date || prev.categoryId !== data.categoryId || (rawBranch && rawBranch !== (prev.branchId ?? EXPENSE_SHARED)))
      ) {
        await assertPeriodOpen(db, prev, [data.date]);
      }
      // Şube formda değiştiyse (gönderilmediyse ya da aynıysa dokunulmaz: kapanmış şubenin eski kaydı da düzeltilir).
      // Kaynağa bağlı kaydın şubesi kaynağın şubesidir: kasadan çıkanınki o kasanın, cari giderinki Tedarikçiler'de seçilen
      if (prev && rawBranch && rawBranch !== (prev.branchId ?? EXPENSE_SHARED)) {
        if (prev.cashOutId) {
          // Kasadan çıkanın şubesi kasanın şubesidir; yalnız kasa satırının şubesine eşitlemeye izin var (göçten önce
          // şubesiz kalmış kayıt, docs/SUBE.md › Yeni kaydın şubesi), başka şubeye ya da işletme geneline değil
          const [out] = await db.select({ branchId: s.cashOuts.branchId }).from(s.cashOuts).where(eq(s.cashOuts.id, prev.cashOutId)).limit(1);
          if (!out || rawBranch !== out.branchId) throw new UserError(dilli(giderHata, (m) => m.buHarcamaKasadanCikanBir));
        }
        if (prev.supplierEntryId) throw new UserError(await ownerError((m, sahip) => m.buHarcamaFaturasizAlimindanSubesini(sahip), prev.supplierEntryId));
        moved = { branch: await formBranch(rawBranch, "expense") };
        // Taşınan şube de seçimin para biriminde (şubeler arası taşıma para birimi değiştirmez)
        await ayniParaKaydi(moved.branch);
      }
      // Çevirmenin tahmini kaydı: tutarı ya da günü düzeltilince ödenen tutar olur (nakit planı ödenmiş sayar; E-13)
      if (
        prev?.description === FIXED_ESTIMATE_DESCRIPTION &&
        values.description === FIXED_ESTIMATE_DESCRIPTION &&
        (Math.abs(prev.amount - data.amount) >= 0.005 || prev.date !== data.date)
      ) {
        values.description = null;
      }
      // Başka şubeye taşınan kayıt o şubenin para kaydı olur: şube satırı kilitlenir (K-05; para birimi değişikliğiyle yarışmasın)
      const yaz = async (x: Pick<typeof db, "update">) =>
        x
          .update(s.expenseEntries)
          .set({ ...values, ...(moved ? { branchId: moved.branch } : {}), updatedAt: new Date() })
          .where(eq(s.expenseEntries.id, id))
          .returning({ id: s.expenseEntries.id });
      const tasinan = moved?.branch;
      const [row] = tasinan
        ? await db.transaction(async (tx) => {
            await paraKaydiKilidi(tx, para.birim, tasinan);
            return yaz(tx);
          })
        : await yaz(db);
      if (!row) throw new UserError(dilli(giderHata, (m) => m.harcamaBulunamadiSilinmisOlabilir));
      saved = row;
    } else {
      // Yeni harcama formun şubesine (docs/SUBE.md › Yazarken hangi şube): gönderim anındaki seçim değil. Şube
      // göndermeyen eski sekmede ve asistanda seçili şube, "Tümü"nde işletme geneli
      moved = { branch: await formBranch(rawBranch, "expense") };
      const branch = moved.branch;
      // Formun şubesi seçimin para biriminde olmalı (yukarıdaki kural)
      para = await ayniParaKaydi(branch);
      if (kesirAsar(data.amount, para)) throw new UserError(KESIRSIZ_TUTAR);
      if (photoId) {
        // Fişli yeni kayıt (asistanın fiş kartı): fotoğraf aynı işlemde denetlenir ve bağlanır (kasadan çıkanın fişi gibi)
        saved = await db.transaction(async (tx) => {
          await paraKaydiKilidi(tx, para.birim, branch);
          const p = await getPhoto(photoId, tx);
          // Bağsız fotoğrafın şubesi yok: şubelerle sınırlı yönetici yalnız kendi yüklediğini bağlar (linksAnyPhoto)
          // yönetici-kapsamı: sube bağsız fişi yalnız yükleyen bağlar
          if (!p || p.kind !== "fis" || p.linkedAt !== null || p.expiresAt === null || p.expiresAt.getTime() <= Date.now() || (!linksAnyPhoto(me) && p.createdBy !== me.id)) {
            throw new UserError(dilli(giderHata, (m) => m.fisFotografiBulunamadiSuresi));
          }
          await assertNotHeld(tx, p.id);
          await keepPhoto(p.id, linkedUntil("fis", data.date, todayTR()), tx);
          const [row] = await tx
            .insert(s.expenseEntries)
            .values({ ...values, branchId: branch, createdBy: me.name, photoId: p.id, vat: vat ?? null })
            .returning({ id: s.expenseEntries.id });
          return row;
        });
      } else {
        // Şube satırı kilitli (K-05): şubenin ilk para kaydı para birimi değişikliğiyle yarışmasın
        saved = await db.transaction(async (tx) => {
          await paraKaydiKilidi(tx, para.birim, branch);
          const [row] = await tx.insert(s.expenseEntries).values({ ...values, branchId: branch, createdBy: me.name }).returning({ id: s.expenseEntries.id });
          return row;
        });
      }
    }
    const where = moved ? ` · ${moved.branch ? ((await listBranches()).find((b) => b.id === moved.branch)?.name ?? moved.branch) : "İşletme geneli"}` : ""; // dil-sabit: işlem geçmişi Türkçe
    await logActivity(me, id ? "Harcama düzeltildi" : "Harcama eklendi", `${cat.name} · ${dateTR(data.date)} · ${para.tl(data.amount, 2)}${where}${data.description ? ` · ${data.description}` : ""}`);
    refresh();
    return { id: saved.id };
  });
}

export type ExpenseEntrySnapshot = {
  date: string;
  categoryId: number;
  description: string | null;
  amount: number;
  paymentMethod: "nakit" | "kart" | "havale" | "diger" | null;
  note: string | null;
  /** Fişli / kasadan çıkan kaydın bağları (geri alınca yeniden kurulur) */
  photoId?: number | null;
  vat?: number | null;
  cashOutId?: number | null;
  /** Giderin şubesi (null = işletme geneli); geri alınca yerine döner */
  branchId?: string | null;
};

/**
 * Siler; geri almak için kaydın kopyası döner (restoreExpenseEntry). Kasadan çıkan bir fişten yazılmışsa kasa satırı
 * kalır (fotoğrafı da onunla); fotoğrafı başka kayıt kullanmıyorsa 7 gün daha saklanır.
 */
export async function deleteExpenseEntry(id: number) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const entryId = z.number().int().positive().parse(id);
    await kapsamKayitlariKapisi(getDb(), s.expenseEntries, [entryId], me);
    // Cari borcun gideri burada silinmez: borç silinince ya da "Faturası gelecek" yapılınca kalkar
    const [owned] = await getDb()
      .select({
        owner: s.expenseEntries.supplierEntryId,
        asilposId: s.expenseEntries.asilposId,
        date: s.expenseEntries.date,
        createdAt: s.expenseEntries.createdAt,
        periodDate: s.expenseEntries.periodDate,
        branchId: s.expenseEntries.branchId,
      })
      .from(s.expenseEntries)
      .where(eq(s.expenseEntries.id, entryId))
      .limit(1);
    // Kaydın şubesi seçimin para biriminde (saveExpenseEntry'nin kapısı; P10b): Tuzla seçiliyken Kenya'nın kaydı, Kenya
    // seçiliyken Türkiye'nin ya da işletme genelinin kaydı buradan silinmez. Geri alma da aynı kapıdan geçer
    const para = await ayniParaKaydi(owned?.branchId);
    if (owned?.owner) throw new UserError(await ownerError((m, sahip) => m.buHarcamaFaturasizAliminin(sahip), owned.owner));
    // AsilPOS'ta şirket kartıyla girilen harcama silinmez: gün yeniden gönderilince geri gelirdi (card-expenses.ts)
    if (owned?.asilposId) throw new UserError(ASILPOS_CARD_TEXT.delete);
    // Kapalı ayda sayılan harcama silinmez (docs/DONEM-KAPANISI.md)
    if (owned) await assertPeriodOpen(getDb(), owned);
    const row = await getDb().transaction(async (tx) => {
      const [row] = await tx.delete(s.expenseEntries).where(and(eq(s.expenseEntries.id, entryId), isNull(s.expenseEntries.supplierEntryId))).returning();
      if (!row) throw new UserError(dilli(giderHata, (m) => m.harcamaBulunamadiSilinmisOlabilir));
      if (row.photoId) {
        const [used] = await tx.select({ id: s.cashOuts.id }).from(s.cashOuts).where(eq(s.cashOuts.photoId, row.photoId)).limit(1);
        if (!used) await releasePhoto(row.photoId, undefined, tx);
      }
      return row;
    });
    await logActivity(me, "Harcama silindi", `${dateTR(row.date)} · ${para.tl(row.amount, 2)}${row.description ? ` · ${row.description}` : ""}${row.cashOutId ? " · kasa satırı kalır" : ""}`);
    refresh();
    const snap: ExpenseEntrySnapshot = {
      date: row.date,
      categoryId: row.categoryId,
      description: row.description,
      amount: row.amount,
      paymentMethod: row.paymentMethod,
      note: row.note,
      photoId: row.photoId,
      vat: row.vat,
      cashOutId: row.cashOutId,
      branchId: row.branchId,
    };
    return snap;
  });
}

const linkSchema = z.object({
  photoId: z.number().int().positive().nullish(),
  vat: zAmount.nullish(),
  cashOutId: z.number().int().positive().nullish(),
});

/**
 * Silinen kaydı geri getirir. Kasadan çıkan satırı hâlâ varsa ve başka kayda bağlanmadıysa yeniden bağlanır;
 * fotoğrafı bırakılmışsa yeniden saklanır. Bağlar kurulamazsa kayıt bağsız döner.
 */
export async function restoreExpenseEntry(snap: ExpenseEntrySnapshot) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const data = entrySchema.omit({ id: true }).parse({ ...snap, description: snap.description ?? "", note: snap.note ?? "" });
    const link = linkSchema.parse({ photoId: snap.photoId, vat: snap.vat, cashOutId: snap.cashOutId });
    const db = getDb();
    const [cat] = await db.select().from(s.expenseCategories).where(eq(s.expenseCategories.id, data.categoryId)).limit(1);
    if (!cat) throw new UserError(dilli(giderHata, (m) => m.kategoriBulunamadiSayfayiYenileyin));
    // Şube yerine döner (kütükte yoksa işletme geneli); eski anlık görüntüde şube yoksa seçili şube
    // Kopyanın şubesi istemciden gelir: şubelerle sınırlı yönetici yalnız kendi şubelerine geri alır
    kapsamYazimKapisi(snap.branchId, me);
    const kutuk = await listBranches();
    const branchId = snap.branchId === undefined ? await currentExpenseBranch().catch(() => null) : snap.branchId && kutuk.some((b) => b.id === snap.branchId) ? snap.branchId : null;
    // Geri alma da saveExpenseEntry'nin kapısından geçer (P10b): kaydın şubesi (işletme geneli dahil) seçimin para biriminde,
    // kuruşsuz para biriminde küsurat yok. KDV kopyadaki değeriyle döner, her şubede: yabancı para birimli şubenin harcaması
    // Vergi'ye ve muhasebe paketine girmez (paraBranchWhere), Kasa raporu'nun "Kasadan çıkan" penceresi KDV'yi o şubenin para
    // biriminde yazar; kapı o harcamanın geri alınmasını reddederdi (P10c'nin bağımsız incelemesi)
    kapsamYazimKapisi(branchId, me);
    const para = await ayniParaKaydi(branchId);
    if (kesirAsar(data.amount, para)) throw new UserError(KESIRSIZ_TUTAR);
    const saved = await db.transaction(async (tx) => {
      await paraKaydiKilidi(tx, para.birim, branchId);
      let cashOutId: number | null = null;
      let photoId: number | null = null;
      if (link.cashOutId) {
        const [out] = await tx.select().from(s.cashOuts).where(eq(s.cashOuts.id, link.cashOutId)).limit(1);
        const [taken] = await tx.select({ id: s.expenseEntries.id }).from(s.expenseEntries).where(eq(s.expenseEntries.cashOutId, link.cashOutId)).limit(1);
        // Kasadan çıkan satır yalnız aynı para birimli şubedeyse bağlanır (P10c): bağlı kaydın tutarı ve günü kasanın
        // düzeltmesiyle yazılır; başka para birimli şubenin satırına bağlanırsa o tutar bu kayda kendi para birimiyle
        // inerdi. Bağ kurulamazsa kayıt bugünkü gibi bağsız döner; Türk lirası şubeleri arasında bağ bugünkü gibi
        if (out && !taken && satirGorunur(out.branchId, me) && kutukParasi(kutuk, out.branchId).birim === para.birim) {
          cashOutId = out.id;
          photoId = out.photoId;
        }
      } else if (link.photoId) {
        const p = await getPhoto(link.photoId, tx);
        // Silmenin bıraktığı fiş (süresi yeni başlamış) kimin yüklediği sorulmadan döner; şubelerle sınırlı yönetici yalnız kendi yüklediğini bağlar
        // yönetici-kapsamı: sube bağsız fişi yalnız yükleyen bağlar
        if (p && p.kind === "fis" && p.linkedAt === null && (linksAnyPhoto(me) || p.createdBy === me.id) && (p.expiresAt === null || p.expiresAt.getTime() > Date.now())) {
          // Onay bekleyen bir isteğin tuttuğu fiş harcamaya bağlanmaz
          await assertNotHeld(tx, p.id);
          photoId = p.id;
          await keepPhoto(p.id, linkedUntil("fis", data.date, todayTR()), tx);
        }
      }
      const [row] = await tx
        .insert(s.expenseEntries)
        .values({ ...data, description: data.description || null, note: data.note || null, createdBy: me.name, photoId, cashOutId, vat: link.vat ?? null, branchId })
        .returning({ id: s.expenseEntries.id });
      return row;
    });
    await logActivity(me, "Harcama eklendi", `${cat.name} · ${dateTR(data.date)} · ${para.tl(data.amount, 2)}${data.description ? ` · ${data.description}` : ""}`);
    refresh();
    return { id: saved.id };
  });
}

// ---------------------------------------------------------------- Kategoriler

const categorySchema = z.object({
  id: z.number().int().positive().nullable(),
  name: zText(dilli(giderHata, (m) => m.kategoriAdi), 60),
  section: z.enum(["mal", "personel", "faturalar", "kira", "genel"]),
  panelGroup: z.enum(["kira", "personel", "reklam", "diger"]),
  invoiceCategory: z.string().nullable(),
  monthly: z.boolean(),
  active: z.boolean(),
});

const fold = (t: string) =>
  t
    .toLocaleLowerCase("tr-TR")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Aynı adlı kategori: önce kayıttaki adı, sonra panelin açtığı kategorinin İngilizcede okunan adı (docs/DIL.md › Saklanan metin) */
const kayittakiAdla = (ad: string) => (c: { name: string }) => fold(c.name) === fold(ad);
const okunanAdla = (ad: string) => (c: { name: string }) => fold(kayitliKategori(c.name, "en")) === fold(ad);

export async function saveExpenseCategory(input: z.input<typeof categorySchema>) {
  return attempt(async () => {
    const me = await requireAdmin("genel");
    // Kategoriler her kasaya gider: bütün şubelere uygulanan kayıt şubelerle sınırlı yöneticiye kapalı (docs/ROLLER.md)
    genelYazimKapisi(me);
    const { id, ...data } = categorySchema.parse(input);
    // Bağlanan fatura kategorisi yazımla aynı işlemde denetlenir: o arada silinen kategoriye bağ kalmasın
    const savedId = await getDb().transaction(async (tx) => {
      const cats = await lockedInvoiceCategories(tx);
      // Mal, komisyon ve kafe dışı faturalar zaten ayrı sayılır
      if (data.invoiceCategory && !(isKnownCategory(cats, data.invoiceCategory) && isMappableCategory(cats, data.invoiceCategory))) {
        throw new UserError(dilli(giderHata, (m) => m.faturalariZatenGelirGidere(categoryName(cats, data.invoiceCategory ?? ""))));
      }
      const all = await tx.select().from(s.expenseCategories);
      const oburleri = all.filter((c) => c.id !== id);
      // Okunan ada yalnız yeni verilen adda bakılır: önceden açılmış aynı adlı kategori yine düzenlenir ve pasif yapılır
      const adiAyni = all.some((c) => c.id === id && c.name === data.name);
      const dup = oburleri.find(kayittakiAdla(data.name)) ?? (adiAyni ? undefined : oburleri.find(okunanAdla(data.name)));
      if (dup) throw new UserError(ikiDilde((dil) => giderHata(dil).adindaBirKategoriZaten(kayitliKategori(dup.name, dil))));
      const taken = data.invoiceCategory ? all.find((c) => c.id !== id && c.invoiceCategory === data.invoiceCategory) : null;
      if (taken) throw new UserError(ikiDilde((dil) => giderHata(dil).faturalariZatenKategorisindeSayiliyor(categoryName(cats, data.invoiceCategory!), kayitliKategori(taken.name, dil))));
      if (id) {
        const [row] = await tx.update(s.expenseCategories).set(data).where(eq(s.expenseCategories.id, id)).returning({ id: s.expenseCategories.id });
        if (!row) throw new UserError(dilli(giderHata, (m) => m.kategoriBulunamadi));
        return row.id;
      }
      const sortOrder = Math.max(0, ...all.map((c) => c.sortOrder)) + 1;
      const [row] = await tx.insert(s.expenseCategories).values({ ...data, sortOrder }).returning({ id: s.expenseCategories.id });
      return row.id;
    });
    await logActivity(me, id ? "Harcama kategorisi düzenlendi" : "Harcama kategorisi eklendi", data.name);
    refresh();
    return { id: savedId };
  });
}

/** Harcaması olmayan kategori silinir; olan kategori silinmez (pasif yapılabilir: geçmiş aylar korunur) */
export async function deleteExpenseCategory(id: number) {
  return attempt(async () => {
    const me = await requireAdmin("genel");
    genelYazimKapisi(me);
    const cid = z.number().int().positive().parse(id);
    const db = getDb();
    const [{ n }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(s.expenseEntries).where(eq(s.expenseEntries.categoryId, cid));
    if (n) throw new UserError(dilli(giderHata, (m) => m.buKategorideHarcamaVar(n)));
    const [row] = await db.delete(s.expenseCategories).where(eq(s.expenseCategories.id, cid)).returning();
    if (row) await logActivity(me, "Harcama kategorisi silindi", row.name);
    refresh();
    return null;
  });
}

// ---------------------------------------------------------------- Sabit gideri aylık girişe çevir

/**
 * Her ay aynı tutarla sayılan bir sabit gideri (ör. Instagram reklamı, Influencer) `fromMonth`tan itibaren aylık
 * girilen harcamaya çevirir: sabit kalem bir önceki ayda biter (geçmiş aylar aynı kalır), aynı adlı kategori açılır
 * (varsa o kullanılır). Gelir-gider'de bu aylara elle yazılmış tutarlar harcama olarak taşınır, çift sayılmasın diye
 * hücrelerden silinir. `fromMonth`ta tutar yoksa sabit tutar tahmini harcama olarak yazılır (gerçeği girilene kadar
 * kâr birden yükselmesin).
 */
export async function convertFixedToMonthly(fixedId: number, fromMonth: string) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const fid = z.number().int().positive().parse(fixedId);
    const month = zMonth.parse(fromMonth);
    await kapsamKayitlariKapisi(getDb(), s.fixedExpenses, [fid], me);
    // Kalem seçili görünümün modelinden: "Tümü"de ve Türkiye şubesinde Türk lirası kalemler, yabancı para birimli şubede
    // yalnız o şubenin kendi kalemleri (dataset.ts fixedInScope); harcama kalemin şubesine, onun para biriminde yazılır
    // para-ağacı: modelden yalnız kalemin tutarı ve ayarları okunur; bordro, yemek kartı ve komisyon metinleri yazılmaz
    const model = await loadModel();
    const fe = model.ds.fixedExpenses.find((f) => f.id === fid);
    if (!fe) throw new UserError(dilli(giderHata, (m) => m.sabitGiderBulunamadi));
    if (fe.endMonth && fe.endMonth < month) throw new UserError(ikiDilde((dil) => giderHata(dil).ayindaZatenBitmis(fe.name, ortakBicim(dil).monthLabel(fe.endMonth ?? ""))));
    // Kalemin şubesi seçimin para biriminde (modelin kapsamı bunu zaten sağlar; açık kapı). Kuruşsuz para biriminde (KES)
    // tahmini tutar tama yuvarlanır (günlük ya da yıllık kalemin aylığı küsuratlı çıkar)
    const para = await ayniParaKaydi(fe.branchId ?? null);
    const aylik = fixedMonthly(model.fixedAtMonth(fe, month), model.settings);
    const planned = kesirAsar(aylik, para) ? Math.round(aylik) : aylik;
    const db = getDb();
    const key = `fixed:${fe.id}`;
    const result = await db.transaction(async (tx) => {
      const cats = await tx.select().from(s.expenseCategories);
      let cat = cats.find(kayittakiAdla(fe.name)) ?? cats.find(okunanAdla(fe.name));
      // Kategori açmak ya da ayarını değiştirmek bütün şubelere (her kasaya) uygulanır: şubelerle sınırlı yönetici yalnız hazır kategoriye çevirir
      if (!cat || !cat.monthly || !cat.active) genelYazimKapisi(me);
      if (!cat) {
        const sortOrder = Math.max(0, ...cats.map((c) => c.sortOrder)) + 1;
        [cat] = await tx
          .insert(s.expenseCategories)
          .values({ name: fe.name, section: fe.section, panelGroup: panelGroupOf(fe), monthly: true, sortOrder })
          .returning();
      } else if (!cat.monthly || !cat.active) {
        await tx.update(s.expenseCategories).set({ monthly: true, active: true }).where(eq(s.expenseCategories.id, cat.id));
      }
      // Bu aylara Gelir-gider'de elle yazılmış tutarlar harcamaya taşınır
      const overrides = await tx.select().from(s.pnlEntries).where(and(eq(s.pnlEntries.rowKey, key), gte(s.pnlEntries.month, month)));
      const moved = overrides.filter((o) => o.amount);
      if (moved.length) {
        await tx.insert(s.expenseEntries).values(
          moved.map((o) => ({
            date: `${o.month}-01`,
            categoryId: cat!.id,
            description: o.note ? harcamaKayitMetin.tr.tablodanNotlu(o.note) : harcamaKayitMetin.tr.tablodan, // dil-sabit: saklanan açıklama
            amount: o.amount,
            createdBy: me.name,
            // Sabit gider kaleminin şubesi (boşsa işletme geneli) harcamaya geçer
            branchId: fe.branchId,
          })),
        );
      }
      if (overrides.length) await tx.delete(s.pnlEntries).where(and(eq(s.pnlEntries.rowKey, key), gte(s.pnlEntries.month, month)));
      let estimated = false;
      // Başlangıç ayına elle yazılmış her tutar (0 dahil: "bu ay reklam yok") gerçektir; tahmin yalnız boş ayda yazılır
      if (!overrides.some((o) => o.month === month) && planned) {
        await tx
          .insert(s.expenseEntries)
          .values({ date: `${month}-01`, categoryId: cat!.id, description: FIXED_ESTIMATE_DESCRIPTION, amount: planned, createdBy: me.name, branchId: fe.branchId }); // dil-sabit: saklanan açıklama
        estimated = true;
      }
      // Saklı `active` sütunu da bitiş ayıyla (Ödemeler › Sabit giderlerden ekle bitmiş kalemi önermesin; E-62)
      const endMonth = shiftMonth(month, -1);
      await tx.update(s.fixedExpenses).set({ endMonth, active: activeFromRange(endMonth, currentMonthTR()) }).where(eq(s.fixedExpenses.id, fe.id));
      return { categoryId: cat!.id, moved: moved.length, estimated };
    });
    await logActivity(me, "Sabit gider aylık girişe çevrildi", `${fe.name}: ${monthLabel(month)}'dan itibaren Aylık harcamalar'da`);
    refresh();
    return { ...result, planned };
  });
}
