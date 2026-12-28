// Geçiş gününü seçerken stok uyarısı (docs/ASILPOS.md › Geçiş günü): Mağaza'nın stoğu 0'ken, onay bekleyen sayım varken ya da
// kasa stok durumunu hiç bildirmemişken pencere söyler ve açık onay ister; kaydetmeyi yasaklamaz. Bütün veriler uydurma.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement, type ReactElement } from "react";

import { bekleyenOf, gecisStokUyarilari, onayGerekir, stokDurumuOf, type GecisStokDurumu } from "../src/lib/asilpos/gecis-stok";
import { sahne, turAdi } from "./helpers/kanca-sahnesi";
import { dildeCiz } from "./helpers/kullanici-cizimleri";

const require = createRequire(import.meta.url);
const AN = "2026-12-24T18:05:00.000Z";
const durum = (x: Partial<GecisStokDurumu> = {}): GecisStokDurumu => ({ ulke: "KE", ozet: { an: AN, magazaUrun: 3, depoAdet: 0 }, sayimlar: [], denemede: null, ...x });

let kaydedilen: unknown[] = [];
let AsilposSwitchDayForm: typeof import("../src/components/sube-islemleri/gecis-gunu").AsilposSwitchDayForm;
let GecisStokUyarisi: typeof import("../src/components/sube-islemleri/gecis-stok").GecisStokUyarisi;
const koy = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};

before(async () => {
  koy("next/navigation", { useRouter: () => ({ refresh: () => undefined }) });
  koy("../src/server/actions/asilpos", { saveAsilposSwitchDay: async (x: unknown) => (kaydedilen.push(x), { ok: true, data: { change: null } }) });
  ({ AsilposSwitchDayForm } = await import("../src/components/sube-islemleri/gecis-gunu"));
  ({ GecisStokUyarisi } = await import("../src/components/sube-islemleri/gecis-stok"));
});

test("özetten durum: Mağaza = toplam − depolar; stokta olan ürün sayılır, eksi ve sıfır sayılmaz", () => {
  // 1: 18 adet, hepsi depoda. 2: 5 adet, 3'ü depoda. 3: Mağaza −1 (depoda 4, toplam 3)
  const satir = { an: new Date(AN), bakiyeler: [[1, 18], [2, 5], [3, 3]], depoBakiyeleri: [[7, 1, 18], [7, 2, 3], [7, 3, 4]] };
  assert.deepEqual(stokDurumuOf(satir), { an: AN, magazaUrun: 1, depoAdet: 25 });
  assert.deepEqual(stokDurumuOf({ ...satir, bakiyeler: [[1, 18]], depoBakiyeleri: [[7, 1, 18]] }), { an: AN, magazaUrun: 0, depoAdet: 18 });
  // Depo dağılımını bilmeyen kasa: toplam Mağaza'nındır
  assert.deepEqual(stokDurumuOf({ ...satir, depoBakiyeleri: null }), { an: AN, magazaUrun: 3, depoAdet: 0 });
  assert.equal(stokDurumuOf(null), null);
  // İç depolar kapalı mağaza: Stok özeti gibi toplamla (yer ayrılmaz, transfer açılamaz)
  assert.deepEqual(stokDurumuOf({ ...satir, bakiyeler: [[1, 18]], depoBakiyeleri: [[7, 1, 18]] }, false), { an: AN, magazaUrun: 1, depoAdet: 0 });
});

test("uyarılar: özet yok, Mağaza boş, sayım bekliyor, kasa denemede; her şey yerindeyse hiçbiri", () => {
  assert.deepEqual(gecisStokUyarilari(durum()), []);
  assert.deepEqual(gecisStokUyarilari(durum({ ozet: null })), ["ozetYok"]);
  assert.deepEqual(gecisStokUyarilari(durum({ ozet: { an: AN, magazaUrun: 0, depoAdet: 18 } })), ["magazaBos"]);
  assert.deepEqual(gecisStokUyarilari(durum({ sayimlar: [12] })), ["sayimBekliyor"]);
  assert.deepEqual(gecisStokUyarilari(durum({ ozet: { an: AN, magazaUrun: 0, depoAdet: 0 }, sayimlar: [12, 14], denemede: "kalir" })), ["magazaBos", "sayimBekliyor", "denemede"]);
  // Denemedeki kasa tek başına açık onay istemez: gün önceden seçilir, deneme o güne kadar sürer
  assert.equal(onayGerekir(["denemede"]), false);
  for (const u of ["ozetYok", "magazaBos", "sayimBekliyor"] as const) assert.equal(onayGerekir([u]), true, u);
});

const metin = (html: string) => html.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replace(/\s+/g, " ").trim();
const uyari = (stok: GecisStokDurumu, dil: "tr" | "en" = "tr") => metin(dildeCiz(dil, createElement(GecisStokUyarisi, { stok, onayli: false, onOnay: () => undefined })));

test("uyarının sözleri: özetin anı mağazanın saatiyle, depodaki adet ve ne yapılacağı", () => {
  const bos = uyari(durum({ ozet: { an: AN, magazaUrun: 0, depoAdet: 1018 } }));
  assert.match(bos, /Mağaza'nın stoğu 0/);
  assert.match(bos, /24 Ara 21:05/, "Nairobi saati");
  assert.match(bos, /1\.018 adet/);
  assert.match(bos, /depo transferi/);
  assert.match(bos, /Geçiş günü stoğu değiştirmez/);
  assert.doesNotMatch(uyari(durum({ ozet: { an: AN, magazaUrun: 0, depoAdet: 0 } })), /depo transferi/, "depoda ürün yoksa transfer önerilmez");
  assert.match(uyari(durum({ sayimlar: [12] })), /Sayım #12 onay bekliyor/);
  assert.match(uyari(durum({ sayimlar: [12, 14] })), /2 sayım onay bekliyor.*#12, #14/);
  assert.match(uyari(durum({ ozet: null })), /Kasa stok durumunu henüz bildirmedi/);
  assert.match(uyari(durum({ denemede: "kalir" })), /deneme kipinde.*kasada denemeyi bitirin.*yalnız deneme satışları silinir/);
  // Eski kasa sürümünde deneme bitince stok silinir: bitirmeye çağrılmaz
  assert.match(uyari(durum({ denemede: "bekle" })), /Denemeyi henüz bitirmeyin/);
  assert.doesNotMatch(uyari(durum({ denemede: "bekle" })), /kasada denemeyi bitirin/);
  assert.equal(uyari(durum()), "", "uyarı yoksa hiçbir şey çizilmez");
  for (const d of [durum({ ozet: { an: AN, magazaUrun: 0, depoAdet: 1 }, sayimlar: [12], denemede: "kalir" }), durum({ ozet: null, sayimlar: [12, 14], denemede: "bekle" }), durum({ ozet: { an: AN, magazaUrun: 0, depoAdet: 0 } })]) {
    const en = uyari(d, "en");
    assert.ok(en.length > 60);
    assert.doesNotMatch(en, /[çğıöşüÇĞİÖŞÜ]/, en);
  }
  assert.match(uyari(durum({ ozet: { an: AN, magazaUrun: 0, depoAdet: 1 } }), "en"), /1 unit\)/);
});

const T12 = { id: 12, tur: "transfer" as const, girenler: [[1, 18]] as [number, number][] };
const sifir = (depoAdet: number, bekleyen: GecisStokDurumu["bekleyen"]) => durum({ ozet: { an: AN, magazaUrun: 0, depoAdet }, bekleyen });

test("bekleyen belgeler: Mağaza 0'ken hangileri ve transferden sonra iç depoda kalan adet", () => {
  assert.deepEqual(bekleyenOf(18, [T12]), { belgeler: [{ id: 12, tur: "transfer" }], depoda: 0 });
  assert.deepEqual(bekleyenOf(23, [T12, { id: 13, tur: "mal_kabul", girenler: [[2, 4]] }, { id: 15, tur: "sayim", hesapta: true, girenler: [] }]), {
    belgeler: [{ id: 12, tur: "transfer" }, { id: 13, tur: "mal_kabul" }, { id: 15, tur: "sayim", hesapta: true }],
    depoda: 5,
  });
  assert.equal(bekleyenOf(18, []), null);
  // İç depoya giren belge: adedi iç depoda kalacağa eklenir
  assert.deepEqual(bekleyenOf(18, [T12, { id: 13, tur: "mal_kabul", depo: "Arka depo", girenler: [[2, 50]] }]), { belgeler: [{ id: 12, tur: "transfer" }, { id: 13, tur: "mal_kabul", depo: "Arka depo" }], depoda: 50 });
  assert.deepEqual(bekleyenOf(0, [{ id: 15, tur: "sayim", depo: "Arka depo", hesapta: true, girenler: [] }]), { belgeler: [{ id: 15, tur: "sayim", depo: "Arka depo", hesapta: true }], depoda: 0 });
  // Yalnız azaltan ya da hiçbir şey eklemeyen onaylı belge çare değildir
  assert.equal(bekleyenOf(18, [{ id: 14, tur: "sayim", girenler: [[1, -2], [2, 0]] }]), null);
});

test("Mağaza 0'ken bekleyen belge: yeniden transfer, sayım ya da mal kabul istenmez; belgenin bağlantısı yeni sekmede; açık onay kalır", () => {
  const adres = "https://panel.ornek.com/panel/magaza/depo-transferi/12?sube=ornek";
  const t = sifir(18, { belgeler: [{ id: 12, tur: "transfer" }], depoda: 0, adres });
  assert.match(uyari(t), /Mağaza'nın stoğu 0.*24 Ara 21:05 özetine göre\. Transfer #12 tamamlandı, kasanın uygulaması bekleniyor\./);
  assert.doesNotMatch(uyari(t), /taşıyın|18 adet/);
  const html = dildeCiz("tr", createElement(GecisStokUyarisi, { stok: t, onayli: false, onOnay: () => undefined }));
  const bag = /<a [^>]*>/.exec(html)?.[0] ?? "";
  assert.ok(bag.includes(`href="${adres}"`), bag);
  assert.match(bag, /target="_blank"/, "seçilen gün kaybolmasın");
  assert.deepEqual(gecisStokUyarilari(t), ["magazaBos"], "stok hâlâ 0");
  assert.match(uyari(sifir(23, { belgeler: [{ id: 12, tur: "transfer" }], depoda: 5, adres })), /bekleniyor\. İç depoda 5 adet daha var: Mağaza'da satılacaksa depo transferiyle taşıyın\./);
  const sayim = uyari(sifir(0, { belgeler: [{ id: 15, tur: "sayim", hesapta: true }], depoda: 0, adres }));
  assert.match(sayim, /Sayım #15 bitirildi: kasa farkı hesaplayınca onay ister\./);
  assert.doesNotMatch(sayim, /açılış sayımını ya da mal kabulü tamamlayın/);
  assert.match(uyari(sifir(0, { belgeler: [{ id: 13, tur: "mal_kabul" }], depoda: 0, adres })), /Mal kabul #13 tamamlandı, kasanın uygulaması bekleniyor\./);
  for (const d of [t, sifir(23, { belgeler: [{ id: 12, tur: "transfer" }, { id: 15, tur: "sayim", hesapta: true }], depoda: 1, adres })]) {
    const en = uyari(d, "en");
    assert.match(en, /Stock transfer #12 is complete, waiting for the till to apply it/);
    assert.doesNotMatch(en, /[çğıöşüÇĞİÖŞÜ]|before selling/, en);
  }
});

test("Mağaza 0'ken iç depoya giren bekleyen belge: mal kabul yeniden istenmez, transfer kasadan sonra gelir", () => {
  const adres = "https://panel.ornek.com/panel/magaza/mal-kabul/13?sube=ornek";
  const M13 = { id: 13, tur: "mal_kabul" as const, depo: "Back room" };
  const S15 = { id: 15, tur: "sayim" as const, depo: "Back room", hesapta: true as const };
  const ISTEK = /açılış sayımını ya da mal kabulü tamamlayın/;
  const kabul = uyari(sifir(0, { belgeler: [M13], depoda: 50, adres }));
  assert.match(kabul, /özetine göre\. Mal kabul #13 \(Back room\) tamamlandı, kasanın uygulaması bekleniyor\. Kasa uygulayınca iç depoda 50 adet olacak: satıştan önce depo transferiyle Mağaza'ya taşıyın\./);
  assert.doesNotMatch(kabul, ISTEK);
  // Mağaza'ya da mal geliyorsa transfer şart değil
  assert.match(uyari(sifir(18, { belgeler: [{ id: 12, tur: "transfer" }, M13], depoda: 50, adres })), /bekleniyor\. Kasa uygulayınca iç depoda 50 adet olacak: Mağaza'da satılacaksa depo transferiyle taşıyın\./);
  // Bitmiş iç depo sayımı: adedi bilinmez
  const sayim = uyari(sifir(0, { belgeler: [S15], depoda: 0, adres }));
  assert.match(sayim, /Sayım #15 \(Back room\) bitirildi: kasa farkı hesaplayınca onay ister\. Onaylanınca ürünleri satıştan önce depo transferiyle Mağaza'ya taşıyın\./);
  assert.doesNotMatch(sayim, ISTEK);
  assert.match(uyari(sifir(18, { belgeler: [S15], depoda: 18, adres })), /onay ister\. Ürünler iç depoda \(18 adet\): satıştan önce depo transferiyle Mağaza'ya taşıyın\./);
  const en = (x: Parameters<typeof sifir>) => uyari(sifir(...x), "en");
  assert.match(en([0, { belgeler: [M13], depoda: 50, adres }]), /Goods receipt #13 \(Back room\) is complete, waiting for the till to apply it\. After that, the stockroom will have 50 units: move them to the Shop floor with a stock transfer before selling\./);
  assert.match(en([0, { belgeler: [M13], depoda: 1, adres }]), /will have 1 unit: move it to the Shop floor/);
  assert.match(en([18, { belgeler: [{ id: 12, tur: "transfer" }, M13], depoda: 50, adres }]), /After that, the stockroom will have 50 units: to sell them on the Shop floor, use a stock transfer\./);
  assert.match(en([0, { belgeler: [S15], depoda: 0, adres }]), /Once it’s approved, move the products to the Shop floor with a stock transfer before selling\./);
  for (const x of [[0, { belgeler: [M13], depoda: 50, adres }], [18, { belgeler: [S15], depoda: 18, adres }], [0, { belgeler: [S15], depoda: 0, adres }]] as Parameters<typeof sifir>[]) assert.doesNotMatch(en(x), /[çğıöşüÇĞİÖŞÜ]|Complete the opening count/);
});

type El = ReactElement<Record<string, unknown>>;
const PROPS = { branchId: "ornek", effects: ["Bir."], value: null as string | null, today: "2026-12-26", min: "2026-10-01", max: "2027-03-26", linked: true };
const ac = (stok?: GecisStokDurumu, value: string | null = null, gun = "2027-01-02") => {
  kaydedilen = [];
  const s = sahne(AsilposSwitchDayForm, { ...PROPS, value, ...(stok ? { stok } : {}) });
  const el = (yuklem: (e: El) => boolean, ne: string) => s.tek(yuklem, ne);
  (el((e) => e.props.type === "date", "gün alanı").props.onChange as (e: object) => void)({ target: { value: gun } });
  const pencere = () => el((e) => turAdi(e) === "Dialog", "pencere").props;
  // Kaydet düğmesi pencereyi açar; pencerenin kendi düğmeleri alttadır
  (s.bul((e) => turAdi(e) === "Button" && typeof e.props.onClick === "function")[0].props.onClick as () => void)();
  assert.equal(pencere().open, true);
  const dugme = () => s.bul((e) => turAdi(e) === "Button").at(-1)!.props;
  const kutu = () => s.bul((e) => turAdi(e) === "GecisStokUyarisi")[0]?.props;
  return { s, dugme, kutu };
};

test("pencere: uyarı varken Kaydet açık onayı bekler, onaylanınca kaydeder; uyarı yoksa bugünkü gibi", async () => {
  const bos = ac(durum({ ozet: { an: AN, magazaUrun: 0, depoAdet: 18 }, sayimlar: [12] }));
  assert.equal(bos.dugme().disabled, true, "onaysız kaydedilmez");
  (bos.kutu()!.onOnay as (v: boolean) => void)(true);
  assert.equal(bos.dugme().disabled, false, "yasak değil, açık onay");
  (bos.dugme().onClick as () => void)();
  await bos.s.bekle();
  assert.deepEqual(kaydedilen, [{ branchId: "ornek", day: "2027-01-02" }]);

  assert.equal(ac(durum()).dugme().disabled, false, "stok yerinde");
  assert.equal(ac(durum({ denemede: "kalir" })).dugme().disabled, false, "deneme süren kasa yalnız bilgi verir");
  const kafe = ac();
  assert.equal(kafe.kutu(), undefined, "kafede uyarı yok");
  assert.equal(kafe.dugme().disabled, false);
});

test("pencere: gün kaldırılırken stok uyarısı yok; onay başka bir pencereye taşınmaz", () => {
  const kaldir = ac(durum({ ozet: null }), "2027-01-01", "");
  assert.equal(kaldir.kutu(), undefined);
  assert.equal(kaldir.dugme().disabled, false);

  const x = ac(durum({ ozet: null }));
  (x.kutu()!.onOnay as (v: boolean) => void)(true);
  assert.equal(x.dugme().disabled, false);
  (x.s.tek((e) => turAdi(e) === "Dialog", "pencere").props.onClose as () => void)();
  (x.s.bul((e) => turAdi(e) === "Button" && typeof e.props.onClick === "function")[0].props.onClick as () => void)();
  assert.equal(x.kutu()!.onayli, false);
  assert.equal(x.dugme().disabled, true, "yeniden açılan pencere yeniden sorar");
});
