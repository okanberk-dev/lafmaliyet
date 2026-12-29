// Bölüm sayımında okutulduktan sonra tamamlanan belgenin saf kuralları (src/lib/perakende/bolum-belgeleri.ts, docs/MAGAZA-STOK.md ›
// Sayımdan sonra tamamlanan belge): hangi belge sorulur, yanıt hesabı nasıl değiştirir. Veritabanındaki eşi
// tests/bolum-sayimi-belgeleri-db.test.ts.
// Çalıştırma: npx tsx --test tests/bolum-sayimi-belgeleri.test.ts

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { belgeEtkisi, belgeliHesap, malSorusu, yerdeKalan, type SayimMali } from "../src/lib/perakende/bolum-belgeleri";
import { bolumSonucu, sayimAni, type BolumHesabi, type HesapCevabi } from "../src/lib/perakende/bolum-sayimi";
import { belgeBolumHareketleri } from "../src/lib/perakende/depo-bolumu";
import type { BelgeYaniti } from "../src/lib/perakende/sayim-belgeleri";
import { yerSonrasi, type YerGirdisi } from "../src/lib/perakende/yer-toplami";

import { belgeleriDene, dunya, rastgeleDepo } from "./helpers/bolum-belgeleri-benzetimi";

const mal = (adet: number, an: number, ek: Partial<SayimMali> = {}): SayimMali => ({ belge: 8, tur: adet > 0 ? "mal_kabul" : "transfer", an, adet, bolumler: [], defter: ek.bolumler ?? [], ...ek });
const EVET = 1 as const;
const HAYIR = 0 as const;

describe("hangi belge sorulur", () => {
  const [K1, K2, K3] = [1, 2, 3];
  const g = (sayilan: [number, number][], okutulmayan: [number, number][] = [], fazla = false, [kayitli, disarida] = [6, 0], girisler: SayimMali[] = []) => ({
    sayilan: sayilan.map(([id, ilk]) => ({ id, ilk })),
    okutulmayan: okutulmayan.map(([id, ilk]) => ({ id, ilk })),
    fazla,
    kayitli: new Map(okutulmayan.map(([id]) => [id, kayitli])),
    yerde: kayitli * okutulmayan.length + disarida,
    girisler,
  });

  test("bölümü yazılmamış mal, ürünün ilk okutmasından sonra tamamlandıysa sorulur", () => {
    for (const n of [18, -18]) {
      assert.equal(malSorusu(mal(n, 20), g([[K1, 10]])), "sor", `${n} okutmadan sonra`);
      assert.equal(malSorusu(mal(n, 5), g([[K1, 10]])), "sonra", `${n} okutmadan önce: kasa zaten biliyor`);
      assert.equal(malSorusu(mal(n, 20), g([[K1, 10], [K2, 30]])), "sor", `${n} iki bölümün okutmaları arasında`);
    }
  });

  test("bölümü yazılmış mal, o bölümdeki okutmaya göre sorulur", () => {
    for (const isaret of [1, -1]) {
      const m = (id: number, an: number) => mal(isaret * 6, an, { bolumler: [[id, isaret * 6]] });
      assert.equal(malSorusu(m(K1, 20), g([[K1, 10], [K2, 30]])), "sor");
      assert.equal(malSorusu(m(K2, 20), g([[K1, 10], [K2, 30]])), "sonra", "o bölüm belgeden sonra okutuldu");
    }
  });

  test("sayılmayan bölümden çıkan mal sorulmaz; sayılmayan bölüme gelen, ürün kayıtlıdan fazla bulunduysa sorulur", () => {
    assert.equal(malSorusu(mal(-6, 20, { bolumler: [[K3, -6]] }), g([[K1, 10]])), "sonra");
    assert.equal(malSorusu(mal(6, 20, { bolumler: [[K3, 6]] }), g([[K1, 10]])), "sonra");
    assert.equal(malSorusu(mal(6, 20, { bolumler: [[K3, 6]] }), g([[K1, 10]], [], true)), "sor", "mal taşınmadan önce başka bölümde sayılmış olabilir");
  });

  test("bir bölümü sayılan, öbürü sayılmayan belge sorulur", () => {
    assert.equal(malSorusu(mal(-9, 20, { bolumler: [[K1, -4], [K3, -5]] }), g([[K1, 10]])), "sor");
  });

  test("ürünün bulunmadığı bölümden çıkmış mal sayılırken orada değildi: sorulmaz, sayımdan öncedir", () => {
    assert.equal(malSorusu(mal(-6, 20), g([], [[K1, 10]])), "once", "hiçbir bölümde bulunmadı");
    assert.equal(malSorusu(mal(-6, 20, { bolumler: [[K2, -6]] }), g([[K1, 10]], [[K2, 12]])), "once", "adıyla yazılan bölümde bulunmadı");
    assert.equal(malSorusu(mal(-6, 11, { bolumler: [[K2, -6]] }), g([[K1, 10]], [[K2, 12]])), "sonra", "bölüm belgeden sonra gezildi");
    assert.equal(malSorusu(mal(-6, 20, { bolumler: [[K3, -6]] }), g([], [[K1, 10]])), "sonra", "sayılmayan bölümden");
  });

  test("bulunmayan ürünün bölümü yazılmamış çıkışı sayılmayan yerden de olabilirse sorulur", () => {
    const soru = (kayitli: number, disarida: number) => malSorusu(mal(-6, 20), g([], [[K1, 10]], false, [kayitli, disarida]));
    assert.equal(soru(4, 6), "sor", "öbür bölümdeki 6 çıkmış, buradaki 4 kaybolmuş olabilir");
    assert.equal(soru(4, 5), "once", "sayılmayan yerde o kadar mal yoktu");
    assert.equal(soru(0, 6), "once", "sayılan bölümde kayıtlı değildi: eksiği yok");
  });

  test("bölüm gezildikten sonra oraya mal geldiyse çıkan o olabilir: sorulur, kaybı olamayacak üründe sonra çıkmıştır", () => {
    const soru = (n: number, bolumler: [number, number][], kayitli: number, gelen: SayimMali[]) => malSorusu(mal(-n, 30, { bolumler }), g([], [[K1, 10]], false, [kayitli, 0], gelen));
    for (const bolumler of [[], [[K1, -3]]] as [number, number][][]) {
      const gelen = mal(5, 20, { belge: 7, bolumler: bolumler.length ? [[K1, 5]] : [] });
      assert.equal(soru(3, bolumler, 3, [gelen]), "sor", "3'ü kaybolmuş, sonra 5 gelip 3'ü çıkmış olabilir");
      assert.equal(soru(3, bolumler, 3, [{ ...gelen, an: 40 }]), "sor", "belgesi çıkıştan sonra tamamlanmış da olsa");
      assert.equal(soru(3, bolumler, 3, [{ ...gelen, an: 5 }]), "once", "bölüm gezilmeden gelmişti");
      assert.equal(soru(3, bolumler, 3, [{ ...gelen, adet: 2, bolumler: gelen.bolumler.map(([id]) => [id, 2]) }]), "once", "gelen o kadar değil");
      assert.equal(soru(3, bolumler, 0, [gelen]), "sonra", "kayıtlı mal yoktu, kaybolan da yok");
    }
    assert.equal(soru(3, [[K1, -3]], 3, [mal(5, 20, { belge: 7, bolumler: [[K2, 5]] })]), "once", "başka bölüme geldi");
  });

  test("çıkanın bölümünde o kadar mal kayıtlı değilse belgeye yanlış bölüm yazılmış olabilir: sorulur", () => {
    const soru = (kayitli: number) => malSorusu(mal(-3, 20, { bolumler: [[K1, -3]] }), g([[K2, 12]], [[K1, 10]], false, [kayitli, 5]));
    assert.deepEqual([soru(3), soru(2), soru(0)], ["once", "sor", "sor"]);
  });

  test("bir kısmı bölümsüz yazılan çıkış, o kısım başka yerden olabilirse sorulur", () => {
    const soru = (kayitli: number, disarida: number) => malSorusu(mal(-3, 20, { bolumler: [[K1, -1]] }), g([], [[K1, 10]], false, [kayitli, disarida]));
    assert.deepEqual([soru(3, 6), soru(3, 1), soru(1, 6)], ["sor", "once", "once"]);
  });

  test("ürünün bulunmadığı bölüme gelen mal sayımdan sonra gelmiştir", () => {
    assert.equal(malSorusu(mal(6, 20), g([], [[K1, 10]])), "sonra");
    assert.equal(malSorusu(mal(6, 20, { bolumler: [[K2, 6]] }), g([[K1, 10]], [[K2, 12]])), "sonra");
    assert.equal(malSorusu(mal(6, 20, { bolumler: [[K2, 6]] }), g([[K1, 10]], [[K2, 12]], true)), "sor", "fazlası öbür bölümde bulundu");
  });

  test("daha önceki bir sayımın onayında önce sayılmış belge sorulmaz, o sayımdan da öncedir", () => {
    for (const n of [6, -6]) assert.equal(malSorusu(mal(n, 20, { bilinen: true }), g([[K1, 10]])), "once");
  });
});

/** Tek ürünün hesabı: `stok` kasanın T'de beklediği, `kayit` bölümlerin T'deki kaydı */
interface Dunya {
  magaza?: boolean;
  stok: number;
  kayit?: [bolum: number, adet: number][];
  sayilan: [bolum: number, adet: number, ilk: number][];
  okutulmayan?: [bolum: number, ilk: number, kayitli?: number][];
  mallar: SayimMali[];
  bitti?: number;
  /** Mağaza'nın önceki durumu */
  yer?: Partial<YerGirdisi>;
}
function hesap(d: Dunya, yanitlar: BelgeYaniti[] = []): BolumHesabi {
  const sayilan = d.sayilan.map(([id, adet, ilk]) => ({ id, adet, ilk }));
  const okutulmayan = (d.okutulmayan ?? []).map(([id, ilk, kayitli = 0]) => ({ id, ilk, kayitli }));
  const bitti = d.bitti ?? 60;
  const ilkler = sayilan.map((x) => x.ilk);
  const an = d.magaza ? (ilkler.length ? Math.min(...ilkler) : bitti) : okutulmayan.some((x) => x.kayitli) || !ilkler.length ? bitti : Math.max(...ilkler);
  const kayitli = new Map(d.kayit ?? []);
  const yer: YerGirdisi | undefined = d.magaza ? { durum: { kitap: null, bolumler: [...kayitli].map(([id, n]) => [id, n, -100]), acik: [] }, giris: 0, cikis: 0, ...d.yer } : undefined;
  // Bekleyen belge hareket değildir; öbürlerini kasa kendi anında işledi
  const hareketler = d.magaza ? [] : d.mallar.filter((m) => !m.bekliyor).map((m) => ({ belge: m.belge, an: m.an, toplam: m.adet, bolumler: m.bolumler, defter: m.defter }));
  return { ...belgeliHesap({ an, sayimBasi: 0, bitti, sayilan, okutulmayan, kayitli, hareketler, belgeToplami: d.stok, yer }, d.mallar, yanitlar).hesap, beklenen: d.stok };
}
/** Kasa sayımı T'de, sonraki belgeleri üstüne işler: ürünün son stoğu. Kasaya eksi adet gitmez */
function son(d: Dunya, yanitlar: BelgeYaniti[] = [], cevap: HesapCevabi = {}) {
  const h = hesap(d, yanitlar);
  const r = bolumSonucu(h, cevap);
  if (r.durum !== "tamam") return r.durum;
  assert.ok(d.stok + r.fark >= 0, "kasaya eksi adet gitmez");
  const kalan = d.stok + r.fark + d.mallar.filter((m) => m.an > h.an).reduce((n, m) => n + m.adet, 0);
  if (cevap.bulunamayan === "sifirla") assert.equal(yerdeKalan(h, d.mallar, false), kalan, "ekrandaki rakam");
  return kalan;
}

describe("yanıtın hesabı", () => {
  test("çıkan mal: içindeyse kasa düşer, değilse sayılan kalır", () => {
    for (const magaza of [true, false]) {
      const d: Dunya = { magaza, stok: 48, sayilan: [[1, 30, 10]], mallar: [mal(-18, 20)] };
      assert.equal(son(d, [[8, -18, HAYIR]]), 30, `Hayır, magaza ${magaza}`);
      const r = bolumSonucu(hesap(d, [[8, -18, HAYIR]]));
      assert.deepEqual([r.fark, r.toplam, r.bolumsuzSonra], [0, 30, 0]);
    }
    const kayitli: Dunya = { magaza: true, stok: 48, kayit: [[1, 48]], sayilan: [[1, 48, 10]], mallar: [mal(-18, 20)] };
    assert.equal(son(kayitli, [[8, -18, EVET]]), 30, "sayıldı, sonra çıktı");
  });

  test("gelen mal: içindeyse sayılan kalır, sonra geldiyse eklenir", () => {
    for (const magaza of [true, false]) {
      const d: Dunya = { magaza, stok: 0, sayilan: [[1, 5, 10]], mallar: [mal(5, 20)] };
      assert.equal(son(d, [[8, 5, EVET]]), 5, `Evet, magaza ${magaza}`);
      assert.equal(son(d, [[8, 5, HAYIR]]), 10, `Hayır, magaza ${magaza}`);
    }
  });

  test("gelen mal kayıtlı malın yerine sayıldıysa eskisi düşer, toplam sayılandır", () => {
    for (const magaza of [true, false]) {
      const d: Dunya = { magaza, stok: 5, kayit: [[1, 5]], sayilan: [[1, 5, 10]], mallar: [mal(5, 20)], yer: { durum: { kitap: 5, bolumler: [[1, 5, -100]], acik: [] } } };
      assert.equal(son(d, [[8, 5, EVET]]), 5, `magaza ${magaza}`);
      assert.equal(bolumSonucu(hesap(d, [[8, 5, EVET]])).bolumsuzSonra, 0);
      assert.equal(son(d, [[8, 5, HAYIR]]), 10);
    }
  });

  test("Bölümsüz'de duran eski mal, içinde denen mal yüzünden sayılana karışmaz", () => {
    const d: Dunya = { stok: 9, kayit: [[1, 5]], sayilan: [[1, 10, 10]], mallar: [mal(5, 20)] };
    const r = bolumSonucu(hesap(d, [[8, 5, EVET]]));
    assert.deepEqual([son(d, [[8, 5, EVET]]), r.fark, r.bolumsuzSonra], [14, 0, 4]);
  });

  test("bölümüyle yazılan mal kendi bölümünün kaydındadır", () => {
    const gelen: Dunya = { stok: 0, sayilan: [[1, 5, 10]], mallar: [mal(5, 20, { bolumler: [[1, 5]] })] };
    assert.equal(son(gelen, [[8, 5, EVET]]), 5);
    const cikan: Dunya = { stok: 48, kayit: [[1, 48]], sayilan: [[1, 30, 10]], mallar: [mal(-18, 20, { bolumler: [[1, -18]] })] };
    assert.equal(son(cikan, [[8, -18, HAYIR]]), 30);
    assert.equal(bolumSonucu(hesap(cikan, [[8, -18, HAYIR]])).fark, 0);
  });

  test("belge sayımın iki okutması arasında tamamlandıysa kasa onu biliyor: yalnız bölümün malı düzelir", () => {
    // Bölüm 1 @10, bölüm 2 @30; belge @20 bölüm 1'e yazılmış, mal oradaydı
    const d: Dunya = { stok: 5, kayit: [[1, 5]], sayilan: [[1, 5, 10], [2, 3, 30]], mallar: [mal(5, 20, { bolumler: [[1, 5]] })] };
    assert.equal(son(d, [[8, 5, EVET]]), 8);
    assert.equal(hesap(d, [[8, 5, EVET]]).once, 0);
    assert.equal(son(d, [[8, 5, HAYIR]]), 13);
  });

  test("bölümü yazılmadan, okutmalar arasında gelen mal yanıtlanınca ürün baştan sayılmaz", () => {
    const d: Dunya = { stok: 5, sayilan: [[1, 5, 10], [2, 3, 30]], mallar: [mal(5, 20)] };
    assert.equal(son(d), "yeniden", "yanıtsız");
    assert.equal(son(d, [[8, 5, EVET]]), 8);
    const c: Dunya = { stok: 30, kayit: [[1, 28], [2, 20]], sayilan: [[1, 10, 10], [2, 20, 30]], mallar: [mal(-18, 20)] };
    assert.equal(son(c, [[8, -18, HAYIR]]), 30);
  });

  test("ürün iki bölümde: sayılmayan bölüm olduğu gibi kalır", () => {
    const magaza: Dunya = { magaza: true, stok: 56, kayit: [[1, 48], [2, 8]], sayilan: [[1, 30, 10]], mallar: [mal(-18, 20)], yer: { durum: { kitap: 56, bolumler: [[1, 48, -100], [2, 8, -100]], acik: [] } } };
    assert.equal(son(magaza, [[8, -18, HAYIR]]), 38);
    const depo: Dunya = { stok: 56, kayit: [[1, 48], [2, 8]], sayilan: [[1, 30, 10]], mallar: [mal(-18, 20, { bolumler: [[1, -18]] })] };
    assert.equal(son(depo, [[8, -18, HAYIR]]), 38);
  });

  test("sayılmayan bölüme yazılan mal sayılanların içindeyse toplam iki kez artmaz; bölümlerin fazlası Bölümsüz'de eksi durur", () => {
    const d: Dunya = { stok: 0, sayilan: [[1, 5, 10]], mallar: [mal(5, 20, { bolumler: [[3, 5]] })] };
    const r = bolumSonucu(hesap(d, [[8, 5, EVET]]));
    assert.deepEqual([son(d, [[8, 5, EVET]]), r.bolumsuzSonra], [5, -5]);
    assert.equal(son(d, [[8, 5, HAYIR]]), 10);
  });

  test("depo: bölümü yazılmadan çıkan mal, Bölümsüz'de stok dururken de sayılan bölümün eksiğini açıklar", () => {
    // Bölüm 1'de 48, Bölümsüz'de 20; 18'i bölüm 1'den gitmiş, belgede bölüm yok: defter Bölümsüz'den düşürdü
    const d: Dunya = { stok: 68, kayit: [[1, 48]], sayilan: [[1, 30, 10]], mallar: [mal(-18, 20)] };
    assert.equal(son(d, [[8, -18, HAYIR]]), 50, "30 + Bölümsüz 20");
    assert.equal(bolumSonucu(hesap(d, [[8, -18, HAYIR]])).bolumsuzSonra, 20);
    assert.equal(son(d, [[8, -18, EVET]]), 32, "sayımın bulduğu eksik ve sonra çıkan mal ayrı ayrı düşer");
    // Bölüm 1'in malından çoğu çıktıysa gerisi Bölümsüz'dendir
    assert.equal(son({ ...d, sayilan: [[1, 40, 10]] }, [[8, -18, HAYIR]]), 50);
    assert.equal(bolumSonucu(hesap({ ...d, sayilan: [[1, 40, 10]] }, [[8, -18, HAYIR]])).bolumsuzSonra, 10);
  });

  test("depo: bulunmayan ürünün çıkışı eksiği açıklar, 'bulunamadı' diye bir daha sorulmaz", () => {
    const d: Dunya = { stok: 36, kayit: [[1, 18]], sayilan: [], okutulmayan: [[1, 10, 18]], mallar: [mal(-18, 80)] };
    // Bölümsüz'de de 18 var: hangisinin çıktığını onaylayan söyler
    assert.equal(son(d, [[8, -18, HAYIR]]), 18, "Bölümsüz'deki 18 durur");
    assert.equal(son(d, [[8, -18, EVET]], { bulunamayan: "sifirla" }), 0, "bölümdeki kayboldu, Bölümsüz'deki çıktı");
    const iki: Dunya = { stok: 41, kayit: [[1, 18], [2, 5]], sayilan: [[2, 5, 12]], okutulmayan: [[1, 10, 18]], mallar: [mal(-18, 80)] };
    assert.equal(son(iki, [[8, -18, HAYIR]]), 23);
  });

  test("bulunmayan ürün sayılmayan bölümden çıktıysa kayıp gizlenmez", () => {
    for (const magaza of [true, false]) {
      // Bölüm 1'in 4'ü kayıp; sayımdan sonra bölüm 2'nin 6'sı çıktı
      const d: Dunya = { magaza, stok: 10, kayit: [[1, 4], [2, 6]], sayilan: [], okutulmayan: [[1, 10, 4]], mallar: [mal(-6, 80)], yer: { durum: { kitap: 10, bolumler: [[1, 4, -100], [2, 6, -100]], acik: [] } } };
      assert.equal(hesap(d).yanitlar, undefined, "yanıt beklenir");
      assert.equal(son(d, [[8, -6, EVET]], { bulunamayan: "sifirla" }), 0, `sayılmayan yerdeydi, magaza ${magaza}`);
      assert.equal(son(d, [[8, -6, HAYIR]], { bulunamayan: "sifirla" }), 4, `sayılmadan önce çıkmıştı, magaza ${magaza}`);
    }
  });

  test("depo: bölümü yazılmadan önce çıkan mal, boş bulunan bölümün kaydını da boşaltır", () => {
    const d: Dunya = { stok: 7, kayit: [[1, 2], [2, 5]], sayilan: [], okutulmayan: [[1, 10, 2]], mallar: [mal(-2, 80)] };
    const h = hesap(d, [[8, -2, HAYIR]]);
    const r = bolumSonucu(h);
    assert.deepEqual([son(d, [[8, -2, HAYIR]]), r.fark, r.bulunamayan, r.sonra, r.gonderilir], [5, 0, 0, [[1, 0]], true]);
    assert.deepEqual(h.bolumler.map((x) => [x.id, x.kayitli, x.mal]), [[1, 0, 0]]);
  });

  test("sayılandan çoğu sonra çıktıysa Bölümsüz'de duran çıkmıştır: kalanı eksik saymak sorulmaz", () => {
    for (const magaza of [true, false]) {
      const d: Dunya = { magaza, stok: 9, kayit: [[1, 3]], sayilan: [[1, 3, 10]], mallar: [mal(-6, 80)], yer: { gezildi: 10, durum: { kitap: 9, bolumler: [[1, 3, -100]], acik: [[-100, 6]] } } };
      const r = bolumSonucu(hesap(d, [[8, -6, EVET]]), { kalan: "eksik" });
      assert.deepEqual([r.eksikSorulur, son(d, [[8, -6, EVET]], { kalan: "eksik" })], [false, 3], `magaza ${magaza}`);
      const az: Dunya = { ...d, mallar: [mal(-3, 80)] };
      assert.deepEqual([bolumSonucu(hesap(az, [[8, -3, EVET]])).eksikSorulur, son(az, [[8, -3, EVET]], { kalan: "eksik" })], [true, 0], "sayılan 3 çıktı, Bölümsüz'deki eksik sayılabilir");
    }
  });

  test("depo: adıyla ve bölümsüz çıkanların toplamı sayılandan çoksa da Bölümsüz'de duran çıkmıştır", () => {
    const d: Dunya = { stok: 6, kayit: [[1, 3]], sayilan: [[1, 3, 10]], mallar: [mal(-3, 80, { bolumler: [[1, -3]] }), mal(-3, 81, { belge: 9 })] };
    const y: BelgeYaniti[] = [[8, -3, EVET], [9, -3, EVET]];
    assert.deepEqual([bolumSonucu(hesap(d, y)).eksikSorulur, son(d, y, { kalan: "eksik" })], [false, 0], "iki belge");
    const tek: Dunya = { ...d, mallar: [mal(-5, 80, { bolumler: [[1, -3]] })] };
    assert.deepEqual([bolumSonucu(hesap(tek, [[8, -5, EVET]])).eksikSorulur, son(tek, [[8, -5, EVET]], { kalan: "eksik" })], [false, 1], "tek belge");
  });

  test("malın çıkışı işlenmiş, girişi sonra tamamlanmışsa sayım kasanın eksisini kapatmaz: ürün baştan sayılır", () => {
    for (const magaza of [true, false]) {
      // 4 geldi, 4'ü çıktı, hiç bulunmadı; giriş sayımdan sonra tamamlandı
      const yer = { cikis: 4, durum: { kitap: 0, bolumler: [], acik: [] } };
      const d: Dunya = { magaza, stok: -4, sayilan: [], okutulmayan: [[1, 10]], mallar: [mal(4, 80)], yer };
      assert.equal(son(d), "yeniden", `magaza ${magaza}`);
      assert.equal(son({ ...d, mallar: [] }), 0, "girişi yoksa eksi kapanır");
      assert.equal(son({ ...d, stok: 0, yer: { ...yer, cikis: 0 } }), 4, "kasa eksi değilse gelen eklenir");
    }
  });

  test("depo: gelmiş, sayılmadan yine çıkmış malın iki belgesi de önceyse Bölümsüz'deki mal eksilmez", () => {
    const d: Dunya = { stok: 10, kayit: [[1, 5]], sayilan: [[1, 5, 10]], mallar: [mal(3, 80), mal(-3, 81, { belge: 9 })] };
    assert.equal(son(d, [[8, 3, EVET], [9, -3, HAYIR]]), 10);
  });

  test("depo: defter bölümsüz çıkışı sayılmayan bölümden düştüyse de sayılan bölümün eksiği iki kez düşmez", () => {
    const d: Dunya = { stok: 5, kayit: [[1, 1], [2, 4]], sayilan: [], okutulmayan: [[1, 10, 1]], mallar: [mal(-1, 80, { defter: [[2, -1]] })] };
    assert.equal(son(d, [[8, -1, HAYIR]], { bulunamayan: "sifirla" }), 4);
  });

  test("depo: tek belge hem bulunan hem boş çıkan bölümden aldıysa 'Evet' malı iki kez düşürmez", () => {
    // Bölüm 1'in 5'i sayıldı sonra çıktı; bölüm 2'nin 4'ü gezilirken yoktu
    const d: Dunya = { stok: 9, kayit: [[1, 5], [2, 4]], sayilan: [[1, 5, 10]], okutulmayan: [[2, 12, 4]], mallar: [mal(-9, 80, { bolumler: [[1, -5], [2, -4]] })] };
    assert.equal(son(d, [[8, -9, EVET]], { bulunamayan: "sifirla" }), "yeniden");
    assert.equal(son(d, [[8, -9, EVET]], { bulunamayan: "bolumsuz" }), 0);
    const g: Dunya = { stok: 0, sayilan: [[1, 5, 10]], okutulmayan: [[2, 12]], mallar: [mal(9, 80, { bolumler: [[1, 5], [2, 4]] })] };
    assert.equal(son(g, [[8, 9, EVET]], { bulunamayan: "sifirla" }), "yeniden");
    assert.equal(son(g, [[8, 9, EVET]], { bulunamayan: "bolumsuz" }), 9);
  });

  test("hiçbir bölümde bulunmayan ürünün çıkışı sorulmadan sayımdan önce sayılır: mal iki kez düşmez", () => {
    const depo: Dunya = { stok: 18, kayit: [[1, 18]], sayilan: [], okutulmayan: [[1, 10, 18]], mallar: [mal(-18, 80, { defter: [[1, -18]] })] };
    assert.equal(son(depo), 0);
    const magaza: Dunya = { ...depo, magaza: true, mallar: [mal(-18, 80)], yer: { durum: { kitap: 18, bolumler: [[1, 18, -100]], acik: [] } } };
    assert.equal(son(magaza), 0);
    assert.deepEqual(hesap(magaza).yanitlar, [[8, -18, 0, 1]], "sıradaki sayım da bilir; yanıt onaylayanın değildir");
    assert.equal(yerSonrasi({ ...hesap(magaza), yer: hesap(magaza).yer! }, 0).kitap, 0);
  });

  test("gelen maldan azı sayıldıysa kasaya eksi adet gitmez, ürün baştan sayılır", () => {
    for (const magaza of [true, false]) assert.equal(son({ magaza, stok: 0, sayilan: [[1, 4, 10]], mallar: [mal(5, 20)] }, [[8, 5, EVET]]), "yeniden", `magaza ${magaza}`);
  });

  test("satışla: Mağaza'da belgeden önce satılan mal bir kez düşer", () => {
    // 5 kayıtlıydı, 2 satıldı; gelen 5 rafa kondu, 8 sayıldı, belge sonra tamamlandı
    const d: Dunya = { magaza: true, stok: 3, kayit: [[1, 5]], sayilan: [[1, 8, 10]], mallar: [mal(5, 20)], yer: { durum: { kitap: 5, bolumler: [[1, 5, -100]], acik: [] } } };
    assert.equal(son(d, [[8, 5, EVET]]), 8);
    // 20 kayıtlıydı, 4 satıldı, 10 depoya gitti, 6 sayıldı
    const c: Dunya = { magaza: true, stok: 16, kayit: [[1, 20]], sayilan: [[1, 6, 10]], mallar: [mal(-10, 20)], yer: { durum: { kitap: 20, bolumler: [[1, 20, -100]], acik: [] } } };
    assert.equal(son(c, [[8, -10, HAYIR]]), 6);
    assert.equal(bolumSonucu(hesap(c, [[8, -10, HAYIR]])).bulunamayan, 0, "eksik sorulmaz");
  });

  test("önceki sayımın bildiği belge yalnız kasanın beklediğini düzeltir", () => {
    // Bölüm 2'nin sayımında 18'in çıktığı söylendi: kitap 30, kasa T'de hâlâ 48
    const d: Dunya = { magaza: true, stok: 48, kayit: [[2, 30]], sayilan: [[1, 0, 10], [2, 30, 11]].filter((x) => x[1] > 0) as Dunya["sayilan"], okutulmayan: [[1, 10]], mallar: [mal(-18, 50, { bilinen: true })], yer: { durum: { kitap: 30, bolumler: [[2, 30, -100]], acik: [] } } };
    const h = hesap(d);
    assert.deepEqual([h.yer!.cikis, h.once], [0, -18]);
    assert.equal(son(d), 30);
  });
});

describe("yanıtın saklanması", () => {
  const d: Dunya = { stok: 48, sayilan: [[1, 30, 10]], mallar: [mal(-18, 20)] };

  test("belgesi kalkan, adedi değişen ya da artık sorulmayan yanıt düşer", () => {
    const e = (mallar: SayimMali[], y: BelgeYaniti[]) => belgeEtkisi(mallar, { sayilan: [{ id: 1, adet: 30, ilk: 10 }], okutulmayan: [], kayitli: new Map(), toplam: 48 }, y, 10).hesap.yanitlar;
    assert.deepEqual(e(d.mallar, [[8, -18, 0]]), [[8, -18, 0]]);
    assert.equal(e([], [[8, -18, 0]]), undefined, "geri çekildi");
    assert.equal(e([mal(-17, 20)], [[8, -18, 0]]), undefined, "adedi değişti");
    assert.equal(e([mal(-18, 5)], [[8, -18, 0]]), undefined, "okutmadan önce");
  });

  test("sorulmadan yazılan yanıt, belge sonradan sorulur olunca onaylayanın yanıtı sayılmaz", () => {
    const e = (toplam: number, y: BelgeYaniti[]) => belgeEtkisi([mal(-3, 80)], { sayilan: [], okutulmayan: [{ id: 1, ilk: 10 }], kayitli: new Map([[1, 3]]), toplam }, y, 60);
    const once = e(3, []).hesap.yanitlar!;
    assert.deepEqual(once, [[8, -3, 0, 1]], "başka yerde mal yok: sorulmaz");
    // Kasa öbür bölümün eski mal kabulünü uyguladı: çıkan mal oradan da olabilir
    assert.deepEqual([e(8, once).sorulan.length, e(8, once).hesap.yanitlar], [1, undefined]);
    assert.deepEqual(e(8, [[8, -3, 0]]).hesap.yanitlar, [[8, -3, 0]], "onaylayanınki durur");
  });

  test("kasayı bekleyen belge sayımdan önce sayıldıysa sayım onu bekler", () => {
    const e = (y: BelgeYaniti[], ek: Partial<SayimMali> = {}) => belgeEtkisi([mal(-18, 20, { bekliyor: true, ...ek })], { sayilan: [{ id: 1, adet: 30, ilk: 10 }], okutulmayan: [], kayitli: new Map(), toplam: 48 }, y, 10).bekleyen;
    assert.equal(e([[8, -18, 0]]), 8);
    assert.equal(e([[8, -18, 1]]), undefined, "kasanın yaptığı değişmez");
    assert.equal(e([]), undefined);
  });

  test("yanıtı olmayan hesapta yeni alan yoktur", () => {
    const h = hesap(d);
    for (const k of ["yanitlar", "once", "icinde", "icindeKayitli"]) assert.equal(k in h, false, k);
  });
});

/**
 * Belgenin geç tamamlanması sonucu değiştirmez: mal gerçekte sayımdan önce yer değiştirdiyse, belgesi zamanında tamamlanmış dünya ile
 * geç tamamlanıp doğru yanıtlanmış dünya aynı stoğa varır
 */
test("rastgele: geç tamamlanan belge doğru yanıtlanınca zamanında tamamlanmış gibidir", () => {
  let tohum = 20261229;
  const r = () => (tohum = (Math.imul(tohum, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const zar = (n: number) => Math.floor(r() * n);
  let denenen = 0;
  for (let i = 0; i < 4000; i++) {
    const magaza = zar(2) === 0;
    // Gerçek: bölümlerdeki mal sayımdan önce; `sayimda` kadar bölüm sayılır, bölümsüz mal yok
    const oncesi = Array.from({ length: 1 + zar(3) }, (_, k): [number, number] => [k + 1, zar(4) ? 1 + zar(12) : 0]);
    const sayimda = 1 + zar(oncesi.length);
    const hedef = 1 + zar(sayimda);
    const giris = zar(2) === 0;
    const n = giris ? 1 + zar(9) : 0 - Math.min(oncesi[hedef - 1][1], 1 + zar(9));
    if (!n) continue;
    const adli = !magaza && zar(2) === 0;
    const gercek = new Map(oncesi);
    gercek.set(hedef, gercek.get(hedef)! + n);
    const kayit = oncesi.filter((x) => x[1] > 0);
    // Depoda Bölümsüz'de de mal olabilir: bölümü yazılmayan çıkış defterde oradan düşer
    const bolumsuz = magaza || zar(3) ? 0 : 1 + zar(20);
    const stok = kayit.reduce((a, x) => a + x[1], bolumsuz);
    const sayilan = [...gercek].filter(([id, q]) => id <= sayimda && q > 0).map(([id, q]): [number, number, number] => [id, q, 10 + id]);
    const okutulmayan = oncesi.filter(([id]) => id <= sayimda && !gercek.get(id)).map(([id, q]): [number, number, number] => [id, 10 + id, q]);
    const tekBolum = kayit.length === 1 && !giris && !bolumsuz;
    const m = mal(n, 80, { bolumler: adli ? [[hedef, n]] : [], defter: adli || tekBolum ? [[hedef, n]] : [] });
    const d: Dunya = { magaza, stok, kayit, sayilan, okutulmayan, mallar: [m], yer: { durum: { kitap: stok, bolumler: kayit.map(([id, q]) => [id, q, -100]), acik: [] } } };
    assert.ok(hesap(d, [[8, n, giris ? EVET : HAYIR]]).yanitlar, JSON.stringify(d));
    assert.equal(son(d, [[8, n, giris ? EVET : HAYIR]], { bulunamayan: "sifirla" }), stok + n, JSON.stringify(d));
    denenen++;
  }
  assert.ok(denenen > 2500, String(denenen));
});

/** Mal sayılmayan bölümden çıktı, sayılan bölümlerde de kayıp var: kayıp ne sorulmadan gizlenir ne iki kez düşer */
test("rastgele: sayılmayan bölümden çıkan mal, sayılan bölümün kaybını gizlemez", () => {
  let tohum = 20261230;
  const r = () => (tohum = (Math.imul(tohum, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const zar = (n: number) => Math.floor(r() * n);
  let [denenen, sorulmayan] = [0, 0];
  for (let i = 0; i < 4000; i++) {
    const magaza = zar(2) === 0;
    const kayit = Array.from({ length: 2 + zar(3) }, (_, k): [number, number] => [k + 1, 1 + zar(9)]);
    // Son bölüm sayılmadı; mal oradan çıktı
    const [oteki, varOlan] = kayit[kayit.length - 1];
    const n = 1 + zar(varOlan);
    const bulunan = kayit.slice(0, -1).map(([id, q]): [number, number] => [id, zar(2) ? q : zar(q + 1)]);
    const stok = kayit.reduce((a, x) => a + x[1], 0);
    const gercek = bulunan.reduce((a, x) => a + x[1], varOlan - n);
    const m = mal(-n, 80, { bolumler: !magaza && zar(3) === 0 ? [[oteki, -n]] : [] });
    const d: Dunya = {
      magaza, stok, kayit, mallar: [m],
      sayilan: bulunan.flatMap(([id, q]): [number, number, number][] => (q ? [[id, q, 10 + id]] : [])),
      okutulmayan: bulunan.flatMap(([id, q]): [number, number, number][] => (q ? [] : [[id, 10 + id, kayit[id - 1][1]]])),
      yer: { durum: { kitap: stok, bolumler: kayit.map(([id, q]) => [id, q, -100]), acik: [] } },
    };
    if (!hesap(d, [[8, -n, EVET]]).yanitlar) sorulmayan++;
    assert.equal(son(d, [[8, -n, EVET]], { bulunamayan: "sifirla" }), gercek, JSON.stringify(d));
    denenen++;
  }
  assert.ok(denenen - sorulmayan > 3000 && sorulmayan > 300, `${denenen} ${sorulmayan}`);
});

/**
 * Serbest dünya: kayıplar, sayımdan önce, sayım sürerken ve sonra birkaç giriş ve çıkış; belge malla birlikte ya da geç tamamlanmış,
 * bölümü yazılmış ya da yazılmamış. Onaylayan her soruyu doğru yanıtlarsa kasa gerçek adedi gösterir ya da ürün baştan sayılır
 */
test("rastgele: birkaç hareket, kayıp ve geç belge; doğru yanıtlanan sayım gerçek adette biter", () => {
  let tohum = 20261231;
  const r = () => (tohum = (Math.imul(tohum, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const zar = (n: number) => Math.floor(r() * n);
  const say = { dogru: 0, bastan: 0, bilinen: 0, bolumsuz: 0, gecGiris: 0, gelipGecen: 0, soru: 0 };
  const hatalar: string[] = [];
  for (let i = 0; i < 30000; i++) {
    const magaza = zar(3) === 0;
    const bolumler = Array.from({ length: 1 + zar(3) }, (_, k) => k + 1);
    const sayimda = 1 + zar(bolumler.length);
    /** Bölümün gezildiği an; ürün oradaysa aynı anda okutulur */
    const gezildi = (id: number) => (id <= sayimda ? 10 * id : Infinity);
    const bitti = 60;
    const ilkKayit = new Map(bolumler.map((id) => [id, zar(4) ? 1 + zar(6) : 0]));
    const kayip = new Map(bolumler.map((id) => [id, id <= sayimda && zar(3) === 0 ? zar(ilkKayit.get(id)! + 1) : 0]));
    const raf = new Map(bolumler.map((id) => [id, ilkKayit.get(id)! - kayip.get(id)!]));
    const okunan = new Map<number, number>();
    const hareketler: { m: SayimMali; bolum: number; fiziki: number; once: boolean }[] = [];
    const anlar = Array.from({ length: 1 + zar(3) }, () => [5, 15, 25, 35, 70, 75, 80][zar(7)] + zar(4)).sort((a, b) => a - b);
    const olay = (son: number) => {
      for (const id of bolumler) if (gezildi(id) <= son && !okunan.has(id)) okunan.set(id, raf.get(id)!);
    };
    anlar.forEach((an, k) => {
      olay(an);
      const bolum = 1 + zar(bolumler.length);
      const giris = zar(2) === 0;
      const n = giris ? 1 + zar(6) : -Math.min(raf.get(bolum)!, 1 + zar(6));
      if (!n) return;
      raf.set(bolum, raf.get(bolum)! + n);
      const adli = !magaza && zar(2) === 0;
      const gec = zar(2) === 0;
      hareketler.push({ bolum, fiziki: an, once: an < gezildi(bolum), m: mal(n, gec ? 90 + k : an + 0.5, { belge: 100 + k, bolumler: adli ? [[bolum, n]] : [] }) });
    });
    olay(Infinity);
    const gercek = [...raf.values()].reduce((a, n) => a + n, 0);
    const kos = (l: readonly { m: SayimMali; bolum: number; once: boolean }[]) => {
      // Defter ve kasa, belgelerin tamamlandığı sırayla
      const defter = new Map(ilkKayit);
      let kasa = [...ilkKayit.values()].reduce((a, n) => a + n, 0);
      const kasaBasi = kasa;
      const kayitlar: { an: number; kasa: number; defter: Map<number, number> }[] = [{ an: 0, kasa, defter: new Map(defter) }];
      const mallar = [...l].sort((a, b) => a.m.an - b.m.an).map(({ m }): SayimMali => {
        kasa += m.adet;
        const ortak = { an: new Date(m.an), urunler: [1], okutmalar: [{ urunId: 1, bolumId: m.bolumler[0]?.[0] ?? null, adet: Math.abs(m.adet) }] };
        const yazilan = magaza ? [] : m.adet > 0 ? belgeBolumHareketleri({ yon: "giris", ...ortak }) : belgeBolumHareketleri({ yon: "cikis", ...ortak, stok: [...defter].map(([bolumId, simdi]) => ({ bolumId, urunId: 1, simdi })), bakiye: new Map([[1, kasa]]) });
        for (const x of yazilan) defter.set(x.bolumId, defter.get(x.bolumId)! + x.miktar);
        kayitlar.push({ an: m.an, kasa, defter: new Map(defter) });
        return { ...m, defter: yazilan.map((x) => [x.bolumId, x.miktar] as const) };
      });
      const oAnki = (an: number) => kayitlar.filter((x) => x.an <= an).at(-1)!;
      const sayilan = bolumler.filter((id) => id <= sayimda && okunan.get(id)! > 0).map((id) => ({ id, adet: okunan.get(id)!, ilk: gezildi(id) }));
      const okutulmayan = bolumler.filter((id) => id <= sayimda && !okunan.get(id)).map((id) => ({ id, ilk: gezildi(id), kayitli: magaza ? ilkKayit.get(id)! : oAnki(bitti).defter.get(id)! }));
      const uh = magaza ? [] : mallar.map((m) => ({ belge: m.belge, an: m.an, toplam: m.adet, bolumler: m.bolumler, defter: m.defter }));
      const an = magaza ? Math.min(bitti, ...sayilan.map((x) => x.ilk)) : sayimAni({ bitti, sayilan, okutulmayan, hareketler: uh });
      const once = mallar.filter((m) => m.an <= an);
      const yer: YerGirdisi | undefined = magaza
        ? { durum: { kitap: kasaBasi, bolumler: bolumler.map((id) => [id, ilkKayit.get(id)!, -100]), acik: [] }, giris: once.reduce((a, m) => a + Math.max(0, m.adet), 0), cikis: once.reduce((a, m) => a + Math.max(0, 0 - m.adet), 0) }
        : undefined;
      const kayitli = new Map([...(magaza ? ilkKayit : oAnki(an).defter)].filter((x) => x[1] !== 0));
      // Mal sayılan bir bölümdeydi ve o bölüm gezilmeden önce yer değiştirdi (gelip yine çıkanın da iki yanıtı "önce")
      const dogru = l.map(({ m, bolum, once: o }): BelgeYaniti => [m.belge, m.adet, m.adet > 0 === (o && bolum <= sayimda) ? 1 : 0]);
      const { hesap: h, etki } = belgeliHesap({ an, sayimBasi: 10, bitti, sayilan, okutulmayan, kayitli, hareketler: uh, belgeToplami: oAnki(an).kasa, yer }, mallar, dogru);
      const sonuc = bolumSonucu({ ...h, beklenen: oAnki(an).kasa }, { bulunamayan: "sifirla" });
      const kalan = sonuc.durum === "tamam" ? oAnki(an).kasa + sonuc.fark + mallar.reduce((a, m) => a + (m.an > an ? m.adet : 0), 0) : null;
      return { kalan, bolumsuz: sonuc.bolumsuzSonra, an, sorulan: etki.sorulan.map((x) => x.belge), yanitlar: h.yanitlar };
    };
    // Eşi: belgeler zamanında tamamlanmış, sayım sonraki mal gelip gitmeden onaylanmış
    const zamaninda = kos(hareketler.filter((x) => x.fiziki < bitti).map((x) => ({ ...x, m: { ...x.m, an: x.fiziki + 0.5 } })));
    const sonraki = hareketler.reduce((a, x) => a + (x.fiziki < bitti ? 0 : x.m.adet), 0);
    const d = kos(hareketler);
    say.soru += d.sorulan.length;
    if (d.kalan === null) say.bastan++;
    else if (d.kalan === gercek) say.dogru++;
    else if (zamaninda.kalan === null || zamaninda.kalan + sonraki !== gercek) say.bilinen++;
    // Kaybın yeri Bölümsüz'dür: ekran orada kalanı gösterir, eksik mi diye sorar
    else if (d.bolumsuz >= d.kalan - gercek && d.kalan > gercek) say.bolumsuz++;
    // Bilinen sınır: sayılmadan gelip yine çıkan malın iki belgesi de geç, kayıtlı mal da kayıp. Çıkan, kayıtlı maldan sanılır
    else if (hareketler.some((x) => x.m.adet > 0 && x.once && x.m.an > bitti && hareketler.some((y) => y.m.adet < 0 && y.bolum === x.bolum && y.once && y.fiziki >= x.fiziki && y.m.an > bitti))) say.gelipGecen++;
    // Bilinen sınır: malın girişi geç, çıkışı zamanında tamamlandı; kasa ve defter çıkışı başka malın üstüne yazdı
    else if (hareketler.some((x) => x.m.adet > 0 && x.m.an > bitti && hareketler.some((y) => y.m.adet < 0 && y.bolum === x.bolum && y.fiziki >= x.fiziki && y.m.an <= bitti))) say.gecGiris++;
    else
      hatalar.push(
        `${d.kalan} yerine ${gercek}: ${JSON.stringify({ magaza, T: d.an, sayimda, kayit: [...ilkKayit], okunan: [...okunan], hareketler: hareketler.map((x) => [x.m.belge, x.m.adet, `K${x.bolum}`, x.fiziki, x.once ? "önce" : "sonra", `belge ${x.m.an}`, x.m.bolumler.length ? "adıyla" : "bölümsüz"]), sorulan: d.sorulan, yanit: d.yanitlar })}`,
      );
  }
  assert.deepEqual(hatalar.slice(0, 8), []);
  assert.ok(say.dogru > 28_000 && say.soru > 30_000, JSON.stringify(say));
  assert.ok(say.bastan + say.bolumsuz + say.gecGiris + say.gelipGecen < 900, `baştan sayılan ve bilinen sınırlar az: ${JSON.stringify(say)}`);
});

describe("bağımsız benzetim (tests/helpers/bolum-belgeleri-benzetimi.ts)", () => {
  /** `bastan`: hangi hareketin geç işlendiği bilinemez, doğru sonuç ürünün baştan sayılmasıdır */
  const senaryolar: [ad: string, bastan: boolean, d: Parameters<typeof dunya>[0]][] = [
    ["Bölümsüz'de kayıtlı mal sayımdan önce adıyla çıktı, bitişten sonra aynı bölüme mal geldi", false, { kayit: { 1: 0 }, ek: { 1: 3 }, sayim: [[1, 10]], mal: [[5, 80, 1, -3, true], [70, 81, 1, 5, true]] }],
    ["aynısı, mal sayım sürerken geldi", false, { kayit: { 1: 0 }, ek: { 1: 3 }, sayim: [[1, 10]], mal: [[5, 80, 1, -3, true], [30, 30.1, 1, 5, true]] }],
    ["başka bölüm sayılırken bölümü yazılmadan gelen mal, gezilmeden adıyla çıktı", false, { kayit: { 1: 0, 3: 1 }, sayim: [[3, 20], [1, 30]], mal: [[22, 22.1, 1, 1], [22.5, 90, 1, -1, true], [38, 38.1, 1, 2, true]] }],
    ["gelip çıkan malın çıkışı girişinden önce işlendi, ikisi de sayım sürerken", true, { kayit: { 1: 0 }, sayim: [[1, 10]], mal: [[12, 50, 1, 3, true], [25, 25.1, 1, -2, true]] }],
    ["gelip sayılmadan çıkan malın girişi sayım sürerken, çıkışı sonra işlendi", true, { kayit: { 1: 0, 2: 6 }, sayim: [[1, 10], [2, 26]], mal: [[3, 42, 1, 6, true], [8, 80, 1, -6]] }],
    ["sonradan gelen malın çıkışı girişinden önce işlendi", true, { kayit: { 1: 0, 2: 1 }, sayim: [[1, 10], [2, 20]], mal: [[22, 85, 1, 5, true], [45, 45.1, 1, -5, true]] }],
    ["Mağaza'da sayılmayan bölüme konan mal belgesinden önce satıldı, kasa eksi", true, { magaza: true, kayit: { 1: 0, 2: 2 }, sayim: [[2, 10]], satis: [[5, 1], [6, 1], [7, 1]], mal: [[3, 85, 1, 5]] }],
    ["gelip bir kısmı çıkan malın çıkışı önce işlendi, defter sayılmayan bölümden düştü", false, { kayit: { 1: 4, 2: 0 }, sayim: [[2, 10]], mal: [[3, 81, 2, 6, true], [8, 80, 2, -5, true]] }],
    ["Bölümsüz'de kayıtlı mal adıyla çıktı: öbür sayılan bölümün gerçek kaybını örtmez", false, { kayit: { 1: 4, 2: 0, 3: 4 }, ek: { 2: 2 }, kayip: { 1: 2 }, sayim: [[1, 10], [2, 20]], mal: [[5, 80, 2, -2, true]] }],
    ["sayılandan çoğu sonradan gelenle birlikte çıktı: kalan eksik yine sorulur", false, { kayit: { 1: 4 }, kayip: { 1: 2 }, sayim: [[1, 10]], mal: [[8, 8.1, 1, 2], [45, 82, 1, 2, true], [70, 86, 1, -5, true]] }],
  ];
  for (const [ad, bastan, g] of senaryolar)
    test(ad, () => {
      const { gercek, kalan } = belgeleriDene(dunya(g))!;
      assert.equal(kalan, bastan ? null : gercek);
    });

  test("rastgele: kayıpsız depoda belgeleri geç kalan mal ne kaybolur ne çoğalır", () => {
    let tohum = 11;
    const r = () => {
      tohum = (tohum + 0x6d2b79f5) | 0;
      let t = Math.imul(tohum ^ (tohum >>> 15), 1 | tohum);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
    const say = { dogru: 0, bastan: 0, bilinen: 0, soru: 0 };
    const hatalar: string[] = [];
    for (let i = 0; i < 40000; i++) {
      const d = rastgeleDepo(r);
      const x = belgeleriDene(d);
      if (!x) continue;
      say.soru += x.sorulan.length;
      if (x.kalan === null) say.bastan++;
      else if (x.kalan === x.gercek) say.dogru++;
      else {
        // Bilinen sınırlar: belge zamanında tamamlansa da yanlış çıkan; girişi geç, çıkışı zamanında tamamlanan
        const eksiz = belgeleriDene({ ...d, mal: d.mal.map((m, k) => ({ ...m, belgeAn: m.t + 0.05 + k / 1000 })) })!;
        const gecGiris = d.mal.some((g) => g.adet > 0 && d.mal.some((c) => c.adet < 0 && c.bolum === g.bolum && c.t >= g.t && c.belgeAn < g.belgeAn && g.belgeAn > x.an && c.belgeAn <= x.an));
        if (eksiz.kalan !== eksiz.gercek || gecGiris) say.bilinen++;
        else hatalar.push(`${x.kalan} yerine ${x.gercek}: ${JSON.stringify({ kayit: [...d.kayit], ek: [...d.ek], sayim: [...d.sayim], mal: d.mal, sorulan: x.sorulan })}`);
      }
    }
    // Bölümü yazılmadan çıkan ya da kaydı yetmeyen bölümden düşen mal başka malın üstüne yazılır (belgedeki sınır): 23 bin dünyada 2
    assert.ok(hatalar.length <= 5, `${hatalar.length}: ${hatalar.slice(0, 3).join("\n")}`);
    assert.ok(say.dogru > 18_000 && say.soru > 25_000 && say.bilinen < 200 && say.bastan < 1500, JSON.stringify(say));
  });
});
