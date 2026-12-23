"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { cozHata, zMetin } from "@/lib/dil/hata";
import { stokHata } from "@/lib/stok-hata-metin";
import { lineSuggestionView, type LineSuggestionView } from "@/lib/invoice-line-ai";
import { requireAdmin } from "@/server/auth/dal";
import { applicableLink, dismissInvoiceLine, lineAiIngredients, suggestInvoiceLine } from "@/server/invoice-line-ai";
import { istekDili } from "@/server/dil";
import type { AiErrorCode } from "@/server/ai/run";

import { logActivity } from "./log";
import { saveProductLink } from "./parasut";
import { attempt, UserError } from "./util";

/*
 * Fatura kalemine yapay zekâ önerisi (ST1-AI; docs/STOK-DEFTERI.md › Fatura kalemine öneri): Bekleyen girişler ve Paraşüt
 * ekranının düğmeleri. Yalnız yönetici. "Öner" ve "Hepsini tara" yalnız öneriyi saklar; "Uygula" var olan bağlama
 * eylemini (saveProductLink: bağlantı, alınan miktar, fiyat ve fiyat onayı akışı aynen) saklı önerinin değerleriyle
 * çağırır; "Yok say" yalnız kartı kaldırır.
 */

const keySchema = z.string().min(1, zMetin(stokHata, (m) => m.kalemGerekli)).max(600);

export type SuggestLineOutcome = { ok: true; cached: boolean; dismissed: boolean; view: LineSuggestionView } | { ok: false; code: AiErrorCode; message: string };

/**
 * Bir kalemi sorar (saklı önerisi varsa yeniden sormaz, ücretlenmez). Sayfayı yenilemez: kart dönen görünümle güncellenir,
 * "Hepsini tara" bitince ekran ayrı istekte yeniler. Kapı ve servis hataları `ok: false` ile döner (ekran "Hepsini
 * tara"yı sınırda ya da kapalıyken durdurur). Yok sayılmış kalemde `dismissed: true`: ekran kartı yeniden açmaz
 */
export async function suggestInvoiceLineAi(productKey: string) {
  return attempt(async (): Promise<SuggestLineOutcome> => {
    const me = await requireAdmin("isletme");
    const key = keySchema.parse(productKey);
    const r = await suggestInvoiceLine({ productKey: key, userId: me.id });
    const dil = await istekDili();
    if (!r.ok) return { ...r, message: cozHata(r.message, dil) };
    const ingredients = await lineAiIngredients();
    if (!r.cached) {
      const kayit = lineSuggestionView(r.stored, ingredients, "tr");
      await logActivity(me, "Fatura kalemi için yapay zekâ önerisi", `${r.stored.suggestion?.productName ?? key}: ${kayit.text}${kayit.strong ? " · güçlü modelle" : ""}`); // dil-sabit: işlem geçmişi
    }
    return { ok: true, cached: r.cached, dismissed: r.dismissed, view: lineSuggestionView(r.stored, ingredients, dil) };
  });
}

/** "Uygula": saklı önerinin hammaddesi ve çarpanıyla var olan bağlama eylemi (onay penceresi ekranda) */
export async function applyInvoiceLineSuggestion(productKey: string) {
  return attempt(async () => {
    await requireAdmin("isletme");
    const key = keySchema.parse(productKey);
    const input = await applicableLink(key);
    const r = await saveProductLink(input);
    if (!r.ok) throw new UserError(r.error);
    return { ...r.data, productName: input.productName };
  });
}

/** "Yok say": kart kalkar; öneri silinmez (aynı kalem yeniden ücretlenmesin) */
export async function dismissInvoiceLineSuggestion(productKey: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const key = keySchema.parse(productKey);
    if (await dismissInvoiceLine(key)) await logActivity(me, "Fatura kalemi önerisi yok sayıldı", key.slice(0, 200));
    refresh();
    return null;
  });
}
