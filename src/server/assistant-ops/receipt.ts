import "server-only";

import { and, desc, eq } from "drizzle-orm";

import { KartReddi } from "@/lib/assistant/ask";
import { ToolInputError } from "@/lib/mcp/answers/common";
import { onizlemeMetin } from "@/lib/assistant/onizleme-metin";
import { receiptContextBlock, receiptFacts, type ReceiptFacts } from "@/lib/assistant/receipt";
import { businessDate } from "@/lib/cash-report";
import type { BranchRow } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import type { ParaBicimi } from "@/lib/format";
import { subeParasi } from "@/lib/para";
import { normalizeReceipt, type ReceiptReading } from "@/lib/photo-read/receipt";
import { ReceiptRaw } from "@/lib/photo-read/schemas";
import { ayarKartiTipteAcik } from "@/lib/sube-tipi";
import { yabanciParada } from "@/lib/yabanci-rapor";
import { cashOutCategories } from "@/server/data/cash-outs";
import { getDb, schema as s } from "@/server/db";
import { recentReceipts, type ReceiptLookupScope } from "@/server/photo-read/read";
import { getPhoto, type PhotoRow } from "@/server/storage/photos";

/*
 * Sohbete eklenen fiş fotoğrafı (SALT OKUR; docs/ASISTAN-ISLEMLER.md › Fiş fotoğrafı). Fotoğrafı yönetici sohbette
 * /api/foto ile yükler ve okutur (tür "fis", kasanın fiş okuması: önce ucuz model). Burada:
 * - fotoğrafın sohbete eklenebilir olduğu denetlenir: fiş türünde, yükleyeni bu kullanıcı, bir kayda bağlanmamış ve
 *   süresi işliyor (onay bekleyen bir isteğin tuttuğu fotoğrafın süresi yoktur: o da eklenemez);
 * - son başarılı okuması (ai_calls) kasanın kurallarıyla yeniden kurulur (kategoriler ve son eklenen fişler: tekrar
 *   uyarısı), modelin mesajına veri bloğu olur ve kartın fişten gelen alanları (tarih, numara, KDV) buradan yazılır.
 * Hiçbir şey yazılmaz; fotoğraf kayda yalnız kartın Onayla'sında bağlanır (saveCashOut / saveExpenseEntry).
 *
 * Okuma bir şubenin parasıyla kurulur (`FisSubesi`; docs/PARA-BICIMI.md › PN10'dan sonra): sohbette açık ekranın şubesi
 * (service.ts), kartta kaydın şubesi (preview.ts receiptPart), "Tümü"de ve işletme geneli kayıtta ana para birimi. Para
 * dönüşümü yok: fişin rakamları olduğu gibi, denetim metinleri ve tutarlar şubenin biçimiyle. Fatura kuralı da şubenin
 * profilinden: Paraşüt'ün olmadığı şubede ("Paraşüt hesabı" kartının açılmadığı şube; `ayarKartiTipteAcik`) fatura
 * Paraşüt'ten gelmez, "Paraşüt'e de gelecekse eklemeyin" denmez ve yönerge fatura için de Aylık harcamalar'a yazdırır.
 */

/**
 * Okumanın şubesi: para birimi, tekrar denetiminin kapsamı ve Paraşüt kuralı (ülke, iş türü) bundan. `null`: "Tümü" ya da
 * işletme geneli (ana para birimi, Paraşüt var)
 */
export type FisSubesi = Pick<BranchRow, "id" | "currency" | "country" | "businessType"> | null;

/**
 * Okumanın para biçimi ve tekrar denetiminin kayıtları. Ana para birimindeki şubede ve "Tümü"de bugünkü gibi bütün
 * şubelerin kayıtları (Türkiye çıktısı bayt bayt aynı); ana para birimi olmayan şubede yalnız o şubenin kayıtları:
 * başka para birimindeki tutarla karşılaştırma anlamsız (dönüşüm yok), uyarının tutarı da şubenin biçimiyle yazılır.
 * `parasut`: şubede Paraşüt var mı (fatura kuralı); "Tümü"de ve işletme geneli kayıtta var
 */
export function fisOkumaKapsami(sube: FisSubesi): { para: ParaBicimi; scope: ReceiptLookupScope | undefined; parasut: boolean } {
  const para = subeParasi(sube);
  return { para, scope: sube && yabanciParada(para.birim) ? { branchId: sube.id, allCategories: true } : undefined, parasut: !sube || ayarKartiTipteAcik("parasut", sube) };
}

export const RECEIPT_GONE: string = onizlemeMetin.tr.fis.yok;

/** Fotoğraf bu kullanıcının sohbetine eklenebilir mi (yoksa neden) */
export function chatPhotoProblem(p: PhotoRow | null, userId: number, now = new Date(), dil: Dil = "tr"): string | null {
  const m = onizlemeMetin(dil).fis;
  if (!p || p.kind !== "fis") return m.yok;
  if (p.createdBy !== userId) return m.baskasinin;
  if (p.linkedAt !== null) return m.bagli;
  // Süresiz ve bağlanmamış: onay bekleyen bir isteğin tuttuğu fotoğraf (src/server/storage/photos.ts holdPhoto)
  if (p.expiresAt === null) return m.istekte;
  if (p.expiresAt.getTime() <= now.getTime()) return m.yok;
  return null;
}

export interface ChatReceipt {
  photoId: number;
  /** Okuma Türkçe sözlerle: asistana giden veri bloğu bundan */
  reading: ReceiptReading | null;
  /** Aynı okuma kişinin dilinde: kartın ve önizlemenin uyarıları (Türkçede `reading`in kendisi) */
  gosterilen: ReceiptReading | null;
  facts: ReceiptFacts;
  categoryName: string | null;
  cashDay: string;
  /** Okunan kalem sayısı (fişin satırları; okunamadıysa 0): sesli asistanın özet metni yalnız bu sayıyı taşır */
  itemCount: number;
  /** Okumanın para biçimi (şubenin; `fisOkumaKapsami`): kartın ve veri bloğunun tutarları bununla */
  para: ParaBicimi;
  /** Okumanın şubesinde Paraşüt var mı (`fisOkumaKapsami`): veri bloğunun fatura yönergesi ve harcama kartının fatura uyarısı */
  parasut: boolean;
}

/** Fotoğrafın son başarılı fiş okuması (yoksa null), kasanın kurallarıyla (yönetici), şubenin parasıyla */
async function readingOf(photoId: number, day: string, sube: FisSubesi, dil: Dil): Promise<{ reading: ReceiptReading | null; gosterilen: ReceiptReading | null; categoryName: string | null; itemCount: number }> {
  const [call] = await getDb()
    .select({ result: s.aiCalls.result })
    .from(s.aiCalls)
    .where(and(eq(s.aiCalls.photoId, photoId), eq(s.aiCalls.feature, "fis"), eq(s.aiCalls.status, "ok")))
    .orderBy(desc(s.aiCalls.at), desc(s.aiCalls.id))
    .limit(1);
  const raw = call ? ReceiptRaw.safeParse(call.result) : null;
  if (!raw?.success) return { reading: null, gosterilen: null, categoryName: null, itemCount: 0 };
  const { para, scope, parasut } = fisOkumaKapsami(sube);
  const [categories, recent] = await Promise.all([cashOutCategories("admin"), recentReceipts(day, false, scope)]);
  const oku = (d: Dil) => normalizeReceipt(raw.data, { day, categories, recent, staff: false, parasut }, paraDilde(para, d), d);
  const reading = oku("tr");
  const categoryName = reading.ok && reading.values.categoryId !== null ? (categories.find((c) => c.id === reading.values.categoryId)?.name ?? null) : null;
  return { reading, gosterilen: dil === "tr" ? reading : oku(dil), categoryName, itemCount: reading.ok ? raw.data.items.length : 0 };
}

/**
 * Sohbete eklenen fiş: denetler ve okumasını `sube`nin parasıyla kurar; eklenemiyorsa ToolInputError (metni kullanıcıya
 * ya da asistana)
 */
export async function chatReceipt(userId: number, photoId: number, sube: FisSubesi, now = new Date(), dil: Dil = "tr"): Promise<ChatReceipt> {
  const problem = chatPhotoProblem(await getPhoto(photoId), userId, now, dil);
  if (problem) throw new KartReddi(problem);
  const cashDay = businessDate(now);
  const { reading, gosterilen, categoryName, itemCount } = await readingOf(photoId, cashDay, sube, dil);
  const { para, parasut } = fisOkumaKapsami(sube);
  return { photoId, reading, gosterilen, facts: receiptFacts(gosterilen), categoryName, cashDay, itemCount, para, parasut };
}

/**
 * Sohbet ucu için: fotoğrafın veri bloğu (modelin mesajına eklenir) ya da eklenemezse kullanıcıya gösterilecek metin.
 * `sube`: açık ekranın şubesi (src/server/ai/assistant/service.ts; "Tümü"de null)
 */
export async function chatReceiptBlock(userId: number, photoId: number, sube: FisSubesi, dil: Dil = "tr"): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  try {
    const r = await chatReceipt(userId, photoId, sube, new Date(), dil);
    return { ok: true, text: receiptContextBlock({ photoId, reading: r.reading, categoryName: r.categoryName, cashDay: r.cashDay, parasut: r.parasut }, r.para) };
  } catch (e) {
    if (e instanceof ToolInputError) return { ok: false, error: e.message };
    throw e;
  }
}

/** Onayda bayatlık: fotoğraf hâlâ bu kullanıcının, bağlanmamış ve süresi işliyor mu */
export async function chatReceiptStale(userId: number, photoId: number, dil: Dil = "tr"): Promise<string | null> {
  const problem = chatPhotoProblem(await getPhoto(photoId), userId, new Date(), dil);
  return problem ? onizlemeMetin(dil).fis.sorun(problem) : null;
}
