// Tamamla penceresindeki "Hangi bölümden aldınız?" yanıtının ağ kopmalarındaki davranışı (src/components/magaza/fis-tamamla.tsx;
// docs/MAGAZA-STOK.md › Depo bölümleri), kanca sahnesinde (tests/helpers/kanca-sahnesi.ts): sunucu eylemleri bir belge benzetimi.
// - yazılıp yanıtı gelmeyen bölüm yanıtı: sorular yeniden okunur, yanıtlanmış ürün artık sorulmaz, Tamamla açılır;
// - yazılmadan düşen istek: soru kalır, yeniden denenir ya da "Bilmiyorum" denir;
// - sorular da okunamazsa yazılmış olabileceği söylenir, "Bilmiyorum" önce sunucuya bakar; başka telefonun yanıtladığı soru da böyle kalkar;
// - düzeltmenin yanıtı gelmezse seçim gösterilmez, yeniden yanıtlanana dek Tamamla kapalıdır.
// Kasada olmayan ürünün kartı da burada: pencerede uyarır, engellemez (docs/MAGAZA-STOK.md › Ürünü kasaya inmemiş belge).
// Sunucunun kuralları: tests/depo-bolumu-db.test.ts. Çalıştırma: npx tsx --test tests/fis-tamamla-ekran.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, beforeEach, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ComponentProps, type Context, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { SayilanYer } from "../src/server/perakende/stok-belgesi";
import type { OkutmaBolumuSecimi } from "../src/lib/perakende/depo-bolumu";
import type { KasadaYok } from "../src/lib/perakende/kasada-yok";

import { sahne, yazi, type Sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
type Ekran = typeof import("../src/components/magaza/fis-tamamla").FisTamamla;
type Props = ComponentProps<Ekran>;
type Oge = ReactElement<Record<string, unknown>>;
let FisTamamla: Ekran;
let KasadaYokKarti: typeof import("../src/components/magaza/kasada-yok").KasadaYokKarti;

// ---- Sunucunun benzetimi: okutma → ürün ve bölüm (null: bölümsüz); her ürün iki bölümde duruyor
const [A, B] = [1, 2];
let okutmalar: Record<string, { urunId: number; bolum: number | null }> = {};
let tamamlanan: unknown[][] = [];
let istekler: OkutmaBolumuSecimi[] = [];
/** Sıradaki bölüm değişikliğinin yanıtı: yazılıp gelmez, yazılmadan gelmez */
let ag: "yazildi" | "yazilmadi" | null = null;
/** Pencerenin verisi okunamıyor */
let onizlemeYok = false;
/** Belge açıldıktan sonra aynı yerde sayılmış ürünler */
let sayildi: SayilanYer[] | undefined;
/** Kasada görünmeyen ürünler */
let kasadaYok: KasadaYok | undefined;

const kopuk = () => Promise.reject(new TypeError("Failed to fetch"));
/** Yazıldığı bilinmeyen istek: "değiştirilemedi" denmez, yapılmış olabileceği ve kod yazar */
const BELIRSIZ = /^No answer from the panel; it may have been saved\. .+\(P-202\)$/;
const sorulanlar = () => [...new Set(Object.values(okutmalar).filter((o) => o.bolum === null).map((o) => o.urunId))].sort();
const bolumOf = (id: string) => okutmalar[id].bolum;

before(async () => {
  const src = (p: string) => join(__dirname, "..", "src", p);
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  sahte(src("server/actions/stok-belgesi.ts"), {
    stokTamamlamaOnizlemesi: async () =>
      onizlemeYok
        ? kopuk()
        : {
            ok: true,
            data: {
              belge: { surum: 1, durum: "taslak" },
              cihazlar: [],
              kasa: { durum: "destekliyor" },
              simdi: new Date().toISOString(),
              ozet: { urun: 1, adet: 1 },
              engeller: [],
              ...(sayildi ? { sayildi } : {}),
              ...(kasadaYok ? { kasadaYok } : {}),
              bolumSorulari: sorulanlar().map((urunId) => ({ urunId, ad: `Product ${urunId}`, adet: 1, bolumler: [{ id: A, ad: "Shelf A" }, { id: B, ad: "Shelf B" }] })),
            },
          },
    stokBelgesiniTamamla: async (...a: unknown[]) => {
      tamamlanan.push(a);
      return { ok: true, data: { kasaUyarisi: null } };
    },
  });
  sahte(src("server/actions/magaza-depo-bolumu.ts"), {
    magazaOkutmaBolumuDegistir: async (_belge: number, secim: OkutmaBolumuSecimi, hedef: number | null) => {
      const durum = ag;
      ag = null;
      istekler.push(secim);
      const degisen = Object.entries(okutmalar)
        .filter(([id, o]) => ("okutmaIds" in secim ? secim.okutmaIds.includes(id) : "urunId" in secim && o.urunId === secim.urunId && o.bolum === secim.kaynakBolumId) && o.bolum !== hedef)
        .map(([id]) => id);
      if (durum !== "yazilmadi") for (const id of degisen) okutmalar[id].bolum = hedef;
      return durum ? kopuk() : { ok: true, data: { okutma: degisen.length, okutmaIds: degisen } };
    },
  });
  sahte(src("components/magaza/sayim-depo.ts"), { cihazKimligi: () => "tel", depoAc: () => Promise.reject(new Error("yok")) });
  sahte(src("components/magaza/sayim-bitir.tsx"), { Uyari: () => null, OkutanCihazlar: () => null, genelMetin: () => "Something went wrong" });
  ({ FisTamamla } = await import("../src/components/magaza/fis-tamamla"));
  ({ KasadaYokKarti } = await import("../src/components/magaza/kasada-yok"));
});
beforeEach(() => {
  okutmalar = { o1: { urunId: 7, bolum: null } };
  [tamamlanan, istekler, ag, onizlemeYok, sayildi, kasadaYok] = [[], [], null, false, undefined, undefined];
});

const otur = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 1));
};

/** Pencere ve içindeki soru bileşeni: soru bileşeni pencerenin verdiği prop'larla kendi sahnesinde çizilir */
async function pencere() {
  const baglam = new Map<Context<unknown>, unknown>([[AppRouterContext as Context<unknown>, { refresh() {} }]]);
  const s = sahne<Props>(FisTamamla, { tur: "cikis", belgeId: 5, surum: 1, sube: "nairobi", kisiId: 1, dil: "en", yetkili: false }, { baglam });
  let soru: Sahne<Record<string, unknown>> | null = null;
  const esle = () => {
    const el = s.bul((e) => "sorular" in e.props)[0];
    if (!el) soru = null;
    else if (soru) soru.ciz(el.props);
    else soru = sahne(el.type as (p: Record<string, unknown>) => ReactNode, el.props);
  };
  const ogeler = (ad: string): Oge[] => [...s.bul((e) => ad in e.props), ...(soru?.bul((e) => ad in e.props) ?? [])];
  /** `sira`: aynı değeri taşıyan düğmelerin kaçıncısı (bölüm düğmeleri her üründe yinelenir) */
  const bas = async (ad: string, deger?: unknown, sira = 0) => {
    const e = ogeler(ad).filter((x) => deger === undefined || x.props[ad] === deger)[sira];
    assert.ok(e, `${ad} ekranda yok`);
    assert.ok(!e.props.disabled, `${ad} kapalı`);
    (e.props.onClick as () => void)();
    // Pencerenin durumu soru bileşenine prop olarak geçer: ikisi de oturana dek
    for (let i = 0; i < 3; i++) {
      await otur();
      esle();
    }
  };
  await bas("data-fis-tamamla");
  return {
    bas,
    sorulan: () => ogeler("data-bolum-sorusu").map((e) => e.props["data-bolum-sorusu"]),
    yanit: () => ogeler("data-bolum-yaniti").map((e) => e.props["data-bolum-yaniti"]),
    hata: () => (soru?.bul((e) => e.props.role === "alert") ?? []).map((e) => yazi(e)).join("|"),
    not: () => ogeler("data-bolum-sorulmuyor").map((e) => yazi(e)).join("|"),
    kasadaYok: () => s.bul((e) => e.type === KasadaYokKarti).map((e) => e.props.veri),
    sayildi: () => ogeler("data-sayildi-uyarisi").map((e) => [e.props["data-sayildi-uyarisi"], yazi(e)]),
    acikMi: () => !ogeler("data-tamamla-onay")[0].props.disabled,
  };
}

test("yazılıp yanıtı gelmeyen bölüm yanıtı: soru kalkar, Tamamla açılır, ürün adıyla yazar", async () => {
  const p = await pencere();
  assert.deepEqual([p.sorulan(), p.acikMi()], [[7], false]);
  ag = "yazildi";
  await p.bas("data-bolum-yanit-secenegi", A);
  assert.deepEqual([p.sorulan(), p.acikMi(), bolumOf("o1")], [[], true, A]);
  assert.match(p.not(), /^Product 7: .*scanning screen$/);
  await p.bas("data-tamamla-onay");
  assert.equal(tamamlanan.length, 1);
  assert.equal(tamamlanan[0].length, 3, "yanıtı bilinen ürün Bilmiyorum diye gitmez");
});

test("yazılmadan düşen istek: soru ve hata kalır, yeniden denenince yazılır", async () => {
  const p = await pencere();
  ag = "yazilmadi";
  await p.bas("data-bolum-yanit-secenegi", A);
  assert.deepEqual([p.sorulan(), p.yanit(), p.acikMi()], [[7], [], false]);
  assert.match(p.hata(), /Try again/);
  await p.bas("data-bolum-yanit-secenegi", A);
  assert.deepEqual([p.yanit(), p.acikMi(), p.hata(), bolumOf("o1")], [[A], true, "", A]);
});

test("sorular da okunamazsa: yeniden dokununca ya da Bilmiyorum denince önce sunucuya bakılır", async () => {
  for (const son of [A, B, null]) {
    okutmalar = { o1: { urunId: 7, bolum: null } };
    const p = await pencere();
    [ag, onizlemeYok] = ["yazildi", true];
    await p.bas("data-bolum-yanit-secenegi", A);
    assert.deepEqual([p.sorulan(), p.yanit(), p.acikMi()], [[7], [], false]);
    assert.match(p.hata(), BELIRSIZ);
    if (son === null) {
      await p.bas("data-bolum-bilmiyorum");
      assert.deepEqual([p.yanit(), p.acikMi()], [[], false], "bağlantı yokken Bilmiyorum yanıt sayılmaz");
      assert.match(p.hata(), BELIRSIZ, "ilk istek yazılmış olabilir, uyarısı yerinde kalır");
    }
    onizlemeYok = false;
    await (son === null ? p.bas("data-bolum-bilmiyorum") : p.bas("data-bolum-yanit-secenegi", son));
    assert.deepEqual([p.sorulan(), p.acikMi(), bolumOf("o1")], [[], true, A]);
    assert.match(p.not(), /Product 7/);
  }
});

test("istek yazılmadan düştüyse Bilmiyorum yanıttır, belgeyle gider", async () => {
  const p = await pencere();
  [ag, onizlemeYok] = ["yazilmadi", true];
  await p.bas("data-bolum-yanit-secenegi", A);
  onizlemeYok = false;
  await p.bas("data-bolum-bilmiyorum");
  assert.deepEqual([p.yanit(), p.acikMi(), p.not()], [["bilmiyorum"], true, ""]);
  await p.bas("data-tamamla-onay");
  assert.deepEqual(tamamlanan[0][3], [7]);
});

test("pencere açıkken başka telefon yanıtladı: dokununca soru kalkar, öteki ürünün yanıtı durur ve düzeltilebilir", async () => {
  okutmalar = { o1: { urunId: 7, bolum: null }, o2: { urunId: 8, bolum: null }, o3: { urunId: 9, bolum: null } };
  const q = await pencere();
  await q.bas("data-bolum-yanit-secenegi", B);
  await q.bas("data-bolum-bilmiyorum", 8);
  okutmalar.o3.bolum = A;
  // Üçüncü ürünün (9) düğmesi: ürünlerin A düğmeleri sırayla
  await q.bas("data-bolum-yanit-secenegi", A, 2);
  assert.deepEqual([q.sorulan(), q.yanit(), q.acikMi(), q.hata()], [[7, 8], [B, "bilmiyorum"], true, ""]);
  assert.match(q.not(), /Product 9/);
  await q.bas("data-bolum-yanit-secenegi", A);
  assert.deepEqual([bolumOf("o1"), bolumOf("o3")], [A, A]);
});

for (const durum of ["yazildi", "yazilmadi"] as const)
  test(`düzeltmenin yanıtı gelmezse (${durum}) seçim gösterilmez, Tamamla yeniden yanıtlanınca açılır`, async () => {
    for (const son of [A, B, null]) {
      okutmalar = { o1: { urunId: 7, bolum: null } };
      const p = await pencere();
      await p.bas("data-bolum-yanit-secenegi", A);
      assert.equal(p.acikMi(), true);
      ag = durum;
      await p.bas("data-bolum-yanit-secenegi", B);
      assert.deepEqual([p.sorulan(), p.yanit(), p.acikMi()], [[7], [], false]);
      assert.match(p.hata(), BELIRSIZ);
      await (son === null ? p.bas("data-bolum-bilmiyorum") : p.bas("data-bolum-yanit-secenegi", son));
      assert.deepEqual([p.yanit(), p.acikMi(), p.hata(), bolumOf("o1")], [[son ?? "bilmiyorum"], true, "", son]);
      assert.deepEqual(istekler.at(-1), { okutmaIds: ["o1"] });
    }
  });

test("belge açıldıktan sonra sayılan ürünler iki uçta ayrı söylenir, Tamamla açık kalır", async () => {
  okutmalar = {};
  sayildi = [
    { yon: "cikis", yer: null, sayimlar: [6], urunler: ["Product 7"] },
    { yon: "giris", yer: "Shelf store", sayimlar: [4, 5], urunler: ["Product 7", "Product 8"] },
  ];
  const p = await pencere();
  const [cikis, giris] = p.sayildi();
  assert.deepEqual([cikis[0], giris[0]], ["cikis", "giris"]);
  assert.match(String(cikis[1]), /1 product on this document was counted.*: Count #6\).*takes them off stock twice/);
  assert.match(String(giris[1]), /2 products on this document were counted.*\(Shelf store: Count #4, Count #5\).*adds them to stock twice.*Product 7.*Product 8/);
  assert.equal(p.acikMi(), true);
  await p.bas("data-tamamla-onay");
  assert.equal(tamamlanan.length, 1);
});

test("kasada olmayan ürün önceden söylenir ama Tamamla açık kalır; ürün yoksa kart da yok", async () => {
  okutmalar = {};
  assert.equal((await pencere()).kasadaYok().length, 0);
  kasadaYok = { sayi: 2, kesin: false, an: "2026-12-28T18:00:00.000Z", urunler: [{ urunId: 7, ad: "Bowl" }, { urunId: 8, ad: "Vase", neden: "fiyat_sifir" }] };
  const p = await pencere();
  assert.deepEqual(p.kasadaYok(), [kasadaYok]);
  assert.equal(p.acikMi(), true);
  await p.bas("data-tamamla-onay");
  assert.equal(tamamlanan.length, 1);
});

test("kart: adlar, nedeni ve adımlar; uzun liste katlı, beklemekle çözülmeyende yenileme yönergesi yok", () => {
  const ciz = (veri: KasadaYok, yer: "belge" | "tamamla", dil: "tr" | "en" = "en", yetkili = true) => renderToStaticMarkup(createElement(KasadaYokKarti, { veri, dil, yer, yetkili, an: "28 Dec 21:00" }));
  const urunler = (n: number, neden?: "fiyat_sifir") => Array.from({ length: n }, (_, i) => ({ urunId: i + 1, ad: `Item ${i + 1}`, ...(neden ? { neden } : {}) }));
  const belge = ciz({ sayi: 4, kesin: true, an: "x", urunler: urunler(3) }, "belge");
  assert.match(belge, /data-kasa-bekliyor/);
  assert.match(belge, /4 products are not on the till.*Item 1.*Item 3.*and 1 more product the till didn&#x27;t name.*28 Dec 21:00/);
  assert.match(belge, /What happens next.*The products reach the till by themselves.*Refresh products.*applied by itself/);
  assert.doesNotMatch(belge, /<details|What to do/);
  assert.match(ciz({ sayi: 34, kesin: true, an: "x", urunler: urunler(34) }, "belge", "tr"), /<details>.*34 ürünü göster.*Item 34/);
  const nedenli = ciz({ sayi: 1, kesin: true, an: "x", urunler: urunler(1, "fiyat_sifir") }, "belge");
  assert.match(nedenli, /no price.*What to do.*correct it on the Products screen/);
  assert.match(ciz({ sayi: 1, kesin: true, an: "x", urunler: urunler(1, "fiyat_sifir") }, "belge", "en", false), /tell the manager/);
  // Uzun listede düzeltilecek ürün katlanmaz; öbürleri kendiliğinden gelir
  const karisik = ciz({ sayi: 34, kesin: true, an: "x", urunler: [{ urunId: 99, ad: "Candle", neden: "fiyat_sifir" as const }, ...urunler(33)] }, "belge");
  assert.match(karisik, /Candle.*no price.*<details>.*Show 33 more products.*Item 33.*<\/details>.*The other products reach the till by themselves/);
  // Hiç stok bildirimi yok: adlar "kasaya gönderilmeyen"
  const bildirimsiz = ciz({ sayi: 1, kesin: false, an: null, urunler: urunler(1, "fiyat_sifir") }, "belge");
  assert.match(bildirimsiz, /Not sent to the till.*Item 1.*The other products reach/);
  assert.doesNotMatch(bildirimsiz, /Not in the till/);
  assert.doesNotMatch(nedenli, /by themselves|Refresh products/);
  // Kasa sayıyı bildirdi, ad bilinmiyor: yine ne olacağı yazar
  const adsiz = ciz({ sayi: 1, kesin: false, an: null, urunler: [] }, "belge");
  assert.match(adsiz, /1 product is not on the till.*What happens next/);
  assert.doesNotMatch(adsiz, /stock report/);
  const pencerede = ciz({ sayi: 2, kesin: false, an: "x", urunler: urunler(2) }, "tamamla");
  assert.match(pencerede, /You can still complete.*Not seen on the till/);
  assert.doesNotMatch(pencerede, /data-kasa-bekliyor/);
});
