/**
 * Hesap e-postaları alıcının dilinde (docs/BILDIRIMLER.md › Alıcının dili): davet, parola, sıfırlama, yeni cihaz, hesap
 * kilidi, parola kurtarma, uygulama bağlantısı, kasa açılışı, şube kurulumu. Dil verilmeyen çağrı Türkçedir.
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { accessEmail, accessSubject, credentialsText, linkAccessInfo, type AccessInfo } from "../src/app/panel/kullanicilar/access";
import { newDeviceBell } from "../src/lib/admin-security";
import { baglandiMail, serbestMail } from "../src/lib/asilpos/kasa-acilis-mail";
import { kurulumMail } from "../src/lib/asilpos/kurulum-mail";
import { kilitSuresi, kilitSuresiMetni } from "../src/lib/giris-kilidi";
import { dileGore } from "../src/lib/notify-recipients";
import { renderNewDeviceNotice } from "../src/server/auth/new-device-notice";
import { renderConnectedNotice } from "../src/server/mcp/notice";

import { ingilizceIleti, turkceSozler } from "./helpers/ileti-ingilizce";

const PANEL = "https://panel.ornek.com";
const AT = new Date("2026-12-10T09:00:00Z");
const SON = new Date("2026-12-13T11:30:00Z");

let kilit: typeof import("../src/server/auth/kilit-uyarisi");
let kurtarma: typeof import("../src/server/auth/parola-kurtarma");
before(async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  kilit = await import("../src/server/auth/kilit-uyarisi");
  kurtarma = await import("../src/server/auth/parola-kurtarma");
});

test("davet İngilizce: konu, düğme, düz metin, bağlantı kişinin dilini taşır", () => {
  const info = linkAccessInfo(PANEL, { id: 4, name: "Jane Doe", email: "jane@ornek.com" }, "invite", "anahtar", SON, "asil", "en");
  const mail = accessEmail(info);
  ingilizceIleti("davet", mail);
  assert.equal(mail.subject, "You’re invited to the Asil admin panel");
  assert.match(mail.html, /href="https:\/\/panel\.ornek\.com\/davet\?t=anahtar&amp;dil=en"/);
  assert.match(mail.html, />Set my password</);
  assert.match(mail.html, />Asil admin panel<\/div>/, "markasız başlık alıcının dilinde");
  assert.equal(
    mail.text,
    [
      "Hello Jane, you’ve been invited to the Asil admin panel.",
      "",
      "Open this link to set your password:",
      "https://panel.ornek.com/davet?t=anahtar&dil=en",
      "(Works once. Valid until: Sunday 13 December 2026 14:30)",
      "",
      "Then sign in to the panel with these details:",
      "Panel: https://panel.ornek.com/giris",
      "Email: jane@ornek.com",
    ].join("\n"),
  );
  assert.equal(credentialsText(info), mail.text, "WhatsApp ve kopyalanan mesaj e-postanın düz metniyle aynı");
});

test("parola, sıfırlama ve yenilenen bağlantı: her neden iki markada İngilizce; Türkçesi alan taşımaz", () => {
  for (const kind of ["password", "invite", "reset"] as const)
    for (const reason of [undefined, "new", "set", "changed", "renewed"] as const)
      for (const marka of [undefined, "asil"] as const) {
        const info: AccessInfo = { kind, reason, marka, userId: 1, name: "Jane", email: "jane@ornek.com", loginUrl: `${PANEL}/giris`, password: "h7Kp-x3Mq", link: `${PANEL}/davet?t=1&dil=en`, expiresAt: SON.toISOString() };
        ingilizceIleti(`${kind} ${reason} ${marka}`, accessEmail({ ...info, dil: "en" }));
        assert.deepEqual(accessEmail({ ...info, dil: "tr" }), accessEmail(info));
      }
  assert.equal(accessSubject({ kind: "password", dil: "en" }), "Welcome to the L’Affogato panel");
  assert.equal(accessSubject({ kind: "reset", dil: "en" }), "L’Affogato panel: password reset");
  assert.ok(!("dil" in linkAccessInfo(PANEL, { id: 4, name: "A", email: "a@ornek.com" }, "reset", "x", SON)), "Türkçe hesabın verisi bugünkü gibi");
});

test("yeni cihaz: e-posta ve zil satırı; tanınmayan tarayıcının kayıttaki adı da çevrilir", () => {
  const mail = renderNewDeviceNotice({ name: "Jane Doe", detail: "Tarayıcı · IP 85.105.12.x", at: AT, base: PANEL, marka: "asil", dil: "en" });
  ingilizceIleti("yeni cihaz", mail);
  assert.match(mail.text, /Jane, at 10\.12\.2026 12:00 your account on the Asil admin panel was signed in to from a browser that hadn’t been used before: Browser · IP 85\.105\.12\.x\./);
  assert.match(mail.html, /Thursday 10 December/);
  const zil = newDeviceBell({ id: 3, detail: "Tarayıcı", at: "10.12.2026 12:00" }, "en");
  assert.deepEqual(turkceSozler(`${zil.title} ${zil.body}`), []);
  assert.equal(zil.id, "yeni-cihaz-3", "kimlik dile bağlı değil: okunan satır okunmuş kalır");
});

test("hesap kilidi: yerin ve sürenin sözü alıcının dilinde, işlem geçmişininki Türkçe kalır", () => {
  const i = { name: "Jane Doe", where: "iki adımlı kod (yönetim konsolu)", sure: kilitSuresi(60, "en"), seri: 2, at: AT, base: PANEL };
  const mail = kilit.renderKilitUyarisi({ ...i, dil: "en" });
  ingilizceIleti("kilit", mail);
  assert.match(mail.text, /\(2-step code \(management console\)\)\. The account is locked for 1 hour; this is lock number 2 in a row\./);
  assert.equal(kilitSuresi(15, "en"), "15 minutes");
  assert.equal(kilitSuresiMetni(360), "6 saat");
});

test("logLock'un yazdığı her yerin İngilizcesi var", async () => {
  const { readFileSync } = await import("node:fs");
  const { guvenlikEpostaMetin } = await import("../src/lib/hesap-eposta-metin");
  const yerler = ["src/server/asilpos/acilis.ts", "src/server/actions/yonetim-giris.ts", "src/server/actions/yonetim-parola.ts", "src/server/actions/auth.ts"].flatMap((f) => [...readFileSync(f, "utf8").matchAll(/logLock\(user, "([^"]+)"/g)].map((x) => x[1]));
  assert.ok(yerler.length >= 7);
  for (const y of yerler) assert.ok((Object.values(guvenlikEpostaMetin.tr.yer) as string[]).includes(y), y);
});

test("parola kurtarma, uygulama bağlantısı, kasa açılışı", () => {
  for (const kalan of [0, 1, 4]) ingilizceIleti(`kurtarma ${kalan}`, kurtarma.renderParolaKurtarmaBildirimi({ name: "Jane", kalan, at: AT, link: PANEL, dil: "en" }));
  assert.match(kurtarma.renderParolaKurtarmaBildirimi({ name: "Jane", kalan: 1, at: AT, link: PANEL, dil: "en" }).text, /You have 1 password recovery code left\./);
  const mcp = renderConnectedNotice({ name: "Jane", label: "Claude", host: "claude.ai", at: AT, base: PANEL, dil: "en" });
  ingilizceIleti("bağlantı", mcp);
  assert.match(mcp.text, /Jane, as of 10\.12\.2026 12:00 Claude \(claude\.ai\) can read your L’Affogato panel \(read-only\)\./);
  const k = { sube: "Westlands", kim: "jane@ornek.com", zaman: "Thursday 10 December 2026 12:00", kasa: "K-1" };
  ingilizceIleti("kasa bağlandı", baglandiMail(k, "en"));
  ingilizceIleti("kasa bağlandı, kimliksiz", baglandiMail({ ...k, kasa: null }, "en"));
  ingilizceIleti("kasa serbest", serbestMail(k, "en"));
});

test("şube kurulumu: hesapsız adreste şubenin dili; uzaktan yönetim yalnız hazırsa vaat edilir", () => {
  for (const inviteUrl of [null, `${PANEL}/davet?t=1&dil=en`])
    for (const uzaktanBekliyor of [true, false]) {
      const mail = kurulumMail({ branchName: "Westlands", downloadUrl: `${PANEL}/kurulum`, inviteUrl, loginUrl: `${PANEL}/giris`, until: "Sunday 13 December 2026 14:30", marka: "asil", uzaktanBekliyor, dil: "en" });
      ingilizceIleti("kurulum", mail, ["AsilPOS-Kur"]);
      assert.equal(mail.subject, "Westlands branch: AsilPOS setup");
      assert.equal(/remote management/.test(mail.html), !uzaktanBekliyor);
      assert.doesNotMatch(mail.html + mail.text, /Affogato/);
    }
});

test("alıcılar dile göre: Türkçe grup önce, sıra korunur, tek dilde tek grup", () => {
  const dil = (e: string) => (e.startsWith("en") ? "en" : "tr") as "tr" | "en";
  assert.deepEqual(dileGore(["en1@x", "tr1@x", "en2@x", "tr2@x"], dil), [
    { dil: "tr", to: ["tr1@x", "tr2@x"] },
    { dil: "en", to: ["en1@x", "en2@x"] },
  ]);
  assert.deepEqual(dileGore(["tr2@x", "tr1@x"], dil), [{ dil: "tr", to: ["tr2@x", "tr1@x"] }]);
  assert.deepEqual(dileGore([], dil), []);
});
