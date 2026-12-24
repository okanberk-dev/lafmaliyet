import { VARSAYILAN_DIL, type Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import type { ParaBicimi } from "@/lib/format";
import { daysLeftLabel, type UpcomingItem } from "@/lib/reminders";
import { zilMetin } from "@/lib/zil-metin";

/** Zilin Ödemeler grubunda en çok kaç satır (sığmayanlar tek özet satırında) */
export const BELL_PAYMENT_LIMIT = 8;

/** Zilin ödeme satırı (src/server/actions/notifications.ts PanelNotification ile aynı şekil) */
export interface PaymentBellRow {
  id: string;
  kind: "danger" | "warning" | "info";
  title: string;
  body: string;
  timeLabel: string;
  unread: boolean;
  href: string;
  group: "odeme";
  covers?: string[];
  /** Özet satırının içine aldığı gecikmiş ödeme sayısı (alt menünün Ödemeler rozeti bunu sayar; src/components/panel/nav.ts overdueCount) */
  overdue?: number;
}

type Item = Pick<UpcomingItem, "ref" | "title" | "amount" | "dueDate" | "detail" | "hint" | "daysLeft" | "status">;

const idOf = (i: Item) => `odeme-${i.ref}-${i.dueDate}`;

function row(i: Item, para: ParaBicimi, dil: Dil): PaymentBellRow {
  return {
    id: idOf(i),
    kind: i.status === "overdue" ? "danger" : i.status === "today" ? "warning" : "info",
    title: `${i.title}${i.amount !== null ? ` · ${para.tl(i.amount)}` : ""}`,
    body: [zilMetin(dil).odeme.sonOdeme(ortakBicim(dil).tarih(i.dueDate)), i.detail, i.hint?.text].filter(Boolean).join(" · "),
    timeLabel: daysLeftLabel(i.daysLeft, dil),
    unread: i.status !== "soon",
    href: "/panel/hatirlaticilar",
    group: "odeme",
  };
}

/**
 * Zamanı gelen ödemelerin zil satırları (bulgu 96): "sonra" olmayanlar vadeye göre. Sığmazsa (8'den fazla) ilk 7'si
 * tek tek, kalanı tek bir "N ödeme daha" satırında: kaçının gecikmiş, bugün ve yakında olduğunu ve ilk üçünün adını
 * söyler, okununca içindekiler de okunmuş sayılır (`covers`), içindeki gecikmiş sayısını taşır (`overdue`) ki alt
 * menünün rozeti gerçek gecikmiş sayısını göstersin (önceden 8'de takılıyor, "9+" hiç çıkmıyordu). Kimlik gizlenenlerin
 * en geç vadelisinden: yeni bir ödeme sığmayınca özet yeniden okunmamış olur. `para`: ödemelerin biçimi (işletme geneli
 * kayıt: Türk lirası)
 */
export function paymentBellRows(items: readonly Item[], para: ParaBicimi, limit = BELL_PAYMENT_LIMIT, dil: Dil = VARSAYILAN_DIL): PaymentBellRow[] {
  const m = zilMetin(dil).odeme;
  const { num } = ortakBicim(dil);
  const due = items.filter((i) => i.status !== "later");
  if (due.length <= limit) return due.map((i) => row(i, para, dil));
  const shown = due.slice(0, Math.max(0, limit - 1));
  const hidden = due.slice(shown.length);
  const late = hidden.filter((i) => i.status === "overdue").length;
  const today = hidden.filter((i) => i.status === "today").length;
  const soon = hidden.length - late - today;
  const counts = [late ? m.gecikmis(num(late)) : null, today ? m.bugun(num(today)) : null, soon ? m.yakinda(num(soon)) : null].filter(Boolean);
  const names = hidden.slice(0, 3).map((i) => i.title);
  const more = hidden.length - names.length;
  const last = hidden[hidden.length - 1];
  return [
    ...shown.map((i) => row(i, para, dil)),
    {
      id: `odeme-diger-${last.ref}-${last.dueDate}`,
      kind: late ? "danger" : today ? "warning" : "info",
      title: m.daha(num(hidden.length)),
      body: m.dahaGovde(counts.join(", "), names.join(", "), more > 0 ? num(more) : null),
      timeLabel: "",
      unread: late + today > 0,
      href: "/panel/hatirlaticilar",
      group: "odeme",
      covers: hidden.map(idOf),
      ...(late ? { overdue: late } : {}),
    },
  ];
}
