// Mağazanın ürün sayfası: kaydettikten sonra sayfa yenilenir ve form yeni değerlerle baştan kurulur; "Kaydedildi" notu buna
// rağmen durur (src/components/magaza/urun-formu.tsx › DuzenlenenUrunFormu). Bir alan değişince ya da sayfadan ayrılınca kalkar.
// Fiyat düşürülünce eski fiyatı liste fiyatına yazma önerisi: yalnız alanı doldurur, Kaydet'e dek hiçbir şey gitmez.
// Basılan düğme kalkınca ya da kapanınca klavyenin odağı sayfanın gövdesinde kalmaz.
// Çalıştırma: npx tsx --test tests/magaza-urun-formu.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import type { ReactNode } from "react";

import type { UrunFormuProps } from "../src/components/magaza/urun-formu";
import { NITELIK_EN_COK } from "../src/lib/perakende/katalog";
import { kdvGorunumu } from "../src/lib/perakende/vergi";
import { sahne, sahteOrtam, turAdi, yazi } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
const giden: unknown[] = [];
let yenileme = 0;
stub("server-only", {});
stub("next/navigation", { ...require("next/navigation"), useRouter: () => ({ push() {}, refresh: () => void yenileme++ }), usePathname: () => "/panel/magaza/urunler/5" });
stub("../src/server/actions/magaza-urun", {
  magazaUrunuKaydet: async (_sube: string, v: unknown) => {
    giden.push(v);
    return { ok: true, id: 5, rev: 2, eslesme: null };
  },
});

const urun = (o: Partial<NonNullable<UrunFormuProps["urun"]>> = {}) =>
  ({ id: 5, subeId: "nairobi", ad: "Sample shirt", barkod: null, sku: null, grupKodu: null, nitelikler: [], kategoriYolu: null, satisBirimi: "adet", fiyat: 1500, listeFiyati: null, vergiKodu: null, azEsigi: null, menseUlke: null, ambalajBirimi: null, miktarBirimi: null, siniflandirmaKodu: null, aktif: true, arsivlendi: null, rev: 1, olusturuldu: "", guncellendi: "", ...o }) as NonNullable<UrunFormuProps["urun"]>;

test("Kaydedildi notu yenilemeyle baştan kurulan formda da görünür; alan değişince ve sayfadan ayrılınca kalkar", async () => {
  const { DuzenlenenUrunFormu } = await import("../src/components/magaza/urun-formu");
  const ortam = sahteOrtam();
  try {
    const sabit = { subeId: "nairobi", dil: "en" as const, currency: "KES", yerel: "en-KE", kesir: 0, maliyet: false, kategoriOnerileri: [], vergi: kdvGorunumu("KE", "en", null), azVarsayilan: 5, okuyucu: false };
    const sayfa = sahne(DuzenlenenUrunFormu, { ...sabit, urun: urun() });
    const formOgesi = () => sayfa.tek((e) => turAdi(e) === "UrunFormu", "form");
    const ac = () => sahne(formOgesi().type as (p: object) => ReactNode, formOgesi().props);
    type Form = ReturnType<typeof ac>;
    const not = (f: Form) => f.bul((e) => e.props["data-kaydedildi"] !== undefined).map((e) => yazi(e));

    let form = ac();
    const ilkAnahtar = formOgesi().key;
    assert.deepEqual(not(form), []);
    (form.tek((e) => e.type === "form").props.onSubmit as (e: unknown) => void)({ preventDefault() {} });
    await form.bekle();
    assert.deepEqual([giden.length, yenileme], [1, 1]);
    form.ciz(formOgesi().props);
    assert.deepEqual(not(form), ["Saved"]);

    // Sayfa yenilendi: ürün yeni sürümüyle geldi, form baştan kurulur (anahtar değişti), not yerinde
    form.kaldir();
    sayfa.ciz({ urun: urun({ rev: 2 }) });
    assert.notEqual(formOgesi().key, ilkAnahtar);
    form = ac();
    assert.deepEqual(not(form), ["Saved"]);

    // Yeni bir değişiklik kaydedilmedi: not kalkar
    (form.tek((e) => e.type === "form").props.onChange as (e: unknown) => void)({});
    form.ciz(formOgesi().props);
    assert.deepEqual(not(form), []);
    form.kaldir();

    // Yalnız eşik değişince sürüm artmaz: anahtarda eşik de var
    const once = formOgesi().key;
    sayfa.ciz({ urun: urun({ rev: 2, azEsigi: 3 }) });
    assert.notEqual(formOgesi().key, once);
    sayfa.kaldir();
  } finally {
    ortam.kaldir();
  }
});

test("fiyatı 0 olan ürün: alanın altında uyarı, kayıt açık; kayıttan sonra kasaya ne zaman gideceği", async () => {
  const { DuzenlenenUrunFormu } = await import("../src/components/magaza/urun-formu");
  const ortam = sahteOrtam();
  try {
    for (const [dil, sifir, sure] of [
      ["en", "A product priced 0 is not sent to the till and cannot be sold", "Reaches the till by itself: within 10 minutes while the day is open there or a document is waiting for the product, otherwise when the day is opened. If you are in a hurry, tap Admin › Products › Refresh products on the till"],
      ["tr", "Fiyatı 0 olan ürün kasaya gitmez, satılamaz", "Kasaya kendiliğinden gider: gün açıkken ya da ürünü bekleyen bir belge varken 10 dakika içinde, yoksa gün açılınca. Acele varsa kasada Yönetim › Ürünler › Menüyü yenile'ye basın"],
    ] as const) {
      const sabit = { subeId: "nairobi", dil, currency: "KES", yerel: "en-KE", kesir: 0, maliyet: false, kategoriOnerileri: [], vergi: kdvGorunumu("KE", dil, null), azVarsayilan: 5, okuyucu: false };
      const ac = (fiyat: number) => {
        const sayfa = sahne(DuzenlenenUrunFormu, { ...sabit, urun: urun({ fiyat }) });
        const formOgesi = () => sayfa.tek((e) => turAdi(e) === "UrunFormu", "form");
        const form = sahne(formOgesi().type as (p: object) => ReactNode, formOgesi().props);
        const ipucu = () => {
          const [alan] = form.bul((e) => e.props.htmlFor !== undefined && String(e.props.label ?? "").includes("(KES)"));
          return JSON.stringify(alan.props.hint ?? null);
        };
        return { form, formOgesi, ipucu };
      };
      assert.ok(ac(0).ipucu().includes(sifir), dil);
      assert.equal(ac(1500).ipucu(), "null", "fiyatı olan üründe uyarı yok");
      for (const [fiyat, beklenen] of [[1500, [sure]], [0, []]] as const) {
        const { form, formOgesi } = ac(fiyat);
        const not = () => form.bul((e) => e.props["data-kasaya-suresi"] !== undefined).map((e) => yazi(e));
        assert.deepEqual(not(), []);
        (form.tek((e) => e.type === "form").props.onSubmit as (e: unknown) => void)({ preventDefault() {} });
        await form.bekle();
        form.ciz(formOgesi().props);
        assert.deepEqual(not(), beklenen, `${dil}: ${fiyat}`);
      }
    }
  } finally {
    ortam.kaldir();
  }
});

test("fiyat düşürülünce eski fiyatı üstü çizili gösterme önerisi: liste fiyatını doldurur, kendisi hiçbir şey kaydetmez", async () => {
  const { DuzenlenenUrunFormu } = await import("../src/components/magaza/urun-formu");
  const ortam = sahteOrtam();
  try {
    for (const [dil, currency, yerel, kesir, eski, dusuk, metin, listeAlani] of [
      ["en", "KES", "en-KE", 0, 1_500_00, "1250", "Show the old price (1,500 KES) struck through", "1500"],
      ["tr", "TRY", "tr-TR", 2, 1_500_50, "1250,75", "Eski fiyatı (1.500,50 ₺) üstü çizili göster", "1500.50"],
    ] as const) {
      const sabit = { subeId: "ornek", dil, currency, yerel, kesir, maliyet: false, kategoriOnerileri: [], vergi: kdvGorunumu("KE", dil, null), azVarsayilan: 5, okuyucu: false };
      const ac = (o: Parameters<typeof urun>[0]) => {
        const sayfa = sahne(DuzenlenenUrunFormu, { ...sabit, urun: urun(o) });
        const p = sayfa.tek((e) => turAdi(e) === "UrunFormu", "form");
        const form = sahne(p.type as (x: object) => ReactNode, p.props);
        const alan = (ad: string) => form.tek((e) => e.props["data-alan"] === ad, ad);
        const yaz = (ad: string, value: string) => {
          (alan(ad).props.onChange as (e: unknown) => void)({ target: { value } });
          form.ciz(p.props);
        };
        const oneri = () => form.bul((e) => e.props["data-eski-fiyati-goster"] !== undefined);
        return { form, alan, yaz, oneri, ciz: () => form.ciz(p.props) };
      };
      const once = giden.length;
      const f = ac({ fiyat: eski, listeFiyati: null });
      assert.deepEqual(f.oneri(), [], "fiyat değişmeden öneri yok");
      for (const x of ["", "0", "abc", listeAlani, "99999"]) {
        f.yaz("fiyat", x);
        assert.deepEqual(f.oneri(), [], `${dil}: "${x}" düşürülmüş fiyat değil`);
      }
      f.yaz("fiyat", dusuk);
      const [dugme] = f.oneri();
      assert.equal(yazi(dugme).replace(/\s/g, " "), metin);
      assert.equal(dugme.props.type, "button", "formu göndermez");
      assert.equal(f.alan("listeFiyati").props.value, "", "kendiliğinden dolmaz");
      // Basılan düğme kalkar: odak dolan alana geçer
      let odak = 0;
      (f.alan("listeFiyati").props.ref as { current: unknown }).current = { focus: () => void odak++ };
      (dugme.props.onClick as () => void)();
      f.ciz();
      assert.equal(odak, 1, "odak liste fiyatı alanında");
      assert.equal(f.alan("listeFiyati").props.value, listeAlani);
      assert.equal(f.alan("fiyat").props.value, dusuk, "yeni fiyat yerinde");
      assert.deepEqual(f.oneri(), [], "dolunca öneri kalkar");
      assert.equal(giden.length, once, "Kaydet'e basılmadan hiçbir şey gitmez");
      (f.form.tek((e) => e.type === "form").props.onSubmit as (e: unknown) => void)({ preventDefault() {} });
      await f.form.bekle();
      assert.equal(giden.length, once + 1);
      const { alanlar } = giden[once] as { alanlar: { fiyat: number; listeFiyati: number } };
      assert.deepEqual([alanlar.fiyat, alanlar.listeFiyati], [dil === "en" ? 1_250_00 : 1_250_75, eski]);

      // Liste fiyatı dolu olan üründe öneri yok: indirimsiz fiyat zaten yazılı
      const dolu = ac({ fiyat: eski, listeFiyati: eski + 100_00 });
      dolu.yaz("fiyat", dusuk);
      assert.deepEqual(dolu.oneri(), []);

      // Satış birimi de değiştiyse eski fiyat başka birimin fiyatıdır: önerilmez, birim geri gelince yine önerilir
      const birimli = ac({ fiyat: eski, listeFiyati: null });
      birimli.yaz("satisBirimi", "metre");
      birimli.yaz("fiyat", dusuk);
      assert.deepEqual(birimli.oneri(), [], `${dil}: adedin fiyatı metrenin eski fiyatı değil`);
      birimli.yaz("satisBirimi", "adet");
      assert.equal(birimli.oneri().length, 1);

      // Birim öneriden sonra değişirse önerinin yazdığı fiyat kalkar; elle yazılan liste fiyatına dokunulmaz
      const oneriyeBas = () => {
        (birimli.oneri()[0].props.onClick as () => void)();
        birimli.ciz();
        assert.equal(birimli.alan("listeFiyati").props.value, listeAlani);
      };
      oneriyeBas();
      birimli.yaz("satisBirimi", "metre");
      assert.equal(birimli.alan("listeFiyati").props.value, "");
      birimli.yaz("satisBirimi", "adet");
      oneriyeBas();
      birimli.yaz("listeFiyati", "2000");
      birimli.yaz("satisBirimi", "metre");
      assert.equal(birimli.alan("listeFiyati").props.value, "2000");
    }
  } finally {
    ortam.kaldir();
  }
});

/** Sahte belge: odaktaki öğe düşünce gövdede; `kutu` odaklanınca adını yazan öğe */
const odakSahnesi = (document: Record<string, unknown>) => {
  const body = {};
  Object.assign(document, { body, activeElement: body });
  const kutu = (ad: string) => {
    const el = { ad, focus: () => void (document.activeElement = el) };
    return el;
  };
  return { kutu, odak: () => (document.activeElement as { ad?: string }).ad ?? null, dusur: () => void (document.activeElement = body) };
};

test("düşen odak: nitelik satırı kalkınca Ekle'ye, Ekle kalkınca yeni satırın adına, kayıttan sonra Kaydet'e; kişi başka yerdeyse oynamaz", async () => {
  const { DuzenlenenUrunFormu } = await import("../src/components/magaza/urun-formu");
  const ortam = sahteOrtam();
  const o = odakSahnesi(ortam.document);
  try {
    const sabit = { subeId: "ornek", dil: "tr" as const, currency: "TRY", yerel: "tr-TR", kesir: 2, maliyet: false, kategoriOnerileri: [], vergi: kdvGorunumu("TR", "tr", null), azVarsayilan: 5, okuyucu: false };
    const nitelikler = Array.from({ length: NITELIK_EN_COK - 1 }, (_, i) => ({ name: `N${i}`, value: "x" }));
    const sayfa = sahne(DuzenlenenUrunFormu, { ...sabit, urun: { ...urun({ fiyat: 100_00 }), nitelikler } });
    const p = sayfa.tek((e) => turAdi(e) === "UrunFormu", "form");
    const form = sahne(p.type as (x: object) => ReactNode, p.props);
    const tek = (ad: string, deger?: unknown) => form.tek((e) => (deger === undefined ? e.props[ad] !== undefined : e.props[ad] === deger), ad);
    const ref = (ad: string, deger?: unknown) => tek(ad, deger).props.ref as { current: unknown };
    const bas = (ad: string, deger?: unknown) => (tek(ad, deger).props.onClick as () => void)();
    assert.equal(o.odak(), null, "açılışta odak oynamaz");

    // Son satır eklenince "Ekle" kalkar (React ref'ini boşaltır)
    const ekle = ref("data-nitelik-ekle");
    ref("data-nitelik-adi", NITELIK_EN_COK - 2).current = o.kutu("son ad");
    bas("data-nitelik-ekle");
    assert.deepEqual(form.bul((e) => e.props["data-nitelik-ekle"] !== undefined), []);
    assert.equal(o.odak(), "son ad");
    assert.equal(form.bul((e) => e.props["data-nitelik-adi"] !== undefined && e.props.ref !== undefined).length, 1, "yalnız son satırın adı");

    // Satır kaldırılınca "Ekle" geri gelir ve odağı alır
    o.dusur();
    ekle.current = o.kutu("ekle");
    bas("data-nitelik-kaldir", 2);
    assert.equal(o.odak(), "ekle");
    o.kutu("ad kutusu").focus();
    bas("data-nitelik-kaldir", 0);
    assert.equal(o.odak(), "ad kutusu", "kişi başka yere geçtiyse dokunulmaz");

    // Sayfadan çıkıp geri dönmek (etkiler yeniden çalışır) yeni bir basış değildir
    o.dusur();
    form.geriDon();
    assert.equal(o.odak(), null, "geri dönüşte odak oynamaz");
    bas("data-nitelik-kaldir", 0);
    assert.equal(o.odak(), "ekle", "sonraki basışta yine çalışır");

    // Kaydet sürerken kapanır, bitince odağı geri alır
    o.kutu("ad kutusu").focus();
    ref("data-urun-kaydet").current = o.kutu("kaydet");
    const kaydet = async () => {
      (form.tek((e) => e.type === "form").props.onSubmit as (e: unknown) => void)({ preventDefault() {} });
      await form.bekle();
      form.ciz(p.props);
    };
    await kaydet();
    assert.equal(o.odak(), "ad kutusu", "Enter ile kaydeden alanında kalır");
    o.dusur();
    await kaydet();
    assert.equal(o.odak(), "kaydet");
    o.dusur();
    form.geriDon();
    assert.equal(o.odak(), null, "kayıttan sonraki geri dönüşte de");
  } finally {
    ortam.kaldir();
  }
});
