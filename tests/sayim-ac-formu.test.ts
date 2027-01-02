// Sayım aç formu (src/components/magaza/sayim-ac-formu.tsx; docs/MAGAZA-STOK.md › Bölüm sayımı, Bölüm adları), kanca sahnesinde
// (tests/helpers/kanca-sahnesi.ts): tarayıcı ve veritabanı yok, sunucu eylemleri benzetim.
// - yer yalnız iç depo varken sorulur, seçilen depo gider, açılış sayımı Mağaza'ya kilitlidir; yer kendiliğinden değişmez;
// - bölüm sayımı her yerde seçili gelir; açılış sayımı bekleyen mağazada tam sayım önde kalır;
// - bölüm yalnız seçilir: bölümü olmayan yerde ilk üç bölüm hazır, varsa sıradaki numarayla tek düğme; seçilmeyen kaydedilmez;
// - başka yerin bölümü gönderilmez; adet hiçbir yerde yazılmaz;
// - yakında tam sayılmış yerin yeni tam sayımında toplanmayacağı söylenir, engellenmez;
// - yanıtı kaybolan açma aynı seçimle yinelenince aynı işlem numarasıyla gider, seçim değişince yeni numara alır.
// Akışın tamamı gerçek tarayıcıda: scripts/magaza-bolum-sayimi-e2e.ts ve scripts/magaza-bolumleri-e2e.ts. Çalıştırma: npx tsx --test tests/sayim-ac-formu.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, beforeEach, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ComponentProps, Context, ReactElement } from "react";

import { BOLUM_BU_ARADA, BOLUM_COK } from "../src/lib/perakende/depo-bolumu";
import type { SayilacakBolum } from "../src/lib/perakende/sayim-acma";

import { sahne, yazi, type Sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
type Form = typeof import("../src/components/magaza/sayim-ac-formu").SayimAcFormu;
type Props = ComponentProps<Form>;
type Oge = ReactElement<Record<string, unknown>>;
type S = Sahne<Props>;
let SayimAcFormu: Form;

const acilan: unknown[] = [];
const gidilen: string[] = [];
const islemler: (string | undefined)[] = [];
let yanitKaybolur = false;
let yenilenen = 0;
let acmaSonucu: { ok: false; kod: string; metin?: string; acikId?: number } | null = null;
const cihaz = new Map<string, string>();

const bolum = (id: number, ad: string, an: number | null = null, arsiv?: true): SayilacakBolum => ({ id, ad, an, gun: an === null ? null : "24 Dec", ...(arsiv ? { arsiv } : {}) });
const MAGAZA = [bolum(1, "Aisle 1", 200), bolum(2, "Aisle 2", 100), bolum(3, "Window"), bolum(4, "Old corner", null, true)];

before(async () => {
  const src = (p: string) => join(__dirname, "..", "src", p);
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  sahte(src("server/actions/magaza-sayim.ts"), {
    magazaSayimiAc: async (_s: string, g: { bolumler?: number[]; yeni?: number[] }, no?: string) => {
      acilan.push(g);
      islemler.push(no);
      if (yanitKaybolur) throw new TypeError("Failed to fetch");
      return acmaSonucu ?? { ok: true, id: 77, ...(g.yeni ? { bolumler: [...(g.bolumler ?? []), ...g.yeni.map((n) => 90 + n)] } : {}) };
    },
  });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cihaz.get(k) ?? null, setItem: (k: string, v: string) => void cihaz.set(k, v), removeItem: (k: string) => void cihaz.delete(k) } });
  ({ SayimAcFormu } = await import("../src/components/magaza/sayim-ac-formu"));
});
beforeEach(() => {
  [acilan, gidilen, islemler].forEach((l) => (l.length = 0));
  [acmaSonucu, yenilenen, yanitKaybolur] = [null, 0, false];
  cihaz.clear();
});

const ac = (p: Partial<Props> = {}): S =>
  sahne<Props>(SayimAcFormu, { sube: "nairobi", dil: "en", kategoriler: [], acilisSecilebilir: false, acilisBekleniyor: false, ...p } as Props, {
    baglam: new Map<Context<unknown>, unknown>([[AppRouterContext as Context<unknown>, { push: (y: string) => gidilen.push(y), refresh: () => void yenilenen++ }]]),
  });
const isaretli = (s: S, ad: string): Oge[] => s.bul((e) => ad in e.props);
const var_ = (s: S, ad: string) => isaretli(s, ad).length > 0;
const kapsam = (s: S) => s.bul((e) => e.props.name === "kapsam" && e.props.checked === true).map((e) => e.props.value)[0];
const kapsamSec = (s: S, k: string) => (s.tek((e) => e.props.name === "kapsam" && e.props.value === k).props.onChange as () => void)();
const kutular = (s: S) => isaretli(s, "data-sayilacak-bolum");
const sira = (s: S) => kutular(s).map((e) => e.props["data-sayilacak-bolum"]);
const seciliOlan = (s: S) => kutular(s).filter((e) => e.props.checked).map((e) => e.props["data-sayilacak-bolum"]);
const isaretle = (s: S, id: number) => (kutular(s).find((e) => e.props["data-sayilacak-bolum"] === id)!.props.onChange as () => void)();
/** Sistemin verdiği, daha kaydedilmemiş bölümler: [numara, yazısı, seçili mi] */
const hazirlar = (s: S) => isaretli(s, "data-yeni-numara").map((e) => [e.props["data-yeni-numara"], e.props.checked]);
const numaraSec = (s: S, n: number) => (isaretli(s, "data-yeni-numara").find((e) => e.props["data-yeni-numara"] === n)!.props.onChange as () => void)();
const ekleDugmesi = (s: S) => isaretli(s, "data-yeni-bolum-ekle")[0];
const yeniEkle = (s: S) => (ekleDugmesi(s).props.onClick as () => void)();
const hataYazisi = (s: S) => s.bul((e) => e.props.role === "alert").map((e) => yazi(e)).join();
const yaziKutusu = (s: S) => s.bul((e) => e.type === "textarea" || (e.type === "input" && !["radio", "checkbox"].includes(String(e.props.type))));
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
  assert.match(yazi(isaretli(s, "data-bolum-kurali")[0]), /^Different sections are added up\. Counting the same section again only changes that section's amount/);
  await gonder(s);
  assert.deepEqual(acilan, [], "bölüm seçilmeden açılmaz");
  isaretle(s, 2);
  isaretle(s, 1);
  await gonder(s);
  assert.deepEqual(acilan, [{ kapsam: "bolum", bolumler: [1, 2] }]);
  assert.deepEqual(gidilen, ["/panel/magaza/sayim/77"]);
  assert.deepEqual(JSON.parse(cihaz.get("asilpos.bolum.son:nairobi")!).slice(0, 2), [1, 2]);
});

test("bölümü olmayan yerde bölüm sayımı seçili, ilk üç bölüm hazır: yalnız seçilen, sayım açılırken kaydedilir", async () => {
  const s = ac();
  assert.equal(kapsam(s), "bolum");
  assert.deepEqual([sira(s), hazirlar(s)], [[], [[1, false], [2, false], [3, false]]]);
  assert.equal(yazi(isaretli(s, "data-sayilacak-bolumler")[0]), "Section 1Section 2Section 3");
  assert.equal(yaziKutusu(s).length, 0, "ad yazılacak kutu yok");
  await gonder(s);
  assert.deepEqual(acilan, [], "bölüm seçilmeden sayım açılmaz");
  assert.equal(hataYazisi(s), "Choose at least one section to count");
  numaraSec(s, 3);
  numaraSec(s, 2);
  numaraSec(s, 3);
  assert.deepEqual(hazirlar(s), [[1, false], [2, true], [3, false]]);
  assert.deepEqual(acilan, [], "seçmek kaydetmez");
  await gonder(s);
  assert.deepEqual(acilan, [{ kapsam: "bolum", yeni: [2] }], "yalnız seçilen gider; adını sunucu verir");
  assert.deepEqual(JSON.parse(cihaz.get("asilpos.bolum.son:nairobi")!), [92]);

  const tr = ac({ dil: "tr" });
  assert.equal(yazi(isaretli(tr, "data-sayilacak-bolumler")[0]), "1. bölüm2. bölüm3. bölüm");
});

test("hazır üçü de seçilince sıradaki numara eklenebilir; bölümü olan yerde tek düğme, her basışta bir sonraki numara", async () => {
  const s = ac();
  assert.equal(ekleDugmesi(s), undefined);
  for (const n of [1, 2, 3]) numaraSec(s, n);
  assert.equal(yazi(ekleDugmesi(s)), "Add new section: Section 4");
  yeniEkle(s);
  assert.deepEqual(hazirlar(s).at(-1), [4, true]);
  await gonder(s);
  assert.deepEqual(acilan, [{ kapsam: "bolum", yeni: [1, 2, 3, 4] }], "okutma ekranında numara sırası");

  // Arşivdeki "2. bölüm" ve adı değişmiş üçüncü bölüm numarasını korur
  const v = ac({ dil: "tr", bolumler: { magaza: [bolum(1, "1. bölüm", 200), bolum(2, "2. bölüm", null, true), bolum(3, "Vitrin")] }, numaralar: { magaza: { dolu: [1, 2, 3], ayrilan: [] } } });
  assert.deepEqual([sira(v), hazirlar(v), yazi(ekleDugmesi(v))], [[3, 1], [], "Yeni bölüm ekle: 4. bölüm"]);
  assert.equal(yaziKutusu(v).length, 0);
  yeniEkle(v);
  yeniEkle(v);
  numaraSec(v, 5);
  isaretle(v, 1);
  assert.deepEqual([hazirlar(v), yazi(ekleDugmesi(v))], [[[4, true], [5, false]], "Yeni bölüm ekle: 6. bölüm"]);
  await gonder(v);
  assert.deepEqual(acilan.at(-1), { kapsam: "bolum", bolumler: [1], yeni: [4] });
});

test("toplanmamış eski sayımlara ayrılan numara önerilmez, nedeni yazar; yetkiliye toplama ekranının bağlantısı", () => {
  const depolar = [{ id: 5, ad: "Back room" }];
  const numaralar = { magaza: { dolu: [], ayrilan: [] }, 5: { dolu: [], ayrilan: [1, 2] } };
  const s = ac({ depolar, numaralar });
  assert.equal(var_(s, "data-ayrilan-numaralar"), false);
  yerSec(s, "5");
  assert.deepEqual(hazirlar(s).map((x) => x[0]), [3, 4, 5]);
  assert.equal(yazi(isaretli(s, "data-ayrilan-numaralar")[0]), "Sections 1 and 2 are kept for earlier counts that have not been added up yet");
  assert.equal(var_(s, "data-sayimlari-topla"), false);
  const y = ac({ dil: "tr", duzenler: true, numaralar: { magaza: { dolu: [], ayrilan: [1, 2, 3] } } });
  assert.match(yazi(isaretli(y, "data-ayrilan-numaralar")[0]), /^1–3\. bölüm henüz toplanmamış önceki sayımlara ayrıldı/);
  assert.equal(isaretli(y, "data-sayimlari-topla")[0].props.href, "/panel/magaza/sayim/topla?yer=magaza");
});

test("sayım açılamazsa nedeni yazar, seçim kalır; yeniden denenebilir", async () => {
  const s = ac({ bolumler: { magaza: MAGAZA } });
  isaretle(s, 1);
  yeniEkle(s);
  acmaSonucu = { ok: false, kod: "genel", metin: BOLUM_COK };
  await gonder(s);
  assert.deepEqual(gidilen, []);
  assert.match(hataYazisi(s), /200/);
  assert.deepEqual([seciliOlan(s), hazirlar(s)], [[1], [[1, true]]]);
  acmaSonucu = null;
  await gonder(s);
  assert.deepEqual([acilan.at(-1), yenilenen], [{ kapsam: "bolum", bolumler: [1], yeni: [1] }, 0]);
  kapsamSec(s, "tam");
  await gonder(s);
  assert.deepEqual(acilan.at(-1), { kapsam: "tam", acilis: false }, "bölüm sayımı değilse yeni bölüm gitmez");
});

test("seçilen yeni bölümü form açıkken başkası açtıysa: söylenir, liste yenilenir, bölüm yeniden seçilir", async () => {
  const s = ac();
  numaraSec(s, 1);
  acmaSonucu = { ok: false, kod: "bolum_bu_arada", metin: BOLUM_BU_ARADA };
  await gonder(s);
  assert.deepEqual([hataYazisi(s), yenilenen, gidilen], ["The new section you chose has just been added: check the list and choose again", 1, []]);
  s.ciz({ bolumler: { magaza: [bolum(91, "Section 1", 300)] }, numaralar: { magaza: { dolu: [1], ayrilan: [] } } });
  assert.deepEqual([sira(s), seciliOlan(s), hazirlar(s), yazi(ekleDugmesi(s))], [[91], [], [], "Add new section: Section 2"], "başkasının saydığı bölüm kendiliğinden seçilmez");
});

test("yer: depo seçilince onun bölümleri, işaretler karışmaz; yer kendiliğinden değişmez", async () => {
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
  numaraSec(s, 1);
  yerSec(s, "");
  assert.deepEqual(hazirlar(s), [], "öbür yerin yeni bölümü burada görünmez");
  yerSec(s, "6");
  assert.deepEqual(hazirlar(s), [[1, true], [2, false], [3, false]]);
  await gonder(s);
  assert.deepEqual(acilan.at(-1), { kapsam: "bolum", yeni: [1], depo: 6 });

  const yalnizDepo = ac({ depolar, bolumler: { 5: [bolum(21, "Shelf A")] } });
  assert.deepEqual([kapsam(yalnizDepo), yer(yalnizDepo)!.value, hazirlar(yalnizDepo).length], ["bolum", "", 3], "yer kendiliğinden depo olmaz");
});

test("açılış sayımı Mağaza'ya kilitli ve önde; bölüm sayfasından gelen seçim önde", async () => {
  const depolar = [{ id: 5, ad: "Back room" }];
  const s = ac({ depolar, bolumler: { magaza: MAGAZA }, acilisSecilebilir: true, acilisBekleniyor: true, sonTam: { magaza: { id: 6, gun: "24 Dec" } } });
  assert.equal(kapsam(s), "tam", "başka sayım açılış sayımını kapatır: tam sayım önde");
  assert.equal(kapsam(ac({ acilisBekleniyor: true })), "tam", "bölümü olmayan mağazada da");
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
  assert.equal(uyari().length, 0, "bölüm sayımında yok");
  kapsamSec(s, "tam");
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

test("yanıtı kaybolan açma aynı seçimle aynı numarayla yinelenir; seçim değişince ve sayım açıldıktan sonra yeni numara", async () => {
  const s = ac();
  numaraSec(s, 1);
  yanitKaybolur = true;
  await gonder(s);
  assert.deepEqual([gidilen, hataYazisi(s)], [[], "No answer from the panel; it may have been saved. Reload and check before trying again. (P-202)"]);
  await gonder(s);
  assert.match(islemler[0]!, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(islemler[1], islemler[0]);
  numaraSec(s, 2);
  yanitKaybolur = false;
  await gonder(s);
  assert.deepEqual(gidilen, ["/panel/magaza/sayim/77"]);
  await gonder(s);
  assert.equal(new Set(islemler.slice(1)).size, 3);
});

test("formdan çıkıp dönen kişi yeni sayım açar: eski numara taşınmaz", async () => {
  // Next sayfadan çıkan formu saklar; o arada ilk sayım bitmiş ya da iptal edilmiş olabilir
  const s = ac();
  numaraSec(s, 1);
  yanitKaybolur = true;
  await gonder(s);
  s.geriDon();
  await gonder(s);
  assert.deepEqual(acilan[1], acilan[0]);
  assert.notEqual(islemler[1], islemler[0]);
});

test("işaretleme sırası isteği değiştirmez: yanıtı kaybolan kategori sayımı başka sırayla işaretlenince de aynı numarayla gider", async () => {
  const s = ac({ kategoriler: [{ yol: "A", ad: "A", derinlik: 0, urun: 1 }, { yol: "B", ad: "B", derinlik: 0, urun: 1 }] });
  kapsamSec(s, "kategori");
  const isaret = (yol: string) => (s.bul((e) => e.type === "input" && e.props.type === "checkbox")[yol === "A" ? 0 : 1].props.onChange as () => void)();
  isaret("A");
  isaret("B");
  yanitKaybolur = true;
  await gonder(s);
  isaret("A");
  isaret("A");
  await gonder(s);
  assert.deepEqual(acilan.map((x) => (x as { kategoriler: string[] }).kategoriler), [["A", "B"], ["A", "B"]]);
  assert.equal(islemler[1], islemler[0]);
});

test("yanıtı gelmeyen açmanın uyarısı seçim boşaltılınca silinmez, sayım açılınca formda kalmaz", async () => {
  const s = ac();
  numaraSec(s, 1);
  yanitKaybolur = true;
  await gonder(s);
  numaraSec(s, 1);
  await gonder(s);
  assert.match(hataYazisi(s), /it may have been saved.+\(P-202\)/);
  assert.match(hataYazisi(s), /Choose at least one section to count/);
  numaraSec(s, 1);
  yanitKaybolur = false;
  await gonder(s);
  assert.deepEqual([gidilen, hataYazisi(s)], [["/panel/magaza/sayim/77"], ""]);
});

test("yanıtı gelmeyen açmadan sonra açık sayıma götürülen, forma dönünce eski uyarıyı görmez", async () => {
  const s = ac();
  numaraSec(s, 1);
  yanitKaybolur = true;
  await gonder(s);
  assert.match(hataYazisi(s), /\(P-202\)/);
  s.geriDon();
  yanitKaybolur = false;
  acmaSonucu = { ok: false, kod: "acik_sayim_var", acikId: 12 };
  await gonder(s);
  assert.deepEqual([gidilen.length, hataYazisi(s)], [1, ""]);
});

test("sayılan yere ikinci sayım açılmaz, katılınır; form boş yerle başlar, öbür yerin sayımı ayrı açılır", async () => {
  const depolar = [
    { id: 8, ad: "Back room" },
    { id: 9, ad: "Cellar" },
  ];
  const acikler = [
    { id: 6, yer: null, yerAdi: null, durum: "sayiliyor" as const, tur: "tam" as const, acilis: false },
    { id: 7, yer: 8, yerAdi: "Back room", durum: "incelemede" as const, tur: "bolum" as const, acilis: false },
  ];
  const s = ac({ depolar, acikler, bolumler: { magaza: MAGAZA, "9": [bolum(21, "Rack 1")] } });
  assert.equal(yer(s)!.value, "9", "açık sayımı olmayan ilk yer");
  isaretle(s, 21);
  await gonder(s);
  assert.deepEqual(acilan, [{ kapsam: "bolum", bolumler: [21], depo: 9 }]);
  const secenekler = s.bul((e) => e.type === "option").map((e) => yazi(e));
  assert.deepEqual(secenekler, ["Shop floor (count in progress)", "Back room (count in progress)", "Cellar"]);
  // Mağaza'nın sayımı sürüyor: form yok, sayıma götüren düğme var
  yerSec(s, "");
  assert.equal(s.bul((e) => e.type === "form").length, 0);
  assert.match(yazi(isaretli(s, "data-yerin-acik-sayimi")[0]), /^Shop floor: full count #6 is in progress\. Join it and scan your own section/);
  assert.equal(isaretli(s, "data-sayima-katil")[0].props.href, "/panel/magaza/sayim/6");
  // Onayı bekleyen sayıma katılınmaz, ne beklendiği söylenir
  yerSec(s, "8");
  assert.match(yazi(isaretli(s, "data-yerin-acik-sayimi")[0]), /^Back room: count #7 isn't settled yet\./);
  assert.equal(yazi(isaretli(s, "data-sayima-katil")[0]), "Open count");
  // Bölümü olmayan yerin sayımına katılan bölüm aramaz; kategori sayımı adıyla yazar
  const k = ac({ depolar, acikler: [{ ...acikler[0], tur: "kategori" as const }], bolumler: {} });
  yerSec(k, "");
  assert.match(yazi(isaretli(k, "data-yerin-acik-sayimi")[0]), /^Shop floor: category count #6 is in progress\. Join it and scan along/);
  // Başka sayım açıkken açılış sayımı seçtirilmez (sunucu da açmaz): form seçimiyle kilitlenmez
  const acilisli = ac({ depolar, acikler: [acikler[0]], bolumler: {}, acilisSecilebilir: true, acilisBekleniyor: true });
  assert.equal(yer(acilisli)!.value, "8");
  assert.equal(acilisli.bul((e) => e.type === "input" && e.props.type === "checkbox").length, 0);
  assert.match(acilisli.bul((e) => e.type === "form").map((e) => yazi(e)).join(), /cancel the open count first/);
  // Hiç açık sayım yokken bugünkü gibi Mağaza'yla başlar
  assert.equal(yer(ac({ depolar, bolumler: { magaza: MAGAZA } }))!.value, "");
});
