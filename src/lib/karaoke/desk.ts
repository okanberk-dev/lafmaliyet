import { z } from "zod";

import type { Dil } from "@/lib/dil";
import { zMetin } from "@/lib/dil/hata";
import { addDays, isCalendarDate } from "@/lib/reminders";

import { karaokeOrtakMetin } from "./karaoke-ortak-metin";
import { reminderToast } from "./reminder";
import { KARAOKE_DELETE_FREE_MINUTES, sessionLogRef } from "./timer-requests";
import { dayShortTR, timeRange, trClock, type DeskKind, type KaraokeStatus, type SiteReservation } from "./session";
import { DESK_BLOCK_NOTE_PREFIX, parseSiteReservation } from "./site";
import { karaokeErrorText, karaokePullError } from "./sync-text";

/**
 * Elle karaoke rezervasyonu ve saati kapatma (saf; sunucu, ekran ve testler paylaşır: tests/karaoke-elle.test.ts).
 * Operatör, 22 Kasım 2026: "Ladminden de girilebilsin aynı şekilde". Bar, telefonla ya da kasada gelen grubu ya da
 * köşkün kapattığı saatleri (etkinlik, bakım) laffogato.net'in odasının takvimine yazar: saatler sitede, uygulamada ve
 * kasada hemen dolu görünür. Panel bunu kendisi tutmaz; sitenin imzalı `POST /api/panel/karaoke` ucuna gönderir
 * (sitedeki kural src/lib/mobile/karaoke-desk.ts, sözleşme laffogato `docs/PANEL-KARAOKE.md` › Elle rezervasyon ve
 * kapalı saat), satır panele her zamanki eşitlemeyle gelir. Telefon ve e-posta yalnız siteye gider: panel onları
 * saklamaz, yazmaz, işlem geçmişine koymaz (sitenin GET'i de göndermez). Ayrıntı: docs/KARAOKE.md › Elle rezervasyon ve
 * saati kapatma.
 */

export type { DeskKind };

/** Formun alanları (sitenin hata yanıtındaki `field` bunlara eşlenir) */
export type DeskField = "kind" | "date" | "startHour" | "hours" | "guests" | "name" | "phone" | "email" | "note";

/** Bugünden bu kadar gün sonrasına kadar (sitenin rezervasyon penceresi daha kısaysa site söyler) */
export const DESK_DAYS_AHEAD = 60;
/** Personel elle satırı yazıldıktan sonraki bu kadar dakikada kaldırır (sayaç silmenin kuralı); sonrası yönetici */
export const DESK_REMOVE_FREE_MINUTES = KARAOKE_DELETE_FREE_MINUTES;

const NAME_MAX = 60;
const NOTE_MAX = 300;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Sunucu eyleminin girdisi. Yapısal sınırlar burada; odanın saatleri, kapasite ve rezervasyon penceresi sitenin
 * kuralıdır (site Türkçe mesajla reddeder, mesaj alanın yanında gösterilir).
 */
export const deskInputSchema = z
  .object({
    kind: z.enum(["booking", "block"]),
    date: z.string().refine(isCalendarDate, zMetin(karaokeOrtakMetin, (m) => m.gecerliBirGunSecin)),
    startHour: z.number().int(zMetin(karaokeOrtakMetin, (m) => m.baslangicTamSaatOlmali)).min(0).max(23, zMetin(karaokeOrtakMetin, (m) => m.baslangicEnGec23)),
    hours: z.number().int(zMetin(karaokeOrtakMetin, (m) => m.sureTamSaatOlmali)).min(1, zMetin(karaokeOrtakMetin, (m) => m.sureEnAz1)).max(24),
    guests: z.number().int().min(1, zMetin(karaokeOrtakMetin, (m) => m.kisiSayisiEnAz)).max(100, zMetin(karaokeOrtakMetin, (m) => m.kisiSayisiEnCok)).nullish(),
    name: z.string().trim().max(NAME_MAX, zMetin(karaokeOrtakMetin, (m) => m.adEnCok60)).default(""),
    phone: z
      .string()
      .trim()
      .max(30)
      .default("")
      .transform((v) => v.replace(/[^\d+ ]/g, "").slice(0, 20)),
    email: z.string().trim().toLowerCase().max(120, zMetin(karaokeOrtakMetin, (m) => m.ePostaCokUzun)).default(""),
    note: z.string().trim().max(NOTE_MAX, zMetin(karaokeOrtakMetin, (m) => m.notEnCok300)).default(""),
  })
  .superRefine((v, ctx) => {
    if (v.startHour + v.hours > 24) ctx.addIssue({ code: "custom", path: ["hours"], message: zMetin(karaokeOrtakMetin, (m) => m.bitisEnGec24) });
    if (v.kind === "booking" && !v.name) ctx.addIssue({ code: "custom", path: ["name"], message: zMetin(karaokeOrtakMetin, (m) => m.misafirinAdiniYazin) });
    if (v.kind === "booking" && !v.guests) ctx.addIssue({ code: "custom", path: ["guests"], message: zMetin(karaokeOrtakMetin, (m) => m.kisiSayisiniYazin) });
    if (v.kind === "booking" && v.email && !EMAIL_RE.test(v.email)) ctx.addIssue({ code: "custom", path: ["email"], message: zMetin(karaokeOrtakMetin, (m) => m.ePostaAdresiGecersiz) });
  });

export type DeskInput = z.input<typeof deskInputSchema>;
export type DeskData = z.output<typeof deskInputSchema>;

/** Zod hatasının ilk alanı ve metni (formun alanına) */
export function deskIssue(e: z.ZodError): { field: DeskField | null; message: string } {
  const issue = e.issues[0];
  const key = issue?.path[0];
  const field = typeof key === "string" && (FIELDS as readonly string[]).includes(key) ? (key as DeskField) : null;
  return { field, message: issue?.message ?? zMetin(karaokeOrtakMetin, (m) => m.gecersizBilgi) };
}

const FIELDS: readonly DeskField[] = ["kind", "date", "startHour", "hours", "guests", "name", "phone", "email", "note"];

/** Türkiye saatiyle bugün ve günün dakikası (formun seçenekleri ve sunucunun denetimi aynı saate bakar) */
export function deskNow(ms: number): { today: string; minutes: number } {
  const { date, time } = trClock(ms);
  const [h, m] = time.split(":").map(Number);
  return { today: date, minutes: h * 60 + m };
}

/**
 * Günün ve saatin panelin bildiği kuralı (sunucu, siteye gitmeden önce; form da aynı sınırları seçeneklerinde uygular):
 * bugünden 60 gün sonrasına kadar; bugün bitmiş saat seçilemez (başlamış ama bitmemiş saat seçilir: o saate elle
 * eklenen rezervasyonun sayacı hemen başlar). Yoksa null.
 */
export function deskWhenProblem(d: Pick<DeskData, "date" | "startHour" | "hours">, now: { today: string; minutes: number }): { field: DeskField; message: string } | null {
  if (d.date < now.today) return { field: "date", message: zMetin(karaokeOrtakMetin, (m) => m.gecmisBirGunSecilemez) };
  if (d.date > addDays(now.today, DESK_DAYS_AHEAD)) return { field: "date", message: zMetin(karaokeOrtakMetin, (m) => m.enCokGunSonrasi(DESK_DAYS_AHEAD)) };
  if (d.date === now.today && (d.startHour + d.hours) * 60 <= now.minutes) return { field: "startHour", message: zMetin(karaokeOrtakMetin, (m) => m.buSaatlerBugunGecti) };
  return null;
}

/** Sitenin POST gövdesi: tam bu metin imzalanır ve gönderilir (src/server/site-link.ts › signedSiteFetch) */
export function deskCreateBody(d: DeskData, actor: string): string {
  const block = d.kind === "block";
  return JSON.stringify({
    action: "create",
    kind: d.kind,
    date: d.date,
    startHour: d.startHour,
    hours: d.hours,
    guests: block ? 1 : (d.guests ?? 1),
    name: block ? "" : d.name,
    phone: block ? "" : d.phone,
    email: block ? "" : d.email,
    note: d.note,
    actor: actorName(actor),
  });
}

export function deskCancelBody(id: string, actor: string): string {
  return JSON.stringify({ action: "cancel", id, actor: actorName(actor) });
}

/** Sitenin olay kaydına düşen ad ("Yönetim paneli · <ad>"); boş ad sitede 400 `actor` olurdu */
function actorName(actor: string): string {
  return actor.trim().slice(0, 60) || "ladmin";
}

/** Rezervasyonun Türkiye saatiyle anları: gün + başlangıç saati (24:00 ertesi günün 00:00'ı) */
export function deskInstants(date: string, startHour: number, hours: number): { start: number; end: number } {
  const start = Date.parse(`${date}T00:00:00Z`) - 3 * 3_600_000 + startHour * 3_600_000;
  return { start, end: start + hours * 3_600_000 };
}

/** "28 Kas 20:00–22:00" (işlem geçmişi ve bildirim; göreli değil) */
export function deskWhen(date: string, startHour: number, hours: number, dil: Dil = "tr"): string {
  const { start, end } = deskInstants(date, startHour, hours);
  return `${dayShortTR(date, dil)} ${timeRange(start, end)}`;
}

/** Kapatılan saatin nedeni: sitenin notu "Kapalı: özel etkinlik" → "özel etkinlik"; neden yazılmadıysa null */
export function blockReason(note: string | null | undefined): string | null {
  const t = (note ?? "").trim();
  if (!t.startsWith(DESK_BLOCK_NOTE_PREFIX)) return t || null; // dil-sabit: sitenin notunun başı veridir, ekrana yazılmaz
  const rest = t.slice(DESK_BLOCK_NOTE_PREFIX.length).replace(/^\s*:\s*/, "").trim();
  return rest || null;
}

// ---------------------------------------------------------------- Sitenin yanıtı

export type DeskOp = "create" | "cancel";

/** Sitenin yanıtının panel için anlamı */
export type DeskReply =
  | { ok: true; reservation: SiteReservation | null }
  | {
      ok: false;
      /** Sitenin hata kodu (ya da "timeout", "network", "format", "http") */
      code: string;
      /** Hatanın düştüğü form alanı; yoksa pencerenin başında */
      field: DeskField | null;
      message: string;
      /** Metin kurulum ayrıntısı taşır (anahtar adı, sitenin sürümü): personele kısa söz gider */
      setup: boolean;
      /** Site yazmış olabilir (zaman aşımı): ekran listeyi eşitleyip bakmayı söyler */
      uncertain: boolean;
    };

/** Sitenin `field`'ı formun alanıysa o; `body`, `action`, `actor`, `id` formun dışı (pencerenin başında) */
function formField(v: unknown): DeskField | null {
  return typeof v === "string" && (FIELDS as readonly string[]).includes(v) ? (v as DeskField) : null;
}

const str = (v: unknown, max = 300) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/**
 * Sitenin yanıtı → panelin sonucu. Sitenin `message`'ı Türkçe ve kullanıcıya yöneliktir (400 `invalid`, 409 `slot_taken`
 * ve `too_many`): olduğu gibi, alanın yanında gösterilir. Başka kodlar burada Türkçeye çevrilir. 2xx'te gövde okunamasa
 * da yazım olmuştur (eşitleme satırı getirir).
 */
export function deskReply(op: DeskOp, status: number, json: unknown): DeskReply {
  const body = json && typeof json === "object" ? (json as Record<string, unknown>) : null;
  if (status >= 200 && status < 300) {
    return { ok: true, reservation: op === "create" ? parseSiteReservation(body?.reservation) : null };
  }
  const code = str(body?.error, 40);
  const siteMessage = str(body?.message);
  const fail = (message: string, o: { field?: DeskField | null; setup?: boolean; uncertain?: boolean; code?: string } = {}): DeskReply => ({
    ok: false,
    code: o.code ?? code ?? "http",
    field: o.field ?? null,
    message,
    setup: o.setup ?? false,
    uncertain: o.uncertain ?? false,
  });
  if (status === 400) {
    const field = formField(body?.field);
    if (siteMessage) return fail(siteMessage, { field });
    if (body?.field === "actor") return fail(zMetin(karaokeOrtakMetin, (m) => m.hesabinizinAdiBosHesabim));
    if (body?.field === "id") return fail(zMetin(karaokeOrtakMetin, (m) => m.satirinKimligiOkunamadiSayfayi));
    if (field) return fail(zMetin(karaokeOrtakMetin, (m) => m.siteBuAlaniKabul(FIELD_LABEL(m)[field])), { field });
    return fail(zMetin(karaokeOrtakMetin, (m) => m.siteIstegiOkuyamadiSite), { setup: true });
  }
  if (status === 409) {
    switch (code) {
      case "slot_taken":
        return fail(siteMessage ?? zMetin(karaokeOrtakMetin, (m) => m.buSaatlerinBirKismi), { field: formField(body?.field) ?? "startHour" });
      case "too_many":
        return fail(siteMessage ?? zMetin(karaokeOrtakMetin, (m) => m.buEPostaninZaten), { field: formField(body?.field) ?? "email" });
      case "not_desk":
        return fail(zMetin(karaokeOrtakMetin, (m) => m.buRezervasyonSitedeAlindi));
      case "already_cancelled":
        return fail(zMetin(karaokeOrtakMetin, (m) => m.buSatirZatenKaldirilmisti));
      case "raced":
        return fail(zMetin(karaokeOrtakMetin, (m) => m.satirAyniAndaDegisti));
      case "wrong_branch":
        return fail(zMetin(karaokeOrtakMetin, (m) => m.karaokeOdasiTuzlaNin), { setup: true });
      default:
        return fail(siteMessage ?? zMetin(karaokeOrtakMetin, (m) => m.siteIslemiKabulEtmedi));
    }
  }
  if (status === 404) {
    // Sitenin JSON `not_found`'u satır yok demek; gövdesi JSON olmayan 404 ucun kendisi yok (site güncel değil)
    if (code === "not_found") return fail(zMetin(karaokeOrtakMetin, (m) => m.buSatirSitedeBulunamadi));
    return fail(zMetin(karaokeOrtakMetin, (m) => m.sitedeElleRezervasyonUcu), { setup: true });
  }
  if (status === 401) return fail(karaokePullError({ kind: "http", status }), { setup: true });
  if (status === 403) return fail(zMetin(karaokeOrtakMetin, (m) => m.siteBuIslemiPanelin), { setup: true });
  if (status === 413) return fail(zMetin(karaokeOrtakMetin, (m) => m.istekCokUzunNotu), { field: "note" });
  if (status === 503) {
    if (code === "unavailable") return fail(zMetin(karaokeOrtakMetin, (m) => m.siteninVeritabaniSuAn));
    return fail(karaokePullError({ kind: "http", status, code }), { setup: true });
  }
  return fail(karaokePullError({ kind: "http", status, code }), { setup: true });
}

/** İstek siteye ulaşmadı ya da yanıtı gelmedi. Zaman aşımında site yazmış olabilir: liste eşitlenip bakılmalı */
export function deskFetchFailure(kind: "timeout" | "network" | "format", op: DeskOp): DeskReply {
  if (kind === "timeout") {
    return {
      ok: false,
      code: "timeout",
      field: null,
      message: zMetin(karaokeOrtakMetin, (m) => m.site8SaniyedeYanit(op === "create" ? m.satirYazilmis : m.satirKaldirilmis)),
      setup: false,
      uncertain: true,
    };
  }
  if (kind === "network") return { ok: false, code: "network", field: null, message: zMetin(karaokeOrtakMetin, (m) => m.siteyeUlasilamadiBaglantiyiKontrol), setup: false, uncertain: false };
  return { ok: false, code: "format", field: null, message: karaokePullError({ kind: "format" }), setup: true, uncertain: false };
}

/**
 * Sitenin kendi cümlesi Türkçedir ve çevrilmez: İngilizce okuyana aynı ret kodundan ve alanından panelin sözüyle söylenir.
 * Panelin kurduğu ret ("Site yanıt vermedi (HTTP 500)" de) kataloğundan
 */
function deskMessageEN(reply: Extract<DeskReply, { ok: false }>): string {
  const metin = karaokeErrorText(reply.message, "en");
  if (metin !== reply.message) return metin;
  const m = karaokeOrtakMetin("en");
  if (reply.code === "slot_taken") return m.buSaatlerinBirKismi;
  if (reply.code === "too_many") return m.buEPostaninZaten;
  return reply.field ? m.siteBuAlaniKabul(FIELD_LABEL(m)[reply.field]) : m.siteIslemiKabulEtmedi;
}

/** Kurulum ayrıntısı yöneticiye; personel ne olmadığını ve kime haber vereceğini görür (src/lib/staff-errors.ts) */
export function deskMessageFor(role: "admin" | "staff", reply: Extract<DeskReply, { ok: false }>, op: DeskOp, dil: Dil = "tr"): string {
  // yönetici-kapsamı: sube düzey; karaokenin şubesi eylemde
  if (role === "admin" || !reply.setup) return dil === "en" ? deskMessageEN(reply) : reply.message;
  const m = karaokeOrtakMetin(dil);
  return m.siteBaglantisindaSorunVar(op === "create" ? m.satirEklenmedi : m.satirKaldirilmadi);
}

const FIELD_LABEL = (soz: typeof karaokeOrtakMetin.tr): Record<DeskField, string> => ({
  kind: soz.tur,
  date: soz.gun,
  startHour: soz.baslangic,
  hours: soz.sure,
  guests: soz.kisi,
  name: soz.adAlani,
  phone: soz.telefonAlani,
  email: soz.ePostaAlani,
  note: soz.notAlani,
});

// ---------------------------------------------------------------- Kaldırma

export const DESK_TEXT = {
  notDesk: zMetin(karaokeOrtakMetin, (m) => m.yalnizElleEklenenSatir),
  gone: zMetin(karaokeOrtakMetin, (m) => m.satirBulunamadiSayfayiYenileyin),
  already: zMetin(karaokeOrtakMetin, (m) => m.buSatirZatenKaldirilmisti),
  staffLate: zMetin(karaokeOrtakMetin, (m) => m.elleEklenenSatiriIlk(DESK_REMOVE_FREE_MINUTES)),
} as const;

/**
 * Bu kişi bu elle satırı kaldırabilir mi (null: evet). Yönetici her zaman; personel satır sitede yazıldıktan sonraki ilk
 * 10 dakikada (yanlış girilen satır; sayaç silmenin kuralı, timer-requests.ts). Sitede alınan rezervasyon ve zaten
 * kaldırılmış satır hiç. Saat sunucunun (ekranda canlı ucun saati).
 */
export function deskRemoveRefusal(
  s: { desk: DeskKind | null; status: KaraokeStatus; bookedAt: string | Date | null },
  role: "admin" | "staff",
  nowMs: number,
): string | null {
  if (!s.desk) return DESK_TEXT.notDesk;
  if (s.status === "cancelled") return DESK_TEXT.already;
  // yönetici-kapsamı: sube düzey; karaokenin şubesi eylemde
  if (role === "admin") return null;
  const at = s.bookedAt === null ? NaN : typeof s.bookedAt === "string" ? Date.parse(s.bookedAt) : s.bookedAt.getTime();
  return Number.isFinite(at) && nowMs - at < DESK_REMOVE_FREE_MINUTES * 60_000 ? null : DESK_TEXT.staffLate;
}

// ---------------------------------------------------------------- Metinler

/**
 * Eklemenin bildirimi (ekran): rezervasyonda sayacın kendiliğinden başlayacağı, kapatmada saatlerin dolu görüneceği.
 * E-posta yazıldıysa misafire giden e-postalar: sitenin onayı ve (`reminder`: rezervasyona bir günden fazla varsa) bir gün
 * kala hatırlatma (src/lib/karaoke/reminder.ts)
 */
export function deskAddedToast(kind: DeskKind, when: string, email: boolean, reminder = false, dil: Dil = "tr"): { title: string; description: string } {
  const soz = karaokeOrtakMetin(dil);
  if (kind === "block") return { title: soz.saatlerKapatildi(when), description: soz.sitedeUygulamadaVeKasada };
  return {
    title: soz.rezervasyonEklendi(when),
    description: soz.saatiGelinceSayacKendiliginden(email ? reminderToast(reminder, dil) : ""),
  };
}

/**
 * İşlem geçmişinin satırı: telefon ve e-posta yok, addan yalnız ilki (sitenin panele gönderdiği gibi; listedeki satır da
 * yalnız ilk adı taşır, işlem geçmişi KVKK temizliğine girmez). `sessionId` verilirse ad yerine oturumun kimliği
 * ("Oturum #42"; kaldırmanın satırı, senkron planı P5 b): ekleme anında panelde oturum henüz yoktur
 */
export function deskLogLine(
  op: DeskOp,
  kind: DeskKind,
  o: { when: string; name: string | null; guests: number | null; note: string | null; email?: boolean; reminder?: boolean; sessionId?: number },
): { action: string; detail: string } {
  if (kind === "block") {
    const reason = blockReason(o.note);
    return {
      action: op === "create" ? "Karaoke saatleri kapatıldı" : "Kapatılan karaoke saatleri açıldı", // dil-sabit: işlem geçmişi Türkçe
      detail: [o.when, reason].filter(Boolean).join(" · "),
    };
  }
  return {
    action: op === "create" ? "Karaoke elle rezervasyon eklendi" : "Karaoke elle rezervasyonu kaldırıldı", // dil-sabit: işlem geçmişi Türkçe
    detail: [o.sessionId !== undefined ? sessionLogRef(o.sessionId) : o.name?.trim().split(/\s+/)[0] || "İsimsiz", o.guests ? `${o.guests} kişi` : null, o.when, op === "create" && o.email ? (o.reminder ? "misafire onay e-postası ve bir gün kala hatırlatma" : "misafire onay e-postası") : null].filter(Boolean).join(" · "), // dil-sabit: işlem geçmişi Türkçe
  };
}

/**
 * Formun başlangıç seçenekleri: odanın saatleri (Doluluk › Oda saatleri; varsayılan 12:00–24:00) içinde ve gece yarısını
 * geçmeden (site takvim gününe yazar); bugünse bitmiş saat çıkmaz. `close` iş günü ölçeğinde (24 = gece yarısı).
 */
export function deskStartHours(hours: { open: number; close: number }, date: string, now: { today: string; minutes: number }): number[] {
  const open = Math.max(0, Math.min(23, hours.open));
  const close = Math.min(24, hours.close);
  const out: number[] = [];
  for (let h = open; h < close; h++) {
    if (date === now.today && (h + 1) * 60 <= now.minutes) continue;
    out.push(h);
  }
  return out;
}

/** Seçilen başlangıçtan kapanışa kadar süreler (1 saat …) */
export function deskLengths(hours: { close: number }, startHour: number): number[] {
  const close = Math.min(24, hours.close);
  const out: number[] = [];
  for (let n = 1; startHour + n <= close; n++) out.push(n);
  return out;
}

/** Formun gün seçenekleri: bugünden 60 gün sonrasına */
export function deskDays(today: string): string[] {
  return Array.from({ length: DESK_DAYS_AHEAD + 1 }, (_, i) => addDays(today, i));
}
