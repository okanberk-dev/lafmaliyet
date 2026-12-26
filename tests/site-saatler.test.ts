// Şube açılış saatleri (site ↔ panel; docs/SUBE.md › Açılış saatleri), veritabanısız: sözleşmenin ayrıştırılması (yalnız
// version 1), formun denetimi, sitenin 400 alanının iletisi, sahte siteyle okuma ve yazım (imzalı istek, changed:false,
// hata kodları), eylemin yetki ve kapsam kaynağı. Çalıştırma: npx tsx --test tests/site-saatler.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import { BLANK_WEEK, canResetToSiteDefault, hoursResponseOf, hoursSourceText, sameWeek, siteFieldMessage, weeklyHoursError, weeklyHoursLog, type WeeklyHours } from "../src/lib/site-hours";

const ROOT = join(__dirname, "..");
const week = (patch: Partial<WeeklyHours> = {}): WeeklyHours => ({ ...BLANK_WEEK, ...patch });
const item = (branch: string, source: string, w: unknown = week()) => ({ branch, weeklyHours: w, source, label: "10:00 - 23:00", updatedAt: "" });

test("sözleşme: yalnız version 1; bozuk öğe atlanır; null hafta 'none' için geçerli", () => {
  assert.equal(hoursResponseOf({ version: 2, branches: [] }), null);
  assert.equal(hoursResponseOf({ branches: [] }), null);
  assert.equal(hoursResponseOf(null), null);
  const r = hoursResponseOf({ version: 1, branches: [item("tuzla", "settings"), item("marina", "site"), item("x", "bilinmez"), item("y", "panel", { mon: {} }), item("z", "none", null)] });
  assert.deepEqual(
    r?.map((b) => [b.branch, b.source, b.weeklyHours === null]),
    [
      ["tuzla", "settings", false],
      ["marina", "site", false],
      ["z", "none", true],
    ],
  );
});

test("form: kapalı gün denetlenmez; bozuk saat günün adıyla; aynı hafta", () => {
  assert.equal(weeklyHoursError(week()), null);
  assert.deepEqual(weeklyHoursError(week({ wed: { open: "9:00", close: "23:00", closed: false } })), { day: "wed", field: "open", message: "Çarşamba: açılış saati SS:DD olmalı" });
  assert.equal(weeklyHoursError(week({ wed: { open: "", close: "", closed: true } })), null);
  // Gece yarısını geçen kapanış geçerli (kapanış açılıştan önce)
  assert.equal(weeklyHoursError(week({ fri: { open: "10:00", close: "02:00", closed: false } })), null);
  assert.equal(weeklyHoursError(week({ sun: { open: "10:00", close: "24:00", closed: false } }))?.field, "close");
  assert.equal(sameWeek(week({ mon: { open: "1", close: "2", closed: true } }), week({ mon: { open: "3", close: "4", closed: true } })), true);
  assert.equal(sameWeek(week(), week({ mon: { open: "11:00", close: "23:00", closed: false } })), false);
  assert.equal(siteFieldMessage("weeklyHours.sat.close"), "Cumartesi: kapanış saati site tarafından kabul edilmedi");
  assert.equal(siteFieldMessage("branch"), "Site bu şubeyi tanımıyor");
  assert.equal(siteFieldMessage(undefined), null);
  assert.match(hoursSourceText({ source: "site", label: "10:00 - 23:00" }), /varsayılan: 10:00 - 23:00/);
  // Saatin tek yazanı panelin kartı (site #340): "son kaydeden geçer" denmez, yanlış da olmaz (site önce ya da sonra yayına girse de)
  assert.equal(hoursSourceText({ source: "settings", label: "" }), "Sitenin Ayarlar › Saatler'inde girilmiş. Saatler buradan değişir; site ve uygulama buradan alır.");
  assert.doesNotMatch(hoursSourceText({ source: "settings", label: "" }), /son kaydeden/);
  // "Sitenin varsayılanına dön" yalnız panelden girilmiş saatte: Tuzla'nın haftasında (settings) site null'u 400 ile reddeder
  assert.equal(canResetToSiteDefault({ source: "panel" }), true);
  for (const source of ["settings", "site", "none"] as const) assert.equal(canResetToSiteDefault({ source }), false);
  assert.equal(canResetToSiteDefault(null), false);
});

test("site: imzalı okuma ve yazım; changed:false; 400 alanı; 404 ve ağ hatası; anahtarsız kapalı", async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const { readSiteHours, writeSiteHours } = await import("../src/server/site-hours");
  const real = globalThis.fetch;
  const env = { secret: process.env.KARAOKE_SYNC_SECRET, url: process.env.LAFFOGATO_URL };
  const seen: { method: string; url: string; signed: boolean; body: string }[] = [];
  let reply: () => Response = () => new Response("{}");
  globalThis.fetch = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    seen.push({ method: init?.method ?? "GET", url: String(input), signed: /^v1=[0-9a-f]{64}$/.test(h.get("x-laf-signature") ?? ""), body: String(init?.body ?? "") });
    return reply();
  }) as typeof fetch;
  try {
    delete process.env.KARAOKE_SYNC_SECRET;
    assert.deepEqual(await readSiteHours(), { status: "off" });
    assert.equal(seen.length, 0);
    process.env.KARAOKE_SYNC_SECRET = "s".repeat(40);
    process.env.LAFFOGATO_URL = "https://site.test";
    reply = () => Response.json({ version: 1, branches: [item("marina", "site")] });
    const r = await readSiteHours();
    assert.equal(r.status, "ok");
    assert.deepEqual(seen.at(-1), { method: "GET", url: "https://site.test/api/panel/hours", signed: true, body: "" });
    reply = () => Response.json({ ok: true, branch: "marina", changed: false, hours: item("marina", "panel") });
    const w = await writeSiteHours("marina", week(), "Ali");
    assert.deepEqual(w.ok && [w.changed, w.hours?.source], [false, "panel"]);
    assert.deepEqual(JSON.parse(seen.at(-1)!.body), { branch: "marina", weeklyHours: week(), actor: "Ali" });
    assert.equal(seen.at(-1)!.signed, true);
    reply = () => Response.json({ error: "invalid", field: "weeklyHours.mon.open" }, { status: 400 });
    assert.deepEqual(await writeSiteHours("marina", week(), "Ali"), { ok: false, error: "Pazartesi: açılış saati site tarafından kabul edilmedi" });
    reply = () => new Response("yok", { status: 404 });
    assert.deepEqual(await writeSiteHours("marina", null, "Ali"), { ok: false, error: "Sitenin bu sürümü şube saatlerini panele açmıyor." });
    assert.deepEqual(await readSiteHours(), { status: "error", message: "Sitenin bu sürümü şube saatlerini panele açmıyor." });
    reply = () => {
      throw new TypeError("ağ");
    };
    assert.deepEqual(await writeSiteHours("marina", week(), "Ali"), { ok: false, error: "Site yanıt vermedi; biraz sonra yeniden deneyin." });
    // Hata iletisinde anahtar yok
    assert.equal(JSON.stringify(await readSiteHours()).includes("s".repeat(40)), false);
  } finally {
    globalThis.fetch = real;
    if (env.secret === undefined) delete process.env.KARAOKE_SYNC_SECRET;
    else process.env.KARAOKE_SYNC_SECRET = env.secret;
    if (env.url === undefined) delete process.env.LAFFOGATO_URL;
    else process.env.LAFFOGATO_URL = env.url;
  }
});

test("işlem geçmişi: haftanın özetinde her günün adı farklı; kapalı gün ve sitenin varsayılanı", () => {
  const gun = { open: "10:00", close: "23:00", closed: false };
  const hafta = { mon: gun, tue: gun, wed: gun, thu: gun, fri: { ...gun, close: "02:00" }, sat: { ...gun, close: "02:00" }, sun: { ...gun, closed: true } };
  assert.equal(
    weeklyHoursLog(hafta),
    "Pzt 10:00-23:00, Sal 10:00-23:00, Çar 10:00-23:00, Per 10:00-23:00, Cum 10:00-02:00, Cmt 10:00-02:00, Paz kapalı",
  );
  assert.equal(new Set(weeklyHoursLog(hafta).split(", ").map((x) => x.split(" ")[0])).size, 7);
  assert.equal(weeklyHoursLog(null), "sitenin varsayılanı");
  assert.match(readFileSync(join(ROOT, "src/server/actions/branch-hours.ts"), "utf8"), /logActivity\(me, "Açılış saatleri", `\$\{branch\.name\}: \$\{weeklyHoursLog\(d\.weeklyHours\)\}`/);
});

test("kaynak: eylem yalnız yönetici, yalnız siteye bağlı şube, sunucuda yeniden denetler; kart kendi Suspense'inde", () => {
  const action = readFileSync(join(ROOT, "src/server/actions/branch-hours.ts"), "utf8");
  assert.match(action, /^"use server";/);
  assert.match(action, /const me = await requireAdmin\((?:"sube")?\);\s*const d = input\.parse\(raw\);/);
  assert.match(action, /if \(!hasFeature\(branch, "site"\)\) throw new UserError/);
  assert.match(action, /const bad = weeklyHoursError\(d\.weeklyHours, "tr"\);/);
  const page = readFileSync(join(ROOT, "src/app/panel/subeler/[id]/page.tsx"), "utf8");
  assert.match(page, /hasFeature\(branch, "site"\) \? \(\s*<Suspense fallback=\{null\}>\s*<BranchHoursSection/);
});
