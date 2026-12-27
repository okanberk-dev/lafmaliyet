import "server-only";

import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { after } from "next/server";

import { CashOutRequestPayload } from "@/lib/cash-out-requests";
import type { Dil } from "@/lib/dil";
import { yukluBaslik } from "@/lib/istek-yuk-basligi";
import { decisionPushText, DECISION_PUSH_STATUSES, isDecisionPushStatus } from "@/lib/istek-sonucu";
import { karaokeRequestWhen } from "@/lib/karaoke/timer-requests";
import { can } from "@/lib/roles";
import { RETIRED_REQUEST_KINDS, requestPushText, type StaffRequestKind } from "@/lib/staff-requests";
import { listBranches } from "@/server/branches";
import { adminCategoryOf } from "@/server/cash-outs/write";
import { wasteRequestItem } from "@/server/data/waste-requests";
import { getDb, schema as s, type DB } from "@/server/db";
import { reachableUsers, yoneticiAlicilari, yoneticiKitlesi } from "@/server/notify/reachable";
import { sendPush, type PushResult } from "@/server/push/send";

import { requestBranches, reviewBranchRefusal, silinenSubeIstekleri } from "./branch";
import type { StaffRequestRow } from "./core";

/*
 * Onay isteklerinin telefon bildirimleri (docs/ONAYLAR.md › Bildirimler):
 * - Yeni istek (pushNewRequest; konu "approvals"): personel yeni bir istek açınca, push aboneliği olan ve "Onay bildirimleri"
 *   açık yöneticilere ve isteğe karar verebilen müdüre kısa bildirim (kim, ne istedi, şube; dokununca Onaylar'daki kart).
 *   Yalnız istek ilk açıldığında: aynı isteğin güncellemesi (sürüm artar) ve çift dokunuş (aynı istemci anahtarı) yeniden
 *   göndermez. Metinde tutar yok (başlık tutarsızdır, personelin nedeni yazılmaz).
 * - Personele isteğinin sonucu (pushDecision; konu "decision"): yönetici ya da müdür isteği onaylayınca ya da reddedince yalnız isteyen
 *   kişiye; metin src/lib/istek-sonucu.ts (zilin başlığı, sabit gövde; not, tutar ve neden yok).
 */

/**
 * İsteği açan eylem işlemden (commit) sonra çağırır. Bildirim yanıttan sonra gider (`after`): personelin "Onaya
 * gönderildi"si beklemez, bildirim servisi düşse de istek etkilenmez. Hata fırlatmaz.
 */
export function pushNewRequest(out: { row: Pick<StaffRequestRow, "id">; created: boolean }): void {
  if (!out.created) return;
  const id = out.row.id;
  try {
    after(() =>
      sendRequestPush(getDb(), id).catch((e: unknown) => {
        console.error("[push] onay isteği", (e as Error).message);
      }),
    );
  } catch {
    // İstek dışında (betik, test) bildirim gönderilmez
  }
}

/**
 * Bildirimi gönderir. İstek yeniden okunur: gönderim anında hâlâ bekliyorsa (arada geri çekilmediyse, karara
 * bağlanmadıysa) ve şubesi Silinenler'de değilse gider. Alıcılar isteğin şubesini gören etkin yöneticiler ve isteğe karar
 * verebilen müdür (`istegiKararlayanMudurler`), isteyen hariç; sendPush aboneliğin "Onay bildirimleri" tercihine ikisinde de
 * bakar. Gönderilecek yoksa null.
 */
export async function sendRequestPush(db: DB, id: number): Promise<PushResult | null> {
  const r = s.staffRequests;
  const [row] = await db
    .select({ id: r.id, kind: r.kind, subject: r.subject, day: r.day, payload: r.payload, title: r.title, requestedBy: r.requestedBy, requestedByName: r.requestedByName })
    .from(r)
    .where(and(eq(r.id, id), eq(r.status, "pending"), notInArray(r.kind, [...RETIRED_REQUEST_KINDS])))
    .limit(1);
  if (!row || (await silinenSubeIstekleri(db)).has(row.id)) return null;
  const [branchOf, branches] = await Promise.all([requestBranches(db, [row]), listBranches(db)]);
  const open = branches.filter((b) => b.active);
  const branchId = branchOf.get(row.id) ?? null;
  // Şubelerle sınırlı yönetici yalnız kendi şubesinin isteğinde (şubesi bilinmeyen istek işletme geneli onunsa)
  const admins = await yoneticiAlicilari(db, branchId, row.requestedBy);
  const mudurler = await istegiKararlayanMudurler(db, row);
  if (!admins.length && !mudurler.length) return null;
  const branchName = open.length > 1 && branchId ? (branches.find((b) => b.id === branchId)?.name ?? null) : null;
  const kind = row.kind as StaffRequestKind;
  const text = (dil: Dil) => requestPushText({ id: row.id, kind, title: yukluBaslik({ kind, title: row.title, day: row.day, payload: row.payload }, dil), requestedByName: row.requestedByName, branchName }, dil);
  return sendPush("approvals", (dil) => ({ kind: "approvals", ...text(dil) }), { userIds: [...admins, ...mudurler], ttl: 24 * 3600, urgency: "normal" });
}

/** Kararını yalnız yöneticinin verdiği türler: müdür kendi şubesinin isteği de olsa karar veremez (reviewKaraokeDeleteRequest) */
const YONETICI_KARARLI_TURLER: readonly StaffRequestKind[] = ["karaoke-sil"];

/**
 * İsteğe karar verebilen müdürler (kimlikler): bildirim alabilen, isteyen olmayan ve kararın kendi kuralından geçen. Kural
 * burada yeniden yazılmaz: şube `reviewBranchRefusal`'dan (yalnız kendi şubesinin isteği; şubesi bilinmeyen istek hiçbir müdüre),
 * yöneticinin kategorisindeki kasadan çıkan satır `adminCategoryOf`'tan (assertOwnerRowOpen'ın denetimi; docs/ROLLER.md ›
 * Kararlar). Yükü okunamayan kasadan çıkan isteği gitmez: hangi satır olduğu bilinmez
 */
async function istegiKararlayanMudurler(db: DB, row: Pick<StaffRequestRow, "id" | "kind" | "payload" | "requestedBy">): Promise<number[]> {
  if (YONETICI_KARARLI_TURLER.includes(row.kind as StaffRequestKind)) return [];
  // yönetici-kapsamı: muaf müdürün kuralı
  const adaylar = (await reachableUsers(db)).filter((u) => u.role === "manager" && can(u.role, "onay") && u.id !== row.requestedBy);
  const out: number[] = [];
  for (const u of adaylar) if ((await reviewBranchRefusal(db, u, row.id)) === null) out.push(u.id);
  if (!out.length || row.kind !== "kasa-cikan") return out;
  const p = CashOutRequestPayload.safeParse(row.payload);
  if (!p.success) return [];
  return p.data.cashOutId !== null && (await adminCategoryOf(db, p.data.cashOutId)) ? [] : out;
}

/**
 * Karar eylemi çekirdekten (işlem bitti, karar yazıldı) hemen sonra çağırır: kararın sonucu isteyen kişiye yanıttan
 * sonra gider (`after`; yöneticinin "Onaylandı"sı beklemez, bildirim servisi düşse de karar etkilenmez). Yalnız onay ve
 * ret: kapanan (superseded), süresi dolan, kaldırılan ve geri çekilen istek bildirmez. Hata fırlatmaz.
 */
export function pushDecision(row: Pick<StaffRequestRow, "id" | "status">): void {
  if (!isDecisionPushStatus(row.status)) return;
  const id = row.id;
  try {
    after(() =>
      sendDecisionPush(getDb(), id).catch((e: unknown) => {
        console.error("[push] istek sonucu", (e as Error).message);
      }),
    );
  } catch {
    // İstek dışında (betik, test) bildirim gönderilmez
  }
}

/**
 * İsteğin sonucunu isteyen kişiye gönderir. İstek yeniden okunur: gönderim anında hâlâ onaylı ya da reddedilmişse
 * (arada kaldırılmadıysa) gider. Alıcı yalnız isteyen (kişiye özel; konu "decision": sendPush etkin hesaba bakar, aboneliğin
 * "Onay bildirimleri" tercihine yalnız yöneticide: müdürün anahtarı ona gelen isteklerindir, personelde anahtar yok); kararı
 * veren kendisiyse, isteyenin hesabı silindiyse ya da isteğin şubesi Silinenler'deyse gönderilmez. Gönderilecek yoksa null.
 */
export async function sendDecisionPush(db: DB, id: number, now = new Date()): Promise<PushResult | null> {
  const r = s.staffRequests;
  const [row] = await db
    .select({ id: r.id, kind: r.kind, subject: r.subject, day: r.day, title: r.title, payload: r.payload, status: r.status, requestedBy: r.requestedBy, reviewedBy: r.reviewedBy, reviewNote: r.reviewNote })
    .from(r)
    .where(and(eq(r.id, id), inArray(r.status, [...DECISION_PUSH_STATUSES]), notInArray(r.kind, [...RETIRED_REQUEST_KINDS])))
    .limit(1);
  if (!row?.requestedBy || row.requestedBy === row.reviewedBy) return null;
  // Şubesi Silinenler'de olan istek (karaoke sayacının isteği şubenin değil; branch.ts › silinenSubeIstekleri gibi)
  const branchId = (await requestBranches(db, [row])).get(row.id) ?? null;
  if (row.kind !== "karaoke-sil" && branchId) {
    const [b] = await db.select({ deletedAt: s.branches.deletedAt }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
    if (b?.deletedAt) return null;
  }
  // İsteyen sonradan şubelerle sınırlı yönetici olduysa yalnız kendi şubesinin isteğinin sonucu gider
  const [isteyen] = await db.select({ kitlede: sql<boolean>`${yoneticiKitlesi(branchId)}` }).from(s.users).where(eq(s.users.id, row.requestedBy)).limit(1);
  if (isteyen && !isteyen.kitlede) return null;
  // Reddedilen kapalı gün: o güne rapor girildiyse raporun yolu personelde (zildeki gibi)
  const reported =
    row.kind === "kapali-gun" && row.status === "rejected" && row.day && branchId
      ? (await db.select({ id: s.cashReports.id }).from(s.cashReports).where(and(eq(s.cashReports.date, row.day), eq(s.cashReports.branchId, branchId))).limit(1)).length > 0
      : false;
  const kind = row.kind as StaffRequestKind;
  const metin = (dil: Dil) =>
    decisionPushText(
      {
        id: row.id,
        kind,
        status: row.status,
        title: yukluBaslik({ kind, title: row.title, day: row.day, payload: row.payload }, dil),
        day: row.day,
        noted: Boolean(row.reviewNote?.trim()),
        item: kind === "zayi-gec" || kind === "zayi-sil" ? wasteRequestItem(kind, row.payload) : null,
        when: kind === "karaoke-sil" ? karaokeRequestWhen(row.payload, dil) : null,
        reported,
      },
      now,
      dil,
    );
  const text = metin("tr");
  if (!text) return null;
  return sendPush("decision", (dil) => ({ kind: "approvals", ...(metin(dil) ?? text) }), { userIds: [row.requestedBy], ttl: 24 * 3600, urgency: "normal" });
}
