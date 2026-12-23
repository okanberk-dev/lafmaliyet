import type { Dil } from "@/lib/dil";

import { STAFF_FAQ_GROUPS, type staffHelpFor, STAFF_ROUTINE } from "./content";
import { ADIM_EN, BAG_EN, GRUP_EN, MUDUR_EN, SORU_EN } from "./ingilizce";
import { MANAGER_HELP, type MudurIsi } from "./mudur";

/** Personelin Yardım'ı okuyanın dilinde: Türkçesi olduğu gibi, İngilizcesi aynı adımların ve soruların karşılığı (ingilizce.tsx) */
export function yardimDilde(h: ReturnType<typeof staffHelpFor>, dil: Dil): ReturnType<typeof staffHelpFor> {
  if (dil === "tr") return h;
  return {
    routine: h.routine.map((r) => ({ ...r, ...ADIM_EN[STAFF_ROUTINE.indexOf(r)] })),
    groups: h.groups.map((g) => ({
      title: GRUP_EN[STAFF_FAQ_GROUPS.findIndex((x) => x.title === g.title)],
      items: g.items.map((f) => ({ ...f, ...SORU_EN[f.id], links: f.links?.map((l) => ({ ...l, label: BAG_EN[l.href] })) })),
    })),
  };
}

/** Müdürün ek kartının satırları okuyanın dilinde */
export const mudurIsleri = (dil: Dil): MudurIsi[] => (dil === "tr" ? MANAGER_HELP : MANAGER_HELP.map((m) => ({ ...m, ...MUDUR_EN[m.href] })));
