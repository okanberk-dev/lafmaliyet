// Söyleyince yapılan, bir kez ve iki kez sorulan işler (docs/ASISTAN-ISLEMLER.md § 1.3a), veritabanısız: sınıf tablosunda her
// iş var; koşullar sınıfı yalnız yükseltir; işin adı kişinin o anki sözünde geçiyor mu; dış metin tablosunda her araç var;
// ikinci sorunun sözü; istek ve sohbet kaydındaki "temiz" işareti.
// Çalıştırma: npx tsx --test tests/asistan-sorma-sinifi.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { aracMetin } from "../src/components/panel/assistant/arac-metin";
import { adGeciyor, firmaCekirdegi, SOZ_EN_UZUN } from "../src/lib/assistant/ad-gecer";
import { disMetinOkur, disMetinOkuyanVeri, DIS_METIN } from "../src/lib/assistant/dis-metin";
import { OP_META } from "../src/lib/assistant/op-contract";
import { isOpName, OP_NAMES, type OpName } from "../src/lib/assistant/op-specs";
import type { OpCard } from "../src/lib/assistant/ops";
import { questionLine } from "../src/lib/assistant/question";
import { assistantRequest, historyForRequest, sohbetTemizMi, type ChatMessage } from "../src/lib/assistant/protocol";
import { onReplyEvent, restoreMessages } from "../src/lib/assistant/reply";
import { ikinciSoru, isletmeGeneliDedi, kartSinifi, kisininSozu, planSinifi, SORMA_SINIFI, tabloSinifi, turuSoyledi, yuksekSinif, type SormaKosullari } from "../src/lib/assistant/sorma-sinifi";
import { IZIN_LISTESI_OLAN } from "../src/lib/assistant/soz-izin";
import { ALL_BRANCHES } from "../src/lib/branches";

const SUBELER = [
  { id: "tuzla", name: "Tuzla", kind: "fiziksel" as const },
  { id: "marina", name: "Marina", kind: "fiziksel" as const },
];
const TEMIZ: SormaKosullari = { geriAlinir: true, temiz: true, adlar: ["Latte"], kayitSubesi: ALL_BRANCHES, secili: "tuzla", subeler: SUBELER, soz: "Latte bitti, tükendi yap" };
const GUN = { bugun: "2027-01-01", gece: false };
const neden = (tool: string, k: SormaKosullari) => kartSinifi(tool, k).neden ?? "hemen";

test("sınıf tablosunda her iş var, fazlası yok", () => {
  assert.deepEqual(Object.keys(SORMA_SINIFI).sort(), [...OP_NAMES].sort());
  for (const n of OP_NAMES) assert.ok(["hemen", "birKez", "ikiKez", "hic"].includes(SORMA_SINIFI[n]), n);
});

test("yüksek riskli, para yazan ve kartla geri alınmayan iş hiçbir zaman kendiliğinden yapılmaz", () => {
  for (const n of OP_NAMES) {
    const meta = OP_META[n];
    if (meta.risk === "yuksek") assert.equal(SORMA_SINIFI[n], "ikiKez", n);
    if (SORMA_SINIFI[n] !== "hemen") continue;
    assert.equal(meta.undo, "kart", `${n}: kartla geri alınır`);
    // Reçete önerisi para etkisini gösterir ama yalnız Onaylar'a düşer
    if (n !== "recete_degisikligi_oner") assert.equal(meta.money, false, `${n}: para etkisi yok`);
  }
});

test("sahibin kararıyla hemen listesinden çıkan beş iş tek dokunuş ister", () => {
  for (const n of ["fatura_kontrol_edildi", "aday_fatura_ayri_alim", "kasa_satiri_ayri_tut", "zam_uyarisini_kapat", "parasut_hammadde_degil"] as const) assert.equal(SORMA_SINIFI[n], "birKez", n);
});

test("şube görünümü açık sözle hemen; site satışları en az bir kez, kapanmış ayda iki kez sorulur", () => {
  assert.equal(SORMA_SINIFI.sube_gorunumu, "hemen");
  // Panelde seçili şube ve kaydın şubesi bu işte aranmaz: kayıt yok, hedef şubenin adı sözde geçmeli
  const k: SormaKosullari = { geriAlinir: true, temiz: true, secili: "tuzla", subeler: SUBELER, adlar: ["Marina"], karisan: ["Tuzla"], soz: "Marina'yı göster" };
  assert.deepEqual(kartSinifi("sube_gorunumu", k), { sinif: "hemen" });
  for (const x of [{ temiz: false }, { oneri: true }, { takip: true }, { soz: "Tuzla'yı göster" }, { soz: "Marina'nın cirosunu göster" }, { kapaliAy: true }]) assert.notEqual(kartSinifi("sube_gorunumu", { ...k, ...x }).sinif, "hemen", JSON.stringify(x));
  assert.equal(SORMA_SINIFI.site_satislarini_yenile, "birKez");
  assert.deepEqual(kartSinifi("site_satislarini_yenile", { geriAlinir: false, kapaliAy: true }), { sinif: "ikiKez" });
});

test("para yazmayan dokuz iş bir kez sorulur; sayım miktarı iki kez", () => {
  const bir = ["hatirlatici_duzenle", "hatirlatici_kapat", "hammadde_aktiflik", "fiyat_onerisini_reddet", "zayi_ikram_ekle", "faturasiz_alim_bekle", "kasa_epostasini_yeniden_gonder", "urun_ac", "hammadde_ac"] as const;
  for (const n of bir) assert.equal(SORMA_SINIFI[n], "birKez", n);
  for (const n of ["sayim_miktari", "mal_girisi_ekle", "hammadde_fiyati_degistir", "urun_kapali_tut"] as const) assert.equal(SORMA_SINIFI[n], "ikiKez", n);
});

test("işletme kartları: para ve geçmiş kayıt iki kez, yazı ve işaret bir kez; yalnız iki iş söyleyince yapılır", () => {
  const sinif = (s: string, isler: readonly OpName[]) => {
    for (const n of isler) assert.equal(SORMA_SINIFI[n], s, n);
  };
  sinif("ikiKez", ["nakit_bakiye", "gelir_gider_hucresi", "hakedis_ay_kaydi", "sabit_gider_kaydet", "sabit_gider_bitir", "yatirim_kaydi", "faturanin_geldigi_sube", "karaoke_uzat"]);
  sinif("birKez", ["ay_notu", "kritik_stok_esigi", "alim_yok_isaretle", "bulgu_yaz", "bulgu_cozuldu", "kasa_epostasini_yeniden_gonder", "karaoke_sayaci_baslat", "karaoke_bitir", "hatirlaticim_tamamla", "hatirlaticim_ertele"]);
  sinif("birKez", ["kontrol_listesi_ac", "kontrol_listesi_duzenle", "kontrol_listesi_etkinlik", "kontrol_maddesi_kaydet", "kontrol_maddesi_tasi", "kontrol_maddesi_geri_ekle"]);
  sinif("hemen", ["kontrol_maddesi_yanitla", "hatirlaticim_kaydet"]);
});

test("kapanmış aya yazan iş iki kez sorulur, açık ayda tablodaki sınıfı kalır", () => {
  assert.deepEqual(kartSinifi("alim_yok_isaretle", { geriAlinir: true, kapaliAy: true }), { sinif: "ikiKez" });
  assert.deepEqual(kartSinifi("alim_yok_isaretle", { geriAlinir: true }), { sinif: "birKez" });
  // `hemen` iş de kapanmış ayda iki kez sorulur
  assert.deepEqual(kartSinifi("urun_tukendi_yap", { ...TEMIZ, kapaliAy: true }), { sinif: "ikiKez" });
});

test("kişisel hatırlatıcıda şube aranmaz; sözde şube geçerse yalnız hatırlatıcının adında olabilir", () => {
  const k: SormaKosullari = { geriAlinir: true, temiz: true, secili: ALL_BRANCHES, subeler: SUBELER, gun: GUN, adlar: ["Marina sayımı"], degerler: { gun: "2027-01-02", saat: null, tekrar: "none" } };
  assert.equal(neden("hatirlaticim_kaydet", { ...k, soz: "yarın marina sayımını hatırlat" }), "hemen");
  assert.equal(neden("hatirlaticim_kaydet", { ...k, soz: "marinada yarın marina sayımını hatırlat" }), "istek");
});

test("tabloda olmayan ad iki kez sorulur", () => {
  assert.equal(tabloSinifi("faturayi_sil"), "ikiKez");
  assert.equal(tabloSinifi("toString"), "ikiKez");
  assert.equal(tabloSinifi("__proto__"), "ikiKez");
});

test("koşul tutmayınca hemen işi tek dokunuşa çıkar; neden karta yazılır", () => {
  assert.deepEqual(kartSinifi("urun_tukendi_yap", TEMIZ), { sinif: "hemen" });
  const f = (k: Partial<SormaKosullari>) => kartSinifi("urun_tukendi_yap", { ...TEMIZ, ...k });
  assert.deepEqual(f({ temiz: undefined }), { sinif: "birKez", neden: "disMetin" });
  assert.deepEqual(f({ temiz: false }), { sinif: "birKez", neden: "disMetin" });
  assert.deepEqual(f({ geriAlinir: false }), { sinif: "birKez", neden: "geriAlinamaz" });
  assert.deepEqual(f({ durum: true }), { sinif: "birKez", neden: "durum" });
  assert.deepEqual(f({ oneri: true }), { sinif: "birKez", neden: "oneri" });
  assert.deepEqual(f({ soz: undefined }), { sinif: "birKez", neden: "ad" });
  assert.deepEqual(f({ soz: "evet yap" }), { sinif: "birKez", neden: "ad" });
  assert.deepEqual(f({ adlar: [] }), { sinif: "birKez", neden: "ad" });
  // Sözde kartın adını içeren daha uzun bir ürün adı geçiyor: hangisi olduğu kesin değil
  assert.deepEqual(f({ soz: "Buzlu Latte bitti", karisan: ["Buzlu Latte"] }), { sinif: "birKez", neden: "ad" });
  assert.deepEqual(f({ soz: "Latte bitti", karisan: ["Buzlu Latte"] }), { sinif: "hemen" });
});

test("şube: söz bir şubeyi söylüyor, iş bütün şubeleri etkiliyorsa sorulur", () => {
  const f = (soz: string, k: Partial<SormaKosullari> = {}) => neden("urun_tukendi_yap", { ...TEMIZ, soz, ...k });
  for (const soz of ["Marina'da latte bitti", "marinada latte bitti", "marinadaki latte bitti", "tuzla latte bitti"]) assert.equal(f(soz), "butunSubeler", soz);
  assert.equal(f("bütün şubelerde latteyi kapat"), "hemen");
  assert.equal(f("Marina'da latte bitti", { subeler: [SUBELER[1]] }), "hemen", "tek şubeli işletme");
});

test("şube: kaydın şubesi ne panelde seçili ne sözde geçiyorsa sorulur; işletme geneli hatırlatıcı yalnız Tümü seçiliyken sorulmaz", () => {
  const f = (kayitSubesi: string | null | undefined, secili: string, soz = "kirayı bir hafta ertele") => neden("hatirlatici_ertele", { ...TEMIZ, adlar: ["Kira"], kayitSubesi, secili, soz, degerler: { sure: "hafta" }, gun: GUN });
  assert.equal(f("tuzla", "tuzla"), "hemen");
  assert.equal(f("marina", "tuzla"), "sube");
  assert.equal(f("marina", ALL_BRANCHES), "sube");
  assert.equal(f("marina", "tuzla", "marinadaki kirayı bir hafta ertele"), "hemen");
  assert.equal(f("marina", ALL_BRANCHES, "Marina'nın kirasını bir hafta ertele"), "hemen");
  assert.equal(f("tuzla", "tuzla", "Marina'nın kirasını bir hafta ertele"), "sube", "söz başka şubeyi söylüyor");
  assert.equal(f(null, ALL_BRANCHES), "hemen");
  assert.equal(f(null, "tuzla"), "sube");
  assert.equal(f(null, ALL_BRANCHES, "tuzla kirasını bir hafta ertele"), "sube");
  assert.equal(f("silinmis", ALL_BRANCHES), "sube");
  assert.equal(f(undefined, "tuzla"), "sube", "önizleme şubeyi vermediyse");
  assert.equal(isletmeGeneliDedi("kira için işletme geneli hatırlatıcı ekle"), true);
  assert.equal(isletmeGeneliDedi("kira için hatırlatıcı ekle"), false);
});

test("vade sözünde kaydın türü: fatura ya da alım; tedarikçinin kendi adı sayılmaz", () => {
  for (const soz of ["kaldi faturasını bir hafta ertele", "kaldi'nin faturasız alımını ertele", "KALDİ ALIMINI ertele", "kaldi malının vadesini 15 mart yap", "postpone the kaldi invoice", "postpone the kaldi purchases by a week", "move the kaldi bill"]) assert.equal(turuSoyledi(soz, "Kaldi"), true, soz);
  for (const soz of ["kaldi'yi bir hafta ertele", "kaldi borcunu ertele", "kaldi ödemesinin vadesini 15 mart yap", "kaldi maliyetini ertele", "postpone kaldi by a week"]) assert.equal(turuSoyledi(soz, "Kaldi"), false, soz);
  assert.equal(turuSoyledi("mal dünyasını bir hafta ertele", "Mal Dünyası Ltd. Şti."), false);
  assert.equal(turuSoyledi("mal dünyası faturasını bir hafta ertele", "Mal Dünyası Ltd. Şti."), true);
});

test("karışan ad: kartın adını içeren daha uzun adın sözcükleri sırasız da olsa sözdeyse sorulur", () => {
  const f = (ad: string, soz: string, karisan: string[]) => neden("urun_tukendi_yap", { ...TEMIZ, adlar: [ad], soz, karisan });
  assert.equal(f("Cheesecake", "çilekli cheesecake bitti", ["Çilekli Cheesecake"]), "ad");
  assert.equal(f("Cheesecake", "cheesecake'in çileklisi bitti", ["Çilekli Cheesecake"]), "ad");
  assert.equal(f("Çay", "büyük çayı kapat", ["Çay (Büyük)"]), "ad");
  assert.equal(f("Latte", "vanilyalı latte bitti", ["Vanilyalı Latte"]), "ad");
  assert.equal(f("Cheesecake", "cheesecake bitti", ["Çilekli Cheesecake"]), "hemen");
});

test("adın yanındaki sözcük, boy ya da hepsi başka bir kaydı gösterebilir", () => {
  const f = (ad: string, soz: string) => neden("urun_tukendi_yap", { ...TEMIZ, adlar: [ad], soz, karisan: ["Americano", "Sıcak Çikolata"], sozluk: ["Süt", "Karton Bardak"] });
  for (const soz of ["latte M bitti", "M latte bitti", "latte'nin büyüğü bitti", "latte sütü bitti", "latte bardağı bitti", "latte makinesi bozuldu", "sıcak latte bitti", "latte dahil tatlıların hepsini kapat", "bütün latteleri kapat"]) assert.equal(f("Latte", soz), "ad", soz);
  assert.equal(f("Çay", "çay bardağı bitti"), "ad");
  for (const soz of ["latte bitti", "lattenin satışını kapat", "latteyi satıştan kaldır"]) assert.equal(f("Latte", soz), "hemen", soz);
  // İzin listesinde olmayan sözcük: iki ürün birden, gün, başka bir yer
  for (const soz of ["latte ve americano bitti", "latte, sıcak çikolata bitti", "bugün latte yok", "latteyi menüden kaldır", "burada latte bitti", "latte bitti galiba"]) assert.equal(f("Latte", soz), "istek", soz);
  assert.equal(f("Latte", "latteye yok"), "istek", "ürünün kendisi değil");
  assert.equal(neden("urun_tukendi_yap", { ...TEMIZ, soz: "latteleri kapat", karisan: ["Buzlu Latte"] }), "ad", "çoğul öteki latteleri de gösterebilir");
});

test("seçenekli sorunun düğmesiyle seçilen kayıt belirsiz değildir; istek bir önceki iletidedir", () => {
  const secenekler = ["Kira · Tuzla · 15.01.2027", "Kira · Tuzla · 20.01.2027"];
  const soru = questionLine({ field: "hatirlatici", text: "Hangi hatırlatıcı?", options: secenekler.map((x) => ({ label: x, value: x })) });
  const turns = (ilk: string, son: string) => [{ role: "user" as const, text: ilk }, { role: "assistant" as const, text: `Hangisi?\n${soru}` }, { role: "user" as const, text: son }];
  const f = (ilk: string, son: string) => neden("hatirlatici_ertele", { ...TEMIZ, adlar: ["Kira"], belirsiz: true, secenek: [secenekler[0]], kayitSubesi: "tuzla", degerler: { sure: "hafta" }, gun: GUN, ...kisininSozu(turns(ilk, son)) });
  assert.equal(f("kirayı bir hafta ertele", secenekler[0]), "hemen");
  assert.equal(f("kirayı bir hafta ertele", secenekler[1]), "ad", "seçilen öteki kayıt");
  assert.equal(f("kirayı ertelesek mi", secenekler[0]), "istek", "soru düğmeye basınca isteğe dönmez");
  assert.equal(f("kirayı bir ay ertele", secenekler[0]), "deger");
  assert.deepEqual(kisininSozu([{ role: "user", text: "merhaba" }, { role: "assistant", text: "Buyurun" }, { role: "user", text: "latte bitti" }]), { soz: "latte bitti" });
  assert.deepEqual(kisininSozu([]), {});
});

test("soru, olumsuz, koşul, geçmiş ve ileri zaman istek değildir; söylenmeyen değer sorulur", () => {
  for (const soz of ["latteyi kapatma", "latte tükendi mi?", "latteyi kapatsam ne olur", "yarın süt gelmezse latteyi kapatırız", "dün latteyi kapatmıştık", "latteyi akşam 8'de kapat"]) assert.equal(neden("urun_tukendi_yap", { ...TEMIZ, soz }), "istek", soz);
  const ekle = (soz: string, sayi?: number) => neden("hatirlatici_ekle", { ...TEMIZ, adlar: ["Kira"], kayitSubesi: "tuzla", soz, degerler: { gun: "2027-01-15", tekrar: "none", sayi }, gun: GUN });
  assert.equal(ekle("15 ocakta kirayı hatırlat"), "hemen");
  assert.equal(ekle("15 ocakta kirayı hatırlat", 98_765), "deger", "model tutarı uydurdu");
  assert.equal(ekle("kirayı hatırlat"), "deger", "model günü uydurdu");
  assert.equal(neden("hatirlatici_ekle", { ...TEMIZ, adlar: ["Kira"], kayitSubesi: "tuzla", soz: "15 ocakta kirayı hatırlat" }), "deger", "önizleme değerleri vermediyse");
  assert.equal(neden("urun_tukendi_yap", { ...TEMIZ, takip: true }), "takip");
});

test("izin listesi: her hemen işin listesi var, liste yöne ve değişen alana bakar", () => {
  for (const n of OP_NAMES) assert.equal(IZIN_LISTESI_OLAN.includes(n), SORMA_SINIFI[n] === "hemen", n);
  const sut: SormaKosullari = { ...TEMIZ, adlar: ["Süt"], kayitSubesi: null, secili: ALL_BRANCHES };
  const f = (tool: string, soz: string, k: Partial<SormaKosullari>) => neden(tool, { ...sut, gun: GUN, soz, ...k });
  assert.equal(f("hammadde_tahmini", "sütü tahmini yap", { yon: true }), "hemen");
  assert.equal(f("hammadde_tahmini", "sütü tahmini yap", { yon: false }), "istek", "ters yön");
  assert.equal(f("hammadde_tahmini", "sütü tahmini yap", {}), "istek", "önizleme yönü vermediyse");
  const metinler = { degerler: { metinler: ["Metro Gıda"] } };
  assert.equal(f("hammadde_bilgisi_duzenle", "sütün tedarikçisini metro gıda yap", { ...metinler, alanlar: ["supplier"] }), "hemen");
  assert.equal(f("hammadde_bilgisi_duzenle", "sütün tedarikçisini metro gıda yap", { ...metinler, alanlar: ["category"] }), "istek", "başka alan");
  assert.equal(f("hammadde_bilgisi_duzenle", "sütün tedarikçisini metro gıda yap", { ...metinler, alanlar: ["supplier", "category"] }), "deger", "ikinci alan");
  assert.equal(f("hammadde_bilgisi_duzenle", "sütün tedarikçisini metro gıda yap", metinler), "istek", "önizleme alanları vermediyse");
  assert.equal(f("nakit_tahmin_kalemi", "sütü nakit planından çıkar", { yon: false }), "hemen");
  assert.equal(f("nakit_tahmin_kalemi", "sütü nakit planından çıkar", { yon: true }), "istek", "ters yön");
});

test("modelin yazdığı metin yalnız aynen söylenmişse sözden çıkar; içinde komut varsa sorulur", () => {
  const f = (soz: string, metin: string) => neden("hammadde_bilgisi_duzenle", { ...TEMIZ, adlar: ["Süt"], kayitSubesi: null, secili: ALL_BRANCHES, gun: GUN, soz, alanlar: ["note"], degerler: { metinler: [metin] } });
  assert.equal(f("sütün notuna kira arttı yaz", "Kira arttı"), "hemen");
  assert.equal(f("sütün notuna kira arttı yazma", "Kira arttı"), "istek");
  assert.equal(f("sütün notuna kira arttı yazma", "kira arttı yazma"), "istek", "komut metne karışmış");
  assert.equal(f("sütün notuna kira zammı geldi yaz", "kira arttı"), "deger");
  assert.equal(f("sütün notuna kirayı yaz", "kira"), "deger", "ek almış söz aynen değildir");
  assert.equal(neden("hatirlatici_ekle", { ...TEMIZ, adlar: ["Kira hatırlatma"], kayitSubesi: "tuzla", soz: "15 ocakta kira hatırlatma ekle", degerler: { gun: "2027-01-15", tekrar: "none" }, gun: GUN }), "istek", "hatırlatıcının adını da model yazar");
});

test("koşullar sınıfı yalnız yükseltir, hiç düşürmez", () => {
  const kotu: SormaKosullari = { geriAlinir: false, durum: true, oneri: true };
  const sira = ["hemen", "birKez", "ikiKez", "hic"];
  for (const n of OP_NAMES) {
    const taban = sira.indexOf(SORMA_SINIFI[n]);
    for (const k of [TEMIZ, kotu]) assert.ok(sira.indexOf(kartSinifi(n, k).sinif) >= taban, n);
    if (SORMA_SINIFI[n] !== "hemen") assert.deepEqual(kartSinifi(n, kotu), { sinif: SORMA_SINIFI[n] }, `${n}: hemen olmayan işte neden yazılmaz`);
  }
  assert.equal(yuksekSinif("hemen", "ikiKez"), "ikiKez");
  assert.equal(yuksekSinif("hic", "birKez"), "hic");
});

test("çok adımlı plan: biri iki kez soruluyorsa plan da; hepsi küçükse tek dokunuş, hiçbir zaman hemen", () => {
  assert.equal(planSinifi(["urun_tukendi_yap", "hatirlatici_ekle"]), "birKez");
  assert.equal(planSinifi(["urun_tukendi_yap", "zam_uyarisini_kapat"]), "birKez");
  assert.equal(planSinifi(["urun_tukendi_yap", "urun_fiyati_degistir"]), "ikiKez");
  assert.equal(planSinifi(["urun_tukendi_yap", "bilinmeyen"]), "ikiKez");
  assert.equal(planSinifi([]), "ikiKez", "adımı okunamayan plan");
});

test("işin adı sözde geçiyor mu: Türkçe ek ve büyük/küçük harf", () => {
  const gecer: [string, string][] = [
    ["Latte", "latte bitti"],
    ["Latte", "LATTEYİ tükendi yap"],
    ["Latte", "Latte'yi tükendi yap"],
    ["Latte", "lattenin satışını kapat"],
    ["Buzlu Latte", "buzlu lattelerimiz bitti"],
    ["San Sebastian", "san sebastian'ı kapat"],
    ["Çay", "çayı tükendi yap"],
    ["Süt", "sütü tahmini yap"],
    ["Çilek Püresi", "cilek puresini tahmini işaretle"],
    ["Kruvasan Tabağı", "kruvasan tabağını kapat"],
    ["Tost Ekmek", "tost ekmeği bitti"],
    ["Kira", "kirayı bir hafta ertele"],
    ["Elektrik faturası", "elektrik faturasını her ayın 10'unda hatırlat"],
    ["Iced Latte", "ICED LATTE bitti"],
    ["Su 0,5 L", "su 0,5 l bitti"],
    ["Türk Kahvesi", "türk kahvemiz bitti"],
    ["Türk Kahvesi", "türk kahveleri bitti"],
    ["Bitki Çayı", "bitki çayları kalmadı"],
    ["Çay", "çayımız bitti"],
    ["V60", "v60ı kapat"],
    ["Iced Latte", "iced lattes are out"],
    ["Cookie", "cookies sold out"],
  ];
  for (const [ad, soz] of gecer) assert.equal(adGeciyor(ad, soz), true, `${ad} ← ${soz}`);
});

test("kararsız kalınca ad geçmiyor sayılır", () => {
  const gecmez: [string, string][] = [
    ["Latte", "evet yap"],
    ["Latte", ""],
    ["Latte", "lattemsi bir şey"],
    ["Buzlu Latte", "latte bitti"],
    ["Latte", "late bitti"],
    ["Türk Kahvesi", "türk kahvaltısı bitti"],
    ["Su", "sus"],
    ["Buzlu Latte", "buzlu çay ve latte bitti"],
    ["Su", "şunu tükendi yap"],
    ["Su", "şu bitti"],
    ["Bal", "balık bitti"],
    ["Kek", "keklik bitti"],
    ["Kira ödemesi", "kirayı hatırlat"],
    ["…", "… bitti"],
    ["  ", "bitti"],
  ];
  for (const [ad, soz] of gecmez) assert.equal(adGeciyor(ad, soz), false, `${ad} ← ${soz}`);
  // Yapıştırılmış uzun ya da çok satırlı metin kişinin kısa sözü sayılmaz
  assert.equal(adGeciyor("Latte", `Latte bitti. ${"x ".repeat(SOZ_EN_UZUN)}`), false);
  assert.equal(adGeciyor("Latte", "Sayın yetkili,\nLatte\nbitti\nsaygılar"), false);
});

test("tedarikçinin şirket eki söylenmez", () => {
  assert.equal(firmaCekirdegi("Metro Gıda San. ve Tic. Ltd. Şti."), "Metro Gıda");
  assert.equal(firmaCekirdegi("Kaldi A.Ş."), "Kaldi");
  assert.equal(firmaCekirdegi("Kaldi Anonim Şirketi"), "Kaldi");
  assert.equal(firmaCekirdegi("Tic. Ltd."), "Tic. Ltd.", "geriye ad kalmıyorsa olduğu gibi");
  assert.equal(adGeciyor(firmaCekirdegi("Metro Gıda San. ve Tic. Ltd. Şti."), "metro gıdanın faturasını ertele"), true);
});

test("dış metin tablosunda her araç var; tanınmayan araç dış metin sayılır", () => {
  assert.deepEqual(Object.keys(DIS_METIN).sort(), Object.keys(aracMetin.tr).sort());
  assert.equal(disMetinOkur("yeni_arac"), true);
  assert.equal(disMetinOkur("toString"), true);
  for (const ad of ["parasut_bekleyenler", "tedarikci_ozeti", "odemeler", "bekleyen_isler", "bugun_ozeti", "ara", "asilpos_durumu", "zayi_ikram"]) assert.equal(disMetinOkur(ad), true, ad);
  for (const ad of ["menu_durumu", "panel_rehberi", "islem_rehberi", "karaoke_ozeti"]) assert.equal(disMetinOkur(ad), false, ad);
  // İşlem aracı kendi kartından önce sayılmaz, sonucu sonraki turda sayılır
  assert.equal(disMetinOkuyanVeri("fatura_islemi"), false);
  assert.equal(disMetinOkur("fatura_islemi"), true);
  assert.equal(disMetinOkuyanVeri("odemeler"), true);
  assert.equal(disMetinOkuyanVeri("yeni_arac"), true);
});

const kart = (over: Partial<OpCard> = {}): OpCard => ({
  id: "3f0e8a1c-0000-4000-8000-000000000001",
  tool: "fatura_odendi",
  title: "Metro Gıda faturası ödendi",
  subject: "Metro Gıda",
  branch: "İşletme geneli",
  day: "31 Aralık 2026",
  lines: [],
  effects: [],
  undo: "",
  undoable: true,
  warnings: [],
  note: null,
  expiresAt: "2026-12-31T10:00:00.000Z",
  ...over,
});

test("ikinci soru işin adını ve tutarını söyler", () => {
  assert.equal(ikinciSoru(kart({ confirmAmounts: [{ label: "Faturanın tutarı", amount: 12500.5 }] })), "Metro Gıda faturası ödendi (Faturanın tutarı: 12.500,50 ₺). Kesin yapılsın mı?");
  assert.equal(ikinciSoru(kart({ money: [{ label: "Aralık gideri", delta: 1250 }] })), "Metro Gıda faturası ödendi (Aralık gideri: +1.250,00 ₺). Kesin yapılsın mı?");
  assert.equal(ikinciSoru(kart()), "Metro Gıda faturası ödendi. Kesin yapılsın mı?");
  const en = ikinciSoru(kart({ title: "Metro Gıda invoice paid.", dil: "en", confirmAmounts: [{ label: "Invoice amount", amount: 12500.5 }] }), "en");
  assert.equal(en.replace(/\u00a0/g, " "), "Metro Gıda invoice paid (Invoice amount: 12,500.50 ₺). Are you sure?");
  // Başlıkta yazan tutar yinelenmez; başka bir tutarın parçası sayılmaz
  const tutarli = kart({ title: "Latte fiyatı 250,00 ₺ olacak", confirmAmounts: [{ label: "Fiyat", amount: 250 }] });
  assert.equal(ikinciSoru(tutarli), "Latte fiyatı 250,00 ₺ olacak. Kesin yapılsın mı?");
  assert.match(ikinciSoru({ ...tutarli, title: "Latte fiyatı 1.250,00 ₺ olacak" }), /\(Fiyat: 250,00 ₺\)/);
  assert.equal(ikinciSoru(kart({ title: "Deniz'in ücreti değişecek", confirmAmounts: [{ label: "Ücret", amount: 45_000 }] }), "tr", { tutarsiz: true }), "Deniz'in ücreti değişecek. Kesin yapılsın mı?");
});

test("sohbet yalnız her yanıtı temiz diye işaretliyken temiz sayılır", () => {
  const u = (over: Partial<ChatMessage> = {}): ChatMessage => ({ role: "user", text: "soru", ...over });
  const a = (over: Partial<ChatMessage> = {}): ChatMessage => ({ role: "assistant", text: "yanıt", ...over });
  assert.equal(sohbetTemizMi([]), true);
  assert.equal(sohbetTemizMi([u(), a({ temiz: true })]), true);
  assert.equal(sohbetTemizMi([u(), a()]), false, "geçmişten açılan ya da eski sekmenin yanıtı");
  assert.equal(sohbetTemizMi([u({ photoId: 4 }), a({ temiz: true })]), false, "fiş eklenmiş");
  assert.equal(sohbetTemizMi([u(), a({ temiz: true }), u(), a()]), false);
  // İşaret yalnız biten yanıttan gelir ve sekmeden geri yüklenir
  assert.equal(onReplyEvent(a(), { type: "done", reason: "end", left: 3, temiz: true }).temiz, true);
  assert.equal(onReplyEvent(a(), { type: "done", reason: "end", left: 3 }).temiz, undefined);
  assert.equal(restoreMessages([u(), a({ temiz: true })])[1].temiz, true);
  assert.equal(restoreMessages([u(), { ...a(), temiz: "evet" } as unknown as ChatMessage])[1].temiz, undefined);
  assert.ok(historyForRequest([u(), a({ temiz: true })]).every((t) => !("temiz" in t)), "geçmişin turu değişmez");
});

test("istek: geçmişin temiz işareti isteğe bağlı, yalnız true", () => {
  const ok = (v: Record<string, unknown>) => assistantRequest.safeParse({ message: "latte bitti", ...v });
  assert.equal(ok({}).data?.gecmisTemiz, undefined);
  assert.equal(ok({ gecmisTemiz: true }).data?.gecmisTemiz, true);
  assert.equal(ok({ gecmisTemiz: false }).success, false);
});

test("sınıf anahtarları işlem adlarıdır", () => {
  for (const n of Object.keys(SORMA_SINIFI)) assert.ok(isOpName(n), n);
  const hemen: OpName[] = OP_NAMES.filter((n) => SORMA_SINIFI[n] === "hemen");
  assert.equal(hemen.length, 15);
});
