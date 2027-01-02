// Mağaza stok belgesinin kasa uçları (KP-46b; sözleşme docs/MAGAZA-STOK-SOZLESME.md, not docs/MAGAZA-STOK.md › Kasa uçları),
// veritabanısız:
// - saf kurallar (src/lib/perakende/stok-kasa.ts): bağlantı sorusundaki `stok`'un çözümü, işaret, kasanın stok desteği ve
//   uyarısı, sayfa imleci, gövdelerin ilk sorunlu alanı (v, sube, bilinmeyen alan, dizi sınırı 413, başka şube), kasanın okutma
//   gönderiminin çevrilmesi;
// - denemenin devri: yalnız kendi seviyesi, gövdesi, ürün başına düzeltme anı, ortak örnek; göç 0157 yalnız ekleme;
// - sekiz imzalı uç sözleşmedeki yollarda; yol işleyicileri (bağlantı, imzalı arayan ve veri katmanı sahte): önce bağlantı,
//   gövde sınırı okumadan önce 413, şube imzadan, yanıt önbelleksiz, hata günlüğü parametresiz; bağlantı ucu `stok`'u
//   şubenin satırından karar vererek ve en sonda ekler (kaynak); hammadde uçlarının 409 `perakende_sube`'si ve sırası
//   tests/stok-kasa-db.test.ts'te;
// - göç 0131 yalnız ekleme; tasarım notu ve sözleşme asistanın bilgi tabanında yok; yeni zamanlayıcı ya da itme yok.
// Çalıştırma: npx tsx --test tests/stok-kasa.test.ts

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import { EXCLUDED_DOCS } from "../src/lib/assistant/knowledge-build";
import { KNOWLEDGE } from "../src/lib/assistant/knowledge-data";
import { TABLE_RULES } from "../src/lib/backup/format";
import {
  arsivBelgeleriCoz,
  baglantiStokAlani,
  DEPO_SEVIYESI,
  DEVIR_SEVIYESI,
  devirSeviyesinde,
  kasaDevirli,
  duzeltmeleriIsle,
  GECIS_BELGE_EN_COK,
  GECIS_DUZELTME_EN_COK,
  GOVDE_EN_COK,
  govdeCoz,
  gunlukHatasi,
  imlecCoz,
  imlecYaz,
  kasaGonderimi,
  kasaStokDurumu,
  kasaStokUyarisi,
  NUMUNE_SEVIYESI,
  numuneSeviyede,
  ORTAK_KOD_SEVIYESI,
  seviyeGecerli,
  siraKarsilastir,
  sorguSeviyesi,
  STOK_SOZLESME_SEVIYESI,
  stokSeviyesiCoz,
  type OlaylarGovdesi,
} from "../src/lib/perakende/stok-kasa";
import { DEPO_AD_EN_COK } from "../src/lib/perakende/ic-depo";
import { BELGE_TURLERI, CIKIS_NEDENLERI, UYGULANMAMA_NEDENLERI } from "../src/lib/perakende/stok-belgesi";
import { FIS_METINLERI } from "../src/lib/perakende/mal-kabul-metin";
import { ONAY_METINLERI } from "../src/lib/perakende/sayim-onay-metin";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "../src/lib/karaoke/signature";

const read = (p: string) => readFileSync(p, "utf8");
const require = createRequire(import.meta.url);

// ---------------------------------------------------------------- Bağlantı sorusu ve kasanın desteği

test("bağlantı sorusundaki stok: 0 ya da seviye; yoksa ya da bozuksa null (eski kasa)", () => {
  assert.equal(stokSeviyesiCoz("1"), 1);
  assert.equal(stokSeviyesiCoz("0"), 0);
  assert.equal(stokSeviyesiCoz("12"), 12);
  for (const x of [null, undefined, "", "01", "-1", "1.0", "abc", "1 ", "9999"]) assert.equal(stokSeviyesiCoz(x), null, String(x));
});

test("işaret: şubenin en büyük sürümü, belge yokken \"0\"; panelin duyurusu 5 (`ortak_kod`; geri alınınca 4), devir 4'te, depolar 3'te, numune 2'de kalır", () => {
  // Duyuruyu geri almak yalnız o satırdır (docs/MAGAZA-STOK.md › Seviye duyurusunu geri almak): testler seviyeyi sabitten alır
  assert.ok([3, 4, 5].includes(STOK_SOZLESME_SEVIYESI), `duyuru ${STOK_SOZLESME_SEVIYESI}`);
  assert.equal(ORTAK_KOD_SEVIYESI, 5);
  assert.equal(DEVIR_SEVIYESI, 4);
  assert.equal(DEPO_SEVIYESI, 3);
  assert.equal(NUMUNE_SEVIYESI, 2);
  assert.deepEqual(baglantiStokAlani(null), { isaret: "0", v: STOK_SOZLESME_SEVIYESI });
  assert.deepEqual(baglantiStokAlani(0), { isaret: "0", v: STOK_SOZLESME_SEVIYESI });
  assert.deepEqual(baglantiStokAlani(37), { isaret: "37", v: STOK_SOZLESME_SEVIYESI });
  assert.match(baglantiStokAlani(2_147_483_647).isaret, /^[0-9A-Za-z_-]{1,32}$/);
});

test("kasanın stok desteği: soru yok bilinmiyor, stok yok desteklemiyor, 0 kapalı, seviye destekliyor; uyarı metinleri sözleşmedeki", () => {
  assert.equal(kasaStokDurumu(null), "bilinmiyor");
  assert.equal(kasaStokDurumu({ seviye: null }), "desteklemiyor");
  assert.equal(kasaStokDurumu({ seviye: 0 }), "kapali");
  assert.equal(kasaStokDurumu({ seviye: 1 }), "destekliyor");
  assert.equal(kasaStokDurumu({ seviye: 2 }), "destekliyor");
  assert.equal(kasaStokUyarisi("destekliyor"), null);
  const sozlesme = read("docs/MAGAZA-STOK-SOZLESME.md").replace(/\s+/g, " ");
  for (const d of ["desteklemiyor", "kapali"] as const) assert.ok(sozlesme.includes(kasaStokUyarisi(d)!), d);
  assert.match(kasaStokUyarisi("bilinmiyor")!, /^Kasa panele henüz bağlanmadı/);
});

// ---------------------------------------------------------------- Liste

test("sayfa imleci: mal kabul ve çıkış önce (onay anına göre), sonra sayım; imleç gidip gelir, bozuğu null", () => {
  const a = { grup: 0 as const, an: 1_700_000_000_000, id: 9 };
  const b = { grup: 0 as const, an: 1_700_000_000_001, id: 3 };
  const c = { grup: 1 as const, an: 0, id: 1 };
  assert.deepEqual([c, b, a].sort(siraKarsilastir), [a, b, c]);
  assert.deepEqual(imlecCoz(imlecYaz(b)), b);
  assert.ok(imlecYaz({ grup: 0, an: 999_999_999_999_999, id: 2_147_483_647 }).length <= 64);
  for (const x of ["", "2.0.1", "0.1", "0.1.0", "x.1.1", "0.1.99999999999", "0.-1.1"]) assert.equal(imlecCoz(x), null, x);
  assert.equal(sorguSeviyesi("1"), 1);
  assert.equal(sorguSeviyesi("2"), 2);
  assert.equal(sorguSeviyesi("3"), 3);
  assert.equal(sorguSeviyesi("4"), 4);
  assert.equal(sorguSeviyesi("5"), 5);
  for (const x of [null, "0", "6", "1.0", "a"]) assert.equal(sorguSeviyesi(x), null, String(x));
  for (const v of [1, 2, 3, 4, 5]) assert.equal(seviyeGecerli(v), true, String(v));
  for (const v of [0, 6, 2.5, "3", null]) assert.equal(seviyeGecerli(v), false, String(v));
});

test("numune (S-14): yalnız seviyesi 2 ve üstü olan kasaya; seviye bilinmiyor, 0 ya da 1 ise hayır", () => {
  for (const v of [2, 3, 12]) assert.equal(numuneSeviyede(v), true, String(v));
  for (const v of [null, undefined, 0, 1]) assert.equal(numuneSeviyede(v), false, String(v));
  // Sözleşmenin kopyası koddakiyle aynı: neden listesi ve en yüksek seviye (kasadaki §4l ile bayt bayt aynı tutulur)
  const sozlesme = read("docs/MAGAZA-STOK-SOZLESME.md");
  const satir = sozlesme.split("\n").find((x) => x.startsWith("| `neden` |"));
  assert.ok(satir, "neden satırı");
  assert.deepEqual([...satir.split("|")[2].matchAll(/`([a-z_]+)`/g)].map((m) => m[1]), [...CIKIS_NEDENLERI]);
  // Metnin seviyesi uçların kabul ettiği en yüksek seviyedir; duyuru indirilince metin de uçlar da değişmez
  const enYuksek = Math.max(STOK_SOZLESME_SEVIYESI, ORTAK_KOD_SEVIYESI);
  assert.deepEqual([seviyeGecerli(enYuksek), seviyeGecerli(enYuksek + 1)], [true, false]);
  assert.match(sozlesme, new RegExp(`Sözleşme seviyesi bugün ${enYuksek}'tir`));
  assert.match(sozlesme, new RegExp(`\\*\\*Seviye ${NUMUNE_SEVIYESI}: çıkış nedeni \`numune\`\\*\\*`));
  assert.match(sozlesme, new RegExp(`\\*\\*Seviye ${DEPO_SEVIYESI}: depolar ve depo transferi\\.\\*\\*`));
  // Gövdedeki `v`'nin aralığı da o seviyeye kadar (kasadaki §4l ile aynı yazım)
  assert.ok(
    sozlesme.includes(`\`v\` (konuşulan sözleşme seviyesi: 1 … ${enYuksek})`),
    "gövde seviyesi aralığı",
  );
});

test("ortak_kod (seviye 5): kasanın uygulamadığı satırın nedeni; `uygulandi` ve `gecis` kabul eder, iki ekranın metni ve sözleşme söyler", () => {
  assert.deepEqual([...UYGULANMAMA_NEDENLERI], ["urun_yok", "hizmet", "ortak_kod"]);
  const uygulanmayan = [[11, "ortak_kod"], [12, "ortak_kod"]];
  const u = govdeCoz("uygulandi", JSON.stringify({ ...ortak, v: ORTAK_KOD_SEVIYESI, an: "2026-12-29T09:00:00.000Z", uygulanan: [], uygulanmayan }), "nairobi");
  assert.ok(u.ok);
  assert.deepEqual(u.data.uygulanmayan, uygulanmayan);
  assert.deepEqual(govdeCoz("uygulandi", JSON.stringify({ ...ortak, v: ORTAK_KOD_SEVIYESI, an: "2026-12-29T09:00:00.000Z", uygulanan: [], uygulanmayan: [[11, "baska"]] }), "nairobi"), { ok: false, hata: "invalid", field: "uygulanmayan" });
  // Devrin gövdesi kendi seviyesinde (4) kalır; ulaşmamış `uygulandi`'nın satırları nedenleriyle gelir
  const g = { v: DEVIR_SEVIYESI, sube: "nairobi", kasa: ortak.kasa, anahtar: "gecis-0005", an: "2026-12-29T09:00:00.000Z", neden: "deneme_bitti", belgeler: [[5, "2026-12-29T08:00:00.000Z", uygulanmayan]], duzeltmeler: [] };
  assert.ok(govdeCoz("gecis", JSON.stringify(g), "nairobi").ok);
  for (const dil of ["tr", "en"] as const)
    for (const neden of UYGULANMAMA_NEDENLERI) {
      assert.ok(ONAY_METINLERI[dil].isaret.uygulanmadi[neden], `sayım ${dil} ${neden}`);
      assert.ok(FIS_METINLERI[dil].uygulanmadi[neden], `belge ${dil} ${neden}`);
    }
  const sozlesme = read("docs/MAGAZA-STOK-SOZLESME.md");
  assert.match(sozlesme, new RegExp(`\\*\\*Seviye ${ORTAK_KOD_SEVIYESI}: uygulanmama nedeni \`ortak_kod\`\\.\\*\\*`));
});

test("açık belgeler (KP-55): sözleşmedeki türler panelin sakladığı adlarla, `yer` deponun ad sınırıyla; depo transferi yok", () => {
  const satir = read("docs/MAGAZA-STOK-SOZLESME.md").split("\n").find((x) => x.startsWith("| `acik` |"));
  assert.ok(satir, "acik satırı");
  assert.ok(satir.includes("`{ id, tur, kapsam, yer, acildi }`"), satir);
  for (const tur of BELGE_TURLERI) assert.equal(satir.includes(`\`${tur}\``), tur !== "transfer", tur);
  assert.ok(satir.includes(`en çok ${DEPO_AD_EN_COK} karakter`), satir);
});

// ---------------------------------------------------------------- Gövdeler

const ortak = { v: 1, sube: "nairobi", kasa: "KASA-nairobi-01", anahtar: "kayit-0001", belge: 5, surum: 7, egitim: false };

test("gövde: JSON değil, v, sube ve başka şube sırasıyla; bilinmeyen alanın adı; dizi sınırı 413", () => {
  assert.deepEqual(govdeCoz("sonuc", "{", "nairobi"), { ok: false, hata: "invalid", field: "govde" });
  assert.deepEqual(govdeCoz("sonuc", "[]", "nairobi"), { ok: false, hata: "invalid", field: "govde" });
  assert.deepEqual(govdeCoz("sonuc", JSON.stringify({ ...ortak, v: 6 }), "nairobi"), { ok: false, hata: "invalid", field: "v" });
  assert.equal(govdeCoz("sonuc", JSON.stringify({ ...ortak, v: 2, satirlar: [], sayilmayanlar: [] }), "nairobi").ok, true);
  for (const v of [3, 4]) assert.equal(govdeCoz("sonuc", JSON.stringify({ ...ortak, v, satirlar: [], sayilmayanlar: [] }), "nairobi").ok, true, String(v));
  assert.deepEqual(govdeCoz("sonuc", JSON.stringify({ ...ortak, v: "1" }), "nairobi"), { ok: false, hata: "invalid", field: "v" });
  const { sube: _s, ...subesiz } = ortak;
  void _s;
  assert.deepEqual(govdeCoz("sonuc", JSON.stringify(subesiz), "nairobi"), { ok: false, hata: "invalid", field: "sube" });
  assert.deepEqual(govdeCoz("sonuc", JSON.stringify({ ...ortak, sube: "marina" }), "nairobi"), { ok: false, hata: "wrong_branch", sube: "marina" });
  const sonuc = { ...ortak, satirlar: [[1, 3, -1, 0]], sayilmayanlar: [] };
  const ok = govdeCoz("sonuc", JSON.stringify(sonuc), "nairobi");
  assert.ok(ok.ok && ok.data.disarida === 0 && ok.data.kasadaYok.length === 0, "yokken varsayılanlar");
  assert.deepEqual(govdeCoz("sonuc", JSON.stringify({ ...sonuc, fazla: 1 }), "nairobi"), { ok: false, hata: "invalid", field: "fazla" });
  assert.deepEqual(govdeCoz("sonuc", JSON.stringify({ ...sonuc, satirlar: [[1, 3, -1, 2]] }), "nairobi"), { ok: false, hata: "invalid", field: "satirlar" });
  assert.deepEqual(govdeCoz("sonuc", JSON.stringify({ ...sonuc, egitim: undefined }), "nairobi"), { ok: false, hata: "invalid", field: "egitim" }, "eğitimin varsayılanı yok");
  const cok = Array.from({ length: 12_001 }, (_, i) => [i + 1, 0, 0, 0]);
  assert.deepEqual(govdeCoz("sonuc", JSON.stringify({ ...sonuc, satirlar: cok }), "nairobi"), { ok: false, hata: "too_large" });
  for (const f of ["kasa", "anahtar", "belge", "surum"]) {
    assert.deepEqual(govdeCoz("sonuc", JSON.stringify({ ...sonuc, [f]: undefined }), "nairobi"), { ok: false, hata: "invalid", field: f }, f);
  }
  assert.deepEqual(govdeCoz("sonuc", JSON.stringify({ ...sonuc, kasa: "kısa" }), "nairobi"), { ok: false, hata: "invalid", field: "kasa" });
  assert.deepEqual(govdeCoz("sonuc", JSON.stringify({ ...sonuc, anahtar: "a b c d e f g h" }), "nairobi"), { ok: false, hata: "invalid", field: "anahtar" });
});

test("gövde: durum, uygulandı, özet ve olaylar sözleşmedeki alanlarla", () => {
  assert.ok(govdeCoz("durum", JSON.stringify({ ...ortak, durum: "bekliyor", neden: "urun_yok", sayi: 2 }), "nairobi").ok);
  assert.deepEqual(govdeCoz("durum", JSON.stringify({ ...ortak, durum: "bekliyor", neden: "bilinmeyen" }), "nairobi"), { ok: false, hata: "invalid", field: "neden" });
  assert.deepEqual(govdeCoz("durum", JSON.stringify({ ...ortak, durum: "tamam", neden: "seviye" }), "nairobi"), { ok: false, hata: "invalid", field: "durum" });
  const u = govdeCoz("uygulandi", JSON.stringify({ ...ortak, an: "2026-12-11T09:00:00.000Z", uygulanan: [[1, 4]] }), "nairobi");
  assert.ok(u.ok && u.data.an instanceof Date && u.data.uygulanmayan.length === 0 && u.data.bakiyeler.length === 0);
  assert.deepEqual(govdeCoz("uygulandi", JSON.stringify({ ...ortak, an: "dün", uygulanan: [] }), "nairobi"), { ok: false, hata: "invalid", field: "an" });
  const { belge: _b, surum: _su, ...ozetOrtak } = ortak;
  void _b;
  void _su;
  const oz = govdeCoz("ozet", JSON.stringify({ ...ozetOrtak, an: "2026-12-11T09:00:00Z", neden: "gun_sonu", gun: "2026-12-10", bakiyeler: [[1, 2.5], [2, -3]] }), "nairobi");
  assert.ok(oz.ok && oz.data.bakiyeler.length === 2 && oz.data.disarida === 0);
  assert.deepEqual(govdeCoz("ozet", JSON.stringify({ ...ozetOrtak, an: "2026-12-11T09:00:00Z", neden: "gun_sonu", bakiyeler: [], belge: 3 }), "nairobi"), { ok: false, hata: "invalid", field: "belge" });
  assert.deepEqual(govdeCoz("ozet", JSON.stringify({ ...ozetOrtak, an: "2026-12-11T09:00:00Z", neden: "gun_sonu" }), "nairobi"), { ok: false, hata: "invalid", field: "bakiyeler" });
  const olay = { id: "00000000-0000-4000-8000-000000000001", barkod: "8680000000013", adet: 1, zaman: "2026-12-11T08:59:00Z", kisi: "Wanjiru" };
  const ol = { v: 1, sube: "nairobi", kasa: ortak.kasa, belge: 5, gonderim: "2026-12-11T09:00:00Z", olaylar: [olay] };
  assert.ok(govdeCoz("olaylar", JSON.stringify(ol), "nairobi").ok);
  assert.deepEqual(govdeCoz("olaylar", JSON.stringify({ ...ol, anahtar: "kayit-0001" }), "nairobi"), { ok: false, hata: "invalid", field: "anahtar" }, "olaylarda anahtar yok");
  assert.deepEqual(govdeCoz("olaylar", JSON.stringify({ ...ol, olaylar: [{ ...olay, barkod: null }] }), "nairobi"), { ok: false, hata: "invalid", field: "olaylar" });
  assert.deepEqual(govdeCoz("olaylar", JSON.stringify({ ...ol, olaylar: Array.from({ length: 201 }, () => olay) }), "nairobi"), { ok: false, hata: "too_large" });
  assert.deepEqual(GOVDE_EN_COK, { sonuc: 1_048_576, durum: 4096, uygulandi: 1_048_576, ozet: 1_048_576, olaylar: 65_536, gecis: 1_048_576 });
});

test("denemenin devri: `gecis` yalnız 4. seviyeyle, öbür uçlar 1'den 5'e kadar; sıkı gövde, sınırlar ve gün silmede boş belge", () => {
  assert.equal(DEVIR_SEVIYESI, 4);
  const g = { v: 4, sube: "nairobi", kasa: ortak.kasa, anahtar: "gecis-0001", an: "2026-12-24T09:00:00.000Z", neden: "deneme_bitti", belgeler: [[5, "2026-12-20T09:00:00Z", [[1, "urun_yok"]]]], duzeltmeler: [[5, 1, 3, -1]] };
  const coz = (ek: Record<string, unknown>) => govdeCoz("gecis", JSON.stringify({ ...g, ...ek }), "nairobi");
  const hata = (ek: Record<string, unknown>, field: string) => assert.deepEqual(coz(ek), { ok: false, hata: "invalid", field }, JSON.stringify(ek).slice(0, 80));
  const ok = coz({});
  assert.ok(ok.ok && ok.data.belgeler[0][1] instanceof Date);
  for (const v of [1, 2, 3, 5, "4", null]) hata({ v }, "v");
  for (const tur of ["sonuc", "durum", "uygulandi", "ozet", "olaylar"] as const) assert.deepEqual(govdeCoz(tur, JSON.stringify({ ...ortak, v: 6 }), "nairobi"), { ok: false, hata: "invalid", field: "v" }, tur);
  // Devir, kasanın bildirdiği ve panelin duyurduğu seviyenin küçüğüyle: seviye geri alınınca seviye 4 kasasında da kapanır
  assert.deepEqual([null, undefined, 0, 1, 2, 3, 4, 5].map((v) => devirSeviyesinde(v, 4)), [false, false, false, false, false, false, true, true]);
  assert.equal(devirSeviyesinde(4, 3), false);
  assert.equal(devirSeviyesinde(4), STOK_SOZLESME_SEVIYESI >= 4, "varsayılan, panelin duyurduğu seviye");
  // Kasanın kendi seviyesi: panelin duyurusu 3'e inse de aynı
  assert.deepEqual([null, undefined, 0, 3, 4, 5].map((v) => kasaDevirli(v)), [false, false, false, false, true, true]);
  hata({ neden: "gun_silindi" }, "belgeler");
  assert.ok(coz({ neden: "gun_silindi", belgeler: [] }).ok);
  assert.ok(coz({ neden: "geri_yukle" }).ok);
  hata({ neden: "baska" }, "neden");
  hata({ egitim: false }, "egitim");
  hata({ belgeler: undefined }, "belgeler");
  hata({ duzeltmeler: undefined }, "duzeltmeler");
  hata({ belgeler: [[5, "2026-12-20T09:00:00Z"]] }, "belgeler");
  hata({ belgeler: [[5, "2026-12-20T09:00:00Z", [[1, "baska"]]]] }, "belgeler");
  hata({ belgeler: [[5, "dün", []]] }, "belgeler");
  hata({ duzeltmeler: [[5, 1, 1.5, 0]] }, "duzeltmeler");
  hata({ duzeltmeler: [[5, 1, 3_000_000_000, 0]] }, "duzeltmeler");
  hata({ duzeltmeler: [[0, 1, 1, 0]] }, "duzeltmeler");
  const cok = (n: number, x: unknown) => Array.from({ length: n }, () => x);
  assert.ok(coz({ belgeler: cok(GECIS_BELGE_EN_COK, [5, g.an, []]), duzeltmeler: cok(GECIS_DUZELTME_EN_COK, [5, 1, 1, 1]) }).ok);
  assert.deepEqual(coz({ belgeler: cok(GECIS_BELGE_EN_COK + 1, [5, g.an, []]) }), { ok: false, hata: "too_large" });
  assert.deepEqual(coz({ duzeltmeler: cok(GECIS_DUZELTME_EN_COK + 1, [5, 1, 1, 1]) }), { ok: false, hata: "too_large" });
  assert.deepEqual(govdeCoz("gecis", JSON.stringify({ ...g, sube: "marina" }), "nairobi"), { ok: false, hata: "wrong_branch", sube: "marina" });
});

test("denemenin devri: ürünü yalnız anı daha yeni mesajın düzeltmesi korur; `belge` sorgusu en çok 100 kimlik", () => {
  assert.deepEqual(duzeltmeleriIsle(undefined, 10, [2, 1]), { yazilacak: [2, 1], duzeltilen: [[10, [1, 2]]] });
  assert.deepEqual(duzeltmeleriIsle([[10, [1, 2]]], 10, [1, 3]), { yazilacak: [1, 3], duzeltilen: [[10, [1, 2, 3]]] }, "aynı an yazılır");
  assert.deepEqual(duzeltmeleriIsle([[10, [1, 2]]], 9, [1, 3]), { yazilacak: [3], duzeltilen: [[9, [3]], [10, [1, 2]]] });
  assert.deepEqual(duzeltmeleriIsle([[9, [3]], [10, [1, 2]]], 11, [1, 3]), { yazilacak: [1, 3], duzeltilen: [[10, [2]], [11, [1, 3]]] });
  assert.deepEqual(duzeltmeleriIsle(undefined, 10, []), { yazilacak: [], duzeltilen: [] });
  assert.deepEqual(arsivBelgeleriCoz("7,3,7"), [7, 3]);
  for (const x of ["", ",", "1,", "0", "-1", "1.5", "a", "2147483648", " 1"]) assert.equal(arsivBelgeleriCoz(x), null, x);
  const yuz = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(arsivBelgeleriCoz(yuz.join(","))?.length, 100);
  assert.equal(arsivBelgeleriCoz([...yuz, 101].join(",")), null);
});

test("denemenin devri: ortak örnekteki `gecis` panelin şemasından geçer, sözleşme sınırları ve nedenleri koddakiyle aynı", () => {
  const ornek = JSON.parse(read("tests/fixtures/stok-belgesi-panel.json")) as { liste: { v: number }; uygulananlar: { v: number; sube: string; belgeler: { id: number }[] }; gecis: { sube: string; belgeler: [number][] } };
  assert.equal(ornek.liste.v, 1);
  assert.equal(ornek.uygulananlar.v, DEVIR_SEVIYESI);
  assert.ok(govdeCoz("gecis", JSON.stringify(ornek.gecis), ornek.gecis.sube).ok);
  assert.deepEqual(ornek.gecis.belgeler.map(([id]) => id), ornek.uygulananlar.belgeler.map((b) => b.id));
  const sozlesme = read("docs/MAGAZA-STOK-SOZLESME.md");
  const devir = sozlesme.slice(sozlesme.indexOf("### Denemenin devri"), sozlesme.indexOf("### Sürüm uyumu"));
  for (const x of ["`deneme_bitti`", "`gun_silindi`", "`geri_yukle`", "`baskaKasa`", "500 belge", "20.000 düzeltme", "100 kimlik", "200 belge"]) assert.ok(devir.includes(x), x);
});

test("göç 0157 yalnız ekleme: stok belgesine boş olabilen tek sütun", () => {
  assert.equal(read("drizzle/0157_deneme_devri.sql").trim(), 'ALTER TABLE "magaza_stok_belgeleri" ADD COLUMN "gercek_oldu_at" timestamp with time zone;');
});

test("seviye 3: uygulandı ve özette depoBakiyeleri, durumda depo_yok; seviye 3'ün altındaki gövdede depoBakiyeleri 400", () => {
  const an = "2026-12-21T10:00:03.000Z";
  const uyg = { ...ortak, v: 3, an, uygulanan: [[5501, 6], [5502, 2]], uygulanmayan: [], bakiyeler: [[5501, 41], [5502, 9]] };
  // Sözleşmenin örneği (4.5): transfer depo 1 → Mağaza
  const u = govdeCoz("uygulandi", JSON.stringify({ ...uyg, depoBakiyeleri: [[1, 5501, 18], [1, 5502, 0]] }), "nairobi");
  assert.ok(u.ok, JSON.stringify(u));
  assert.deepEqual(u.ok && u.data.depoBakiyeleri, [[1, 5501, 18], [1, 5502, 0]]);
  // Yokken boş: özetin depo dağılımı değişmez
  const bos = govdeCoz("uygulandi", JSON.stringify(uyg), "nairobi");
  assert.ok(bos.ok && Array.isArray(bos.data.depoBakiyeleri) && bos.data.depoBakiyeleri.length === 0, "yokken boş dizi");
  // Seviye 3'ün altında yeni alan bilinmeyen alandır
  for (const v of [1, 2]) {
    assert.deepEqual(govdeCoz("uygulandi", JSON.stringify({ ...uyg, v, depoBakiyeleri: [] }), "nairobi"), { ok: false, hata: "invalid", field: "depoBakiyeleri" }, String(v));
    assert.ok(govdeCoz("uygulandi", JSON.stringify({ ...uyg, v }), "nairobi").ok, `v=${v} alansız kabul`);
  }
  // Biçim: üçlü, kimlikler pozitif tam, miktar sonlu; sınır 24.000 (413)
  for (const bozuk of [[[0, 5501, 1]], [[1, 5501]], [[1, 1.5, 2]], [[1, 5501, "3"]], [[-1, 5501, 3]], "x"]) {
    assert.deepEqual(govdeCoz("uygulandi", JSON.stringify({ ...uyg, depoBakiyeleri: bozuk }), "nairobi"), { ok: false, hata: "invalid", field: "depoBakiyeleri" }, JSON.stringify(bozuk));
  }
  assert.ok(govdeCoz("uygulandi", JSON.stringify({ ...uyg, depoBakiyeleri: [[1, 5501, -2.5]] }), "nairobi").ok, "eksi ve kesirli miktar sonlu sayıdır");
  const yirmiDortBin = Array.from({ length: 24_000 }, (_, i) => [1 + (i % 50), i + 1, 1]);
  assert.ok(govdeCoz("uygulandi", JSON.stringify({ ...uyg, depoBakiyeleri: yirmiDortBin }), "nairobi").ok, "24.000 kabul");
  assert.deepEqual(govdeCoz("uygulandi", JSON.stringify({ ...uyg, depoBakiyeleri: [...yirmiDortBin, [1, 99_999, 1]] }), "nairobi"), { ok: false, hata: "too_large" });

  const { belge: _b, surum: _su, ...ozetOrtak } = ortak;
  void _b;
  void _su;
  const oz = { ...ozetOrtak, v: 3, an: "2026-12-21T10:00:04.000Z", neden: "belge", bakiyeler: [[5501, 41], [5502, 9], [5503, 0]], disarida: 0 };
  const o = govdeCoz("ozet", JSON.stringify({ ...oz, depoBakiyeleri: [[1, 5501, 18]] }), "nairobi");
  assert.ok(o.ok, JSON.stringify(o));
  assert.deepEqual(o.ok && o.data.depoBakiyeleri, [[1, 5501, 18]]);
  // Yokken: alan yok (panel dağılımı "bilinmiyor" yazar), 400 değil
  const yok = govdeCoz("ozet", JSON.stringify(oz), "nairobi");
  assert.ok(yok.ok && yok.data.depoBakiyeleri === undefined, "özette yokken tanımsız");
  assert.deepEqual(govdeCoz("ozet", JSON.stringify({ ...oz, v: 2, depoBakiyeleri: [] }), "nairobi"), { ok: false, hata: "invalid", field: "depoBakiyeleri" });
  const yuzBin = Array.from({ length: 100_000 }, (_, i) => [1, i + 1, 1]);
  assert.ok(govdeCoz("ozet", JSON.stringify({ ...oz, depoBakiyeleri: yuzBin }), "nairobi").ok, "100.000 kabul");
  assert.deepEqual(govdeCoz("ozet", JSON.stringify({ ...oz, depoBakiyeleri: [...yuzBin, [2, 1, 1]] }), "nairobi"), { ok: false, hata: "too_large" });

  // Sözleşmenin `durum` örneği
  const d = govdeCoz("durum", JSON.stringify({ ...ortak, v: 3, belge: 904, surum: 415, durum: "bekliyor", neden: "depo_yok", sayi: 1 }), "nairobi");
  assert.ok(d.ok && d.data.neden === "depo_yok" && d.data.sayi === 1, JSON.stringify(d));
});

test("kasanın okutma gönderimi: cihaz kasa:<kimlik>, kişi olayın adı (yoksa Kasa); okutma şemasına uymazsa null", () => {
  const g = (olaylar: OlaylarGovdesi["olaylar"]): OlaylarGovdesi => ({ v: 1, sube: "nairobi", kasa: "KASA-nairobi-01", belge: 5, gonderim: "2026-12-11T09:00:00Z", olaylar });
  const o = { id: "00000000-0000-4000-8000-00000000000A", perakendeId: null, barkod: "8680000000013", adet: 2, geriAlinan: null, bolum: null, kisi: null, zaman: "2026-12-11T08:59:00Z" };
  const k = kasaGonderimi(g([o, { ...o, id: "00000000-0000-4000-8000-00000000000b", kisi: " Wanjiru " }]))!;
  assert.equal(k.gonderim.cihaz, "kasa:KASA-nairobi-01");
  assert.deepEqual([...k.kisiler], [["00000000-0000-4000-8000-00000000000a", "Kasa"], ["00000000-0000-4000-8000-00000000000b", "Wanjiru"]]);
  assert.equal(kasaGonderimi(g([{ ...o, id: "uuid-degil" }])), null);
  assert.equal(kasaGonderimi(g([{ ...o, adet: 0 }])), null);
  assert.equal(kasaGonderimi(g([{ ...o, adet: -1 }])), null, "eksi yalnız geri almada");
  assert.equal(kasaGonderimi(g([{ ...o, zaman: "dün" }])), null);
  // UTC'de 0000 yılına düşen an okutma şemasında da geçersiz (veritabanına gitmez)
  assert.equal(kasaGonderimi(g([{ ...o, zaman: "0001-01-01T00:00:00+01:00" }])), null);
  assert.equal(kasaGonderimi({ ...g([o]), gonderim: "0001-01-01T00:00:00+01:00" }), null);
});

test("kasanın kendi anları (özet, uygulandı) 2000–2100; cihaz saatiyle gelen olay anları 1–9999: dışındaki 400 ve alanı, 500 değil", () => {
  const { belge: _b, surum: _su, ...ozetOrtak } = ortak;
  void _b;
  void _su;
  const sifirYili = "0001-01-01T00:00:00+01:00";
  for (const an of [sifirYili, "1999-12-31T23:59:59Z", "2101-01-01T00:00:00Z"]) {
    assert.deepEqual(govdeCoz("ozet", JSON.stringify({ ...ozetOrtak, an, neden: "gun_sonu", bakiyeler: [] }), "nairobi"), { ok: false, hata: "invalid", field: "an" }, an);
    assert.deepEqual(govdeCoz("uygulandi", JSON.stringify({ ...ortak, an, uygulanan: [] }), "nairobi"), { ok: false, hata: "invalid", field: "an" }, an);
  }
  assert.ok(govdeCoz("ozet", JSON.stringify({ ...ozetOrtak, an: "2000-01-01T00:00:00Z", neden: "gun_sonu", bakiyeler: [] }), "nairobi").ok);

  // Olayın zamanı ve gönderimi cihazın saatidir: saati sıfırlanmış cihaz (1970, 1999) ya da ileri giden saat (2101)
  // reddedilmez, panel saatine çevrilir; yalnız saklanamayan an (UTC'de 0000 yılı) 400
  const olay = { id: "00000000-0000-4000-8000-000000000001", barkod: "8680000000013", adet: 1, zaman: "2026-12-11T08:59:00Z" };
  const ol = { v: 1, sube: "nairobi", kasa: ortak.kasa, belge: 5, gonderim: "2026-12-11T09:00:00Z", olaylar: [olay] };
  assert.deepEqual(govdeCoz("olaylar", JSON.stringify({ ...ol, olaylar: [{ ...olay, zaman: sifirYili }] }), "nairobi"), { ok: false, hata: "invalid", field: "olaylar" });
  assert.deepEqual(govdeCoz("olaylar", JSON.stringify({ ...ol, gonderim: sifirYili }), "nairobi"), { ok: false, hata: "invalid", field: "gonderim" });
  for (const an of ["1970-01-01T00:00:05Z", "1999-12-31T23:59:59Z", "2101-01-01T00:00:00Z"]) {
    assert.ok(govdeCoz("olaylar", JSON.stringify({ ...ol, olaylar: [{ ...olay, zaman: an }] }), "nairobi").ok, `zaman ${an}`);
    assert.ok(govdeCoz("olaylar", JSON.stringify({ ...ol, gonderim: an }), "nairobi").ok, `gonderim ${an}`);
  }
});

test("sonuçta sayılmayanların sınırı yok (12.000 belgenin satırlar ve sıfırla toplamı); satırlar 12.000", () => {
  const sayilmayanlar = Array.from({ length: 12_001 }, (_, i) => [i + 1, 1]);
  const r = govdeCoz("sonuc", JSON.stringify({ ...ortak, satirlar: [[1, 3, -1, 0]], sayilmayanlar }), "nairobi");
  assert.ok(r.ok && r.data.sayilmayanlar.length === 12_001, "12.001 sayılmayan kabul edilir");
});

test("günlüğe giden hata iletisi sorgu parametrelerini (kişi adı, barkod) taşımaz", () => {
  const sorgu = Object.assign(new Error('Failed query: insert into "magaza_stok_okutmalari" values ($1, $2)\nparams: 4e9cfc5f,Wanjiru Kamau'), {
    query: 'insert into "magaza_stok_okutmalari" values ($1, $2)',
    params: ["4e9cfc5f", "Wanjiru Kamau"],
    cause: Object.assign(new Error('new row for relation "magaza_stok_okutmalari" violates check constraint "x"'), { code: "23514" }),
  });
  const m = gunlukHatasi(sorgu);
  assert.doesNotMatch(m, /Wanjiru|4e9cfc5f|params/);
  assert.match(m, /violates check constraint/);
  assert.match(m, /Failed query: insert into "magaza_stok_okutmalari"/);
  assert.equal(gunlukHatasi("düz metin"), "düz metin");
});

// ---------------------------------------------------------------- Uçların kaynağı

const UCLAR = {
  "src/app/api/panel/pos/stok/belgeler/route.ts": "GET",
  "src/app/api/panel/pos/stok/isaret/route.ts": "GET",
  "src/app/api/panel/pos/stok/belge/sonuc/route.ts": "sonuc",
  "src/app/api/panel/pos/stok/belge/durum/route.ts": "durum",
  "src/app/api/panel/pos/stok/belge/uygulandi/route.ts": "uygulandi",
  "src/app/api/panel/pos/stok/ozet/route.ts": "ozet",
  "src/app/api/panel/pos/stok/belge/olaylar/route.ts": "olaylar",
  "src/app/api/panel/pos/stok/uygulananlar/route.ts": "GET",
  "src/app/api/panel/pos/stok/gecis/route.ts": "gecis",
} as const;

/** Yol işleyicilerinin çevresi: bağlantı, imzalı arayan ve veri katmanı sahte; çağrılar sırayla `cagri`ya */
const cagri: unknown[][] = [];
let veri: () => Promise<{ status: number; body: Record<string, unknown>; headers?: Record<string, string> }> = async () => ({ status: 200, body: {} });
let cevreKuruldu = false;
function ucCevresi() {
  if (cevreKuruldu) return;
  cevreKuruldu = true;
  const stub = (yol: string, exports: unknown) => {
    require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub(require.resolve("next/server"), { ...(require("next/server") as object), connection: async () => void cagri.push(["connection"]) });
  stub(require.resolve("../src/server/asilpos/ingest"), {
    posRequestCaller: async (_r: Request, body = "") => (cagri.push(["arayan", body]), { secret: "anahtar", branchId: "nairobi" }),
  });
  stub(require.resolve("../src/server/asilpos/stok-belgesi"), {
    receivePosStokBildirimi: (tur: string, girdi: unknown) => (cagri.push(["bildirim", tur, girdi]), veri()),
    servePosStokBelgeleri: (girdi: unknown) => (cagri.push(["belgeler", girdi]), veri()),
    servePosStokIsareti: (girdi: unknown) => (cagri.push(["isaret", girdi]), veri()),
    servePosUygulananlar: (girdi: unknown) => (cagri.push(["uygulananlar", girdi]), veri()),
  });
}

test("dokuz imzalı uç sözleşmedeki yollarda: önce bağlantı (önbelleksiz), gövde sınırı okumadan önce 413, şube imzadan, yanıt önbelleksiz, hata günlüğü parametresiz", async () => {
  ucCevresi();
  const sozlesme = read("docs/MAGAZA-STOK-SOZLESME.md");
  for (const [f, tur] of Object.entries(UCLAR)) {
    assert.ok(existsSync(f), f);
    const yol = f.replace(/^src\/app/, "").replace(/\/route\.ts$/, "");
    const ad = tur === "GET" ? yol.split("/").at(-1)! : tur;
    assert.ok(sozlesme.includes(`${tur === "GET" ? "GET" : "POST"} ${yol}?`), `${f}: sözleşmede ${yol}`);
    // Makine ucu oturumla açılmaz
    assert.doesNotMatch(read(f), /requireCan|requireUser|getSession|cookies\(/, `${f}: oturumla açılmaz`);
    const uc = (await import(`../${f}`)) as { GET?: (r: Request) => Promise<Response>; POST?: (r: Request) => Promise<Response> };
    const adres = new URL(`https://ladmin.laffogato.net${yol}?sube=nairobi`);
    const imza = { [TIMESTAMP_HEADER]: "1765443600", [SIGNATURE_HEADER]: "imza" };
    const ac = async (r: Request) => {
      const res = await (tur === "GET" ? uc.GET! : uc.POST!)(r);
      return { durum: res.status, govde: (await res.json()) as unknown, onbellek: res.headers.get("cache-control"), ek: res.headers.get("x-ek") };
    };

    // Kabul: önce bağlantı, arayan imzadan (gövdeyle), veri katmanına imzanın şubesi ve isteğin alanları
    cagri.length = 0;
    veri = async () => ({ status: 200, body: { tamam: true }, headers: { "X-Ek": "1" } });
    const govde = tur === "GET" ? "" : JSON.stringify({ v: 1, sube: "nairobi" });
    const kabul = await ac(new Request(adres, tur === "GET" ? { headers: imza } : { method: "POST", headers: { ...imza, "content-length": String(GOVDE_EN_COK[tur]) }, body: govde }));
    assert.deepEqual(kabul, { durum: 200, govde: { tamam: true }, onbellek: "no-store", ek: "1" }, f);
    const girdi = { secret: "anahtar", branchId: "nairobi", url: adres, timestamp: "1765443600", signature: "imza" };
    assert.deepEqual(cagri, [["connection"], ["arayan", govde], tur === "GET" ? [ad, girdi] : ["bildirim", tur, { ...girdi, body: govde }]], f);

    if (tur !== "GET") {
      // Sınırı aşan gövde okunmadan 413: arayan ve veri katmanı çağrılmaz
      cagri.length = 0;
      const buyuk = new Request(adres, { method: "POST", headers: { ...imza, "content-length": String(GOVDE_EN_COK[tur] + 1) }, body: govde });
      assert.deepEqual(await ac(buyuk), { durum: 413, govde: { error: "too_large" }, onbellek: "no-store", ek: null }, f);
      assert.equal(buyuk.bodyUsed, false, `${f}: gövde okunmadı`);
      assert.deepEqual(cagri, [["connection"]], f);
    }

    // Hata: 500, önbelleksiz; günlükte sorgunun parametreleri (kişi adı, barkod) yok
    veri = async () => {
      throw Object.assign(new Error('Failed query: insert into "magaza_stok_okutmalari" values ($1)\nparams: Wanjiru Kamau'), { query: 'insert into "magaza_stok_okutmalari" values ($1)', params: ["Wanjiru Kamau"] });
    };
    const gunluk: unknown[][] = [];
    const eski = console.error;
    console.error = (...a: unknown[]) => void gunluk.push(a);
    try {
      const hata = await ac(new Request(adres, tur === "GET" ? { headers: imza } : { method: "POST", headers: imza, body: govde }));
      assert.deepEqual(hata, { durum: 500, govde: { error: "server_error" }, onbellek: "no-store", ek: null }, f);
    } finally {
      console.error = eski;
    }
    assert.deepEqual(gunluk.map((a) => String(a[0])), [`[asilpos stok ${ad}] ${tur === "GET" ? "okunamadı" : "yazılamadı"}:`], f);
    assert.doesNotMatch(gunluk.flat().map(String).join(" "), /Wanjiru|params/, f);
    assert.match(String(gunluk[0][1]), /Failed query: insert into "magaza_stok_okutmalari"/, f);
  }
  // Şube yalnız imzadan: veri katmanına giden şube her yerde `branchId` (imzanın tuttuğu anahtarın şubesi); gövdenin `sube`'si
  // yalnız denetim (govdeCoz), sorgununki wrongBranchBody
  const uc = read("src/server/asilpos/stok-belgesi.ts");
  assert.doesNotMatch(uc, /(kasaSonucuYaz|kasaDurumuYaz|kasaUygulandiYaz|kasaOzetiYaz|kasaOkutmalariYaz|belgeListesi|gecisiIsle|uygulananBelgeler)\((?!\s*branchId)/);
  assert.match(uc, /const wrong = wrongBranchBody\(input\.url, input\.branchId\);/);
  // Günlük satırında anahtar ve gövde yok
  const log = uc.slice(uc.indexOf("function gunlukSatiri"), uc.indexOf("// ---------------------------------------------------------------- Kısa stok sorusu"));
  assert.doesNotMatch(log, /secret|anahtar=\$\{(?!r\.branchId)|body\b(?!\s+as)/);
});

test("bağlantı ucu: stok alanı şubenin satırından karar verilerek ve en sonda; kafe şubesinde sorgu yok, okunamazsa alan gitmez", () => {
  const route = read("src/app/api/panel/pos/baglanti/route.ts");
  assert.equal((route.match(/getBranch\(/g) ?? []).length, 1, "şube bir kez okunur");
  assert.match(route, /const stok = await baglantiStok\(db, branch\);/);
  assert.match(route, /if \(stokSubesi\(branch\)\) after\(\(\) => noteKasaStok\(db, branchId, stokSeviyesiCoz\(url\.searchParams\.get\("stok"\)\)\)\);/);
  assert.match(route, /\.\.\.\(profil \? \{ profil \} : \{\}\), \.\.\.\(stok \? \{ stok \} : \{\}\), \.\.\.\(kisiler \? \{ kisiDilleri: kisiler \} : \{\}\) \}, \{ headers: NO_STORE \}\)/);
  assert.match(route, /import \{ baglantiStok, noteKasaStok, stokSubesi \} from "@\/server\/perakende\/stok-kasa";/);
  // Günlük satırı ve özet stok bilmez (Tuzla ve Marina'nın günlük satırı aynı)
  const log = route.slice(route.indexOf("console.info("), route.indexOf(");", route.indexOf("console.info(")));
  assert.doesNotMatch(log, /stok/);
  assert.doesNotMatch(read("src/lib/asilpos/baglanti-dagitim.ts"), /stok/i);
  // Kapı sorgudan önce; hata yutulur
  const core = read("src/server/perakende/stok-kasa.ts");
  const alan = core.slice(core.indexOf("export async function baglantiStok"), core.indexOf("const YENIDEN_YAZ_MS"));
  assert.ok(alan.indexOf("if (!branch || !stokSubesi(branch)) return null;") < alan.indexOf("await db"), "kapı sorgudan önce");
  assert.match(alan, /\} catch \(e\) \{[\s\S]*return null;/);
  assert.match(core, /return b !== null && isTuruOf\(b\.businessType\) === "perakende" && hasFeature\(b, "stok"\);/);
});

test("hammadde uçları perakende şubeden 409 perakende_sube: mağaza stok tablolarını ve veri katmanını içe aktarmaz; sözleşmede", () => {
  // Sıra (şube denetimi, hemen ardından perakende; gövdeden ve hız sınırından önce) ve iş türünün yalnız şubenin satırından
  // okunması: tests/stok-kasa-db.test.ts (sorgu günlüğüyle)
  const src = read("src/server/asilpos/stok-girisi.ts");
  assert.doesNotMatch(src, /magazaStok|magaza_stok|perakende\/stok-|asilpos\/stok-belgesi/);
  assert.match(read("docs/MAGAZA-STOK-SOZLESME.md"), /perakende şubeden 409\s+`perakende_sube`/);
});

test("senkron bütçesi: panel kasaya istek atmaz; yeni zamanlayıcı, fetch ya da itme yok", () => {
  for (const f of ["src/server/perakende/stok-kasa.ts", "src/server/perakende/stok-devir.ts", "src/server/asilpos/stok-belgesi.ts", "src/lib/perakende/stok-kasa.ts", ...Object.keys(UCLAR)]) {
    assert.doesNotMatch(read(f), /\bfetch\(|setInterval|setTimeout|cron|schedule/i, f);
  }
});

// ---------------------------------------------------------------- Göç, yedek, asistan

test("göç 0131 yalnız ekleme: özet tablosu, kısıtları ve yalnız branches'a yabancı anahtar; kafe tablolarına dokunmaz", () => {
  const dosya = readdirSync("drizzle").find((f) => /^0131_magaza_stok_ozeti\.sql$/.test(f));
  assert.ok(dosya, "göç yok");
  const sql = read(join("drizzle", dosya));
  const ifadeler = sql
    .split("--> statement-breakpoint")
    .map((x) => x.trim())
    .filter(Boolean);
  for (const x of ifadeler) {
    assert.match(x, /^(CREATE TABLE "magaza_stok_ozetleri"|ALTER TABLE "magaza_stok_ozetleri" ADD CONSTRAINT)/, x.slice(0, 80));
    assert.doesNotMatch(x.replace(/ON (DELETE|UPDATE) (restrict|no action)/g, ""), /\b(DROP|RENAME|UPDATE|DELETE|ALTER COLUMN)\b/, x.slice(0, 80));
  }
  assert.deepEqual([...new Set([...sql.matchAll(/REFERENCES "public"\."(\w+)"/g)].map((m) => m[1]))], ["branches"]);
  assert.match(sql, /PRIMARY KEY\("branch_id","egitim"\)/);
  // Yedeğe tam girer (kural yok); şube silme sayacı sayar
  assert.equal(TABLE_RULES.magaza_stok_ozetleri, undefined);
  const sayac = read("src/server/branches.ts");
  assert.ok(sayac.slice(sayac.indexOf("export async function branchUsageCount")).includes("s.magazaStokOzetleri,"));
});

test("sözleşme ve tasarım notu asistanın bilgi tabanında yok; notta kasa uçlarının bölümü", () => {
  for (const d of ["MAGAZA-STOK.md", "MAGAZA-STOK-SOZLESME.md"]) {
    assert.ok((EXCLUDED_DOCS as readonly string[]).includes(d), d);
    assert.deepEqual(KNOWLEDGE.filter((x) => x.doc === d).map((x) => x.title), [], d);
  }
  assert.match(read("docs/MAGAZA-STOK.md"), /## \d+\. Kasa uçları \(KP-46b\)/);
});
