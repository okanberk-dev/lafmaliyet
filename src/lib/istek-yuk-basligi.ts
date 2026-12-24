import { z } from "zod";

import type { Dil } from "./dil";
import { istekBasligi } from "./istek-gorunumu";
import { istekBaslikMetin } from "./istek-notu-metin";
import { karaokeRequestWhen } from "./karaoke/timer-requests";
import { istekTuruMetin } from "./personel-istek-metin";
import { dayMonthTR } from "./reminders";
import type { StaffRequestKind } from "./staff-requests";
import { wasteItemText } from "./waste-requests";

/*
 * İsteğin başlığı, yükü elde olan yerde (telefon bildirimi ve sabah e-postası; sunucu). Zayi, ikram ve karaoke isteğinin
 * Türkçe başlığı kalemi, miktarı ve saati taşır: İngilizcesi onları yükten kurar. Yükün yalnız başlıkta zaten yazan
 * alanları okunur (tutar, neden ve kişi adı yok). Test: tests/dil-istek-gorunumu.test.ts.
 */

const Kalem = z.object({ kind: z.enum(["zayi", "ikram"]), name: z.string(), qty: z.number(), unit: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

/** Türkçede saklanan başlık; İngilizcede yükten, yük okunamazsa ya da öteki türlerde istekBasligi (tür ve gün) */
export function yukluBaslik(r: { kind: StaffRequestKind; title: string; day: string | null; payload: unknown }, dil: Dil): string {
  if (dil === "tr") return r.title;
  if (r.kind === "zayi-gec" || r.kind === "zayi-sil") {
    const p = Kalem.safeParse(r.kind === "zayi-sil" ? (r.payload as { entry?: unknown } | null)?.entry : r.payload);
    const m = istekBaslikMetin(dil);
    if (p.success) return `${(r.kind === "zayi-gec" ? m.gecZayi : m.zayiSilme)[p.data.kind](wasteItemText(p.data, dil))} · ${dayMonthTR(p.data.date, dil)}`;
  }
  const saat = r.kind === "karaoke-sil" ? karaokeRequestWhen(r.payload, dil) : null;
  return saat ? `${istekTuruMetin(dil)[r.kind]} · ${saat}` : istekBasligi(r, dil);
}
