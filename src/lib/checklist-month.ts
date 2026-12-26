// Kontrol listelerinin aylık denetim raporu (docs/KONTROL-LISTELERI.md › Aylık PDF): ayın her günü, o gün beklenen
// listeler; her maddenin yanıtı, işaretleyen, saat ve fotoğraf; eksik ve doldurulmamış günler, kafenin kapalı olduğu
// günler. Saf: veriyi src/server/checklists/month-pdf.ts okur ve çizer; tests/kontrol-aylik.test.ts sınar.

import { dilYereli, type Dil } from "@/lib/dil";
import { listeAyMetin } from "./checklist-month-metin";
import { rangeText, timeTR, valueText, type AnswerLite, type ChecklistItemSnap, type RunLite } from "./checklists";
import { monthTitle } from "./closed-period";

/** Geçmişin bir günündeki bir liste (src/server/checklists/store.ts HistoryList'in okunan kısmı) */
export interface MonthListInput {
  lite: { name: string; opensAt: string; dueAt: string; run: RunLite | null };
  run: { completedAt: string | null; completedByName: string | null } | null;
  items: ChecklistItemSnap[];
  answers: AnswerLite[];
}

export interface MonthItemRow {
  label: string;
  section: string | null;
  /** "Tamam", "6 °C (0–4 °C) · aralık dışı", "Sorun var: su kaçırıyor", "Yanıtsız" */
  answer: string;
  /** Sorun ya da aralık dışı */
  issue: boolean;
  /** Zorunlu ve yanıtsız */
  missing: boolean;
  by: string | null;
  /** Türkiye saati "HH:MM" */
  time: string | null;
  /** Fotoğraf: Var (çekildi; 60 gün sonra dosyası silinse de), Yok (fotoğraflı madde, çekilmedi), boş (fotoğrafsız madde) */
  photo: "Var" | "Yok" | null;
}

export type MonthListState = "complete" | "partial" | "missing";

export interface MonthListBlock {
  name: string;
  /** "08:00–10:30" */
  window: string;
  state: MonthListState;
  /** "Tamamlandı 09:12 · Selin", "Eksik: 3 madde", "Doldurulmadı" */
  stateText: string;
  items: MonthItemRow[];
}

export interface MonthDay {
  day: string;
  /** Kafe kapalı işaretli (özel günlerin "kapalı" satırı): beklenen liste eksik sayılmaz */
  closed: boolean;
  lists: MonthListBlock[];
}

export interface MonthReport {
  month: string;
  title: string;
  branch: string;
  days: MonthDay[];
  totals: { expected: number; complete: number; partial: number; missing: number; closedDays: number; issues: number; photos: number };
  /** Eksik ya da doldurulmamış listesi olan günler (kapalı günler hariç), eskiden yeniye */
  gaps: { day: string; lists: string[] }[];
}

function answerText(item: ChecklistItemSnap, a: AnswerLite, dil: Dil = "tr"): string {
  const m = listeAyMetin(dil);
  const note = a.note?.trim() ? `: ${a.note.trim()}` : "";
  if (item.type === "number" && a.value !== null) {
    const range = rangeText(item, dil);
    return `${valueText(item, a.value, dil)}${range ? ` (${range})` : ""}${a.status === "issue" ? m.aralikDisi : ""}${note}`;
  }
  if (item.type === "text") return a.textValue?.trim() || (a.status === "issue" ? m.sorunVar(note) : m.notYazilmadi);
  return a.status === "issue" ? m.sorunVar(note) : m.tamam(a.note?.trim() ? ` (${a.note.trim()})` : "");
}

/** Bir günün bir listesi: madde madde yanıt ve listenin durumu */
export function listBlock(l: MonthListInput, dil: Dil = "tr"): MonthListBlock {
  const m = listeAyMetin(dil);
  const answers = new Map(l.answers.map((a) => [a.itemId, a]));
  const items = l.items.map((item): MonthItemRow => {
    const a = answers.get(item.id);
    if (!a) return { label: item.label, section: item.section, answer: item.required ? m.yanitsiz : m.yanitsizIstegeBagli, issue: false, missing: item.required, by: null, time: null, photo: item.type === "photo" ? "Yok" : null }; // dil-sabit: iç değer, belgede m.var / m.yok yazılır
    return {
      label: item.label,
      section: item.section,
      answer: answerText(item, a, dil),
      issue: a.status === "issue",
      missing: false,
      by: a.by,
      time: timeTR(a.at),
      photo: a.photoAt || a.photoId ? "Var" : item.type === "photo" ? "Yok" : null, // dil-sabit: iç değer, belgede m.var / m.yok yazılır
    };
  });
  const window = `${l.lite.opensAt}–${l.lite.dueAt}`;
  const r = l.lite.run;
  if (!r || !l.answers.length) return { name: l.lite.name, window, state: "missing", stateText: m.doldurulmadi, items };
  if (r.complete) {
    const at = l.run?.completedAt ?? r.completedAt ?? r.lastAt;
    const who = l.run?.completedByName ?? r.contributors[r.contributors.length - 1] ?? null;
    return { name: l.lite.name, window, state: "complete", stateText: [m.tamamlandi, at ? timeTR(at) : null, who].filter(Boolean).join(" · "), items };
  }
  const left = r.missing.length || items.filter((i) => i.missing).length;
  return { name: l.lite.name, window, state: "partial", stateText: m.eksikMadde(left), items };
}

/**
 * Ayın raporu. `days`: geçmişin günleri (herhangi bir sırada; rapor eskiden yeniye), `closedDays`: kafenin kapalı işaretli
 * günleri. Kapalı günde doldurulmamış liste eksik sayılmaz ("Kafe kapalıydı"); doldurulmuşsa olduğu gibi yazılır.
 */
export function buildMonthReport(input: { month: string; branch: string; days: { day: string; lists: MonthListInput[] }[]; closedDays: readonly string[] }, dil: Dil = "tr"): MonthReport {
  const m = listeAyMetin(dil);
  const closed = new Set(input.closedDays);
  const totals = { expected: 0, complete: 0, partial: 0, missing: 0, closedDays: 0, issues: 0, photos: 0 };
  const gaps: MonthReport["gaps"] = [];
  const days = [...input.days]
    .filter((d) => d.day.slice(0, 7) === input.month)
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((d): MonthDay => {
      const isClosed = closed.has(d.day);
      const lists = d.lists.map((l) => listBlock(l, dil)).filter((b) => !(isClosed && b.state === "missing"));
      if (isClosed) totals.closedDays++;
      const open: string[] = [];
      for (const b of lists) {
        totals.expected++;
        totals[b.state]++;
        totals.issues += b.items.filter((i) => i.issue).length;
        totals.photos += b.items.filter((i) => i.photo === "Var").length; // dil-sabit: iç değer, belgede m.var / m.yok yazılır
        if (b.state !== "complete") open.push(`${b.name} (${b.state === "missing" ? m.doldurulmadi2 : b.stateText.toLocaleLowerCase(dilYereli(dil))})`);
      }
      if (open.length) gaps.push({ day: d.day, lists: open });
      return { day: d.day, closed: isClosed, lists };
    });
  return { month: input.month, title: monthTitle(input.month, dil), branch: input.branch, days, totals, gaps };
}

/** PDF'in dosya adı, belgenin (şubenin) dilinde: kontrol-listeleri-2026-10-marina.pdf */
export const monthPdfName = (month: string, branchId: string | null, dil: Dil = "tr") => `${dil === "en" ? "checklists" : "kontrol-listeleri"}-${month}${branchId ? `-${branchId}` : ""}.pdf`;
