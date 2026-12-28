// Ana şubenin (Tuzla) sitede planlanmış, tabana henüz işlenmemiş fiyatı, saf kurallar (src/lib/menu/ana-sube-plani.ts;
// docs/ASILPOS.md › Ana şubenin planı): fiyat, geçen an ve sıradaki an tek hesaptan; işareti oynatan karşılaştırma; kopyanın
// satır durumu (yazımın yanıtı, çekme, kapatma); bağ kalkınca panelde kalacak satırlar ve cümlesi. Veritabanında ve ucun
// kendisiyle: tests/ana-sube-plani-db.test.ts. Adlar ve tutarlar uydurmadır.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  anaCizgi,
  anaPlanDurumu,
  anaPlanSubesi,
  anaSatirlariKapat,
  boyTabani,
  canliAnaSatirlar,
  cekmeSatirlari,
  cizgiMetni,
  degisenAnaKalemler,
  kalanAnaPlan,
  tabanAt,
  urunTabani,
  yanitAnaSatirlari,
  yazilanAnaSatiriAcik,
  type PlanKalemi,
} from "../src/lib/menu/ana-sube-plani";
import { keptPlansText } from "../src/lib/site-menu/link-prices";
import type { SiteBranchPrice } from "../src/lib/site-menu/schema";

const ID = "mnu-0001";
/** 3 Ocak 2027, İstanbul saati ("10:00", "10:00:05") */
const T = (hm: string) => Date.parse(`2027-01-03T${hm.length === 5 ? `${hm}:00` : hm}+03:00`);
const iso = (hm: string) => new Date(T(hm)).toISOString();
/** Ana şubenin satırı (TL) */
const H = (hm: string, M: number | null, L = 0, o: Partial<SiteBranchPrice> = {}): SiteBranchPrice => ({ id: ID, branch: "tuzla", priceMinor: M === null ? null : M * 100, priceMinorL: L * 100, effectiveFrom: iso(hm), createdAt: iso("08:00"), ...o });
/** Şubenin kendi satırı (TL) */
const O = (hm: string, M: number | null, L = 0) => ({ priceMinor: M === null ? null : M * 100, priceMinorL: L * 100, effectiveFrom: iso(hm) });
const B = (M: number, L: number) => ({ priceMinor: M * 100, priceMinorL: L * 100 });
const canli = (...rows: SiteBranchPrice[]) => canliAnaSatirlar({ home: true, rows }, ID);
/** Çizgi okunur hâliyle: fiyat (TL), geçen an ve sıradaki anlar (saat) */
const bak = (taban: ReturnType<typeof B>, satirlar: SiteBranchPrice[], hm: string, kendi: ReturnType<typeof O>[] = []) => {
  const c = anaCizgi(taban, canli(...satirlar), kendi, T(hm));
  const saat = (t: number) => new Date(t + 3 * 3_600_000).toISOString().slice(11, 16);
  return [[c.fiyat.priceMinor / 100, c.fiyat.priceMinorL / 100], c.gecen === null ? null : saat(c.gecen), c.sonra.map(saat)];
};
const TABAN = B(200, 230);
const PLAN = H("10:00", 220, 250);

test("plan yazıldı, anı geldi, işlendi; site ulaşılamazken de an gelince yeni fiyat", () => {
  assert.deepEqual(bak(TABAN, [PLAN], "09:01"), [[200, 230], null, ["10:00"]]);
  assert.deepEqual(bak(TABAN, [PLAN], "09:59:59"), [[200, 230], null, ["10:00"]]);
  assert.deepEqual(bak(TABAN, [PLAN], "10:00"), [[220, 250], "10:00", []], "anın kendisinde");
  assert.deepEqual(bak(TABAN, [PLAN], "12:59"), [[220, 250], "10:00", []], "çekme saatlerce gelmese de");
  assert.deepEqual(bak(B(220, 250), [H("10:00", 220, 250, { appliedAt: iso("10:00:03") })], "10:01"), [[220, 250], null, []], "işlendi: taban zaten o fiyatta");
  assert.deepEqual(bak(TABAN, [], "10:01"), [[200, 230], null, []], "iptal edildi");
  assert.deepEqual(bak(TABAN, [H("12:00", 220, 250)], "10:01"), [[200, 230], null, ["12:00"]], "başka ana taşındı");
});

test("tuzak: işlenmiş satır sonra yazılan Hemen fiyatını örtmez; işlenmemiş ama anı geçmiş satır da kapatılınca örtmez", () => {
  const islenmis = H("10:00", 220, 250, { appliedAt: iso("10:00:03") });
  assert.deepEqual(bak(B(215, 250), [islenmis], "11:00"), [[215, 250], null, []]);
  assert.deepEqual(bak(B(240, 230), [PLAN], "10:03"), [[220, 250], "10:00", []], "kapatma olmasaydı satır örterdi");
  const kapali = anaSatirlariKapat([PLAN], ID, iso("10:02"))!;
  assert.deepEqual(bak(B(240, 230), kapali, "10:03"), [[240, 230], null, []]);
});

test("Hemen andan önce: o ana dek yazılan fiyat, anda plan; taban zaten planın fiyatındaysa an yok", () => {
  assert.deepEqual(bak(B(210, 230), [PLAN], "09:31"), [[210, 230], null, ["10:00"]]);
  assert.deepEqual(bak(B(210, 230), [PLAN], "10:01"), [[220, 250], "10:00", []]);
  assert.deepEqual(bak(B(220, 253), [PLAN], "10:01"), [[220, 250], "10:00", []], "toplu değişiklik +%10");
  assert.deepEqual(bak(B(220, 250), [PLAN], "09:41"), [[220, 250], null, []]);
  assert.deepEqual(bak(B(220, 250), [PLAN], "10:01"), [[220, 250], null, []]);
});

test("iki plan sırayla işlenir: ikincinin boş L'si ilkinkini tutar (yalnız son satır yetmez)", () => {
  const iki = [H("11:00", 240, 0), PLAN];
  assert.deepEqual(bak(TABAN, iki, "09:00"), [[200, 230], null, ["10:00", "11:00"]]);
  assert.deepEqual(bak(TABAN, iki, "10:05"), [[220, 250], "10:00", ["11:00"]]);
  assert.deepEqual(bak(TABAN, iki, "11:05"), [[240, 250], "11:00", []]);
});

test("yalnız L, yalnız M, tek boy", () => {
  assert.deepEqual(bak(TABAN, [H("10:00", 200, 250)], "10:01"), [[200, 250], "10:00", []]);
  assert.deepEqual(bak(TABAN, [H("10:00", 220, 0)], "10:01"), [[220, 230], "10:00", []]);
  assert.deepEqual(bak(B(90, 0), [H("10:00", 95, 0)], "10:01"), [[95, 0], "10:00", []]);
  assert.deepEqual(bak(B(90, 0), [H("10:00", 95, 120)], "10:01"), [[95, 0], "10:00", []], "panelde L'si olmayan kalemde satırın L'si yok sayılır");
});

test("kendi fiyatı olan şube: yalnız tabanı izlediği boyda etkilenir; sabitlenmişse an yok", () => {
  assert.deepEqual(bak(TABAN, [PLAN], "09:00", [O("08:00", 210, 0)]), [[210, 230], null, ["10:00"]]);
  assert.deepEqual(bak(TABAN, [PLAN], "10:01", [O("08:00", 210, 0)]), [[210, 250], "10:00", []]);
  assert.deepEqual(bak(TABAN, [H("10:00", 220, 0)], "09:00", [O("08:00", 210, 0)]), [[210, 230], null, []], "L 0 planı M'si kendi fiyatı olan şubeyi değiştirmez");
  assert.deepEqual(bak(TABAN, [PLAN], "10:01", [O("08:00", 200, 230)]), [[200, 230], null, []], "sabitlenmiş");
});

test("tabana dönen şube: dönüş plandan sonra, önce ve aynı anda", () => {
  assert.deepEqual(bak(TABAN, [PLAN], "10:01", [O("08:00", 210, 240), O("12:00", null)]), [[210, 240], null, []], "kendi fiyatı planın anını örter");
  assert.deepEqual(bak(TABAN, [PLAN], "12:01", [O("08:00", 210, 240), O("12:00", null)]), [[220, 250], null, []], "dönünce yeni taban (an kendi satırınındır)");
  assert.deepEqual(bak(TABAN, [PLAN], "09:05", [O("08:00", 210, 240), O("09:00", null)]), [[200, 230], null, ["10:00"]]);
  assert.deepEqual(bak(TABAN, [PLAN], "10:01", [O("08:00", 210, 240), O("10:00", 215, 0)]), [[215, 250], "10:00", []]);
});

test("canlı satır: bayrak kapalı ya da yoksa, işlenmiş, fiyatsız, okunamayan ve başka kalemin ya da şubenin satırı sayılmaz", () => {
  assert.equal(canli(PLAN).length, 1);
  assert.deepEqual(canliAnaSatirlar({ home: false, rows: [PLAN] }, ID), []);
  assert.deepEqual(canliAnaSatirlar({ rows: [PLAN] }, ID), [], "yayından önceki kopya: bayrak yok");
  assert.deepEqual(canliAnaSatirlar({ home: "true", rows: [PLAN] }, ID), []);
  assert.deepEqual(canli(H("10:00", 220, 250, { appliedAt: iso("10:01") }), H("11:00", null), H("12:00", 220, 0, { id: "mnu-0002" }), H("12:00", 220, 0, { branch: "marina" })), []);
  const bozuk = [{ ...PLAN, effectiveFrom: "yarın" }, { ...PLAN, priceMinor: "220" }, { ...PLAN, priceMinor: 0 }, null, 5] as unknown as SiteBranchPrice[];
  assert.deepEqual(canli(...bozuk), []);
  assert.deepEqual(canli(H("11:00", 240), PLAN).map((r) => r.t), [T("10:00"), T("11:00")], "eskiden yeniye");
});

test("tabanAt ve boyTabani: anı gelmeyen satır işlenmez; boy kendi sütunundan", () => {
  const rows = canli(PLAN, H("11:00", 240, 0));
  assert.deepEqual(tabanAt(TABAN, rows, T("09:59")), TABAN);
  assert.deepEqual(tabanAt(TABAN, rows, T("11:00")), B(240, 250));
  assert.equal(boyTabani(20_000, "M", rows, T("10:30")), 22_000);
  assert.equal(boyTabani(23_000, "L", rows, T("11:30")), 25_000);
  assert.equal(boyTabani(23_000, "L", canli(H("10:00", 220, 0)), T("11:30")), 23_000);
});

test("işareti oynatan karşılaştırma: anları aynı kalsa da o anda satılacak fiyat değiştiyse çizgi farklıdır", () => {
  const c = (rows: SiteBranchPrice[], hm: string, kendi: ReturnType<typeof O>[] = [], taban = TABAN) => cizgiMetni(taban, canli(...rows), kendi, T(hm));
  assert.notEqual(c([PLAN], "09:00"), c([], "09:00"));
  assert.notEqual(c([PLAN], "09:00"), c([H("10:00", 225, 250)], "09:00"), "aynı an, başka fiyat");
  assert.notEqual(c([PLAN], "10:01"), c([], "10:01"));
  assert.equal(c([PLAN], "09:00", [], B(220, 250)), c([], "09:00", [], B(220, 250)), "bir şeyi değiştirmeyen satır");
  const sabit = [O("08:00", 200, 230)];
  assert.equal(c([PLAN], "09:00", sabit), c([], "09:00", sabit), "sabitlenmiş şube");
  // Şubenin kendi fiyatı planın anını örter, 12:00'de biter: 12:00'deki fiyat değişti, an listesi aynı
  const donen = [O("08:00", 210, 240), O("12:00", null)];
  assert.deepEqual([anaCizgi(TABAN, canli(PLAN), donen, T("09:00")).sonra, anaCizgi(TABAN, [], donen, T("09:00")).sonra], [[], []]);
  assert.notEqual(c([PLAN], "09:00", donen), c([], "09:00", donen));
  // Site işledi: yeni tabanla eski ve yeni kopyanın çizgisi aynı (taban yazımı işareti zaten oynattı)
  assert.equal(c([PLAN], "10:01", [], B(220, 250)), c([H("10:00", 220, 250, { appliedAt: iso("10:00:03") })], "10:01", [], B(220, 250)));
});

test("menü ucunun okuması: fiyat, geçen an (saniye) ve sıradaki an kalemlerin tamamından; ana satırı olmayan kalem atlanır", () => {
  const urun = (id: number, size: "M" | "L" | "Tek", slot: "M" | "L", price: number, site = ID) => ({ id, name: "Latte", size, siteMenuId: site, siteMenuSlot: slot, price });
  const latte: PlanKalemi = { id: 7, site: ID, rows: [PLAN], urunler: [urun(1, "M", "M", 200), urun(2, "L", "L", 230)], kendi: [] };
  const kek: PlanKalemi = { id: 9, site: "mnu-0002", rows: [H("11:00", 95, 0, { id: "mnu-0002" })], urunler: [urun(3, "Tek", "M", 90, "mnu-0002")], kendi: [] };
  const once = anaPlanDurumu([latte, kek], T("09:00"));
  assert.deepEqual([once.p, once.sonraki, once.ev.size], [0, T("10:00"), 0]);
  const arada = anaPlanDurumu([latte, kek], T("10:30"));
  assert.deepEqual([arada.p, arada.sonraki, [...arada.ev]], [T("10:00") / 1000, T("11:00"), [["7", B(220, 250)]]]);
  const sonra = anaPlanDurumu([latte, kek], T("11:30"));
  assert.deepEqual([sonra.p, sonra.sonraki, [...sonra.ev.keys()]], [T("11:00") / 1000, null, ["7", "9"]]);
  // Bağlı kalemin M satırı panelde yoksa kasanın listesine girmez: anı da sayılmaz
  assert.deepEqual(anaPlanDurumu([{ ...latte, urunler: [urun(2, "L", "L", 230)] }, { ...kek, urunler: null }], T("12:00")), { p: 0, sonraki: null, ev: new Map() });
  assert.equal(urunTabani([]), null);
});

test("hangi şube: menüsü yalnız panelden gelen, Türk lirasıyla satan kafe", () => {
  assert.equal(anaPlanSubesi({ kaynak: "panel", businessType: null, currency: null }), true, "bugünkü şubeler");
  assert.equal(anaPlanSubesi({ kaynak: "panel", businessType: "kafe", currency: "TRY" }), true);
  for (const kaynak of ["karma", "site", null, "bozuk"]) assert.equal(anaPlanSubesi({ kaynak, businessType: "kafe", currency: "TRY" }), false, String(kaynak));
  assert.equal(anaPlanSubesi({ kaynak: "panel", businessType: "perakende", currency: "TRY" }), false);
  assert.equal(anaPlanSubesi({ kaynak: "panel", businessType: "kafe", currency: "KES" }), false);
});

test("yazımın yanıtı satırın kopyadaki durumunu değiştirmez; az önce yazılan satır işlenmemiş saklanır", () => {
  const damga = iso("10:00:03");
  const islenmis = { ...PLAN, appliedAt: damga };
  const yeni = H("11:00", 240, 0);
  // İkinci planın yanıtı ilk satırı işlendi diye getirir: panelin tabanı eski, satır canlı kalır
  assert.deepEqual(yanitAnaSatirlari([PLAN], [islenmis, yeni]), [PLAN, yeni]);
  // Kopyada işlenmiş satır yanıtta damgasız gelse de işlenmiş kalır
  assert.deepEqual(yanitAnaSatirlari([islenmis], [PLAN, yeni]), [islenmis, yeni]);
  assert.deepEqual(yanitAnaSatirlari([], [islenmis]), [islenmis], "kopyada olmayan satır yanıttaki hâliyle");
  // Yazılan satır: yanıt işlendi dese de açık; öbür satır, öbür şube ve okunamayan yanıt olduğu gibi
  assert.deepEqual(yazilanAnaSatiriAcik([islenmis, { ...yeni, appliedAt: damga }], "tuzla", "2027-01-03T10:00:00+03:00"), [PLAN, { ...yeni, appliedAt: damga }]);
  assert.ok(!("appliedAt" in yazilanAnaSatiriAcik([islenmis], "tuzla", iso("10:00"))![0]), "alan hiç yok");
  const marina = { ...islenmis, branch: "marina" };
  assert.deepEqual(yazilanAnaSatiriAcik([marina], "marina", iso("10:00")), [marina]);
  assert.equal(yazilanAnaSatiriAcik(null, "tuzla", iso("10:00")), null);
});

test("çekme: site 'işlendi' dese de listedeki taban satırdan önceyse satır işlenmemiş saklanır; damganın sırasına bakılmaz", () => {
  const kalem = (updatedAt: string, taban = TABAN) => [{ id: ID, updatedAt, ...taban }];
  const islenmis = { ...PLAN, appliedAt: iso("10:00:03") };
  const marina = { ...PLAN, branch: "marina" };
  // Kalem satırdan önce okunmuş: taban eski
  assert.deepEqual(cekmeSatirlari([marina, islenmis], kalem(iso("09:00")), new Set(), []), [marina, PLAN]);
  // Kalem satırın anından beri yazılmış: taban yeni. Damga kalemin zamanından önce, aynı ya da sonra olabilir; fiyat o arada yeniden yazılmış da olabilir
  for (const an of ["10:00", "10:00:02", "10:00:03", "10:00:04", "10:30"]) {
    for (const taban of [B(220, 250), B(210, 250)]) assert.deepEqual(cekmeSatirlari([marina, islenmis], kalem(iso(an), taban), new Set(), []), [marina, islenmis], an);
  }
  // Site kalemin zamanına dokunmamış: taban satırı içeriyorsa sitenin damgası kalır
  assert.deepEqual(cekmeSatirlari([islenmis], kalem(iso("09:00"), B(220, 250)), new Set(), []), [islenmis]);
  assert.deepEqual(cekmeSatirlari([islenmis], kalem(iso("09:00"), B(220, 0)), new Set(), []), [islenmis], "tek boy: L sayılmaz");
  // Geçmişe yazılan satır (an 5 dakikaya kadar geride): kalemin zamanı satırın yazıldığı anla karşılaştırılır
  const gecmise = H("10:00", 220, 250, { createdAt: iso("10:04"), appliedAt: iso("10:04") });
  assert.deepEqual(cekmeSatirlari([gecmise], kalem(iso("10:02")), new Set(), [])[0].appliedAt, undefined);
  // İki satır birlikte: 210 sonra 200 işlenmiş, taban 200 → ikisi de kapalı kalır (yalnız 210 açılsaydı kasa 210 satardı)
  const iki = [H("10:00", 210, 0, { appliedAt: iso("10:00:03") }), H("11:00", 200, 0, { appliedAt: iso("11:00:03") })];
  assert.deepEqual(cekmeSatirlari(iki, kalem(iso("09:00")), new Set(), []), iki);
  assert.deepEqual(cekmeSatirlari(iki, kalem(iso("09:00"), B(190, 230)), new Set(), []).map((r) => r.appliedAt), [undefined, undefined]);
  // Taban ilk satırı içeriyor, ikincisini değil: yalnız ikincisi açılır
  assert.deepEqual(cekmeSatirlari(iki, kalem(iso("10:00:03"), B(210, 230)), new Set(), []).map((r) => r.appliedAt ?? null), [iso("10:00:03"), null]);
  assert.deepEqual(cekmeSatirlari([islenmis], [], new Set(), []), [islenmis], "kalem listede yok");
  // Panelin yazımından önce okunmuş kalem: ana şubenin satırı kopyadaki hâliyle, öbür şubeninki listeden
  assert.deepEqual(cekmeSatirlari([marina, PLAN], kalem(iso("09:00")), new Set([ID]), [islenmis, { ...marina, priceMinor: 1 }]), [marina, islenmis]);
  assert.deepEqual(cekmeSatirlari([PLAN, H("11:00", 95, 0, { id: "mnu-0002" })], kalem(iso("09:00")), new Set([ID]), []), [H("11:00", 95, 0, { id: "mnu-0002" })]);
});

test("kapatma: yalnız o kalemin anı gelmiş açık satırları; değişen yoksa yazım gerekmez", () => {
  const ileri = H("11:00", 240);
  const oteki = H("09:00", 95, 0, { id: "mnu-0002" });
  const marina = { ...PLAN, branch: "marina" };
  assert.deepEqual(anaSatirlariKapat([oteki, PLAN, marina, ileri], ID, iso("10:00")), [oteki, { ...PLAN, appliedAt: iso("10:00") }, marina, ileri], "anın kendisi dahil");
  assert.equal(anaSatirlariKapat([oteki, PLAN, ileri], ID, new Date(T("10:00") - 1).toISOString()), null, "bir an önce: kapanmaz");
  assert.equal(anaSatirlariKapat([{ ...PLAN, appliedAt: iso("10:00:03") }], ID, iso("10:05")), null);
  assert.equal(anaSatirlariKapat([PLAN], ID, "okunamayan"), null);
});

test("bağ kalkınca kalan plan: anı gelmemiş satırlar; L'si boş satır önceki planın L'sini taşır (panelin satırı tabanı örter)", () => {
  const rows = [H("11:00", 240, 0), PLAN, H("09:00", 205, 235), H("12:00", 260, 270, { appliedAt: iso("12:00") }), H("13:00", null), { ...PLAN, branch: "marina" }];
  assert.deepEqual(kalanAnaPlan(rows, T("09:30")).map((r) => [r.effectiveFrom, r.priceMinor, r.priceMinorL]), [
    [iso("10:00"), 22_000, 25_000],
    [iso("11:00"), 24_000, 25_000],
  ]);
  assert.deepEqual(kalanAnaPlan(rows, T("10:00")).map((r) => [r.priceMinor, r.priceMinorL]), [[24_000, 0]], "anı gelmiş plan tabandadır: L tabanı izler");
  assert.deepEqual(kalanAnaPlan(rows, T("11:00")), []);
});

test("hangi kalemin planı değişti: yalnız canlı satırı farklı olan; işlenmiş, boş ve öbür şubenin satırı saymaz", () => {
  const kopya = (rows: SiteBranchPrice[], home: boolean | null = true) => ({ rows, ...(home === null ? {} : { home }) });
  const kek = H("11:00", 95, 0, { id: "mnu-0002" });
  const islenmis = { ...PLAN, appliedAt: iso("10:00:03") };
  assert.deepEqual(degisenAnaKalemler(kopya([]), kopya([])), []);
  assert.deepEqual(degisenAnaKalemler(kopya([PLAN, kek]), kopya([kek, PLAN])), [], "sıra değişti");
  assert.deepEqual(degisenAnaKalemler(kopya([PLAN]), kopya([{ ...PLAN, createdAt: iso("09:30") }])), [], "fiyat ve an aynı");
  assert.deepEqual(degisenAnaKalemler(kopya([kek]), kopya([PLAN, kek])), [ID], "eklendi");
  assert.deepEqual(degisenAnaKalemler(kopya([PLAN, kek]), kopya([PLAN])), ["mnu-0002"], "iptal");
  assert.deepEqual(degisenAnaKalemler(kopya([PLAN]), kopya([H("10:00", 220, 255)])), [ID], "yalnız L");
  assert.deepEqual(degisenAnaKalemler(kopya([PLAN]), kopya([islenmis])), [ID], "işlendi");
  assert.deepEqual(degisenAnaKalemler(kopya([islenmis]), kopya([])), [], "işlenmiş satırın kalkması");
  assert.deepEqual(degisenAnaKalemler(kopya([]), kopya([{ ...PLAN, branch: "marina" }, H("10:00", null)])), []);
  // Bayrağın kendisi: ilk çekme ve geri alınmış site
  assert.deepEqual(degisenAnaKalemler(kopya([PLAN], null), kopya([PLAN])), [ID]);
  assert.deepEqual(degisenAnaKalemler(kopya([PLAN, islenmis]), kopya([PLAN, islenmis], false)), [ID]);
  assert.deepEqual(degisenAnaKalemler(kopya([PLAN], false), kopya([PLAN], null)), []);
});

test("bağ kalkınca söylenen cümle: Türkçe ve İngilizce, bir ve iki plan", () => {
  const duz = (x: string | null) => (x ?? "").replaceAll("\u00a0", " ");
  const bir = [{ branchName: "Tuzla", effectiveFrom: iso("10:00"), priceMinor: 22_000, priceMinorL: 25_000 }];
  const iki = [{ branchName: "Tuzla", effectiveFrom: iso("11:00"), priceMinor: 24_000, priceMinorL: 0 }, ...bir];
  assert.equal(keptPlansText([]), null);
  assert.equal(keptPlansText([], "en"), null);
  assert.equal(duz(keptPlansText(bir)), "Sitede planlanmış 1 ileri tarihli şube fiyatı panelde kalır ve günü gelince uygulanır (Tuzla: 3 Ocak 10:00 M 220 ₺, L 250 ₺); istemezseniz Fiyatlar › Şube fiyatı'ndan iptal edin.");
  assert.equal(duz(keptPlansText(iki)), "Sitede planlanmış 2 ileri tarihli şube fiyatı panelde kalır ve günü gelince uygulanır (Tuzla: 3 Ocak 10:00 M 220 ₺, L 250 ₺; Tuzla: 3 Ocak 11:00 240 ₺); istemezseniz Fiyatlar › Şube fiyatı'ndan iptal edin.");
  const en1 = duz(keptPlansText(bir, "en"));
  const en2 = duz(keptPlansText(iki, "en"));
  assert.match(en1, /^1 future branch price planned on the site stays in the panel and applies on its date \(Tuzla: .*10:00.*220.*250.*\); if you do not want it, cancel it under Prices › Branch price\.$/);
  assert.match(en2, /^2 future branch prices planned on the site stay in the panel and apply on their dates \(Tuzla: .*10:00.*; Tuzla: .*11:00.*\); if you do not want them, cancel them under Prices › Branch price\.$/);
  // Şubenin "tabana dön" planı (iki boylu ve tek boya yazılan)
  const donus = [{ branchName: "Marina", effectiveFrom: iso("10:00"), priceMinor: null, priceMinorL: 0 }];
  const donusL = [{ ...donus[0], slot: "L" as const }];
  assert.match(duz(keptPlansText(donus)), /\(Marina: 3 Ocak 10:00 taban fiyata dönüş\)/);
  assert.match(duz(keptPlansText(donusL)), /\(Marina: 3 Ocak 10:00 L taban fiyata dönüş\)/);
  const en3 = duz(keptPlansText(donus, "en"));
  const en4 = duz(keptPlansText(donusL, "en"));
  assert.match(en3, /10:00 back to the base price\)/);
  assert.match(en4, /10:00 L back to the base price\)/);
  assert.doesNotMatch(en1 + en2 + en3 + en4, /Ocak|taban|[ğşıİ]/, "İngilizcede Türkçe kalmaz");
});

test("iki ekranın onay penceresi ve sonuç iletisi isteğin dilinde, İşlem geçmişi Türkçe", () => {
  const oku = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  assert.match(oku("src/app/panel/urunler/[id]/page.tsx"), /keptPlansText\(\(await sitePlansKeptOnUnlink\(.*\)\)\.get\(product\.id\) \?\? \[\], await istekDili\(\)\)/);
  assert.match(oku("src/app/panel/urunler/site/page.tsx"), /const dil = await istekDili\(\);[\s\S]{0,200}keptPlansText\(plans, dil\)/);
  const kaldir = oku("src/server/site-menu/link.ts");
  assert.match(kaldir, /const not = keptPlansText\(kept\);/);
  assert.match(kaldir, /return \{ plansKept: keptPlansText\(kept, await istekDili\(\)\) \};/);
});
