import type { Tone } from "@/components/ui/badge";
import { isStarted, listState, nowBusinessMinute, type ChecklistLite, type ListState } from "@/lib/checklists";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";

import { kontrolMetin } from "./kontrol-metin";

/** Kontrol listesi kartlarının rozeti: Tamam, sorun, Gecikti, Sonra, ilerleme ya da Yapılmadı */
export function listBadge(l: ChecklistLite, state: ListState, dil: Dil = "tr"): { tone: Tone; text: string } {
  const m = kontrolMetin(dil);
  const { num } = ortakBicim(dil);
  const open = l.run?.issues.filter((x) => x.open).length ?? 0;
  if (state === "done") return open ? { tone: "amber", text: m.sorun(num(open)) } : { tone: "green", text: m.tamam };
  if (state === "overdue") return { tone: "amber", text: m.gecikti };
  if (state === "before") return { tone: "gray", text: m.sonra };
  if (state === "missed") return isStarted(l) ? { tone: "amber", text: m.eksik(num(l.run!.required - l.run!.done)) } : { tone: "red", text: m.yapilmadi };
  return { tone: "blue", text: `${num(l.run?.done ?? 0)} / ${num(l.run?.required ?? l.required)}` };
}

/** Bugünün listesinin durumu (şimdiki saatle) */
export const todayState = (l: ChecklistLite, now: Date) => listState(l, nowBusinessMinute(now), false);
