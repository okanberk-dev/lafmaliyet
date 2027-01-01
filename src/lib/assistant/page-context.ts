/*
 * Panel asistanının sayfa bağlamı (saf; tarayıcı ve sunucu birlikte kullanır, tests/asistan-gelismis.test.ts;
 * docs/ASISTAN.md › Sayfa bağlamı). Asistan açık olan ekranı bilir:
 *
 * - Tarayıcı her soruda açık ekranın yolunu (`/panel/kasa`), adresteki seçili ayı (`?ay=2026-11`) ya da günü
 *   (`?gun=2026-11-24`) ve ekranın çizildiği şubeyi (`branch`: kabuğun seçicisinin değeri, "hepsi" ya da şube kimliği)
 *   gönderir (`page`); başka bir şey gitmez (sorgunun geri kalanı, #çapa, başlık yok).
 * - Sunucu bundan tek kısa satır yazar (pageContextLine) ve sistem isteminin DEĞİŞKEN bloğuna, önbellek işaretinden
 *   SONRA ekler: araçlar + sabit istem bayt bayt aynı kalır, önbellekten okunur (loop.ts › assistantParams). Şube o
 *   bloğun kendi satırındadır: araçlar açık ekranın şubesiyle okur (screenBranch; tanınmayan ya da kapalı şube gelirse
 *   çerezdeki seçim). Çerez sekmeler arasında ortak olduğu için şube ekrandan okunur: başka sekmede seçici değişince
 *   bu sekmenin asistanı gördüğünden başka şubeyi okumasın.
 * - Asistan boşken o ekrana özel 3–4 öneri çipi (suggestionsFor; en uzun eşleşen yol, yoksa genel liste).
 *
 * Yol yalnız panelin kendi biçimindeyse kabul edilir (küçük harf, rakam, tire; en çok 120 karakter); ekranın adı
 * menüden gelir (mobileTitleFor), istemciden gelen hiçbir metin isteme olduğu gibi yazılmaz.
 */

import { z } from "zod";

import { mobileTitleFor } from "@/components/panel/nav";
import { ALL_BRANCHES, type BranchRow, type BranchScope } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { anaParaBiriminde } from "@/lib/ekran-para";

import { sohbetMetin } from "./sohbet-metin";

const PATH = /^\/panel(?:\/[a-z0-9-]{1,40}){0,4}$/;
/** Şube kimliği ya da "hepsi" (src/lib/branches.ts: küçük harf, rakam, tire) */
const BRANCH = /^[a-z][a-z0-9-]{1,23}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** İstekteki sayfa bilgisi (isteğe bağlı; bozuksa istek reddedilmez, alan düşer: assistantRequest) */
export const assistantPage = z
  .object({
    path: z.string().max(120).regex(PATH),
    month: z.string().regex(MONTH).optional(),
    day: z.string().regex(DAY).optional(),
    /** Açık ekranın şubesi (kabuğun seçicisi); sunucu bilinen etkin şubeyse kullanır (screenBranch) */
    branch: z.string().regex(BRANCH).optional(),
  })
  .strict();

export type AssistantPage = z.output<typeof assistantPage>;

/**
 * Tarayıcının adresinden sayfa bilgisi (yol + ?ay / ?gun) ve ekranın şubesi (kabuğun çizdiği seçim; verilmezse ya da
 * biçimi bozuksa alan yok); panelin dışındaysa null
 */
export function pageFromLocation(pathname: string, search: string, branch?: string | null): AssistantPage | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (!PATH.test(path)) return null;
  const q = new URLSearchParams(search);
  const month = q.get("ay") ?? undefined;
  const day = q.get("gun") ?? undefined;
  return { path, ...(month && MONTH.test(month) ? { month } : {}), ...(day && DAY.test(day) ? { day } : {}), ...(branch && BRANCH.test(branch) ? { branch } : {}) };
}

/**
 * Açık ekranın şubesi sunucuda: "hepsi" ya da kütükte etkin bir şubenin kimliği; değilse (gelmedi, tanınmıyor, kapalı)
 * null: çerezdeki seçim geçerli. Yetki vermez (asistan yalnız yöneticinin; seçim yalnız okumayı süzer)
 */
export function screenBranch(raw: string | null | undefined, branches: readonly Pick<BranchRow, "id" | "active">[]): BranchScope | null {
  if (!raw) return null;
  // yönetici-kapsamı: sube yalnız ekranın seçimi; "hepsi"yi sunucu kişinin kümesine çevirir (branch-scope.ts)
  if (raw === ALL_BRANCHES) return ALL_BRANCHES;
  return branches.some((b) => b.id === raw && b.active) ? raw : null;
}

// dil-sabit: model okur
const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

const monthText = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const dayText = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

/**
 * Değişken bağlamın sayfa satırı: ekranın menüdeki adı ve yolu, varsa ekranda seçili ay ya da gün. Sayfa yoksa boş.
 * "Bu", "buradaki" gibi sorular bu ekranı kastedebilir; soruda başka bir dönem ya da şube geçiyorsa o geçerlidir.
 * `sinirli`: şubelerle sınırlı yöneticide menüde olmayan adresin (kapsam dışı sayfası) adı işletmeninki değil
 */
export function pageContextLine(page: AssistantPage | null | undefined, sinirli = false): string {
  if (!page) return "";
  const parsed = assistantPage.safeParse(page);
  if (!parsed.success) return "";
  const p = parsed.data;
  const screen = mobileTitleFor(p.path, sinirli ? "Panel" : undefined);
  // dil-sabit: model okur
  const period = [p.month ? `ekranda seçili ay: ${monthText(p.month)}` : null, p.day ? `seçili gün: ${dayText(p.day)}` : null].filter(Boolean).join(", ");
  // dil-sabit: model okur
  return `Yöneticinin açık ekranı: ${screen} (${p.path})${period ? `; ${period}` : ""}. "Bu", "burada" gibi sorular bu ekranı ve dönemi kastediyor olabilir; soruda başka dönem ya da şube geçiyorsa onu kullan.`;
}

/** Ekrana özel öneriler: yol öneki → 3–4 soru. Sıra önemsiz; en uzun eşleşen önek kazanır. Soru kişinin dilinde gider */
const ekranOnerileri = (dil: Dil, liste: "oneriler" | "sinirliOneriler" = "oneriler"): { path: string; items: readonly string[] }[] => Object.entries(sohbetMetin(dil)[liste]).map(([path, items]) => ({ path, items }));
export const PAGE_SUGGESTIONS: readonly { path: string; items: readonly string[] }[] = ekranOnerileri("tr");

/** Ekranın eşleşmediği yerde (ya da sayfa bilinmezken) */
export const DEFAULT_SUGGESTIONS: readonly string[] = sohbetMetin.tr.genelOneriler;

/**
 * Müdürün önerileri (AS1-6): ekrandan bağımsız, yalnız asistanının yanıtlayabildiği okuma ve tanıtım soruları (ciro, kâr,
 * gün sonu, bekleyen işler ona açık araç değil)
 */
export const MANAGER_SUGGESTIONS: readonly string[] = sohbetMetin.tr.mudurOnerileri;

/**
 * Açık ekranın önerileri: en uzun eşleşen yol (alt sayfa da: /panel/urunler/12 → Ürünler); "/panel" yalnız tam eşleşir.
 * Müdürde her ekranda MANAGER_SUGGESTIONS. Şubelerle sınırlı yöneticide kendi listesi (`sinirliOneriler`: konusu ona kapalı
 * ekranda genel liste); ekran yabancı para birimli şubedeyse (`para`) hep genel liste, ödeme ve stok araçları orada kapalı
 */
export function suggestionsFor(pathname: string | null | undefined, rol: "admin" | "manager" | "sinirli" = "admin", dil: Dil = "tr", para?: string | null): readonly string[] {
  if (rol === "manager") return sohbetMetin(dil).mudurOnerileri;
  if (!pathname || (rol === "sinirli" && !anaParaBiriminde(para))) return sohbetMetin(dil).genelOneriler;
  const path = pathname.length > 1 ? pathname.replace(/[?#].*$/, "").replace(/\/+$/, "") : pathname;
  let best: (typeof PAGE_SUGGESTIONS)[number] | null = null;
  for (const s of ekranOnerileri(dil, rol === "sinirli" ? "sinirliOneriler" : "oneriler")) {
    const hit = s.path === "/panel" ? path === "/panel" : path === s.path || path.startsWith(`${s.path}/`);
    if (hit && (!best || s.path.length > best.path.length)) best = s;
  }
  return best?.items ?? sohbetMetin(dil).genelOneriler;
}
