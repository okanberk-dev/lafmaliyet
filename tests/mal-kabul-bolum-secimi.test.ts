// Mal kabulde bölüm seçimi (src/components/magaza/fis-ac-formu.tsx; docs/MAGAZA-STOK.md › Bölüm adları), kanca sahnesinde
// (tests/helpers/kanca-sahnesi.ts): sunucu eylemleri benzetim.
// - iç deponun hiç bölümü yokken de ilk üç bölüm listededir; varsa kayıtlılar ve sıradaki numara; yazı kutusu yoktur;
// - seçilen yeni bölüm belge açılırken kaydedilir, seçilmeyen kaydedilmez; bölüm kaydedilemezse belge açılmaz;
// - Mağaza'ya mal kabul, stok çıkışı ve transfer eskisi gibi: yeni bölüm önermez;
// - yanıtı kaybolan açma aynı bilgilerle yinelenince aynı işlem numarasıyla gider, kendi açtığı belge "aynı numara" diye sorulmaz.
// Kuralın kendisi gerçek Postgres'te: tests/bolum-secimi-db.test.ts. Çalıştırma: npx tsx --test tests/mal-kabul-bolum-secimi.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, beforeEach, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ComponentProps, Context } from "react";

import { BOLUM_COK } from "../src/lib/perakende/depo-bolumu";

import { sahne, yazi, type Sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
type Form = typeof import("../src/components/magaza/fis-ac-formu").FisAcFormu;
type Props = ComponentProps<Form>;
type S = Sahne<Props>;
let FisAcFormu: Form;

const acilan: Record<string, unknown>[] = [];
const eklenen: unknown[] = [];
const gidilen: string[] = [];
/** Açma isteğinin numaraları ve aynı belge numarası sorularının sayısı */
const islemler: (string | undefined)[] = [];
let ekleHatasi: string | null = null;
let ayniSoru = 0;
let yanitKaybolur = false;
let ayniBelgeler: { id: number }[] = [];

before(async () => {
  const src = (p: string) => join(__dirname, "..", "src", p);
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  sahte(src("server/actions/stok-belgesi.ts"), {
    stokAyniBelgeNo: async () => (ayniSoru++, { ok: true, data: ayniBelgeler }),
    stokBelgesiAc: async (_s: string, g: Record<string, unknown>, no?: string) => {
      acilan.push(g);
      islemler.push(no);
      if (yanitKaybolur) throw new TypeError("Failed to fetch");
      return { ok: true, data: { id: 77 } };
    },
  });
  sahte(src("server/actions/magaza-depo-bolumu.ts"), {
    magazaBolumuEkle: async (_s: string, yer: number | null, ad: string) => (eklenen.push([yer, ad]), ekleHatasi ? { ok: false, error: ekleHatasi } : { ok: true, data: { id: 91, ad, durum: "eklendi" } }),
  });
  ({ FisAcFormu } = await import("../src/components/magaza/fis-ac-formu"));
});
beforeEach(() => {
  [acilan, eklenen, gidilen, islemler].forEach((l) => (l.length = 0));
  [ekleHatasi, ayniSoru, yanitKaybolur, ayniBelgeler] = [null, 0, false, []];
});

const DEPOLAR = [{ id: 3, ad: "Main stok" }, { id: 4, ad: "Üst kat" }];
const NUMARALAR = { magaza: { dolu: [], ayrilan: [] }, "3": { dolu: [], ayrilan: [] }, "4": { dolu: [1, 2], ayrilan: [] } };
const ac = (p: Partial<Props> = {}): S =>
  sahne<Props>(FisAcFormu, { tur: "mal_kabul", sube: "nairobi", dil: "tr", ulke: "KE", numune: false, depolar: DEPOLAR, bolumler: { 4: [{ id: 41, ad: "1. bölüm" }, { id: 42, ad: "Vitrin" }] }, numaralar: NUMARALAR, ...p } as Props, {
    baglam: new Map<Context<unknown>, unknown>([[AppRouterContext as Context<unknown>, { push: (y: string) => gidilen.push(y) }]]),
  });
const degistir = (s: S, id: string, value: string) => (s.tek((e) => e.props.id === id && "onChange" in e.props).props.onChange as (e: unknown) => void)({ target: { value } });
const bolumSecimi = (s: S) => s.bul((e) => e.type === "select" && "data-bolum-secimi" in e.props)[0];
const secenekler = (s: S) => (bolumSecimi(s) ? s.bul((e) => e.type === "option").filter((e) => !["", "3", "4"].includes(String(e.props.value))).map((e) => yazi(e)) : null);
const duzeltme = (s: S) => {
  (s.tek((e) => e.props.name === "kaynak" && e.props.value === "duzeltme").props.onChange as () => void)();
  degistir(s, "fis-not", "Raf");
};
const gonder = async (s: S) => {
  (s.tek((e) => e.type === "form").props.onSubmit as (e: unknown) => void)({ preventDefault: () => {} });
  await s.bekle();
};
const yaziKutulari = (s: S) => s.bul((e) => e.type === "textarea" || (e.type === "input" && e.props.type !== "radio")).map((e) => e.props.id);

test("bölümü olmayan depoya mal kabul: ilk üç bölüm hazır; seçilen, belge açılırken kaydedilir ve gider", async () => {
  const s = ac();
  duzeltme(s);
  assert.equal(bolumSecimi(s), undefined, "Mağaza'ya mal kabulde bölüm sorulmaz");
  degistir(s, "fis-yer", "3");
  assert.deepEqual(secenekler(s), ["1. bölüm", "2. bölüm", "3. bölüm"]);
  assert.deepEqual(yaziKutulari(s), ["fis-not"], "bölüm adı yazılamaz");
  degistir(s, "fis-bolum", "yeni-2");
  assert.equal(bolumSecimi(s).props.value, "yeni-2");
  assert.deepEqual(eklenen, [], "seçmek kaydetmez");
  await gonder(s);
  assert.deepEqual(eklenen, [[3, "2. bölüm"]]);
  assert.deepEqual([acilan[0].depo, acilan[0].bolum], [3, 91]);
  assert.equal(gidilen.length, 1);
});

test("bölümü olan depoda kayıtlılar ve sıradaki numara; seçilmeyen öneri kaydedilmez, başka deponunki gitmez", async () => {
  const s = ac({ dil: "en" });
  duzeltme(s);
  degistir(s, "fis-yer", "4");
  assert.deepEqual(secenekler(s), ["1. bölüm", "Vitrin", "Add new section: Section 3"]);
  degistir(s, "fis-bolum", "42");
  await gonder(s);
  assert.deepEqual([eklenen, acilan[0].depo, acilan[0].bolum], [[], 4, 42]);
  // Bölüm seçilip yer değişince seçim düşer
  degistir(s, "fis-bolum", "yeni-3");
  degistir(s, "fis-yer", "3");
  assert.equal(bolumSecimi(s).props.value, "");
  await gonder(s);
  assert.deepEqual([eklenen, acilan[1].depo, "bolum" in acilan[1]], [[], 3, false]);
});

test("bölüm kaydedilemezse belge açılmaz, neden yazar, seçim kalır", async () => {
  ekleHatasi = BOLUM_COK;
  const s = ac();
  duzeltme(s);
  degistir(s, "fis-yer", "3");
  degistir(s, "fis-bolum", "yeni-1");
  await gonder(s);
  assert.deepEqual([acilan, gidilen], [[], []]);
  assert.match(s.bul((e) => "data-form-hatasi" in e.props).map((e) => yazi(e)).join(), /200/);
  assert.equal(bolumSecimi(s).props.value, "yeni-1");
});

test("stok çıkışı ve transfer yeni bölüm önermez; numara gelmeyen sayfada form eskisi gibi", () => {
  const cikis = ac({ tur: "cikis" });
  degistir(cikis, "fis-yer", "3");
  assert.equal(secenekler(cikis), null);
  const transfer = ac({ tur: "transfer", ilkHedef: 4 });
  assert.deepEqual(secenekler(transfer), ["1. bölüm", "Vitrin"]);
  const eski = ac({ numaralar: undefined });
  degistir(eski, "fis-yer", "3");
  assert.equal(secenekler(eski), null);
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fatura = (s: S, no: string) => {
  (s.tek((e) => e.props.name === "kaynak" && e.props.value === "tedarikci").props.onChange as () => void)();
  degistir(s, "fis-belge-no", no);
  degistir(s, "fis-tedarikci", "Deneme Tekstil");
};
const formHatasi = (s: S) => s.bul((e) => "data-form-hatasi" in e.props).map((e) => yazi(e)).join();

test("yanıtı kaybolan mal kabul aynı numarayla yinelenir; kendi açtığı belge için 'aynı numara' sorulmaz", async () => {
  const s = ac();
  fatura(s, "F-1");
  yanitKaybolur = true;
  await gonder(s);
  assert.deepEqual([acilan.length, ayniSoru, gidilen.length], [1, 1, 0]);
  assert.match(formHatasi(s), /Belge açılamadı/);
  // Sunucu ilk isteği yazmıştı: aynı numaralı belge artık var
  [yanitKaybolur, ayniBelgeler] = [false, [{ id: 77 }]];
  await gonder(s);
  assert.match(islemler[0]!, UUID);
  assert.equal(islemler[1], islemler[0]);
  assert.deepEqual([acilan.length, ayniSoru, gidilen.length], [2, 1, 1]);
});

test("bilgisi değişen istek ve yanıtı gelmiş istekten sonraki belge yeni numara alır, aynı belge no yeniden sorulur", async () => {
  const s = ac();
  fatura(s, "F-1");
  yanitKaybolur = true;
  await gonder(s);
  degistir(s, "fis-belge-no", "F-2");
  yanitKaybolur = false;
  await gonder(s);
  await gonder(s);
  assert.equal(new Set(islemler).size, 3);
  assert.equal(ayniSoru, 3);
});

test("bölümlü mal kabul, stok çıkışı ve transfer: yinelenen istek aynı numarada; bölüm değişince yeni numara", async () => {
  const s = ac();
  duzeltme(s);
  degistir(s, "fis-yer", "3");
  degistir(s, "fis-bolum", "yeni-1");
  yanitKaybolur = true;
  await gonder(s);
  await gonder(s);
  assert.equal(islemler[1], islemler[0]);
  degistir(s, "fis-bolum", "yeni-2");
  await gonder(s);
  assert.notEqual(islemler[2], islemler[0]);
  for (const p of [{ tur: "cikis" as const }, { tur: "transfer" as const, ilkHedef: 4 }]) {
    islemler.length = 0;
    const f = ac(p);
    if (p.tur === "cikis") (f.tek((e) => e.props.name === "neden" && e.props.value === "hasar").props.onChange as () => void)();
    await gonder(f);
    await gonder(f);
    assert.match(islemler[0]!, UUID, p.tur);
    assert.equal(islemler[1], islemler[0], p.tur);
  }
});

test("formdan çıkıp dönen kişi yeni belge açar: eski numara taşınmaz, aynı belge no yeniden sorulur", async () => {
  // Next sayfadan çıkan formu saklar, dönünce kutular dolu gelir; o arada belge listeden bitirilmiş ya da iptal edilmiş olabilir
  const s = ac();
  fatura(s, "F-1");
  yanitKaybolur = true;
  await gonder(s);
  s.geriDon();
  [yanitKaybolur, ayniBelgeler] = [false, [{ id: 77 }]];
  await gonder(s);
  assert.deepEqual([acilan.length, ayniSoru, gidilen.length], [1, 2, 0], "önce açılmış belgeyi söyler");
  ayniBelgeler = [];
  await gonder(s);
  assert.notEqual(islemler[1], islemler[0]);
  yanitKaybolur = true;
  islemler.length = 0;
  const t = ac({ tur: "transfer", ilkHedef: 4 });
  await gonder(t);
  t.geriDon();
  await gonder(t);
  assert.equal(new Set(islemler).size, 2);
});

test("yanıtı kaybolan istekte kaydedilen bölüm yenilenen listeden seçilince de aynı numara gider", async () => {
  const s = ac();
  duzeltme(s);
  degistir(s, "fis-yer", "3");
  degistir(s, "fis-bolum", "yeni-1");
  yanitKaybolur = true;
  await gonder(s);
  // Sayfa yenilendi: "1. bölüm" artık kayıtlı bölümdür
  s.ciz({ bolumler: { 3: [{ id: 91, ad: "1. bölüm" }] } });
  await gonder(s);
  degistir(s, "fis-bolum", "91");
  await gonder(s);
  assert.equal(new Set(islemler).size, 1);
  s.ciz({ bolumler: { 3: [{ id: 91, ad: "1. bölüm" }, { id: 92, ad: "2. bölüm" }] } });
  degistir(s, "fis-bolum", "92");
  await gonder(s);
  assert.equal(new Set(islemler).size, 2);
});
