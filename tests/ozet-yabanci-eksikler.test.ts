// Yabancı para birimli şubenin sabah özetinin üç küçük eksiği (PN09-eksik; docs/BILDIRIMLER.md › Başka para birimli şubenin
// alıcısı). Saf kurallar:
//
// (1) Kaydının şubesi bilinen kutu (kontrol listeleri, personel belgeleri) yabancı kasanın kendi kayıtları çıkarılınca
//     yeniden kurulabilir (regroupable `drop`, `without`): adreslerin hepsi yabancı şubeye bağlıyken o şubenin kendi uyarısı
//     Türk lirası haberi sayılmaz. Şubesiz kayıt kalır; `drop` verilmeyen kaynakta `without` yok (olduğu gibi sayılır).
// (2) Yabancı şubenin özetinin günlük anahtarı şube ekli: firmaya giden e-postanınkiyle ortak değil. Şubenin haftalık özeti
//     "sabah e-postası bugün bildirdi" denetiminde aynı anahtara bakar (şubenin kendi sabah özeti yoksa eksiz anahtara).
// (3) Şubesi Ödemeler'i kapalı yabancı kasa olan ödeme kalemi hiçbir e-postaya girmez; not şube ve para birimini söyler.
//     Günlük işler onu bilgi notu olarak yazar (sonuç değişmez). Türk lirası kasada ya da Ödemeler açıkken sayılmaz.
//
// Veritabanında: tests/para-cikti-db.test.ts › PN09-eksik (1), (2), (3). Türkiye e-postaları bayt bayt aynı:
// tests/ozet-turkiye-ayni.test.ts ve para altınları.
//
// Çalıştırma: npx tsx --test tests/ozet-yabanci-eksikler.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { groupKontrolDigestBox, kontrolFactsWithout, type ChecklistLite, type KontrolDigestFacts } from "../src/lib/checklists";
import { dailyOutcome, digestStep } from "../src/lib/job-health";
import { epostasizKalemler, epostasizNotu, haftalikHaberAnahtari, yabanciGunlukAnahtari } from "../src/lib/ozet-para";
import { docAlertsWithout, groupDocDigestBox, type DocAlert } from "../src/lib/staff-docs";
import { regroupable } from "../src/server/notify/digest-template";

const NAIROBI = { id: "nairobi", name: "Nairobi", currency: "KES", country: "KE", businessType: "perakende", sector: "ev_yasam" };
const KAMPALA = { id: "kampala", name: "Kampala", currency: "UGX", country: "UG", businessType: "kafe", sector: null };
const TUZLA = { id: "tuzla", name: "Tuzla", currency: "TRY", country: "TR", businessType: "kafe", sector: null };

const liste = (name: string, branchId: string | null): ChecklistLite => ({ templateId: 1, name, opensAt: "08:00", dueAt: "10:00", required: 3, photos: 0, staffAllowed: true, run: null, branchId });
const uyari = (id: number, branchId: string | null): DocAlert => ({
  key: `belge:${id}:2026-12-10:30`,
  id,
  staffId: id,
  staffName: `Kişi ${id}`,
  branchId,
  title: "Hijyen belgesi",
  stage: "soon",
  validUntil: "2026-12-10",
  daysLeft: 15,
});

test("(1) kontrol kutusu: yabancı kasanın kendi listeleri çıkarılınca kutu yok; Türk lirası şubesinin ve şubesiz listesi kalır", () => {
  const yalniz: KontrolDigestFacts = { day: "2026-11-24", lists: [liste("Açılış", "nairobi")], cashMissing: false };
  const r = regroupable(yalniz, groupKontrolDigestBox, kontrolFactsWithout);
  assert.ok(r.build([yalniz]), "kutu var");
  assert.equal(r.without?.(new Set(["nairobi"])), null);
  // Öbür yabancı kasa çıkarılınca Nairobi'nin listesi kalır
  assert.ok(r.without?.(new Set(["kampala"])));
  const karisik: KontrolDigestFacts = { day: "2026-11-24", lists: [liste("Açılış", "nairobi"), liste("Kapanış", "tuzla"), liste("Eski", null)], cashMissing: true };
  assert.deepEqual(
    kontrolFactsWithout(karisik, new Set(["nairobi"])).lists.map((l) => l.name),
    ["Kapanış", "Eski"],
  );
  // Çıkarılan bir şey yoksa kutu aynı
  assert.deepEqual(regroupable(karisik, groupKontrolDigestBox, kontrolFactsWithout).without?.(new Set()), groupKontrolDigestBox([karisik]));
});

test("(1) personel belgeleri: yabancı kasanın kişilerinin uyarıları çıkarılınca kutu yok; şubesiz kişi kalır; drop yoksa without yok", () => {
  const yalniz = [uyari(1, "nairobi"), uyari(2, "nairobi")];
  const r = regroupable(yalniz, (all) => groupDocDigestBox(all, "2026-11-25"), docAlertsWithout);
  assert.ok(r.build([yalniz]));
  assert.equal(r.without?.(new Set(["nairobi"])), null);
  assert.deepEqual(
    docAlertsWithout([uyari(1, "nairobi"), uyari(2, "tuzla"), uyari(3, null)], new Set(["nairobi", "kampala"])).map((a) => a.id),
    [2, 3],
  );
  // Kaydın şubesini bilmeyen kaynak (onay bekleyenler, komisyon): `without` yok, kutu olduğu gibi sayılır
  assert.equal(regroupable(yalniz, (all) => groupDocDigestBox(all, "2026-11-25")).without, undefined);
});

test("(2) yabancı şubenin günlük anahtarı şube ekli; Türk lirası anahtarıyla tutmaz", () => {
  assert.equal(yabanciGunlukAnahtari("kontrol:2026-11-24", "nairobi"), "kontrol:2026-11-24:nairobi");
  assert.equal(yabanciGunlukAnahtari("belge:7:2026-12-10:30", "nairobi"), "belge:7:2026-12-10:30:nairobi");
  assert.notEqual(yabanciGunlukAnahtari("kontrol:2026-11-24", "nairobi"), yabanciGunlukAnahtari("kontrol:2026-11-24", "kampala"));
});

test("(2) haftalık özetin 'sabah e-postası bildirdi' anahtarı: şubenin kendi özeti varsa şube ekli, yoksa firmaya giden e-postanınki", () => {
  assert.equal(haftalikHaberAnahtari("kontrol:2026-11-29", "nairobi", true), yabanciGunlukAnahtari("kontrol:2026-11-29", "nairobi"));
  assert.equal(haftalikHaberAnahtari("kontrol:2026-11-29", "nairobi", false), "kontrol:2026-11-29");
});

test("(3) hiçbir e-postaya girmeyen ödeme kalemi: şubesi Ödemeler'i kapalı yabancı kasa; not şubeyi ve para birimini söyler", () => {
  const kalemler = [
    { id: 1, sube: "nairobi" },
    { id: 2, sube: "tuzla" },
    { id: 3, sube: null },
    { id: 4, sube: "kampala" },
    { id: 5, sube: "nairobi" },
  ];
  const liste = epostasizKalemler(kalemler, [NAIROBI, KAMPALA], (k) => k.sube);
  assert.deepEqual(
    liste.map((x) => [x.sube.id, x.sayi]),
    [
      ["nairobi", 2],
      ["kampala", 1],
    ],
  );
  assert.equal(
    epostasizNotu(liste),
    "3 ödeme kalemi hiçbir e-postaya girmiyor: şubesi başka para birimiyle çalışıyor (Nairobi (KES), Kampala (UGX)), Ödemeler orada kapalı, Türk lirası özetine de katılmaz",
  );
  // Yabancı kasa yok ya da kalemi yok: not yok. Türk lirası kasa (Ödemeler açık) sayılmaz
  assert.deepEqual(epostasizKalemler(kalemler, [], (k) => k.sube), []);
  assert.deepEqual(epostasizKalemler([{ sube: "tuzla" }], [NAIROBI], (k) => k.sube), []);
  assert.deepEqual(epostasizKalemler(kalemler, [TUZLA], (k) => k.sube), []);
  assert.equal(epostasizNotu([]), null);
});

test("(3) Günlük işler: not adımın bilgi notudur, sonucu değiştirmez; yoksa adım bugünkü gibi", () => {
  const NOT = "1 ödeme kalemi hiçbir e-postaya girmiyor: şubesi başka para birimiyle çalışıyor (Nairobi (KES)), Ödemeler orada kapalı, Türk lirası özetine de katılmaz";
  const tamam = { code: "ok" };
  const adimlar = (digest: ReturnType<typeof digestStep>) => ({ sync: { code: "today" }, reminders: tamam, karaoke: tamam, menu: tamam, sales: tamam, digest });
  // Not yokken bugünkü sonuçlar (nesne aynı)
  assert.deepEqual(digestStep({ status: "sent" }), { code: "sent" });
  assert.deepEqual(digestStep({ status: "skipped", off: "norecipient" }), { code: "norecipient", error: "gönderilecek bir şey vardı ama etkin bildirim adresi yok" });
  // Notla: kod ve hata aynı, not eklenir
  assert.deepEqual(digestStep({ status: "sent", epostasiz: NOT }), { code: "sent", note: NOT });
  assert.deepEqual(digestStep({ status: "skipped", epostasiz: NOT }), { code: "skipped", note: NOT });
  assert.deepEqual(digestStep({ status: "error", error: "Resend yanıt vermedi", epostasiz: NOT }), { code: "error", error: "Resend yanıt vermedi", note: NOT });
  const ok = dailyOutcome(adimlar(digestStep({ status: "skipped", epostasiz: NOT })));
  assert.equal(ok.status, "ok");
  assert.match(ok.message ?? "", /hiçbir e-postaya girmiyor/);
  assert.equal(dailyOutcome(adimlar(digestStep({ status: "skipped" }))).message, null);
});
