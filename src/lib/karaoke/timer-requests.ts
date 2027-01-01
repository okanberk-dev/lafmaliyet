import { z } from "zod";

import { karaokeOrtakMetin } from "./karaoke-ortak-metin";
import { dayShortTR, durationLabel, timeRange, trClock } from "./session";

import type { Dil } from "@/lib/dil";
import { zMetin } from "@/lib/dil/hata";
import { istekSonucuMetin } from "@/lib/istek-sonucu-metin";

/**
 * Karaoke sayacının silinmesi ve oturumun bitirilmesinin saf kuralları (sunucu, ekran ve testler paylaşır; denetim
 * E-15 ve E-65; docs/KARAOKE.md › Sayacı silmek, bitirmek, geri açmak). Personel panelden açılan sayacı açılışından
 * sonraki ilk 10 dakikada doğrudan siler (yanlış açılan sayaç); sonrası yöneticinin onayına gider (staff_requests, tür
 * `karaoke-sil`). Sitenin rezervasyonu panelden silinmez. Yönetici her sayacı doğrudan siler. "Bitti" ve "Geri aç"
 * işlem geçmişine yazılır; iptal edilmiş ya da süresi dolmuş oturum yeniden açılmaz. Hiçbir metinde tutar yok.
 * Testler: tests/karaoke-istek.test.ts, tests/karaoke-istek-db.test.ts.
 */

/** Personelin sayacı doğrudan silebildiği süre: açılıştan bu kadar dakika (sonrası yöneticinin onayıyla) */
export const KARAOKE_DELETE_FREE_MINUTES = 10;

export type KaraokeDeleteMode = "direct" | "request" | "none";

/**
 * Bu kişi bu oturumu nasıl siler: sitenin rezervasyonu hiç (sitede yönetilir); yönetici panel sayacını doğrudan;
 * personel açılıştan sonraki ilk 10 dakikada doğrudan, sonra istekle. Saat sunucunun (ekranda canlı ucun saati).
 */
export function karaokeDeleteMode(s: { source: "site" | "panel"; startsAt: string | Date }, role: "admin" | "staff", nowMs: number): KaraokeDeleteMode {
  if (s.source !== "panel") return "none";
  // yönetici-kapsamı: sube düzey; karaokenin şubesi eylemde
  if (role === "admin") return "direct";
  const start = typeof s.startsAt === "string" ? Date.parse(s.startsAt) : s.startsAt.getTime();
  return nowMs - start < KARAOKE_DELETE_FREE_MINUTES * 60_000 ? "direct" : "request";
}

/** Ortak metinler (personele de görünür; tutar yok) */
export const KARAOKE_REQUEST_TEXT = {
  siteOnly: zMetin(karaokeOrtakMetin, (m) => m.yalnizcaPaneldenAcilanSayac),
  gone: zMetin(karaokeOrtakMetin, (m) => m.oturumBulunamadiSayfayiYenileyin),
  askOnly: zMetin(karaokeOrtakMetin, (m) => m.sayacinAcilisindanDakikaGecti(KARAOKE_DELETE_FREE_MINUTES)),
  useDirect: zMetin(karaokeOrtakMetin, (m) => m.buSayaciKendinizSilebilirsiniz(KARAOKE_DELETE_FREE_MINUTES)),
  messageShort: zMetin(karaokeOrtakMetin, (m) => m.aciklamaEnAz3),
  deleteAsk: zMetin(karaokeOrtakMetin, (m) => m.silinmesiniIste),
  reasonLabel: zMetin(karaokeOrtakMetin, (m) => m.neden),
  pending: zMetin(karaokeOrtakMetin, (m) => m.silinmesiOnayBekliyor),
  /** Satırda "Geri aç"ın yanında durur: tek kelimeyle ayrışmasın */
  withdraw: zMetin(karaokeOrtakMetin, (m) => m.istegiGeriCek),
  /** Doğrudan silme ya da onay aynı sayacın öteki bekleyen isteklerini bu notla kapatır */
  deleted: zMetin(karaokeOrtakMetin, (m) => m.sayacSilindi),
  /** Onayda sayaç yoksa istek bu notla kapanır, hiçbir şey silinmez */
  alreadyGone: zMetin(karaokeOrtakMetin, (m) => m.sayacZatenSilinmisti),
  cancelledReopen: zMetin(karaokeOrtakMetin, (m) => m.iptalEdilmisOturumYeniden),
  pastReopen: zMetin(karaokeOrtakMetin, (m) => m.suresiDolmusOturumYeniden),
} as const;

/**
 * Silme isteğinin yükü (staff_requests.payload): sayacın istendiği andaki zamanları ve kimin açtığı. Etiket (misafirin
 * adı olabilir) yüke yazılmaz: oturumun kendisinden okunur, 3 × 366 günlük temizlik onu boşaltır, istek tutmaz.
 */
export const KaraokeDeletePayload = z.object({
  sessionId: z.number().int().positive(),
  /** ISO */
  startsAt: z.string(),
  endsAt: z.string(),
  extraMinutes: z.number().int(),
  guests: z.number().int().nullable(),
  endedAt: z.string().nullable(),
  endedBy: z.string().nullable(),
  createdBy: z.string().nullable(),
});
export type KaraokeDeletePayloadT = z.output<typeof KaraokeDeletePayload>;

const endMs = (p: { endsAt: string; extraMinutes: number }) => Date.parse(p.endsAt) + p.extraMinutes * 60_000;

/** "24 Eki 21:00–23:00" (uzatmalar dahil bitiş) */
export function sessionWhen(p: { startsAt: string; endsAt: string; extraMinutes: number }, dil: Dil = "tr"): string {
  const start = Date.parse(p.startsAt);
  return `${dayShortTR(trClock(start).date, dil)} ${timeRange(start, endMs(p))}`;
}

/** Silme isteğinin sayacının zamanı, yükten ("24 Eki 21:00–23:00"; personelin zili ve telefon bildirimi); yük okunamazsa null */
export function karaokeRequestWhen(payload: unknown, dil: Dil = "tr"): string | null {
  const p = KaraokeDeletePayload.safeParse(payload);
  return p.success ? sessionWhen(p.data, dil) : null;
}

/** İsteğin başlığı (tutarsız, adsız; zil, sabah e-postası, Son kararlar): "Karaoke sayacı silme · 24 Eki 21:00–23:00" */
export function karaokeDeleteTitle(p: { startsAt: string; endsAt: string; extraMinutes: number }): string {
  return `Karaoke sayacı silme · ${sessionWhen(p)}`;
}

/**
 * Ekrandaki ad: etiket, yoksa "Rezervasyonsuz oturum" (sayaç) ya da "İsimsiz rezervasyon" (site). Cümlenin öznesi olur
 * ("Rezervasyonsuz oturum bitirildi"; denetim UI-07), zildeki adla aynı
 */
export const sessionName = (s: { customerName: string | null; source: "site" | "panel" }, dil: Dil = "tr") =>
  s.customerName || (s.source === "panel" ? (dil === "en" ? "Walk-in session" : "Rezervasyonsuz oturum") : dil === "en" ? "Unnamed reservation" : "İsimsiz rezervasyon");

/**
 * İşlem geçmişinde oturumun adı yerine kimliği (senkron planı P5 b, KVKK): işlem geçmişinin saklama süresi yok, misafirin
 * adı 3 × 366 gün temizliğinden sonra da kalırdı. "Oturum #42"
 */
export const sessionLogRef = (id: number) => `Oturum #${id}`;

/**
 * "Karaoke süresi uzatıldı"nın ayrıntısı: "Oturum #42 · 24 Eki 21:00–22:00 · +15 dk". Kimlik ekranda görünmez; gün ve
 * saat aralığı (uzatmadan önceki, uzatmalar dahil bitiş) satırın hangi oturuma ait olduğunu söyler. Bitmiş oturumu
 * uzatmak onu yeniden açar, kimin ne zaman bitirdiği izde kalır (E-65): "… · Selin bitirmişti (21:30), yeniden açıldı".
 * Misafirin adı yazılmaz
 */
export function extendLogDetail(
  s: { id: number; startsAt: Date; endsAt: Date; extraMinutes: number; endedAt: Date | null; endedBy: string | null },
  addMinutes: number,
): string {
  const when = sessionWhen({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString(), extraMinutes: s.extraMinutes });
  const reopened = s.endedAt ? ` · ${s.endedBy ?? "Biri"} bitirmişti (${trClock(s.endedAt.getTime()).time}), yeniden açıldı` : "";
  return `${sessionLogRef(s.id)} · ${when} · +${addMinutes} dk${reopened}`;
}

/**
 * "Bitti"nin işlem geçmişi ayrıntısı: oturum, planlanan bitiş ve ne olduğu. Erken bitirme kaç dakika erken olduğunu,
 * süre dolduktan sonra "Haber verdim" o anı, başlamadan bitirme bunu söyler. Uzatma gibi misafirin adı yazılmaz.
 */
export function endedLogDetail(s: { id: number; startsAt: Date; endsAt: Date; extraMinutes: number }, now: Date): string {
  const when = sessionWhen({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString(), extraMinutes: s.extraMinutes });
  const end = s.endsAt.getTime() + s.extraMinutes * 60_000;
  const at = trClock(now.getTime()).time;
  const what =
    now.getTime() < s.startsAt.getTime()
      ? `başlamadan bitirildi ${at}`
      : now.getTime() < end
        ? `bitirildi ${at} (${durationLabel(Math.ceil((end - now.getTime()) / 60_000))} erken)`
        : `süre dolunca haber verildi ${at}`;
  return `${sessionLogRef(s.id)} · ${when} · ${what}`;
}

/** "Geri aç"ın ayrıntısı, adsız: kimin ne zaman bitirdiği (temizlenmeden önce okunur) */
export function reopenLogDetail(s: { id: number; startsAt: Date; endsAt: Date; extraMinutes: number; endedAt: Date | null; endedBy: string | null }): string {
  const when = sessionWhen({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString(), extraMinutes: s.extraMinutes });
  const ended = s.endedAt ? `${s.endedBy ?? "Biri"} bitirmişti (${trClock(s.endedAt.getTime()).time})` : "bitirilmemişti";
  return `${sessionLogRef(s.id)} · ${when} · ${ended}`;
}

type NoShowLogRow = { id: number; startsAt: Date; endsAt: Date; extraMinutes: number; guests: number | null };
const noShowLogHead = (s: NoShowLogRow) =>
  [sessionLogRef(s.id), sessionWhen({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString(), extraMinutes: s.extraMinutes }), s.guests ? `${s.guests} kişi` : null].filter(Boolean).join(" · ");

/** "Gelmedi"nin işlem geçmişi ayrıntısı, adsız: "Oturum #42 · 24 Eki 20:00–22:00 · 4 kişi · 20:12" */
export const noShowLogDetail = (s: NoShowLogRow, now: Date): string => `${noShowLogHead(s)} · ${trClock(now.getTime()).time}`;

/** Geri almanın ayrıntısı: kimin ne zaman işaretlediği (temizlenmeden önce okunur) */
export const noShowUndoLogDetail = (s: NoShowLogRow & { noShowAt: Date | null; noShowBy: string | null }): string =>
  `${noShowLogHead(s)}${s.noShowAt ? ` · ${s.noShowBy ?? "Biri"} işaretlemişti (${trClock(s.noShowAt.getTime()).time})` : ""}`;

/** "Karaoke sayacı başlatıldı"nın ayrıntısı, etiketsiz (misafirin adı olabilir): "Oturum #42 · 24 Eki 21:00–23:00 · 2 saat" */
export function startedLogDetail(s: { id: number; startsAt: Date; endsAt: Date; extraMinutes: number }, force: boolean): string {
  const when = sessionWhen({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString(), extraMinutes: s.extraMinutes });
  const sure = durationLabel(Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / 60_000));
  return `${sessionLogRef(s.id)} · ${when} · ${sure}${force ? " · sitedeki rezervasyonla çakışmasına rağmen" : ""}`;
}

/** Silinen sayacın (ve silme isteğinin) işlem geçmişi ayrıntısı, etiketsiz: "Oturum #42 · 24 Eki 21:00–23:00 · Ayşe açmıştı" */
export function deletedLogDetail(s: { id: number; startsAt: Date; endsAt: Date; extraMinutes: number; createdBy: string | null }): string {
  const when = sessionWhen({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString(), extraMinutes: s.extraMinutes });
  return [sessionLogRef(s.id), when, s.createdBy ? `${s.createdBy} açmıştı` : null].filter(Boolean).join(" · ");
}

/**
 * "Geri aç" yapılabilir mi (null: evet): iptal edilmiş (iade edilen, ödemesi düşen) oturum açılmaz; uzatmalar dahil
 * bitişi geçmiş oturum da açılmaz (açılsa süre doldu alarmı çalardı). Ekran düğmeyi aynı kuralla gösterir.
 */
export function reopenRefusal(
  s: { status: string; paymentStatus: string; endsAt: Date | string; extraMinutes: number },
  nowMs: number,
): string | null {
  if (s.status === "cancelled" || s.paymentStatus === "refunded" || s.paymentStatus === "expired") return KARAOKE_REQUEST_TEXT.cancelledReopen;
  const end = (typeof s.endsAt === "string" ? Date.parse(s.endsAt) : s.endsAt.getTime()) + s.extraMinutes * 60_000;
  return end <= nowMs ? KARAOKE_REQUEST_TEXT.pastReopen : null;
}

/**
 * Onaya gidebilir mi (yalnız sayaç ve süresinden sonra): yoksa ret metni. Silme isteği açılırken ve ekranda aynı kural.
 */
export function deleteRequestRefusal(mode: KaraokeDeleteMode): string | null {
  return mode === "none" ? KARAOKE_REQUEST_TEXT.siteOnly : mode === "direct" ? KARAOKE_REQUEST_TEXT.useDirect : null;
}

/** Personelin isteğinin sonucundan gidilen yer (zil ve telefon bildirimi): Karaoke ekranı */
export const STAFF_KARAOKE_HREF = "/panel/karaoke";

/** Personelin zilinde kendi isteğinin sonucu: "Silme onaylandı: karaoke sayacı 24 Eki 21:00–23:00" */
export function staffKaraokeResult(o: { status: "approved" | "rejected" | "superseded" | "expired"; when: string; note: string | null }, dil: Dil = "tr"): { title: string; body: string } {
  const m = istekSonucuMetin(dil);
  const title = m.karaoke.baslik(o.status, o.when);
  if (o.status === "superseded") return { title, body: o.note ?? karaokeOrtakMetin(dil).sayacSilindi };
  return { title, body: o.note ? m.not(o.note) : o.status === "approved" ? m.karaoke.cikti : m.notYok };
}

/** Bekleyen silme isteği (canlı uç; ekranın satırı): kimin istediği ve isteğin sürümü. Yük ve neden yok */
export interface KaraokeDeleteAsk {
  sessionId: number;
  requestId: number;
  by: string;
  byId: number | null;
}
