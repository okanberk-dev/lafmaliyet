import "server-only";

// yönetici-kapsamı: kapali dosya: kalıcı izin şubelerle sınırlı yöneticiye kapalı (K12); yazılı asistanın açılması onu açmaz

import { isProductTool, standingBugun, standingBugunText, standingLabel, standingRunOf, standingWeek } from "@/lib/assistant/kalici-izin";
import { izinMetin } from "@/lib/assistant/kalici-izin-metin";
import { assistantEnabled } from "@/lib/assistant/protocol";
import type { Dil } from "@/lib/dil";
import { addDays, todayTR } from "@/lib/reminders";
import { weekLabel } from "@/lib/vardiya";
import type { PanelNotification } from "@/server/actions/notifications";
import type { CurrentUser } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { bugunkuKaliplar, standingBellRows, standingOps } from "@/server/kalici-izin-kayit";

/** Zilin satırının bağlantısı: Ayarlar › Asistan › Kalıcı izinler (izinlerin listesi ve Kartı aç orada) */
export const STANDING_HREF = "/panel/ayarlar#asistan-izinleri";

/** Cümle noktalama ile bitmiyorsa nokta: ürün sonucunun iletisi ("Latte tükendi") sonraki cümleyle birleşmesin */
const cumle = (v: string) => (/[.!?…]$/.test(v) ? v : `${v}.`);

/**
 * Asistanın kalıcı izinlerinin zil satırları (docs/ASISTAN-ISLEMLER.md § 1.24, docs/BILDIRIMLER.md): yalnız izni verenin zilinde,
 * Onaylar başlığında, son çalışması bugün ya da dün olan izin başına bir satır:
 * - yapıldı: geri alındıysa ya da Geri al süresi bittiyse satır düşer;
 * - onay bekliyor: kart onaylanınca, vazgeçilince ya da süresi dolunca düşer;
 * - yapılamadı, sonucu belirsiz, izin kendiliğinden kapandı: nedeniyle. Kartı sonradan yapılmış görünen belirsiz iş "yapıldı"dır.
 * Vardiya satırı şubeyi ve hedef haftayı (boş kaynak haftanın nedeni kendi haftasını söyler, hedef ayrıca yazılmaz), menü işinin
 * satırı ürünü söyler. Acil kapatmada kart açılamaz: satır kendi işinin ekranını söyler. Yapılacak iş yoksa satır yok. İzin yokken tek sorgu boş döner
 */
export async function standingBell(user: Pick<CurrentUser, "id">, dil: Dil, now: Date = new Date()): Promise<PanelNotification[]> {
  const today = todayTR(now);
  const rows = await standingBellRows(user.id, [today, addDays(today, -1)]);
  if (!rows.length) return [];
  const m = izinMetin(dil).zil;
  const [opOf, kalipOf, branches] = await Promise.all([standingOps(rows), bugunkuKaliplar(rows), rows.some((r) => r.branch) ? listBranches() : []]);
  const kartla = assistantEnabled();
  return rows.flatMap((row): PanelNotification[] => {
    const run = standingRunOf(row.lastRun);
    if (!run) return [];
    const op = opOf(row);
    const bugun = standingBugun(run, op, now);
    const { durum } = bugun;
    if (durum === "degisiklik-yok" || durum === "geriAlindi" || durum === "onaylandi" || durum === "vazgecildi" || durum === "doldu") return [];
    // Kartın süresi ve Geri al penceresi 24 saat: ikisi de kartın son geçerliliğiyle biter
    if (durum === "yapildi" && (op?.status !== "done" || op.expiresAt <= now)) return [];
    // Karta kişi dokundu (yapılamadı, sürüyor): sonucunu kartta gördü
    if (run.status === "kart" && op?.status !== "pending") return [];
    const ekran = isProductTool(row.tool) ? m.kapaliyken.urun : m.kapaliyken.vardiya;
    const ek = durum === "yapildi" ? (kartla ? m.geriAl : ekran) : durum === "kart" ? (kartla ? m.kartiAc : ekran) : null;
    const sube = row.branch ? (branches.find((b) => b.id === row.branch)?.name ?? row.branch) : null;
    const hafta = durum === "kapandi" || run.neden?.kod === "kaynakBos" ? null : standingWeek(row.tool, row.template, run.day);
    const metin = standingBugunText(run, bugun, { tool: row.tool, acik: row.active }, dil);
    return [
      {
        id: `asistan-izni-${row.id}-${run.day}-${durum}`,
        kind: durum === "yapildi" || durum === "kapandi" ? "info" : "warning",
        title: [m[durum](standingLabel(row.tool, dil)), sube ?? kalipOf(row)?.urun].filter(Boolean).join(" · "),
        body: [cumle(hafta ? m.hafta(weekLabel(hafta, dil), metin) : metin), ek].filter(Boolean).join(" "),
        timeLabel: "",
        unread: true,
        href: STANDING_HREF,
        group: "onay",
      },
    ];
  });
}
