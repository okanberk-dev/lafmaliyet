// E-postanın markası alıcının şubesine göre (src/lib/eposta-marka.ts; docs/BILDIRIMLER.md › E-postanın markası): mağazaya ya
// da yurt dışı şubesine kilitli kişinin davet, parola, hoş geldin, vardiya, kontrol listesi, kurulum, yeni cihaz ve gün sonu
// e-postasında L'Affogato'nun adı, logosu ve gönderen adı yok; kafe alıcısınınki değişmez. Yeni İngilizce şubenin hesabı
// yalnız şubenin adını taşır. Gönderim gerçek Postgres'te: tests/eposta-marka-db.test.ts
// Çalıştırma: npx tsx --test tests/eposta-marka.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { accessEmail, credentialsText, linkAccessInfo, markaAlani, type AccessInfo } from "../src/app/panel/kullanicilar/access";
import { SAMPLES } from "./helpers/gun-sonu-eposta-ornek";

import { renderPavoMail } from "../src/lib/asilpos/bank-pos";
import { dayEndTextSections, renderDayEnd, renderPhotoMail, renderStaffDayEnd } from "../src/lib/asilpos/gun-sonu";
import { kurulumMail } from "../src/lib/asilpos/kurulum-mail";
import type { ChecklistAlert } from "../src/lib/checklist-alerts";
import { EMAIL_ASIL_HTML, EMAIL_LOGO_HTML } from "../src/lib/email-kit";
import { epostaMarkasi, epostaMarkasiOf, kapsaminMarkasi, markaliGonderen, type EpostaMarkasi } from "../src/lib/eposta-marka";
import { paraBicimi } from "../src/lib/format";
import { cashEmailSections } from "../src/lib/cash-report";
import { subeHesapAdi } from "../src/lib/sube-tipi";
import { renderNewDeviceNotice } from "../src/server/auth/new-device-notice";
import { renderCashReport } from "../src/server/notify/cash-report-template";
import { renderChecklistAlert } from "../src/server/notify/checklist-alert-template";
import { renderDigestPara } from "../src/server/notify/digest-template";
import { renderShiftChange } from "../src/server/notify/vardiya-template";
import { renderWeekly } from "../src/server/notify/weekly-template";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const TABAN = "https://panel.ornek.invalid";
const KISI = { id: 7, name: "Deneme Kişi", email: "deneme@ornek.invalid" };
const SON = new Date("2026-12-24T12:00:00Z");

/** Kişiye giden her e-posta, markayla; `marka` verilmezse alan hiç geçmez (kafenin çağrısı) */
function epostalar(marka?: EpostaMarkasi): Record<string, { subject: string; html: string; text: string }> {
  const m = marka ? { marka } : {};
  const bag = (kind: "invite" | "reset", reason?: AccessInfo["reason"]): AccessInfo => ({ ...linkAccessInfo(TABAN, KISI, kind, "ham-anahtar", SON, marka), ...(reason ? { reason } : {}) });
  const parola = (reason?: AccessInfo["reason"]): AccessInfo => ({ kind: "password", userId: KISI.id, name: KISI.name, email: KISI.email, loginUrl: `${TABAN}/giris`, password: "Deneme-1", ...(reason ? { reason } : {}), ...markaAlani(marka ?? "laffogato") });
  const uyari: ChecklistAlert = { key: "k", kind: "late", templateId: 1, listName: "Kapanış", branchId: "s", slot: null, until: "22:00", missing: ["Kapı kilitlendi"] };
  const z = { zNo: 5, receipts: 10, zTotal: 1000, cash: 400, card: 600, mealCard: 0, other: 0 };
  const kur = { branchName: "Nairobi", downloadUrl: `${TABAN}/asilpos/indir/k`, loginUrl: `${TABAN}/giris`, until: "10 Ocak 2027", ...m };
  return {
    davet: accessEmail(bag("invite")),
    "davet yenilendi": accessEmail(bag("invite", "renewed")),
    "parola sıfırlama": accessEmail(bag("reset")),
    "parola sıfırlama yenilendi": accessEmail(bag("reset", "renewed")),
    "hoş geldin": accessEmail(parola()),
    "yeni parola": accessEmail(parola("changed")),
    vardiya: renderShiftChange({ name: KISI.name, title: "Vardiyanız değişti", branchName: "Nairobi", week: "21–27 Aralık", lines: ["Pzt 08:00–16:00 → 10:00–18:00"], url: "/panel/vardiya", ...m }, "2026-12-21"),
    "kontrol listesi": marka ? renderChecklistAlert([uyari], "2026-12-21", marka) : renderChecklistAlert([uyari], "2026-12-21"),
    kurulum: kurulumMail({ ...kur, inviteUrl: `${TABAN}/davet?t=x` }),
    "kurulum (hesap var)": kurulumMail({ ...kur, inviteUrl: null }),
    "yeni cihaz": renderNewDeviceNotice({ name: KISI.name, detail: "Chrome · Windows", at: SON, base: TABAN, ...m }),
    "gün sonu": renderStaffDayEnd({ branchName: "Nairobi", date: "2026-12-20", kind: "alindi", z, amounts: true, ...m }, paraBicimi("KES")),
    "gün sonu sayımsız": renderStaffDayEnd({ branchName: "Nairobi", date: "2026-12-20", kind: "sayim-yok", z, amounts: false, ...m }, paraBicimi("KES")),
  };
}

test("mağaza ve yurt dışı şubesinin kişisi: konu, gövde ve düz metinde L'Affogato yok; logo yerine panelin adı", () => {
  for (const [ad, m] of Object.entries(epostalar("asil"))) {
    for (const [yer, metin] of Object.entries({ konu: m.subject, html: m.html, metin: m.text })) {
      assert.doesNotMatch(metin, /Affogato/, `${ad}: ${yer}`);
      assert.ok(!metin.includes("logo-wordmark"), `${ad}: ${yer} logosuz`);
    }
    assert.equal(m.html.split(EMAIL_ASIL_HTML).length, 2, `${ad}: başlıkta panelin adı bir kez`);
    assert.doesNotMatch(m.html, /<img/, `${ad}: görsel yok`);
    assert.doesNotMatch(m.html, /undefined/, ad);
  }
  const m = epostalar("asil");
  assert.equal(m.davet.subject, "Asil yönetim paneline davetlisiniz");
  assert.equal(m["hoş geldin"].subject, "Asil yönetim paneline hoş geldiniz");
  assert.equal(m["parola sıfırlama"].subject, "Asil yönetim paneli: parola sıfırlama");
  assert.equal(m["yeni parola"].subject, "Asil yönetim paneli: yeni parolanız");
  assert.ok(m.davet.text.startsWith("Merhaba Deneme, Asil yönetim paneline davet edildiniz."));
  assert.ok(m.vardiya.text.startsWith("Asil yönetim paneli · "));
  assert.ok(m["kontrol listesi"].text.startsWith("Asil yönetim paneli · "));
  assert.ok(m.kurulum.html.includes("Nairobi şubesi Asil yönetim paneline eklendi."));
  assert.ok(m["yeni cihaz"].text.includes("Asil yönetim panelindeki hesabınıza"));
});

test("kafe alıcısı: marka verilmeyen çağrı bugünkü e-posta (logo, ad, konu); 'laffogato' ile bayt bayt aynı", () => {
  const kafe = epostalar();
  assert.deepEqual(epostalar("laffogato"), kafe);
  for (const [ad, m] of Object.entries(kafe)) assert.equal(m.html.split(EMAIL_LOGO_HTML).length, 2, `${ad}: logo bir kez`);
  assert.equal(kafe.davet.subject, "L'Affogato paneline davetlisiniz");
  assert.equal(kafe["hoş geldin"].subject, "L'Affogato paneline hoş geldiniz");
  assert.equal(kafe["parola sıfırlama"].subject, "L'Affogato paneli: parola sıfırlama");
  assert.equal(kafe["yeni parola"].subject, "L'Affogato paneli: yeni parolanız");
  assert.ok(kafe.davet.text.startsWith("Merhaba Deneme, L'Affogato yönetim paneline davet edildiniz."));
  assert.ok(kafe.kurulum.html.includes("Nairobi şubesi L&#39;Affogato&#39;ya eklendi."));
  assert.ok(kafe["yeni cihaz"].text.includes("L'Affogato panelindeki hesabınıza"));
  // Kafe hesabının verisi de aynı: `marka` alanı hiç yazılmaz
  assert.ok(!("marka" in linkAccessInfo(TABAN, KISI, "invite", "x", SON)));
  assert.ok(credentialsText(linkAccessInfo(TABAN, KISI, "invite", "x", SON)).includes("L'Affogato yönetim paneline"));
});

/** Tek şubenin raporu olan e-postalar (yöneticinin listesine); `marka` şubenin markası, verilmezse alan hiç geçmez */
function raporlar(marka?: EpostaMarkasi): Record<string, { subject: string; html: string; text: string }> {
  const m = marka ? { marka } : {};
  const KES = paraBicimi("KES");
  const { report, dayEnd } = SAMPLES.marina;
  const gun = { ...dayEnd, branchName: "Nairobi", para: KES, link: `${TABAN}/panel/kasa`, bankPos: null, okc: null, online: null, turkiyeCihazi: false, photo: null, ...m };
  const bolumler = cashEmailSections(report, { by: "Deneme Kişi", branchName: "Nairobi", para: KES, ...m });
  const kontrol = { state: "belirsiz", rows: [], reasons: [] } as unknown as Parameters<typeof renderPhotoMail>[0]["check"];
  const hafta = { id: "2026-W51", monday: "2026-12-14", day: "2026-12-21", weekday: 1, lastFrom: "2026-12-14", lastTo: "2026-12-20" } as unknown as Parameters<typeof renderWeekly>[0]["week"];
  return {
    "gün sonu (kayıtlı rapor)": renderDayEnd({ ...gun, sections: bolumler }),
    "gün sonu (raporun alanlarından)": renderDayEnd(gun),
    "gün sonu (rapor yok)": renderDayEnd({ ...gun, values: null, report: "no-count" }),
    "kasa raporu": renderCashReport(report, { by: "Deneme Kişi", revision: 1, submittedAt: SON, para: KES, branch: { id: "nairobi", name: "Nairobi" }, ...m }),
    fotoğraf: renderPhotoMail({ branchName: "Nairobi", date: "2026-12-20", check: kontrol, link: `${TABAN}/panel/kasa`, ...m }),
    pavo: renderPavoMail({ branchName: "Nairobi", date: "2026-12-20", bankPos: SAMPLES.marina.dayEnd.bankPos!, link: `${TABAN}/panel/kasa`, ...m }, KES),
    "şubenin haftalık özeti": renderWeekly({ week: hafta, items: [], lines: [], failed: [] }, { today: "2026-12-21", sube: "Nairobi", ...m }),
    "şubenin sabah özeti": renderDigestPara({ para: KES, rows: [], today: "2026-12-21", branch: "Nairobi", ...m }),
  };
}

test("mağazanın kendi raporları (gün sonu, kasa raporu, fotoğraf, Pavo, haftalık, sabah): yönetici alsa da şubenin markasıyla", () => {
  for (const [ad, m] of Object.entries(raporlar("asil"))) {
    for (const [yer, metin] of Object.entries({ konu: m.subject, html: m.html, metin: m.text })) assert.doesNotMatch(metin, /Affogato|logo-wordmark/, `${ad}: ${yer}`);
    assert.equal(m.html.split(EMAIL_ASIL_HTML).length, 2, `${ad}: başlıkta panelin adı bir kez`);
  }
  const m = raporlar("asil");
  assert.match(m["gün sonu (kayıtlı rapor)"].text, /^Asil yönetim paneli · Gün sonu kasa raporu KR-/);
  assert.match(m["gün sonu (rapor yok)"].text, /^Asil yönetim paneli · AsilPOS gün sonu · Nairobi\n/);
  assert.match(m["kasa raporu"].text, /^Asil yönetim paneli · Gün sonu kasa raporu KR-/);
});

test("kafenin raporları marka verilmeden bugünkü gibi; 'laffogato' ile bayt bayt aynı", () => {
  const kafe = raporlar();
  assert.deepEqual(raporlar("laffogato"), kafe);
  for (const [ad, m] of Object.entries(kafe)) assert.equal(m.html.split(EMAIL_LOGO_HTML).length, 2, `${ad}: logo bir kez`);
  assert.match(kafe["kasa raporu"].text, /^L'Affogato · Gün sonu kasa raporu KR-/);
  assert.match(kafe["gün sonu (rapor yok)"].text, /^L'Affogato · AsilPOS gün sonu · /);
  assert.equal(dayEndTextSections({ ...SAMPLES.marina.dayEnd, values: null }, SAMPLES.marina.dayEnd.para)[0].lines[0].startsWith("*L'Affogato · AsilPOS gün sonu · "), true);
});

test("birden çok şubeyi kapsayan e-posta: yalnız hepsi mağaza ya da yurt dışıysa markasız; bir kafe varsa ve işletme genelinde kafelerin markası", () => {
  const kutuk = [
    { id: "tuzla", country: "TR", businessType: "kafe" },
    { id: "nairobi", country: "KE", businessType: "perakende" },
    { id: "mombasa", country: "KE", businessType: "perakende" },
  ];
  assert.equal(kapsaminMarkasi(kutuk, ["nairobi"]), "asil");
  assert.equal(kapsaminMarkasi(kutuk, ["nairobi", "mombasa"]), "asil");
  for (const k of [[], ["tuzla"], ["tuzla", "nairobi"], ["yok"], ["nairobi", "yok"]]) assert.equal(kapsaminMarkasi(kutuk, k), "laffogato", JSON.stringify(k));
});

test("marka kişinin kilitli olduğu şubeden: mağaza ya da yurt dışı 'asil'; kafe, şubesiz hesap ve bilinmeyen şube kafelerin markası", () => {
  assert.equal(epostaMarkasi({ country: "KE", businessType: "perakende" }), "asil");
  assert.equal(epostaMarkasi({ country: "KE", businessType: "kafe" }), "asil");
  assert.equal(epostaMarkasi({ country: "TR", businessType: "perakende" }), "asil");
  for (const s of [{ country: "TR", businessType: "kafe" }, {}, null, undefined]) assert.equal(epostaMarkasi(s), "laffogato");
  const kutuk = [{ id: "tuzla", country: "TR", businessType: "kafe" }, { id: "nairobi", country: "KE", businessType: "perakende" }];
  assert.deepEqual(["nairobi", "tuzla", null, "yok"].map((id) => epostaMarkasiOf(kutuk, id)), ["asil", "laffogato", "laffogato", "laffogato"]);
});

test("gönderen adı: markasızda yalnız görünen ad değişir, adres aynı; ayıklanamayan gönderen olduğu gibi", () => {
  assert.equal(markaliGonderen("L'Affogato Panel <bildirim@ornek.invalid>", "asil"), "Asil Panel <bildirim@ornek.invalid>");
  assert.equal(markaliGonderen("bildirim@ornek.invalid", "asil"), "Asil Panel <bildirim@ornek.invalid>");
  assert.equal(markaliGonderen("bozuk gönderen", "asil"), "bozuk gönderen");
  for (const f of ["L'Affogato Panel <bildirim@ornek.invalid>", "bildirim@ornek.invalid", "bozuk"]) assert.equal(markaliGonderen(f, "laffogato"), f);
});

test("yeni şube hesabının adı: Türkçe şubede '<ad> şubesi', İngilizce şubede yalnız şubenin adı", () => {
  assert.equal(subeHesapAdi("Moda", "tr"), "Moda şubesi");
  assert.equal(subeHesapAdi("Moda", null), "Moda şubesi");
  assert.equal(subeHesapAdi("Nairobi", "en"), "Nairobi");
});

test("gönderenler markayı alıcıdan okur; kişiye giden hiçbir yol atlanmaz", () => {
  for (const f of [
    "src/server/actions/invites.ts",
    "src/server/vardiya/notify.ts",
    "src/server/notify/checklist-alerts.ts",
    "src/server/auth/new-device.ts",
    "src/server/asilpos/gun-sonu.ts",
    "src/server/asilpos/kurulum.ts",
    "src/server/cash/report-email.ts",
    "src/server/actions/cash-report.ts",
    "src/server/notify/digest.ts",
    "src/server/weekly/send.ts",
  ]) {
    assert.ok(read(f).includes("markaliGonderen("), f);
  }
  // Tek şubenin raporunu gönderen dosyalarda markasız gönderen kalmadı (gün sonu, fotoğraf, Pavo, çalışanlar; kasa raporu)
  const gunSonu = read("src/server/asilpos/gun-sonu.ts").replace(/^\s*\/\/.*$/gm, "");
  assert.equal(gunSonu.match(/dileGoreGonder\(\s*(?:db,\s*)?\{\s*from: markaliGonderen\(/g)?.length, 4);
  for (const f of ["src/server/asilpos/gun-sonu.ts", "src/server/cash/report-email.ts", "src/server/actions/cash-report.ts"]) assert.doesNotMatch(read(f), /from: resolveFrom\(/, f);
  const davet = read("src/server/actions/invites.ts");
  assert.equal(davet.match(/sendEmail\(\{ from: markaliGonderen\(/g)?.length, 2, "davet/parola ve 'Parolamı unuttum'");
  assert.ok(!/sendEmail\(\{ from: resolveFrom/.test(davet));
  assert.match(read("src/server/actions/branches.ts"), /name: subeHesapAdi\(b\.name, tip\.locale\)/);
});

test("haftalık özetin önizlemesi gidecek e-postayla aynı markada: şubenin özeti şubenin markasıyla", () => {
  const eylem = read("src/server/actions/weekly.ts");
  assert.match(eylem, /renderWeekly\(await ozetDilde\(epostaDili\), \{ today: summary\.week\.day, sube: branch\.name, marka: epostaMarkasi\(branch\), dil: epostaDili \}\)/);
  assert.match(eylem, /renderWeekly\(await ozetDilde\(epostaDili\), \{ today: summary\.week\.day, dil: epostaDili \}\)/, "işletme geneli özet kafelerin markasıyla");
});
