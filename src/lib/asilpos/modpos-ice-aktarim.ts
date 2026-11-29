import { z } from "zod";

import type { OkcVatLine } from "@/lib/okc-z";
import { isCalendarDate } from "@/lib/reminders";

import { modposWindow } from "./modpos-gunler";

/**
 * ModPOS geçmişini içe aktarma (docs/ASILPOS.md › ModPOS geçmişini içe aktarma; saf, testleri
 * tests/modpos-ice-aktarim.test.ts). ModPOS'un resmî API'si yalnız günlük kasa föyü verir ve panel föyü 1 Kasım 2026'dan
 * beri çeker (docs/MODPOS-API.md › Kurulum); Tuzla'nın 9 Temmuz – 31 Ekim 2026 ModPOS günleri panelde yoktu. Yönetici
 * ModPOS Patron'un raporlarından çıkarılmış gün dosyasını (AsilPOS'un ModPOS dönemi sözleşmesinin gün biçimi) yükler;
 * burada okunur, denetlenir ve önizleme sınıflandırılır. Yazım src/server/asilpos/modpos-gecmis.ts.
 *
 * Kurallar:
 * - Dosya JSON: `{ "sube"?: "tuzla", "days": [{ date, kart, nakit, yemek, online, diger, ciro?, indirim?, odenmez?,
 *   ikram?, fis?, zNo?, kdv? }] }`. Bilinmeyen alanlar yok sayılır. En çok MODPOS_IMPORT_MAX gün, aynı gün iki kez yok.
 * - `ciro` verilmişse ödemelerin toplamına kuruşu kuruşuna eşit olmalı (ciro = kart + nakit + yemek + online + diğer).
 * - `odenmez` ve `ikram` ciro dışıdır, tek tutarda saklanır (panelin kuralı: kasaya `odenmez`, `ikram` 0).
 * - `indirim` yoksa ya da null ise bilinmiyor (null).
 * - `kdv` verilmişse satırlar {rate, base, vat}; saklanırken {rate, total, vat}. Uç dökümü yalnız ciroyu tutuyorsa
 *   kullanır, yoksa %10 sayar (src/lib/asilpos/modpos-gunler.ts).
 * - Dosyanın `sube`'si verilmişse seçilen şubeyle aynı olmalı (Tuzla'nın dosyası Marina'ya yazılmasın).
 * - Önizleme: geçiş günü ve sonrası ile 400 günden eski gün alınmaz; kalanlar yazılır ve okurken öncelik kasa raporu >
 *   kapanmış föy > içe aktarılan. Var olan rapor ve föy hiç değişmez.
 */

/** Bir dosyada en çok bu kadar gün */
export const MODPOS_IMPORT_MAX = 500;
/** Dosya en çok bu kadar bayt */
export const MODPOS_IMPORT_MAX_BYTES = 1_000_000;
const AMOUNT_MAX = 100_000_000;

const amount = z.number({ message: "Tutar sayı olmalı" }).finite("Geçersiz tutar").min(0, "Tutar eksi olamaz").max(AMOUNT_MAX, "Tutar çok büyük");

const daySchema = z.object({
  date: z.string().refine((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && isCalendarDate(d), "Geçersiz tarih"),
  kart: amount.default(0),
  nakit: amount.default(0),
  yemek: amount.default(0),
  online: amount.default(0),
  diger: amount.default(0),
  ciro: amount.optional(),
  indirim: amount.nullish(),
  odenmez: amount.default(0),
  ikram: amount.default(0),
  fis: z.number().int("Fiş sayısı tam sayı olmalı").min(0).max(1_000_000).nullish(),
  zNo: z.string().max(40, "Z no en çok 40 karakter").nullish(),
  kdv: z
    .array(z.object({ rate: z.number().int().min(0).max(100), base: amount, vat: amount }))
    .max(10)
    .nullish(),
});

const fileSchema = z.object({
  sube: z.string().max(24).nullish(),
  days: z.array(z.unknown()).min(1, "Dosyada gün yok").max(MODPOS_IMPORT_MAX, `Bir dosyada en çok ${MODPOS_IMPORT_MAX} gün olabilir`),
});

/** Saklanacak bir gün (TL; panelin kasa raporu alanlarıyla aynı adlar) */
export interface ModposImportDay {
  date: string;
  zNo: string | null;
  receipts: number | null;
  cash: number;
  card: number;
  mealCard: number;
  online: number;
  other: number;
  discounts: number | null;
  offRevenue: number;
  vat: OkcVatLine[] | null;
}

export type ModposImportParse = { ok: true; sube: string | null; days: ModposImportDay[] } | { ok: false; error: string };

const kurus = (v: number) => Math.round(v * 100);
const tl = (k: number) => k / 100;

/** Dosyanın metni → günler (tarihe göre sıralı) ya da ilk hatanın Türkçe metni (gün ve alanıyla) */
export function parseModposImport(text: string): ModposImportParse {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Dosya JSON değil (ModPOS geçmişinin gunler.json dosyası beklenir)" };
  }
  const file = fileSchema.safeParse(raw);
  if (!file.success) return { ok: false, error: file.error.issues[0]?.message ?? "Dosyanın biçimi tanınmadı" };
  const seen = new Set<string>();
  const days: ModposImportDay[] = [];
  for (const [i, item] of file.data.days.entries()) {
    const d = daySchema.safeParse(item);
    if (!d.success) {
      const issue = d.error.issues[0];
      const at = typeof (item as { date?: unknown })?.date === "string" ? (item as { date: string }).date : `${i + 1}. gün`;
      return { ok: false, error: `${at}: ${issue?.path.join(".") || "gün"} · ${issue?.message ?? "geçersiz"}` };
    }
    const v = d.data;
    if (seen.has(v.date)) return { ok: false, error: `${v.date}: aynı gün iki kez var` };
    seen.add(v.date);
    const paid = [v.kart, v.nakit, v.yemek, v.online, v.diger].reduce((a, x) => a + kurus(x), 0);
    if (v.ciro !== undefined && kurus(v.ciro) !== paid) {
      return { ok: false, error: `${v.date}: ciro (${v.ciro}) ödemelerin toplamını (${tl(paid)}) tutmuyor` };
    }
    days.push({
      date: v.date,
      zNo: v.zNo?.trim() || null,
      receipts: v.fis ?? null,
      cash: tl(kurus(v.nakit)),
      card: tl(kurus(v.kart)),
      mealCard: tl(kurus(v.yemek)),
      online: tl(kurus(v.online)),
      other: tl(kurus(v.diger)),
      discounts: v.indirim === null || v.indirim === undefined ? null : tl(kurus(v.indirim)),
      offRevenue: tl(kurus(v.odenmez) + kurus(v.ikram)),
      vat: v.kdv?.length ? v.kdv.map((l) => ({ rate: l.rate, total: tl(kurus(l.base) + kurus(l.vat)), vat: tl(kurus(l.vat)) })) : null,
    });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  return { ok: true, sube: file.data.sube?.trim() || null, days };
}

/** Günün önizlemedeki yeri */
export type ModposImportClass =
  /** Panelde o gün için hiçbir şey yok: kasaya bu gider */
  | "yeni"
  /** Daha önce içe aktarılmış: yeni dosyanın rakamı geçer */
  | "guncel"
  /** Günün kasa raporu var: saklanır, kasaya rapor gider */
  | "rapor"
  /** Raporsuz günün kapanmış föyü var: saklanır, kasaya föy gider */
  | "foy"
  /** Geçiş günü ya da sonrası: AsilPOS'un, alınmaz */
  | "gecis"
  /** Geçiş gününden 400 günden eski: uç hiç okumaz, alınmaz */
  | "eski";

export interface ModposImportPreview {
  /** Yazılacak günler (gecis ve eski hariç) */
  write: ModposImportDay[];
  counts: Record<ModposImportClass, number>;
  /** Yazılacak günlerin aralığı (yoksa null) */
  from: string | null;
  to: string | null;
  /** Kasaya gidecek (yeni + guncel) günlerin cirosu, ödenmezi ve indirimi (TL) */
  ciro: number;
  odenmez: number;
  indirim: number;
  /** Örnek tarihler (her sınıftan ilk birkaç) */
  samples: Partial<Record<ModposImportClass, string[]>>;
}

const SAMPLE = 5;

/**
 * Önizleme: her gün tek sınıfta. `existing`: şubenin pencere içindeki kasa raporu günleri, kapanmış föy günleri ve
 * önceden içe aktarılmış günler. Geçiş günü yoksa pencere sınırı yok (uç geçiş günü girilene kadar hiç okumaz).
 */
export function previewModposImport(
  days: readonly ModposImportDay[],
  switchDay: string | null,
  existing: { reports: ReadonlySet<string>; sheets: ReadonlySet<string>; imported: ReadonlySet<string> },
): ModposImportPreview {
  const counts: Record<ModposImportClass, number> = { yeni: 0, guncel: 0, rapor: 0, foy: 0, gecis: 0, eski: 0 };
  const samples: Partial<Record<ModposImportClass, string[]>> = {};
  const window = switchDay ? modposWindow(switchDay) : null;
  const write: ModposImportDay[] = [];
  let ciro = 0;
  let odenmez = 0;
  let indirim = 0;
  for (const d of days) {
    const cls: ModposImportClass =
      window && d.date > window.to
        ? "gecis"
        : window && d.date < window.from
          ? "eski"
          : existing.reports.has(d.date)
            ? "rapor"
            : existing.sheets.has(d.date)
              ? "foy"
              : existing.imported.has(d.date)
                ? "guncel"
                : "yeni";
    counts[cls]++;
    const list = samples[cls] ?? (samples[cls] = []);
    if (list.length < SAMPLE) list.push(d.date);
    if (cls === "gecis" || cls === "eski") continue;
    write.push(d);
    if (cls === "yeni" || cls === "guncel") {
      ciro += [d.card, d.cash, d.mealCard, d.online, d.other].reduce((a, x) => a + kurus(x), 0);
      odenmez += kurus(d.offRevenue);
      indirim += kurus(d.discounts ?? 0);
    }
  }
  return {
    write,
    counts,
    from: write[0]?.date ?? null,
    to: write.at(-1)?.date ?? null,
    ciro: tl(ciro),
    odenmez: tl(odenmez),
    indirim: tl(indirim),
    samples,
  };
}

/** Önizlemenin ve onayın aynı dosya olduğunu gösteren parmak izi girdisi (sunucu sha256'sını alır) */
export function modposImportFingerprintInput(branchId: string, days: readonly ModposImportDay[]): string {
  return JSON.stringify([branchId, days]);
}

