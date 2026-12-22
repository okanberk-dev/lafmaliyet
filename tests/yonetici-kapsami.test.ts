// Yöneticinin şube kapsamı, saf kurallar (src/lib/yonetici-kapsami.ts; docs/ROLLER.md › Şubelerle sınırlı yönetici):
// yüzey sınıfları, kayıt görünürlüğü, işletme geneli (anaIsletme), küme belirteci, daraltma ve kıskaç, seçimin çekirdeği,
// konsol seçiminin kuralları, hesap kuralı, panel metinleri, kontrol listesi kaydı, bütün şubelere uygulanan kayıt (G).
// Ayrıca: göç 0149 yalnız ekler, kapsam yedeğe girer, asıl yöneticinin yeni işi, şube dışa aktarması tabloyu taşır.
// Çalıştırma: npx tsx --test tests/yonetici-kapsami.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ASIL_YONETICI_ISLERI, yalnizAsilYonetici } from "../src/lib/asil-yonetici";
import { TABLE_RULES, USER_CREDENTIAL_COLUMNS } from "../src/lib/backup/format";
import { ALL_BRANCHES, BRANCH_ID_PATTERN, branchIdError, DEFAULT_BRANCH_ID, parseBranchScope, type BranchRow } from "../src/lib/branches";
import { DISA_AKTARMA_TABLOLARI } from "../src/lib/sube-disa-aktarma";
import {
  acikKapsamSubeleri,
  adListesi,
  anaIsletmeyiKapsar,
  daralt,
  eksikAnaIsletmeSubeleri,
  genelYazimRet,
  hesapKapsamRet,
  isKume,
  KAPSAM_METINLERI,
  kapsamKiskaci,
  kapsamliMi,
  kapsamliSubeSecimi,
  kapsamMetni,
  kapsamParmakIzi,
  kapsamSecimiDogrula,
  kapsamVarsayilani,
  kisiKumesi,
  KONSOL_METINLERI,
  kontrolKaydiAcik,
  KUME_ONEKI,
  kumeIdleri,
  kumeKapsami,
  kumeOrtak,
  SUBESIZ_SINIF,
  subesizSinifi,
  tumuMu,
  yoneticiSubeyiGorur,
  yuzeyAcik,
  type KapsamKisisi,
  type YuzeySinifi,
} from "../src/lib/yonetici-kapsami";

// Kütük: üç Türk lirası kaydı (online kanal para birimi okunmamış: ana para birimi sayılır), kapalı bir Türk lirası şubesi,
// Silinenler'de bir Türk lirası şubesi, iki Kenya mağazası
const sube = (id: string, sortOrder: number, o: Partial<BranchRow> = {}): BranchRow => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  kind: "fiziksel",
  posSource: "asilpos",
  active: true,
  openedOn: null,
  sortOrder,
  currency: "TRY",
  ...o,
});
const KUTUK: BranchRow[] = [
  sube("tuzla", 1),
  sube("marina", 2),
  sube("online", 3, { kind: "online", posSource: "yok", currency: undefined }),
  sube("eski", 4, { active: false }),
  sube("silinen", 5, { active: false, deletedAt: new Date("2026-12-01T00:00:00Z") }),
  sube("nairobi", 6, { currency: "KES", country: "KE" }),
  sube("mombasa", 7, { currency: "KES", country: "KE" }),
];

const G: KapsamKisisi = { role: "admin", subeKapsami: null, anaIsletme: false };
/** Bütün Türk lirası şubelerini (kapalı olan dahil) gören sınırlı yönetici */
const N: KapsamKisisi = { role: "admin", subeKapsami: ["tuzla", "marina", "online", "eski"], anaIsletme: true };
/** İki kafe, işletme geneli yok */
const IKI: KapsamKisisi = { role: "admin", subeKapsami: ["tuzla", "marina"], anaIsletme: false };
/** Nairobi yöneticisi */
const L: KapsamKisisi = { role: "admin", subeKapsami: ["nairobi"], anaIsletme: false };
const M: KapsamKisisi = { role: "manager", subeKapsami: null, anaIsletme: false };
const P: KapsamKisisi = { role: "staff", subeKapsami: null, anaIsletme: false };

test("U1: yüzey sınıfları: kapsamsız herkese hepsi açık; kapsamlıda sube, kendi, genel açık, isletme yalnız anaIsletme ile, sınıfsız kapalı", () => {
  const siniflar: (YuzeySinifi | undefined)[] = ["sube", "isletme", "kendi", "genel", undefined];
  for (const k of [G, M, P]) for (const c of siniflar) assert.equal(yuzeyAcik(k, c), true, `${k.role} ${c}`);
  const beklenen = (k: KapsamKisisi, c: YuzeySinifi | undefined) => (c === undefined ? false : c === "isletme" ? k.anaIsletme : true);
  for (const k of [N, IKI, L]) for (const c of siniflar) assert.equal(yuzeyAcik(k, c), beklenen(k, c), `${k.subeKapsami} ${c}`);
  assert.equal(yuzeyAcik(N, "isletme"), true);
  assert.equal(yuzeyAcik(L, "isletme"), false);
  // Kapsamlı yalnız yöneticide: personelin ya da müdürün kapsam alanı dolu olsa da kural onu kapsamlı saymaz
  assert.equal(kapsamliMi({ role: "staff", subeKapsami: ["tuzla"], anaIsletme: false }), false);
  assert.equal(kapsamliMi({ role: "admin", subeKapsami: [], anaIsletme: false }), true, "boş küme hiçbir şube demek, bütün şubeler değil");
  assert.equal(yuzeyAcik({ role: "admin", subeKapsami: [], anaIsletme: false }), false);
});

test("U2: kaydın şubesi: kapsamsız hep görür; kapsamlı S içini görür, dışını görmez; şubesiz kayıt yalnız anaIsletme ile", () => {
  for (const k of [G, M, P]) for (const id of ["tuzla", "nairobi", null, undefined]) assert.equal(yoneticiSubeyiGorur(k, id), true);
  assert.equal(yoneticiSubeyiGorur(N, "tuzla"), true);
  assert.equal(yoneticiSubeyiGorur(N, "eski"), true, "kapalı şube S'de");
  assert.equal(yoneticiSubeyiGorur(N, "nairobi"), false);
  assert.equal(yoneticiSubeyiGorur(N, null), true, "şubesiz: anaIsletme");
  assert.equal(yoneticiSubeyiGorur(IKI, null), false, "şubesiz: anaIsletme yok");
  assert.equal(yoneticiSubeyiGorur(IKI, undefined), false);
  assert.equal(yoneticiSubeyiGorur(L, "nairobi"), true);
  assert.equal(yoneticiSubeyiGorur(L, "mombasa"), false);
  assert.equal(yoneticiSubeyiGorur(L, "tuzla"), false);
  assert.equal(yoneticiSubeyiGorur(L, null), false);
});

test("U3: anaIsletme: silinmemiş her Türk lirası şubesi (kapalı ve online dahil) kümede; silinen ve Kenya sayılmaz", () => {
  assert.equal(anaIsletmeyiKapsar(["tuzla", "marina", "online", "eski"], KUTUK), true);
  assert.equal(anaIsletmeyiKapsar(["tuzla", "marina", "online"], KUTUK), false, "kapalı Türk lirası şubesi de sayılır");
  assert.equal(anaIsletmeyiKapsar(["tuzla", "marina", "eski"], KUTUK), false, "online kanal sayılır");
  assert.equal(anaIsletmeyiKapsar(["tuzla", "marina", "online", "eski", "nairobi"], KUTUK), true, "Kenya ek olarak durabilir (K8 ayrıca)");
  assert.equal(anaIsletmeyiKapsar(["nairobi", "mombasa"], KUTUK), false);
  assert.equal(anaIsletmeyiKapsar([], KUTUK), false);
  // Kütükte Türk lirası şubesi yoksa kapalı kalır (boş "hepsi" doğru sayılmaz)
  assert.equal(anaIsletmeyiKapsar(["nairobi"], KUTUK.filter((b) => b.currency === "KES")), false);
  assert.deepEqual(
    eksikAnaIsletmeSubeleri(["tuzla", "nairobi"], KUTUK).map((b) => b.id),
    ["marina", "online", "eski"],
    "konsolun kapsama satırı: eksik Türk lirası şubeleri, sırayla; silinen yok",
  );
  assert.deepEqual(eksikAnaIsletmeSubeleri(N.subeKapsami!, KUTUK), []);
  assert.deepEqual(acikKapsamSubeleri(["eski", "marina", "silinen", "tuzla"], KUTUK).map((b) => b.id), ["tuzla", "marina"], "S⁺: açık ve silinmemiş, sırayla");
});

test("U4: küme belirteci: şube kimliği olamaz, 'hepsi' değil; gidiş dönüş, ortak işareti ve boş küme", () => {
  for (const [ids, ortak] of [[["tuzla", "marina"], true], [["nairobi"], false], [[], false], [[], true]] as const) {
    const k = kumeKapsami(ids, ortak);
    assert.ok(!BRANCH_ID_PATTERN.test(k), k);
    assert.notEqual(k, ALL_BRANCHES);
    assert.ok(branchIdError(k), "bu kimlikle şube açılamaz");
    assert.ok(isKume(k) && tumuMu(k));
    assert.deepEqual(kumeIdleri(k), [...ids]);
    assert.equal(kumeOrtak(k), ortak);
  }
  assert.equal(kumeKapsami([], false), KUME_ONEKI);
  assert.deepEqual(kumeIdleri(KUME_ONEKI), [], "boş küme");
  assert.deepEqual(kumeKapsami(["tuzla", "tuzla", "marina"], false), "kume:tuzla,marina", "tekrar düşer, sıra korunur");
  assert.equal(isKume("tuzla"), false);
  assert.equal(isKume(ALL_BRANCHES), false);
  assert.deepEqual(kumeIdleri("tuzla"), []);
  assert.equal(tumuMu(ALL_BRANCHES), true);
  assert.equal(tumuMu("tuzla"), false);
  // Dönüştürülmemiş bir eşitlik karşılaştırması belirteçte hiçbir şubeyi bulmaz
  assert.ok(!KUTUK.some((b) => b.id === kumeKapsami(["tuzla"], false)));
  // Kişinin kümesi: kapsamsızda hepsi; tek şubede o şube (kilit); daha çoğunda küme; boşta boş küme
  assert.equal(kisiKumesi(G), ALL_BRANCHES);
  assert.equal(kisiKumesi(L), "nairobi");
  assert.equal(kisiKumesi(N), "kume:*tuzla,marina,online,eski");
  assert.equal(kisiKumesi(IKI), "kume:tuzla,marina");
  assert.equal(kisiKumesi({ role: "admin", subeKapsami: [], anaIsletme: true }), KUME_ONEKI);
});

/** daralt ve kıskacın ortak tablosu (U5, U11) */
const DARALTMA: [KapsamKisisi, string, string][] = [
  [N, ALL_BRANCHES, "kume:*tuzla,marina,online,eski"],
  [N, "marina", "marina"],
  [N, "eski", "eski"],
  [N, "nairobi", KUME_ONEKI],
  [N, "yok-boyle", KUME_ONEKI],
  [N, "", KUME_ONEKI],
  [N, "kume:*tuzla,nairobi", "kume:*tuzla"],
  [N, "kume:nairobi,mombasa", KUME_ONEKI],
  [N, "kume:tuzla,marina", "kume:tuzla,marina"],
  [IKI, "kume:*tuzla,marina", "kume:tuzla,marina"],
  [IKI, ALL_BRANCHES, "kume:tuzla,marina"],
  [L, ALL_BRANCHES, "nairobi"],
  [L, "nairobi", "nairobi"],
  [L, "tuzla", KUME_ONEKI],
  [L, "mombasa", KUME_ONEKI],
  [L, "kume:*tuzla,marina,online", KUME_ONEKI],
  [L, KUME_ONEKI, KUME_ONEKI],
];

test("U5: daralt: hepsi kişinin kümesi, S içi kendisi, S dışı boş küme, kümede kesişim (ortak yalnız anaIsletme ile)", () => {
  for (const [k, girdi, cikti] of DARALTMA) assert.equal(daralt(girdi, k), cikti, `${k.subeKapsami} ${girdi}`);
  for (const girdi of [ALL_BRANCHES, "tuzla", "nairobi", "kume:tuzla"]) {
    for (const k of [G, M, P]) assert.equal(daralt(girdi, k), girdi, "kapsamsızda değişmez");
  }
});

test("U6: seçimin saf çekirdeği: tek şubede kilit, çoklu kapsamda hepsi ve dışarısı kümeye düşer, 'kume:' ham değeri kabul edilmez", () => {
  // Tek şubeli kapsam kilitli: çerez ne olursa olsun
  for (const raw of ["tuzla", ALL_BRANCHES, "nairobi", "mombasa", "kume:*tuzla", "", undefined, 42]) assert.equal(kapsamliSubeSecimi(raw, L, KUTUK), "nairobi", String(raw));
  const kume = kisiKumesi(N);
  assert.equal(kapsamliSubeSecimi(ALL_BRANCHES, N, KUTUK), kume);
  assert.equal(kapsamliSubeSecimi(undefined, N, KUTUK), kume);
  assert.equal(kapsamliSubeSecimi("", N, KUTUK), kume);
  assert.equal(kapsamliSubeSecimi("marina", N, KUTUK), "marina");
  assert.equal(kapsamliSubeSecimi("online", N, KUTUK), "online");
  assert.equal(kapsamliSubeSecimi("nairobi", N, KUTUK), kume, "kümenin dışı");
  assert.equal(kapsamliSubeSecimi("eski", N, KUTUK), kume, "kapalı şube seçilmez");
  assert.equal(kapsamliSubeSecimi("silinen", N, KUTUK), kume);
  assert.equal(kapsamliSubeSecimi("yok-boyle", N, KUTUK), kume);
  // Belirteç yalnız sunucuda kurulur: istemciden gelen küme (başka işletmeyle) reddedilir
  for (const raw of ["kume:*nairobi", "kume:tuzla", KUME_ONEKI, kume]) assert.equal(kapsamliSubeSecimi(raw, N, KUTUK), kume, raw);
  // Kapsamsızda bugünkü kural aynen
  for (const raw of ["tuzla", "nairobi", ALL_BRANCHES, "eski", "kume:tuzla", "", undefined]) {
    for (const k of [G, M, P]) assert.equal(kapsamliSubeSecimi(raw, k, KUTUK), parseBranchScope(raw, KUTUK), `${k.role} ${raw}`);
  }
  // Yazımın varsayılanı: kapsamsızda bugünkü; kapsamlıda S⁺'nın ilki; açık şubesi yoksa hiçbir şube
  assert.equal(kapsamVarsayilani(G, KUTUK), DEFAULT_BRANCH_ID);
  assert.equal(kapsamVarsayilani(L, KUTUK), "nairobi");
  assert.equal(kapsamVarsayilani({ role: "admin", subeKapsami: ["eski", "marina"], anaIsletme: false }, KUTUK), "marina");
  assert.equal(kapsamVarsayilani({ role: "admin", subeKapsami: ["eski"], anaIsletme: false }, KUTUK), KUME_ONEKI);
});

test("U7: konsol seçimi: bütün kurallar sırasıyla ve metinleriyle; Kenya yalnız tek başına (K8)", () => {
  assert.deepEqual(kapsamSecimiDogrula({ tur: "tum" }, KUTUK), { ok: true, subeler: [] });
  const ret = (subeler: string[]) => kapsamSecimiDogrula({ tur: "secili", subeler }, KUTUK);
  assert.deepEqual(ret([]), { ok: false, hata: "En az bir şube seçin" });
  assert.deepEqual(ret(["tuzla", "tuzla"]), { ok: false, hata: KONSOL_METINLERI.SUBE_YOK });
  assert.deepEqual(ret(["tuzla", "yok-boyle"]), { ok: false, hata: KONSOL_METINLERI.SUBE_YOK });
  assert.deepEqual(ret(["tuzla", "silinen"]), { ok: false, hata: "Silinen şube seçilemez" });
  assert.deepEqual(ret(["eski"]), { ok: false, hata: "En az bir açık şube seçin" });
  assert.deepEqual(ret(["tuzla", "nairobi"]), {
    ok: false,
    hata: "Yurt dışı şubesi (Türk lirası dışı para birimi) yalnız tek başına seçilebilir: birden çok şube verilecekse hepsi Türk lirası şubesi olmalı",
  });
  assert.deepEqual(ret(["nairobi", "mombasa"]), { ok: false, hata: KONSOL_METINLERI.YABANCI_TEK }, "iki yabancı şube de birlikte verilmez (v1)");
  assert.deepEqual(ret(["nairobi"]), { ok: true, subeler: ["nairobi"] });
  assert.deepEqual(ret(["online", "eski", "marina", "tuzla"]), { ok: true, subeler: ["tuzla", "marina", "online", "eski"] }, "kütüğün sırasıyla");
  // Parmak izi: sıradan bağımsız
  assert.equal(kapsamParmakIzi({ tur: "tum" }), "tum");
  assert.equal(kapsamParmakIzi({ tur: "secili", subeler: ["marina", "tuzla"] }), kapsamParmakIzi({ tur: "secili", subeler: ["tuzla", "marina"] }));
  assert.notEqual(kapsamParmakIzi({ tur: "secili", subeler: ["tuzla"] }), kapsamParmakIzi({ tur: "secili", subeler: ["tuzla", "marina"] }));
  // Konsolun öbür metinleri (belirtimdeki gibi)
  assert.equal(KONSOL_METINLERI.ASIL_SINIRLANMAZ, "Asıl yönetici her şubeyi görür; şubeleri sınırlanmaz");
  assert.equal(KONSOL_METINLERI.SON_SUBE, "Bu, yöneticinin tek şubesi: çıkarmak yerine erişimini kapatın");
  assert.equal(KONSOL_METINLERI.SEEN_DEGISTI, "Bu yöneticinin şubeleri siz bakarken değişti; sayfa yenilendi, yeniden deneyin");
  assert.equal(KONSOL_METINLERI.SECIM_YOK, "Yöneticinin göreceği şubeleri seçin");
  for (const m of Object.values(KONSOL_METINLERI)) assert.doesNotMatch(m, /[.–—]$/, m);
});

test("U8: hesap kuralı: kapsamlı yönetici yönetici hesabına ve S dışındaki hesaba dokunamaz; şubesiz personel yalnız anaIsletme ile", () => {
  const T = KAPSAM_METINLERI.tr;
  assert.equal(hesapKapsamRet(N, { role: "admin", branchId: null }), T.HESAP, "başka yönetici");
  assert.equal(hesapKapsamRet(L, { role: "admin", branchId: "nairobi" }), T.HESAP);
  assert.equal(hesapKapsamRet(N, { role: "staff", branchId: "tuzla" }), null);
  assert.equal(hesapKapsamRet(N, { role: "manager", branchId: "marina" }), null);
  assert.equal(hesapKapsamRet(N, { role: "manager", branchId: "nairobi" }), T.HESAP);
  assert.equal(hesapKapsamRet(L, { role: "staff", branchId: "tuzla" }), T.HESAP);
  assert.equal(hesapKapsamRet(L, { role: "staff", branchId: "mombasa" }), T.HESAP);
  // Şubesiz personel: iki anaIsletme hâli
  assert.equal(hesapKapsamRet(N, { role: "staff", branchId: null }), null);
  assert.equal(hesapKapsamRet(IKI, { role: "staff", branchId: null }), T.HESAP);
  assert.equal(hesapKapsamRet(L, { role: "staff", branchId: null }), T.HESAP);
  // Yeni şube S dışında: yazım reddi; şubesize çevirmek yalnız anaIsletme ile
  assert.equal(hesapKapsamRet(N, { role: "staff", branchId: "tuzla" }, "nairobi"), T.YAZIM);
  assert.equal(hesapKapsamRet(N, { role: "staff", branchId: "tuzla" }, "marina"), null);
  assert.equal(hesapKapsamRet(N, { role: "staff", branchId: "tuzla" }, null), null);
  assert.equal(hesapKapsamRet(IKI, { role: "staff", branchId: "tuzla" }, null), T.YAZIM);
  assert.equal(hesapKapsamRet(L, { role: "staff", branchId: "nairobi" }, "mombasa"), T.YAZIM);
  assert.equal(hesapKapsamRet(L, { role: "staff", branchId: "nairobi" }, "nairobi"), null);
  assert.equal(hesapKapsamRet(L, { role: "staff", branchId: "nairobi" }, undefined, "en"), null);
  assert.equal(hesapKapsamRet(L, { role: "admin", branchId: null }, undefined, "en"), KAPSAM_METINLERI.en.HESAP);
  // Kapsamsız: bugünkü kurallar (bu kural hiçbir şey reddetmez)
  for (const me of [G, M, P]) {
    assert.equal(hesapKapsamRet(me, { role: "admin", branchId: null }, "nairobi"), null);
    assert.equal(hesapKapsamRet(me, { role: "staff", branchId: "nairobi" }, null), null);
  }
});

test("U10: panel metinleri: tr ve en aynı anahtarlar; kayıt, yazım, seçim, uç ve G metninde şube adı ya da yer tutucu yok", () => {
  assert.deepEqual(Object.keys(KAPSAM_METINLERI.en).sort(), Object.keys(KAPSAM_METINLERI.tr).sort());
  for (const dil of ["tr", "en"] as const) {
    const m = KAPSAM_METINLERI[dil];
    for (const k of ["KAYIT", "YAZIM", "SECIM", "API", "GENEL", "HESAP", "GIRIS"] as const) {
      assert.doesNotMatch(m[k], /[{}]/, `${dil} ${k}`);
      for (const b of KUTUK) assert.ok(!m[k].toLowerCase().includes(b.id), `${dil} ${k}: ${b.id}`);
    }
    for (const k of ["EKRAN_BASLIK", "EKRAN_DUGME", "TUMU_IPUCU"] as const) assert.doesNotMatch(m[k], /\.$/, `${dil} ${k}: başlıkta nokta yok`);
    for (const v of Object.values(m)) assert.doesNotMatch(v, /[–—]/, v);
  }
  assert.equal(KAPSAM_METINLERI.tr.EKRAN_BASLIK, "Bu ekran hesabınıza kapalı");
  assert.equal(KAPSAM_METINLERI.tr.KAYIT, "Bu kayıt hesabınızın şubelerinde değil.");
  assert.equal(KAPSAM_METINLERI.en.API, "This data is outside your branches.");
  // Yer tutucu: şubelerin adları dilin bağlacıyla
  assert.equal(adListesi(["Tuzla Köşk", "Tuzla Marina", "laffogato.net"], "tr"), "Tuzla Köşk, Tuzla Marina ve laffogato.net");
  assert.equal(adListesi(["Nairobi"], "en"), "Nairobi");
  assert.equal(adListesi(["A", "B"], "en"), "A and B");
  assert.equal(kapsamMetni("tr", "HESABIM", ["Tuzla Köşk", "Tuzla Marina"]), "Gördüğünüz şubeler: Tuzla Köşk ve Tuzla Marina. Değişiklik için asıl yöneticiye başvurun.");
  assert.match(kapsamMetni("en", "EKRAN_GOVDE", ["Nairobi"]), /^Your account is limited to Nairobi\. /);
  assert.equal(kapsamMetni("tr", "KAYIT"), KAPSAM_METINLERI.tr.KAYIT);
});

test("U11: kıskaç: kişi yoksa ya da kapsamsızsa girdi aynen; kapsamlıda daralt ile aynı tablo", () => {
  for (const girdi of [ALL_BRANCHES, "tuzla", "nairobi", "kume:*tuzla", KUME_ONEKI, ""]) {
    assert.equal(kapsamKiskaci(girdi, undefined), girdi);
    assert.equal(kapsamKiskaci(girdi, null), girdi);
    for (const k of [G, M, P]) assert.equal(kapsamKiskaci(girdi, k), girdi);
  }
  for (const [k, girdi, cikti] of DARALTMA) assert.equal(kapsamKiskaci(girdi, k), cikti, `${k.subeKapsami} ${girdi}`);
  // Boş kapsamlı yönetici hiçbir şeyi görmez
  const bos: KapsamKisisi = { role: "admin", subeKapsami: [], anaIsletme: false };
  for (const girdi of [ALL_BRANCHES, "tuzla", "kume:*tuzla"]) assert.equal(kapsamKiskaci(girdi, bos), KUME_ONEKI, girdi);
});

test("U12: kontrol listesi kaydı: şablon ortak ya da S'de ve kaydın şubesi S'de; kapsamsızda hep açık", () => {
  // [şablonun şubesi, kaydın şubesi, N için beklenen]
  const tablo: [string | null, string | null, boolean][] = [
    ["tuzla", "tuzla", true],
    ["tuzla", "nairobi", false],
    ["tuzla", null, false],
    ["nairobi", "nairobi", false],
    ["nairobi", "tuzla", false],
    ["nairobi", null, false],
    [null, "marina", true],
    [null, "nairobi", false],
    [null, null, false],
  ];
  for (const [sablon, kayit, beklenen] of tablo) {
    assert.equal(kontrolKaydiAcik(N, sablon, kayit), beklenen, `${sablon} ${kayit}`);
    for (const k of [G, M, P]) assert.equal(kontrolKaydiAcik(k, sablon, kayit), true);
  }
  // Nairobi yöneticisi kendi şubesindeki ortak liste kaydını doldurur (anaIsletme olmadan)
  assert.equal(kontrolKaydiAcik(L, null, "nairobi"), true);
  assert.equal(kontrolKaydiAcik(L, "nairobi", "nairobi"), true);
  assert.equal(kontrolKaydiAcik(L, null, "tuzla"), false);
});

test("U13: bütün şubelere uygulanan kayıt (G): her kapsamlı yöneticiye kapalı (anaIsletme olsa da); öbürlerine açık", () => {
  assert.equal(genelYazimRet(N), KAPSAM_METINLERI.tr.GENEL);
  assert.equal(genelYazimRet(IKI), KAPSAM_METINLERI.tr.GENEL);
  assert.equal(genelYazimRet(L, "en"), KAPSAM_METINLERI.en.GENEL);
  for (const k of [G, M, P]) assert.equal(genelYazimRet(k), null);
  // Kayıt: her T satırının kanıtı, her G satırının gerekçesi var; belirtimin satırları doğru sınıfta
  for (const [anahtar, v] of Object.entries(SUBESIZ_SINIF)) {
    if (v.sinif === "T") assert.ok(v.kanit.trim().length > 10, `${anahtar}: kanıt`);
    else assert.ok(v.neden.trim().length > 10, `${anahtar}: neden`);
  }
  const G_ACIK = ["special_days.branch_id", "checklist_templates.branch_id", "expense_categories", "ayar:bildirim", "ayar:haftalik"];
  const G_KAPALI = ["notification_recipients.branch_ids", "ayar:foto-okuma", "ayar:icgoru", "ayar:fatura-kalemi", "findings"];
  const T = ["reminders.branch_id", "fixed_expenses.branch_id", "investments.branch_id", "pnl_entries", "users.branch_id"];
  for (const a of G_ACIK) assert.deepEqual([SUBESIZ_SINIF[a]?.sinif, (SUBESIZ_SINIF[a] as { okuma?: string })?.okuma], ["G", "acik"], a);
  for (const a of G_KAPALI) assert.deepEqual([SUBESIZ_SINIF[a]?.sinif, (SUBESIZ_SINIF[a] as { okuma?: string })?.okuma], ["G", "kapali"], a);
  for (const a of T) assert.equal(SUBESIZ_SINIF[a]?.sinif, "T", a);
  // Kayıtsız anahtar G sayılır, okuması kapalı (kapalı varsayılan)
  assert.deepEqual([subesizSinifi("yeni_tablo.branch_id").sinif, (subesizSinifi("yeni_tablo.branch_id") as { okuma?: string }).okuma], ["G", "kapali"]);
});

test("veri modeli: göç 0149 yalnız ekler (sütun, tablo, bağlar, denetim); günlükte 0149; şema ile aynı", () => {
  const ifadeler = readFileSync("drizzle/0149_yonetici_sube_kapsami.sql", "utf8")
    .split("--> statement-breakpoint")
    .map((x) => x.trim())
    .filter(Boolean);
  // Yalnız ekleme: her ifade tablo, dizin, sütun ya da bağ ekler; veri yazmaz, silmez, adlandırmaz
  for (const x of ifadeler) assert.match(x, /^(CREATE TABLE "|CREATE INDEX "|ALTER TABLE "[a-z_]+" ADD (COLUMN|CONSTRAINT) ")/, x);
  assert.doesNotMatch(ifadeler.join("\n"), /\b(DROP|TRUNCATE|RENAME|INSERT INTO|UPDATE "|DELETE FROM)\b/i, "yalnız ekleme");
  const birlesik = ifadeler.join("\n");
  assert.match(birlesik, /ALTER TABLE "users" ADD COLUMN "branch_scoped" boolean DEFAULT false NOT NULL;/);
  assert.match(birlesik, /CREATE TABLE "user_branch_scopes" \(/);
  assert.match(birlesik, /PRIMARY KEY\("user_id","branch_id"\)/);
  assert.match(birlesik, /FOREIGN KEY \("user_id"\) REFERENCES "public"\."users"\("id"\) ON DELETE cascade/);
  assert.match(birlesik, /FOREIGN KEY \("branch_id"\) REFERENCES "public"\."branches"\("id"\) ON DELETE cascade/);
  assert.match(birlesik, /FOREIGN KEY \("created_by"\) REFERENCES "public"\."users"\("id"\) ON DELETE set null/);
  assert.match(birlesik, /CREATE INDEX "user_branch_scopes_branch_idx" ON "user_branch_scopes" USING btree \("branch_id"\);/);
  assert.match(birlesik, /ADD CONSTRAINT "users_branch_scoped_ck" CHECK \(not "users"\."branch_scoped" or "users"\."role" = 'admin'\);/);
  const gunluk = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
  const e = gunluk.entries.find((x) => x.tag === "0149_yonetici_sube_kapsami");
  assert.ok(e, "günlükte 0149");
  assert.equal(e.idx, 149);
  // Tohum kapsam yazmaz
  assert.ok(!readFileSync("scripts/seed.ts", "utf8").includes("user_branch_scopes") && !readFileSync("scripts/seed.ts", "utf8").includes("userBranchScopes"));
});

test("yedek: kapsam tablosu atlanmaz, bayrak giriş bilgisi sayılmaz (yetki verisi yedeğe girer)", () => {
  assert.equal(TABLE_RULES.user_branch_scopes, undefined);
  assert.ok(!(USER_CREDENTIAL_COLUMNS as readonly string[]).includes("branch_scoped"));
  assert.deepEqual(TABLE_RULES.users.dropColumns, USER_CREDENTIAL_COLUMNS);
});

test("asıl yöneticinin yeni işi ve şube dışa aktarması", () => {
  assert.equal(ASIL_YONETICI_ISLERI.yoneticiKapsami, "bir yöneticinin şubelerini değiştirmek");
  assert.equal(yalnizAsilYonetici("yoneticiKapsami"), "Bu işlemi yalnız asıl yönetici yapar: bir yöneticinin şubelerini değiştirmek");
  const t = DISA_AKTARMA_TABLOLARI.find((x) => x.tablo === "user_branch_scopes");
  assert.deepEqual(t?.kosul, { tur: "sutun", sutunlar: ["branch_id"] });
});

// ---------------------------------------------------------------- S2: oturum, kapalı varsayılan, menü

import { canOpen } from "../src/lib/roles";
import {
  canOpenFor,
  KAPSAMLI_EYLEMLER,
  KAPSAMLI_YUZEYLER,
  kapsamliHesapMi,
  kapsamliYoneticiSubesiz,
  oturumKapsami,
  yuzeySinifiOf,
  type OturumKapsamSatiri,
} from "../src/lib/yonetici-kapsami";

const satir = (id: string, o: Partial<OturumKapsamSatiri> = {}): OturumKapsamSatiri => ({
  id,
  name: id,
  active: true,
  sortOrder: { tuzla: 1, marina: 2, online: 3, "nairobi": 4 }[id] ?? 9,
  currency: id === "nairobi" ? "KES" : "TRY",
  deletedAt: null,
  kapsamda: false,
  ...o,
});

test("oturum (I4): kapsamlı hesap yalnız bayraklı, asıl olmayan yönetici; S sıralı, silinen düşer, anaIsletme doğru", () => {
  const kapsamli = { role: "admin", branchScoped: true, asil: false };
  assert.equal(kapsamliHesapMi(kapsamli), true);
  assert.equal(kapsamliHesapMi({ ...kapsamli, asil: true }), false, "asıl yönetici bayrak açık olsa da kapsamsız");
  assert.equal(kapsamliHesapMi({ ...kapsamli, branchScoped: false }), false);
  assert.equal(kapsamliHesapMi({ ...kapsamli, role: "manager" }), false);
  const kutuk = [satir("online", { kapsamda: true }), satir("tuzla", { kapsamda: true }), satir("marina", { kapsamda: true }), satir("nairobi")];
  assert.deepEqual(oturumKapsami(kapsamli, kutuk), { subeKapsami: ["tuzla", "marina", "online"], anaIsletme: true });
  assert.equal(oturumKapsami({ ...kapsamli, asil: true }, kutuk), null);
  // Marina silinmiş: S'den düşer, ama silinen şube anaIsletme'yi de bozmaz
  const silinen = kutuk.map((b) => (b.id === "marina" ? { ...b, deletedAt: new Date() } : b));
  assert.deepEqual(oturumKapsami(kapsamli, silinen), { subeKapsami: ["tuzla", "online"], anaIsletme: true });
  // Nairobi yöneticisi: tek şube, işletme geneli kapalı
  const lr = kutuk.map((b) => ({ ...b, kapsamda: b.id === "nairobi" }));
  assert.deepEqual(oturumKapsami(kapsamli, lr), { subeKapsami: ["nairobi"], anaIsletme: false });
  // Kapsamsız oturum: satır yok, ya da hepsi pasif ya da silinmiş
  assert.equal(kapsamliYoneticiSubesiz(kapsamli, kutuk.map((b) => ({ ...b, kapsamda: false }))), true, "satır yok: hiçbir şube (bütün şubeler değil)");
  assert.equal(kapsamliYoneticiSubesiz(kapsamli, lr.map((b) => ({ ...b, active: b.id !== "nairobi" }))), true, "tek şubesi kapalı");
  assert.equal(kapsamliYoneticiSubesiz(kapsamli, lr.map((b) => (b.id === "nairobi" ? { ...b, deletedAt: new Date() } : b))), true, "tek şubesi silinmiş");
  assert.equal(kapsamliYoneticiSubesiz(kapsamli, lr), false);
  assert.equal(kapsamliYoneticiSubesiz({ ...kapsamli, branchScoped: false }, []), false, "bayraksız yönetici hep oturumlu");
  assert.equal(kapsamliYoneticiSubesiz({ ...kapsamli, asil: true }, []), false, "asıl yönetici hep oturumlu");
});

test("U9 canOpenFor: kayıtlı yollar sınıfına göre, kayıtsız yol kapsamlıya kapalı; öbür herkes canOpen ile aynı", () => {
  const N = { role: "admin" as const, subeKapsami: ["tuzla", "marina", "online"], anaIsletme: true };
  const L = { role: "admin" as const, subeKapsami: ["nairobi"], anaIsletme: false };
  for (const [yol, sinif] of Object.entries(KAPSAMLI_YUZEYLER)) {
    assert.equal(yuzeySinifiOf(yol), sinif);
    if (yol !== "/panel") assert.equal(yuzeySinifiOf(`${yol}/alt`), sinif, "alt sayfa üst yolun sınıfını alır");
    assert.equal(canOpenFor(N, yol), yuzeyAcik(N, sinif), yol);
    assert.equal(canOpenFor(L, yol), yuzeyAcik(L, sinif), yol);
  }
  assert.equal(yuzeySinifiOf("/panel/hesaplar"), undefined, "yol parçası sınırında eşleşir");
  assert.equal(yuzeySinifiOf("/panel/kayitsiz"), undefined, "Genel bakış bütün panelin kökü: alt yolu açmaz");
  for (const yol of ["/panel/magaza", "/panel/yedek", "/panel/ayarlar/asistan-gorusmeleri", "/baglan"]) {
    assert.equal(canOpenFor(N, yol), false, `N ${yol}`);
    assert.equal(canOpenFor(L, yol), false, `L ${yol}`);
  }
  // Kasa, günlük işletme, mağaza, hesap, personel ve şube ekranları kişinin şubeleriyle açık
  for (const yol of ["/panel/kasa", "/panel/bugun", "/panel/onaylar", "/panel/kontrol/7", "/panel/kontrol/duzenle/7", "/panel/vardiya", "/panel/magaza/urunler/ice-aktar", "/panel/magaza/sayim/12", "/panel/magaza/stok", "/panel/magaza/urun-bul", "/panel/kullanicilar", "/panel/personel", "/panel/personel/belgeler", "/panel/subeler", "/panel/subeler/tuzla", "/panel/hatirlaticilarim", "/panel", "/panel/raporlar/iscilik", "/panel/faturalar", "/panel/giderler", "/panel/harcamalar", "/panel/gelir-gider", "/panel/satislar", "/panel/hatirlaticilar", "/panel/tutarlilik", "/panel/analiz", "/panel/urunler/fiyatlar"]) {
    assert.equal(canOpenFor(N, yol), true, `N ${yol}`);
    assert.equal(canOpenFor(L, yol), true, `L ${yol}`);
  }
  // İşletme geneli ekranlar yalnız bütün Türk lirası şubeleri onunsa
  for (const yol of ["/panel/urunler", "/panel/urunler/7", "/panel/urunler/site", "/panel/hammaddeler", "/panel/receteler", "/panel/tedarikciler", "/panel/tedarikciler/sutas", "/panel/vergi", "/panel/hatirlaticilar/nakit", "/panel/komisyonlar", "/panel/parasut", "/panel/yardim"]) {
    assert.equal(canOpenFor(N, yol), true, `N ${yol}`);
    assert.equal(canOpenFor(L, yol), false, `L ${yol}`);
  }
  const roller = ["admin", "manager", "staff"] as const;
  for (const role of roller)
    for (const yol of ["/panel", "/panel/kasa", "/panel/hesap", "/panel/yedek", "/panel/bugun", "/panel/magaza", "/baglan"]) {
      assert.equal(canOpenFor({ role, subeKapsami: null, anaIsletme: false }, yol), canOpen(role, yol), `${role} ${yol}`);
    }
  // Kayıttaki eylemler dosya#eylem biçiminde ve sınıflı
  for (const [anahtar, sinif] of Object.entries(KAPSAMLI_EYLEMLER)) {
    assert.match(anahtar, /^src\/.+\.ts#\w+$/);
    assert.ok(["sube", "isletme", "kendi", "genel"].includes(sinif));
  }
});

// ---------------------------------------------------------------- S3, S4: konsoldaki seçim, rozetler ve onaylar

import { ASIL_ADRES_KAYNAGI_METNI, asilAdresKaynagi } from "../src/lib/asil-yonetici";
import {
  BOS_KAPSAM_TASLAGI,
  BUTUN_SUBELER,
  hesapKapsami,
  KAPSAM_ALANI,
  kapanacakBaglanti,
  kapananSubeUyarisi,
  kapsamaSatiri,
  kapsamDaralir,
  kapsamOnayi,
  kapsamRozetleri,
  kapsamSecimiAdi,
  kapsamSecimiOf,
  kapsamTaslagi,
  sinirlamaGovdesi,
  subedenCikarmaGovdesi,
  subesizKalan,
  taslakSecimi,
  tekAcikSubesiOlanlar,
  type HesapKapsami,
  type KapsamSecimi,
} from "../src/lib/yonetici-kapsami";

const K3 = [
  { id: "tuzla", name: "Tuzla", active: true, sortOrder: 1, currency: "TRY", deletedAt: null },
  { id: "marina", name: "Marina", active: true, sortOrder: 2, currency: "TRY", deletedAt: null },
  { id: "bodrum", name: "Bodrum", active: false, sortOrder: 3, currency: "TRY", deletedAt: null },
  { id: "kenya", name: "Kenya", active: true, sortOrder: 4, currency: "KES", deletedAt: null },
  { id: "silinen", name: "Silinen", active: false, sortOrder: 5, currency: "TRY", deletedAt: new Date() },
] as const;
const sec = (...subeler: string[]): KapsamSecimi => ({ tur: "secili", subeler });
const TUM: KapsamSecimi = { tur: "tum" };
const yonetici = { role: "admin", branchScoped: true, asil: false };

test("hesapKapsami: sınırlı yönetici şubeleriyle (sıralı, silinen düşer); asıl ve yönetici olmayan null; rozetler", () => {
  assert.equal(hesapKapsami({ ...yonetici, asil: true }, ["tuzla"], K3), null, "asıl yöneticide seçim yok");
  assert.equal(hesapKapsami({ ...yonetici, role: "manager", branchScoped: false }, null, K3), null);
  assert.deepEqual(hesapKapsami({ ...yonetici, branchScoped: false }, null, K3), { tur: "tum" });
  const k = hesapKapsami(yonetici, ["silinen", "marina", "tuzla"], K3) as HesapKapsami;
  assert.deepEqual(kapsamSecimiOf(k), sec("tuzla", "marina"));
  assert.deepEqual(kapsamTaslagi(k), { tur: "secili", subeler: ["tuzla", "marina"] });
  assert.deepEqual(kapsamTaslagi(null), BOS_KAPSAM_TASLAGI);
  assert.deepEqual(kapsamRozetleri({ tur: "tum" }), [{ metin: BUTUN_SUBELER, tur: "tum" }]);
  assert.deepEqual(kapsamRozetleri(k), [{ metin: "Tuzla · Marina", tur: "sube" }]);
  const dort = hesapKapsami(yonetici, ["tuzla", "marina", "bodrum", "kenya"], K3) as HesapKapsami;
  assert.deepEqual(kapsamRozetleri(dort).map((r) => r.metin), ["Tuzla · Marina · Bodrum", "+1"]);
  assert.deepEqual(kapsamRozetleri(hesapKapsami(yonetici, ["bodrum"], K3)!).map((r) => r.metin), ["Bodrum", "Açık şubesi yok"]);
  assert.deepEqual(kapsamRozetleri(hesapKapsami(yonetici, [], K3)!).map((r) => r.metin), ["Açık şubesi yok"], "boş liste bütün şubeler değildir");
});

test("Gördüğü şubeler alanı: başta seçim yok, seçilmeden gönderilmez; kapsama satırı eksik şubeyi söyler", () => {
  assert.deepEqual(taslakSecimi(BOS_KAPSAM_TASLAGI, K3), { secim: null, hata: KAPSAM_ALANI.SECIN });
  assert.deepEqual(taslakSecimi({ tur: "tum", subeler: ["tuzla"] }, K3), { secim: TUM, hata: null });
  assert.deepEqual(taslakSecimi({ tur: "secili", subeler: [] }, K3), { secim: null, hata: "En az bir şube seçin" });
  assert.deepEqual(taslakSecimi({ tur: "secili", subeler: ["marina", "tuzla"] }, K3), { secim: sec("tuzla", "marina"), hata: null });
  assert.equal(taslakSecimi({ tur: "secili", subeler: ["tuzla", "kenya"] }, K3).secim, null, "yurt dışı şubesi yalnız tek başına");
  assert.equal(kapsamaSatiri(["tuzla", "marina", "bodrum"], K3), KAPSAM_ALANI.GENEL_ACIK);
  assert.equal(kapsamaSatiri(["tuzla"], K3), "İşletme geneli ekranlar kapalı kalır: Marina ve Bodrum seçili değil.");
});

test("daraltma: kapanacak bağlantı sayısı yalnız yeni kümenin dışından; genişletmede sıfır", () => {
  assert.equal(kapsamDaralir(TUM, sec("tuzla")), true);
  assert.equal(kapsamDaralir(sec("tuzla"), TUM), false);
  assert.equal(kapsamDaralir(sec("tuzla"), sec("tuzla", "marina")), false);
  assert.equal(kapsamDaralir(sec("tuzla", "marina"), sec("marina")), true);
  const sayilar = { tuzla: 1, marina: 2, kenya: 4, "": 8 };
  assert.equal(kapanacakBaglanti(sayilar, TUM, sec("tuzla"), K3), 14, "marina, kenya ve şubesiz hesaplar");
  assert.equal(kapanacakBaglanti(sayilar, TUM, sec("tuzla", "marina", "bodrum"), K3), 4, "bütün Türk lirası şubeleri: şubesiz hesap kalır");
  assert.equal(kapanacakBaglanti(sayilar, sec("tuzla"), sec("tuzla", "marina"), K3), 0);
  assert.equal(kapanacakBaglanti(sayilar, sec("tuzla"), TUM, K3), 0);
});

test("onay metinleri: genişletme tehlike tonunda; daraltma şubeyi ve kapanan bağlantıyı söyler; son şube", () => {
  assert.equal(kapsamSecimiAdi(TUM, K3), "Bütün şubeler");
  assert.equal(kapsamSecimiAdi(sec("marina", "tuzla"), K3), "Tuzla ve Marina");
  const genis = kapsamOnayi("Nehir", TUM, K3, 0);
  assert.deepEqual([genis.baslik, genis.dugme, genis.tehlike], ["Bütün şubeleri görsün mü?", "Bütün şubeleri ver", true]);
  assert.equal(kapsamOnayi("Nehir", sec("tuzla"), K3, 0).govde, "Nehir yalnız Tuzla şubesini görecek. Açık oturumları kapanır, yeniden giriş yapar.");
  assert.match(kapsamOnayi("Nehir", sec("tuzla", "marina"), K3, 3).govde, /yalnız Tuzla ve Marina şubelerini görecek\..* 3 davet ya da parola bağlantısı da kapanır/);
  assert.equal(subedenCikarmaGovdesi("Nehir", "Marina", ["Tuzla"], 0), "Nehir artık Marina şubesini görmeyecek; öbür şubesi (Tuzla) kalır. Açık oturumları kapanır.");
  assert.match(sinirlamaGovdesi("Nehir", "Marina", 1), /^Nehir şu an bütün şubeleri görüyor\. Onaylarsanız yalnız Marina şubesini görecek;.* 1 davet/);
  assert.deepEqual(subesizKalan(sec("tuzla", "marina"), "marina", K3), sec("tuzla"));
  assert.equal(subesizKalan(sec("tuzla"), "tuzla", K3), null, "son şube çıkarılmaz");
  assert.equal(subesizKalan(sec("tuzla", "bodrum"), "tuzla", K3), null, "açık şubesi kalmıyorsa da çıkarılmaz");
});

test("şube kapanınca giriş yapamayacak yöneticiler: etkin ve başka açık şubesi olmayanlar", () => {
  const y = (name: string, ids: string[], active = true) => ({ name, active, kapsam: hesapKapsami(yonetici, ids, K3) });
  const liste = [y("Nehir", ["tuzla", "bodrum"]), y("Lale", ["tuzla", "marina"]), y("Pasif", ["tuzla"], false), { name: "Genel", active: true, kapsam: { tur: "tum" as const } }, { name: "Asıl", active: true, kapsam: null }];
  assert.deepEqual(tekAcikSubesiOlanlar(liste, "tuzla"), ["Nehir"]);
  assert.equal(kapananSubeUyarisi([]), null);
  assert.match(kapananSubeUyarisi(["Nehir"])!, /Nehir adlı yöneticinin tek açık şubesi: şube kapanınca bu yönetici giriş yapamaz/);
  assert.match(kapananSubeUyarisi(["Nehir", "Lale"])!, /Nehir ve Lale adlı yöneticilerin/);
});

test("asıl yöneticinin adresi nereden okunuyor: değişken varsa ortam, yoksa ya da geçersizse kodun varsayılanı", () => {
  assert.equal(asilAdresKaynagi({ LADMIN_ANA_ADMIN: "asil@ornek.com" }), "ortam");
  for (const env of [{}, { LADMIN_ANA_ADMIN: " " }, { LADMIN_ANA_ADMIN: "adres-degil" }]) assert.equal(asilAdresKaynagi(env), "varsayilan");
  assert.doesNotMatch(Object.values(ASIL_ADRES_KAYNAGI_METNI).join(" "), /@/, "adresin kendisi yazılmaz");
});

// ---------------------------------------------------------------- Seçim ve okuma çekirdeği (S5): şube kuralları kümeyi tanır

import * as BR from "../src/lib/branches";
import { COMPANY_WIDE_READS, compareBranchesIn, modeOfScope, showViewChip } from "../src/lib/branch-view";
import { featureInScope, kapsamParaBirimi, kapsamSubeTipi } from "../src/lib/branch-features";
import { invoiceInScope } from "../src/lib/invoice-branch";
import { sharedRunBranches } from "../src/lib/checklists";
import { scopeSwitchDay, scopeSwitchDays } from "../src/lib/pos/tills";
import { gorunmeyenSubeler, seciciSubeleri } from "../src/lib/perakende/magaza-yetkileri";
import { holdInScope } from "../src/lib/price-hold";
import { receiptsInScope } from "../src/lib/stock-estimate";
import { upcomingPlace } from "../src/lib/upcoming-scope";

const KUME = BR.kumeKapsami(["tuzla", "marina"], false);
const ORTAK = BR.kumeKapsami(["tuzla", "marina"], true);
/** Süzülmüş kütük: kapsamlı yöneticinin isteğinde listBranches yalnız kümeyi verir */
const DAR = KUTUK.filter((b) => ["tuzla", "marina"].includes(b.id));

test("S5: satırın şubesi kapsamda mı; hepsi, küme (ortak ya da değil), tek şube", () => {
  for (const id of ["tuzla", "nairobi", null, undefined]) assert.equal(BR.kapsamIcerir(ALL_BRANCHES, id), true);
  assert.deepEqual(["tuzla", "marina", "nairobi", null].map((id) => BR.kapsamIcerir(KUME, id)), [true, true, false, false]);
  assert.deepEqual(["tuzla", "nairobi", null].map((id) => BR.kapsamIcerir(ORTAK, id)), [true, false, true]);
  assert.deepEqual(["tuzla", "marina", null].map((id) => BR.kapsamIcerir("tuzla", id)), [true, false, false]);
  assert.equal(BR.kapsamIcerir(BR.KUME_ONEKI, "tuzla"), false, "boş küme hiçbir satır");
});

test("S5: \"Tümü\" kuralları kümede kümenin toplamı; küme dışındaki şube listeye ve ada girmez", () => {
  assert.equal(BR.branchScopeLabel(KUME, DAR), "Tümü");
  assert.equal(BR.istemciSecimi(KUME), ALL_BRANCHES, "belirteç istemciye gitmez");
  assert.equal(BR.istemciSecimi("marina"), "marina");
  // Kütük süzülmemiş olsa da liste kümeyle sınırlı
  assert.deepEqual(BR.kapsamKasalari(KUME, KUTUK).map((b) => b.id), ["tuzla", "marina"]);
  assert.deepEqual(BR.branchScopeIds(KUME, KUTUK), ["tuzla", "marina"]);
  assert.deepEqual(compareBranchesIn(KUTUK, KUME).map((b) => b.id).sort(), ["marina", "tuzla"]);
  assert.deepEqual(sharedRunBranches(KUME, ["tuzla", "marina", "nairobi"]), ["tuzla", "marina"]);
  assert.equal(BR.kapsamAdi(KUME, KUTUK), `${KUTUK.find((b) => b.id === "tuzla")!.name}, ${KUTUK.find((b) => b.id === "marina")!.name}`);
  assert.equal(BR.kapsamAdi(ALL_BRANCHES, KUTUK), "Bütün şubeler");
  assert.equal(BR.yabanciParaKapsami(KUME, KUTUK), false);
  assert.equal(BR.selectedChannel(KUME, KUTUK), null);
  assert.equal(modeOfScope(KUME), "firma");
  assert.equal(showViewChip({ scope: KUME, activeBranches: 2, role: "admin", locked: false }), false);
  assert.equal(kapsamParaBirimi(KUME, KUTUK), null);
  assert.equal(kapsamSubeTipi(KUME, KUTUK), null);
  assert.equal(featureInScope("yemek_karti", KUME, DAR), featureInScope("yemek_karti", ALL_BRANCHES, DAR));
  assert.deepEqual(scopeSwitchDays({ tuzla: null, marina: "2026-11-01", "nairobi": "2026-10-01" }, KUME), { tuzla: null, marina: "2026-11-01" });
  assert.equal(scopeSwitchDay({ marina: "2026-11-01", "nairobi": "2026-10-01" }, KUME), "2026-11-01", "küme dışındaki kasanın günü sızmaz");
});

test("S5: şubesiz kayıt (işletme geneli, şubesi seçilmemiş, bilinmeyen) yalnız ortak kümede", () => {
  const fatura = (branchId: string | null, companyWide = false) => ({ branchId, companyWide });
  for (const [scope, bekle] of [[KUME, false], [ORTAK, true]] as const) {
    assert.equal(BR.requestInScope(null, scope), bekle);
    assert.equal(holdInScope(null, scope), bekle);
    assert.equal(invoiceInScope(fatura(null, true), scope), bekle);
    assert.equal(invoiceInScope(fatura(null), scope), bekle);
    assert.equal(invoiceInScope(fatura("nairobi"), scope), false);
    assert.equal(invoiceInScope(fatura("marina"), scope), true);
    const r = receiptsInScope([fatura("tuzla"), fatura("nairobi"), fatura(null)], scope);
    assert.equal(r.shown.length, bekle ? 2 : 1);
    assert.deepEqual(r.elsewhere, { branches: 0, shared: 0 }, "öbür şubenin sayısı da verilmez");
    const yer = (source: "cari" | "invoice", id: number) => upcomingPlace({ source, sourceId: id }, scope, (x) => (x === 1 ? { branchId: "nairobi", companyWide: false } : undefined));
    assert.equal(yer("cari", 9), bekle ? "liste" : "yok");
    assert.equal(yer("invoice", 1), "yok");
    assert.equal(upcomingPlace({ source: "reminder", sourceId: 1 }, scope, () => undefined, { reminderBranch: () => "nairobi" }), "yok");
  }
  // Kapsamsızda bugünkü gibi
  for (const scope of [ALL_BRANCHES, "tuzla"]) assert.equal(BR.requestInScope(null, scope), true);
  assert.equal(holdInScope(undefined, "tuzla"), true);
});

test("S5: yazımın varsayılanı kümenin dışına inmez", () => {
  const yaz = (o: Partial<Parameters<typeof BR.pickFormBranch>[0]>) => BR.pickFormBranch({ raw: null, kind: "sales", scope: KUME, known: DAR, lock: null, ...o });
  assert.deepEqual(yaz({ varsayilan: "marina" }), { id: "marina" });
  assert.deepEqual(yaz({ kind: "till", varsayilan: "marina" }), { id: "marina" });
  assert.deepEqual(yaz({ scope: ALL_BRANCHES, known: KUTUK }), { id: DEFAULT_BRANCH_ID }, "kapsamsızda bugünkü varsayılan");
  assert.equal("error" in yaz({ kind: "expense" }), true, "iki şubede şubeyi sorar");
  // Kütüğünde Tuzla olmayan küme: kasa yoksa Tuzla'ya düşülmez
  const kanal = KUTUK.filter((b) => b.id === "online");
  assert.equal(BR.defaultTill(ALL_BRANCHES, kanal), null);
  assert.equal(BR.defaultTill(ALL_BRANCHES, []), DEFAULT_BRANCH_ID, "kütüksüz eski çağrı aynı");
});

test("S5: seçicinin şubeleri ve göremediği şubeler kapsamı tanır (süzülmemiş kütükte de)", () => {
  assert.deepEqual(seciciSubeleri(KUTUK, IKI, null).map((b) => b.id), KUTUK.filter((b) => ["tuzla", "marina"].includes(b.id)).map((b) => b.id));
  assert.deepEqual(gorunmeyenSubeler(KUTUK, IKI, null), KUTUK.filter((b) => !["tuzla", "marina"].includes(b.id)).map((b) => b.id));
  assert.equal(seciciSubeleri(KUTUK, G, null), KUTUK, "kapsamsız yöneticide liste aynı dizi");
});

test("S5: seçimi aşan her okumanın kapsamlı yöneticideki karşılığı yazılı (T6)", () => {
  for (const r of COMPANY_WIDE_READS) assert.ok(["sube", "isletme", "kapali"].includes(r.kapsamli), r.id);
  // Asistan, Claude bağlantısı ve firmaya giden e-posta kapalı
  for (const id of ["eposta.firma", "asistan.isletme-geneli", "asistan.ayar-etkisi"]) assert.equal(COMPANY_WIDE_READS.find((r) => r.id === id)!.kapsamli, "kapali", id);
});

// ---------------------------------------------------------------- S7: fotoğraf, kontrol kaydı, işletme düzeyi

import { photoAccess } from "../src/lib/checklists";
import { photoViewDecision } from "../src/lib/photo-rules";
import { linksAnyPhoto } from "../src/lib/roles";
import { isletmeDuzeyi } from "../src/lib/yonetici-kapsami";

test("S7: fotoğraf: sınırlı yönetici türün kuralına düşer; kontrol fotoğrafını kaydın şubesiyle görür; başkasınınkini bağlayamaz", () => {
  const foto = { createdBy: 5, linkedAt: "2026-12-01T00:00:00Z", expiresAt: null };
  assert.equal(photoViewDecision({ id: 1, role: "admin" }, foto), "yes");
  assert.equal(photoViewDecision({ id: 1, role: "admin", kapsamli: true }, foto), "rules");
  assert.equal(photoViewDecision({ id: 5, role: "admin", kapsamli: true }, { ...foto, linkedAt: null }), "yes", "kendi bağsız fotoğrafı");
  assert.equal(photoViewDecision({ id: 1, role: "admin", kapsamli: true }, { ...foto, linkedAt: null }), "rules");
  const T = { role: "admin" as const, subeKapsami: ["tuzla"], anaIsletme: false };
  const run = (branchId: string | null) => ({ date: "2026-01-01", staffAllowed: false, branchId });
  const gorur = (kapsam: typeof T | undefined, r: ReturnType<typeof run> | null, createdBy = 5) => photoAccess({ role: "admin", userId: 1, createdBy, run: r, kapsam, now: new Date("2026-12-22T10:00:00Z") });
  assert.deepEqual([gorur(T, run("tuzla")), gorur(T, run("marina")), gorur(T, run(null)), gorur(T, null), gorur(T, null, 1)], [true, false, false, false, true]);
  assert.equal(gorur(undefined, run("marina")), true);
  assert.equal(gorur({ role: "admin", subeKapsami: null as never, anaIsletme: false }, run("marina")), true, "kapsamsız");
  assert.equal(linksAnyPhoto({ role: "admin" }), true);
  assert.equal(linksAnyPhoto({ role: "admin", subeKapsami: null }), true);
  assert.equal(linksAnyPhoto({ role: "admin", subeKapsami: ["tuzla"] }), false);
  assert.equal(linksAnyPhoto({ role: "admin", subeKapsami: ["tuzla"] }, true), true, "onayladığı isteğin tuttuğu fotoğraf");
  assert.equal(linksAnyPhoto({ role: "admin", realRole: "manager" }), false);
});

test("S7: işletme düzeyi: sınırlı yönetici yalnız bütün Türk lirası şubeleri onunsa yönetici düzeyinde; öbür roller adminLevel ile aynı", () => {
  const k = (role: "admin" | "manager" | "staff", subeKapsami: string[] | null, anaIsletme = false) => isletmeDuzeyi({ role, subeKapsami, anaIsletme });
  assert.deepEqual([k("admin", null), k("admin", ["tuzla"]), k("admin", ["tuzla", "marina", "online"], true), k("manager", null), k("staff", null)], ["admin", "staff", "admin", "staff", "staff"]);
});

// ---------------------------------------------------------------- S10: bildirimler, sabah özeti, Ayarlar

import { featureAudience } from "../src/lib/branch-features";
import { karaokeAudience } from "../src/lib/karaoke/staff-mail";
import {
  aliciRetNedeni,
  allDroppedSentence,
  blockedBell,
  digestGroups,
  digestItemInGroup,
  droppedLogSuffix,
  hasFirmDigestGroup,
  recipientRefusal,
} from "../src/lib/notify-recipients";
import { acikAdres, AYARLAR_ISLETME_BOLUMLERI, AYARLAR_KAPALI_BOLUMLER, kitleYoneticisi } from "../src/lib/yonetici-kapsami";

test("U14 sabah özetinin grupları (K19): açıkça bağlı adres yurt dışı kasa varken Türk lirası grubunda; boş adres hep firmada", () => {
  const kasalar = [{ id: "tuzla" }, { id: "marina" }];
  const satirlar = [
    { email: "firma@ornek.com", branchIds: [] },
    { email: "acik@ornek.com", branchIds: ["tuzla", "marina"] },
    { email: "tuzla@ornek.com", branchIds: ["tuzla"] },
    { email: "nairobi@ornek.com", branchIds: ["nairobi"] },
  ];
  // Yurt dışı kasa yokken bugünkü gruplar, alan bile eklenmez
  assert.deepEqual(digestGroups(satirlar.slice(0, 3), kasalar), [
    { branchIds: [], emails: ["firma@ornek.com", "acik@ornek.com"] },
    { branchIds: ["tuzla"], emails: ["tuzla@ornek.com"] },
  ]);
  assert.deepEqual(digestGroups(satirlar, kasalar, { yabanciKasaVar: true }), [
    { branchIds: [], emails: ["firma@ornek.com"] },
    { branchIds: [], emails: ["acik@ornek.com"], ana: true },
    { branchIds: ["tuzla"], emails: ["tuzla@ornek.com"] },
  ]);
  // Yalnız Türk lirası grubu varken de işletme geneli kalemin yeri var: şube gruplarına yayılmaz
  const yalnizAna = digestGroups(satirlar.slice(1), kasalar, { yabanciKasaVar: true });
  assert.equal(hasFirmDigestGroup(yalnizAna), true);
  assert.equal(digestItemInGroup(null, yalnizAna[0].branchIds), true);
  assert.equal(digestItemInGroup(null, ["tuzla"], hasFirmDigestGroup(yalnizAna)), false);
  // İşletme geneli onun olmayan sınırlı yönetici aynı şubenin öbür alıcılarından ayrı grupta
  const ikili = [{ email: "a@ornek.com", branchIds: ["tuzla"] }, { email: "b@ornek.com", branchIds: ["tuzla"] }];
  assert.deepEqual(digestGroups(ikili, kasalar, { yalnizSube: (e) => e.startsWith("b@") }), [
    { branchIds: ["tuzla"], emails: ["a@ornek.com"] },
    { branchIds: ["tuzla"], emails: ["b@ornek.com"], yalnizSube: true },
  ]);
  // İşletme geneli onun olmayan yöneticinin yazdığı adres (branchOnly) ve hesabı: bütün kasalar seçili olsa da kendi şubelerinin
  // grubunda, yabancı kasa varken de yokken de
  const hepsi = [{ email: "a@ornek.com", branchIds: ["tuzla", "marina"] }, { email: "b@ornek.com", branchIds: ["tuzla", "marina"], branchOnly: true }, { email: "c@ornek.com", branchIds: ["tuzla", "marina"] }];
  for (const yabanciKasaVar of [true, false])
    assert.deepEqual(digestGroups(hepsi, kasalar, { yabanciKasaVar, yalnizSube: (e) => e.startsWith("c@") }), [
      { branchIds: [], emails: ["a@ornek.com"], ...(yabanciKasaVar ? { ana: true } : {}) },
      { branchIds: ["tuzla", "marina"], emails: ["b@ornek.com", "c@ornek.com"], yalnizSube: true },
    ]);
});

test("U15 sınırlı yöneticinin adresi: firmaya giden e-posta hiç; şubeninki yalnız onunsa", () => {
  const hesap = (kapsam: KapsamKisisi | null, active = true) => ({ role: "admin" as const, active, kapsam });
  assert.equal(aliciRetNedeni(hesap(N), "firma"), "kapsamli");
  assert.equal(aliciRetNedeni(hesap(N), { subeler: ["tuzla", "marina"] }), null);
  assert.equal(aliciRetNedeni(hesap(IKI), { subeler: ["tuzla", "marina"] }), null, "işletme geneli onun değil: e-postası o bölümler olmadan");
  assert.equal(aliciRetNedeni(hesap(IKI), { subeler: ["tuzla"] }), null);
  assert.equal(aliciRetNedeni(hesap(IKI), { subeler: ["tuzla", "nairobi"] }), "kapsamli");
  assert.equal(aliciRetNedeni(hesap(L), { subeler: ["tuzla"] }), "kapsamli");
  assert.equal(aliciRetNedeni(hesap(L), { subeler: [] }), "kapsamli", "boş liste hiçbir şube demek");
  // Öbür hesaplar bugünkü gibi
  assert.equal(aliciRetNedeni(hesap(null), "firma"), null);
  assert.equal(aliciRetNedeni(hesap(N, false), { subeler: ["tuzla"] }), "inactive");
  assert.equal(aliciRetNedeni({ role: "staff", active: true }, { subeler: ["tuzla"] }), "staff");
  assert.equal(aliciRetNedeni(undefined, "firma"), null, "hesabı olmayan adres");
  // Metinler: yalnız sınırlı yönetici varken değişir
  const d = [{ email: "x@ornek.com", reason: "kapsamli" as const }];
  assert.equal(droppedLogSuffix(d), " · 1 adres atlandı (personel, müdür, pasif ya da şubelerle sınırlı hesap)");
  assert.equal(allDroppedSentence("Alıcıların", d), "Alıcıların hiçbiri bu e-postayı alamıyor: x@ornek.com (şubelerle sınırlı yönetici).");
  assert.match(recipientRefusal("digest", d[0]), /yalnız kendi şubelerinin e-postası gider/);
  assert.match(blockedBell("digest", d).body, /seçili şubelerin hepsi onun değil/);
});

test("bellekte seçilen kitleler: sınırlı yönetici yalnız kendi şubesinin olayında; öbürleri bugünkü gibi", () => {
  const u = (id: number, role: "admin" | "manager" | "staff", branchId: string | null, subeKapsami: string[] | null = null) => ({ id, role, branchId, subeKapsami });
  const kisiler = [u(1, "admin", null), u(2, "admin", null, ["tuzla", "marina"]), u(3, "admin", null, ["nairobi"]), u(4, "staff", "tuzla"), u(5, "staff", "nairobi"), u(6, "staff", null)];
  assert.deepEqual(karaokeAudience(kisiler, "tuzla").map((x) => x.id), [1, 2, 4, 6]);
  assert.deepEqual(karaokeAudience(kisiler, "nairobi").map((x) => x.id), [1, 3, 5, 6]);
  assert.deepEqual(karaokeAudience(kisiler, null), []);
  const subeler = [
    { id: "tuzla", kind: "fiziksel" as const, active: true, features: ["siparis"] },
    { id: "nairobi", kind: "fiziksel" as const, active: true, features: [] },
  ] as unknown as Parameters<typeof featureAudience>[1];
  assert.deepEqual(featureAudience(kisiler, subeler, "siparis").map((x) => x.id), [1, 2, 4, 6]);
  assert.equal(kitleYoneticisi({ subeKapsami: null }, []), true);
  assert.equal(kitleYoneticisi({ subeKapsami: [] }, ["tuzla"]), false);
});

test("Ayarlar: sayfa açık, asistan görüşmeleri kapalı; sistem bölümünün adresi hiç, işletme geneli bölümünki yalnız onunsa", () => {
  assert.equal(canOpenFor(L, "/panel/ayarlar"), true);
  for (const k of [N, L]) {
    assert.equal(canOpenFor(k, "/panel/ayarlar/asistan-gorusmeleri"), false);
    assert.equal(canOpenFor(k, "/panel/ayarlar/asistan-gorusmeleri/7"), false);
    for (const b of AYARLAR_KAPALI_BOLUMLER) assert.equal(acikAdres(k, `/panel/ayarlar#${b}`), null, b);
    assert.equal(acikAdres(k, "/panel/ayarlar?sube=tuzla#gecmis"), "/panel/ayarlar?sube=tuzla#gecmis");
  }
  for (const b of AYARLAR_ISLETME_BOLUMLERI) {
    assert.equal(acikAdres(N, `/panel/ayarlar#${b}`), `/panel/ayarlar#${b}`);
    assert.equal(acikAdres(L, `/panel/ayarlar#${b}`), null, b);
    assert.equal(acikAdres(G, `/panel/ayarlar#${b}`), `/panel/ayarlar#${b}`);
  }
  for (const b of AYARLAR_KAPALI_BOLUMLER) assert.equal(acikAdres(G, `/panel/ayarlar#${b}`), `/panel/ayarlar#${b}`);
});
