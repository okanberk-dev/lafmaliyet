// E-postanın neden gitmediği okuyanın dilinde (docs/DIL.md › Saklanan metin): neden raporun satırında ve gönderim günlüğünde
// Türkçe durur; yöneticinin ekranında, gönderimin sonucunda ve deneme e-postasında çevrilir.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { epostaGonderimMetin } from "../src/lib/eposta-gonderim-metin";
import { kasaRaporuMetin } from "../src/lib/kasa-raporu-metin";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { allDroppedSentence, type BlockReason } from "../src/lib/notify-recipients";
import { emailErrorFor, emailFailedLine, epostaNedeni, STAFF_EMAIL_ERROR, staffEmailError } from "../src/lib/staff-errors";
import { postEmail, resendErrorText, UNCERTAIN_SEND_TEXT } from "../src/server/notify/resend-http";

const kaynak = (p: string) => readFileSync(join(import.meta.dirname, "..", p), "utf8");
const govde = (message: string) => JSON.stringify({ message });

/** [Saklanan neden, İngilizcesi] */
const NEDENLER: [string, string][] = [
  [resendErrorText(403, govde("The ornek.com domain is not verified. Please, add and verify your domain.")), "The domain ornek.com isn’t verified in Resend; no email can go out from this address. Enter a verified sender address."],
  [resendErrorText(403, govde("You can only send testing emails to your own email address")), "The Resend account is in test mode: it can only send to the account’s own address."],
  [resendErrorText(401, govde("API key is invalid")), "The Resend API key is invalid or not authorised (RESEND_API_KEY)."],
  [resendErrorText(422, govde("Invalid `from` field")), "The sender address isn’t in a valid format (Name <name@example.com>)."],
  [resendErrorText(422, govde("Invalid `to` field")), "The recipient address isn’t in a valid format."],
  [resendErrorText(429, govde("You have reached your daily quota")), "The Resend sending quota is used up; try again when it renews."],
  [resendErrorText(429, ""), "Resend is getting too many requests right now; try again a little later."],
  [resendErrorText(503, ""), "Resend isn’t responding right now; try again a little later."],
  [resendErrorText(418, govde("Teapot (short): no.")), "Resend didn’t accept the message (HTTP 418): Teapot (short): no."],
  [resendErrorText(400, ""), "Resend didn’t accept the message (HTTP 400)."],
  [UNCERTAIN_SEND_TEXT, "Resend didn’t respond; the email may still have been sent."],
  [kasaRaporuMetin.tr.staffErrors.ePostaKurulmamis, kasaRaporuMetin.en.staffErrors.ePostaKurulmamis],
  [kasaRaporuMetin.tr.staffErrors.anahtarYok, kasaRaporuMetin.en.staffErrors.anahtarYok],
];

test("saklanan her neden: yöneticiye İngilizcesi, Türkçesi olduğu gibi; personele sabit metin", () => {
  for (const [tr, en] of NEDENLER) {
    assert.equal(epostaNedeni(tr, "en"), en);
    assert.equal(epostaNedeni(tr, "tr"), tr);
    assert.equal(emailErrorFor("admin", tr), tr);
    assert.equal(emailErrorFor("admin", tr, "en"), en);
    assert.equal(emailErrorFor("manager", tr, "en"), staffEmailError("en"));
    assert.equal(emailFailedLine(tr), `E-posta gitmedi: ${tr}`);
    assert.equal(emailFailedLine(tr, "en"), `The email wasn’t sent: ${en}`);
    // Sunucunun çevirdiği neden ekranda ikinci kez okununca aynı kalır
    assert.equal(emailFailedLine(en, "en"), `The email wasn’t sent: ${en}`);
    assert.deepEqual(turkceKalanlar(en, TURKCE_ASCII), [], en);
  }
  assert.equal(emailFailedLine(STAFF_EMAIL_ERROR, "en"), staffEmailError("en"));
  assert.equal(epostaNedeni("Unknown reason", "en"), "Unknown reason");
});

test("gönderimin kendi nedenleri: ulaşılamadı, süre yetmedi, adres yok", async () => {
  const ileti = { from: "a@ornek.com", to: ["b@ornek.com"], subject: "s", html: "h", text: "t" };
  const io = { fetch: async () => Promise.reject(new Error("fetch failed")), sleep: async () => {}, now: () => 1000, timeout: () => new AbortController().signal };
  const hata = async (o: Parameters<typeof postEmail>[2], m = ileti) => {
    const r = await postEmail("anahtar", m, o, io);
    return r.ok ? "" : r.error;
  };
  const uc = [await hata({ attempts: 1 }), await hata({ deadlineAt: 1000 }), await hata({}, { ...ileti, to: [] })];
  assert.deepEqual(uc, ["Resend'e ulaşılamadı: fetch failed", "Süre yetmedi; e-posta gönderilmedi.", "Bildirim adresi yok."]);
  assert.deepEqual(uc.map((x) => epostaNedeni(x, "en")), ["Resend couldn’t be reached: fetch failed", "Time ran out; the email wasn’t sent.", "There is no address to send to."]);
});

test("alıcıların hepsi düştü: adresler aynı, cümle ve hesabın türü okuyanın dilinde", () => {
  const dusen = (["staff", "manager", "inactive"] as BlockReason[]).map((reason, i) => ({ email: `kisi${i}@ornek.com`, reason }));
  for (const liste of [dusen, [...dusen, { email: "sinirli@ornek.com", reason: "kapsamli" as const }]]) {
    const metin = (dil: "tr" | "en") => kasaRaporuMetin(dil).staffErrors.yoneticininAdresi(allDroppedSentence("Alıcıların", liste, dil));
    assert.equal(epostaNedeni(metin("tr"), "en"), metin("en"));
    assert.equal(epostaNedeni(metin("tr"), "tr"), metin("tr"));
    assert.deepEqual(turkceKalanlar(metin("en").replace(/\S+@\S+/g, ""), TURKCE_ASCII), []);
    assert.match(metin("en"), /^Recipients: /);
  }
  assert.equal(allDroppedSentence("Alıcıların", dusen.slice(0, 1)), "Alıcıların hepsi personel, müdür ya da pasif hesaba ait: kisi0@ornek.com (personel hesabı).");
  assert.match(allDroppedSentence("Etkin bildirim adreslerinin", dusen.slice(0, 1), "en"), /^Active notification addresses: /);
});

test("nedeni gösteren her yol aynı işlevden geçer; gönderimin metni yalnız katalogda", () => {
  assert.match(kaynak("src/server/actions/cash-report.ts"), /throw new UserError\(ikiDilde\(\(dil\) => epostaNedeni\(res\.error, dil\)\)\)/);
  assert.doesNotMatch(kaynak("src/server/actions/cash-report.ts"), /new UserError\(res\.error\)/);
  const resend = kaynak("src/server/notify/resend-http.ts").replace(/^\s*(\/\/|\/?\*).*$/gm, "");
  assert.doesNotMatch(resend, /error: ["`]|return ["`]/);
  for (const v of Object.values(epostaGonderimMetin.tr)) if (typeof v === "string") assert.ok(!resend.includes(v), v);
});
