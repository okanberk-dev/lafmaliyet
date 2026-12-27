/**
 * Karaoke ekranının listesi çizilmiş haliyle: dar ekranda satır bölününce ayraç ("·") önceki satırın sonunda kalır, yeni
 * satır onunla başlamaz; tutar yalnız yöneticiye çizilir. Ölçüler (320-430 px) tarayıcıda bakılır; buradaki kural
 * tarayıcının satırı nereden bölebileceğidir: ayraçtan önce sıradan boşluk ya da ayrı bir kutu yoktur.
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createElement, type FunctionComponent, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DilSaglayici } from "../src/components/dil/dil-saglayici";
import type { Dil } from "../src/lib/dil";
import { monthStats } from "../src/lib/karaoke/month";
import { DEFAULT_ROOM_HOURS } from "../src/lib/karaoke/occupancy";
import type { KaraokeSessionDTO } from "../src/lib/karaoke/session";

/** Ekran `server-only` taşıyan eylemleri de yükler: testte boş işaretle */
const sunucuIsareti = createRequire(import.meta.url).resolve("server-only");
createRequire(import.meta.url).cache[sunucuIsareti] = { id: sunucuIsareti, filename: sunucuIsareti, loaded: true, exports: {} } as unknown as NodeJS.Module;

// 26 Aralık 2026 Cumartesi 20:00 (Türkiye)
const SIMDI = Date.parse("2026-12-26T17:00:00Z");
const an = (saat: number) => new Date(SIMDI + saat * 3_600_000).toISOString();
let no = 0;
const oturum = (o: Partial<KaraokeSessionDTO>): KaraokeSessionDTO => {
  no += 1;
  return {
    id: no, source: "site", externalId: `r${no}`, date: "2026-12-26", startsAt: an(2), endsAt: an(4), extraMinutes: 0, endedAt: null, endedBy: null, guests: 12,
    customerName: "Abdurrahman Karamustafaoğlu", note: null, status: "confirmed", paymentStatus: "unpaid", totalMinor: 125_000, refund: null, refundMinor: null,
    lastEvent: null, lastEventAt: null, createdBy: null, noShowAt: null, noShowBy: null, desk: null, bookedAt: null, reminder: null, ...o,
  } as KaraokeSessionDTO;
};
const suren = oturum({ source: "panel", externalId: null, startsAt: an(-1), endsAt: an(0.2), extraMinutes: 30, createdBy: "Ayşe", totalMinor: null });
const rezervasyonlar = [
  oturum({ desk: "booking", reminder: { state: "pending", at: an(23) } }),
  oturum({ source: "panel", externalId: null, startsAt: an(-4), endsAt: an(-3), endedAt: an(-3), endedBy: "Mehmet", createdBy: "Mehmet", totalMinor: null }),
  oturum({ status: "cancelled", paymentStatus: "refunded", refund: "partial", refundMinor: 5_000 }),
];
const kapali = oturum({ desk: "block", customerName: null, guests: null, note: "Oda bakımda", startsAt: an(-1), endsAt: an(1), totalMinor: null });

async function ciz(rol: "admin" | "staff", dil: Dil, liste: KaraokeSessionDTO[]) {
  const { KaraokeBoard } = await import("../src/app/panel/karaoke/karaoke-board");
  const { KaraokeAdmin } = await import("../src/app/panel/karaoke/karaoke-admin");
  const kok = (oge: ReactNode) => renderToStaticMarkup(createElement(DilSaglayici as FunctionComponent<{ dil: Dil; children?: ReactNode }>, { dil }, oge));
  const gecmis = kok(
    createElement(KaraokeAdmin, { history: liste, stats: monthStats(liste), monthLabel: "Aralık 2026", sync: null, configured: true, devices: 1, siteAdminBase: "", sitePanelUrl: "", nowMs: SIMDI }),
  );
  return {
    pano: kok(createElement(KaraokeBoard, { role: rol, upcoming: liste, siteAdminBase: null, configured: true, serverNow: SIMDI, roomHours: DEFAULT_ROOM_HOURS })),
    /** "Son 30 gün" listesi (kart başlıkları değil) */
    gecmis: gecmis.slice(gecmis.indexOf("<ul"), gecmis.indexOf("</ul>")),
  };
}

/** Satır başına düşebilecek ayraçlar: öncesinde bölünmez boşluk olmayan her "·" (yer kaplamayan nokta satırda kalır) */
const satirBasiAyrac = (html: string) =>
  [...html.replace(/<span class="inline-block w-0 indent-1">·<\/span>/g, "").matchAll(/.{0,24}[^\u00a0]·.{0,24}/g)]
    .map((m) => m[0])
    // Kapatılan saatin satırı: "Kapalı ·" ve "17:00· neden" sütunun en dar haline de (7rem) sığar, ayraçtan bölünmez
    .filter((x) => !/>(Kapalı|Closed) · <|">· Oda bakımda</.test(x));

test("karaoke listesi: satır bölününce yeni satır '·' ile başlamaz (süren oturum, sıradaki, kapalı oda, rozetler, kişi sayısı, geçmiş)", async () => {
  for (const dil of ["tr", "en"] as const)
    for (const rol of ["admin", "staff"] as const)
      for (const liste of [[suren, ...rezervasyonlar], rezervasyonlar, [kapali, ...rezervasyonlar]]) {
        const c = await ciz(rol, dil, liste);
        assert.deepEqual(satirBasiAyrac(c.pano), [], `${dil} ${rol} pano`);
        assert.deepEqual(satirBasiAyrac(c.gecmis), [], `${dil} geçmiş`);
        // Ayraçlar kalkmadı: ad ile kişi sayısı arasında yine "·" var
        assert.match(c.pano, /Karamustafaoğlu<span [^>]*><span [^>]*>·<\/span>\s+12 (kişi|people)</);
      }
});

test("karaoke listesi: hatırlatma rozetinin simgesi yazı alta inince ezilmez; geçmişte ad harf harf kırılmaz", async () => {
  const c = await ciz("staff", "tr", rezervasyonlar);
  const simge = /<svg [^>]*lucide-mail[^>]*>/.exec(c.pano)?.[0] ?? "";
  assert.match(simge, /width="12" height="12"/);
  assert.match(simge, /class="[^"]*\bshrink-0\b/);
  assert.match(c.gecmis, /class="min-w-0 grow basis-28 break-words/);
});

test("karaoke listesi: tutarı yalnız yönetici görür (depoda tutarlı veri kalsa da personele çizilmez)", async () => {
  for (const dil of ["tr", "en"] as const) {
    assert.match((await ciz("admin", dil, rezervasyonlar)).pano, /1[.,]250\u00a0₺/);
    assert.doesNotMatch((await ciz("staff", dil, rezervasyonlar)).pano, /₺|1[.,]250/);
  }
});
