import type { ReactNode } from "react";

import { DAY_TURN_HOUR } from "@/lib/cash-report";
import { ANSWER_GRACE_MIN } from "@/lib/checklists";
import type { Dil } from "@/lib/dil";

import type { PathText } from "../faq-build";
import { staffPathOf } from "../nav-paths";

/** Personelin Yardım'ının iki dilde ortak parçaları: menü yolu, koyu ad, saat (content.tsx, ingilizce.tsx) */

/** "05:00" */
export const hour = (h: number) => `${String(h).padStart(2, "0")}:00`;
/** "05:30": başlamış listenin yeni günde bitirilebildiği son an */
export const graceEnd = `${String(DAY_TURN_HOUR).padStart(2, "0")}:${String(ANSWER_GRACE_MIN).padStart(2, "0")}`;

/** Personelin menüsündeki yol, ör. "Stok › Stok sayımı" */
export function StaffPath({ href, dil = "tr" }: { href: string; dil?: Dil }) {
  return <span className="font-medium text-ink">{staffPathOf(href, dil).join(" › ")}</span>;
}

/** Aynı yol İngilizce menüdeki adlarla: "Stock › Ingredient stock count" */
export const StaffPathEn = ({ href }: { href: string }) => <StaffPath href={href} dil="en" />;

/** Arama metninde menü yolu menüdeki adlarla okunur */
export const staffPathText: PathText = (el) => {
  const dil = el.type === StaffPath ? "tr" : el.type === StaffPathEn ? "en" : null;
  return dil && el.props.href ? staffPathOf(el.props.href, dil).join(" ") : undefined;
};

/** Gövdedeki düğme ve ekran adları */
export function B({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-ink">{children}</strong>;
}
