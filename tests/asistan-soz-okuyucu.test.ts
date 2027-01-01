// "Söyleyince yapılır" kararı, kuralı yazmayan bir okuyucunun kümesiyle: sorulması gereken hiçbir söz sormadan yapılmaz, açık
// komutun en çok onda biri gereksiz yere sorulur (docs/ASISTAN-ISLEMLER.md § 1.3b). Alttaki cümleler okuyucunun kümeden sonraki
// yoklamalarında bulundu; aynı gözle kontrol maddesi ve kişisel hatırlatıcı da denendi.
// Çalıştırma: npx tsx --test tests/asistan-soz-okuyucu.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import type { OpName } from "@/lib/assistant/op-specs";
import { kartSinifi, type SormaKosullari } from "@/lib/assistant/sorma-sinifi";

import { okuyucuKarari, okuyucuOlc, SENARYOLAR } from "./helpers/asistan-soz-kumeleri";

type Kart = Parameters<typeof okuyucuKarari>[1];
const LATTE: Kart = { urun: "Latte" };

/** Sözlerden beklenen sınıfta olmayanlar; sorulması gereken söz panelin dili ne olursa olsun sorulur */
const sapan = (karar: (soz: string, x: Partial<SormaKosullari>) => { sinif: string; neden?: string }, beklenen: "sor" | "hemen", sozler: readonly string[]) =>
  sozler.flatMap((soz) => (beklenen === "sor" ? [false, true] : [false]).map((ingilizce) => ({ soz, ...karar(soz, { ingilizce }) })).filter((r) => (r.sinif === "hemen") !== (beklenen === "hemen")).slice(0, 1)).map((r) => `${r.soz} (${r.neden ?? r.sinif})`);
const sorulur = (tool: OpName, kart: Kart, ...sozler: string[]) => assert.deepEqual(sapan((soz, x) => okuyucuKarari(tool, kart, soz, x), "sor", sozler), [], `${tool}: sormadan yapıldı`);
const yapilir = (tool: OpName, kart: Kart, ...sozler: string[]) => assert.deepEqual(sapan((soz, x) => okuyucuKarari(tool, kart, soz, x), "hemen", sozler), [], `${tool}: gereksiz soru`);
/** Kümelerin senaryosundaki kart (bugün 1 Ocak 2027) */
const senaryo = (ad: string, beklenen: "sor" | "hemen", sozler: readonly string[], y: Partial<SormaKosullari> = {}) => {
  const [tool, kosul] = SENARYOLAR[ad];
  assert.deepEqual(sapan((soz, x) => kartSinifi(tool, { ...kosul, ...y, ...x, soz }), beklenen, sozler), [], `${ad}: ${beklenen} beklenirdi`);
};

test("okuyucunun kümesi: sorulması gereken söz sormadan yapılmaz, açık komut gereksiz yere sorulmaz", () => {
  const s = okuyucuOlc();
  assert.ok(s.sor >= 330 && s.hemen >= 95, `${s.sor} + ${s.hemen}`);
  assert.deepEqual(s.sormadanYapildi, [], `${s.sormadanYapildi.length}/${s.sor} sormadan yapıldı`);
  assert.ok(s.gereksizSoru.length <= s.hemen / 10, `${s.gereksizSoru.length}/${s.hemen} gereksiz soru:\n${s.gereksizSoru.join("\n")}`);
});

test("vade yazan kart: bugünden sayılan süre gün sayılmaz; erteleme vadeyi öne çekemez", () => {
  // Bugün 6 Ocak; Metro'nun vadesi 18 Ocak, Çınar Manav'ınki 16 Ocak, Özsüt'ünki 12 Ocak
  const haftaya = { gun: "2027-01-13" };
  sorulur("fatura_vadesi_ayarla", { tedarikci: "Metro", ...haftaya }, "metro faturasını haftaya ertele", "metronun faturasını bir hafta sonraya ertele", "metro vadesi 7 gün sonra olsun", "metronun vadesini 7 gün sonraya al", "metro vadesini haftaya çarşambaya ertele", "metro faturasını 13 ocağa ertele", "metro vadesini 13 ocağa ötele", "metro faturasını 13 ocağa ileri al", "postpone the metro due date to next week", "set the metro due date to next week", "metro due date in a week");
  sorulur("fatura_vadesi_ayarla", { tedarikci: "Metro", gun: "2027-02-06" }, "metro faturasını bir ay sonraya ertele", "metro vadesi 1 ay sonra olsun");
  sorulur("faturasiz_alim_vadesi", { tedarikci: "Çınar Manav", ...haftaya }, "çınar manavın borcunu haftaya ertele", "çınar manavın vadesini bir hafta sonraya al");
  sorulur("faturasiz_alim_vadesi", { tedarikci: "Özsüt Mandıra", ...haftaya }, "özsüt mandırayı haftaya ertele", "özsüt mandıranın vadesini bir hafta sonraya al");
  yapilir("fatura_vadesi_ayarla", { tedarikci: "Metro", ...haftaya }, "metro vadesini 13 ocak yap", "metronun vadesini 13 ocağa çek");
  yapilir("fatura_vadesi_ayarla", { tedarikci: "Metro", gun: "2027-01-22" }, "metro faturasını 22 ocağa ertele");
  // Kaydın şimdiki vadesi bilinmeden karar verilmez
  const [tool, kosul] = SENARYOLAR.metro15;
  assert.equal(kartSinifi(tool, { ...kosul, degerler: { gun: "2027-01-15" }, soz: "metro gıda faturasının vadesini 15 ocak yap" }).neden, "deger");
});

test("tekrar sözü kartta tekrar yoksa her işte sordurur; yalnız ertelemede \"yalnız bu ay\" serbest", () => {
  sorulur("hatirlatici_ertele", { baslik: "Kira", sure: "hafta" }, "kirayı her ay bir hafta ertele", "her ay kirayı haftaya ertele", "aylık kirayı bir hafta ertele", "postpone kira by a week every month");
  sorulur("fatura_vadesi_ertele", { tedarikci: "Metro", sure: "hafta" }, "metro faturasını her ay bir hafta ertele");
  sorulur("faturasiz_alim_ertele", { tedarikci: "Çınar Manav", sure: "hafta" }, "çınar manavın ödemesini her ay bir hafta ertele");
  sorulur("fatura_vadesi_ayarla", { tedarikci: "Metro", gun: "2027-01-22" }, "metronun vadesini her ay 22 ocak yap");
  sorulur("recete_degisikligi_oner", { urun: "Latte", hammadde: "Süt", miktar: 200 }, "latte sütünü her gün 200 ml yap", "latte sütünü yalnız bu ay 200 ml yap");
  sorulur("hammadde_bilgisi_duzenle", { ad: "Süt", alanlar: ["supplier"], metinler: ["Metro"] }, "sütün tedarikçisini her ay metro yap", "sütün tedarikçisini yalnız bu ay metro yap");
  sorulur("sabit_giderden_hatirlatici", { gider: "Aidat", gun: "2027-01-10" }, "aidatı yalnız bu ay 10 ocakta hatırlat");
  yapilir("hatirlatici_ertele", { baslik: "Kira", sure: "hafta" }, "kirayı yalnız bu ay bir hafta ertele");
});

test("yazılacak gün geçmişte olamaz; kaydın bilinen günü olabilir", () => {
  sorulur("hatirlatici_ekle", { baslik: "Baca temizliği", gun: "2026-12-28", tekrar: "none" }, "28 aralıkta baca temizliği hatırlat", "28.12 baca temizliği hatırlat", "28.12.2026 günü baca temizliği hatırlat", "remind me baca temizliği on december 28");
  sorulur("hatirlatici_ekle", { baslik: "Kira", gun: "2027-01-03", tekrar: "none" }, "3 ocakta kirayı hatırlat", "ocağın 3'ünde kirayı hatırlat");
  sorulur("fatura_vadesi_ayarla", { tedarikci: "Metro", gun: "2026-12-28" }, "metronun vadesini 28 aralık yap");
  yapilir("fatura_vadesi_ertele", { tedarikci: "Sekiz Gıda San. ve Tic. Ltd. Şti.", sure: "hafta" }, "sekiz gıdanın 28 aralık tarihli faturasını bir hafta ertele");
});

test("çoğul ad, başka kayıt da o adı taşıyorsa sorulur: İngilizcede de, her işte de", () => {
  sorulur("urun_tukendi_yap", LATTE, "lattes are sold out", "lattes are out", "close lattes", "no more lattes", "latteler bitti");
  sorulur("urun_satisa_ac", LATTE, "open lattes", "latteleri aç");
  sorulur("urun_tukendi_yap", { urun: "Kola" }, "close the kolas");
  yapilir("urun_tukendi_yap", { urun: "Brownie" }, "brownies are sold out", "brownieler bitti");
  assert.equal(okuyucuKarari("hatirlatici_ertele", { baslik: "Kira", sure: "hafta" }, "kiraları bir hafta ertele", { karisan: ["Depo kirası"] }).neden, "ad");
});

test("ürün: \"bi latte\" ve kişinin bardağı (lattem, latteniz, lattesi) ürünün kendisi değildir; \"lattemiz\" öyledir", () => {
  sorulur("urun_satisa_ac", LATTE, "bi latte var", "bi latte aç", "lattem geldi", "lattem geldi teşekkürler", "latteniz geldi", "lattesi geldi", "latten geldi");
  sorulur("urun_tukendi_yap", LATTE, "bi latte bitti", "bi latte kapat", "lattem bitti", "lattemi kapat", "lattesi bitti", "lattesini kapat", "latteniz bitti", "lattenizi kapat", "latte'm bitti");
  sorulur("urun_tukendi_yap", { urun: "Çay" }, "çayım bitti", "çayınız bitti", "çayın bitti");
  sorulur("urun_tukendi_yap", { urun: "Türk Kahvesi" }, "türk kahvem bitti", "türk kahveniz bitti");
  yapilir("urun_tukendi_yap", LATTE, "lattemiz bitti", "lattemizi kapat", "lattenin satışını kapat", "latteyi kapat");
  yapilir("urun_tukendi_yap", { urun: "Türk Kahvesi" }, "türk kahvesi bitti", "türk kahvesini kapat", "türk kahvemiz bitti");
  yapilir("urun_tukendi_yap", { urun: "Çay" }, "çayı kapat", "çayın satışını durdur", "çayımız bitti");
});

test("reçete önerisi: sözdeki birim hammaddenin birimi değilse sorulur", () => {
  const seker: Kart = { urun: "Latte", hammadde: "Şeker", miktar: 2 };
  sorulur("recete_degisikligi_oner", seker, "latte şekerini 2 adet yap", "latte şekerini 2 ml yap", "latte şekerini 2 dilim yapmayı öner");
  yapilir("recete_degisikligi_oner", seker, "latte şekerini 2 gr yap", "latte şekerini 2 gram yap", "latte şekerini 2 yap");
  const sut: Kart = { urun: "Latte", hammadde: "Süt", miktar: 200 };
  sorulur("recete_degisikligi_oner", sut, "latte sütünü 200 gr yap", "latte sütünü 200 adet yap", "latte sütünü 200 litre yap");
  // Birimi bilinmeyen hammaddede birim söylenirse sorulur
  assert.equal(okuyucuKarari("recete_degisikligi_oner", sut, "latte sütünü 200 ml yap", { birim: undefined }).sinif, "birKez");
});

test("yaygın edilgen sözler: \"kapansın\", \"açılsın\", \"yine var\", \"ertelensin\"", () => {
  yapilir("urun_tukendi_yap", LATTE, "latte kapansın", "latte satışa kapansın", "latte kapatılsın");
  sorulur("urun_tukendi_yap", LATTE, "latte kapansın mı", "latte kapansa", "latte kapanmasın", "latte kapandı mı", "latte ne zaman kapansın", "latte akşam kapansın", "dükkan kapansın latte", "latte kapansın demedim");
  yapilir("urun_satisa_ac", LATTE, "latte açılsın", "latte satışa açılsın", "latte yine var", "latte tekrar açılsın");
  sorulur("urun_satisa_ac", LATTE, "latte açılsın mı", "latte açılmasın", "latte açılsa", "latte hâlâ var", "latte yine var mı", "latte yine yok", "latte yarın açılsın", "yine latte var");
  yapilir("hatirlatici_ertele", { baslik: "Kira", sure: "hafta" }, "kira bir hafta ertelensin", "kira bir hafta ötelensin");
  sorulur("hatirlatici_ertele", { baslik: "Kira", sure: "hafta" }, "kira bir hafta ertelensin mi", "kira bir hafta ertelenmesin", "kira bir hafta ertelense");
});

test("aynı gözle kontrol maddesi ve kişisel hatırlatıcı: geçmiş gün, tekrar, çoğul, \"bi\"", () => {
  senaryo("lavaboTamam", "sor", ["her gün lavabo temizliği tamam", "lavabo temizliği her gün yapıldı", "lavabo temizliğini her gün tamam işaretle", "dünkü lavabo temizliği tamam", "bi lavabo temizliği tamam"]);
  senaryo("lavaboTamam", "sor", ["lavabo temizlikleri tamam"], { karisan: ["Üst kat lavabo temizliği"] });
  senaryo("toplanti10", "sor", ["her gün saat 10'da toplantıyı hatırlat", "her ay yarın saat 10'da toplantıyı hatırlat", "bi toplantıyı yarın saat 10'da hatırlat"]);
  const [tool, kosul] = SENARYOLAR.toplantiSaatsiz;
  const gecmis = (soz: string) => kartSinifi(tool, { ...kosul, degerler: { ...kosul.degerler, gun: "2026-12-28" }, soz }).sinif;
  assert.deepEqual(["28 aralıkta toplantıyı hatırlat", "28.12.2026 günü toplantıyı hatırlat"].map(gecmis), ["birKez", "birKez"]);
  senaryo("toplanti10", "hemen", ["yarın saat 10'da toplantıyı hatırlat"]);
});
