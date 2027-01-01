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
import { assistantRequest, historyForRequest, sohbetTemizMi, type ChatMessage } from "../src/lib/assistant/protocol";
import { onReplyEvent, restoreMessages } from "../src/lib/assistant/reply";
import { ikinciSoru, kartSinifi, planSinifi, SORMA_SINIFI, tabloSinifi, yuksekSinif, type SormaKosullari } from "../src/lib/assistant/sorma-sinifi";

const TEMIZ: SormaKosullari = { geriAlinir: true, temiz: true, adlar: ["Latte"], soz: "Latte bitti, tükendi yap" };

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
  ];
  for (const [ad, soz] of gecer) assert.equal(adGeciyor(ad, soz), true, `${ad} ← ${soz}`);
});

test("kararsız kalınca ad geçmiyor sayılır", () => {
  const gecmez: [string, string][] = [
    ["Latte", "evet yap"],
    ["Latte", ""],
    ["Latte", "lattemsi bir şey"],
    ["Buzlu Latte", "latte bitti"],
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
  for (const ad of ["panel_rehberi", "islem_rehberi", "karaoke_ozeti"]) assert.equal(disMetinOkur(ad), false, ad);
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
  assert.equal(en.replace(/\u00a0/g, " "), "Metro Gıda invoice paid (Invoice amount: 12,500.50 ₺). Do it for sure?");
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
  assert.equal(hemen.length, 14);
});
