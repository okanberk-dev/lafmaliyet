import { cleanName, ToolInputError } from "@/lib/mcp/answers/common";

import { QUESTION_OPTIONS_MAX, type Question, type QuestionOption } from "./question";

/*
 * Netleştirme (docs/ASISTAN-ISLEMLER.md › Netleştirme; docs/planlar/asistan-2.md § 4.4): önizleme belirsizlikte kart açmaz,
 * tek tip `Question` taşıyan bu hatayı verir. Hatanın metni eskisi gibi asistana döner (adaylarla); sohbet ucu soruyu ayrıca
 * ekrana koyar (op-tools.ts → `question` olayı). ToolInputError'un alt sınıfıdır: soruyu bilmeyen çağıran (sesli kanal) metni okur.
 * Saf: veritabanı ve sır okumaz (araç döngüsünün testleri op-tools.ts'i sunucusuz yükler).
 */
export class QuestionError extends ToolInputError {
  readonly question: Question;
  constructor(message: string, question: Question) {
    super(message);
    this.name = "QuestionError";
    this.question = question;
  }
}

/** Seçenek metni tek satır ve temiz (ad veridir); dokununca aynı metin yanıt olarak gider */
export const option = (text: string, value = text): QuestionOption => ({ label: cleanName(text, 120), value: cleanName(value, 120) });

/** Tek tip soru: aynı seçenek bir kez, en çok QUESTION_OPTIONS_MAX; kısaltıldıysa ya da seçenek yoksa yanıt serbest */
export function question(field: string, text: string, options: readonly QuestionOption[], free = false): Question {
  const all = [...new Map(options.map((o) => [o.value, o])).values()];
  const shown = all.slice(0, QUESTION_OPTIONS_MAX);
  return { field, text, options: shown, ...(free || !shown.length || shown.length < all.length ? { free: true } : {}) };
}

/** Saf denetimden gelen soruyu (hafta sınırı, her ay mı) hataya çevirir; soru yoksa hiçbir şey yapmaz */
export function ask(q: Question | null, message: (options: string) => string): void {
  if (q) throw new QuestionError(message(q.options.map((o) => o.value).join(" / ")), q);
}
