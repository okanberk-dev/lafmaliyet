import "server-only";

// yönetici-kapsamı: kapali dosya: panel asistanı şubelerle sınırlı yöneticiye kapalı (K12)

import { asc } from "drizzle-orm";
import { z } from "zod";

import { DegisiklikYokReddi } from "@/lib/assistant/ask";
import { onizlemeMetin } from "@/lib/assistant/onizleme-metin";
import { businessDate } from "@/lib/cash-report";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { miktarBirimi } from "@/lib/dil/birim";
import { cleanName, ToolInputError } from "@/lib/mcp/answers/common";
import { longDateTR, todayTR } from "@/lib/reminders";
import { loadClosedPeriods } from "@/server/closed-period";
import { getDb, schema as s } from "@/server/db";

import { pickByName } from "./resolve";
import type { PreviewCtx } from "./types";

/*
 * Önizleme dosyalarının (preview.ts, *-onizleme.ts) ortak yardımcıları: kartın dili, günü, metin temizliği, kapalı ay,
 * hammaddeyi adıyla bulmak.
 * SALT OKUR.
 */

export const NO_CHANGE = (what: string) => new ToolInputError(`${what}; değişiklik yok, kart açılmadı.`);
/** Aynı neden, kişinin dilinde ve kişiye gösterilebilir (`ne`: redMetin) */
export const degisiklikYok = (ne: string, dil: Dil = "tr") => new DegisiklikYokReddi(onizlemeMetin(dil).degisiklikYok(ne));

/**
 * Kartın yazısı ve biçimleri, kartın dilinde (docs/DIL.md › Onay kartları). Hangi kaydın seçildiği, `args` ve `before` bunu
 * okumaz: iki dilin kartı aynı işi yapar. `ToolInputError` ve `QuestionError`ın ilk metnini yalnız model okur ve Türkçedir;
 * kişiye de olduğu gibi gösterilebilen neden kataloğun metniyle `KartReddi`dir (ask.ts).
 */
export function yazi(dil: Dil = "tr") {
  const m = onizlemeMetin(dil);
  const f = bicim(dil);
  return {
    ...f,
    dil,
    m,
    e: m.etiket,
    dateTR: f.tarih,
    yesNo: (v: boolean) => (v ? m.evet : m.hayir),
    dayText: (date: string) => `${longDateTR(date, dil)} ${date.slice(0, 4)}`,
    miktar: (n: number, unit: string) => miktarBirimi(f.num(n, 3), unit, dil),
  };
}

/**
 * Kartın "bugün"ü İŞ GÜNÜDÜR (05:00'te döner; businessDate): gece 02:00'de istenen ödemenin, giderin ve kartın günü
 * dündür, kasa ve zayi gibi. "İleri tarih olamaz" sınırı takvim günüdür (latestDay): gece yarısından sonra takvim
 * tarihiyle yazılan ödeme ya da gider reddedilmez.
 */
export const today = (ctx: PreviewCtx) => businessDate(ctx.now);
export const latestDay = (ctx: PreviewCtx) => todayTR(ctx.now);
/** Para etkisinin ayı: "2026-11" → etiket "Kasım 2026" (satırın kendisi ayı ayrıca taşır) */
export const monthOf = (date: string) => date.slice(0, 7);

export const zYm = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

/**
 * Modelin yazdığı serbest metin, kartta görünen ve yazılan AYNI olsun diye temizlenir (kırpılmaz; uzunluk girdi
 * şemasında): denetim, sıfır genişlikli ve yön değiştiren karakterler ile satır sonları boşluğa. Boş kalırsa null
 */
export const plainText = (v: string | undefined | null): string | null => (v ? cleanName(v, Number.POSITIVE_INFINITY) || null : null);

/** Kaydın şubesinin adı; şubesizde "İşletme geneli" */
export const hatirlaticiSubesi = (x: { branchId: string | null }, ctx: PreviewCtx, dil: Dil) => (x.branchId ? (ctx.branches.find((b) => b.id === x.branchId)?.name ?? x.branchId) : onizlemeMetin(dil).isletmeGeneli);

/** Gün (YYYY-AA-GG) ya da ay (YYYY-AA) kapalı bir aydaysa ayın adı (yoksa null) */
export async function kapaliAy(day: string, dil: Dil): Promise<string | null> {
  const ay = monthOf(day);
  return Object.hasOwn((await loadClosedPeriods()).months, ay) ? bicim(dil).monthLabel(ay) : null;
}

/** Kartın `before`'unda: kart açılırken ay kapalıydı (kart iki kez sordu); yazılmamışsa açık sayılır */
export const ayHali = z.object({ kapali: z.boolean().optional() });

/** Ay kart açıkken kapandıysa neden: kart kapanmış ayın sorusunu sormadan açılmıştı. Ay sonradan açıldıysa kart geçerli kalır */
export async function ayKapandi(day: string, before: z.output<typeof ayHali>, dil: Dil): Promise<string | null> {
  const ay = before.kapali ? null : await kapaliAy(day, dil);
  return ay && onizlemeMetin(dil).ay.kapandi(ay);
}

/** Var olan tek hammadde, adıyla (pasifler dahil); birden çok aday varsa sorulur */
export async function hammaddeBul(ad: string, dil: Dil) {
  const rows = await getDb().select().from(s.ingredients).orderBy(asc(s.ingredients.name));
  return pickByName(rows, ad, (r) => r.name, "Hammadde", "Adını ara ile bulun.", { field: "hammadde", text: onizlemeMetin(dil).soru.hammadde }, dil);
}
