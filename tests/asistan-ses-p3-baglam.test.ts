// Onay sözünün bağlamı (docs/ASISTAN-SES.md › Sesle iş yapma): "evet" yalnız son sorulan karta sayılır, ikinci kart ilkini sessizce
// kapatmaz, "geri al" geri alınabilen son işi bulur, yazılı görüşmede olmayan düğme anlatılmaz.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { onaySozu } from "../src/lib/asistan-ses/onay-sozu";
import { soyleMetin } from "../src/lib/asistan-ses/soyle-metin";
import { sozDefteri } from "../src/lib/asistan-ses/soz-defteri";
import { AG_MS, sahteSes, sesKarti } from "./helpers/sahte-ses";

const m = soyleMetin("tr");
type Ses = ReturnType<typeof sahteSes>;

/** Söz söylenir, ajan kartın durumunu sorar; dönen cümle */
async function de(s: Ses, metin: string) {
  await s.soyle(metin);
  const c = s.arac("kartDurumu");
  await s.ilerlet(3_500);
  return c.yanit!;
}
/** Söz söylenir, ajan kart ister */
async function iste(s: Ses, metin: string, arac: string, girdi: unknown = {}) {
  await s.soyle(metin);
  const c = s.arac(arac, girdi);
  await s.ilerlet(3_500);
  return c.yanit!;
}

describe("evet yalnız son sorulan soruya sayılır", () => {
  test("bir kez sorulan kart: araya giren sözden sonraki evet kartı yazmaz, soru adıyla yinelenir, sonraki evet yazar", async () => {
    const s = sahteSes();
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez", subject: "Çay al" }) }));
    await iste(s, "çay al hatırlatıcısı eklesek mi acaba", "hatirlatici_ekle");
    // Araya giren söz başka konuda; ajan kendi sunucu aracıyla ilgilenir ve kendi sorusunu sorar
    await s.soyle("ayran için altmış lira öner");
    await s.ilerlet(4_000);
    const d = await de(s, "evet");
    assert.deepEqual(s.yazilan, []);
    assert.equal(d.durum, "onay_bekliyor");
    assert.equal(d.soyle, "Ödeme hatırlatıcısı: Çay al, Marina. Ekranda hazır, yapayım mı?");
    await de(s, "evet");
    assert.deepEqual(s.yazilan, ["onay:hatirlatici_ekle"]);
  });

  test("ikinci soruda bekleyen mal girişi: araya giren sözden sonra evet de kesin yap da yazmaz", async () => {
    for (const soz of ["evet", "kesin yap"]) {
      const s = sahteSes();
      s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "ikiKez", subject: "Süt", branch: "Tuzla", soz: { miktar: { sayi: "12", birim: "LT" } } }) }));
      await iste(s, "on iki litre süt geldi", "mal_girisi_ekle");
      assert.equal((await de(s, "evet")).durum, "ikinci_onay_bekliyor");
      await s.soyle("bugünkü ciro kaç");
      await s.ilerlet(4_000);
      const d = await de(s, soz);
      assert.deepEqual(s.yazilan, [], soz);
      assert.equal(d.durum, "ikinci_onay_bekliyor");
      assert.match(d.soyle, /^Mal girişi: Süt, 12 litre, Tuzla\. Kesin yapayım mı\?/);
      await de(s, soz);
      assert.deepEqual(s.yazilan, ["kesin:mal_girisi_ekle"], soz);
    }
  });

  test("kartın sorusu yinelenmedikçe evet kaç kez söylense yazmaz; yinelenen soru duyulmadan başlayan evet de", async () => {
    const s = sahteSes();
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez" }) }));
    await iste(s, "iki latte zayi", "zayi_ikram_ekle");
    await s.soyle("yarın hava nasıl");
    await s.ilerlet(4_000);
    // Ajan hiç araç çağırmadı: kartın sorusu söylenmedi
    for (let i = 0; i < 3; i++) {
      await s.soyle("evet");
      await s.ilerlet(4_000);
    }
    assert.deepEqual(s.yazilan, []);
    await s.soyle("evet");
    const d = s.arac("kartDurumu");
    await s.ilerlet(300);
    s.o.bas(); // yanıt daha dönmedi
    await s.ilerlet(1_000);
    assert.equal(d.yanit?.durum, "onay_bekliyor");
    s.o.birak();
    await s.ilerlet(300);
    s.o.dokum("evet");
    await s.ilerlet(3_500);
    assert.deepEqual(s.yazilan, []);
  });

  test("kart bekliyor cümlesi de sorudur: işin adını söyler, sonraki evet sayılır", async () => {
    const s = sahteSes();
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez" }) }));
    await iste(s, "iki latte zayi", "zayi_ikram_ekle");
    const d = await de(s, "tamam");
    assert.match(d.soyle, /^Zayi ya da ikram: Latte, Marina\. Henüz yapılmadı/);
    await de(s, "evet");
    assert.deepEqual(s.yazilan, ["onay:zayi_ikram_ekle"]);
  });

  test("ekrandaki düğme araya giren sözden etkilenmez; ekrandan açılan ikinci soru yeni sorudur", async () => {
    const s = sahteSes();
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "ikiKez" }) }));
    await iste(s, "on iki litre süt geldi", "mal_girisi_ekle");
    await s.soyle("bugünkü ciro kaç");
    await s.ilerlet(4_000);
    void s.kumanda().onayla();
    await s.ilerlet(3_000);
    await de(s, "evet");
    assert.deepEqual(s.yazilan, ["kesin:mal_girisi_ekle"]);
  });

  test("hayır araya giren sözden sonra da kartı kapatır", async () => {
    const s = sahteSes();
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez" }) }));
    await iste(s, "iki latte zayi", "zayi_ikram_ekle");
    await s.soyle("bugünkü ciro kaç");
    await s.ilerlet(4_000);
    await de(s, "vazgeç boşver");
    assert.equal(s.kart()?.status, "cancelled");
  });
});

describe("aynı türden ikinci iş", () => {
  test("konusu aynıysa eski kart kapanır ve bu söylenir", async () => {
    for (const dil of ["tr", "en"] as const) {
      const s = sahteSes({ dil });
      s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "ikiKez", subject: "Bakım & onarım" }) }));
      await iste(s, dil === "tr" ? "bakım için 451 lira harcama ekle" : "add 451 lira for bakım", "harcama_ekle", { tutar: 451 });
      const d = await iste(s, dil === "tr" ? "bir de bakım için 452 lira harcama ekle" : "and add 452 lira for bakım", "harcama_ekle", { tutar: 452 });
      assert.equal(s.kart(0)?.status, "cancelled");
      assert.ok(d.soyle.startsWith(dil === "tr" ? "Önceki kart kapandı. Aylık harcama:" : "The previous card was closed. Monthly spending:"), d.soyle);
    }
  });

  test("konusu başkaysa eski kart ekranda bekler, söylenir; evet yalnız sonuncuyu onaylar", async () => {
    const s = sahteSes();
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez", subject: (g.girdi as { urun: string }).urun }) }));
    await iste(s, "iki latte zayi", "zayi_ikram_ekle", { urun: "Latte" });
    const d = await iste(s, "iki de mocha zayi", "zayi_ikram_ekle", { urun: "Mocha" });
    assert.equal(s.kart(0)?.status, "pending");
    assert.equal(d.soyle, `${m.digerKart.trim()} Zayi ya da ikram: Mocha, Marina. Ekranda hazır, yapayım mı?`);
    await de(s, "evet");
    assert.equal(s.kart(1)?.status, "done");
    assert.equal(s.kart(0)?.status, "pending");
    await de(s, "evet");
    assert.equal(s.kart(0)?.status, "pending", "eski kart sözle onaylanmaz");
    assert.equal(s.yazilan.length, 1);
  });
});

describe("geri al", () => {
  test("geri alınabilen son işi bulur: arada vazgeçilen kart ve geri alınmış iş atlanır", async () => {
    const s = sahteSes();
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { subject: (g.girdi as { urun: string }).urun, sinif: (g.girdi as { urun: string }).urun === "Mocha" ? "birKez" : "hemen" }) }));
    await iste(s, "latte bitti", "urun_tukendi_yap", { urun: "Latte" });
    await iste(s, "cappuccino bitti", "urun_tukendi_yap", { urun: "Cappuccino" });
    await iste(s, "mocha da bitti sanki", "urun_tukendi_yap", { urun: "Mocha" });
    await de(s, "vazgeç");
    assert.match((await de(s, "geri al")).soyle, /^Geri aldım\. Tükendi: Cappuccino/);
    const d = await de(s, "geri al");
    assert.match(d.soyle, /^Geri aldım\. Tükendi: Latte/);
    assert.equal(d.durum, "geri_alindi");
    assert.equal((await de(s, "geri al")).soyle, m.geriYok);
  });

  test("hiç iş yapılmadıysa geri alınacak iş yoktur", async () => {
    const s = sahteSes();
    assert.equal((await de(s, "geri al")).soyle, m.geriYok);
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez" }) }));
    await iste(s, "iki latte zayi", "zayi_ikram_ekle");
    await de(s, "vazgeç");
    assert.equal((await de(s, "geri al")).soyle, m.geriYok);
  });

  test("öndeki dolgu sözler geri almayı engellemez; olumsuzu ve adlısı işletmez, ne yapılacağını söyler", async () => {
    for (const x of ["ay yanlış oldu, geri al", "pardon geri al", "yok yok geri al", "dur şunu geri al", "oops, undo", "wait, undo that", "sorry undo it", "geri al"]) assert.equal(onaySozu(x), "geriAl", x);
    for (const x of ["geri alma", "sakın geri al", "limonatayı geri al", "don't undo", "geri al deme", "geri al ama latteyi bırak", "ay ay yanlış oldu pardon dur yok hayır geri al"]) assert.equal(onaySozu(x), null, x);
    const s = sahteSes();
    await iste(s, "limonata bitti", "urun_tukendi_yap");
    const d = await de(s, "limonatayı geri al");
    assert.equal(d.soyle, m.sesli.geriAlinmadi);
    assert.deepEqual(s.yazilan, ["hemen:urun_tukendi_yap"]);
    assert.match((await de(s, "ay yanlış oldu geri al")).soyle, /^Geri aldım/);
  });

  test("iki vazgeçme sözü yan yana da vazgeçmedir", () => {
    for (const x of ["vazgeç boşver", "hayır boş ver", "iptal et vazgeçtim", "no cancel that", "stop, never mind"]) assert.equal(onaySozu(x), "hayir", x);
    for (const x of ["vazgeç de yap", "evet vazgeç", "vazgeç evet", "hayır evet", "iptal etme"]) assert.equal(onaySozu(x), null, x);
  });
});

describe("son onayı ekrandan olan kart", () => {
  test("bekliyor cümlesi evet dedirtmez, ekrana yollar", async () => {
    const s = sahteSes();
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "ikiKez", subject: "Latte M" }) }));
    await iste(s, "latteyi yüz otuz yap", "urun_fiyati_degistir");
    assert.match((await de(s, "tamam")).soyle, /yalnız evet ya da hayır/, "ilk onay sesle");
    await de(s, "evet");
    const d = await de(s, "oldu mu");
    assert.equal(d.soyle, "Satış fiyatı değişikliği: Latte M, Marina. Henüz yapılmadı, son onay ekrandan: kartı kontrol edip Kesin yap'a dokunun.");
  });
});

describe("yazılı görüşme", () => {
  test("olmayan konuşma düğmesi anlatılmaz (iki dil)", async () => {
    for (const dil of ["tr", "en"] as const) {
      const s = sahteSes({ dil, kanal: "yazili" });
      const yaz = async (metin: string, arac: string, girdi: unknown = {}) => {
        s.o.yaz(metin);
        const c = s.arac(arac, girdi);
        await s.ilerlet(3_500);
        return c.yanit!.soyle;
      };
      s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "ikiKez" }) }));
      const [say, oldu, evet] = dil === "tr" ? ["süt sayımı on iki", "tamam mı", "evet"] : ["count twelve for the milk", "is that done", "yes"];
      const sozler = [await yaz(say, "sayim_miktari"), await yaz(oldu, "kartDurumu"), await yaz(evet, "kartDurumu")];
      s.o.yaz(evet);
      sozler.push(await s.ilerlet(3_500).then(() => s.kart()!.status));
      const e = soyleMetin(dil);
      for (const x of [...sozler, ...Object.values(e.yazili).map((v) => (typeof v === "string" ? v : v("X")))]) assert.doesNotMatch(x, dil === "tr" ? /düğme|basıp|basılı|deyin/i : /button|press|\bsay\b/i, x);
      assert.match(sozler[2]!, dil === "tr" ? /evet yazın/ : /type yes/);
    }
  });
});

describe("kısa dokunuş", () => {
  test("söz sığmayacak kadar kısa basış dökümü kapmaz", async () => {
    for (const ara of [300, 500, 700]) {
      const s = sahteSes();
      s.o.bas();
      await s.ilerlet(150);
      s.o.birak();
      await s.ilerlet(ara);
      await s.soyle("latte bitti", { sure: 1_200, gec: 700 });
      const c = s.arac("urun_tukendi_yap");
      await s.ilerlet(AG_MS * 2 + 3_000);
      assert.equal(c.yanit?.durum, "yapildi", `${ara} ms`);
      assert.equal(s.istekler[0].soz, "latte bitti");
    }
  });

  test("gerçek sözün hemen ardından gelen kısa dokunuş da sözü düşürmez", async () => {
    const d = sozDefteri();
    const no = d.bas(0);
    d.birak(1_000);
    d.bas(1_200);
    assert.equal(d.birak(1_350), null);
    assert.equal(d.dokum("latte bitti", 1_900)?.no, no);
    assert.equal(d.son()?.no, no);
  });
});

describe("açık kart ve etkinlik", () => {
  test("bu oturumun sözle onaylanabilecek kartı: açılınca kimliği, bitince ve yeni oturumda boş", async () => {
    const s = sahteSes();
    assert.equal(s.o.acikKart(), null);
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez" }) }));
    await iste(s, "iki latte zayi", "zayi_ikram_ekle");
    assert.equal(s.o.acikKart(), s.kart()!.card.id);
    await de(s, "hayır");
    assert.equal(s.o.acikKart(), null);
  });

  test("kişi bir şey sorduysa ve ajan daha yanıtlamadıysa etkinlik bildirilmez; ajan konuşup susunca bildirilir", async () => {
    const s = sahteSes();
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "birKez" }) }));
    await iste(s, "iki latte zayi", "zayi_ikram_ekle");
    s.o.konusuyor(true);
    await s.ilerlet(2_000);
    s.o.konusuyor(false);
    await s.ilerlet(6_000);
    assert.equal(s.o.canliTut(), true, "ajan sustu, kart bekliyor");
    await s.soyle("bugünkü ciro kaç");
    for (let i = 0; i < 20; i++) {
      await s.ilerlet(1_000);
      assert.equal(s.o.canliTut(), false, `${i + 1}. sn: ajan düşünüyor`);
    }
    s.o.konusuyor(true);
    await s.ilerlet(2_000);
    s.o.konusuyor(false);
    await s.ilerlet(6_000);
    assert.equal(s.o.canliTut(), true);
  });
});
