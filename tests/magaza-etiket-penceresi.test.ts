// Etiket penceresinin indirim seçeneği (docs/PERAKENDE-KATALOG.md §9.10): yalnız indirimde ürün varsa ve sayısıyla çıkar,
// kapalı başlar, kapalıyken istek önceki gibi gider; kasanın yeni fiyatı ne zaman aldığı her zaman yazar.
// Basılan düğme kapanınca ya da kalkınca klavyenin odağı sayfanın gövdesinde kalmaz.
// Çalıştırma: npx tsx --test tests/magaza-etiket-penceresi.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import type { ReactNode } from "react";

import type { EtiketOzeti } from "../src/server/perakende/etiket";
import { sahne, sahteOrtam, turAdi, yazi } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
let ozet: EtiketOzeti;
let topluSonuc: unknown;
let kodYaniti: unknown = { ok: false, kod: "genel", metin: "" };
stub("server-only", {});
stub("next/navigation", { ...require("next/navigation"), useRouter: () => ({ push() {}, refresh() {} }), usePathname: () => "/panel/magaza/urunler" });
stub("../src/server/actions/magaza-urun", { magazaEtiketOzeti: async () => ({ ok: true, ozet }), magazaIciKodlariVer: async () => kodYaniti, magazaTopluOnizle: async () => ({ ok: true, onizleme: { toplam: 3, degisecek: 2, atlanan: {}, satirlar: [], sozcukIci: 0, kuralHatasi: null, hedef: [[1, 1], [2, 1]] } }), magazaTopluUygula: async () => ({ ok: true, sonuc: topluSonuc }) });

test("eski fiyat seçeneği yalnız indirimde ürün varsa, sayısıyla ve kapalı gelir; istek yalnız seçilince taşır; kasa uyarısı hep yazar", async () => {
  const { EtiketDugmesi } = await import("../src/components/magaza/etiket-penceresi");
  const ortam = sahteOrtam();
  const eskiFetch = globalThis.fetch;
  const govdeler: Record<string, unknown>[] = [];
  globalThis.fetch = (async (_url: string, o: { body: string }) => {
    govdeler.push(JSON.parse(o.body));
    return Response.json({ metin: "x" }, { status: 400 });
  }) as unknown as typeof fetch;
  try {
    for (const [dil, yerel, indirimli, secenek, uyari] of [
      ["tr", "tr-TR", 38, "Eski fiyatı üstü çizili yaz|38 ürün indirimde", "Kasa yeni fiyatı ürünleri yenileyince alır; etiketi ondan önce rafa koymayın"],
      ["en", "en-KE", 1, "Show the old price struck through|1 product is discounted", "The till charges a new price after it refreshes its products; don't put the label on the shelf before that"],
      ["en", "en-KE", 0, null, "The till charges a new price after it refreshes its products; don't put the label on the shelf before that"],
    ] as const) {
      ozet = { urun: 40, arsiv: 0, fiyatsiz: [], satisDisi: 0, indirimli, adet: null, sorunlar: [] };
      const dugme = sahne(EtiketDugmesi, { subeId: "ornek", dil, yerel, hedef: { ids: [1, 2] } });
      (dugme.tek((e) => e.props["data-etiket-ac"] !== undefined).props.onClick as () => void)();
      dugme.ciz({ subeId: "ornek", dil, yerel, hedef: { ids: [1, 2] } });
      const p = dugme.tek((e) => turAdi(e) === "EtiketPenceresi", "pencere");
      const pencere = sahne(p.type as (x: object) => ReactNode, p.props);
      await pencere.bekle();
      pencere.ciz(p.props);
      assert.equal(yazi(pencere.tek((e) => e.props["data-etiket-kasa-uyarisi"] !== undefined, "uyarı")), uyari);
      assert.match(yazi(pencere.tek((e) => e.props["data-etiket-yazicisi"] !== undefined, "yazıcı satırı")), dil === "en" ? /Admin › Labels › Prices changed$/ : /Yönetim › Etiket › Fiyatı değişenler$/);
      const kutu = () => pencere.bul((e) => e.props["data-etiket-indirim"] !== undefined);
      const indir = async () => {
        (pencere.tek((e) => turAdi(e) === "Dialog").props.footer as { props: { children: { props: { onClick: () => void } }[] } }).props.children[1].props.onClick();
        await pencere.bekle();
        pencere.ciz(p.props);
      };
      const once = govdeler.length;
      await indir();
      assert.deepEqual(govdeler[once], { sube: "ornek", hedef: { ids: [1, 2] }, boy: "orta", kopya: 1, baslangic: 1 }, "kapalıyken istek önceki gibi");
      if (secenek === null) {
        assert.deepEqual(kutu(), [], "indirimde ürün yoksa seçenek yok");
        continue;
      }
      const etiketi = (kutu()[0].props.label as { props: { children: { props: { children: string } }[] } }).props.children.map((x) => x.props.children).join("|");
      assert.deepEqual([etiketi, kutu()[0].props.checked], [secenek, false]);
      (kutu()[0].props.onChange as (e: unknown) => void)({ target: { checked: true } });
      pencere.ciz(p.props);
      assert.equal(kutu()[0].props.checked, true);
      await indir();
      assert.equal(govdeler[once + 1].indirim, true);
    }
  } finally {
    globalThis.fetch = eskiFetch;
    ortam.kaldir();
  }
});

test("düşen odak: kod verilirken ilerlemeye ve sonucuna, hiç kod verilmediyse düğmeye; PDF'ten sonra indirme düğmesine", async () => {
  const { EtiketDugmesi } = await import("../src/components/magaza/etiket-penceresi");
  const body = {};
  const ortam = sahteOrtam();
  const document: Record<string, unknown> = Object.assign(ortam.document, { body, activeElement: body });
  const kutu = (textContent = "") => {
    const el = { textContent, focus: () => void (document.activeElement = el) };
    return el;
  };
  const eskiFetch = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ metin: "x" }, { status: 400 })) as unknown as typeof fetch;
  try {
    ozet = { urun: 1, arsiv: 0, fiyatsiz: [], satisDisi: 0, indirimli: 0, adet: null, sorunlar: [{ id: 1, ad: "Sample shirt", nitelik: null, barkod: null, karakter: false, kisalan: [] }] } as unknown as EtiketOzeti;
    const dugme = sahne(EtiketDugmesi, { subeId: "ornek", dil: "tr", yerel: "tr-TR", hedef: { ids: [1] } });
    (dugme.tek((e) => e.props["data-etiket-ac"] !== undefined).props.onClick as () => void)();
    const p = dugme.tek((e) => turAdi(e) === "EtiketPenceresi", "pencere");
    const pencere = sahne(p.type as (x: object) => ReactNode, p.props);
    await pencere.bekle();
    const kodDugmesi = () => pencere.tek((e) => e.props["data-kod-ver"] !== undefined, "kod düğmesi");
    const kodVer = kodDugmesi();
    const verKutusu = kutu();
    (kodVer.props.ref as { current: unknown }).current = verKutusu;
    // Kod verilemedi: ilerleme boşalır, geri gelen düğme odağı alır
    (kodVer.props.onClick as () => void)();
    const durum = pencere.tek((e) => e.props["data-kod-durumu"] !== undefined, "kod durumu");
    assert.equal(durum.props.tabIndex, -1);
    const durumKutusu = kutu();
    (durum.props.ref as { current: unknown }).current = durumKutusu;
    durumKutusu.focus();
    await pencere.bekle();
    assert.equal(document.activeElement, verKutusu);

    // Kod verildi: odak ilerlemeye geçer, sonuç aynı kutuda yazar ve odak orada kalır
    kodYaniti = { ok: true, sonuc: { verilen: 1, zatenVar: 0, olmayan: [] } };
    document.activeElement = body;
    durumKutusu.textContent = "1 ürüne kod verildi";
    (kodDugmesi().props.onClick as () => void)();
    assert.equal(document.activeElement, durumKutusu);
    await pencere.bekle();
    assert.equal(document.activeElement, durumKutusu);

    // PDF hazırlanırken düğme kapanır, bitince odağı geri alır
    const indir = (pencere.tek((e) => turAdi(e) === "Dialog").props.footer as { props: { children: { props: { onClick: () => void; ref: { current: unknown } } }[] } }).props.children[1];
    const indirKutusu = kutu();
    indir.props.ref.current = indirKutusu;
    document.activeElement = body;
    indir.props.onClick();
    await pencere.bekle();
    assert.equal(document.activeElement, indirKutusu);
  } finally {
    globalThis.fetch = eskiFetch;
    ortam.kaldir();
  }
});

test("toplu fiyat değişince etiketin iki yolu yazar: kasadaki etiket yazıcısı ve yalnız fiyatı değişenlerin A4 PDF'i; etiket kapalıysa ya da fiyat değişmediyse yazmaz", async () => {
  const { TopluIslem } = await import("../src/components/magaza/toplu-islem");
  const { etiketMetinleri } = await import("../src/lib/perakende/etiket-metin");
  assert.equal(etiketMetinleri("tr").yazici, "Etiket yazıcısı için: kasada Yönetim › Etiket › Fiyatı değişenler");
  assert.equal(etiketMetinleri("en").yazici, "For the label printer: on the till, Admin › Labels › Prices changed");
  const ortam = sahteOrtam();
  try {
    for (const [dil, etiket, uygulanan, ad] of [["tr", true, 2, "A4 etiket PDF'i"], ["en", true, 2, "A4 label PDF"], ["tr", false, 2, null], ["tr", true, 0, null]] as const) {
      topluSonuc = { uygulanan, atlanan: {}, degisenler: [], kimlikler: uygulanan ? [2, 7] : [] };
      const props = { open: true, onClose() {}, subeId: "ornek", dil, yerel: "tr-TR", currency: "KES", kesir: 0, hedef: { tur: "suzgec" as const, suzgec: { arama: "x" }, toplam: 3 }, vergi: { kra: false, kodlu: false, oranlar: [], varsayilan: null } as never, azVarsayilan: 2, etiket };
      const p = sahne(TopluIslem, props);
      const dugmeye = async (ad: string) => {
        const alt = p.tek((e) => turAdi(e) === "Dialog").props.footer as { props: { children: { props: Record<string, unknown> }[] } };
        (alt.props.children.find((x) => x?.props[ad] !== undefined)!.props.onClick as () => void)();
        await p.bekle();
        p.ciz(props);
      };
      (p.tek((e) => e.props["data-toplu-deger"] !== undefined).props.onChange as (e: unknown) => void)({ target: { value: "10" } });
      p.ciz(props);
      await dugmeye("data-toplu-onizle");
      await dugmeye("data-toplu-uygula");
      const satir = p.bul((e) => e.props["data-toplu-etiket"] !== undefined);
      if (ad === null) {
        assert.deepEqual(satir, [], `etiket ${etiket}, uygulanan ${uygulanan}`);
        continue;
      }
      assert.ok(yazi(satir[0]).includes(etiketMetinleri(dil).yazici), yazi(satir[0]));
      const d = p.tek((e) => turAdi(e) === "EtiketDugmesi", "etiket düğmesi");
      assert.deepEqual([d.props.hedef, d.props.ad], [{ ids: [2, 7] }, ad]);
    }
  } finally {
    ortam.kaldir();
  }
});
