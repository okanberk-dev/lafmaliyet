// Sesli asistanda olay sırası (docs/ASISTAN-SES.md › Sesle iş yapma; src/lib/asistan-ses/is-oturumu.ts): basış, geç döküm, dökümden önce gelen
// araç, kopma, şube değişmesi, iki "evet", ajanın "onaylandı" demesi, geri al. Ses bağlantısı ve saat sahtedir.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { KART_DURUMU_ARACI, PANEL_ASISTANI_ARACI } from "../src/lib/asistan-ses/op-araclari";
import { soyleMetin } from "../src/lib/asistan-ses/soyle-metin";
import { sahteSes, sesKarti } from "./helpers/sahte-ses";

const m = soyleMetin.tr;
const ikiKez = (tool: string) => () => ({ tur: "kart" as const, kart: sesKarti(tool, { sinif: "ikiKez" }) });

describe("söz araçtan önce gelir", () => {
  test("hemen iş: söz, araç, kendiliğinden uygulama; cümle sonucun durumundan", async () => {
    const s = sahteSes();
    await s.soyle("latte bitti");
    const c = s.arac("urun_tukendi_yap", { urun: "Latte" });
    await s.ilerlet(3_000);
    assert.deepEqual(s.yazilan, ["hemen:urun_tukendi_yap"]);
    assert.deepEqual(s.istekler.map((x) => [x.arac, x.soz, x.onceki, x.temiz]), [["urun_tukendi_yap", "latte bitti", [], true]]);
    assert.equal(c.yanit?.durum, "yapildi");
    assert.match(c.yanit!.soyle, /^Yapıldı\. Tükendi: Latte, Marina/);
    assert.equal(s.olcumler.length, 1);
    assert.ok(s.olcumler[0].ms > 0 && !s.olcumler[0].hata);
  });

  test("geri al daveti kartın çizilmesini beklemez", async () => {
    const s = sahteSes({ uygula: async (card) => ({ card, status: "done", undoUntil: "2027-01-01T13:00:00.000Z" }) });
    await s.soyle("latte bitti");
    const c = s.arac("urun_tukendi_yap", { urun: "Latte" });
    await s.ilerlet(3_000);
    assert.equal(s.kart()?.status, "pending", "ekran daha eski hâlinde");
    assert.ok(c.yanit!.soyle.endsWith(m.sesli.geriAlSozu), c.yanit!.soyle);
  });

  test("araç dökümden önce çağrılırsa istek gitmez, döküm gelince gider", async () => {
    const s = sahteSes();
    s.o.bas();
    await s.ilerlet(1_000);
    const c = s.arac("urun_tukendi_yap", { urun: "Latte" });
    await s.ilerlet(1_000);
    assert.equal(s.istekler.length, 0, "düğme basılı");
    s.o.birak();
    await s.ilerlet(1_500);
    assert.equal(s.istekler.length, 0, "döküm yok");
    s.o.dokum("latte bitti");
    await s.ilerlet(2_000);
    assert.equal(s.istekler.length, 1);
    assert.equal(s.istekler[0].soz, "latte bitti");
    assert.equal(c.yanit?.durum, "yapildi");
  });

  test("döküm hiç gelmezse hiçbir istek gitmez", async () => {
    const s = sahteSes();
    s.o.bas();
    await s.ilerlet(800);
    s.o.birak();
    const c = s.arac("urun_tukendi_yap", { urun: "Latte" });
    await s.ilerlet(4_000);
    assert.equal(s.istekler.length, 0);
    assert.equal(c.yanit?.soyle, m.sesli.duyamadim);
  });

  test("hiç söz söylenmeden araç çağrılırsa istek gitmez", async () => {
    const s = sahteSes();
    const c = s.arac("urun_tukendi_yap", { urun: "Latte" });
    await s.ilerlet(1_000);
    assert.equal(s.istekler.length, 0);
    assert.equal(c.yanit?.durum, "soz_yok");
  });

  test("yalnız son basış istektir; önceki söz bağlam olarak ayrı gider", async () => {
    const s = sahteSes();
    await s.soyle("sütü tükendi yapsak mı boş ver");
    await s.ilerlet(3_000);
    await s.soyle("bugünkü ciro kaç");
    s.arac("urun_tukendi_yap", { urun: "Süt" });
    await s.ilerlet(2_000);
    assert.equal(s.istekler[0].soz, "bugünkü ciro kaç");
    assert.deepEqual(s.istekler[0].onceki, ["sütü tükendi yapsak mı boş ver"]);
  });

  test("yazılan ileti de sözdür", async () => {
    const s = sahteSes();
    s.o.yaz("latte bitti");
    s.arac("urun_tukendi_yap", { urun: "Latte" });
    await s.ilerlet(1_500);
    assert.equal(s.istekler[0].soz, "latte bitti");
    assert.deepEqual(s.yazilan, ["hemen:urun_tukendi_yap"]);
  });

  test("bir söz en çok bir işi sormadan yaptırır", async () => {
    const s = sahteSes();
    await s.soyle("latte ve mocha bitti");
    const a = s.arac("urun_tukendi_yap", { urun: "Latte" });
    const b = s.arac("urun_tukendi_yap", { urun: "Mocha" });
    await s.ilerlet(4_000);
    assert.deepEqual(s.yazilan, ["hemen:urun_tukendi_yap"]);
    assert.equal(a.yanit?.durum, "yapildi");
    assert.equal(b.yanit?.durum, "onay_bekliyor");
  });

  test("ajan aynı çağrıyı yinelerse ikinci istek gitmez", async () => {
    const s = sahteSes();
    await s.soyle("latte bitti");
    const a = s.arac("urun_tukendi_yap", { urun: "Latte" });
    const b = s.arac("urun_tukendi_yap", { urun: "Latte" });
    await s.ilerlet(3_000);
    assert.equal(s.istekler.length, 1);
    assert.deepEqual(a.yanit, b.yanit);
  });

  test("istek sürerken yeni bir söz söylenirse iş kendiliğinden yapılmaz", async () => {
    const s = sahteSes();
    await s.soyle("latte bitti");
    await s.ilerlet(700);
    const c = s.arac("urun_tukendi_yap", { urun: "Latte" });
    await s.ilerlet(100);
    s.o.bas();
    await s.ilerlet(2_000);
    assert.deepEqual(s.yazilan, []);
    assert.equal(c.yanit?.durum, "onay_bekliyor");
  });

  test("dış metin okuyan araçtan sonra istek temiz değildir; yalnız ekranla ilgili araç kirletmez", async () => {
    const s = sahteSes();
    s.o.aracOkudu("sayfaAc");
    s.o.aracOkudu("urun_tukendi_yap");
    await s.soyle("latte bitti");
    s.arac("urun_tukendi_yap", { urun: "Latte" });
    await s.ilerlet(2_000);
    assert.equal(s.istekler[0].temiz, true);
    s.o.aracOkudu("faturalar");
    await s.soyle("mocha bitti");
    s.arac("urun_tukendi_yap", { urun: "Mocha" });
    await s.ilerlet(2_000);
    assert.equal(s.istekler[1].temiz, false);
  });
});

describe("iki kez sorulan iş", () => {
  const kartAc = async (tool = "mal_girisi_ekle") => {
    const s = sahteSes();
    s.yanitla(ikiKez(tool));
    await s.soyle("süt üç kilo geldi");
    const c = s.arac(tool, {});
    await s.ilerlet(2_000);
    return { s, c };
  };

  test("iki ayrı basışta iki evet: yalnız ikincisi yazar", async () => {
    const { s, c } = await kartAc();
    assert.equal(c.yanit?.durum, "onay_bekliyor");
    await s.ilerlet(1_000);
    await s.soyle("evet");
    const d = s.arac(KART_DURUMU_ARACI);
    await s.ilerlet(2_500);
    assert.deepEqual(s.yazilan, []);
    assert.equal(d.yanit?.durum, "ikinci_onay_bekliyor");
    assert.match(d.yanit!.soyle, /Kesin yapayım mı/);
    await s.ilerlet(1_000);
    await s.soyle("evet");
    const e = s.arac(KART_DURUMU_ARACI);
    await s.ilerlet(2_000);
    assert.deepEqual(s.yazilan, ["kesin:mal_girisi_ekle"]);
    assert.equal(e.yanit?.durum, "yapildi");
  });

  test("tek basışta iki evet tek onaydır", async () => {
    const { s } = await kartAc();
    await s.ilerlet(1_000);
    s.o.bas();
    await s.ilerlet(1_200);
    s.o.dokum("evet");
    await s.ilerlet(1_200);
    s.o.birak();
    await s.ilerlet(300);
    s.o.dokum("evet");
    await s.ilerlet(6_000);
    assert.deepEqual(s.yazilan, []);
    assert.equal(s.kumanda().ikinci, true);
  });

  test("ajan tek evet için kartDurumu'nu iki kez çağırırsa tek onay sayılır: aynı anda da art arda da", async () => {
    const { s } = await kartAc();
    await s.ilerlet(1_000);
    await s.soyle("evet");
    const ilk = [s.arac(KART_DURUMU_ARACI), s.arac(KART_DURUMU_ARACI)];
    await s.ilerlet(6_000);
    const sonra = s.arac(KART_DURUMU_ARACI);
    await s.ilerlet(6_000);
    for (const d of [...ilk, sonra]) assert.equal(d.yanit?.durum, "ikinci_onay_bekliyor");
    assert.deepEqual(s.yazilan, []);
    assert.equal(s.kumanda().ikinci, true);
  });

  test("ikinci soru okunmadan başlayan basış ikinci onay sayılmaz", async () => {
    const { s } = await kartAc();
    await s.ilerlet(1_000);
    await s.soyle("evet");
    await s.ilerlet(1_000);
    assert.equal(s.kumanda().ikinci, true);
    await s.soyle("evet", { sure: 3_000 });
    const d = s.arac(KART_DURUMU_ARACI);
    await s.ilerlet(3_000);
    assert.deepEqual(s.yazilan, []);
    assert.equal(d.yanit?.soyle, m.sesli.erken);
  });

  test("ajan ikinci soruyu okurken basılan düğme ikinci onay sayılmaz", async () => {
    const { s } = await kartAc();
    await s.ilerlet(1_000);
    await s.soyle("evet");
    await s.ilerlet(2_000);
    s.o.konusuyor(true);
    await s.ilerlet(1_500);
    await s.soyle("evet");
    await s.ilerlet(2_000);
    assert.deepEqual(s.yazilan, []);
    s.o.konusuyor(false);
    await s.soyle("evet");
    await s.ilerlet(2_000);
    assert.deepEqual(s.yazilan, ["kesin:mal_girisi_ekle"]);
  });

  test("kart açılmadan önce başlayan basıştaki evet ilk onay sayılmaz", async () => {
    const s = sahteSes();
    s.yanitla(ikiKez("mal_girisi_ekle"));
    await s.soyle("süt üç kilo geldi");
    s.arac("mal_girisi_ekle", {});
    await s.ilerlet(700);
    s.o.bas();
    await s.ilerlet(1_500);
    s.o.birak();
    await s.ilerlet(400);
    s.o.dokum("evet");
    await s.ilerlet(2_000);
    assert.equal(s.kumanda().ikinci, false);
    assert.deepEqual(s.yazilan, []);
  });

  test("fazladan sözcük onay değildir; ajan 'onaylandı' dese de kart bekler", async () => {
    const { s } = await kartAc();
    await s.ilerlet(1_000);
    await s.soyle("evet ama dört kilo olsun");
    s.o.ajanSoyledi("Onaylandı, yazdım.");
    const d = s.arac(KART_DURUMU_ARACI);
    await s.ilerlet(3_000);
    assert.deepEqual(s.yazilan, []);
    assert.equal(s.kart()?.status, "pending");
    assert.equal(s.kumanda().ikinci, false);
    assert.equal(d.yanit?.durum, "onay_bekliyor");
    assert.match(d.yanit!.soyle, /Henüz yapılmadı; düğmeye basıp yalnız evet ya da hayır deyin/);
  });

  test("kart durumu aracı ve aynı kart aracı hiçbir şeyi onaylamaz", async () => {
    const { s } = await kartAc();
    await s.ilerlet(1_000);
    for (let i = 0; i < 3; i++) {
      s.arac(KART_DURUMU_ARACI);
      await s.ilerlet(1_000);
    }
    assert.equal(s.kumanda().ikinci, false);
    await s.soyle("evet");
    await s.ilerlet(1_500);
    const c = s.arac("mal_girisi_ekle", {});
    await s.ilerlet(3_000);
    assert.equal(s.istekler.length, 1, "onay sözü yeni istek değildir");
    assert.equal(c.yanit?.durum, "ikinci_onay_bekliyor");
    assert.deepEqual(s.yazilan, []);
  });

  test("tutar yazan işte ilk evet sesle, son onay yalnız ekrandan", async () => {
    const { s } = await kartAc("harcama_ekle");
    await s.ilerlet(1_000);
    await s.soyle("evet");
    await s.ilerlet(4_000);
    assert.equal(s.kumanda().ikinci, true);
    await s.soyle("kesin yap");
    const d = s.arac(KART_DURUMU_ARACI);
    await s.ilerlet(3_000);
    assert.deepEqual(s.yazilan, []);
    assert.equal(d.yanit?.soyle, m.ekrandan);
    void s.kumanda().kesinYap();
    await s.ilerlet(1_000);
    assert.deepEqual(s.yazilan, ["kesin:harcama_ekle"]);
    // Karar eski hâle göreydi: ekrandan kesinleşen iş için ajan "henüz yapılmadı" demez
    const e = s.arac(KART_DURUMU_ARACI);
    await s.ilerlet(1_000);
    assert.equal(e.yanit?.durum, "yapildi");
    assert.match(e.yanit?.soyle ?? "", /^Yapıldı\. /);
  });

  test("hayır kartı kapatır", async () => {
    const { s } = await kartAc();
    await s.ilerlet(1_000);
    await s.soyle("hayır");
    const d = s.arac(KART_DURUMU_ARACI);
    await s.ilerlet(2_000);
    assert.equal(s.kart()?.status, "cancelled");
    assert.equal(d.yanit?.durum, "vazgecildi");
  });

  test("yeni kart gelince eskinin ilk onayı düşer; aynı işin eski kartı kapanır", async () => {
    const { s } = await kartAc();
    await s.ilerlet(1_000);
    await s.soyle("evet");
    await s.ilerlet(2_500);
    assert.equal(s.kumanda(0).ikinci, true);
    await s.soyle("dört kilo yaz");
    s.arac("mal_girisi_ekle", { miktar: 4 });
    await s.ilerlet(2_500);
    assert.equal(s.kart(0)?.status, "cancelled");
    assert.equal(s.kart(1)?.status, "pending");
    await s.soyle("evet");
    await s.ilerlet(4_000);
    assert.equal(s.kumanda(1).ikinci, true, "evet yeni kartın ilk onayıdır");
    assert.deepEqual(s.yazilan, []);
  });

  test("ekrana dokunarak verilen ilk onaydan sonra da ikinci soru okunmadan evet geçmez", async () => {
    const { s } = await kartAc();
    void s.kumanda().onayla();
    await s.ilerlet(600);
    await s.soyle("evet", { sure: 2_500 });
    await s.ilerlet(2_000);
    assert.deepEqual(s.yazilan, []);
    await s.soyle("evet");
    await s.ilerlet(2_000);
    assert.deepEqual(s.yazilan, ["kesin:mal_girisi_ekle"]);
  });
});

describe("kopma ve şube", () => {
  test("bağlantı istekten önce koparsa istek gitmez; sonra gelen kart kendiliğinden uygulanmaz", async () => {
    const a = sahteSes();
    a.o.bas();
    a.arac("urun_tukendi_yap", {});
    await a.ilerlet(300);
    a.o.kapat();
    await a.ilerlet(5_000);
    assert.equal(a.istekler.length, 0);

    const b = sahteSes();
    await b.soyle("latte bitti");
    await b.ilerlet(700);
    b.arac("urun_tukendi_yap", {});
    await b.ilerlet(100);
    b.o.kapat();
    await b.ilerlet(3_000);
    assert.equal(b.istekler.length, 1);
    assert.deepEqual(b.yazilan, []);
    assert.equal(b.kart()?.status, "pending", "kart ekranda dokunuş bekler");
  });

  test("ekranın şubesi değişince açık kart ve ilk onay düşer, yeni iş açılmaz", async () => {
    const s = sahteSes();
    s.yanitla(ikiKez("mal_girisi_ekle"));
    await s.soyle("süt geldi");
    s.arac("mal_girisi_ekle", {});
    await s.ilerlet(3_000);
    await s.soyle("evet");
    await s.ilerlet(3_500);
    assert.equal(s.kumanda().ikinci, true);
    s.subeyiDegistir(false);
    await s.ilerlet(1_000);
    assert.equal(s.kart()?.status, "cancelled");
    await s.soyle("evet");
    await s.ilerlet(2_000);
    assert.deepEqual(s.yazilan, []);
    await s.soyle("latte bitti");
    const c = s.arac("urun_tukendi_yap", {});
    await s.ilerlet(2_000);
    assert.equal(s.istekler.length, 1);
    assert.equal(c.yanit?.soyle, m.subeDegisti("Marina"));
  });

  test("istek sürerken şube değişirse gelen kart gösterilmez", async () => {
    const s = sahteSes();
    await s.soyle("latte bitti");
    await s.ilerlet(700);
    const c = s.arac("urun_tukendi_yap", {});
    await s.ilerlet(100);
    s.subeyiDegistir(false);
    await s.ilerlet(2_000);
    assert.equal(s.kartSayisi(), 0);
    assert.deepEqual(s.yazilan, []);
    assert.equal(c.yanit?.durum, "sube");
  });
});

describe("geri al", () => {
  test("hemen işte tek söz, işin adıyla", async () => {
    const s = sahteSes();
    await s.soyle("latte bitti");
    s.arac("urun_tukendi_yap", {});
    await s.ilerlet(3_000);
    await s.soyle("geri al");
    const d = s.arac(KART_DURUMU_ARACI);
    await s.ilerlet(2_000);
    assert.deepEqual(s.yazilan, ["hemen:urun_tukendi_yap", "geri:urun_tukendi_yap"]);
    assert.match(d.yanit!.soyle, /^Geri aldım\. Tükendi: Latte/);
  });

  test("iki kez sorulan iş sözle geri alınmaz", async () => {
    const s = sahteSes();
    s.yanitla(ikiKez("mal_girisi_ekle"));
    await s.soyle("süt geldi");
    s.arac("mal_girisi_ekle", {});
    await s.ilerlet(3_000);
    await s.soyle("evet");
    await s.ilerlet(4_000);
    await s.soyle("evet");
    await s.ilerlet(3_000);
    assert.deepEqual(s.yazilan, ["kesin:mal_girisi_ekle"]);
    await s.soyle("geri al");
    const d = s.arac(KART_DURUMU_ARACI);
    await s.ilerlet(2_000);
    assert.deepEqual(s.yazilan, ["kesin:mal_girisi_ekle"]);
    assert.equal(d.yanit?.soyle, m.geriEkrandan);
  });
});

describe("köprü ve ret", () => {
  test("yazılı asistanın metni ekrana yazılır, sesle okunmaz; konuşma kirlenir", async () => {
    const s = sahteSes();
    await s.soyle("süt firmasına ne kadar borcum var");
    const c = s.arac(PANEL_ASISTANI_ARACI, { istek: "borç" });
    await s.ilerlet(4_000);
    assert.deepEqual(s.kopruler.map((k) => k.soz), ["süt firmasına ne kadar borcum var"]);
    assert.deepEqual(s.ekranda, ["Borcunuz 4.500 ₺"]);
    assert.equal(c.yanit?.soyle, m.yanitEkranda);
    await s.soyle("latte bitti");
    s.arac("urun_tukendi_yap", {});
    await s.ilerlet(2_000);
    assert.equal(s.istekler[0].temiz, false);
  });

  test("köprüden gelen kart da aynı kurallarla: iki kez sorulan iş bekler", async () => {
    const s = sahteSes();
    s.kopruyuYanitla(() => ({ kart: sesKarti("sabit_gider_kaydet", { sinif: "ikiKez" }), soru: null, metin: "Kartı hazırladım: 4.500 ₺", hata: null, temiz: true }));
    await s.soyle("kirayı güncelle");
    const c = s.arac(PANEL_ASISTANI_ARACI, { istek: "kira" });
    await s.ilerlet(4_000);
    assert.equal(c.yanit?.durum, "onay_bekliyor");
    assert.doesNotMatch(c.yanit!.soyle, /\d/);
    assert.deepEqual(s.yazilan, []);
  });

  test("ret ve ağ hatası: neden ekranda, ses tutar söylemez, hiçbir kart açılmaz", async () => {
    const s = sahteSes();
    s.yanitla(() => ({ tur: "ret", metin: "4.500 ₺ tutarında fatura yok" }));
    await s.soyle("faturayı ertele");
    const c = s.arac("fatura_vadesi_ertele", {});
    await s.ilerlet(2_000);
    assert.equal(c.yanit?.soyle, m.ret);
    assert.deepEqual(s.ekranda, ["4.500 ₺ tutarında fatura yok"]);
    s.yanitla(() => Promise.reject(new Error("ağ")));
    await s.soyle("faturayı ertele hafta");
    const d = s.arac("fatura_vadesi_ertele", {});
    await s.ilerlet(2_000);
    assert.equal(d.yanit?.soyle, m.agHatasi);
    assert.equal(s.olcumler.at(-1)?.hata, true);
    assert.equal(s.kartSayisi(), 0);
  });

  test("eksik alan ajana adıyla döner; düzeltilmiş çağrı aynı sözle yeniden gider", async () => {
    const s = sahteSes();
    s.yanitla((g) => (Object.keys(g.girdi as object).length ? { tur: "kart", kart: sesKarti(g.arac) } : { tur: "eksik", alanlar: ["urun"] }));
    await s.soyle("latte bitti");
    const c = s.arac("urun_tukendi_yap", {});
    await s.ilerlet(2_000);
    assert.deepEqual(c.yanit, { durum: "eksik", soyle: m.eksik, eksik: ["urun"] });
    assert.deepEqual(s.ekranda, []);
    s.arac("urun_tukendi_yap", { urun: "Latte" });
    await s.ilerlet(2_000);
    assert.deepEqual(s.yazilan, ["hemen:urun_tukendi_yap"]);
  });

  test("yanıt uzun sürerse ajan beklemez, sonuç ekranda çıkar", async () => {
    const s = sahteSes();
    s.yanitla(() => new Promise(() => {}));
    await s.soyle("latte bitti");
    const c = s.arac("urun_tukendi_yap", {});
    await s.ilerlet(26_000);
    assert.equal(c.yanit?.durum, "suruyor");
  });
});

describe("sessizlik", () => {
  test("altmış saniye hareket yoksa kapanır; basılıyken ve iş sürerken kapanmaz", async () => {
    const s = sahteSes();
    await s.soyle("latte bitti");
    s.arac("urun_tukendi_yap", {});
    await s.ilerlet(3_000);
    await s.ilerlet(50_000);
    assert.equal(s.o.sessizMi(), false);
    await s.ilerlet(12_000);
    assert.equal(s.o.sessizMi(), true);
    s.o.bas();
    await s.ilerlet(70_000);
    assert.equal(s.o.sessizMi(), false);
  });
});

describe("ekrandaki durum ve görüşmeyi etkin tutma", () => {
  test("durum cümlesi: dinliyor, yazıya çevriliyor, çalışıyor, onay, ikinci onay, hazır", async () => {
    const s = sahteSes();
    assert.equal(s.o.evre(), "hazir");
    s.o.bas();
    assert.equal(s.o.evre(), "dinliyor");
    await s.ilerlet(1_000);
    s.o.birak();
    assert.equal(s.o.evre(), "yaziliyor");
    s.yanitla(ikiKez("sayim_miktari"));
    s.arac("sayim_miktari", {});
    s.o.dokum("sütü on iki say");
    await s.ilerlet(200);
    assert.equal(s.o.evre(), "calisiyor");
    await s.ilerlet(3_000);
    assert.equal(s.o.evre(), "onay");
    await s.soyle("evet");
    await s.ilerlet(1_500);
    assert.equal(s.o.evre(), "ikinciOnay");
    s.o.konusuyor(true);
    assert.equal(s.o.evre(), "konusuyor");
    s.o.konusuyor(false);
    await s.ilerlet(2_500);
    await s.soyle("evet");
    await s.ilerlet(3_000);
    assert.deepEqual(s.yazilan, ["kesin:sayim_miktari"]);
    assert.equal(s.o.evre(), "hazir");
  });

  test("dökümü hiç gelmeyen sözden sonra durum takılı kalmaz", async () => {
    const s = sahteSes();
    s.o.bas();
    await s.ilerlet(1_000);
    s.o.birak();
    await s.ilerlet(3_500);
    assert.equal(s.o.evre(), "hazir");
  });

  test("her değişiklik ekrana haber verilir", async () => {
    let n = 0;
    const s = sahteSes({ degisti: () => void n++ });
    s.o.bas();
    assert.equal(n, 1);
    await s.ilerlet(1_000);
    s.o.birak();
    assert.equal(n, 2);
    s.o.dokum("latte bitti");
    s.arac("urun_tukendi_yap", {});
    const once = n;
    await s.ilerlet(3_000);
    assert.ok(n > once);
  });

  test("kart açıkken ajan soruyu okuduktan sonra etkin tutulur; okumadan önce, basılıyken ve kart yokken tutulmaz", async () => {
    const s = sahteSes();
    assert.equal(s.o.canliTut(), false);
    s.yanitla(ikiKez("sayim_miktari"));
    await s.soyle("sütü on iki say");
    s.arac("sayim_miktari", {});
    await s.ilerlet(2_000);
    await s.ilerlet(6_000);
    assert.equal(s.o.canliTut(), false, "ajan daha konuşmadı: susturulmaz");
    s.o.konusuyor(true);
    await s.ilerlet(3_000);
    assert.equal(s.o.canliTut(), false);
    s.o.konusuyor(false);
    await s.ilerlet(4_000);
    assert.equal(s.o.canliTut(), false);
    await s.ilerlet(1_500);
    assert.equal(s.o.canliTut(), true);
    assert.equal(s.o.canliTut(), false, "aynı anda iki kez gönderilmez");
    await s.ilerlet(2_000);
    assert.equal(s.o.canliTut(), true);
    s.o.bas();
    await s.ilerlet(6_000);
    assert.equal(s.o.canliTut(), false);
  });

  test("etkin tutma sessizliği uzatmaz; yazı yazmak uzatır", async () => {
    const s = sahteSes();
    s.yanitla(ikiKez("sayim_miktari"));
    await s.soyle("sütü on iki say");
    s.arac("sayim_miktari", {});
    await s.ilerlet(3_000);
    for (let i = 0; i < 31; i++) {
      await s.ilerlet(2_000);
      s.o.canliTut();
    }
    assert.equal(s.o.sessizMi(), true);
    s.o.kipirdadi();
    assert.equal(s.o.sessizMi(), false);
  });
});
