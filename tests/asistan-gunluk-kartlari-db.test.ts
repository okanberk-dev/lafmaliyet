// Panel asistanının günlük iş kartları gerçek Postgres'te ve gerçek eylemlerle (T25; docs/ASISTAN-ISLEMLER.md § 2.8): kontrol
// listesi maddesini yanıtlama, listeleri ve maddeleri düzenleme, karaoke sayacı ve kişisel hatırlatıcı. Kart hiçbir şey yazmaz;
// onay bir kez yazar ve yeniden okununca tutar; kartın gördüğü değiştiyse hiçbir şey yazılmaz; Geri al eski hâli döndürür,
// sonradan değişmişi ezmez. Misafirin adı ve başkasının hatırlatıcısı modele gitmez. Ortak testler ve oturum taklidi
// tests/helpers/kart-db.ts'te; saat 18 Aralık Cuma 2026 12.00'de durur.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Çalıştırma: npm run test:db -- tests/asistan-gunluk-kartlari-db.test.ts

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { eq } from "drizzle-orm";

import type { OpCard } from "../src/lib/assistant/ops";
import { stepKeys } from "../src/lib/assistant/plan-card";
import { ALL_BRANCHES } from "../src/lib/branches";
import type { ChecklistItemSnap } from "../src/lib/checklists";
import * as s from "../src/server/db/schema";
import { kartTezgahi, type Vaka } from "./helpers/kart-db";

const URL_ = process.env.ASISTAN_TEST_DATABASE_URL;
const GUN = "2026-12-18";

describe("asistanın günlük iş kartları: veritabanında", { skip: !URL_ && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  const x = kartTezgahi({
    ad: "asistan_gunluk",
    url: URL_,
    now: `${GUN}T12:00:00+03:00`,
    bosalt: "checklist_templates, checklist_items, checklist_runs, checklist_answers, karaoke_sessions, user_reminders",
    tablolar,
  });
  const db = () => x.t.db;

  /** Kartların dokunabildiği bütün kayıtlar; listenin anları ve yanıtın sahibi de Geri al'da eski hâline döner */
  async function tablolar() {
    return {
      listeAni: (await db().select().from(s.checklistTemplates).orderBy(s.checklistTemplates.id)).map((t) => [t.activeFrom, t.inactiveFrom, t.staffSince].map((v) => v?.toISOString() ?? null)),
      yanitSahibi: (await db().select().from(s.checklistAnswers).orderBy(s.checklistAnswers.itemId)).map((a) => [a.answeredBy, a.answeredByName, a.answeredAt.toISOString(), a.history]),
      liste: (await db().select().from(s.checklistTemplates).orderBy(s.checklistTemplates.id)).map((t) => [t.name, t.description, t.branchId, t.opensAt, t.dueAt, t.weekdays.join(""), t.staffAllowed, t.active]),
      madde: (await db().select().from(s.checklistItems).orderBy(s.checklistItems.templateId, s.checklistItems.sortOrder, s.checklistItems.id)).map((i) => [i.id, i.label, i.type, i.section, i.hint, i.required, i.unit, i.min, i.max, i.active]),
      yanit: (await db().select().from(s.checklistAnswers).orderBy(s.checklistAnswers.itemId)).map((a) => [a.itemId, a.status, a.value, a.textValue, a.note]),
      seans: (await db().select().from(s.karaokeSessions).orderBy(s.karaokeSessions.id)).map((k) => [k.source, k.startsAt.toISOString(), k.endsAt.toISOString(), k.extraMinutes, k.endedAt?.toISOString() ?? null, k.guests, k.customerName]),
      hatirlatici: (await db().select().from(s.userReminders).orderBy(s.userReminders.id)).map((r) => [r.userId, r.title, r.note, r.dueDate, r.dueTime, r.anchorDate, r.anchorTime, r.repeat, r.sound, r.active, r.doneAt?.toISOString() ?? null]),
    };
  }

  // ------------------------------------------------ kayıtlar

  const an = (saat: string) => new Date(`${GUN}T${saat}:00+03:00`);
  const MADDELER: Partial<typeof s.checklistItems.$inferInsert>[] = [
    { label: "Süt dolabı", type: "number", section: "Soğuk", unit: "°C", min: 1, max: 5 },
    { label: "Meyve dolabı", type: "number", section: "Soğuk", unit: "°C", min: 1, max: 5 },
    { label: "Zemin silindi" },
    { label: "Vitrin fotoğrafı", type: "photo" },
    { label: "Devir notu", type: "text", required: false },
    { label: "Eski terazi", active: false },
  ];
  async function liste(y: Partial<typeof s.checklistTemplates.$inferInsert> = {}, maddeler = MADDELER) {
    const [t] = await db()
      .insert(s.checklistTemplates)
      .values({ name: "Açılış", branchId: "tuzla", opensAt: "08:00", dueAt: "11:00", activeFrom: new Date("2026-12-01T06:00:00Z"), ...y })
      .returning();
    if (maddeler.length) await db().insert(s.checklistItems).values(maddeler.map((m, k) => ({ label: "", templateId: t.id, sortOrder: k + 1, ...m })));
    return t;
  }
  const acilis = () => liste();
  const listeYaz = (set: Partial<typeof s.checklistTemplates.$inferInsert>) => () => db().update(s.checklistTemplates).set(set).where(eq(s.checklistTemplates.id, 1));
  const maddeYaz = (set: Partial<typeof s.checklistItems.$inferInsert>, id = 1) => () => db().update(s.checklistItems).set(set).where(eq(s.checklistItems.id, id));
  const listeSil = () => db().delete(s.checklistTemplates);
  /** Bugünün (ya da `gun`ün) kaydı açılmış, süt dolabı 3 °C yazılmış */
  const yanitliGun = async (gun: string) => {
    const t = await liste();
    const items = (await db().select().from(s.checklistItems).orderBy(s.checklistItems.sortOrder))
      .filter((i) => i.active)
      .map(({ id, label, type, section, hint, required, unit, min, max }): ChecklistItemSnap => ({ id, label, type, section, hint, required, unit, min, max }));
    const [run] = await db().insert(s.checklistRuns).values({ templateId: t.id, date: gun, branchId: "tuzla", name: t.name, opensAt: "08:00", dueAt: "11:00", items }).returning();
    await db().insert(s.checklistAnswers).values({ runId: run.id, itemId: 1, value: 3, answeredBy: x.ayse.id, answeredByName: x.ayse.name, answeredAt: an("09:00") });
  };
  const yanitli = () => yanitliGun(GUN);
  const yanitYaz = (set: Partial<typeof s.checklistAnswers.$inferInsert>) => () => db().update(s.checklistAnswers).set(set).where(eq(s.checklistAnswers.itemId, 1));
  const yanitSil = () => db().delete(s.checklistAnswers);

  const seans = (bas: string, son: string, y: Partial<typeof s.karaokeSessions.$inferInsert> = {}) => () =>
    db().insert(s.karaokeSessions).values({ source: "panel", date: GUN, startsAt: an(bas), endsAt: an(son), customerName: "Deniz", ...y });
  const rezervasyon = (bas: string, son: string) => seans(bas, son, { source: "site", externalId: `r-${bas}`, customerName: "Deniz" });
  const seansYaz = (set: Partial<typeof s.karaokeSessions.$inferInsert>) => () => db().update(s.karaokeSessions).set(set).where(eq(s.karaokeSessions.id, 1));
  const seansSil = () => db().delete(s.karaokeSessions);

  const hatirlatici = (y: Partial<typeof s.userReminders.$inferInsert> = {}) => () =>
    db().insert(s.userReminders).values({ userId: x.ali.id, title: "Fırın bakımı", note: "Servisi ara", dueDate: "2026-12-22", dueTime: "10:00", anchorDate: "2026-12-22", anchorTime: "10:00", repeat: "monthly", ...y });
  const hatirlaticiYaz = (set: Partial<typeof s.userReminders.$inferInsert>) => () => db().update(s.userReminders).set(set).where(eq(s.userReminders.id, 1));
  const hatirlaticiSil = () => db().delete(s.userReminders);

  // ------------------------------------------------ ortak kurallar

  const VAKALAR = {
    kontrol_maddesi_yanitla: {
      kur: yanitli,
      arac: "kontrol_maddesi_yanitla",
      girdi: { madde: "süt dolabı", deger: 4 },
      baslik: "Açılış · Süt dolabı: 4 °C",
      satirlar: ["Şube: Tuzla", "Liste: Açılış", "Madde: Süt dolabı", "Olması gereken: 1–5 °C", "Yanıt: 3 °C → 4 °C"],
      sonuc: "Süt dolabı işaretlendi.",
      bayat: [["başkası yazdı", yanitYaz({ value: 2 })], ["yanıt kaldırıldı", yanitSil], ["liste kapandı", listeYaz({ active: false })]],
      sonradan: [["başkası yazdı", yanitYaz({ value: 2 })], ["yanıt kaldırıldı", yanitSil], ["liste kapandı", listeYaz({ active: false })]],
      gecmis: /Kontrol değeri değişti/,
      en: /^Açılış › Süt dolabı: 4 °C$/,
      mudur: true,
    },
    kontrol_listesi_ac: {
      kur: acilis,
      arac: "kontrol_listesi_islemi",
      girdi: { is: "ac", ad: "Kapanış", acilis: "20:00", bitis: "23:00", gunler: [5, 1, 5] },
      baslik: "Yeni kontrol listesi: Kapanış",
      satirlar: ["Liste adı: Kapanış", "Şube: Tuzla", "Saat aralığı: 20:00 – 23:00", "Günler: Pzt, Cum", "Personel doldurabilir: Evet"],
      sonuc: "Kontrol listesi kaydedildi.",
      bayat: [["aynı adla eklendi", () => liste({ name: "kapanış" }, [])]],
      sonradan: [["düzenlendi", () => db().update(s.checklistTemplates).set({ dueAt: "22:00" })], ["kapatıldı", () => db().update(s.checklistTemplates).set({ active: false })], ["silindi", listeSil]],
      gecmis: /Kontrol listesi/,
      en: /^New checklist: Kapanış$/,
      yabancidaAcik: true,
      // Liste silinmez, kapatılır
      geriSonrasi: (_once, simdi) => assert.deepEqual((simdi as Awaited<ReturnType<typeof tablolar>>).liste.map((l) => [l[0], l[7]]), [["Açılış", true], ["Kapanış", false]]),
    },
    kontrol_listesi_duzenle: {
      kur: acilis,
      arac: "kontrol_listesi_islemi",
      girdi: { is: "duzenle", liste: "açılış", bitis: "12:00", personel: false },
      baslik: "Açılış · kontrol listesi değişecek",
      satirlar: ["Saat aralığı: 08:00 – 11:00 → 08:00 – 12:00", "Personel doldurabilir: Evet → Hayır"],
      sonuc: "Kontrol listesi kaydedildi.",
      bayat: [["saati", listeYaz({ dueAt: "10:00" })], ["kapatıldı", listeYaz({ active: false })], ["silindi", listeSil]],
      sonradan: [["adı", listeYaz({ name: "Sabah" })], ["kapatıldı", listeYaz({ active: false })], ["silindi", listeSil]],
      gecmis: /Kontrol listesi düzenlendi/,
      en: /the checklist will change$/,
      yabancidaAcik: true,
    },
    kontrol_listesi_etkinlik: {
      kur: acilis,
      arac: "kontrol_listesi_islemi",
      girdi: { is: "etkinlik", liste: "açılış", etkin: false },
      baslik: "Açılış · kontrol listesi kapatılacak",
      satirlar: ["Liste: Açılış", "Durum: Açık → Kapalı"],
      sonuc: "Kontrol listesi kapatıldı.",
      bayat: [["kapatıldı", listeYaz({ active: false })], ["saati", listeYaz({ dueAt: "10:00" })], ["silindi", listeSil]],
      sonradan: [["yeniden açıldı", listeYaz({ active: true })], ["silindi", listeSil]],
      gecmis: /Kontrol listesi/,
      en: /the checklist will be turned off$/,
      yabancidaAcik: true,
    },
    kontrol_maddesi_kaydet: {
      kur: acilis,
      arac: "kontrol_listesi_islemi",
      girdi: { is: "madde", liste: "açılış", madde: "süt dolabı", enCok: 4, zorunlu: false },
      baslik: "Açılış · Süt dolabı değişecek",
      satirlar: ["Liste: Açılış", "Madde: Süt dolabı", "Zorunlu: Evet → Hayır", "Olması gereken: 1–5 °C → 1–4 °C"],
      sonuc: "Madde kaydedildi.",
      bayat: [["aralığı", maddeYaz({ max: 6 })], ["kaldırıldı", maddeYaz({ active: false })], ["liste silindi", listeSil]],
      sonradan: [["adı", maddeYaz({ label: "Süt buzdolabı" })], ["kaldırıldı", maddeYaz({ active: false })], ["liste silindi", listeSil]],
      gecmis: /Kontrol maddesi düzenlendi/,
      en: /^Açılış · Süt dolabı will change$/,
      yabancidaAcik: true,
    },
    kontrol_maddesi_tasi: {
      kur: acilis,
      arac: "kontrol_listesi_islemi",
      girdi: { is: "tasi", liste: "açılış", madde: "süt dolabı", yon: "asagi" },
      baslik: "Açılış · Süt dolabı bir sıra aşağı",
      satirlar: ["Liste: Açılış", "Bölüm: Soğuk", "Madde: Süt dolabı", "Bölümdeki sırası: 1 → 2"],
      sonuc: "Maddenin sırası değişti.",
      bayat: [["başkası taşıdı", maddeYaz({ sortOrder: 9 })], ["kaldırıldı", maddeYaz({ active: false })], ["komşusu kaldırıldı", maddeYaz({ active: false }, 2)], ["liste silindi", listeSil]],
      sonradan: [["başkası taşıdı", maddeYaz({ sortOrder: 0 })], ["kaldırıldı", maddeYaz({ active: false })], ["liste silindi", listeSil]],
      gecmis: null,
      en: /^Açılış · Süt dolabı moves down one place$/,
      yabancidaAcik: true,
    },
    kontrol_maddesi_geri_ekle: {
      kur: acilis,
      arac: "kontrol_listesi_islemi",
      girdi: { is: "geri_ekle", liste: "açılış", madde: "eski terazi" },
      baslik: "Açılış · Eski terazi listeye geri eklenecek",
      satirlar: ["Liste: Açılış", "Bölüm: Bölümsüz", "Madde: Eski terazi", "Bölümdeki sırası: Kaldırılmış → Listenin sonunda"],
      sonuc: "Madde listenin sonuna eklendi.",
      bayat: [["geri eklendi", maddeYaz({ active: true }, 6)], ["adı", maddeYaz({ label: "Terazi" }, 6)], ["liste silindi", listeSil]],
      sonradan: null,
      gecmis: /Kontrol maddesi/,
      en: /will be added back$/,
      yabancidaAcik: true,
    },
    karaoke_sayaci_baslat: {
      kur: async () => {},
      arac: "karaoke_islemi",
      girdi: { is: "baslat", sure: 90, kisi: 5 },
      baslik: "Karaoke sayacı başlayacak: 1 saat 30 dk",
      satirlar: ["Süre: 1 saat 30 dk", "Kişi sayısı: 5 kişi", "Etiket: Rezervasyonsuz"],
      sonuc: "Karaoke sayacı başladı: 1 saat 30 dk.",
      bayat: [["başkası başlattı", seans("12:00", "13:00")], ["rezervasyon geldi", rezervasyon("13:00", "14:00")]],
      sonradan: [["uzatıldı", seansYaz({ extraMinutes: 30 })], ["bitirildi", seansYaz({ endedAt: an("12:30") })], ["silindi", seansSil]],
      gecmis: /Karaoke/,
      en: /^The karaoke timer will start: 1 h 30 min$/,
      mudur: true,
      // Sayaç silinmez, bitirilir
      geriSonrasi: (_once, simdi) => assert.deepEqual((simdi as Awaited<ReturnType<typeof tablolar>>).seans.map((k) => k[4]), [an("12:00").toISOString()]),
    },
    karaoke_uzat: {
      kur: seans("11:00", "13:00"),
      arac: "karaoke_islemi",
      girdi: { is: "uzat", sure: 30 },
      baslik: "Karaoke oturumu 30 dk uzatılacak",
      satirlar: ["Oturum: 11:00–13:00", "Bitiş: 13:00 → 13:30"],
      sonuc: "Karaoke oturumu 30 dk uzatıldı.",
      bayat: [["başkası uzattı", seansYaz({ extraMinutes: 15 })], ["bitirildi", seansYaz({ endedAt: an("12:00") })], ["silindi", seansSil], ["rezervasyon geldi", rezervasyon("13:15", "14:00")]],
      sonradan: null,
      gecmis: /Karaoke süresi uzatıldı/,
      en: /^The karaoke session will be extended by 30 min$/,
      mudur: true,
    },
    karaoke_bitir: {
      kur: seans("11:00", "13:00"),
      arac: "karaoke_islemi",
      girdi: { is: "bitir" },
      baslik: "11:00–13:00 karaoke oturumu bitirilecek",
      satirlar: ["Oturum: 11:00–13:00", "Durum: Sürüyor → Bitti"],
      sonuc: "Karaoke oturumu bitirildi.",
      bayat: [["başkası uzattı", seansYaz({ extraMinutes: 15 })], ["bitirildi", seansYaz({ endedAt: an("11:45") })], ["silindi", seansSil]],
      sonradan: [["yeniden açılıp bitirildi", seansYaz({ endedAt: an("12:20") })], ["uzatıldı", seansYaz({ extraMinutes: 15, endedAt: null })], ["silindi", seansSil]],
      gecmis: /Karaoke oturumu/,
      en: /^The 11:00–13:00 karaoke session will end$/,
      mudur: true,
    },
    hatirlaticim_kaydet: {
      kur: hatirlatici(),
      arac: "hatirlaticim_islemi",
      girdi: { is: "kaydet", hatirlatici: "fırın", tarih: "2026-12-23", saat: "11:30", ses: "yok" },
      baslik: "Fırın bakımı · kişisel hatırlatıcınız değişecek",
      satirlar: ["Zaman: 22 Aralık Salı 2026, 10:00 → 23 Aralık Çarşamba 2026, 11:30", "Tekrar: Her ay 22'sinde → Her ay 23'ünde", "Ses: Tek ses → Sessiz"],
      sonuc: "Hatırlatıcınız kaydedildi.",
      bayat: [["ertelendi", hatirlaticiYaz({ dueDate: "2026-12-24" })], ["tamamlandı", hatirlaticiYaz({ active: false })], ["silindi", hatirlaticiSil]],
      sonradan: [["ertelendi", hatirlaticiYaz({ dueDate: "2026-12-24" })], ["notu", hatirlaticiYaz({ note: null })], ["silindi", hatirlaticiSil]],
      gecmis: null,
      en: /your personal reminder will change$/,
      mudur: true,
      subelik: true,
      yabancidaAcik: true,
    },
    hatirlaticim_tamamla: {
      kur: hatirlatici(),
      arac: "hatirlaticim_islemi",
      girdi: { is: "tamamla", hatirlatici: "fırın" },
      baslik: "Fırın bakımı · tamamlandı işaretlenecek",
      satirlar: ["Başlık: Fırın bakımı", "Zaman: 22 Aralık Salı 2026, 10:00 → 22 Ocak Cuma 2027, 10:00"],
      sonuc: "Tamamlandı; sıradaki: 22.01.2027, 10:00.",
      bayat: [["ertelendi", hatirlaticiYaz({ dueDate: "2026-12-24" })], ["tamamlandı", hatirlaticiYaz({ active: false })], ["silindi", hatirlaticiSil]],
      sonradan: [["ertelendi", hatirlaticiYaz({ dueDate: "2026-12-24" })], ["düzenlendi", hatirlaticiYaz({ title: "Fırın" })], ["silindi", hatirlaticiSil]],
      gecmis: null,
      en: /will be marked as done$/,
      mudur: true,
      subelik: true,
      yabancidaAcik: true,
    },
    hatirlaticim_ertele: {
      kur: hatirlatici(),
      arac: "hatirlaticim_islemi",
      girdi: { is: "ertele", hatirlatici: "fırın", kadar: "gun" },
      baslik: "Fırın bakımı · kişisel hatırlatıcınız ertelenecek",
      satirlar: ["Başlık: Fırın bakımı", "Zaman: 22 Aralık Salı 2026, 10:00 → 23 Aralık Çarşamba 2026, 10:00"],
      sonuc: "Yeni zamanı: 23.12.2026, 10:00.",
      bayat: [["ertelendi", hatirlaticiYaz({ dueDate: "2026-12-24" })], ["tamamlandı", hatirlaticiYaz({ active: false })], ["silindi", hatirlaticiSil]],
      sonradan: [["ertelendi", hatirlaticiYaz({ dueDate: "2026-12-26" })], ["tamamlandı", hatirlaticiYaz({ active: false })], ["silindi", hatirlaticiSil]],
      gecmis: null,
      en: /your personal reminder will be postponed$/,
      mudur: true,
      subelik: true,
      yabancidaAcik: true,
    },
  } satisfies Record<string, Vaka>;
  x.ortakTestler(VAKALAR);

  // ------------------------------------------------ maddeyi yanıtlama

  const Y = "kontrol_maddesi_yanitla";

  test("yanıt: ilk Tamam yazılır, Geri al kaldırır; ilk yanıtı sorun olan madde geri alınmaz, kart söyler", async () => {
    await acilis();
    const { kart } = await x.yap(Y, { madde: "zemin", durum: "tamam" });
    assert.equal(x.satirlari(kart).at(-1), "Yanıt: Yanıtlanmamış → Tamam");
    assert.match(kart.warnings.join(" "), /gerçekten baktığınız/);
    assert.deepEqual((await tablolar()).yanit, [[3, "ok", null, null, null]]);
    assert.match((await x.acilmaz(Y, { madde: "zemin", durum: "tamam" })).message, /zaten/);
    assert.equal((await x.geriAl(kart)).status, "undone");
    assert.deepEqual((await tablolar()).yanit, []);
    const { kart: sorun } = await x.yap(Y, { madde: "süt dolabı", deger: 9, aciklama: "Süt atıldı" });
    assert.deepEqual([sorun.undoable, x.satirlari(sorun).slice(-2)], [false, ["Yanıt: Yanıtlanmamış → 9 °C (aralık dışı)", "Not: Yok → Süt atıldı"]]);
    assert.match(sorun.undo, /silinmez/);
    assert.notEqual((await x.geriAl(sorun)).status, "undone");
    assert.deepEqual((await tablolar()).yanit, [[1, "issue", 9, null, "Süt atıldı"]]);
    const { kart: duzeldi } = await x.yap(Y, { madde: "süt dolabı", deger: 4 });
    assert.ok(duzeldi.lines.filter((l) => /Süt atıldı/.test(l.from ?? "")).every((l) => l.yalnizKart), "eski not modele gitmez");
    assert.equal((await x.geriAl(duzeldi)).status, "undone");
    assert.deepEqual((await tablolar()).yanit, [[1, "issue", 9, null, "Süt atıldı"]]);
  });

  test("yanıt: uydurulmaz: değersiz ölçüm, notsuz aralık dışı, notsuz sorun, fotoğraflı madde ve türüne uymayan alan reddedilir", async () => {
    await acilis();
    assert.match((await x.acilmaz(Y, { madde: "süt dolabı" })).message, /deger gerekli/);
    assert.match((await x.acilmaz(Y, { madde: "süt dolabı", deger: 8 })).message, /1–5 °C/);
    assert.match((await x.acilmaz(Y, { madde: "süt dolabı", durum: "tamam" })).message, /ölçüm/);
    assert.match((await x.acilmaz(Y, { madde: "zemin" })).message, /varsayma/);
    assert.match((await x.acilmaz(Y, { madde: "zemin", durum: "sorun" })).message, /not olmadan/);
    await x.acilmaz(Y, { madde: "zemin", deger: 3 });
    await x.acilmaz(Y, { madde: "devir", durum: "tamam" });
    await x.acilmaz(Y, { madde: "olmayan", durum: "tamam" });
    // Fotoğraf deposu kapalıyken yeni kayda fotoğraflı madde girmez; açılmış kayıtta madde vardır
    await x.temizle();
    await yanitli();
    assert.match((await x.acilmaz(Y, { madde: "vitrin", durum: "tamam" })).message, /fotoğraf/);
    await x.yap(Y, { madde: "devir", aciklama: "Süt az kaldı" });
    assert.deepEqual((await tablolar()).yanit.at(-1), [5, "ok", null, "Süt az kaldı", null]);
  });

  test("yanıt: kapalı, başka şubenin ve bugün olmayan listede, saati gelmemiş bölümde kart açılmaz; aynı madde iki listedeyse sorulur", async () => {
    await liste({ name: "Kapalı liste", active: false }, [{ label: "Kapalı madde" }]);
    await liste({ name: "Marina açılış", branchId: "marina" }, [{ label: "Marina maddesi" }]);
    await liste({ name: "Pazar", weekdays: [7] }, [{ label: "Pazar maddesi" }]);
    await liste({ name: "Tuvalet", dueAt: "20:00" }, [{ label: "Sabun", section: "15:00" }]);
    for (const madde of ["kapalı madde", "marina maddesi", "pazar maddesi", "sabun"]) await x.acilmaz(Y, { madde, durum: "tamam" });
    assert.match((await x.acilmaz(Y, { madde: "pazar maddesi", liste: "pazar", durum: "tamam" })).message, /bugün/i);
    // Bütün şubelerin listesi kafede doldurulur, kaydı seçili şubenin
    await liste({ name: "Ortak", branchId: null }, [{ label: "Zemin silindi" }]);
    await liste({ name: "Kapanış" }, [{ label: "Zemin silindi" }]);
    const { secenek } = await x.acilmaz(Y, { madde: "zemin", durum: "tamam" });
    assert.equal(secenek?.length, 2);
    await x.yap(Y, { madde: "zemin", liste: "ortak", durum: "tamam" });
    assert.deepEqual((await db().select().from(s.checklistRuns)).map((r) => [r.name, r.branchId, r.date]), [["Ortak", "tuzla", GUN]]);
    assert.ok((await x.acilmaz(Y, { madde: "zemin", durum: "tamam" }, { kapsam: ALL_BRANCHES })).secenek?.includes("Tuzla"));
    await x.acilmaz(Y, { madde: "zemin", liste: "ortak", durum: "tamam" }, { kapsam: "nairobi" });
  });

  /** 19 Aralık 2026'nın saati (tezgâhın saati 18 Aralık 12.00) */
  const ertesiSabah = (saat: number, dakika: number) => x.saat(((12 + saat) * 60 + dakika) * 60_000);

  test("yanıt: 05.00–05.30 arasında dünün yarım kalan listesine yazılır, kart günü söyler; 05.30'dan sonra ve dünkü bitmişse bugüne", async () => {
    const gunleri = async () => (await db().select().from(s.checklistRuns).orderBy(s.checklistRuns.date)).map((r) => r.date);
    await yanitli();
    ertesiSabah(5, 10);
    const kart = await x.ac(Y, { madde: "zemin", durum: "tamam" });
    assert.match(kart.day ?? "", /18 Aralık/);
    assert.match(kart.warnings.join(" "), /Dünün yarım kalan listesi/);
    assert.match((await x.ac(Y, { madde: "zemin", durum: "tamam" }, { dil: "en" })).warnings.join(" "), /yesterday/i);
    assert.equal((await x.onayla(kart)).status, "done");
    assert.deepEqual([await gunleri(), (await tablolar()).yanit.map((a) => a[0])], [[GUN], [1, 3]]);
    assert.equal((await x.geriAl(kart)).status, "undone");
    assert.deepEqual((await tablolar()).yanit.map((a) => a[0]), [1]);
    // Kart açıkken 05.30 geçerse dünün listesi kapanır
    const gec = await x.ac(Y, { madde: "zemin", durum: "tamam" });
    ertesiSabah(5, 31);
    assert.notEqual((await x.onayla(gec)).status, "done");
    assert.deepEqual((await tablolar()).yanit.map((a) => a[0]), [1]);
    const bugun = await x.ac(Y, { madde: "zemin", durum: "tamam" });
    assert.match(bugun.day ?? "", /19 Aralık/);
    assert.doesNotMatch(bugun.warnings.join(" "), /Dünün/);
    // Bugünün kaydı açıldıysa ya da dünkü hiç başlamadıysa bugün
    await x.onayla(bugun);
    ertesiSabah(5, 10);
    assert.match((await x.ac(Y, { madde: "meyve", deger: 3 })).day ?? "", /19 Aralık/);
    await x.temizle();
    await acilis();
    assert.match((await x.ac(Y, { madde: "zemin", durum: "tamam" })).day ?? "", /19 Aralık/);
    // Bugün günü olmayan listenin dünkü kaydı da ekrandaki gibi bitirilir
    await x.temizle();
    await yanitli();
    await listeYaz({ weekdays: [5] })();
    assert.match((await x.ac(Y, { madde: "zemin", durum: "tamam" })).day ?? "", /18 Aralık/);
  });

  test("yanıt: ölçüm kartta yuvarlanmaz", async () => {
    await acilis();
    await maddeYaz({ max: 5.004 }, 2)();
    const { kart, out } = await x.yap(Y, { madde: "süt dolabı", deger: 5.004, aciklama: "Kapı açıktı" });
    assert.deepEqual([kart.title, x.satirlari(kart).at(-2)], ["Açılış · Süt dolabı: 5,004 °C (aralık dışı)", "Yanıt: Yanıtlanmamış → 5,004 °C (aralık dışı)"]);
    assert.doesNotMatch(out.message, /\b5 °C/);
    assert.match((await x.acilmaz(Y, { madde: "meyve", deger: 6 })).message, /1–5,004 °C/);
    const madde = await x.ac("kontrol_listesi_islemi", { is: "madde", liste: "açılış", madde: "meyve", enCok: 5.125 });
    assert.deepEqual(x.satirlari(madde).slice(-1), ["Olması gereken: 1–5,004 °C → 1–5,125 °C"]);
  });

  test("yanıt: Geri al önceki yanıtı sahibinin kimliğiyle döndürür; hesap silindiyse adı kalır", async () => {
    await yanitli();
    const { kart } = await x.yap(Y, { madde: "süt dolabı", deger: 4 });
    assert.equal((await x.geriAl(kart)).status, "undone");
    assert.deepEqual((await db().select().from(s.checklistAnswers)).map((a) => [a.answeredBy, a.answeredByName]), [[x.ayse.id, "Ayşe"]]);
    const [u] = await db().insert(s.users).values({ email: "gecici@test.local", name: "Deniz Geçici", passwordHash: "x", role: "staff" }).returning({ id: s.users.id });
    await yanitYaz({ answeredBy: u.id, answeredByName: "Deniz Geçici" })();
    const { kart: k2 } = await x.yap(Y, { madde: "süt dolabı", deger: 4 });
    await db().delete(s.users).where(eq(s.users.id, u.id));
    assert.equal((await x.geriAl(k2)).status, "undone");
    assert.deepEqual((await db().select().from(s.checklistAnswers)).map((a) => [a.value, a.answeredBy, a.answeredByName]), [[3, null, "Deniz Geçici"]]);
  });

  test("yanıt: bir planda aynı listenin iki maddesi olmaz ('Hepsini Tamam yap' yok)", () => {
    const a = { templateId: 1, day: GUN, branchId: "tuzla", label: "x", op: "ok", value: null, text: null };
    assert.deepEqual(stepKeys(Y, { ...a, itemId: 1 }), stepKeys(Y, { ...a, itemId: 2 }));
    assert.notDeepEqual(stepKeys(Y, { ...a, itemId: 1 }), stepKeys(Y, { ...a, templateId: 2, itemId: 1 }));
  });

  // ------------------------------------------------ söyleyince yapılanlar

  const sinifi = (k: OpCard) => k.neden ?? k.sinif;
  const kendiliginden = (k: OpCard) => x.onayla(k, { istek: { niyet: "kendiliginden" } });

  test("söyleyince yapılır: bugünün maddesine ilk Tamam; sorun, ölçüm, not ve değişen yanıt sorulur; Geri al yanıtı kaldırır", async () => {
    await liste({}, [...MADDELER, { label: "Kasa açıldı" }]);
    for (const kim of [x.ali, x.mert]) {
      x.t.me = kim;
      const k = await x.ac(Y, { madde: "zemin silindi", durum: "tamam" }, { soz: "zemin silindi tamam" });
      assert.equal(sinifi(k), "hemen", kim.role);
      assert.equal((await kendiliginden(k)).status, "done");
      assert.deepEqual((await tablolar()).yanit, [[3, "ok", null, null, null]]);
      assert.equal((await x.geriAl(k)).status, "undone");
      assert.deepEqual((await tablolar()).yanit, []);
    }
    x.t.me = x.ali;
    const f = async (girdi: Record<string, unknown>, soz: string, kapsam = "tuzla") => sinifi(await x.ac(Y, girdi, { soz, kapsam }));
    assert.equal(await f({ madde: "zemin silindi", durum: "sorun", aciklama: "ıslak" }, "zemin silindi maddesinde sorun var ıslak"), "geriAlinamaz");
    assert.equal(await f({ madde: "süt dolabı", deger: 4 }, "süt dolabı 4 derece tamam"), "durum");
    assert.equal(await f({ madde: "devir notu", aciklama: "bitti" }, "devir notu tamam"), "durum");
    assert.equal(await f({ madde: "zemin silindi", durum: "tamam" }, "zemin silindi tamam", "marina").catch(() => "kart yok"), "kart yok");
    assert.equal(await f({ madde: "zemin silindi", durum: "tamam", sube: "Tuzla" }, "zemin silindi tamam", ALL_BRANCHES), "sube");
    // Ekranda sorun yazılmış madde: Tamam yapmak sorulur
    await x.yap(Y, { madde: "zemin silindi", durum: "sorun", aciklama: "ıslak" });
    assert.equal(await f({ madde: "zemin silindi", durum: "tamam" }, "zemin silindi tamam"), "durum");
    // 60 saniyeden eski kart ve dış metinli ya da sözsüz istek kendiliğinden yapılmaz
    const eski = await x.ac(Y, { madde: "kasa açıldı", durum: "tamam" }, { soz: "kasa açıldı tamam" });
    assert.equal(sinifi(eski), "hemen");
    x.saat(61_000);
    assert.equal((await kendiliginden(eski)).sorulmali, true);
    assert.notEqual((await x.ac(Y, { madde: "kasa açıldı", durum: "tamam" })).sinif, "hemen");
  });

  test("söyleyince yapılır: aynı madde iki açık listedeyse listenin adı da söylenmeli; modelin seçtiği liste yetmez", async () => {
    await liste({}, [{ label: "Çöp kovaları" }]);
    await liste({ name: "Kapanış" }, [{ label: "Çöp kovaları" }]);
    const g = { madde: "çöp kovaları", liste: "kapanış", durum: "tamam" };
    const f = async (soz: string, turns?: string[]) => sinifi(await x.ac(Y, g, { soz, oncesi: turns }));
    assert.equal(await f("çöp kovaları tamam"), "ad");
    assert.equal(await f("açılış listesindeki çöp kovaları tamam"), "ad");
    assert.equal(await f("kapanış listesindeki çöp kovaları tamam"), "hemen");
    // Sorunun düğmesi: seçenek listenin adını taşır
    const { secenek } = await x.acilmaz(Y, { madde: "çöp kovaları", durum: "tamam" });
    const dugme = secenek!.find((o) => /Kapanış/.test(o))!;
    assert.equal(await f(dugme, ["çöp kovaları tamam"]), "hemen");
  });

  test("söyleyince yapılır: kişinin kendine kurduğu yeni hatırlatıcı; var olanı, geçmiş saat ve söylenmeyen saat sorulur; Geri al kapatır", async () => {
    const H = "hatirlaticim_islemi";
    const g = { is: "kaydet", baslik: "Toplantı", tarih: "2026-12-19", saat: "10:00" };
    for (const [kim, kapsam] of [[x.ali, ALL_BRANCHES], [x.ali, "marina"], [x.mert, "tuzla"]] as const) {
      x.t.me = kim;
      const k = await x.ac(H, g, { soz: "yarın saat 10'da bana toplantıyı hatırlat", kapsam });
      assert.equal(sinifi(k), "hemen", kim.role);
      assert.equal((await kendiliginden(k)).status, "done");
      assert.deepEqual((await tablolar()).hatirlatici.map((r) => [r[0], r[1], r[3], r[4], r[9]]), [[kim.id, "Toplantı", "2026-12-19", "10:00", true]]);
      // Aynı söz yinelenince ikinci kayıt açılmaz
      assert.match((await x.acilmaz(H, g, { kapsam })).message, /zaten/);
      assert.equal((await x.geriAl(k)).status, "undone");
      assert.deepEqual((await tablolar()).hatirlatici.map((r) => r[9]), [false]);
      await hatirlaticiSil();
    }
    x.t.me = x.ali;
    const f = async (girdi: Record<string, unknown>, soz: string) => sinifi(await x.ac(H, girdi, { soz }));
    assert.equal(await f(g, "yarın toplantıyı hatırlat"), "deger", "saati model yazdı");
    assert.equal(await f({ ...g, aciklama: "projeksiyon lazım" }, "yarın saat 10'da toplantıyı hatırlat"), "deger", "notu model yazdı");
    assert.equal(await f({ ...g, tarih: GUN, saat: "11:00" }, "bugün saat 11:00'de toplantıyı hatırlat"), "durum", "saati geçmiş");
    assert.equal(await f({ ...g, tarih: GUN, saat: "15:00" }, "bugün saat 15:00'te toplantıyı hatırlat"), "hemen");
    assert.equal(await f({ ...g, ses: "surekli" }, "yarın saat 10'da toplantıyı hatırlat"), "durum");
    await hatirlatici()();
    assert.equal(await f({ is: "kaydet", hatirlatici: "fırın bakımı", tarih: "2026-12-19", saat: "10:00" }, "yarın saat 10'da fırın bakımını hatırlat"), "durum", "var olan kayıt değişir");
  });

  // ------------------------------------------------ müdür

  test("müdür: kendi şubesinde yanıtlar, karaoke sayacını ve kendi hatırlatıcısını yönetir; liste düzenleyemez", async () => {
    await acilis();
    await liste({ name: "Marina açılış", branchId: "marina" }, [{ label: "Marina maddesi" }]);
    await hatirlatici({ title: "Ali'nin işi" })();
    x.t.me = x.mert;
    const kim = x.mert;
    const yanit = await x.ac(Y, { madde: "zemin", durum: "tamam" }, { kapsam: "marina" });
    assert.equal(yanit.branch, "Tuzla");
    assert.equal((await x.onayla(yanit)).status, "done");
    assert.deepEqual((await db().select().from(s.checklistAnswers)).map((a) => a.answeredByName), [x.mert.name]);
    assert.equal((await x.geriAl(yanit)).status, "undone");
    await x.acilmaz(Y, { madde: "marina maddesi", durum: "tamam", sube: "Marina" });
    const sayac = await x.ac("karaoke_islemi", { is: "baslat", sure: 60 });
    assert.equal((await x.onayla(sayac)).status, "done");
    const h = await x.ac("hatirlaticim_islemi", { is: "kaydet", baslik: "Bardak siparişi", tarih: "2026-12-19" });
    assert.equal((await x.onayla(h)).status, "done");
    assert.deepEqual((await tablolar()).hatirlatici.at(-1)!.slice(0, 5), [kim.id, "Bardak siparişi", null, "2026-12-19", null]);
    const { message } = await x.acilmaz("hatirlaticim_islemi", { is: "tamamla", hatirlatici: "ali" });
    assert.doesNotMatch(message, /Ali'nin/);
    await x.acilmaz("kontrol_listesi_islemi", { is: "etkinlik", liste: "açılış", etkin: false });
  });

  test("müdür: yalnız yöneticinin doldurduğu liste yok sayılır: kartta, sorunun seçeneklerinde ve iletide adı, maddesi, yanıtı geçmez", async () => {
    await yanitli();
    await listeYaz({ staffAllowed: false })();
    await liste({ name: "Kapanış" }, [{ label: "Işıklar kapandı" }, { label: "Zemin silindi" }]);
    x.t.me = x.mert;
    const gizli = /Açılış|Süt dolabı|Meyve|Vitrin|Devir|3 °C|1–5/;
    for (const girdi of [
      { madde: "süt dolabı", deger: 3 },
      { madde: "süt dolabı", deger: 9 },
      { madde: "süt dolabı", liste: "açılış", deger: 4 },
      { madde: "dolabı", deger: 4 },
      { madde: "olmayan", durum: "tamam" },
      { madde: "olmayan", liste: "kapanış", durum: "tamam" },
    ]) {
      const { message, secenek } = await x.acilmaz(Y, girdi);
      // Sorulan sözün kendisi iletide yinelenir, ötesi yok
      const geri = message.replace(/“[^”]*”/g, "");
      assert.doesNotMatch(geri, gizli, JSON.stringify(girdi));
      assert.equal(secenek, null, JSON.stringify(girdi));
    }
    // Aynı ad iki listede: müdüre sorulmaz, gördüğü tek listeye yazılır
    const kart = await x.ac(Y, { madde: "zemin", durum: "tamam" });
    assert.deepEqual(x.satirlari(kart).slice(1, 3), ["Liste: Kapanış", "Madde: Zemin silindi"]);
    x.t.me = x.ali;
    assert.equal((await x.acilmaz(Y, { madde: "zemin", durum: "tamam" })).secenek?.length, 2);
  });

  // ------------------------------------------------ listeler ve maddeler

  const L = "kontrol_listesi_islemi";

  test("yeni liste: Tümü'de şube sorulur, 'bütün şubeler' açıkça söylenir; aynı ad, ters aralık ve kapalı şube reddedilir", async () => {
    await acilis();
    const g = { is: "ac", ad: "Kapanış", acilis: "20:00", bitis: "23:00" };
    const { secenek } = await x.acilmaz(L, g, { kapsam: ALL_BRANCHES });
    assert.ok(secenek?.includes("Tuzla") && secenek.includes("Bütün şubeler"), String(secenek));
    assert.match((await x.acilmaz(L, { ...g, ad: "AÇILIŞ" })).message, /zaten var/);
    await x.acilmaz(L, { ...g, bitis: "19:00" });
    await x.acilmaz(L, { ...g, sube: "Eski Şube" });
    const { kart } = await x.yap(L, { ...g, sube: "bütün şubeler", personel: false }, { kapsam: ALL_BRANCHES });
    assert.equal(x.satirlari(kart)[1], "Şube: Bütün şubeler");
    // Yurt dışı şubesi var: ortak liste orada görünmez, kart söyler
    assert.match(kart.warnings.join(" "), /yalnız Türkiye'deki kafelerde/);
    assert.doesNotMatch((await x.ac(L, { ...g, ad: "Bar", sube: "Tuzla" })).warnings.join(" "), /Türkiye/);
    assert.match((await x.ac(L, { is: "duzenle", liste: "açılış", sube: "bütün şubeler" })).warnings.join(" "), /yalnız Türkiye'deki kafelerde/);
    assert.deepEqual((await tablolar()).liste.at(-1), ["Kapanış", null, null, "20:00", "23:00", "1234567", false, true]);
  });

  test("liste: değişmeyen alan korunur; değişiklik yoksa kart açılmaz; iki liste uyarsa sorulur", async () => {
    await liste({ description: "Kapı açılmadan" });
    await x.yap(L, { is: "duzenle", liste: "açılış", ad: "Sabah açılışı", sube: "Marina" });
    assert.deepEqual((await tablolar()).liste, [["Sabah açılışı", "Kapı açılmadan", "marina", "08:00", "11:00", "1234567", true, true]]);
    assert.match((await x.acilmaz(L, { is: "duzenle", liste: "sabah", acilis: "08:00" })).message, /zaten/);
    assert.match((await x.acilmaz(L, { is: "etkinlik", liste: "sabah", etkin: true })).message, /zaten/);
    await liste({ name: "Sabah temizliği" });
    assert.equal((await x.acilmaz(L, { is: "etkinlik", liste: "sabah", etkin: false })).secenek?.length, 2);
    await x.acilmaz(L, { is: "etkinlik", liste: "olmayan", etkin: false });
  });

  test("yeni madde: kartla geri alınmaz, ekrandaki yolu söyler; aynısı ikinci kez eklenmez; ölçüm alanları yalnız ölçümde", async () => {
    await acilis();
    const g = { is: "madde", liste: "açılış", ad: "Dondurma dolabı", tur: "olcum", bolum: "Soğuk", birim: "°C", enCok: -18 };
    const { kart } = await x.yap(L, g);
    assert.deepEqual([kart.undoable, x.satirlari(kart)], [false, ["Liste: Açılış", "Madde: Dondurma dolabı", "Bölüm: Soğuk", "Yanıt türü: Sayı / sıcaklık", "Zorunlu: Evet", "Olması gereken: en çok -18 °C", "Birim: °C"]]);
    assert.match(kart.undo, /Kaldır/);
    assert.notEqual((await x.geriAl(kart)).status, "undone");
    assert.match((await x.acilmaz(L, g)).message, /zaten/);
    const yeni = { ...g, ad: "Aynı anda" };
    const [a, b] = [await x.ac(L, yeni), await x.ac(L, yeni)];
    const sonuc = await Promise.all([x.onayla(a), x.onayla(b)]);
    assert.equal(sonuc.filter((r) => r.status === "done").length, 1);
    await x.acilmaz(L, { is: "madde", liste: "açılış" });
    await x.acilmaz(L, { is: "madde", liste: "açılış", ad: "Işıklar", enAz: 2 });
    await x.acilmaz(L, { ...g, ad: "Ters", enAz: 5, enCok: 1 });
    await x.yap(L, { is: "madde", liste: "açılış", madde: "zemin", tur: "fotograf" });
    assert.match(String((await tablolar()).madde.find((m) => m[0] === 3)![4]), /müşteri ya da çalışan görünmesin/, "fotoğrafın mahremiyet cümlesi hazır gelir");
  });

  test("madde: bölümünün ucundaki taşınmaz; listede olan geri eklenmez", async () => {
    await acilis();
    assert.match((await x.acilmaz(L, { is: "tasi", liste: "açılış", madde: "süt dolabı", yon: "yukari" })).message, /başında/);
    assert.match((await x.acilmaz(L, { is: "tasi", liste: "açılış", madde: "meyve", yon: "asagi" })).message, /sonunda/);
    assert.match((await x.acilmaz(L, { is: "geri_ekle", liste: "açılış", madde: "zemin silindi" })).message, /zaten/);
    await x.acilmaz(L, { is: "tasi", liste: "açılış", madde: "eski terazi", yon: "yukari" });
    // Eylemin fotoğraflı madde sınırı kart açılmadan söylenir
    await liste({ name: "Fotoğraflı" }, [...Array.from({ length: 40 }, (_, k) => ({ label: `Köşe ${k + 1}`, type: "photo" as const })), { label: "Arka kapı", type: "photo", active: false }]);
    assert.match((await x.acilmaz(L, { is: "geri_ekle", liste: "fotoğraflı", madde: "arka kapı" })).message, /40/);
  });

  // ------------------------------------------------ karaoke

  const K = "karaoke_islemi";

  test("karaoke: süren oturum ve sitedeki rezervasyon başlatmayı durdurur; misafirin adı modele ve karta gitmez", async () => {
    await seans("11:00", "13:00")();
    const dolu = (await x.acilmaz(K, { is: "baslat", sure: 60 })).message;
    assert.match(dolu, /11:00–13:00/);
    await x.temizle();
    await rezervasyon("12:30", "14:00")();
    const cakisma = (await x.acilmaz(K, { is: "baslat", sure: 60 })).message;
    assert.match(cakisma, /12:30–14:00.*Karaoke ekranından/);
    await x.yap(K, { is: "baslat", sure: 30 });
    await x.temizle();
    await seans("11:00", "13:00")();
    await seans("11:30", "12:15")();
    const { message, secenek } = await x.acilmaz(K, { is: "bitir" });
    assert.deepEqual(secenek, ["11:00", "11:30"]);
    const kart = await x.ac(K, { is: "bitir", saat: "11:30" });
    for (const yazi of [dolu, cakisma, message, JSON.stringify(kart)]) assert.doesNotMatch(yazi, /Deniz/);
    await x.onayla(kart);
    assert.deepEqual((await tablolar()).seans.map((k) => k[4] !== null), [false, true]);
  });

  test("karaoke: kart ile yazım arasında oda dolduysa eylem de reddeder ve nedenini söyler", async () => {
    const { startKaraokeTimer } = await import("../src/server/actions/karaoke");
    await seans("11:00", "13:00")();
    const r = await startKaraokeTimer({ minutes: 60, tek: true });
    assert.deepEqual([r.ok, "error" in r && r.error], [false, "Odada bu arada bir oturum başladı; önce onu bitirin ya da uzatın."]);
    assert.equal((await tablolar()).seans.length, 1);
    // Ekranın yolu aynı kalır: süren oturumun yanına ikinci sayaç açılabilir
    assert.equal((await startKaraokeTimer({ minutes: 60 })).ok, true);
  });

  test("karaoke: süresi dolmuş oturum bitirilir ama kartla yeniden açılmaz, uzatılınca sürer; süren yoksa, sınırda ve şubesi dışında kart açılmaz", async () => {
    assert.match((await x.acilmaz(K, { is: "bitir" })).message, /süren karaoke/);
    await seans("10:00", "11:50")();
    const { kart } = await x.yap(K, { is: "bitir" });
    assert.deepEqual([kart.undoable, x.satirlari(kart)[1]], [false, "Durum: Süresi doldu → Bitti"]);
    await seansYaz({ endedAt: null, extraMinutes: 700 })();
    await db().update(s.karaokeSessions).set({ startsAt: an("01:00"), endsAt: an("02:00") });
    assert.match((await x.acilmaz(K, { is: "uzat", sure: 30 })).message, /12 saat/);
    await x.temizle();
    await seans("11:00", "13:00")();
    await x.acilmaz(K, { is: "bitir" }, { kapsam: "marina" });
    await assert.rejects(x.ac(K, { is: "uzat", sure: 1 }));
    await assert.rejects(x.ac(K, { is: "baslat", sure: 60, force: true }));
    await x.yap(K, { is: "uzat", sure: 15 }, { kapsam: ALL_BRANCHES });
    assert.equal((await tablolar()).seans[0][3], 15);
  });

  test("karaoke: bitirilen oturumun yerine başkası başladıysa ne Geri al ne ekranın Geri aç'ı ikinci oturumu sürdürür", async () => {
    const { reopenKaraokeSession } = await import("../src/server/actions/karaoke");
    await seans("11:00", "13:00")();
    const { kart } = await x.yap(K, { is: "bitir" });
    x.saat(60_000);
    const { kart: yeni } = await x.yap(K, { is: "baslat", sure: 60 });
    const once = await tablolar();
    const g = await x.geriAl(kart);
    assert.notEqual(g.status, "undone");
    assert.match(g.message, /bittikten sonra odada başka bir oturum başladı/);
    const ekran = await reopenKaraokeSession(1);
    assert.match(String(!ekran.ok && ekran.error), /bittikten sonra odada başka bir oturum başladı/);
    assert.deepEqual(await tablolar(), once);
    // Oda boşalınca açılır
    assert.equal((await x.geriAl(yeni)).status, "undone");
    assert.equal((await reopenKaraokeSession(1)).ok, true);
    assert.deepEqual((await tablolar()).seans.filter((k) => k[4] === null).length, 1);
    // İkisi aynı anda: geri açma ile yeni sayaç sıraya girer
    await x.temizle();
    x.saat();
    await seans("11:00", "13:00")();
    const { kart: k3 } = await x.yap(K, { is: "bitir" });
    const sayac = await x.ac(K, { is: "baslat", sure: 60 });
    await Promise.all([x.geriAl(k3), x.onayla(sayac)]);
    assert.equal((await tablolar()).seans.filter((k) => k[4] === null).length, 1);
  });

  test("karaoke: bitmeden önce zaten yan yana süren oturum Geri al'ı ve ekranın Geri aç'ını engellemez; saati sonradan gelen rezervasyon engeller", async () => {
    const { endKaraokeSession, reopenKaraokeSession } = await import("../src/server/actions/karaoke");
    const acik = async () => (await tablolar()).seans.filter((k) => k[4] === null).map((k) => k[0]);
    await seans("11:00", "13:00")();
    await rezervasyon("11:30", "13:30")();
    const { kart } = await x.yap(K, { is: "bitir", saat: "11:00" });
    assert.match(kart.undo, /bittikten sonra odada başka oturum başlamadıysa/);
    x.saat(60_000);
    assert.equal((await x.geriAl(kart)).status, "undone");
    assert.deepEqual(await acik(), ["panel", "site"]);
    assert.equal((await endKaraokeSession(1)).ok, true);
    x.saat(2 * 60_000);
    assert.equal((await reopenKaraokeSession(1)).ok, true);
    assert.deepEqual(await acik(), ["panel", "site"]);

    await x.temizle();
    x.saat();
    await seans("11:00", "13:00")();
    await rezervasyon("12:15", "13:15")();
    const { kart: k2 } = await x.yap(K, { is: "bitir", saat: "11:00" });
    x.saat(20 * 60_000);
    assert.match((await x.geriAl(k2)).message, /bittikten sonra odada başka bir oturum başladı/);
    assert.equal((await reopenKaraokeSession(1)).ok, false);
    assert.deepEqual(await acik(), ["site"]);
  });

  test("karaoke: süresi dolmuş oturumun yeni bitişi de geçmişte kalıyorsa kart söyler", async () => {
    await seans("10:00", "11:00")();
    const kart = await x.ac(K, { is: "uzat", sure: 15 });
    assert.deepEqual(x.satirlari(kart).at(-1), "Bitiş: 11:00 → 11:15");
    assert.match(kart.warnings.join(" "), /11:15 de geçti/);
    assert.match((await x.ac(K, { is: "uzat", sure: 15 }, { dil: "en" })).warnings.join(" "), /11:15 has passed too/);
    assert.doesNotMatch((await x.ac(K, { is: "uzat", sure: 90 })).warnings.join(" "), /geçti/);
  });

  test("karaoke: işlem geçmişine misafirin adı yazılmaz (bitirme ve geri açma, uzatma gibi oturumun numarasıyla)", async () => {
    await seans("11:00", "13:00", { customerName: "Deniz 0500 000 00 00" })();
    const { kart } = await x.yap(K, { is: "bitir" });
    assert.equal((await x.geriAl(kart)).status, "undone");
    assert.deepEqual(
      (await x.gecmis()).filter((g) => /^Karaoke oturumu/.test(g.action)).map((g) => g.detail),
      ["Oturum #1 · 18 Ara 11:00–13:00 · bitirildi 12:00 (1 saat erken)", "Oturum #1 · 18 Ara 11:00–13:00 · Ali Yönetici bitirmişti (12:00)"],
    );
    // Sayacın etiketi de ad olabilir: başlatma ve silme satırları da oturumun numarasıyla
    await x.temizle();
    const { deleteKaraokeTimer, startKaraokeTimer } = await import("../src/server/actions/karaoke");
    await x.yap(K, { is: "baslat", sure: 60, etiket: "Deniz 0500 000 00 00" });
    assert.equal((await deleteKaraokeTimer(1)).ok, true);
    await rezervasyon("12:30", "14:00")();
    assert.equal((await startKaraokeTimer({ minutes: 60, label: "Deniz 0500 000 00 00", force: true })).ok, true);
    assert.deepEqual(
      (await x.gecmis()).filter((g) => /^Karaoke sayacı/.test(g.action)).map((g) => `${g.action}: ${g.detail}`),
      [
        "Karaoke sayacı başlatıldı: Oturum #1 · 18 Ara 12:00–13:00 · 1 saat",
        "Karaoke sayacı silindi: Oturum #1 · 18 Ara 12:00–13:00 · Ali Yönetici açmıştı",
        "Karaoke sayacı başlatıldı: Oturum #3 · 18 Ara 12:00–13:00 · 1 saat · sitedeki rezervasyonla çakışmasına rağmen",
      ],
    );
    assert.doesNotMatch(JSON.stringify(await x.gecmis()), /Deniz|0500/);
  });

  // ------------------------------------------------ kişisel hatırlatıcı

  const H = "hatirlaticim_islemi";

  test("yeni hatırlatıcı yalnız kişinin kendisine kurulur; Geri al silmez, tamamlar; aynısı ikinci kez açılmaz; geçmişe yazılmaz", async () => {
    const g = { is: "kaydet", baslik: "Bardak siparişi", tarih: "2026-12-21", saat: "09:30", tekrar: "haftalik", aciklama: "500'lük" };
    const { kart } = await x.yap(H, g);
    assert.equal(kart.branch, "Kişisel");
    assert.deepEqual((await tablolar()).hatirlatici, [[x.ali.id, "Bardak siparişi", "500'lük", "2026-12-21", "09:30", "2026-12-21", "09:30", "weekly", "tek", true, null]]);
    assert.match((await x.acilmaz(H, g)).message, /zaten/);
    assert.equal((await x.geriAl(kart)).status, "undone");
    assert.deepEqual((await tablolar()).hatirlatici.map((r) => r[9]), [false]);
    assert.deepEqual(await x.gecmis(), []);
    assert.match((await x.acilmaz(H, { ...g, tarih: "2026-12-17" })).message, /Geçmiş/);
    await x.acilmaz(H, { is: "kaydet", baslik: "Tarihsiz" });
    await assert.rejects(x.ac(H, { ...g, forUserId: x.ayse.id }));
    const { kart: k2 } = await x.yap(H, { ...g, baslik: "İkinci" });
    await db().update(s.userReminders).set({ note: "değişti" });
    assert.notEqual((await x.geriAl(k2)).status, "undone");
    const [a, b] = [await x.ac(H, { ...g, baslik: "Aynı anda" }), await x.ac(H, { ...g, baslik: "Aynı anda" })];
    const sonuc = await Promise.all([x.onayla(a), x.onayla(b)]);
    assert.equal(sonuc.filter((r) => r.status === "done").length, 1);
  });

  test("yeni hatırlatıcı: 200 açık kayıtta kart açılmaz; gece yarısını geçen kart dünün gününe yazmaz", async () => {
    const g = { is: "kaydet", baslik: "Son iş", tarih: GUN };
    x.saat((11 * 60 + 55) * 60_000);
    const kart = await x.ac(H, g);
    x.saat((12 * 60 + 2) * 60_000);
    assert.match((await x.onayla(kart)).message, /Geçmiş/);
    assert.deepEqual((await tablolar()).hatirlatici, []);
    x.saat();
    await db().insert(s.userReminders).values(Array.from({ length: 200 }, (_, k) => ({ userId: x.ali.id, title: `İş ${k}`, dueDate: GUN, anchorDate: GUN })));
    assert.match((await x.acilmaz(H, g)).message, /200/);
  });

  test("aynı başlıkla iki ayrı güne hatırlatıcı bir planda ayrı kayıttır; aynı gün iki kez olmaz", () => {
    const a = { id: null, userId: 1, title: "Bardak siparişi", note: null, dueDate: "2026-12-21", dueTime: null, repeat: "none", sound: "tek" };
    assert.notDeepEqual(stepKeys("hatirlaticim_kaydet", a), stepKeys("hatirlaticim_kaydet", { ...a, dueDate: "2026-12-28" }));
    assert.deepEqual(stepKeys("hatirlaticim_kaydet", a), stepKeys("hatirlaticim_kaydet", { ...a, title: "bardak siparişi", note: "x" }));
    assert.deepEqual(stepKeys("hatirlaticim_kaydet", { ...a, id: 4 }), stepKeys("hatirlaticim_kaydet", { ...a, id: 4, dueDate: "2026-12-28" }));
  });

  test("başkasının hatırlatıcısı bulunmaz, adı da söylenmez; kayıtlı not modele gitmez; tamamlanan düzenlenince yeniden açılır ve Geri al kapatır", async () => {
    await hatirlatici({ userId: x.ayse.id, title: "Ayşe'nin işi" })();
    assert.doesNotMatch((await x.acilmaz(H, { is: "tamamla", hatirlatici: "ayşe" })).message, /Ayşe'nin/);
    await x.temizle();
    await hatirlatici({ repeat: "none", active: false, doneAt: an("09:00") })();
    const once = await tablolar();
    await x.acilmaz(H, { is: "tamamla", hatirlatici: "fırın" });
    const { kart } = await x.yap(H, { is: "kaydet", hatirlatici: "fırın", tarih: "2026-12-28", aciklama: "Yeni servis" });
    assert.match(kart.warnings.join(" "), /yeniden açılır/);
    assert.ok(kart.lines.filter((l) => /Servisi ara/.test(l.from ?? "")).every((l) => l.yalnizKart));
    assert.equal((await tablolar()).hatirlatici[0][9], true);
    assert.equal((await x.geriAl(kart)).status, "undone");
    assert.deepEqual(await tablolar(), once);
  });

  test("erteleme: kartta yazan zaman yazılır (dakika geçse de); saatsiz hatırlatıcı saatle ertelenmez; tek seferlik tamamlanınca kapanır", async () => {
    await hatirlatici({ dueDate: GUN, dueTime: "11:55", anchorDate: GUN, repeat: "none" })();
    const kart = await x.ac(H, { is: "ertele", hatirlatici: "fırın", kadar: "saat" });
    assert.match(x.satirlari(kart)[1], /13:00$/);
    x.saat(6 * 60_000);
    assert.equal((await x.onayla(kart)).status, "done");
    assert.deepEqual((await tablolar()).hatirlatici[0].slice(3, 5), [GUN, "13:00"]);
    const { kart: bitti } = await x.yap(H, { is: "tamamla", hatirlatici: "fırın" });
    assert.match(x.satirlari(bitti)[1], /Kapanır/);
    assert.equal((await tablolar()).hatirlatici[0][9], false);
    await x.temizle();
    await hatirlatici({ dueTime: null, anchorTime: null })();
    assert.match((await x.acilmaz(H, { is: "ertele", hatirlatici: "fırın", kadar: "saat" })).message, /ertesi güne/);
  });
});
