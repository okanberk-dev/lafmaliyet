// "Bu cihazda uyarılar" kartının eylemleri (src/server/actions/push.ts): kart çevrilmiş ekranda durur, eylemin döndürdüğü
// ileti de kişinin dilindedir; Türkçe gören kişide metin harfi harfine aynı.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import type { Dil } from "../src/lib/dil";

let dil: Dil = "tr";
let gonderim = { sent: 0, failed: 0 };
let push: typeof import("../src/server/actions/push");

/** Satır bulunamayan veritabanı: zincirin her halkası kendisi, sonucu boş liste */
const bosDb: unknown = new Proxy(() => {}, {
  get: (_, ad) => (ad === "then" ? (tamam: (v: unknown[]) => void) => tamam([]) : bosDb),
  apply: () => bosDb,
});

before(async () => {
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("../src/server/dil", { __esModule: true, istekDili: async () => dil });
  stub("../src/server/errors/action", { reportActionError: () => {} });
  stub("../src/server/auth/dal", { requireUser: async () => ({ id: 1, role: "admin", subeKapsami: null }) });
  stub("../src/server/db", { getDb: () => bosDb, schema: await import("../src/server/db/schema") });
  stub("../src/server/push/send", { sendPush: async () => gonderim });
  push = await import("../src/server/actions/push");
});

const ANAHTAR = "A".repeat(24);
const abonelik = (endpoint: string, anahtar = ANAHTAR) => push.savePushSubscription({ endpoint, keys: { p256dh: anahtar, auth: ANAHTAR } });
const TANINAN = "https://fcm.googleapis.com/fcm/send/ornek";

const OLAYLAR: readonly [ad: string, calistir: () => Promise<{ ok: boolean; error?: string }>, tr: string, en: string][] = [
  ["deneme, kayıtlı cihaz yok", () => ((gonderim = { sent: 0, failed: 0 }), push.sendTestPush()), "Kayıtlı cihaz yok; önce bu cihazda bildirimleri açın", "No device is registered; turn on notifications on this device first"],
  ["deneme gönderilemedi", () => ((gonderim = { sent: 0, failed: 1 }), push.sendTestPush()), "Bildirim gönderilemedi; birazdan yeniden deneyin", "The notification couldn’t be sent; try again in a little while"],
  ["konu, kayıt silinmiş", () => push.setPushTopics(TANINAN, { karaoke: true, reminders: true }), "Bu cihaz bildirimlere kayıtlı değil; önce bildirimleri açın", "This device isn’t registered for notifications; turn on notifications first"],
  ["tanınmayan servis", () => abonelik("https://ornek.com/bildirim"), "Bu tarayıcının bildirim servisi tanınmadı", "This browser’s notification service isn’t recognised"],
  ["bozuk anahtar", () => abonelik(TANINAN, "!".repeat(24)), "Geçersiz anahtar", "Invalid key"],
  ["hesap yok", () => abonelik(TANINAN), "Kullanıcı bulunamadı", "User not found"],
];

test("iletiler kişinin dilinde; Türkçesi bugünkü", async () => {
  for (const [ad, calistir, tr, en] of OLAYLAR) {
    dil = "tr";
    assert.deepEqual(await calistir(), { ok: false, error: tr }, ad);
    dil = "en";
    assert.deepEqual(await calistir(), { ok: false, error: en }, ad);
  }
});
