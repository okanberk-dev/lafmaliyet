/*
 * Panel asistanının seçenekli sorusu (saf; tarayıcı ve sunucu ortak kullanır; tests/asistan-netlestirme.test.ts;
 * docs/ASISTAN-ISLEMLER.md › Netleştirme). İşlem aracı belirsizlikte (panelde "Tümü" seçili, ad iki kayda uyuyor, "cuma"
 * hafta sınırında, "her ay mı yalnız bu ay mı") kart açmaz, tek tip soru döndürür: asistana metni gider, kullanıcının
 * ekranında yanıtın altında seçenek düğmeleri çıkar. Düğme bir soru göndermekten başka iş yapmaz (hiçbir şey yazmaz).
 *
 * Seçenekleri sunucu yazar, yalnız kartın zaten okuduğu kayıtlardan (yöneticinin gördüğü adlar, günler, fatura tutarı).
 * Kişi başına ücret, maaş hatırlatıcısının tutarı, e-posta ve vergi numarası seçeneğe yazılmaz: seçenek metni asistana da
 * gider (docs/CLAUDE-BAGLANTISI.md).
 */

import type { Dil } from "@/lib/dil";

import { sohbetMetin } from "./sohbet-metin";

export interface QuestionOption {
  /** Düğmenin yazısı */
  label: string;
  /** Dokununca kullanıcının yanıtı olarak giden metin; asistan aynı aracı bununla yeniden çağırır */
  value: string;
}

export interface Question {
  /** Belirsiz olan alan: işlem aracının alanı ("sube", "kisi", "boy", "fatura", "gun", "tekrar"…) */
  field: string;
  /** Düğmelerin başlığı: tek kısa soru ("Hangi şube?") */
  text: string;
  options: QuestionOption[];
  /** Yanıt seçeneklerle sınırlı değil: liste uzun olduğu için kısaltıldı ya da yanıt yazıyla verilir */
  free?: boolean;
}

/** Bir soruda en çok bu kadar seçenek; fazlası yazılmaz, soru `free` olur */
export const QUESTION_OPTIONS_MAX = 8;
const TEXT_MAX = 160;
const LABEL_MAX = 160;

const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= max;

/** Biçimi doğru soru mu (akıştan ya da sessionStorage'dan gelen; bozuk olan çizilmez) */
export function isQuestion(v: unknown): v is Question {
  if (!v || typeof v !== "object") return false;
  const q = v as Record<string, unknown>;
  if (!isText(q.field, 40) || !isText(q.text, TEXT_MAX) || !Array.isArray(q.options) || q.options.length > QUESTION_OPTIONS_MAX) return false;
  if (q.free !== undefined && typeof q.free !== "boolean") return false;
  if (!q.options.length && q.free !== true) return false;
  return q.options.every((o: unknown) => {
    const x = o as Record<string, unknown> | null;
    return !!x && typeof x === "object" && isText(x.label, LABEL_MAX) && isText(x.value, LABEL_MAX);
  });
}

/** sessionStorage'dan okunan soru: biçimi bozuksa yok */
export const restoreQuestion = (v: unknown): Question | undefined =>
  isQuestion(v) ? { field: v.field, text: v.text, options: v.options.map((o) => ({ label: o.label, value: o.value })), ...(v.free ? { free: true } : {}) } : undefined;

/** Düğmelerin altındaki söz: yanıt seçeneklerle sınırlı değilse ne yazılacağı. Faturayı tedarikçinin adı ayırmaz */
export const freeAnswerText = (q: Pick<Question, "field" | "free">, dil: Dil = "tr"): string | null =>
  q.free ? sohbetMetin(dil).soru[q.field === "fatura" ? "yokFatura" : "yokAd"] : null;

/** Geçmişte sorunun satırı bununla başlar (sunucu "bu daha önce soruldu mu"yu buradan anlar) */
// dil-sabit: model okur; iki dilde aynı işaret
export const QUESTION_MARK = "[Seçenekli soru:";

/** Sonraki isteğin geçmişine giden kısa satır: asistan sorduğu seçenekleri bilsin ("ilki" denince hangisi olduğunu) */
export const questionLine = (q: Question): string => `${QUESTION_MARK} ${q.text}${q.options.length ? ` ${q.options.map((o) => o.value).join(" / ")}` : ""}]`;

/**
 * Kişinin iletisi, asistanın önceki turundaki seçenekli sorunun düğmesi mi (metni kayıttaki ad olabilir, kişinin sözü sayılmaz).
 * İlk işaretten sonrasına bakılır: işareti taşıyan bir seçenek adı öncekileri gizleyemez
 */
export const secenekDugmesiMi = (asistanTuru: string, ileti: string): boolean => {
  const at = asistanTuru.indexOf(QUESTION_MARK);
  return at >= 0 && asistanTuru.slice(at).includes(ileti.trim());
};
