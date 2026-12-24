// Asistanın önerisi (Asistan 2, AS1-7; docs/ASISTAN-ISLEMLER.md § 1.20, docs/planlar/asistan-2.md § 4.8), saf: içgörünün
// taslağı (fiyat motorun önerdiği, yalnız ürün fiyatı kartına; zayi içgörüsüne öneri yok), fiyat verilmeyen okumada
// içgörülerin bayt bayt aynı kalması, günde en çok 3 öneri, kapatılan, kartında vazgeçilen, kartı onaylanan ya da
// gösterildikten sonra ürünün fiyatı (hangi yoldan olursa olsun) değişen önerinin 7 gün gelmemesi, sohbete düşen mesajlar ve geçmiş satırı ("[Onay kartı:" ile başlar: netleştirmenin kapsam sorusu öneri
// kartından sonra da gelir). Kaynak taraması: öneri yolu hiçbir yazma eylemini ve modeli çağırmaz, ses
// kanalına araç eklenmez, düğmeler 44 px. Veritabanı yok; uçtan uca tests/asistan-oneri-db.test.ts.
// Çalıştırma: npx tsx --test tests/asistan-oneri.test.ts

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { OP_META } from "../src/lib/assistant/op-contract";
import { OP_INPUTS } from "../src/lib/assistant/op-specs";
import {
  fiyatDegisimi,
  isOneriIslemi,
  ONERI_BASLIGI,
  ONERI_FIYAT_DEGISTI,
  ONERI_ISLEMLERI,
  ONERI_SINIR_DOLDU,
  ONERI_SINIRI,
  ONERI_SUSTURULDU,
  ONERI_UYGULANDI,
  oneriAcilisi,
  oneriKimligi,
  oneriMesajlari,
  oneriSecimi,
  onerisiz,
  susturmaNedeni,
  susturuldu,
  type OneriKaydi,
} from "../src/lib/assistant/oneri";
import { monthAmbiguity, PAY_CHANGE, PAY_WORDS, SETTING_CHANGE, settingScopeQuestion } from "../src/lib/assistant/ambiguity";
import { cardHistoryLine, ONERI_HISTORY_TAIL, type OpCard } from "../src/lib/assistant/ops";
import { historyForRequest, replyText, type ChatMessage } from "../src/lib/assistant/protocol";
import {
  fiyatOnerisi,
  icgoruBirlestir,
  maliyetOraniIcgorusu,
  marjDusenIcgorusu,
  subeIcgoruleri,
  urunEtkisiOf,
  type Icgoru,
  type IcgoruOnerisi,
  type SubeGirdisi,
  type UrunEtkisi,
} from "../src/lib/calc/icgoruler";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const ROOT = join(import.meta.dirname, "..");
const read = turkceKaynak;
const nb = (v: string) => v.replace(/\u00a0/g, " ");

const TUZLA = { id: "tuzla", name: "Tuzla" };

/** price-impact.ts ProductImpact'in içgörüye giden alanları */
const etki = (o: Partial<Parameters<typeof urunEtkisiOf>[0]> = {}): Parameters<typeof urunEtkisiOf>[0] => ({
  key: "Latte|Medium",
  name: "Latte",
  size: "M",
  ratioBefore: 0.24,
  ratioAfter: 0.31,
  marginBefore: 0.76,
  marginAfter: 0.69,
  statusBefore: "İyi",
  statusAfter: "Dikkat",
  price: 85,
  suggestedPrice: 95,
  basis: "target",
  needsPrice: true,
  ...o,
});

const urun = (o: Partial<UrunEtkisi> = {}, f: Partial<NonNullable<UrunEtkisi["fiyat"]>> | null = {}): UrunEtkisi => ({
  ad: "Latte Medium",
  oncekiOran: 0.24,
  sonrakiOran: 0.31,
  oncekiMarj: 0.76,
  sonrakiMarj: 0.69,
  oncekiDurum: "İyi",
  sonrakiDurum: "Dikkat",
  kapali: false,
  ...(f === null ? {} : { fiyat: { urun: "Latte", boy: "M", fiyat: 85, onerilen: 95, dayanak: "target", gerekli: true, ...f } }),
  ...o,
});

const oneri = (urunAdi: string, boy: "M" | "L" | "Tek" = "M", yeniFiyat = 95): IcgoruOnerisi => ({
  islem: "urun_fiyati_degistir",
  girdi: { urun: urunAdi, boy, yeniFiyat },
  metin: `${urunAdi} fiyatı 85 ₺ → ${yeniFiyat} ₺`,
  neden: "Önerilen fiyat hedef maliyet oranını tutturan fiyattır (ürün kartındaki önerilen fiyat).",
});

const icgoru = (id: string, o?: IcgoruOnerisi): Icgoru => ({
  id,
  tur: "maliyet-orani",
  sube: TUZLA,
  onem: "orta",
  ton: "kotu",
  siddet: 1,
  baslik: id,
  konu: id,
  rakam: "",
  neden: "",
  href: "/panel/urunler",
  bak: "Ürünler",
  ...(o ? { oneri: o } : {}),
});

const GUN = "2026-12-21";
const NOW = new Date("2026-12-21T09:00:00Z");
const gunOnce = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const kayit = (o: IcgoruOnerisi, r: Partial<OneriKaydi> = {}): OneriKaydi => ({
  ...oneriKimligi(o),
  gun: GUN,
  gosterildi: gunOnce(0.2),
  kapatildi: null,
  acildi: null,
  kartDurumu: null,
  ...r,
});

// ---------------------------------------------------------------- içgörünün taslağı

test("urunEtkisiOf: fiyat yalnız istenince alınır; istenmeyince (ve eski girdide) alan yok, çıktı bayt bayt aynı", () => {
  const eski = { key: "Latte|Medium", ratioBefore: 0.24, ratioAfter: 0.31, marginBefore: 0.76, marginAfter: 0.69, statusBefore: "İyi" as const, statusAfter: "Dikkat" as const };
  // Tuzla ve Marina'nın bugünkü çıktısı: fiyat alanları gelse de fiyat istenmeyen okumada aynı JSON
  assert.equal(JSON.stringify(urunEtkisiOf(etki())), JSON.stringify(urunEtkisiOf(eski)));
  assert.equal("fiyat" in urunEtkisiOf(etki()), false);
  assert.deepEqual(urunEtkisiOf(etki(), true).fiyat, { urun: "Latte", boy: "M", fiyat: 85, onerilen: 95, dayanak: "target", gerekli: true });
  assert.equal(urunEtkisiOf(etki({ basis: "keep" }), true).fiyat?.dayanak, "keep");
  // Bilinmeyen boy, eksik fiyat: fiyat yok (öneri çıkmaz)
  assert.equal(urunEtkisiOf(etki({ size: "XL" }), true).fiyat, undefined);
  assert.equal(urunEtkisiOf(etki({ price: undefined }), true).fiyat, undefined);
  assert.equal(urunEtkisiOf(eski, true).fiyat, undefined);
});

test("fiyatOnerisi: motorun önerdiği fiyatla ürün fiyatı kartının taslağı; böyle kalsın, gerekmeyen ya da zaten yüksek fiyatta yok", () => {
  const o = fiyatOnerisi(urun(), ANA_PARA_BICIMI);
  assert.ok(o);
  assert.equal(o.islem, "urun_fiyati_degistir");
  assert.deepEqual(o.girdi, { urun: "Latte", boy: "M", yeniFiyat: 95 });
  assert.equal(nb(o.metin), "Latte Medium fiyatı 85 ₺ → 95 ₺");
  assert.match(o.neden, /hedef maliyet oranını/);
  assert.match(fiyatOnerisi(urun({}, { dayanak: "keep" }), ANA_PARA_BICIMI)!.neden, /zammı fiyata yansıtır/);
  // Taslak sözleşmenin kendi şemasından geçer (kart açılırken yeniden ayrıştırılır)
  assert.ok(OP_INPUTS.urun_fiyati_degistir.safeParse(o.girdi).success);
  assert.equal(fiyatOnerisi(urun({}, null), ANA_PARA_BICIMI), null, "fiyat bilgisi yok");
  assert.equal(fiyatOnerisi(urun({ kapali: true }), ANA_PARA_BICIMI), null, "böyle kalsın");
  assert.equal(fiyatOnerisi(urun({}, { gerekli: false }), ANA_PARA_BICIMI), null, "maliyet oranı hedefte");
  assert.equal(fiyatOnerisi(urun({}, { onerilen: 85 }), ANA_PARA_BICIMI), null, "fiyat zaten önerilen");
  assert.equal(fiyatOnerisi(urun({}, { onerilen: 80 }), ANA_PARA_BICIMI), null, "fiyat önerilenin üstünde");
});

test("maliyet ve marj içgörüsü: para verilirse listenin sırasıyla ilk uygun ürünün önerisi; öteki alanlar önerisizle aynı", () => {
  const g = { sube: TUZLA, onek: false };
  // En çok artan önce: B (9 puan) böyle kalsın denmiş değil ama fiyatı gerekmiyor; A (7 puan) önerilir
  const list = [urun({ ad: "A M", sonrakiOran: 0.31 }, { urun: "A" }), urun({ ad: "B M", sonrakiOran: 0.33 }, { urun: "B", gerekli: false })];
  const ile = maliyetOraniIcgorusu(g, list, ANA_PARA_BICIMI)!;
  assert.equal(ile.oneri?.girdi.urun, "A");
  assert.deepEqual(onerisiz(ile), maliyetOraniIcgorusu(g, list), "metin, sıra ve önem aynı");
  assert.equal(JSON.stringify(maliyetOraniIcgorusu(g, list)), JSON.stringify(maliyetOraniIcgorusu(g, list.map((u) => urun({ ...u }, null)))));
  // Hiçbir ürün uygun değilse alan yok
  assert.equal("oneri" in maliyetOraniIcgorusu(g, [urun({}, { gerekli: false })], ANA_PARA_BICIMI)!, false);
  const marj = marjDusenIcgorusu(g, [urun({ ad: "Mocha L", sonrakiMarj: 0.6 }, { urun: "Mocha", boy: "L", fiyat: 110, onerilen: 125 })], ANA_PARA_BICIMI)!;
  assert.deepEqual(marj.oneri?.girdi, { urun: "Mocha", boy: "L", yeniFiyat: 125 });
  assert.deepEqual(onerisiz(marj), marjDusenIcgorusu(g, [urun({ ad: "Mocha L", sonrakiMarj: 0.6 }, null)]));
});

test("şubenin içgörüleri: öneri yalnız ürün maliyeti ve marjda; zayi (fire) içgörüsü bilgi olarak kalır, önerisiz", () => {
  const g: SubeGirdisi = {
    sube: { ...TUZLA, openedOn: null },
    today: GUN,
    rows: [],
    switchDays: {},
    model: { ay: "2026-12", netCiro: 100_000, zayiMaliyeti: 9_000, personelOrani: null, urunler: [urun()] },
  };
  const list = subeIcgoruleri(g, false, ANA_PARA_BICIMI);
  const turler = new Set(list.filter((x) => x.oneri).map((x) => x.tur));
  assert.deepEqual([...turler].sort(), ["maliyet-orani", "marj-dusen"]);
  const fire = list.find((x) => x.tur === "fire");
  assert.ok(fire, "zayi içgörüsü çıkar");
  assert.equal("oneri" in fire, false);
  for (const x of list) if (x.oneri) assert.ok(isOneriIslemi(x.oneri.islem));
});

test("birleştirme: aynı öneriyi taşıyan ortak içgörü tek olur (öneriyle); taslak farklıysa her şubenin kendisi kalır", () => {
  const model = (u: UrunEtkisi[]) => ({ ay: "2026-12", netCiro: null, zayiMaliyeti: 0, personelOrani: null, urunler: u });
  const g = (id: string, u: UrunEtkisi[]): SubeGirdisi => ({ sube: { id, name: id, openedOn: null }, today: GUN, rows: [], switchDays: {}, model: model(u) });
  const ayni = icgoruBirlestir([subeIcgoruleri(g("tuzla", [urun()]), true, ANA_PARA_BICIMI), subeIcgoruleri(g("marina", [urun()]), true, ANA_PARA_BICIMI)]);
  const ortak = ayni.filter((x) => x.tur === "maliyet-orani");
  assert.equal(ortak.length, 1);
  assert.equal(ortak[0].sube, null);
  assert.equal(ortak[0].oneri?.girdi.yeniFiyat, 95);
  const farkli = icgoruBirlestir([subeIcgoruleri(g("tuzla", [urun()]), true, ANA_PARA_BICIMI), subeIcgoruleri(g("marina", [urun({}, { onerilen: 100 })]), true, ANA_PARA_BICIMI)]);
  assert.equal(farkli.filter((x) => x.tur === "maliyet-orani").length, 2);
});

// ---------------------------------------------------------------- sözleşme

test("öneri yalnız sözleşmesi olan işleme bağlanır: liste sözleşmelerde ve şemada var; başka ad öneri sayılmaz", () => {
  for (const name of ONERI_ISLEMLERI) {
    assert.ok(OP_META[name], `${name}: sözleşme yok`);
    assert.ok(OP_INPUTS[name], `${name}: girdi şeması yok`);
  }
  assert.equal(isOneriIslemi("urun_fiyati_degistir"), true);
  assert.equal(isOneriIslemi("zayi_ikram_ekle"), false);
  assert.equal(isOneriIslemi("bilinmeyen"), false);
  assert.equal(isOneriIslemi(undefined), false);
  assert.deepEqual(ONERI_SINIRI, { gunluk: 3, susturGun: 7 });
});

test("önerinin kimliği: işlem, ürünün katlanmış adı ve boyu; tutar kimliğe girmez", () => {
  assert.deepEqual(oneriKimligi(oneri("Latte", "M", 95)), oneriKimligi(oneri("  LATTE ", "M", 120)));
  assert.deepEqual(oneriKimligi(oneri("Işıklı Çay")), oneriKimligi(oneri("ışıklı çay")));
  assert.notDeepEqual(oneriKimligi(oneri("Latte", "M")), oneriKimligi(oneri("Latte", "L")));
});

// ---------------------------------------------------------------- sınır ve susturma

test("günde en çok 3 öneri: dördüncü ve sonrası önerisiz; önerisiz içgörüler dokunulmadan kalır", () => {
  const items = [icgoru("a", oneri("A")), icgoru("bos"), icgoru("b", oneri("B")), icgoru("c", oneri("C")), icgoru("d", oneri("D")), icgoru("e", oneri("E"))];
  const r = oneriSecimi(items, [], GUN, NOW);
  assert.deepEqual(
    r.items.map((x) => x.oneri?.girdi.urun ?? null),
    ["A", null, "B", "C", null, null],
  );
  assert.equal(r.yeni.length, 3);
  assert.equal(r.items[1], items[1], "önerisiz içgörü aynı nesne");
  // Öneri kaldırılınca öteki alanlar aynı
  assert.deepEqual(r.items[4], onerisiz(items[4]));
  assert.equal("oneri" in r.items[4], false);
});

test("bugün gösterilen öneri yine görünür, yeniden sayılmaz; sınır dolmuşsa yeni öneri gelmez", () => {
  const bugun = [kayit(oneri("A")), kayit(oneri("B"))];
  const r = oneriSecimi([icgoru("a", oneri("A")), icgoru("c", oneri("C")), icgoru("d", oneri("D"))], bugun, GUN, NOW);
  assert.deepEqual(r.items.map((x) => x.oneri?.girdi.urun ?? null), ["A", "C", null]);
  assert.deepEqual(r.yeni, [oneriKimligi(oneri("C"))]);
  const dolu = [kayit(oneri("A")), kayit(oneri("B")), kayit(oneri("C"))];
  const r2 = oneriSecimi([icgoru("d", oneri("D")), icgoru("b", oneri("B", "M", 110))], dolu, GUN, NOW);
  assert.deepEqual(r2.items.map((x) => x.oneri?.girdi.urun ?? null), [null, "B"], "tutarı değişen B bugünkü öneri sayılır");
  assert.deepEqual(r2.yeni, []);
  // Dünün kaydı bugünün sınırına girmez
  const dun = ["A", "B", "C"].map((u) => kayit(oneri(u), { gun: "2026-12-20" }));
  assert.equal(oneriSecimi([icgoru("d", oneri("D"))], dun, GUN, NOW).yeni.length, 1);
});

test("aynı öneri iki içgörüde (maliyet ve marj aynı ürün): yalnız ilki taşır", () => {
  const r = oneriSecimi([icgoru("m", oneri("Latte")), { ...icgoru("j", oneri("latte")), tur: "marj-dusen" }], [], GUN, NOW);
  assert.equal(r.items[0].oneri?.girdi.urun, "Latte");
  assert.equal(r.items[1].oneri, undefined);
  assert.equal(r.yeni.length, 1);
});

test("kapatılan öneri 7 gün gelmez; 7 günden eskisi susturmaz", () => {
  const o = oneri("Latte");
  assert.equal(susturuldu([kayit(o, { gun: "2026-12-18", kapatildi: gunOnce(3) })], oneriKimligi(o), NOW), true);
  assert.equal(susturuldu([kayit(o, { gun: "2026-12-14", kapatildi: gunOnce(7.01) })], oneriKimligi(o), NOW), false);
  assert.equal(susturuldu([kayit(oneri("Mocha"), { kapatildi: gunOnce(1) })], oneriKimligi(o), NOW), false, "başka öneri");
  const r = oneriSecimi([icgoru("a", o)], [kayit(o, { gun: "2026-12-18", kapatildi: gunOnce(3) })], GUN, NOW);
  assert.equal(r.items[0].oneri, undefined);
  assert.deepEqual(r.yeni, []);
});

test("kartında Vazgeç'e basılan öneri de 7 gün gelmez; süresi dolan, bekleyen ya da yazılamayan kart susturmaz", () => {
  const o = oneri("Latte");
  const k = oneriKimligi(o);
  assert.equal(susturuldu([kayit(o, { acildi: gunOnce(2), kartDurumu: "cancelled" })], k, NOW), true);
  assert.equal(susturmaNedeni([kayit(o, { acildi: gunOnce(2), kartDurumu: "cancelled" })], k, NOW), "kapatildi");
  assert.equal(susturuldu([kayit(o, { acildi: gunOnce(8), kartDurumu: "cancelled" })], k, NOW), false);
  assert.equal(susturuldu([kayit(o, { acildi: gunOnce(1), kartDurumu: "expired" })], k, NOW), false);
  assert.equal(susturuldu([kayit(o, { acildi: gunOnce(1), kartDurumu: "failed" })], k, NOW), false);
  assert.equal(susturuldu([kayit(o, { acildi: gunOnce(1), kartDurumu: "pending" })], k, NOW), false);
});

test("kartı onaylanan öneri de 7 gün gelmez (zammın payı yeni fiyattan yeniden kurulur, öneri yukarı kayıp geri gelirdi)", () => {
  const o = oneri("Latte");
  const k = oneriKimligi(o);
  for (const durum of ["running", "done", "unknown", "undoing", "undone"] as const) {
    assert.equal(susturmaNedeni([kayit(o, { acildi: gunOnce(1), kartDurumu: durum })], k, NOW), "uygulandi", durum);
  }
  assert.equal(susturuldu([kayit(o, { acildi: gunOnce(7.01), kartDurumu: "done" })], k, NOW), false, "7 günden eskisi");
  assert.equal(susturuldu([kayit(oneri("Mocha"), { acildi: gunOnce(1), kartDurumu: "done" })], k, NOW), false, "başka öneri");
  // Aynı ürünün yeni tutarlı önerisi de gelmez (kimlik tutarsız)
  const yukari = { ...o, girdi: { ...o.girdi, yeniFiyat: o.girdi.yeniFiyat + 5 } };
  const r = oneriSecimi([icgoru("a", yukari)], [kayit(o, { acildi: gunOnce(0.1), kartDurumu: "done" })], GUN, NOW);
  assert.equal(r.items[0].oneri, undefined);
  assert.deepEqual(r.yeni, []);
  // Kapatma ile onay birlikteyse kapatma sayılır
  assert.equal(susturmaNedeni([kayit(o, { acildi: gunOnce(2), kartDurumu: "done" }), kayit(o, { gun: "2026-12-20", kapatildi: gunOnce(1) })], k, NOW), "kapatildi");
  assert.equal(oneriAcilisi([kayit(o, { acildi: gunOnce(1), kartDurumu: "done" })], k, GUN, NOW), ONERI_UYGULANDI);
  assert.match(ONERI_UYGULANDI, /7 gün/);
});

test("gösterildikten sonra ürünün fiyatı (sohbette açılan başka kart, eski kart, Ürünler) değişen öneri 7 gün gelmez", () => {
  const o = oneri("Latte", "L", 155);
  const k = oneriKimligi(o);
  // Öneri bu sabah gösterildi (kartı açıldı, bekliyor ya da süresi doldu); fiyat başka yoldan 160 oldu
  const r = kayit(o, { gosterildi: gunOnce(0.2), acildi: gunOnce(0.19), kartDurumu: "expired" });
  const sonra = fiyatDegisimi({ urun: "latte", boy: "L", at: gunOnce(0.1) });
  assert.deepEqual(sonra, { islem: "urun_fiyati_degistir", konu: "latte|L", at: gunOnce(0.1) }, "kimlik ürünün adı ve boyu (katlanmış)");
  assert.equal(susturmaNedeni([r], k, NOW, [sonra]), "degisti");
  assert.equal(oneriAcilisi([r], k, GUN, NOW, [sonra]), ONERI_FIYAT_DEGISTI);
  assert.match(ONERI_FIYAT_DEGISTI, /7 gün/);
  // Yeni fiyattan yukarı kaymış öneri de gelmez (tutar kimliğe girmez)
  const yukari = oneri("Latte", "L", 165);
  const sec = oneriSecimi([icgoru("a", yukari)], [r], GUN, NOW, [sonra]);
  assert.equal(sec.items[0].oneri, undefined);
  assert.deepEqual(sec.yeni, []);
  // Fiyat değişikliği öneri gösterilmeden önceyse susturmaz (öneri yeni fiyattan kuruldu)
  assert.equal(susturmaNedeni([r], k, NOW, [{ ...sonra, at: gunOnce(0.3) }]), null);
  assert.equal(oneriSecimi([icgoru("a", yukari)], [r], GUN, NOW, [{ ...sonra, at: gunOnce(0.3) }]).items[0].oneri, yukari);
  // 7 günden eski değişiklik, başka ürün ya da başka boy susturmaz; kayıt yoksa (gösterilmemiş öneri) susturmaz
  const eski = kayit(o, { gun: "2026-12-13", gosterildi: gunOnce(8) });
  assert.equal(susturmaNedeni([eski], k, NOW, [{ ...sonra, at: gunOnce(7.01) }]), null);
  assert.equal(susturmaNedeni([eski], k, NOW, [{ ...sonra, at: gunOnce(6.9) }]), "degisti", "önceki gösterimden sonra, son 7 günde");
  assert.equal(susturmaNedeni([r], k, NOW, [fiyatDegisimi({ urun: "Mocha", boy: "L", at: gunOnce(0.1) })]), null);
  assert.equal(susturmaNedeni([r], k, NOW, [fiyatDegisimi({ urun: "Latte", boy: "M", at: gunOnce(0.1) })]), null);
  assert.equal(susturmaNedeni([], k, NOW, [sonra]), null);
  assert.equal(susturmaNedeni([kayit(oneri("Mocha", "L"), { gosterildi: gunOnce(0.2) })], k, NOW, [sonra]), null, "başka önerinin kaydı");
  // Kapatma ve onay önce gelir (metinleri onların)
  assert.equal(susturmaNedeni([{ ...r, kapatildi: gunOnce(0.05) }], k, NOW, [sonra]), "kapatildi");
  assert.equal(susturmaNedeni([{ ...r, kartDurumu: "done" }], k, NOW, [sonra]), "uygulandi");
  // Fiyat değişikliği verilmeyen çağrı önceki gibi
  assert.equal(susturmaNedeni([r], k, NOW), null);
});

test("sözleşmesi olmayan işlemin önerisi düşer", () => {
  const yabanci = { ...oneri("Latte"), islem: "zayi_ikram_ekle" } as unknown as IcgoruOnerisi;
  const r = oneriSecimi([icgoru("a", yabanci)], [], GUN, NOW);
  assert.equal(r.items[0].oneri, undefined);
  assert.deepEqual(r.yeni, []);
});

test("kartı açma: susturulmuşsa ya da bugün gösterilmemiş öneride sınır dolduysa ret; bugün gösterilen açılır", () => {
  const o = oneri("Latte");
  const k = oneriKimligi(o);
  assert.equal(oneriAcilisi([], k, GUN, NOW), null);
  assert.equal(oneriAcilisi([kayit(o, { kapatildi: gunOnce(1) })], k, GUN, NOW), ONERI_SUSTURULDU);
  const dolu = ["A", "B", "C"].map((u) => kayit(oneri(u)));
  assert.equal(oneriAcilisi(dolu, k, GUN, NOW), ONERI_SINIR_DOLDU);
  assert.equal(oneriAcilisi([...dolu.slice(0, 2), kayit(o)], k, GUN, NOW), null);
  assert.match(ONERI_SUSTURULDU, /7 gün/);
  assert.match(ONERI_SINIR_DOLDU, /3 öneri/);
});

// ---------------------------------------------------------------- sohbet

const KART: OpCard = {
  id: "00000000-0000-4000-8000-000000000001",
  tool: "urun_fiyati_degistir",
  title: "Latte (M) fiyatı 95 ₺ olsun",
  subject: "Latte",
  branch: "Bütün şubeler (menü ortak)",
  day: "21 Aralık 2026 Pazartesi",
  lines: [{ label: "Fiyat", from: "85 ₺", to: "95 ₺" }],
  effects: [],
  undo: "Kartın Geri al'ı",
  undoable: true,
  warnings: [],
  note: null,
  expiresAt: "2026-12-21T09:10:00.000Z",
};

test("sohbete düşen mesajlar: kullanıcının dokunuşu ve asistanın önerisi kartıyla (bekliyor); geçmişte öyle anılır", () => {
  const o = oneri("Latte");
  const msgs = oneriMesajlari(o, { ...KART, oneri: true });
  assert.equal(msgs.length, 2);
  assert.deepEqual(msgs[0], { role: "user", text: `Asistanın önerisini aç: ${o.metin}` });
  assert.equal(msgs[1].role, "assistant");
  assert.ok(msgs[1].text.startsWith(`${ONERI_BASLIGI}: ${o.metin}.`));
  assert.match(msgs[1].text, /Onayla'ya basmadıkça hiçbir şey değişmez/);
  assert.match(msgs[1].text, /7 gün gelmez/);
  assert.equal(msgs[1].cards?.[0].status, "pending");
  assert.equal(msgs[1].cards?.[0].card.oneri, true);
  // Asistan sonraki turda kartı bilir: geçmişe kartın satırı gider
  const history = historyForRequest(msgs);
  assert.equal(history.length, 2);
  assert.match(history[1].text, /\[Onay kartı: Latte \(M\) fiyatı 95 ₺ olsun — [^\]]*; asistanın önerisi\]/);
  assert.equal(replyText(msgs[1]).includes("; asistanın önerisi]"), true);
});

test("geçmiş satırı: öneri kartınınki de \"[Onay kartı:\" ile başlar, sonunda asistanın önerisi; öteki kartlarınki bayt bayt aynı", () => {
  assert.equal(cardHistoryLine({ card: KART, status: "pending" }), "[Onay kartı: Latte (M) fiyatı 95 ₺ olsun — onay bekliyor]");
  for (const status of ["pending", "done", "cancelled", "expired", "failed"] as const) {
    const duz = cardHistoryLine({ card: KART, status, message: "Fiyat bu arada değişti" });
    const oneriSatiri = cardHistoryLine({ card: { ...KART, oneri: true }, status, message: "Fiyat bu arada değişti" });
    assert.ok(oneriSatiri.startsWith("[Onay kartı: "), oneriSatiri);
    assert.equal(oneriSatiri, `${duz.slice(0, -1)}${ONERI_HISTORY_TAIL}]`);
  }
});

test("netleştirme: öneri kartı da konuşmada kart sayılır; ücret ve ay bazlı ayarın kapsam sorusu düz karttaki gibi gelir", () => {
  const konusma = (card: OpCard, istek: string): ChatMessage[] => [
    { role: "user", text: "Latte artık zarar mı ediyor?" },
    { role: "assistant", text: "Marjı hedefin altında." },
    ...oneriMesajlari(oneri("Latte"), card),
    { role: "user", text: istek },
    { role: "assistant", text: "" },
  ];
  const sorulari = (card: OpCard) => {
    // Yeni soru konuşmanın sonunda (geçmiş yanıtla biter; yeni soru ayrıca eklenir: handler.ts gibi)
    const ucret = konusma(card, "Deniz'in maaşını 32.000 yap");
    const ayar = konusma(card, "KDV'yi yüzde 10 yap");
    const turns = (m: ChatMessage[]) => [...historyForRequest(m.slice(0, -2)), { role: "user" as const, text: m.at(-2)!.text }];
    return [
      monthAmbiguity({ turns: turns(ucret), month: "2026-12", names: ["Deniz", ...PAY_WORDS], topic: PAY_CHANGE }),
      monthAmbiguity({ turns: turns(ayar), month: "2026-12", names: [], topic: SETTING_CHANGE, question: settingScopeQuestion() }),
    ];
  };
  const duz = sorulari(KART);
  assert.equal(duz[0]?.field, "kapsam", "düz kartla soru gelir");
  assert.equal(duz[1]?.field, "kapsam");
  // Öneri kartından önceki "artık" kapsam sayılmaz: soru öneri kartında da gelir
  assert.deepEqual(sorulari({ ...KART, oneri: true }), duz);
});

// ---------------------------------------------------------------- kaynak taraması

const kod = (p: string) =>
  read(p)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

test("kaynak: öneri yolu yazma eylemi, uygulama, onay ya da model çağırmaz; yalnız planOp ile kart açar", () => {
  for (const p of ["src/server/asistan-onerisi.ts", "src/server/actions/asistan-onerisi.ts", "src/lib/assistant/oneri.ts", "src/components/panel/assistant/oneri-seridi.tsx", "src/components/panel/assistant/assistant-inbox.ts"]) {
    const src = kod(p);
    const imports = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
    for (const i of imports) {
      assert.doesNotMatch(i, /^@\/server\/actions\/(?!asistan-onerisi$)/, `${p}: yazma eylemi içe aktarılmış (${i})`);
      assert.doesNotMatch(i, /assistant-ops\/(apply|confirm|contract|verify)$/, `${p}: uygulama ya da onay (${i})`);
      assert.doesNotMatch(i, /@anthropic-ai|@\/server\/ai\/|asistan-ses|elevenlabs/i, `${p}: model ya da ses (${i})`);
    }
  }
  const sunucu = kod("src/server/asistan-onerisi.ts");
  // Kart motorun bugünkü taslağıyla açılır (tarayıcının taslağı yalnız onunla eşleşirse)
  assert.match(sunucu, /planOp\(\{ id: me\.id, role: "admin" \}, guncel\.islem, guncel\.girdi, \{ scope: ctx\.scope, now, oneri: true, dil: ctx\.dil \}\)/);
  assert.match(sunucu, /if \(!guncel\) return \{ ok: false, message: ONERI_GUNCEL_DEGIL \};/);
  // Motorun önerisi İçgörüler'in yoluyla (hesap yok)
  assert.match(sunucu, /fiyatOnerisi\(urunEtkisiOf\(i, true\), subeParasi\(b\)\)/);
  // Yazılan tek tablo öneri kaydı
  const yazilan = [...sunucu.matchAll(/\.(insert|update|delete)\(s\.(\w+)\)/g)].map((m) => m[2]);
  assert.deepEqual([...new Set(yazilan)], ["assistantSuggestions"]);
  // Sınır denetimi ile yazım aynı kilidin altında
  assert.match(sunucu, /pg_advisory_xact_lock/);
});

test("kaynak: düğmelerin eylemleri yalnız yöneticinin; asistanın araçlarında ve ses kanalında yok", () => {
  const eylem = kod("src/server/actions/asistan-onerisi.ts");
  assert.equal([...eylem.matchAll(/^export async function (\w+)/gm)].length, 2);
  assert.equal((eylem.match(/await requireAdmin\(\)/g) ?? []).length, 2);
  const walk = (dir: string): string[] =>
    readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));
  for (const p of [...walk("src/server/ai"), ...walk("src/server/asistan-ses"), ...walk("src/lib/asistan-ses")]) {
    assert.doesNotMatch(read(p), /asistanOnerisini|asistan-onerisi|assistant\/oneri"/, `${p}: öneri yolu modele ya da sese açılmış`);
  }
});

test("kaynak: şerit yalnız kartın tam hâlinde; düğmeler en az 44 px; sayfa öneriyi sunucunun seçimiyle ve eylemleri prop olarak verir", () => {
  const kart = read("src/app/panel/icgoruler-card.tsx");
  assert.match(kart, /footer=\{!kisa && x\.oneri && eylemler \? <OneriSeridi oneri=\{x\.oneri\} eylemler=\{eylemler\} \/> : undefined\}/);
  // Kart ve şerit sunucu modülü içe aktarmaz (eylemler sayfadan prop)
  for (const p of ["src/app/panel/icgoruler-card.tsx", "src/components/panel/assistant/oneri-seridi.tsx"]) assert.doesNotMatch(read(p), /from "@\/server\//, p);
  const serit = read("src/components/panel/assistant/oneri-seridi.tsx");
  const dugmeler = serit.split("<button").slice(1).map((d) => d.slice(0, d.indexOf("className=") + 200));
  assert.equal(dugmeler.length, 2, "Kartı aç ve Kapat");
  for (const d of dugmeler) assert.match(d, /className="[^"]*\bmin-h-11\b/, d);
  const sayfa = read("src/app/panel/page.tsx");
  assert.match(sayfa, /const gosterilen = await onerileriSec\(me, icgoruler\.items\);/);
  assert.match(sayfa, /items=\{gosterilen\}/);
  assert.match(sayfa, /const oneriEylemleri = gosterilen\.some\(\(x\) => x\.oneri\) \? \{ ac: asistanOnerisiniAc, kapat: asistanOnerisiniKapat \} : undefined;/);
  assert.match(sayfa, /oneriEylemleri=\{oneriEylemleri\}/);
});

// ---------------------------------------------------------------- kart (sunucuda çizilir)

async function render(props: { items: Icgoru[]; kisa?: boolean; oneriEylemleri?: import("../src/lib/assistant/oneri").OneriEylemleri }): Promise<string> {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const { IcgoruKarti } = await import("../src/app/panel/icgoruler-card");
  return renderToStaticMarkup(createElement(IcgoruKarti, { birim: "TRY", veri: true, ...props }));
}

test("kart: öneri şeridi yalnız eylemler verilince ve tam hâlde; önerisiz satır ve kısa hâl aynı", async () => {
  const eylemler = { ac: async () => ({ ok: false as const, message: "" }), kapat: async () => ({ ok: true as const }) };
  const items = [icgoru("Latte içgörüsü", oneri("Latte")), icgoru("öteki")];
  const ile = await render({ items, oneriEylemleri: eylemler });
  assert.match(ile, /data-component="asistan-onerisi"/);
  assert.equal((ile.match(/data-component="asistan-onerisi"/g) ?? []).length, 1);
  assert.match(ile, /Asistanın önerisi/);
  assert.match(ile, /Kartı aç/);
  assert.match(ile, /aria-label="Öneriyi kapat \(7 gün gelmez\)"/);
  // Eylem verilmezse ya da kısa hâlde şerit yok; kart önerisiz hâliyle bayt bayt aynı
  const onerisizKart = await render({ items: items.map(onerisiz) });
  assert.equal(await render({ items }), onerisizKart);
  assert.equal(await render({ items, kisa: true, oneriEylemleri: eylemler }), await render({ items: items.map(onerisiz), kisa: true }));
  assert.equal(await render({ items: items.map(onerisiz), oneriEylemleri: eylemler }), onerisizKart);
});
