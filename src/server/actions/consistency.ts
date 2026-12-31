"use server";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { foldName } from "@/lib/cash-plan";
import { dilli, zMetin } from "@/lib/dil/hata";
import { monthLabel, num } from "@/lib/format"; // dil-sabit: işlem geçmişinin ayı ve sayısı
import { onayMetin } from "@/lib/onaylar-metin";
import { stokHata } from "@/lib/stok-hata-metin";
import { tutarlilikHata } from "@/lib/tutarlilik-hata-metin";
import { requireAdmin } from "@/server/auth/dal";
import { getDb, schema as s } from "@/server/db";
import { MANAGED_QTY_NOTE, NO_PURCHASE_NOTE } from "@/server/parasut/constants";

import { logActivity } from "./log";
import { attempt, UserError, zClientKey, zMonth, zOptText, zText } from "./util";
import { ekranAcikOlmali } from "@/server/ekran-tipi";

const MALZEME_SECIN = zMetin(onayMetin, (m) => m.malzemeSecin);

/**
 * Ay içinde faturayla alınan miktar (malzemenin kendi biriminde: gr, ml, adet). 0 geçerlidir: "bu ay hiç alınmadı"
 * demektir ve iki ayı sayılan malzemede sayım sapmasının hesaplanmasını sağlar (boş = bilinmiyor, sapma çıkmaz).
 */
export async function setPurchaseQty(month: string, ingredientId: number, qty: number | null, note?: string | null) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/tutarlilik");
    const m = zMonth.parse(month);
    const id = z.number().int().positive(MALZEME_SECIN).parse(ingredientId);
    const db = getDb();
    const [ing] = await db.select({ name: s.ingredients.name, unit: s.ingredients.unit }).from(s.ingredients).where(eq(s.ingredients.id, id));
    if (!ing) throw new UserError(dilli(stokHata, (m) => m.malzemeBulunamadiSayfayiYenileyin));
    if (qty === null) {
      await db.delete(s.purchaseQuantities).where(and(eq(s.purchaseQuantities.month, m), eq(s.purchaseQuantities.ingredientId, id)));
    } else {
      const v = z.number().finite().min(0).parse(qty);
      const n = zOptText(300).parse(note);
      await db
        .insert(s.purchaseQuantities)
        .values({ month: m, ingredientId: id, qty: v, note: n })
        .onConflictDoUpdate({
          target: [s.purchaseQuantities.month, s.purchaseQuantities.ingredientId],
          // Elle düzeltilen satır Paraşüt eşitlemesine ait olmaktan çıkar (notu değişir), eşitleme üzerine yazmaz; "Alım yok
          // (0)" satırına yazılan miktar da elle girilmiş olur
          set:
            note === undefined
              ? { qty: v, note: sql`case when ${s.purchaseQuantities.note} in (${MANAGED_QTY_NOTE}, ${NO_PURCHASE_NOTE}) then null else ${s.purchaseQuantities.note} end` } // dil-sabit: kayıttaki işaret notu
              : { qty: v, note: n },
        });
    }
    await logActivity(me, "Alınan miktar", `${monthLabel(m)} · ${ing.name}: ${qty === null ? "silindi" : `${num(qty, 2)} ${ing.unit}`}`);
    refresh();
    return null;
  });
}

/**
 * Tutarlılık'ın "Alım yok (0)" düğmesi (tek malzeme ya da faturası olmayan bağlı malzemelerin hepsi): bu ay alınan
 * miktarı girilmemiş malzemelere 0 yazar, sayım sapması hesaplanır (denetim 26 Eki, E-27). Alım satırı olana dokunmaz.
 * Satırın notu NO_PURCHASE_NOTE: elle girilmiş sayılmaz, o ayın faturası sonradan gelirse eşitleme yerine faturadaki
 * miktarı yazar. `undo`: aynı malzemelerin hâlâ 0 olan "Alım yok" satırları silinir ("Geri al").
 */
export async function setNoPurchase(month: string, ingredientIds: number[], undo = false, yazilan?: { qty: number; note: string | null }) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/tutarlilik");
    const m = zMonth.parse(month);
    const ids = [...new Set(z.array(z.number().int().positive()).min(1, MALZEME_SECIN).max(500, zMetin(tutarlilikHata, (m) => m.enFazla500Malzeme)).parse(ingredientIds))];
    const back = z.boolean().parse(undo);
    // Asistanın kartının Geri al'ı doğrulamada okunan satırı verir; ekranda her zaman düğmenin yazdığı 0
    const satir = z.object({ qty: z.number(), note: z.string().nullable() }).parse(yazilan ?? { qty: 0, note: NO_PURCHASE_NOTE }); // dil-sabit: kayıttaki işaret notu
    const db = getDb();
    const pq = s.purchaseQuantities;
    const changed = back
      ? await db
          .delete(pq)
          .where(and(eq(pq.month, m), inArray(pq.ingredientId, ids), satir.note === null ? isNull(pq.note) : eq(pq.note, satir.note), eq(pq.qty, satir.qty)))
          .returning({ ingredientId: pq.ingredientId })
      : await (async () => {
          // Silinmiş malzeme (eski sekme) atlanır; alım satırı olan malzemeye dokunulmaz
          const live = await db.select({ id: s.ingredients.id }).from(s.ingredients).where(inArray(s.ingredients.id, ids));
          if (!live.length) return [];
          return db
            .insert(pq)
            .values(live.map((r) => ({ month: m, ingredientId: r.id, qty: 0, note: NO_PURCHASE_NOTE }))) // dil-sabit: kayıttaki işaret notu
            .onConflictDoNothing({ target: [pq.month, pq.ingredientId] })
            .returning({ ingredientId: pq.ingredientId });
        })();
    if (changed.length) {
      const names = await db.select({ name: s.ingredients.name }).from(s.ingredients).where(inArray(s.ingredients.id, changed.map((r) => r.ingredientId)));
      const list = names.map((r) => r.name).sort((a, b) => a.localeCompare(b, "tr"));
      const head = list.length > 5 ? `${list.slice(0, 5).join(", ")} ve ${list.length - 5} malzeme daha` : list.join(", "); // dil-sabit: işlem geçmişi
      await logActivity(me, back ? "Alım yok geri alındı" : "Alım yok (0)", `${monthLabel(m)} · ${head}`);
      refresh();
    }
    return { changed: changed.map((r) => r.ingredientId) };
  });
}

/**
 * Asistanın kartının ek bilgisi (docs/ASISTAN-ISLEMLER.md § 2.7); ekran göndermez. `gorulen`: kartın gördüğü bulgu; kilit altında
 * ondan farklıysa (ya da silindiyse) yazılmaz. `tek`: yeni bulgu, aynı başlıkla açık olanı bu arada eklendiyse ikincisi açılmaz
 */
const zBulguHali = z.object({ section: z.string(), title: z.string(), detail: z.string().nullable(), resolved: z.boolean() });
const zBulguKarti = z.object({ gorulen: zBulguHali.optional(), tek: z.literal(true).optional() }).optional();

/** Bulguyu günceller; `gorulen` verilmişse satır kilitlenir ve karşılaştırılır. Silinmiş bulguda (karttan gelmiyorsa) null */
async function bulguyuYaz(id: number, set: Partial<typeof s.findings.$inferInsert>, gorulen?: z.output<typeof zBulguHali>) {
  const db = getDb();
  if (!gorulen) return (await db.update(s.findings).set(set).where(eq(s.findings.id, id)).returning())[0] ?? null;
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(s.findings).where(eq(s.findings.id, id)).for("update");
    const ayni = r && r.section === gorulen.section && r.title === gorulen.title && (r.detail ?? null) === gorulen.detail && r.resolved === gorulen.resolved;
    if (!ayni) throw new UserError(dilli(tutarlilikHata, (m) => m.bulguDegisti));
    return (await tx.update(s.findings).set(set).where(eq(s.findings.id, id)).returning())[0];
  });
}

/**
 * Bulguyu ekler ya da düzenler. Yeni bulguda `clientKey` (pencerenin anahtarı, denetim UI-03): aynı anahtarla eklenmiş
 * bulgu varsa ikinci satır açılmaz (Ctrl+Enter'a ikinci basış, yanıtı yolda kalan isteğin tekrarı). Dönen `id` yeni bulgunun
 * ya da düzenlenenin; anahtar tekrarında null
 */
export async function saveFinding(input: { id: number | null; section: string; title: string; detail?: string | null; clientKey?: string | null }, kart?: z.input<typeof zBulguKarti>) {
  return attempt(async () => {
    const me = await requireAdmin();
    await ekranAcikOlmali("/panel/tutarlilik");
    const data = z
      .object({ id: z.number().int().nullable(), section: zText(dilli(tutarlilikHata, (m) => m.bolum), 80), title: zText(dilli(tutarlilikHata, (m) => m.baslik), 200), detail: zOptText(2000), clientKey: zClientKey })
      .parse(input);
    const { gorulen, tek } = zBulguKarti.parse(kart) ?? {};
    if (data.id) await bulguyuYaz(data.id, { section: data.section, title: data.title, detail: data.detail }, gorulen);
    else {
      const row = await getDb().transaction(async (tx) => {
        if (tek) {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bulgu:${foldName(data.title)}`}))`);
          const acik = await tx.select({ section: s.findings.section, title: s.findings.title }).from(s.findings).where(eq(s.findings.resolved, false));
          if (acik.some((b) => foldName(b.title) === foldName(data.title) && foldName(b.section) === foldName(data.section))) throw new UserError(dilli(tutarlilikHata, (m) => m.bulguVar));
        }
        const [yeni] = await tx
          .insert(s.findings)
          .values({ section: data.section, title: data.title, detail: data.detail, clientKey: data.clientKey })
          .onConflictDoNothing({ target: s.findings.clientKey })
          .returning({ id: s.findings.id });
        return yeni;
      });
      // Aynı anahtarın tekrarı: bulgu zaten eklendi (işlem geçmişinde de); ikinci satır yazılmaz
      if (!row) return { id: null };
      await logActivity(me, "Bulgu eklendi", data.title);
      refresh();
      return { id: row.id };
    }
    await logActivity(me, "Bulgu düzenlendi", data.title);
    refresh();
    return { id: data.id };
  });
}

/** Bulguyu çözüldü işaretler ya da yeniden açar. `gorulen`: asistanın kartının gördüğü bulgu (bulguyuYaz) */
export async function setFindingResolved(id: number, resolved: boolean, gorulen?: z.input<typeof zBulguHali>) {
  return attempt(async () => {
    const me = await requireAdmin();
    await ekranAcikOlmali("/panel/tutarlilik");
    const f = await bulguyuYaz(id, { resolved, resolvedAt: resolved ? new Date() : null }, zBulguHali.optional().parse(gorulen));
    if (f) await logActivity(me, resolved ? "Bulgu çözüldü" : "Bulgu yeniden açıldı", f.title);
    refresh();
    return null;
  });
}

export async function deleteFinding(id: number) {
  return attempt(async () => {
    const me = await requireAdmin();
    await ekranAcikOlmali("/panel/tutarlilik");
    const [f] = await getDb().delete(s.findings).where(eq(s.findings.id, id)).returning();
    if (f) await logActivity(me, "Bulgu silindi", f.title);
    refresh();
    return null;
  });
}
