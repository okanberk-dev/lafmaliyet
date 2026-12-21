// Kişisel hatırlatıcılar: tekrar, tamamlama, erteleme, saatli hatırlatmanın anı (Türkiye saati) ve listedeki grubu
// (src/lib/user-reminders.ts).
// Çalıştırma: npx tsx --test tests/hatirlaticilarim.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { before, test } from "node:test";

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { alarmRinging, startAlarm, stopAlarm } from "../src/components/panel/live/sounds";
import {
  afterComplete,
  anchorTimeOnEdit,
  completeTarget,
  dueGroup,
  dueInstant,
  isTime,
  nextUserOccurrence,
  pendingReminders,
  planReminderAlerts,
  postponeTarget,
  REMINDER_ALERT,
  reminderAlarm,
  reminderAlertKey,
  reminderPushText,
  ringingReminders,
  sinceLabel,
  trParts,
  USER_SOUNDS,
  userRepeatLabel,
  whenLabel,
} from "../src/lib/user-reminders";
import type { UserReminderDTO } from "../src/server/data/user-reminders";
import type { KaraokeSessionDTO } from "../src/lib/karaoke/session";
import type { LiveResponse } from "../src/lib/live";
import { cagrilar, canli, canliKur, canliSifirla, canliVeri, karaokeOturumu, motorOrtami, zamanla } from "./helpers/canli-sahnesi";
import { sahne, sahteOrtam, turAdi, yazi } from "./helpers/kanca-sahnesi";

/** Türkiye saatiyle an: "2026-10-21 15:30" → Date */
const tr = (s: string) => new Date(`${s.replace(" ", "T")}:00+03:00`);

test("tekrar: günlük, haftalık (çapanın günü), aylık (ay sonu kırpılır)", () => {
  assert.equal(nextUserOccurrence("2026-10-21", "none", "2026-10-21"), null);
  assert.equal(nextUserOccurrence("2026-10-31", "daily", "2026-10-31"), "2026-11-01");
  // Çarşamba çapası: ertelenip perşembeye kaymış olsa da sıradaki çarşamba
  assert.equal(nextUserOccurrence("2026-10-21", "weekly", "2026-10-21"), "2026-10-28");
  assert.equal(nextUserOccurrence("2026-10-22", "weekly", "2026-10-21"), "2026-10-28");
  assert.equal(nextUserOccurrence("2026-01-31", "monthly", "2026-01-31"), "2026-02-28");
  assert.equal(nextUserOccurrence("2026-02-28", "monthly", "2026-01-31"), "2026-03-31");
  // Ertelenip 17'sine kaymış aylık (çapa 15): sonraki ay yine 15'i
  assert.equal(nextUserOccurrence("2026-10-17", "monthly", "2026-10-15"), "2026-11-15");
});

test("tamamlandı: tekrar eden bugünü geçene kadar ilerler, tek seferlik kapanır", () => {
  assert.equal(afterComplete({ dueDate: "2026-10-18", dueTime: "15:00", anchorDate: "2026-10-01", repeat: "daily" }, "2026-10-21"), "2026-10-22");
  assert.equal(afterComplete({ dueDate: "2026-10-21", dueTime: null, anchorDate: "2026-10-21", repeat: "daily" }, "2026-10-21"), "2026-10-22");
  assert.equal(afterComplete({ dueDate: "2026-10-07", dueTime: null, anchorDate: "2026-10-07", repeat: "weekly" }, "2026-10-21"), "2026-10-28");
  // Gelecekteki dönem erken tamamlanırsa bir sonrakine geçer
  assert.equal(afterComplete({ dueDate: "2026-10-25", dueTime: null, anchorDate: "2026-10-25", repeat: "weekly" }, "2026-10-21"), "2026-11-01");
  assert.equal(afterComplete({ dueDate: "2026-10-21", dueTime: null, anchorDate: "2026-10-21", repeat: "none" }, "2026-10-21"), null);
});

test("tamamlandı: ay sonunda ertesi aya ertelenen aylık hatırlatıcı bir ayı atlamaz (SB-01)", () => {
  // 30 Kas → "Yarın"a ertelendi (1 Ara) → 1 Ara'da tamamlandı: sıradaki 30 Ara, 30 Oca değil
  const ertelendi = postponeTarget({ dueDate: "2026-11-30", dueTime: null }, "day", tr("2026-11-30 10:00"));
  assert.equal(ertelendi.dueDate, "2026-12-01");
  assert.equal(afterComplete({ ...ertelendi, anchorDate: "2026-11-30", repeat: "monthly" }, "2026-12-01"), "2026-12-30");
  // 31'lik: 31 Ara → 1 Oca → 31 Oca; 31 Oca → 1 Şub → 28 Şub; kısa ayın sonundan (28 Şub → 1 Mar) → 31 Mar
  assert.equal(afterComplete({ dueDate: "2027-01-01", dueTime: null, anchorDate: "2026-12-31", repeat: "monthly" }, "2027-01-01"), "2027-01-31");
  assert.equal(afterComplete({ dueDate: "2027-02-01", dueTime: null, anchorDate: "2026-12-31", repeat: "monthly" }, "2027-02-01"), "2027-02-28");
  assert.equal(afterComplete({ dueDate: "2027-03-01", dueTime: null, anchorDate: "2026-12-31", repeat: "monthly" }, "2027-03-01"), "2027-03-31");
  // Gece yarısını aşan "1 saat" ertelemesi de aynı: 30 Kas 23:35 → 1 Ara 00:35; serinin saatine döner (completeTarget)
  const saat = postponeTarget({ dueDate: "2026-11-30", dueTime: "23:30" }, "hour", tr("2026-11-30 23:31"));
  assert.deepEqual(saat, { dueDate: "2026-12-01", dueTime: "00:35" });
  assert.equal(afterComplete({ ...saat, anchorDate: "2026-11-30", repeat: "monthly" }, "2026-12-01"), "2026-12-30");
  assert.deepEqual(completeTarget({ ...saat, anchorDate: "2026-11-30", anchorTime: "23:30", repeat: "monthly" }, "2026-12-01"), { dueDate: "2026-12-30", dueTime: "23:30" });
  // Ay içi erteleme ve ertelenmemiş dönem eskisi gibi; erken tamamlanan ertelenmiş dönem de çapanın dönemine sayılır
  assert.equal(afterComplete({ dueDate: "2026-11-16", dueTime: null, anchorDate: "2026-11-15", repeat: "monthly" }, "2026-11-16"), "2026-12-15");
  assert.equal(afterComplete({ dueDate: "2026-11-30", dueTime: null, anchorDate: "2026-11-30", repeat: "monthly" }, "2026-11-30"), "2026-12-30");
  assert.equal(afterComplete({ dueDate: "2026-12-01", dueTime: null, anchorDate: "2026-11-30", repeat: "monthly" }, "2026-11-28"), "2026-12-30");
});

test("saatli hatırlatmanın anı Türkiye saatiyle (sunucu UTC'de)", () => {
  assert.equal(dueInstant({ dueDate: "2026-10-21", dueTime: "15:30" }), Date.parse("2026-10-21T12:30:00Z"));
  // Gece yarısından sonraki saat bir önceki UTC gününe düşer
  assert.equal(dueInstant({ dueDate: "2026-10-22", dueTime: "01:15" }), Date.parse("2026-10-21T22:15:00Z"));
  assert.equal(dueInstant({ dueDate: "2026-10-21", dueTime: null }), null);
  assert.equal(dueInstant({ dueDate: "2026-10-21", dueTime: "25:00" }), null);
  assert.deepEqual(trParts(Date.parse("2026-10-21T22:15:00Z")), { date: "2026-10-22", time: "01:15" });
  assert.equal(isTime("09:05"), true);
  assert.equal(isTime("9:05"), false);
});

test("ertele: bir saat (5 dakikaya yuvarlı, geçmişse şimdiden), ertesi gün aynı saat", () => {
  const now = tr("2026-10-21 15:42");
  assert.deepEqual(postponeTarget({ dueDate: "2026-10-21", dueTime: "15:30" }, "hour", now), { dueDate: "2026-10-21", dueTime: "16:45" });
  assert.deepEqual(postponeTarget({ dueDate: "2026-10-21", dueTime: "18:00" }, "hour", now), { dueDate: "2026-10-21", dueTime: "19:00" });
  // 23:30'dan bir saat sonrası ertesi gün
  assert.deepEqual(postponeTarget({ dueDate: "2026-10-21", dueTime: "23:30" }, "hour", tr("2026-10-21 23:31")), { dueDate: "2026-10-22", dueTime: "00:35" });
  assert.deepEqual(postponeTarget({ dueDate: "2026-10-18", dueTime: "09:00" }, "day", now), { dueDate: "2026-10-22", dueTime: "09:00" });
  assert.deepEqual(postponeTarget({ dueDate: "2026-10-25", dueTime: null }, "day", now), { dueDate: "2026-10-26", dueTime: null });
});

// Denetim 21 Kasım #15: "1 saat sonra hatırlat" yalnız o dönemi kaydırır; seri kendi saatine döner
test("ertelenen tekrar eden hatırlatma: Yaptım sıradaki döneme serinin saatiyle geçer", () => {
  const seri = { dueDate: "2026-11-21", dueTime: "09:00", anchorDate: "2026-11-21", anchorTime: "09:00", repeat: "daily" as const };
  // 09:02'de bir saat ertelenir: yalnız bugünkü dönemin saati
  const ertelendi = { ...seri, ...postponeTarget(seri, "hour", tr("2026-11-21 09:02")) };
  assert.deepEqual({ dueDate: ertelendi.dueDate, dueTime: ertelendi.dueTime }, { dueDate: "2026-11-21", dueTime: "10:05" });
  // 10:06'da Yaptım: yarın yine 09:00 (önceden 10:05'te kalıyordu)
  assert.deepEqual(completeTarget(ertelendi, "2026-11-21"), { dueDate: "2026-11-22", dueTime: "09:00" });
  // Gece yarısını geçen erteleme (23:30 → 00:35) de seriyi kaydırmaz
  const gece = { ...seri, dueTime: "23:30", anchorTime: "23:30" };
  const gecti = { ...gece, ...postponeTarget(gece, "hour", tr("2026-11-21 23:31")) };
  assert.deepEqual({ dueDate: gecti.dueDate, dueTime: gecti.dueTime }, { dueDate: "2026-11-22", dueTime: "00:35" });
  assert.deepEqual(completeTarget(gecti, "2026-11-22"), { dueDate: "2026-11-23", dueTime: "23:30" });
  // Haftalık: çapanın günü ve saati
  const hafta = { dueDate: "2026-11-21", dueTime: "11:20", anchorDate: "2026-11-14", anchorTime: "10:00", repeat: "weekly" as const };
  assert.deepEqual(completeTarget(hafta, "2026-11-21"), { dueDate: "2026-11-28", dueTime: "10:00" });
  // Tek seferlik kapanır; saatsiz seri saatsiz kalır; saat çapası boş eski satırda bugünkü saat
  assert.equal(completeTarget({ ...seri, repeat: "none" }, "2026-11-21"), null);
  assert.deepEqual(completeTarget({ ...seri, dueTime: null, anchorTime: null }, "2026-11-21"), { dueDate: "2026-11-22", dueTime: null });
  assert.deepEqual(completeTarget({ ...seri, dueTime: "10:05", anchorTime: null }, "2026-11-21"), { dueDate: "2026-11-22", dueTime: "10:05" });
});

test("düzenlemede serinin saati: elle değişen saat yeni saat, değişmeyen (ertelenmiş dönemin) saat çapayı ezmez", () => {
  assert.equal(anchorTimeOnEdit({ dueTime: "10:05", anchorTime: "09:00" }, "10:05"), "09:00", "yalnız başlık düzeltildi");
  assert.equal(anchorTimeOnEdit({ dueTime: "10:05", anchorTime: "09:00" }, "11:00"), "11:00", "saat elle değişti");
  assert.equal(anchorTimeOnEdit({ dueTime: "09:00", anchorTime: "09:00" }, null), null, "saat kaldırıldı");
  assert.equal(anchorTimeOnEdit({ dueTime: null, anchorTime: null }, "08:30"), "08:30", "saat eklendi");
  assert.equal(anchorTimeOnEdit({ dueTime: "09:00", anchorTime: null }, "09:00"), "09:00", "çapasız eski satır");

  // Eylemlerin çapayı yazması, ertelemenin ve geri almanın dokunmaması: tests/hatirlaticilarim-db.test.ts
  // Göç: eski satırların saati bugünkü saatleri (göç dosyası değişmez; sütun ve eylemler veritabanı testinde)
  const goc = readFileSync(join(process.cwd(), "drizzle/0060_hatirlatici_saat_capasi.sql"), "utf8");
  assert.match(goc, /ALTER TABLE "user_reminders" ADD COLUMN "anchor_time" text;/);
  assert.match(goc, /UPDATE "user_reminders" SET "anchor_time" = "due_time" WHERE "anchor_time" IS NULL;/);
});

test("liste grubu ve etiketi: saati geçen bugünkü hatırlatma gecikmiş sayılır", () => {
  const now = tr("2026-10-21 15:42");
  assert.equal(dueGroup({ dueDate: "2026-10-20", dueTime: null }, now), "overdue");
  assert.equal(dueGroup({ dueDate: "2026-10-21", dueTime: "15:30" }, now), "overdue");
  assert.equal(dueGroup({ dueDate: "2026-10-21", dueTime: "18:00" }, now), "today");
  assert.equal(dueGroup({ dueDate: "2026-10-21", dueTime: null }, now), "today");
  assert.equal(dueGroup({ dueDate: "2026-10-22", dueTime: null }, now), "tomorrow");
  assert.equal(dueGroup({ dueDate: "2026-10-27", dueTime: null }, now), "week");
  assert.equal(dueGroup({ dueDate: "2026-11-20", dueTime: null }, now), "later");
  assert.equal(whenLabel({ dueDate: "2026-10-21", dueTime: "18:00" }, now), "Bugün 18:00");
  assert.equal(whenLabel({ dueDate: "2026-10-22", dueTime: null }, now), "Yarın");
  assert.equal(whenLabel({ dueDate: "2026-10-20", dueTime: null }, now), "Dün");
  assert.equal(whenLabel({ dueDate: "2026-10-24", dueTime: "09:30" }, now), "24 Eki Cumartesi 09:30");
  // Sunucu UTC'de çalışırken 00:00–03:00 arası "bugün" Türkiye günüdür
  assert.equal(dueGroup({ dueDate: "2026-10-22", dueTime: null }, tr("2026-10-22 01:00")), "today");
});

test("tekrar rozeti", () => {
  assert.equal(userRepeatLabel({ repeat: "none", anchorDate: "2026-10-21" }), null);
  assert.equal(userRepeatLabel({ repeat: "daily", anchorDate: "2026-10-21" }), "Her gün");
  assert.equal(userRepeatLabel({ repeat: "weekly", anchorDate: "2026-10-21" }), "Her hafta Çarşamba");
  assert.equal(userRepeatLabel({ repeat: "monthly", anchorDate: "2026-10-15" }), "Her ay 15'inde");
});

// ------------------------------------------------- ses ve atama (4 Kasım 2026)

test("ses seçenekleri: üçü de tanımlı, varsayılan bugünkü davranış", () => {
  assert.deepEqual(
    USER_SOUNDS.map((s) => s.value),
    ["tek", "surekli", "yok"],
  );
  for (const s of USER_SOUNDS) assert.ok(s.label && s.hint, s.value);
  // Şemanın varsayılanı "tek" (eski kayıtlar ve yeni hatırlatıcılar bir kez çalar): tests/hatirlaticilarim-db.test.ts
  const goc = readFileSync(join(process.cwd(), "drizzle/0055_hatirlatici_ses_atama.sql"), "utf8");
  assert.match(goc, /ADD COLUMN "sound" text DEFAULT 'tek' NOT NULL/);
});

// Atama kuralı (başkasına yalnız yönetici, yalnız etkin kişiye; sahip sonradan değişmez): tests/hatirlaticilarim-db.test.ts

// Uyarı motoru ve hatırlatma penceresi kanca sahnesinde (tests/helpers/canli-sahnesi.ts): ses, sunucu eylemleri ve canlı
// veri sahte; zamanlayıcılar elle işletilir
let AlertCenter: typeof import("../src/components/panel/live/alert-center").AlertCenter;
let ReminderAlerts: typeof import("../src/components/panel/live/reminder-alerts").ReminderAlerts;
let MyReminders: typeof import("../src/app/panel/hatirlaticilarim/my-reminders").MyReminders;
let Sidebar: typeof import("../src/components/panel/sidebar").Sidebar;
before(async () => {
  canliKur();
  ({ ReminderAlerts } = await import("../src/components/panel/live/reminder-alerts"));
  ({ AlertCenter } = await import("../src/components/panel/live/alert-center"));
  ({ MyReminders } = await import("../src/app/panel/hatirlaticilarim/my-reminders"));
  ({ Sidebar } = await import("../src/components/panel/sidebar"));
});

type Canli = LiveResponse["reminders"][number];
const hat = (id: number, dueTime: string | null, o: Partial<Canli> = {}): Canli => ({
  id,
  title: `Hatırlatma ${id}`,
  note: null,
  dueDate: "2026-11-16",
  dueTime,
  anchorDate: "2026-11-16",
  repeat: "none",
  sound: "tek",
  createdByName: null,
  active: true,
  doneAt: null,
  ...o,
});

/** Uyarı motorunu ve pencereyi aynı canlı veriyle kurar */
function motor(o: { reminders: Canli[]; now?: string; owners?: string[]; sound?: boolean; sessions?: KaraokeSessionDTO[] }) {
  const z = zamanla();
  const ortam = sahteOrtam(motorOrtami(z));
  const now = tr(o.now ?? "2026-11-16 15:42").getTime();
  canliSifirla({ now, liveNow: now, owners: new Set(o.owners ?? []), data: canliVeri({ reminders: o.reminders, karaoke: { configured: true, sessions: o.sessions ?? [], error: null } }) });
  canli.prefs.sound = o.sound ?? true;
  const merkez = sahne(AlertCenter, { role: "staff", userId: 1 });
  const pencere = sahne(ReminderAlerts, { userId: 1, enabled: true, now, onChanged: () => {} });
  return { z, ortam, merkez, pencere, kapat: () => (merkez.kaldir(), pencere.kaldir(), ortam.kaldir()) };
}
const pencereBasligi = (m: ReturnType<typeof motor>) => {
  m.pencere.ciz({});
  const d = m.pencere.tek((e) => turAdi(e) === "Dialog", "pencere").props;
  return d.open ? d.title : null;
};

test("saatinde: 'surekli' kendi sahibiyle alarm başlatır, 'tek' bir zil, 'yok' ve sesi kapalı cihaz çalmaz; toast değil ekranın ortasında pencere", () => {
  const m = motor({ reminders: [hat(1, "16:00", { sound: "surekli" }), hat(2, "16:00", { sound: "tek" }), hat(3, "16:00", { sound: "yok" })] });
  try {
    const saatinde = m.z.acik(18 * 60_000);
    assert.equal(saatinde.length, 3, "her saatli hatırlatmaya zamanlayıcı");
    assert.equal(pencereBasligi(m), null, "saati gelmeden pencere yok");
    for (const t of saatinde) m.z.isle(t);
    assert.deepEqual(cagrilar("startAlarm"), [["hatirlatici:1"]], "sürekli ses kendi sahibiyle (karaoke alarmından ayrı susar)");
    assert.deepEqual(cagrilar("play"), [["reminder"]], "tek seste bir zil; sessizde hiç");
    assert.deepEqual([...cagrilar("toast"), ...cagrilar("toast.success"), ...cagrilar("toast.info")], [], "toast çıkmaz");
    assert.equal(pencereBasligi(m), "Hatırlatma 1", "ekranın ortasında pencere");
  } finally {
    m.kapat();
  }
  // Cihazın sesi kapalı: hiçbiri çalmaz, pencere yine açılır
  const sessiz = motor({ reminders: [hat(4, "16:00", { sound: "surekli" }), hat(5, "16:00")], sound: false });
  try {
    for (const t of sessiz.z.acik(18 * 60_000)) sessiz.z.isle(t);
    assert.deepEqual([...cagrilar("startAlarm"), ...cagrilar("play")], []);
    assert.equal(pencereBasligi(sessiz), "Hatırlatma 4");
  } finally {
    sessiz.kapat();
  }
});

test("karaoke alarmı yalnız kendi sahibini susturur; cihazın sesi kapanınca çalan sürekli hatırlatmalar da susar", () => {
  const now = tr("2026-10-24 22:05").getTime();
  // Süresi 22:00'de dolmuş oturum (5 dk geçti): şerit ve karaoke alarmı
  const oturum = karaokeOturumu({ startsAt: "2026-10-24T17:00:00.000Z", endsAt: "2026-10-24T19:00:00.000Z" });
  // Sürekli sesli hatırlatma (22:00) da çalıyor
  const yedi = hat(7, "22:00", { dueDate: "2026-10-24", anchorDate: "2026-10-24", sound: "surekli" });
  const m = motor({ reminders: [yedi], now: "2026-10-24 22:05", owners: ["hatirlatici:7"], sessions: [oturum] });
  try {
    assert.equal(m.merkez.bul((e) => e.props.role === "alert").length, 1, "süre doldu şeridi");
    assert.deepEqual(cagrilar("startAlarm"), [["karaoke"]]);
    // Oturum bitti (Haber verdim başka cihazda): karaoke alarmı susar, çalan hatırlatma sürer
    canli.data = { ...canli.data!, karaoke: { ...canli.data!.karaoke, sessions: [{ ...oturum, endedAt: new Date(now).toISOString() }] } };
    m.merkez.ciz({});
    assert.ok(cagrilar("stopAlarm").length > 0);
    assert.ok(cagrilar("stopAlarm").every((a) => a.length === 1 && a[0] === "karaoke"), "yalnız karaoke susturulur");
    assert.deepEqual([...canli.owners], ["hatirlatici:7"]);
    // Ses anahtarı kapandı: sürekli hatırlatma da susar
    canli.prefs = { ...canli.prefs, sound: false };
    m.merkez.ciz({});
    assert.deepEqual(cagrilar("stopAlarm").at(-1), ["hatirlatici:7"]);
    assert.deepEqual([...canli.owners], []);
    assert.ok(cagrilar("stopAlarm").every((a) => a.length === 1), "hiçbir yerde sahipsiz stopAlarm() yok");
  } finally {
    m.kapat();
  }
});

test("pencere: kapatmak sesi kesmez (köşeye küçülür); Yaptım ve erteleme önce kendi alarmını keser; Sesi kes pencerede ve köşe kartında", async () => {
  // 12 ve 11 dakika önce kaçan iki hatırlatma (sessiz pencere sırasında); ikisinin sürekli sesi başka sekmede başlamış
  const m = motor({ reminders: [hat(8, "15:30", { sound: "surekli" }), hat(9, "15:31", { sound: "surekli" })], owners: ["hatirlatici:8", "hatirlatici:9"] });
  const prev = { dueDate: "2026-11-16", dueTime: "15:31", active: true, doneAt: null };
  canli.eylem.postponeUserReminder = async () => ({ ok: true, data: { dueDate: "2026-11-16", dueTime: "16:45", prev } });
  canli.eylem.completeUserReminder = async () => ({ ok: true, data: { next: null, nextLabel: null, prev } });
  try {
    canli.kayit = [];
    // Kaçan (sessiz) iki hatırlatma pencere sırasında
    assert.equal(pencereBasligi(m), "Hatırlatma 8");
    const dialog = () => m.pencere.tek((e) => turAdi(e) === "Dialog").props;
    // Pencerede Sesi kes: yalnız bu hatırlatmanın sesi
    const sesiKes = m.pencere.bul((e) => turAdi(e) === "Button" && yazi(e).includes("Sesi kes"));
    assert.equal(sesiKes.length, 1, "pencerede Sesi kes");
    (sesiKes[0].props.onClick as () => void)();
    assert.deepEqual(cagrilar("stopAlarm"), [["hatirlatici:8"]]);
    // Kapat (✕, Esc): sıradakine geçer, ses kesilmez
    (dialog().onClose as () => void)();
    assert.equal(pencereBasligi(m), "Hatırlatma 9");
    assert.equal(cagrilar("stopAlarm").length, 1, "kapatmak sesi kesmez");
    // Köşe kartı: başlıkta Sesi kes, her satırda Yaptım (kapatma düğmesi yok)
    const dockEl = m.pencere.tek((e) => turAdi(e) === "ReminderDock", "köşe kartı");
    const dock = sahne(dockEl.type as (p: object) => ReactNode, dockEl.props);
    const dockDugmeler = dock.bul((e) => e.type === "button" || turAdi(e) === "Button");
    assert.deepEqual(dockDugmeler.filter((e) => yazi(e).includes("Sesi kes")).length, 1, "köşe kartında Sesi kes");
    assert.ok(!dockDugmeler.some((e) => /Kapat/.test(String(e.props["aria-label"] ?? "")) || yazi(e) === "Kapat"), "kapatma düğmesi yok");
    // Pencerede Yaptım ve 1 saat sonra: önce alarm kesilir, sonra eylem
    canli.kayit = [];
    const btn = (ad: string) => m.pencere.bul((e) => turAdi(e) === "Button" && yazi(e).includes(ad))[0]!;
    (btn("1 saat sonra hatırlat").props.onClick as () => void)();
    await m.pencere.bekle();
    assert.deepEqual(canli.kayit.filter((k) => ["stopAlarm", "postponeUserReminder"].includes(k.tur)).map((k) => [k.tur, ...k.arg]), [
      ["stopAlarm", "hatirlatici:9"],
      ["postponeUserReminder", 9, "hour"],
    ]);
    // Kapatılan pencere köşe kartının başlığından yeniden açılır; Yaptım da önce kendi alarmını keser
    assert.equal(pencereBasligi(m), null);
    (dockEl.props.onOpen as (r: Canli) => void)(canli.data!.reminders[0]);
    assert.equal(pencereBasligi(m), "Hatırlatma 8");
    canli.kayit = [];
    (btn("Yaptım").props.onClick as () => void)();
    await m.pencere.bekle();
    assert.deepEqual(canli.kayit.filter((k) => ["stopAlarm", "completeUserReminder"].includes(k.tur)).map((k) => [k.tur, ...k.arg]), [
      ["stopAlarm", "hatirlatici:8"],
      ["completeUserReminder", 8],
    ]);
    assert.deepEqual([...canli.owners], [], "iki hatırlatmanın sesi de kendi düğmesiyle kesildi");
  } finally {
    m.kapat();
  }
});

// ------------------------------------------------- açılır pencere ve köşe kartı (16 Kasım 2026)

const r = (id: number, dueDate: string, dueTime: string | null, active = true) => ({ id, dueDate, dueTime, active });

test("köşe kartı: saati gelmiş, açık, saatli hatırlatmalar; en son gelen önce", () => {
  const now = tr("2026-11-16 15:42").getTime();
  const list = [
    r(1, "2026-11-16", "15:30"),
    r(2, "2026-11-16", "16:00"), // henüz gelmedi
    r(3, "2026-11-16", null), // saatsiz: gün boyu listede, köşeye girmez
    r(4, "2026-11-14", "09:00"), // iki gün önce, hâlâ yapılmadı
    r(5, "2026-11-16", "15:40", false), // tamamlandı (tek seferlik kapandı)
    r(6, "2026-11-16", "15:42"), // tam şimdi
    r(7, "2026-11-16", "15:30"), // aynı anda: büyük kimlik (sonra kurulan) önce
  ];
  assert.deepEqual(
    pendingReminders(list, now).map((x) => x.id),
    [6, 7, 1, 4],
  );
  assert.deepEqual(pendingReminders([], now), []);
  // Tamamlanan tekrar eden sıradaki güne ilerler: köşeden kalkar
  const next = afterComplete({ dueDate: "2026-11-16", dueTime: "15:30", anchorDate: "2026-11-16", repeat: "daily" }, "2026-11-16");
  assert.deepEqual(pendingReminders([r(1, next!, "15:30")], now), []);
  // Bir saat ertelenen de kalkar, saati gelince yeniden çıkar
  const later = postponeTarget({ dueDate: "2026-11-16", dueTime: "15:30" }, "hour", new Date(now));
  assert.deepEqual(pendingReminders([r(1, later.dueDate, later.dueTime)], now), []);
  assert.deepEqual(pendingReminders([r(1, later.dueDate, later.dueTime)], tr(`${later.dueDate} ${later.dueTime}`).getTime()).length, 1);
});

test("uyarı planı: vaktinde (5 dk geç dahil) sesle, 12 saate kadar kaçan sessiz pencereyle, eskisi yalnız köşede", () => {
  const now = tr("2026-11-16 15:42").getTime();
  const list = [
    r(1, "2026-11-16", "16:00"), // ileride: zamanlayıcı
    r(2, "2026-11-16", "15:40"), // 2 dk geç: yine sesle
    r(3, "2026-11-16", "15:30"), // 12 dk geç: sessiz pencere
    r(4, "2026-11-16", "03:00"), // 12 saatten eski: yalnız köşede
    r(5, "2026-11-18", "09:00"), // bir günden ileride: sonra kurulur
    r(6, "2026-11-16", null), // saatsiz
    r(7, "2026-11-16", "15:35", false), // kapanmış
    r(8, "2026-11-16", "15:20"), // bu cihazda zaten açıldı
  ];
  const fired = new Set([reminderAlertKey(r(8, "2026-11-16", "15:20"))]);
  const plan = planReminderAlerts(list, fired, now);
  assert.deepEqual(
    plan.timers.map((x) => x.r.id),
    [1, 2],
  );
  assert.equal(plan.timers[0].at, tr("2026-11-16 16:00").getTime());
  assert.deepEqual(
    plan.late.map((x) => x.r.id),
    [3],
  );
  // Sınırlar
  assert.equal(planReminderAlerts([r(1, "2026-11-16", "15:37")], new Set(), now).timers.length, 1, "tam 5 dk");
  assert.equal(planReminderAlerts([r(1, "2026-11-16", "15:36")], new Set(), now).late.length, 1);
  assert.equal(planReminderAlerts([r(1, "2026-11-16", "03:42")], new Set(), now).late.length, 1, "tam 12 saat");
  assert.equal(planReminderAlerts([r(1, "2026-11-17", "15:42")], new Set(), now).timers.length, 1, "tam 24 saat");
  assert.equal(REMINDER_ALERT.ringLateMs, 5 * 60_000);
  // Anahtar eski biçimde (yayından önce çalmış uyarı yeniden çalmaz); ertelenen dönem yeni anahtar alır
  assert.equal(reminderAlertKey(r(8, "2026-11-16", "15:20")), "hatirlatici:8:2026-11-16:15:20");
  assert.equal(reminderAlertKey(r(8, "2026-11-16", null)), "hatirlatici:8:2026-11-16:null");
  assert.equal(planReminderAlerts([r(8, "2026-11-16", "16:25")], fired, now).timers.length, 1, "ertelenen yeniden çalar");
});

test("geçen süre etiketi", () => {
  const at = tr("2026-11-16 15:00").getTime();
  assert.equal(sinceLabel(at, at + 30_000), "az önce");
  assert.equal(sinceLabel(at, at + 12 * 60_000), "12 dk önce");
  assert.equal(sinceLabel(at, at + 59 * 60_000 + 59_000), "59 dk önce");
  assert.equal(sinceLabel(at, at + 2 * 3_600_000 + 5 * 60_000), "2 saat önce");
  assert.equal(sinceLabel(at, at + 3 * 86_400_000), "3 gün önce");
});

test("alarm sahipleri: her uyarı yalnız kendini susturur, son sahip susunca alarm durur", () => {
  startAlarm("karaoke");
  startAlarm("hatirlatici:12");
  assert.equal(alarmRinging(), true);
  stopAlarm("hatirlatici:12");
  assert.equal(alarmRinging(), true, "hatırlatmada Yaptım karaoke alarmını kesmez");
  stopAlarm("karaoke");
  assert.equal(alarmRinging(), false);
  startAlarm("karaoke");
  startAlarm("hatirlatici:3");
  stopAlarm();
  assert.equal(alarmRinging(), false, "30 dakika dolunca hepsi");
  assert.deepEqual(ringingReminders("hatirlatici:12,hatirlatici:3,karaoke"), [12, 3]);
  assert.deepEqual(ringingReminders(""), []);
  assert.equal(reminderAlarm(12), "hatirlatici:12");
});

test("köşe kartı ve pencere: liste canlı veriden; kart kapatılamaz, telefonda alt menünün üstünde, zil hareket azaltılınca durur; ekran okuyucuya duyurulur; pencerede odak düğmede başlamaz", () => {
  // Ayrı bir gün: pencerenin gösterim anı (modül durumu) önceki testlerden ileri kalmasın
  const g = { dueDate: "2026-11-20", anchorDate: "2026-11-20" };
  const m = motor({ now: "2026-11-20 15:42", reminders: [hat(1, "15:30", g), hat(2, "16:00", g), hat(3, null, g), hat(4, "15:35", { ...g, title: "Kira", createdByName: "Ali" })] });
  try {
    // Köşe kartı: saati gelmiş saatli hatırlatmalar (en son gelen önce), saati gelmeyen ve saatsiz yok
    const dockEl = m.pencere.tek((e) => turAdi(e) === "ReminderDock", "köşe kartı");
    assert.deepEqual((dockEl.props.items as Canli[]).map((r) => r.id), [4, 1]);
    const durum = m.pencere.tek((e) => e.props.role === "status");
    assert.equal(durum.props.className, "sr-only");
    assert.equal(yazi(durum), "2 yapılmamış hatırlatma: Kira, Hatırlatma 1");
    // Kartın çizimi: kapatma yok, her satırda adıyla Yaptım, alt menünün üstünde, zil yalnız hareket serbestken yayılır
    const kart = renderToStaticMarkup(createElement(dockEl.type as (p: object) => ReactNode, dockEl.props));
    assert.match(kart, /<section[^>]*data-reminder-dock="(true)?"[^>]*aria-label="Yapılmamış hatırlatmalar"/);
    assert.match(kart, /class="[^"]*bottom-\[calc\(var\(--mobile-nav-space,0px\)\+0\.75rem\)\]/);
    assert.equal(kart.match(/aria-label="Yaptım: (Kira|Hatırlatma 1)"/g)?.length, 2);
    assert.doesNotMatch(kart, /aria-label="Kapat"/);
    assert.match(kart, /motion-safe:animate-ping/);
    assert.match(kart, /· Ali kurdu/);
    // Pencere: içerik odak alır, düğmeler değil (yazarken Enter yanlışlıkla "Yaptım" demesin)
    const icerik = m.pencere.tek((e) => e.props["data-autofocus"] === true, "odak noktası");
    assert.equal(icerik.props.tabIndex, -1);
    // Uyarı motoru kartı kabuğun kullanıcısıyla ve cihazın tercihiyle çizer
    const kartEl = m.merkez.tek((e) => turAdi(e) === "ReminderAlerts").props;
    assert.deepEqual([kartEl.userId, kartEl.enabled, kartEl.now], [1, true, canli.now]);
    canli.prefs = { ...canli.prefs, reminderAlerts: false };
    m.merkez.ciz({});
    assert.equal(m.merkez.tek((e) => turAdi(e) === "ReminderAlerts").props.enabled, false, "cihazda hatırlatma kapalı");
  } finally {
    m.kapat();
  }
  // Başka kullanıcının canlı verisi (ortak tablet): kart da pencere de boş
  const baska = motor({ reminders: [hat(1, "15:30")] });
  try {
    baska.pencere.ciz({ userId: 2 });
    assert.equal(baska.pencere.bul((e) => turAdi(e) === "ReminderDock").length, 0);
  } finally {
    baska.kapat();
  }
  // Kabuk uyarı motorunu oturumdaki kişiyle ve şubesiyle bir kez kurar (her ekranda)
  const ortam = sahteOrtam(motorOrtami(zamanla()));
  try {
    const kabuk = sahne(Sidebar, { user: { id: 7, name: "Ayşe", email: "ayse@laffogato.net", role: "staff" }, branch: { scope: "marina", branches: [] } });
    assert.deepEqual(kabuk.tek((e) => turAdi(e) === "AlertCenter", "uyarı motoru").props, { role: "staff", userId: 7, branchScope: "marina" });
    kabuk.kaldir();
  } finally {
    ortam.kaldir();
  }
  // Kartın telefondaki boşluğu ve titreşimi CSS'te (çizilmez): kaynak denetimi kalır
  const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
  assert.match(css, /\[data-component="app-shell"\]:has\(\[data-reminder-dock\]\) \{\s*--mobile-nav-h: calc\(var\(--mobile-nav-space\) \+ var\(--reminder-dock-h, 0px\)\);/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.reminder-nudge \{/);
});

const dto = (o: Partial<UserReminderDTO> = {}): UserReminderDTO => ({ id: 1, title: "Süt siparişi", note: null, dueDate: "2026-11-24", dueTime: "15:00", anchorDate: "2026-11-24", repeat: "none", sound: "tek", createdByName: null, active: true, doneAt: null, ...o });

test("Kime: yalnız yöneticide ve yalnız eklemede, formun başında (tarihin üstünde); saat verilmeden başkasına kurulunca uyarır", () => {
  const ortam = sahteOrtam(motorOrtami(zamanla()));
  try {
    const formu = (people: { id: number; name: string }[], initial: UserReminderDTO | null = null) => {
      const liste = sahne(MyReminders, { role: people.length ? "admin" : "staff", open: initial ? [initial] : [], done: [], people });
      const ekle = liste.bul((e) => turAdi(e) === "Fab")[0];
      assert.ok(ekle, "ekle düğmesi");
      (ekle.props.onClick as () => void)();
      const el = liste.tek((e) => turAdi(e) === "ReminderDialog", "form");
      return sahne(el.type as (p: object) => ReactNode, { ...el.props, initial });
    };
    const form = formu([{ id: 2, name: "Ayşe" }]);
    const alanlar = () => form.bul((e) => turAdi(e) === "Field").map((e) => e.props.htmlFor);
    assert.ok(alanlar().indexOf("ht-kime") >= 0 && alanlar().indexOf("ht-kime") < alanlar().indexOf("ht-tarih"), `Kime tarihin üstünde: ${alanlar().join(", ")}`);
    const kime = () => form.tek((e) => turAdi(e) === "Field" && e.props.htmlFor === "ht-kime").props.hint as string;
    assert.doesNotMatch(kime(), /^Saat verin/);
    (form.tek((e) => e.props.id === "ht-kime").props.onChange as (e: unknown) => void)({ target: { value: "2" } });
    assert.match(kime(), /^Saat verin: o saatte onun ekranında/, "saatsiz başkasına kurulunca uyarı");
    (form.bul((e) => turAdi(e) === "Button" && yazi(e) === "Saat ekle")[0]!.props.onClick as () => void)();
    assert.doesNotMatch(kime(), /^Saat verin/, "saat verilince uyarı kalkar");
    // Personelde (kişi listesi boş) ve düzenlemede Kime yok
    assert.ok(!formu([]).bul((e) => e.props.htmlFor === "ht-kime").length, "personelde yok");
    assert.ok(!formu([{ id: 2, name: "Ayşe" }], dto()).bul((e) => e.props.htmlFor === "ht-kime").length, "düzenlemede yok");
  } finally {
    ortam.kaldir();
  }
});

test("ekran: sürekli ses, sessiz ve kimin kurduğu listede rozetle görünür; kendi kurduğunda ad yazmaz", () => {
  const out = renderToStaticMarkup(
    createElement(MyReminders, {
      role: "staff",
      open: [dto({ id: 1, sound: "surekli", createdByName: "Ali" }), dto({ id: 2, title: "Kendi notum", sound: "yok" }), dto({ id: 3, title: "Bir kez", sound: "tek" })],
      done: [],
      people: [],
    }),
  );
  const satir = (baslik: string) => {
    const i = out.indexOf(`>${baslik}<`);
    assert.ok(i > 0, baslik);
    return out.slice(i, out.indexOf("</li>", i));
  };
  assert.match(satir("Süt siparişi"), /Sürekli ses/);
  assert.match(satir("Süt siparişi"), /Ali kurdu/);
  assert.match(satir("Kendi notum"), /Sessiz/);
  assert.doesNotMatch(satir("Kendi notum"), /kurdu|Sürekli ses/);
  assert.doesNotMatch(satir("Bir kez"), /kurdu|Sürekli ses|Sessiz/);
  // Sayfanın kişi listesini yalnız yöneticide yüklemesi: tests/hatirlaticilarim-db.test.ts
});

test("sabah bildirimi: gecikmiş 'bugün' sayılmaz; başlık ayırır, gövdede önce bugünküler", () => {
  const T = "2026-11-24";
  const r = (title: string, dueDate: string, dueTime: string | null = null) => ({ title, dueDate, dueTime });
  assert.deepEqual(reminderPushText([r("Kira", T, "15:00"), r("Su", T)], T), { title: "Bugün 2 hatırlatıcınız var", body: "15:00 Kira · Su" });
  assert.deepEqual(reminderPushText([r("Eski", "2026-11-20"), r("Kira", T, "15:00"), r("Su", T)], T), { title: "2 bugün · 1 gecikmiş hatırlatıcı", body: "15:00 Kira · Su · Eski" });
  assert.equal(reminderPushText([r("Eski", "2026-11-20")], T).title, "1 gecikmiş hatırlatıcınız var");
  assert.match(reminderPushText([r("a", T), r("b", T), r("c", T), r("d", T)], T).body, / …$/);
});
