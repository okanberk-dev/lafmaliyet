// Sesle istenen işte eksik ya da bulunamayan bilgi (docs/ASISTAN-SES.md › Sesle iş yapma; src/server/asistan-ses/eksik.ts): model için
// yazılmış hata metni kişiye hiçbir dilde gitmez; ajana alanın adı, kişiye doğal bir soru gider. Kişiye yazılmış neden (KartReddi) aynen kalır.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { OP_INPUTS, OP_NAMES, type OpName } from "../src/lib/assistant/op-specs";
import { DOGRUDAN_ARACLAR, SESE_KAPALI_ALANLAR } from "../src/lib/asistan-ses/op-araclari";
import { soyleMetin } from "../src/lib/asistan-ses/soyle-metin";
import { tutarli } from "../src/lib/asistan-ses/soylenen";
import { DILLER } from "../src/lib/dil";
import { eksikBilgi } from "../src/server/asistan-ses/eksik";

const alanlari = (arac: OpName) => Object.keys(OP_INPUTS[arac].shape as object).filter((a) => !SESE_KAPALI_ALANLAR.has(a));
/** Modele yazılmış metnin izleri: kullanıcıya sordurma, araç ve alan adı, panel yolu, şema sözü */
const MODELE = /kullanıcı|asistan|rehber|varsayma|uydurma|\buser\b|_|\/panel|JSON|gerekli|geçersiz|zod|invalid|required/i;
const KISIYE = (soyle: string, neden: string) => {
  assert.ok(soyle.trim(), neden);
  assert.doesNotMatch(soyle, MODELE, `${neden}: ${soyle}`);
  assert.equal(tutarli(soyle), false, soyle);
  // Birleşik alan adı ("harcamalaraYaz") söze girmez
  assert.doesNotMatch(soyle, /\p{Ll}\p{Lu}/u, soyle);
};

describe("eksik bilgi", () => {
  test("bütün işler, her alanı eksikken: ajana alanın adı, kişiye iki dilde doğal soru", () => {
    for (const arac of OP_NAMES)
      for (const dil of DILLER)
        for (const alan of alanlari(arac)) {
          for (const neden of [{ alanlar: [alan] }, { metin: `Yeni kaydın ${alan} alanı gerekli. Kullanıcıya sor, uydurma.` }]) {
            const r = eksikBilgi(arac, {}, neden, dil);
            assert.deepEqual(r.alanlar, [alan], `${arac}.${alan}`);
            KISIYE(r.soyle, `${arac}.${alan}`);
          }
        }
  });

  test("ajana verilmeyen alan (modelin notu, fiş fotoğrafı) istenmez; metindeki \"not\" sözü alan sanılmaz", () => {
    for (const arac of OP_NAMES)
      for (const neden of [{ alanlar: ["not"] }, { metin: "Tamam yanıtında not tutulmaz: aciklama verme; sorun varsa durum sorun olur." }, { metin: "fisFotografi gerekli." }])
        for (const alan of eksikBilgi(arac, {}, neden, "tr").alanlar) assert.ok(!SESE_KAPALI_ALANLAR.has(alan), `${arac}: ${alan}`);
  });

  test("doğrudan araçların zorunlu alanının kendi sorusu var; genel cümleye düşmez", () => {
    for (const arac of DOGRUDAN_ARACLAR)
      for (const alan of alanlari(arac)) {
        const istege = (OP_INPUTS[arac].shape as Record<string, { isOptional: () => boolean }>)[alan].isOptional();
        if (istege) continue;
        for (const dil of DILLER) assert.notEqual(eksikBilgi(arac, {}, { alanlar: [alan] }, dil).soyle, soyleMetin(dil).eksik, `${arac}.${alan}`);
      }
  });

  test("örnekler: hatırlatıcının günü, kontrol maddesinin durumu ve ölçümü; verilen alan yeniden sorulmaz", () => {
    const hatirlatici = { metin: "Yeni hatırlatıcının baslik ve tarih alanları gerekli. Eksik olanı kullanıcıya sor." };
    assert.deepEqual(eksikBilgi("hatirlaticim_kaydet", { baslik: "Sütçüyü ara" }, hatirlatici, "tr"), { alanlar: ["tarih"], soyle: "Hangi gün hatırlatayım?" });
    assert.deepEqual(eksikBilgi("hatirlaticim_kaydet", { baslik: "Sütçüyü ara" }, hatirlatici, "en"), { alanlar: ["tarih"], soyle: "What day should I remind you?" });
    assert.deepEqual(eksikBilgi("hatirlaticim_kaydet", {}, hatirlatici, "tr"), { alanlar: ["baslik", "tarih"], soyle: "Neyi hatırlatayım?" });
    assert.deepEqual(eksikBilgi("kontrol_maddesi_yanitla", { madde: "Dolap" }, { metin: "Dolap için durum (tamam ya da sorun) gerekli. Kullanıcı söylemediyse sor, varsayma." }, "tr"), { alanlar: ["durum"], soyle: "Tamam mı, sorun mu var?" });
    assert.deepEqual(eksikBilgi("kontrol_maddesi_yanitla", { madde: "Dolap", durum: "tamam" }, { metin: "Dolap ölçüm maddesi: durum değil deger verilir. Değeri kullanıcıya sor, uydurma." }, "tr"), { alanlar: ["deger"], soyle: "Ölçtüğünüz değer kaç?" });
  });

  test("bulunamayan ad: kişi yanlış duyulan adı duyar; ödeme ve cari işinde ad söylenmez", () => {
    const yok = (ad: string) => ({ metin: `Siteye bağlı ürün bulunamadı: “${ad}”. Adını ara ile bulun.` });
    assert.deepEqual(eksikBilgi("urun_tukendi_yap", { urun: "late mate" }, yok("late mate"), "tr"), { alanlar: ["urun"], soyle: "“late mate” adıyla kayıt bulamadım. Adını yeniden söyler misiniz?" });
    assert.match(eksikBilgi("urun_tukendi_yap", { urun: "late mate" }, yok("late mate"), "en").soyle, /couldn’t find “late mate”/);
    const odeme = eksikBilgi("fatura_odendi", { tedarikci: "Ali Kasap", durum: "odendi" }, { metin: "“Ali Kasap” adına ödenmemiş fatura bulunamadı (tedarikci_ozeti ile adı ve faturaları kontrol edin)." }, "tr");
    assert.deepEqual(odeme, { alanlar: ["tedarikci"], soyle: "Bu bilgiyle kayıt bulamadım. Yeniden, tam söyler misiniz?" });
    KISIYE(eksikBilgi("urun_tukendi_yap", { urun: "Latte 45.000 TL" }, yok("Latte 45.000 TL"), "tr").soyle, "tutarlı ad");
  });

  test("önizleme dosyalarındaki bütün model metinleri: hiçbiri hiçbir dilde kişiye gitmez", () => {
    const dizin = "src/server/assistant-ops";
    const metinler = readdirSync(dizin)
      .filter((f) => f.endsWith(".ts"))
      .flatMap((f) => [...readFileSync(`${dizin}/${f}`, "utf8").matchAll(/new ToolInputError\(\s*(["`])((?:\\.|(?!\1)[\s\S])*)\1/g)].map((x) => x[2]));
    assert.ok(metinler.length > 60, String(metinler.length));
    for (const metin of metinler) for (const arac of DOGRUDAN_ARACLAR) for (const dil of DILLER) KISIYE(eksikBilgi(arac, { urun: "Latte" }, { metin }, dil).soyle, metin);
  });
});
