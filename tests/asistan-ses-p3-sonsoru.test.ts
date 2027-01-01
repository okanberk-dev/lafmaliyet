// Tek kural (docs/ASISTAN-SES.md › Sesle onay): "evet", "hayır", "kesin yap" ve "geri al" yalnız kişiye EN SON sorulan soruya sayılır.
// Bekleyen her kart, ardından sorulabilecek her soru ve bu sözlerin hepsiyle tek tek koşulur.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { IslemYaniti } from "../src/lib/asistan-ses/is-oturumu";
import { soyleMetin } from "../src/lib/asistan-ses/soyle-metin";
import { sozDefteri } from "../src/lib/asistan-ses/soz-defteri";
import { AG_MS, sahteSes, sesKarti } from "./helpers/sahte-ses";

const m = soyleMetin("tr");
type Ses = ReturnType<typeof sahteSes>;

const de = async (s: Ses, metin: string) => {
  await s.soyle(metin);
  const c = s.arac("kartDurumu");
  await s.ilerlet(3_500);
  return c.yanit!;
};
const iste = async (s: Ses, metin: string, arac: string, girdi: unknown = {}) => {
  await s.soyle(metin);
  const c = s.arac(arac, girdi);
  await s.ilerlet(3_500);
  return c.yanit;
};

const SORU: IslemYaniti = { tur: "soru", soru: { field: "harcamalaraYaz", text: "Aylık harcamalara da yazayım mı?", options: [{ label: "Evet", value: "evet" }, { label: "Hayır", value: "hayir" }] } as never };
const EKSIK: IslemYaniti = { tur: "eksik", alanlar: ["harcamalaraYaz"], soyle: "Aylık harcamalara da yazayım mı?" };
const RET: IslemYaniti = { tur: "ret", metin: "Tamam işaretine not yazılmaz; sorun olarak işaretleyelim mi?" };

const BEKLEYEN = {
  "bir kez sorulan kart": { arac: "zayi_ikram_ekle", sinif: "birKez", ikinci: false, ad: /^Zayi ya da ikram: Mocha, Marina\./ },
  "iki kez sorulan kart, ilk soruda": { arac: "mal_girisi_ekle", sinif: "ikiKez", ikinci: false, ad: /^Mal girişi: Mocha, Marina\./ },
  "iki kez sorulan kart, ikinci soruda": { arac: "mal_girisi_ekle", sinif: "ikiKez", ikinci: true, ad: /^Mal girişi: Mocha, Marina\. Kesin/ },
} as const;
type Bekleyen = (typeof BEKLEYEN)[keyof typeof BEKLEYEN];

/** Ekranda iki kart: yulaf sütü (eski, sözle onaylanmaz) ve sözle onaylanabilen bekleyen kart */
async function kur(b: Bekleyen): Promise<Ses> {
  const s = sahteSes();
  s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "ikiKez", subject: "Yulaf sütü" }) }));
  await iste(s, "üç litre yulaf sütü geldi", "mal_girisi_ekle", { urun: "Yulaf sütü" });
  s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: b.sinif, subject: "Mocha" }) }));
  await iste(s, "iki mocha", b.arac, { urun: "Mocha" });
  if (b.ikinci) assert.equal((await de(s, "evet")).durum, "ikinci_onay_bekliyor");
  await s.ilerlet(3_000);
  return s;
}

/** Bekleyen karttan sonra olan. `kimin`: "is" yanıt o işe gider; "kart" bekleyen kartın sorusu yinelenir; "yolda" neden söylenir */
type Sonra = { kimin: "is" | "kart" | "yolda"; sor: (s: Ses, b: Bekleyen) => Promise<void>; bitir?: (s: Ses) => Promise<void> };
const isSorusu = (yanit: IslemYaniti, ayniSoz: boolean): Sonra => ({
  kimin: "is",
  async sor(s, b) {
    s.yanitla(() => yanit);
    // İkinci sorudaki kartın son sözü "evet"tir, yeni iş istemez
    if (!ayniSoz || b.ikinci) await s.soyle("iki yüz lira da kasadan çıktı");
    s.arac("kasadan_cikan_ekle", { tutar: 200 });
    await s.ilerlet(3_500);
  },
});
const SONRA: Record<string, Sonra> = {
  "başka kartın ekranda açılan ikinci sorusu": {
    kimin: "kart",
    async sor(s) {
      void s.kumanda(0).onayla();
      await s.ilerlet(3_000);
      assert.equal(s.kumanda(0).ikinci, true);
    },
  },
  "aynı sözdeki işin seçenekli sorusu": isSorusu(SORU, true),
  "yeni sözdeki işin seçenekli sorusu": isSorusu(SORU, false),
  "aynı sözdeki işin eksik bilgisi": isSorusu(EKSIK, true),
  "yeni sözdeki işin eksik bilgisi": isSorusu(EKSIK, false),
  "aynı sözdeki işin soruyla biten reddi": isSorusu(RET, true),
  "yazılı asistanın yanıtı": {
    kimin: "kart",
    async sor(s) {
      await s.soyle("borcumuz ne kadar");
      s.arac("panelAsistani");
      await s.ilerlet(6_000);
    },
  },
  "yanıtı beklenen iş isteği": {
    kimin: "yolda",
    async sor(s, b) {
      const coz: { f?: (y: IslemYaniti) => void } = {};
      s.yanitla(() => new Promise<IslemYaniti>((f) => void (coz.f = f)));
      bitiren.set(s, () => coz.f!(EKSIK));
      if (b.ikinci) await s.soyle("iki yüz lira da kasadan çıktı");
      s.arac("kasadan_cikan_ekle", { tutar: 200 });
      await s.ilerlet(3_500);
    },
    async bitir(s) {
      bitiren.get(s)!();
      await s.ilerlet(1_000);
    },
  },
};
const bitiren = new WeakMap<Ses, () => void>();
const SOZLER = ["evet", "hayır", "kesin yap", "geri al"] as const;

describe("bekleyen kart × sonradan sorulan soru × söz", () => {
  for (const [bAd, b] of Object.entries(BEKLEYEN)) {
    for (const [sAd, sonra] of Object.entries(SONRA)) {
      test(`${bAd}; ${sAd}`, async () => {
        for (const soz of SOZLER) {
          const s = await kur(b);
          await sonra.sor(s, b);
          const d = await de(s, soz);
          assert.deepEqual(s.yazilan, [], `${soz}: hiçbir şey yazılmaz`);
          assert.equal(s.kart(1)?.status, "pending", `${soz}: bekleyen kart kapanmaz`);
          assert.equal(s.kumanda(1).ikinci, b.ikinci, `${soz}: bekleyen kart ilerlemez`);
          assert.equal(s.kart(0)?.status, "pending", `${soz}: öteki kart sözden etkilenmez`);
          // Ajan kartı sordu: bekleyen kartın sorusu adıyla yinelendi
          if (sonra.kimin === "yolda" && soz !== "geri al") assert.equal(d.soyle, m.istekSuruyor, soz);
          else assert.match(d.soyle, b.ad.source.endsWith("Kesin") && sonra.kimin === "is" && soz !== "geri al" ? /^Mal girişi: Mocha, Marina\. Henüz/ : b.ad, soz);
          assert.match(d.durum, b.ikinci ? /^ikinci_onay_bekliyor$/ : /^onay_bekliyor$/);
          if (sonra.bitir) {
            await sonra.bitir(s);
            continue;
          }
          // Artık son soru bu kartın: söz ona sayılır
          await de(s, soz === "geri al" ? "evet" : soz);
          if (soz === "hayır") assert.equal(s.kart(1)?.status, "cancelled");
          else assert.ok(s.kumanda(1).ikinci || s.yazilan.length === 1, soz);
        }
      });
    }
  }

  test("son soru bir işinse evet ya da hayır o işe yanıt olarak gider, bekleyen kart olduğu gibi kalır", async () => {
    for (const b of Object.values(BEKLEYEN)) {
      for (const soz of ["evet", "hayır", "kesin yap"]) {
        const s = await kur(b);
        await SONRA["aynı sözdeki işin seçenekli sorusu"].sor(s, b);
        s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "ikiKez", subject: "Market" }) }));
        await iste(s, soz, "kasadan_cikan_ekle", { tutar: 200, harcamalaraYaz: soz !== "hayır" });
        assert.equal(s.istekler.at(-1)?.soz, soz);
        assert.equal(s.istekler.at(-1)?.arac, "kasadan_cikan_ekle");
        assert.equal(s.kart(1)?.status, "pending");
        assert.deepEqual(s.yazilan, []);
      }
    }
  });

  test("sorudan önce başlayan söz o sorunun yanıtı değildir: bekleyen kartın sorusu yinelenir", async () => {
    for (const soz of ["evet", "hayır", "kesin yap"]) {
      const s = await kur(BEKLEYEN["bir kez sorulan kart"]);
      s.yanitla(() => EKSIK);
      s.arac("kasadan_cikan_ekle", { tutar: 200 });
      s.o.bas();
      await s.ilerlet(1_200); // soru bu arada döndü
      s.o.birak();
      await s.ilerlet(300);
      s.o.dokum(soz);
      const c = s.arac("kartDurumu");
      await s.ilerlet(3_500);
      assert.deepEqual(s.yazilan, []);
      assert.equal(s.kart(1)?.status, "pending", soz);
      assert.match(c.yanit!.soyle, /^Zayi ya da ikram: Mocha, Marina\. Ekranda hazır, yapayım mı/);
    }
  });

  test("ardından soru sorulmadıysa söz karta sayılır", async () => {
    for (const b of Object.values(BEKLEYEN)) {
      const s = await kur(b);
      await de(s, "evet");
      assert.ok(b.sinif === "birKez" || b.ikinci ? s.yazilan.length === 1 : s.kumanda(1).ikinci);
      const h = await kur(b);
      await de(h, "hayır");
      assert.equal(h.kart(1)?.status, "cancelled");
    }
  });

  test("bekleyen kartın ikinci sorusu ekrandan açılırsa son soru yine onundur", async () => {
    const s = await kur(BEKLEYEN["iki kez sorulan kart, ilk soruda"]);
    await SONRA["aynı sözdeki işin eksik bilgisi"].sor(s, BEKLEYEN["iki kez sorulan kart, ilk soruda"]);
    void s.kumanda(1).onayla();
    await s.ilerlet(3_000);
    await de(s, "evet");
    assert.deepEqual(s.yazilan, ["kesin:mal_girisi_ekle"]);
  });
});

describe("yinelenen soru", () => {
  test("okuma payı ilk sorudaki kadardır: hemen ardından başlayan evet erkendir", async () => {
    for (const [ara, yazar] of [[0, false], [300, false], [700, false], [900, true], [1_500, true]] as const) {
      const s = await kur(BEKLEYEN["iki kez sorulan kart, ikinci soruda"]);
      await s.soyle("bugünkü ciro kaç");
      await s.ilerlet(4_000);
      await s.soyle("evet");
      const c = s.arac("kartDurumu");
      while (!c.yanit) await s.ilerlet(50);
      assert.match(c.yanit.soyle, /^Mal girişi: Mocha, Marina\. Kesin yapayım mı/);
      await s.ilerlet(ara);
      const d = await de(s, "evet");
      assert.equal(s.yazilan.length, yazar ? 1 : 0, `${ara} ms`);
      if (!yazar) assert.equal(d.soyle, m.sesli.erken);
    }
  });

  test("erken uyarısı yapılacak olanla biter: kişi onu duyunca basar", () => {
    for (const dil of ["tr", "en"] as const) {
      const k = soyleMetin(dil);
      assert.match(k.sesli.erken, dil === "tr" ? /^Henüz yapılmadı\. .*yeniden basıp evet deyin\.$/ : /^It isn’t done yet\. .*say yes\.$/);
      assert.match(k.yazili.erken, dil === "tr" ? /^Henüz yapılmadı\./ : /^It isn’t done yet\./);
    }
  });
});

describe("bu görüşmenin açmadığı kart (önceki görüşmeninki, belgeninki)", () => {
  const zayi = async (s: Ses) => {
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez", subject: "Mocha" }) }));
    await iste(s, "iki mocha zayi", "zayi_ikram_ekle");
    await s.ilerlet(2_000);
  };

  test("ekranda Onayla'sına dokunulup sorusu açılınca söylenen evet ve hayır öbür kartı ilerletmez, sorusunu yineler", async () => {
    for (const soz of ["evet", "hayır", "kesin yap"]) {
      const s = sahteSes();
      const eski = s.yabanciKart(sesKarti("mal_girisi_ekle", { sinif: "ikiKez", subject: "Yulaf sütü" }), false);
      await zayi(s);
      void s.kumandasi(eski).onayla();
      await s.ilerlet(1_500);
      assert.equal(s.kumandasi(eski).ikinci, true);
      const d = await de(s, soz);
      assert.deepEqual(s.yazilan, [], soz);
      assert.equal(s.kart()?.status, "pending", soz);
      assert.match(d.soyle, /^Zayi ya da ikram: Mocha, Marina\. Ekranda hazır, yapayım mı/);
      await de(s, soz === "hayır" ? soz : "evet");
      assert.deepEqual(s.yazilan, soz === "hayır" ? [] : ["onay:zayi_ikram_ekle"]);
      assert.equal(s.halOf(eski)?.status, "pending");
    }
  });

  test("bekleyen kart varken belge kartı açılırsa evet hiçbirine sayılmaz", async () => {
    const s = sahteSes();
    await zayi(s);
    s.yabanciKart(sesKarti("fisten_gider_ekle", { sinif: "ikiKez", subject: "Market" }));
    await s.ilerlet(1_500);
    assert.match((await de(s, "evet")).soyle, /^Zayi ya da ikram: Mocha/);
    assert.deepEqual(s.yazilan, []);
    await de(s, "evet");
    assert.deepEqual(s.yazilan, ["onay:zayi_ikram_ekle"]);
  });

  test("belgenin ve önceki görüşmenin kartını hiçbir söz onaylamaz, kesinleştirmez, kapatmaz ve geri almaz", async () => {
    for (const sinif of ["birKez", "ikiKez"] as const) {
      for (const yeni of [true, false]) {
        const s = sahteSes();
        const id = s.yabanciKart(sesKarti("zayi_ikram_ekle", { sinif, subject: "Market" }), yeni);
        for (const soz of ["evet", "evet", "kesin yap", "hayır", "geri al"]) await de(s, soz);
        assert.deepEqual([s.halOf(id)?.status, s.kumandasi(id).ikinci], ["pending", false]);
        if (sinif === "ikiKez") {
          void s.kumandasi(id).onayla();
          await s.ilerlet(3_000);
          assert.equal(s.kumandasi(id).ikinci, true);
          for (const soz of ["evet", "kesin yap", "evet", "hayır"]) await de(s, soz);
          assert.equal(s.halOf(id)?.status, "pending");
        }
        assert.deepEqual(s.yazilan, []);
        void (sinif === "ikiKez" ? s.kumandasi(id).kesinYap() : s.kumandasi(id).onayla());
        await s.ilerlet(1_500);
        assert.equal(s.halOf(id)?.status, "done");
        await de(s, "geri al");
        assert.equal(s.halOf(id)?.status, "done");
      }
    }
  });

  test("bekleyen başka kart yoksa evet iş istemez, ekrana yollar; bitmiş işin sonucu söylenmez", async () => {
    for (const dil of ["tr", "en"] as const) {
      const s = sahteSes({ dil });
      await iste(s, "latte bitti", "urun_tukendi_yap");
      const belge = s.yabanciKart(sesKarti("fisten_gider_ekle", { sinif: "ikiKez", subject: "Market" }));
      await s.ilerlet(1_500);
      const evet = dil === "tr" ? "evet" : "yes";
      const d = await iste(s, evet, "urun_tukendi_yap");
      assert.deepEqual([d?.soyle, d?.durum], [soyleMetin(dil).ekrandan, "onay_bekliyor"]);
      assert.equal(s.istekler.length, 1);
      void s.kumandasi(belge).vazgec();
      await s.ilerlet(1_500);
      await iste(s, evet, "urun_tukendi_yap");
      assert.equal(s.istekler.length, 2, "belge kapandı: söz yeniden istek olarak gider");
    }
  });
});

describe("ajan kartDurumu yerine başka araç çağırırsa", () => {
  const BEKLE = { "bir kez sorulan kart": 1, "iki kez sorulan kart, ilk soruda": 2 } as const;
  for (const [ad, gereken] of Object.entries(BEKLE))
    for (const arac of ["panelAsistani", "kasadan_cikan_ekle"])
      test(`${ad}; ${arac}: evet en çok ${gereken + 2}, hayır 3 basışta biter`, async () => {
        for (const soz of ["evet", "hayır"]) {
          const s = await kur(BEKLEYEN[ad as keyof typeof BEKLE]);
          s.yanitla(() => EKSIK);
          await iste(s, "borcumuz ne kadar", arac);
          await s.ilerlet(6_000);
          let basis = 0;
          while (s.kart(1)?.status === "pending" && basis < 9) {
            basis++;
            await s.soyle(soz);
            s.arac(arac, { basis });
            await s.ilerlet(6_000);
          }
          assert.ok(basis <= (soz === "evet" ? gereken + 2 : 3), `${soz}: ${basis}`);
          assert.equal(s.kart(0)?.status, "pending");
        }
      });
});

test("ajan aynı aracı aynı girdiyle yeniden çağırırsa kişi önceki kartın sorusunu duyar: evet bekleyen kartı yazmaz, sorusunu yineler", async () => {
  const s = sahteSes();
  s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, g.arac === "mal_girisi_ekle" ? { sinif: "ikiKez", subject: "Yulaf sütü" } : { sinif: "birKez", subject: "Mocha" }) }));
  await s.soyle("yulaf geldi üç litre, bir de iki mocha zayi yaz");
  for (const arac of ["mal_girisi_ekle", "zayi_ikram_ekle"]) {
    s.arac(arac, { n: 1 });
    await s.ilerlet(2_000);
  }
  const yine = s.arac("mal_girisi_ekle", { n: 1 });
  await s.ilerlet(2_000);
  assert.match(yine.yanit!.soyle, /^Mal girişi: Yulaf sütü/);
  assert.equal(s.istekler.length, 2, "yinelenen çağrı yeni istek değildir");
  assert.match((await de(s, "evet")).soyle, /^Zayi ya da ikram: Mocha, Marina\. Ekranda hazır, yapayım mı/);
  assert.deepEqual(s.yazilan, []);
  await de(s, "evet");
  assert.deepEqual(s.yazilan, ["onay:zayi_ikram_ekle"]);
});

test("aynı aracın yinelenmesi arada başka soru yoksa bir şey değiştirmez: ilk evet yazar", async () => {
  const s = sahteSes();
  s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez", subject: "Mocha" }) }));
  await s.soyle("iki mocha zayi");
  for (let i = 0; i < 2; i++) {
    s.arac("zayi_ikram_ekle", { n: 1 });
    await s.ilerlet(2_000);
  }
  await de(s, "evet");
  assert.deepEqual(s.yazilan, ["onay:zayi_ikram_ekle"]);
});

describe("yanıtı geciken istek", () => {
  const asili = () => new Promise<never>(() => {});

  test("süresi dolunca sonucu belirsiz söylenir, sıradaki iş başlar ve bekleyen kart sözle bitirilebilir", async () => {
    for (const dil of ["tr", "en"] as const) {
      const k = soyleMetin(dil);
      const s = sahteSes({ dil });
      s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez", subject: "Mocha" }) }));
      await iste(s, "iki mocha zayi", "zayi_ikram_ekle");
      s.yanitla(asili);
      await s.soyle("iki yüz lira kasadan çıktı");
      const c = s.arac("kasadan_cikan_ekle");
      await s.ilerlet(20_000);
      const evet = dil === "tr" ? "evet" : "yes";
      assert.equal((await de(s, evet)).soyle, k.istekSuruyor);
      await s.ilerlet(6_000);
      assert.deepEqual(c.yanit, { durum: "suruyor", soyle: k.suruyor(k.istek) });
      await de(s, evet);
      await de(s, evet);
      assert.deepEqual(s.yazilan, ["onay:zayi_ikram_ekle"]);
      s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac) }));
      assert.equal((await iste(s, "latte bitti", "urun_tukendi_yap"))?.durum, "yapildi");
    }
  });

  test("kartı sonradan gelirse ekranda görünür, kendiliğinden uygulanmaz ve sorulmadan evet sayılmaz", async () => {
    for (const sinif of ["hemen", "birKez"] as const) {
      const s = sahteSes();
      let gel = () => {};
      s.yanitla((g) => new Promise((f) => void (gel = () => f({ tur: "kart", kart: sesKarti(g.arac, { sinif, subject: "Mocha" }) }))));
      await s.soyle("iki mocha zayi");
      s.arac("zayi_ikram_ekle");
      await s.ilerlet(27_000);
      assert.equal(s.kartSayisi(), 0);
      gel();
      await s.ilerlet(2_000);
      assert.equal(s.kart()?.status, "pending");
      assert.match((await de(s, "evet")).soyle, /^Zayi ya da ikram: Mocha/);
      assert.deepEqual(s.yazilan, []);
      await de(s, "evet");
      assert.deepEqual(s.yazilan, ["onay:zayi_ikram_ekle"]);
    }
  });

  test("asılı kalan hayırdan sonra başka iş soru sorduysa evet vazgeçilen kartı yazmaz", async () => {
    const s = sahteSes();
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez", subject: "Mocha" }) }));
    await iste(s, "iki mocha zayi", "zayi_ikram_ekle");
    s.yavasla(40_000);
    s.reddet.add("vazgec");
    await s.soyle("vazgeç");
    const c = s.arac("kartDurumu");
    await s.ilerlet(27_000);
    assert.equal(c.yanit?.durum, "suruyor");
    s.yanitla(() => EKSIK);
    await iste(s, "iki yüz lira kasadan çıktı", "kasadan_cikan_ekle");
    await s.ilerlet(15_000);
    assert.equal(s.kart()?.status, "pending", "vazgeçme sonuçsuz kaldı, kart beklemeye döndü");
    s.yavasla(AG_MS);
    assert.match((await de(s, "evet")).soyle, /^Zayi ya da ikram: Mocha/);
    assert.deepEqual(s.yazilan, []);
  });

  test("eksik bilgi sonradan gelirse cümlesi ekrana yazılır; yazılı asistanın asılı isteği de sırayı bırakır", async () => {
    const s = sahteSes({ kopru: asili });
    let gel = () => {};
    s.yanitla(() => new Promise((f) => void (gel = () => f(EKSIK))));
    await s.soyle("iki yüz lira kasadan çıktı");
    s.arac("kasadan_cikan_ekle");
    await s.ilerlet(27_000);
    gel();
    await s.ilerlet(1_000);
    assert.ok(s.ekranda.includes("Aylık harcamalara da yazayım mı?"));
    await s.soyle("borcumuz ne kadar");
    s.arac("panelAsistani");
    await s.ilerlet(112_000);
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac) }));
    assert.equal((await iste(s, "latte bitti", "urun_tukendi_yap"))?.durum, "yapildi");
    assert.equal(s.istekler.at(-1)?.temiz, false, "asılı kalan iş dış metin okumuş olabilir");
  });
});

test("eski sorunun Evet ya da Hayır seçeneğine dokunmak sonradan sorulan kartı onaylamaz ve kapatmaz, o soruya yanıttır", async () => {
  for (const deger of ["evet", "hayır"]) {
    const s = sahteSes();
    s.yanitla(() => SORU);
    await iste(s, "iki yüz lira kasadan çıktı", "kasadan_cikan_ekle");
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez", subject: "Mocha" }) }));
    await iste(s, "iki mocha zayi", "zayi_ikram_ekle");
    await s.ilerlet(2_000);
    s.yanitla(() => EKSIK);
    s.o.sec(s.sorular[0], deger);
    s.arac("kasadan_cikan_ekle", { harcamalaraYaz: true });
    await s.ilerlet(3_500);
    assert.deepEqual(s.yazilan, []);
    assert.equal(s.kart()?.status, "pending");
    assert.equal(s.istekler.at(-1)?.soz, deger);
  }
});

test("hayır, kart açılmadan başladıysa kartı kapatmaz: sorusu sorulur", async () => {
  const s = sahteSes();
  s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez", subject: "Mocha" }) }));
  await s.soyle("iki mocha zayi");
  s.arac("zayi_ikram_ekle");
  s.o.bas();
  await s.ilerlet(1_200);
  s.o.birak();
  await s.ilerlet(300);
  s.o.dokum("hayır");
  const c = s.arac("kartDurumu");
  await s.ilerlet(3_500);
  assert.equal(s.kart()?.status, "pending");
  assert.match(c.yanit!.soyle, /^Zayi ya da ikram: Mocha/);
  await de(s, "hayır");
  assert.equal(s.kart()?.status, "cancelled");
});

test("evet aç, kapatan işin kartını onaylamaz; açan işinkini onaylar", async () => {
  for (const [arac, yazilan] of [["urun_tukendi_yap", []], ["urun_satisa_ac", ["onay:urun_satisa_ac"]]] as const) {
    const s = sahteSes();
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez" }) }));
    await iste(s, "latte", arac);
    await s.ilerlet(2_000);
    await de(s, "evet aç");
    assert.deepEqual(s.yazilan, yazilan);
  }
});

describe("iş sürerken geri al", () => {
  const ekle = (s: Ses, ad: string) => {
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { subject: ad }) }));
    return iste(s, `${ad} bitti`, "urun_tukendi_yap", { urun: ad });
  };

  test("istek yoldaysa önceki iş geri alınmaz, iş bitince alınır", async () => {
    for (const dil of ["tr", "en"] as const) {
      const s = sahteSes({ dil });
      await ekle(s, "Latte");
      let coz = (_: IslemYaniti) => {};
      s.yanitla((g) => new Promise((f) => void (coz = () => f({ tur: "kart", kart: sesKarti(g.arac, { subject: "Mocha" }) }))));
      await iste(s, "mocha da bitti", "urun_tukendi_yap", { urun: "Mocha" });
      const d = await de(s, dil === "tr" ? "geri al" : "undo");
      assert.deepEqual(s.yazilan, ["hemen:urun_tukendi_yap"]);
      assert.equal(d.soyle, soyleMetin(dil).sonIsSuruyor);
      assert.equal(d.durum, "suruyor");
      coz(EKSIK);
      await s.ilerlet(2_000);
    }
  });

  test("son kart çalışıyorsa önceki iş geri alınmaz", async () => {
    const s = sahteSes();
    await ekle(s, "Latte");
    s.yavasla(8_000);
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { subject: "Mocha" }) }));
    await s.soyle("mocha da bitti");
    s.arac("urun_tukendi_yap", { urun: "Mocha" });
    await s.ilerlet(2_500);
    assert.equal(s.kart()?.status, "running");
    const d = await de(s, "geri al");
    assert.equal(d.soyle, m.sonIsSuruyor);
    await s.ilerlet(8_000);
    assert.equal(s.kart(0)?.status, "done");
    assert.equal(s.kart(1)?.status, "done");
    s.yavasla(AG_MS);
    assert.match((await de(s, "geri al")).soyle, /^Geri aldım\. Tükendi: Mocha/);
    assert.equal(s.kart(0)?.status, "done");
  });

  test("söz, kart açmadan dönen iş yoldayken başladıysa önceki iş yalnız adıyla söylenir", async () => {
    const s = sahteSes();
    await ekle(s, "Latte");
    s.yanitla(() => EKSIK);
    await s.soyle("bir şey daha bitti");
    await s.ilerlet(700);
    s.arac("urun_tukendi_yap");
    await s.ilerlet(50);
    const d = await de(s, "geri al");
    assert.deepEqual(s.yazilan, ["hemen:urun_tukendi_yap"]);
    assert.equal(d.soyle, "Yapıldı. Tükendi: Latte, Marina. Geri almak için geri al deyin.");
    assert.match((await de(s, "geri al")).soyle, /^Geri aldım\. Tükendi: Latte/);
  });

  test("son işin sonucu belli değilse eskisi geri alınmaz, belirsizliği söylenir", async () => {
    const s = sahteSes();
    await ekle(s, "Latte");
    await ekle(s, "Mocha");
    const son = s.kart()!;
    s.guncelle(son.card.id, { ...son, status: "unknown" });
    assert.match((await de(s, "geri al")).soyle, /^Tükendi: Mocha, Marina\. Sonucu belli değil/);
    assert.equal(s.kart(0)?.status, "done");
  });
});

describe("sunucu reddedince", () => {
  test("geri alınamadığı söylenir, 'yapıldı, geri al deyin' denmez", async () => {
    for (const dil of ["tr", "en"] as const) {
      const s = sahteSes({ dil });
      await iste(s, "latte bitti", "urun_tukendi_yap");
      s.reddet.add("geri");
      for (let i = 0; i < 2; i++) {
        const d = await de(s, dil === "tr" ? "geri al" : "undo");
        assert.match(d.soyle, dil === "tr" ? /^Geri alınamadı\. Tükendi: Latte, Marina\. Nedeni ekranda\.$/ : /^It couldn’t be undone\. Sold out: Latte, Marina\. The reason is on screen\.$/);
      }
      s.reddet.clear();
      assert.match((await de(s, dil === "tr" ? "geri al" : "undo")).soyle, dil === "tr" ? /^Geri aldım/ : /^I took it back/);
    }
  });

  test("geri almanın yanıtı gelmezse alınamadı denmez, sonucunun belli olmadığı söylenir", async () => {
    const s = sahteSes();
    await iste(s, "latte bitti", "urun_tukendi_yap");
    s.geriYanitsiz(true);
    const d = await de(s, "geri al");
    assert.match(d.soyle, /^Tükendi: Latte, Marina\. Sonucu belli değil/);
    assert.equal(d.durum, "belirsiz");
  });

  test("onay ve kesin yap reddi de söylenir, soru yeni sorulmuş gibi yinelenmez", async () => {
    for (const [b, ret] of [["bir kez sorulan kart", "onay"], ["iki kez sorulan kart, ilk soruda", "onay"], ["iki kez sorulan kart, ikinci soruda", "kesin"]] as const) {
      const s = await kur(BEKLEYEN[b]);
      s.reddet.add(ret);
      const d = await de(s, "evet");
      assert.match(d.soyle, /^Yapılamadı\. (?:Zayi ya da ikram|Mal girişi): Mocha, Marina\. Nedeni ekranda\.$/, b);
      assert.deepEqual(s.yazilan, []);
      assert.equal(s.kart(1)?.status, "pending");
    }
  });
});

describe("sessiz basış", () => {
  const sessiz = async (s: Ses, sure: number) => {
    s.o.bas();
    await s.ilerlet(sure);
    s.o.birak();
    await s.ilerlet(500);
  };

  test("ardından söylenen iş yapılır: döküm sessiz basışa kapılmaz", async () => {
    for (const sure of [350, 450, 700, 900]) {
      const s = sahteSes();
      await sessiz(s, sure);
      const d = await iste(s, "latte bitti", "urun_tukendi_yap");
      assert.equal(d?.durum, "yapildi", `${sure} ms`);
      assert.equal(s.istekler[0]?.soz, "latte bitti");
    }
  });

  test("ardından söylenen evet ilk onaydır ve ikinci soru sesle sorulur", async () => {
    const s = await kur(BEKLEYEN["iki kez sorulan kart, ilk soruda"]);
    await sessiz(s, 450);
    const d = await de(s, "evet");
    assert.match(d.soyle, /^Mal girişi: Mocha, Marina\. Kesin yapayım mı/);
    assert.deepEqual(s.yazilan, []);
  });

  test("hangi basışın olduğu belli olmayan döküm iki basışın ilki kadar eskidir: arada sorulan soruya evet sayılmaz", async () => {
    const d = sozDefteri();
    d.bas(0);
    d.birak(500);
    const b = d.bas(1_000);
    d.birak(2_000);
    assert.equal(d.dokum("evet", 2_400)?.no, b);
    assert.equal(d.soz(b)?.basladi, 0);

    const s = sahteSes();
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez" }) }));
    await s.soyle("iki latte zayi");
    s.arac("zayi_ikram_ekle");
    await s.ilerlet(700);
    s.o.bas(); // kart daha açılmadı
    await s.ilerlet(450);
    s.o.birak();
    await s.ilerlet(900);
    assert.equal(s.kart()?.status, "pending");
    await s.soyle("evet", { sure: 700 });
    await s.ilerlet(3_500);
    assert.deepEqual(s.yazilan, []);
  });

  test("dökümü gelmeyen basış sürerken kart ikinci soruya geçtiyse 'alamadım' değil kartın sorusu söylenir", async () => {
    const s = await kur(BEKLEYEN["iki kez sorulan kart, ilk soruda"]);
    await sessiz(s, 450);
    s.o.bas();
    await s.ilerlet(900);
    s.o.dokum("evet"); // düğme basılıyken geldi: önceki basışın
    await s.ilerlet(1_500);
    s.o.birak();
    const c = s.arac("kartDurumu");
    await s.ilerlet(5_000);
    assert.equal(s.kumanda(1).ikinci, true);
    assert.match(c.yanit!.soyle, /^Mal girişi: Mocha, Marina\. Kesin yapayım mı/);
  });
});

test("yeniden bağlanınca geri al: önceki işin kartına yollar", () => {
  assert.equal(m.geriYok, "Bu görüşmede geri alınacak iş yok. Önceki işi ekrandaki kartından geri alabilirsiniz.");
  assert.equal(soyleMetin("en").geriYok, "There’s nothing to undo in this conversation. You can undo an earlier job from its card on screen.");
});

test("reddedilen işin 'yapılamadı'sı yeni kartın sorusundan sonra duyulduysa sonraki evet yeni kartı onaylamaz, sorusu adıyla yinelenir", async () => {
  const s = sahteSes();
  s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez", subject: (g.girdi as { urun: string }).urun }) }));
  await iste(s, "iki latte zayi", "zayi_ikram_ekle", { urun: "Latte" });
  // Sunucu onayı geç reddeder; kişi beklemeden başka iş ister, onun kartı önce açılır
  s.reddet.add("onay");
  s.yavasla(6_000);
  await s.soyle("evet");
  const gec = s.arac("kartDurumu");
  await s.ilerlet(1_000);
  await s.soyle("iki de mocha zayi");
  const yeni = s.arac("zayi_ikram_ekle", { urun: "Mocha" });
  await s.ilerlet(9_000);
  s.reddet.clear();
  s.yavasla(AG_MS);
  assert.match(yeni.yanit!.soyle, /Mocha, Marina\. Ekranda hazır, yapayım mı\?$/);
  assert.equal(gec.yanit!.soyle, "Yapılamadı. Zayi ya da ikram: Latte, Marina. Nedeni ekranda.");
  const d = await de(s, "evet");
  assert.match(d.soyle, /Mocha, Marina\. (Ekranda hazır, yapayım mı\?|Henüz yapılmadı)/);
  assert.deepEqual(s.yazilan, []);
  assert.equal((await de(s, "evet")).durum, "yapildi");
  assert.equal(s.kart(1)?.status, "done");
});
