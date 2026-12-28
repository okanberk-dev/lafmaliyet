/**
 * Kasadan mal girişi sözleşmesi (ST1-4b; docs/ASILPOS.md › Kasadan mal girişi; tasarım docs/planlar/surekli-stok.md §9.2):
 * AsilPOS (ve sonra Uzaktan) faturasız gelen malı şubenin stok defterine yazar. Saf: gövdenin ayrıştırılması ve sınırlar.
 * Kasa tutar göndermez (personel tutar görmez ve yazmaz); gün girişin ait olduğu iş günü (kasa bugüne ya da düne yazar, panele
 * ulaşamadıysa günler sonra gelir: `posDayAccepted`); her satır malzemenin panelin verdiği birimlerinden biriyle. Eski kasa bu
 * uçları çağırmaz; hiçbir eski alan değişmez.
 */
import { z } from "zod";

import { addDays, daysBetween, isCalendarDate } from "@/lib/reminders";
import { invoiceLineKey, STOCK_ENTRY_MAX_LINES } from "@/lib/stok-defteri/mal-girisi";

/** Gövdenin üst sınırı */
export const POS_STOK_GIRIS_MAX_BYTES = 16 * 1024;
/** Şube başına dakikada en çok istek (menü raporu ve gün sonu fotoğrafıyla aynı ölçek) */
export const POS_STOK_GIRIS_RATE = { limit: 12, windowMs: 60_000 } as const;
export const POS_STOK_GIRIS_RETRY_AFTER_S = POS_STOK_GIRIS_RATE.windowMs / 1000;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const lineSchema = z
  .object({
    malzeme: z.number().int().positive(),
    miktar: z.number().finite().gt(0).max(1_000_000),
    birim: z.string().trim().min(1).max(12),
    carpan: z.number().finite().positive().max(1_000_000),
  })
  .strict();

export const posStokGirisSchema = z
  .object({
    sube: z.string().min(1).max(40),
    gun: z.string().regex(DAY),
    kalemler: z.array(lineSchema).min(1).max(STOCK_ENTRY_MAX_LINES),
    tedarikci: z.string().trim().max(120).nullish().transform((v) => v || null),
    not: z.string().trim().max(300).nullish().transform((v) => v || null),
    /** Kasanın kaydının kimliği: aynı kaydın ikinci gönderimi ikinci kayıt açmaz */
    anahtar: z.string().min(8).max(80),
    /** Girişi yapan personelin görünen adı (işlem geçmişi için); isteğe bağlı */
    kisi: z.string().trim().max(60).nullish().transform((v) => v || null),
  })
  .strict();

export type PosStokGiris = z.output<typeof posStokGirisSchema>;

export type ParseResult = { ok: true; data: PosStokGiris } | { ok: false; field: string } | { ok: false; wrongBranch: true; sube: string };

/** Gövdeyi ayrıştırır: JSON değilse ya da sözleşmeye uymazsa ilk sorunlu alanın adı; şube anahtarınki değilse wrongBranch */
export function parsePosStokGiris(body: string, branchId: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return { ok: false, field: "json" };
  }
  const p = posStokGirisSchema.safeParse(raw);
  if (!p.success) return { ok: false, field: String(p.error.issues[0]?.path[0] ?? "govde").slice(0, 40) };
  if (p.data.sube !== branchId) return { ok: false, wrongBranch: true, sube: p.data.sube };
  return { ok: true, data: p.data };
}

/**
 * Kasanın girişi en çok bu kadar gün geç gelebilir (28 Aralık 2026). Kasa yalnız bugüne ya da düne yazar; panel ya da internet
 * kapalıyken giriş kasada bekler, açılınca ait olduğu günle gelir. Daha eskisi panelden girilir (yönetici, 62 gün geriye)
 */
export const POS_STOK_GIRIS_GERI_GUN = 14;

/**
 * Kasanın günü kabul edilir mi: iş gününden en çok POS_STOK_GIRIS_GERI_GUN gün geriye; ileri tarih ve takvimde olmayan gün yok.
 * Sayılmış (mühürlü ya da açık dönemin başından önceki) günü yazım çekirdeği ayrıca reddeder: panelden eski tarihle yazılan
 * girişle aynı denetim (periodsIssue)
 */
export function posDayAccepted(day: string, businessDay: string): boolean {
  return isCalendarDate(day) && day <= businessDay && day >= addDays(businessDay, -POS_STOK_GIRIS_GERI_GUN);
}

/** Giriş geç mi geldi (kasa bugüne ve düne yazar, daha eskisi bekleyip gelmiştir): kaç gün; değilse 0 */
export function posGecGun(day: string, businessDay: string): number {
  const gun = daysBetween(day, businessDay);
  return gun > 1 ? gun : 0;
}

/**
 * Geç gelen girişin işlem geçmişi satırına eklenen söz: kaç gün geç geldiği ve bu arada panelden de yazılmış görünen kalemler
 * (`ayni`, "Süt 2 LT"). Bugünün ve dünün girişinde boş: satır bugünkü gibi kalır
 */
export function gecGirisSozu(gecGun: number, ayni: readonly string[]): string {
  if (!gecGun) return "";
  return ` · kasadan ${gecGun} gün geç geldi${ayni.length ? ` · aynı miktar panelden de girilmiş, iki kez sayılmış olabilir: ${ayni.join(", ")}` : ""}`;
}

/** Bir günde deftere fatura kalemi girmiş malzemeler (malzeme listesinin `faturaKalemleri` alanı) */
export interface PosFaturaGunu {
  gun: string;
  malzemeler: number[];
}

/**
 * Kasanın "bu gün bu malzemenin fatura kalemi deftere girdi" uyarısının verisi (docs/ASILPOS.md › Malzeme listesi): kasada
 * yeni girişin yazılabildiği iki gün (iş günü ve bir önceki; daha eski gün yalnız bekleyip gelen giriştir), yeniden eskiye; her günde listedeki malzemelerden o gün
 * deftere fatura kalemi girmiş olanların kimliği, artan. Kural panelin formununkiyle aynı anahtardan (`invoiceLineKey`).
 * Yalnız gün ve kimlik taşır: tedarikçi, numara, miktar, tutar ve kalem sayısı gitmez. Boş dizi "o gün kalem yok" demektir
 */
export function posFaturaKalemleri(anahtarlar: readonly string[], isGunu: string, malzemeler: readonly { id: number }[]): PosFaturaGunu[] {
  const keys = new Set(anahtarlar);
  return [isGunu, addDays(isGunu, -1)].map((gun) => ({
    gun,
    malzemeler: malzemeler
      .filter((m) => keys.has(invoiceLineKey(gun, m.id)))
      .map((m) => m.id)
      .sort((a, b) => a - b),
  }));
}
