import { CornerDownRight } from "lucide-react";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { freeAnswerText, type Question } from "@/lib/assistant/question";

import { pencereMetin } from "./pencere-metin";

/** Dokununca soru ya da yanıt olarak giden düğmeler. Yazı React metnidir (HTML yok); dokunma alanı telefonda 44 px */
function Chips({ items, onPick, disabled, label, component }: { items: readonly { label: string; value: string }[]; onPick: (q: string) => void; disabled?: boolean; label: string; component: string }) {
  return (
    <ul aria-label={label} className="flex flex-wrap gap-2 pt-1" data-component={component}>
      {items.map((q) => (
        <li key={q.value} className="min-w-0">
          <button
            type="button"
            onClick={() => onPick(q.value)}
            disabled={disabled}
            className="inline-flex min-h-9 max-w-full cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-left text-[13px] leading-5 text-ink-soft ring-1 ring-line hover:bg-panel hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:opacity-50 max-lg:min-h-11 max-lg:px-3.5 max-lg:text-[15px] pointer-coarse:min-h-11"
          >
            <CornerDownRight className="size-3.5 shrink-0 text-ink-quiet" aria-hidden="true" />
            <span className="min-w-0 break-words">{q.label}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Yanıtın altındaki takip önerileri (src/lib/assistant/followups.ts; docs/ASISTAN.md › Takip önerileri): modelin aynı
 * yanıtta önerdiği 2–3 kısa soru. Dokununca soru olarak gider. Sade: zemin yok, ince çizgi, ikincil yazı rengi.
 */
export function FollowupChips({ items, onPick, disabled }: { items: readonly string[]; onPick: (q: string) => void; disabled?: boolean }) {
  const m = useMetin(pencereMetin).yanit;
  if (!items.length) return null;
  return <Chips items={items.map((q) => ({ label: q, value: q }))} onPick={onPick} disabled={disabled} label={m.onerilenSorular} component="followups" />;
}

/**
 * İşlem aracının seçenekli sorusu (src/lib/assistant/question.ts; docs/ASISTAN-ISLEMLER.md › Netleştirme): seçenekleri
 * sunucu yazar. Dokununca seçenek kullanıcının yanıtı olarak gider; hiçbir şey yazmaz (kart yine onay bekler). Soruyu
 * asistanın metni sorar, düğmelerin başlığı ekran okuyucuya. Yanıt seçeneklerle sınırlı değilse altında söylenir
 */
export function QuestionChips({ question, onPick, disabled }: { question: Question; onPick: (q: string) => void; disabled?: boolean }) {
  const dil = useDil();
  if (!question.options.length) return null;
  const free = freeAnswerText(question, dil);
  return (
    <>
      <Chips items={question.options} onPick={onPick} disabled={disabled} label={question.text} component="question" />
      {free ? <p className="text-[12.5px] leading-5 text-ink-mute max-lg:text-[14px] max-lg:leading-6">{free}</p> : null}
    </>
  );
}
