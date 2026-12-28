// Sayım aç formu (src/components/magaza/sayim-ac-formu.tsx; docs/MAGAZA-STOK.md › Bölüm sayımı, Mağaza'nın bölümleri), kanca sahnesinde
// (tests/helpers/kanca-sahnesi.ts): tarayıcı ve veritabanı yok, sunucu eylemleri benzetim.
// - yer yalnız iç depo varken sorulur, seçilen depo gider, açılış sayımı Mağaza'ya kilitlidir;
// - Mağaza'nın bölümü varsa bölüm sayımı seçili gelir, yoksa tam sayım; bölümü olmayan yerde ad alanı hemen açılır;
// - yeni ad eklenince seçilidir; başka yerin bölümü gönderilmez; adet hiçbir yerde yazılmaz;
// - yakında tam sayılmış yerin yeni tam sayımında toplanmayacağı söylenir, engellenmez.
// Akışın tamamı gerçek tarayıcıda: scripts/magaza-bolum-sayimi-e2e.ts ve scripts/magaza-bolumleri-e2e.ts. Çalıştırma: npx tsx --test tests/sayim-ac-formu.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, beforeEach, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ComponentProps, Context, ReactElement } from "react";

import type { BarkodOkuyucuSecenekleri } from "../src/components/barkod/use-barkod-okuyucu";
import type { SayilacakBolum } from "../src/lib/perakende/sayim-acma";

import { sahne, yazi, type Sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
type Form = typeof import("../src/components/magaza/sayim-ac-formu").SayimAcFormu;
type Props = ComponentProps<Form>;
type Oge = ReactElement<Record<string, unknown>>;
type S = Sahne<Props>;
let SayimAcFormu: Form;

let okuyucu: BarkodOkuyucuSecenekleri;
const acilan: unknown[] = [];
const eklenen: unknown[] = [];
const gidilen: string[] = [];
let ekleSonucu: { ok: boolean; error?: string } = { ok: true };
const cihaz = new Map<string, string>();

const bolum = (id: number, ad: string, an: number | null = null, arsiv?: true): SayilacakBolum => ({ id, ad, an, gun: an === null ? null : "24 Dec", ...(arsiv ? { arsiv } : {}) });
const MAGAZA = [bolum(1, "Aisle 1", 200), bolum(2, "Aisle 2", 100), bolum(3, "Window"), bolum(4, "Old corner", null, true)];

before(async () => {
  const src = (p: string) => join(__dirname, "..", "src", p);
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  sahte(src("server/actions/magaza-sayim.ts"), { magazaSayimiAc: async (_s: string, g: unknown) => (acilan.push(g), { ok: true, id: 77 }) });
  sahte(src("server/actions/magaza-depo-bolumu.ts"), {
    magazaBolumuEkle: async (_s: string, yer: number | null, ad: string) => {
      eklenen.push([yer, ad]);
      return ekleSonucu.ok ? { ok: true, data: { id: ad === "Old corner" ? 4 : 9, ad, durum: "eklendi" } } : ekleSonucu;
    },
  });
  sahte(src("components/barkod/use-barkod-okuyucu.ts"), { useBarkodOkuyucu: (o: typeof okuyucu) => void (okuyucu = o) });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cihaz.get(k) ?? null, setItem: (k: string, v: string) => void cihaz.set(k, v), removeItem: (k: string) => void cihaz.delete(k) } });
  ({ SayimAcFormu } = await import("../src/components/magaza/sayim-ac-formu"));
});
beforeEach(() => {
  [acilan, eklenen, gidilen].forEach((l) => (l.length = 0));
  ekleSonucu = { ok: true };
  cihaz.clear();
});

const ac = (p: Partial<Props> = {}): S =>
  sahne<Props>(SayimAcFormu, { sube: "nairobi", dil: "en", kategoriler: [], acilisSecilebilir: false, acilisBekleniyor: false, okuyucu: true, ...p } as Props, {
    baglam: new Map<Context<unknown>, unknown>([[AppRouterContext as Context<unknown>, { push: (y: string) => gidilen.push(y) }]]),
  });
const isaretli = (s: S, ad: string): Oge[] => s.bul((e) => ad in e.props);
const var_ = (s: S, ad: string) => isaretli(s, ad).length > 0;
const kapsam = (s: S) => s.bul((e) => e.props.name === "kapsam" && e.props.checked === true).map((e) => e.props.value)[0];
const kapsamSec = (s: S, k: string) => (s.tek((e) => e.props.name === "kapsam" && e.props.value === k).props.onChange as () => void)();
const kutular = (s: S) => isaretli(s, "data-sayilacak-bolum");
const sira = (s: S) => kutular(s).map((e) => e.props["data-sayilacak-bolum"]);
const seciliOlan = (s: S) => kutular(s).filter((e) => e.props.checked).map((e) => e.props["data-sayilacak-bolum"]);
const isaretle = (s: S, id: number) => (kutular(s).find((e) => e.props["data-sayilacak-bolum"] === id)!.props.onChange as () => void)();
const adAlani = (s: S) => s.bul((e) => "adlar" in e.props)[0]?.props as { aciklama?: string; kapanmaz: boolean; adlar: { hepsi: SayilacakBolum[]; oneriler: string[]; okutma: string | null; onYeni: (ad: string) => Promise<string | null>; onVar: (b: SayilacakBolum) => void }; onKapat: () => void; bitirRef: { current: (() => Promise<string | null>) | null } } | undefined;
const yer = (s: S) => isaretli(s, "data-yer-secimi")[0]?.props as { value: string; disabled: boolean; onChange: (e: unknown) => void } | undefined;
const yerSec = (s: S, v: string) => yer(s)!.onChange({ target: { value: v } });
const gonder = async (s: S) => {
  (s.tek((e) => e.type === "form").props.onSubmit as (e: unknown) => void)({ preventDefault: () => {} });
  await s.bekle();
};

test("Mağaza'nın bölümü varken bölüm sayımı seçili gelir: sıra, son sayım günü; arşivdeki ve adet yok", async () => {
  cihaz.set("asilpos.bolum.son:nairobi", "[1]");
  const s = ac({ bolumler: { magaza: MAGAZA } });
  assert.equal(kapsam(s), "bolum");
  assert.equal(yer(s), undefined, "iç deposu olmayan mağazada yer sorulmaz");
  assert.deepEqual(sira(s), [1, 3, 2], "son kullanılan, hiç sayılmayan, en eski");
  const metin = isaretli(s, "data-sayilacak-bolumler").map((e) => yazi(e)).join();
  assert.match(metin, /Aisle 1Last count: 24 Dec/);
  assert.match(metin, /WindowNever counted/);
  assert.doesNotMatch(metin, /piece|Old corner/);
  assert.match(yazi(isaretli(s, "data-bolum-kurali")[0]), /same name again only changes that section's amount/);
  await gonder(s);
  assert.deepEqual(acilan, [], "bölüm seçilmeden açılmaz");
  isaretle(s, 2);
  isaretle(s, 1);
  await gonder(s);
  assert.deepEqual(acilan, [{ kapsam: "bolum", bolumler: [1, 2] }]);
  assert.deepEqual(gidilen, ["/panel/magaza/sayim/77"]);
  assert.deepEqual(JSON.parse(cihaz.get("asilpos.bolum.son:nairobi")!).slice(0, 2), [1, 2]);
});

test("bölümü olmayan mağazada tam sayım seçili; bölüm sayımı seçilince ad alanı hemen açık, eklenen ad seçili", async () => {
  const s = ac({ oneriler: { magaza: ["Top shelf"] } });
  assert.equal(kapsam(s), "tam");
  assert.equal(adAlani(s), undefined);
  kapsamSec(s, "bolum");
  const a = adAlani(s)!;
  assert.deepEqual([a.kapanmaz, a.adlar.oneriler], [true, ["Top shelf"]]);
  assert.match(a.aciklama!, /This shop has no sections yet/);
  ekleSonucu = { ok: false, error: "This looks like a barcode. Enter the section name" };
  assert.match((await a.adlar.onYeni("8690000000017"))!, /barcode/);
  assert.deepEqual(sira(s), []);
  ekleSonucu = { ok: true };
  assert.equal(await adAlani(s)!.adlar.onYeni("Aisle 1"), null);
  assert.deepEqual([sira(s), seciliOlan(s)], [[9], [9]]);
  assert.deepEqual(eklenen.at(-1), [null, "Aisle 1"]);
  await gonder(s);
  assert.deepEqual(acilan, [{ kapsam: "bolum", bolumler: [9] }]);
});

test("yeni bölüm düğmesi, var olan ad ve arşivden geri gelen ad seçilir", async () => {
  const s = ac({ bolumler: { magaza: MAGAZA } });
  assert.equal(adAlani(s), undefined);
  (isaretli(s, "data-yeni-bolum-ac")[0].props.onClick as () => void)();
  const a = adAlani(s)!;
  assert.deepEqual([a.kapanmaz, a.aciklama], [false, undefined]);
  assert.ok(a.adlar.hepsi.some((b) => b.arsiv), "arşivdeki ad geri önerilebilsin");
  a.adlar.onVar(MAGAZA[1]);
  await a.adlar.onYeni("Old corner");
  a.onKapat();
  assert.equal(adAlani(s), undefined);
  assert.deepEqual([[...seciliOlan(s)].sort(), sira(s).length], [[2, 4], 4]);
});

test("yer: depo seçilince onun bölümleri, işaretler karışmaz; bölümü yalnız depoda olan mağazada depo kendiliğinden", async () => {
  const depolar = [
    { id: 5, ad: "Back room" },
    { id: 6, ad: "Attic" },
  ];
  const s = ac({ depolar, bolumler: { magaza: MAGAZA, 5: [bolum(21, "Shelf A")] } });
  assert.deepEqual([kapsam(s), yer(s)!.value], ["bolum", ""]);
  isaretle(s, 1);
  yerSec(s, "5");
  assert.deepEqual([sira(s), seciliOlan(s)], [[21], []]);
  await gonder(s);
  assert.deepEqual(acilan, [], "öbür yerin işareti sayılmaz");
  isaretle(s, 21);
  await gonder(s);
  assert.deepEqual(acilan, [{ kapsam: "bolum", bolumler: [21], depo: 5 }]);
  yerSec(s, "6");
  assert.match(adAlani(s)!.aciklama!, /This stockroom has no sections yet/);
  await adAlani(s)!.adlar.onYeni("Shelf 1");
  assert.deepEqual(eklenen.at(-1), [6, "Shelf 1"]);

  const yalnizDepo = ac({ depolar, bolumler: { 5: [bolum(21, "Shelf A")] } });
  assert.deepEqual([kapsam(yalnizDepo), yer(yalnizDepo)!.value], ["tam", ""], "bugünkü açılış");
  kapsamSec(yalnizDepo, "bolum");
  assert.deepEqual([yer(yalnizDepo)!.value, sira(yalnizDepo)], ["5", [21]]);
  kapsamSec(yalnizDepo, "tam");
  assert.equal(yer(yalnizDepo)!.value, "", "tam sayımın yeri kendiliğinden depo olmaz");
  await gonder(yalnizDepo);
  assert.deepEqual(acilan.at(-1), { kapsam: "tam", acilis: false });
});

test("açılış sayımı Mağaza'ya kilitli ve önde; bölüm sayfasından gelen seçim önde", async () => {
  const depolar = [{ id: 5, ad: "Back room" }];
  const s = ac({ depolar, bolumler: { magaza: MAGAZA }, acilisSecilebilir: true, acilisBekleniyor: true, sonTam: { magaza: { id: 6, gun: "24 Dec" } } });
  assert.equal(kapsam(s), "tam", "başka sayım açılış sayımını kapatır: tam sayım önde");
  yerSec(s, "5");
  (s.tek((e) => e.props.type === "checkbox" && !("data-sayilacak-bolum" in e.props)).props.onChange as (e: unknown) => void)({ target: { checked: true } });
  assert.deepEqual([yer(s)!.disabled, yer(s)!.value], [true, ""]);
  assert.equal(var_(s, "data-son-tam-sayim"), false, "açılış sayımında uyarı yok");
  await gonder(s);
  assert.deepEqual(acilan, [{ kapsam: "tam", acilis: true }]);

  const secili = ac({ depolar, bolumler: { magaza: MAGAZA, 5: [bolum(21, "Shelf A")] }, secim: { yer: null, bolum: 2 } });
  assert.deepEqual([kapsam(secili), yer(secili)!.value, seciliOlan(secili)], ["bolum", "", [2]]);
  const depoda = ac({ depolar, bolumler: { magaza: MAGAZA, 5: [bolum(21, "Shelf A")] }, secim: { yer: 5, bolum: 21 } });
  assert.deepEqual([yer(depoda)!.value, seciliOlan(depoda)], ["5", [21]]);
  const baska = ac({ depolar, bolumler: { magaza: MAGAZA }, secim: { yer: 5, bolum: 2 } });
  assert.deepEqual(seciliOlan(baska), [], "başka yerin bölümü seçilmez");
});

test("yakında tam sayılmış yer: tek cümle ve bölüm sayımına geçiş, tam sayım yine açılır; öbür yerde ve kategoride yok", async () => {
  const depolar = [{ id: 5, ad: "Back room" }];
  const s = ac({ depolar, sonTam: { magaza: { id: 6, gun: "24 Dec" } } });
  const uyari = () => isaretli(s, "data-son-tam-sayim");
  assert.equal(yazi((uyari()[0].props.children as Oge[])[0]), "Shop floor was counted in full on 24 Dec (#6): a new full count replaces it, the two are not added up. To count only a part, choose a section count");
  await gonder(s);
  assert.deepEqual(acilan, [{ kapsam: "tam", acilis: false }], "engel değil");
  kapsamSec(s, "kategori");
  assert.equal(uyari().length, 0);
  kapsamSec(s, "tam");
  yerSec(s, "5");
  assert.equal(uyari().length, 0);
  yerSec(s, "");
  (isaretli(s, "data-bolum-sayimina")[0].props.onClick as () => void)();
  assert.deepEqual([kapsam(s), yer(s)!.value], ["bolum", ""]);
});

test("çok bölümde arama; bölümleri düzenle bağlantısı yalnız yetkilide ve yerin sayfasına", () => {
  const cok = Array.from({ length: 14 }, (_, i) => bolum(i + 1, `Shelf ${i + 1}`));
  const s = ac({ bolumler: { magaza: cok }, duzenler: true });
  assert.equal(sira(s).length, 14);
  (isaretli(s, "data-bolum-arama")[0].props.onChange as (e: unknown) => void)({ target: { value: "shelf 14" } });
  assert.deepEqual(sira(s), [14]);
  assert.equal(isaretli(s, "data-bolumleri-duzenle")[0].props.href, "/panel/magaza/bolumler");
  assert.equal(var_(ac({ bolumler: { magaza: cok } }), "data-bolumleri-duzenle"), false);
  assert.equal(var_(ac({ bolumler: { magaza: MAGAZA } }), "data-bolum-arama"), false);
});

test("yazılıp eklenmemiş ad sayım açılırken kaybolmaz: eklenir ve sayılır; sorusu varsa sayım açılmaz, nedeni yazar", async () => {
  const s = ac({ bolumler: { magaza: MAGAZA } });
  isaretle(s, 1);
  (isaretli(s, "data-yeni-bolum-ac")[0].props.onClick as () => void)();
  // Alan sahnede çizilmez (sığ): düğmesinin yaptığı burada
  adAlani(s)!.bitirRef.current = async () => ((await adAlani(s)!.adlar.onYeni("Till side")) === null ? null : "Till side");
  await gonder(s);
  assert.deepEqual(eklenen, [[null, "Till side"]]);
  assert.deepEqual(acilan, [{ kapsam: "bolum", bolumler: [1, 9] }]);

  const var__ = ac({ bolumler: { magaza: MAGAZA } });
  (isaretli(var__, "data-yeni-bolum-ac")[0].props.onClick as () => void)();
  adAlani(var__)!.bitirRef.current = async () => (adAlani(var__)!.adlar.onVar(MAGAZA[1]), null);
  await gonder(var__);
  assert.deepEqual(acilan.at(-1), { kapsam: "bolum", bolumler: [2] }, "hiçbiri işaretli değilken yazılan ad da sayılır");

  const soru = ac({ bolumler: { magaza: MAGAZA } });
  isaretle(soru, 1);
  (isaretli(soru, "data-yeni-bolum-ac")[0].props.onClick as () => void)();
  adAlani(soru)!.bitirRef.current = async () => "Aisle1";
  acilan.length = 0;
  await gonder(soru);
  assert.deepEqual(acilan, []);
  assert.equal(yazi(soru.tek((e) => e.props.role === "alert")), "“Aisle1” is not added yet, so the count was not opened: finish the section name above first");
  kapsamSec(soru, "tam");
  adAlani(soru);
  await gonder(soru);
  assert.deepEqual(acilan, [{ kapsam: "tam", acilis: false }], "bölüm sayımı değilse ad beklemez");
});

test("ad yazılırken okutulan ada girmez, alanın içinde söylenir; alan kapalıyken okuyucu dinlenmez", () => {
  const s = ac({ bolumler: { magaza: MAGAZA } });
  assert.equal(okuyucu.etkin, false);
  (isaretli(s, "data-yeni-bolum-ac")[0].props.onClick as () => void)();
  assert.deepEqual([okuyucu.etkin, okuyucu.almaz!()], [true, true]);
  assert.equal(adAlani(s)!.adlar.okutma, null);
  okuyucu.onOkut({ kod: "8690000000017" } as never);
  assert.equal(adAlani(s)!.adlar.okutma, "The scanned barcode was not added to the name");
  (s.tek((e) => e.type === "form").props.onChange as () => void)();
  assert.equal(adAlani(s)!.adlar.okutma, null);
  assert.equal((ac({ bolumler: { magaza: MAGAZA }, okuyucu: false }), okuyucu.etkin), false);
});
