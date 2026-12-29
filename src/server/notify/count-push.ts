import "server-only";

import { countPushReaches, monthEndCountPushes } from "@/app/panel/sayim/logic";
import { businessDate } from "@/lib/cash-report";
import { isLastDayOfMonth } from "@/lib/reminders";
import { ekipSubeleri } from "@/lib/sube-tipi";
import { yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { listBranches } from "@/server/branches";
import { countProgressByBranch } from "@/server/data/count-progress";
import { sendPush } from "@/server/push/send";

import { gundeBirGonder } from "./gunde-bir";
import { reachableUsers } from "./reachable";

/**
 * Ay sonu stok sayımının sabah bildirimi (günlük iş, /api/cron/gunluk; docs/BILDIRIMLER.md): ayın son iş günü, sayım
 * listesi doluysa ve ayın sayımı tamamlanmadıysa "Sabah özeti" açık cihazlara bildirim (hatırlatıcı konusu; metin ve
 * adres sayim/logic.ts monthEndCountPush). Tutar yok. Öteki günler bildirim yok (haftalık hızlı sayım bildirimi 26 Eki
 * 2026'da hızlı sayımla birlikte kaldırıldı).
 *
 * Sayım şube başınadır (docs/SUBE.md): her açık şubenin sayımına ayrı bakılır. Birden çok şube açıkken sayımı bitmeyen
 * şubenin bildirimi başlığında şubenin adıyla o şubenin personeline, yöneticilere ve şubesiz personele gider
 * (`countPushReaches`; mağaza ve yurt dışı şubesinde şubesiz personele değil); tek şubede herkese tek bildirim, bugünkü gibi. Önceden günlük işte şube seçimi olmadığı için
 * yalnız Tuzla'nın sayımına bakılıyor, Marina'nın personeline Tuzla'nın sayısı gidiyordu (denetim 21 Kasım #16).
 * İş aynı gün yeniden çalışırsa gitmiş bildirim ikinci kez gitmez, gidemeyen yeniden denenir (gunde-bir.ts).
 */
export async function pushMonthEndCount(now = new Date()): Promise<{ status: "sent" | "skip"; sent: number; failed: number }> {
  const day = businessDate(now);
  if (!isLastDayOfMonth(day)) return { status: "skip", sent: 0, failed: 0 };
  // Şube başına teslim: yabancı para birimli şubenin bildirimi de (kendi personeline), alıcı eşlemesi bütün açık kasalarla (P4)
  const { named, open, counts } = await countProgressByBranch(day.slice(0, 7), { yabanci: true });
  const pushes = monthEndCountPushes(day, counts, named);
  // Aynı bildirimler alıcının dilinde: sıra ve şube dilden bağımsız
  const enPushes = monthEndCountPushes(day, counts, named, "en");
  if (!pushes.length) return { status: "skip", sent: 0, failed: 0 };
  // Şubesi kapalı müdür alıcı değil (reachableUsers); `countPushReaches` şubesi kapalı personeli şubesiz sayar. Şubelerle
  // sınırlı yönetici yalnız kendi şubesinin sayımında
  const [users, ekip] = named ? await Promise.all([reachableUsers(), listBranches().then(ekipSubeleri)]) : [[], new Set<string>()];
  let gonderilen = 0;
  let sent = 0;
  let failed = 0;
  for (const [i, { branchId, push }] of pushes.entries()) {
    const userIds = branchId ? users.filter((u) => yoneticiSubeyiGorur(u, branchId) && countPushReaches(u, branchId, open, ekip)).map((u) => u.id) : undefined;
    const r = await gundeBirGonder("sayim", day, branchId ?? "hepsi", () => sendPush("reminders", (dil) => ({ kind: "reminders", ...(dil === "en" ? enPushes[i].push : push) }), { ttl: 16 * 3600, urgency: "normal", userIds }));
    if (!r) continue;
    gonderilen++;
    sent += r.sent;
    failed += r.failed;
  }
  return { status: gonderilen ? "sent" : "skip", sent, failed };
}
