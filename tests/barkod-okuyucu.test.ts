// Barkod okuyucu katmanının saf çekirdeği (KP-47a; docs/BARKOD.md): klavye gibi çalışan okuyucunun algılayıcısı
// (src/lib/barkod/algilayici.ts: hız eşiği, en kısa kod, Enter / Tab son eki, son eksiz sessizlik, yutma ve geri yazma,
// değiştirici tuşlar, IME olayları), biçim ve sağlama hanesi (bicim.ts: EAN-13, EAN-8, UPC-A, UPC-E genişletmesi, Code 128
// / diğer, AIM kimliği), aynı kodun susturulması (okutma.ts) ve okuyucunun yalnız perakende şubede etkin olması (etkin.ts).
// Tarayıcıdaki davranış (yutma, kutunun geri dönmesi, okutma kutusu) gerçek Chromium'da: npm run barkod:tarayici.
//
// Çalıştırma: npx tsx --test tests/barkod-okuyucu.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ARALIK_UST_MS,
  barkodDisiKutu,
  EN_AZ_UZUNLUK,
  GEC_SONEK_MS,
  KOPMA_MS,
  kutudaMetinOkutmasi,
  metinSonekiMi,
  OkutmaAlgilayici,
  okutmaOrtalamasi,
  sayiKutusu,
  SESSIZLIK_MS,
  SESSIZLIK_PAYI_MS,
  tekSeferdeMetinMi,
  type AlgilayiciKarari,
  type TusGirdisi,
} from "../src/lib/barkod/algilayici";
import { barkodCoz, gs1SaglamaHanesi, gs1Tutar, upcEGenislet, upcETutar } from "../src/lib/barkod/bicim";
import { okuyucuEtkin, okuyucuKapsamdaEtkin } from "../src/lib/barkod/etkin";
import { odakAcilista, odakGeriAlinsinMi, odakIstenince, type OdakHedefi, type SonGiris } from "../src/lib/barkod/odak";
import { barkodMetinleri, BARKOD_METINLERI, okunamadiMetni } from "../src/lib/barkod/metin";
import { OkutmaIsleyici, TEKRAR_SUSTURMA_MS } from "../src/lib/barkod/okutma";
import { ALL_BRANCHES } from "../src/lib/branches";

// ── Yardımcılar ────────────────────────────────────────────────────────────────────────────────────────────────

interface Kayit {
  kararlar: AlgilayiciKarari[];
  okutmalar: string[];
  /** Okuyucunun değil, kutunun gördüğü metin: geçen karakterler + geri yazılanlar; okutmada dizinin başına döner */
  kutu: string;
  yutulan: number;
  sonekler: string[];
}

/**
 * Algılayıcıyı bir tarayıcı gibi sürer: geçen karakter kutuya yazılır, yutulan yazılmaz, geri yazılan eklenir; okutmada
 * kutu dizinin ilk karakterinden önceki hâline döner (kancanın yaptığı). Sessizlik zamanlayıcısı her olaydan önce ve
 * sonda, işlenme saatiyle (olayın `islenme`si, yoksa `zaman`ı) çalıştırılır
 */
function sur(olaylar: TusGirdisi[], bitis = Number.POSITIVE_INFINITY, a = new OkutmaAlgilayici(), kutu = ""): Kayit {
  const k: Kayit = { kararlar: [], okutmalar: [], kutu, yutulan: 0, sonekler: [] };
  const anlik = new Map<number, string>();
  const uygula = (karar: AlgilayiciKarari) => {
    k.kararlar.push(karar);
    if (karar.okutma) {
      k.okutmalar.push(karar.okutma.kod);
      k.sonekler.push(karar.okutma.sonek);
      k.kutu = anlik.get(karar.okutma.ilkSira) ?? k.kutu;
    }
    if (karar.geriYaz) k.kutu += karar.geriYaz;
  };
  const sessizlik = (simdi: number) => {
    const z = a.sessizlikZamani;
    if (z !== null && z <= simdi) uygula(a.sessizlik(Math.max(z, Math.min(simdi, z + 5))));
  };
  for (const g of olaylar) {
    sessizlik(g.islenme ?? g.zaman);
    const karar = a.tus(g);
    uygula(karar);
    if (karar.sira !== undefined) anlik.set(karar.sira, k.kutu);
    if (karar.yut) k.yutulan++;
    else if (karar.sira !== undefined) k.kutu += g.key;
  }
  sessizlik(bitis);
  return k;
}

/** Metni verilen aralıkla tuş olaylarına çevirir; `son`: Enter / Tab son eki (son karakterden `sonekAraligi` sonra) */
function yaz(metin: string, o: { bas?: number; aralik?: number | ((i: number) => number); son?: "Enter" | "Tab"; sonekAraligi?: number } = {}): TusGirdisi[] {
  const out: TusGirdisi[] = [];
  let t = o.bas ?? 1000;
  const chars = [...metin];
  chars.forEach((c, i) => {
    if (i > 0) t += typeof o.aralik === "function" ? o.aralik(i) : (o.aralik ?? 5);
    out.push({ key: c, zaman: t, shift: /[A-Z]/.test(c) });
  });
  if (o.son) out.push({ key: o.son, zaman: t + (o.sonekAraligi ?? (typeof o.aralik === "number" ? o.aralik : 5)) });
  return out;
}

const sonZaman = (olaylar: TusGirdisi[]) => olaylar[olaylar.length - 1].zaman;

const EAN13 = "4006381333931";
const EAN13_BOZUK = "4006381333932";

// ── Algılayıcı: okuyucu hızı ──────────────────────────────────────────────────────────────────────────────────

test("hızlı patlama + Enter: okutma, Enter ve karakterler yutulur, kutuya hiçbir şey kalmaz", () => {
  const k = sur(yaz(EAN13, { aralik: 5, son: "Enter" }));
  assert.deepEqual(k.okutmalar, [EAN13]);
  assert.deepEqual(k.sonekler, ["enter"]);
  assert.equal(k.kutu, "");
  // İlk iki karakter okuyucu olduğu anlaşılmadan geçer, sonrası ve Enter yutulur
  assert.equal(k.yutulan, EAN13.length - 2 + 1);
  assert.equal(k.kararlar[k.kararlar.length - 1].yut, true, "Enter yutuldu (form gönderilmez)");
});

test("hızlı patlama + Tab: okutma, Tab yutulur (odak kaymaz)", () => {
  const k = sur(yaz("ABC-12345", { aralik: 8, son: "Tab" }));
  assert.deepEqual(k.okutmalar, ["ABC-12345"]);
  assert.deepEqual(k.sonekler, ["tab"]);
  assert.equal(k.kutu, "");
});

test("son eksiz patlama: son karakterden sonra sessizlikle okutma; okutma sessizlikten önce kesinleşmez", () => {
  const olaylar = yaz(EAN13, { aralik: 4 });
  const a = new OkutmaAlgilayici();
  for (const g of olaylar) assert.equal(a.tus(g).okutma, undefined);
  assert.equal(a.sessizlikZamani, sonZaman(olaylar) + SESSIZLIK_MS + SESSIZLIK_PAYI_MS);
  assert.equal(a.sessizlik(sonZaman(olaylar) + SESSIZLIK_MS + SESSIZLIK_PAYI_MS - 1).okutma, undefined, "süre dolmadan bir şey olmaz");
  assert.equal(a.sessizlik(sonZaman(olaylar) + SESSIZLIK_MS + SESSIZLIK_PAYI_MS).okutma?.kod, EAN13);
  const k = sur(yaz(EAN13, { aralik: 4 }));
  assert.deepEqual(k.okutmalar, [EAN13]);
  assert.deepEqual(k.sonekler, ["yok"]);
  assert.equal(k.kutu, "");
});

test("0 ms patlama (DataWedge varsayılan gecikmesi): bütün karakterler aynı anda gelse de okutma", () => {
  const k = sur(yaz(EAN13, { aralik: 0, son: "Enter", sonekAraligi: 0 }));
  assert.deepEqual(k.okutmalar, [EAN13]);
  assert.equal(k.kutu, "");
});

test("DataWedge 20 ms gecikme okutma; 50 ms gecikme okuyucu hızı değil, insan yazımı gibi kutuya düşer", () => {
  assert.deepEqual(sur(yaz(EAN13, { aralik: 20, son: "Enter" })).okutmalar, [EAN13]);
  assert.deepEqual(sur(yaz(EAN13, { aralik: 30, son: "Enter" })).okutmalar, [EAN13]);
  const k = sur(yaz(EAN13, { aralik: 50, son: "Enter" }));
  assert.deepEqual(k.okutmalar, []);
  assert.equal(k.kutu, EAN13, "kod kutuda kalır (okutma kutusundaysa Enter'la elle okutma olarak sayılır)");
  assert.equal(k.kararlar[k.kararlar.length - 1].yut, false, "Enter geçer");
});

test("yavaş Bluetooth sınırı: ortalama tam 35 ms okutma, 36 ms değil; tek tük takılma ortalamada erir", () => {
  assert.equal(ARALIK_UST_MS, 35);
  assert.deepEqual(sur(yaz(EAN13, { aralik: 35, son: "Enter" })).okutmalar, [EAN13]);
  assert.deepEqual(sur(yaz(EAN13, { aralik: 36, son: "Enter" })).okutmalar, []);
  // Bluetooth paketlemesi: 10 ms'lik akışta tek bir 90 ms takılma (KOPMA_MS altında): ortalama 16 ms
  const takilmali = sur(yaz(EAN13, { aralik: (i) => (i === 7 ? 90 : 10), son: "Enter" }));
  assert.deepEqual(takilmali.okutmalar, [EAN13]);
  assert.equal(takilmali.kutu, "", "takılmada geri yazılan karakterler de okutmayla geri alınır");
  // KOPMA_MS'den uzun takılma diziyi böler: iki parça ayrı okutmadır (eşik budur; EAN'ın parçası "diğer" biçimde
  // bilinmeyen barkod olur, ekran onu ürüne bağlamaz). Kısa parça (< 6) okutma değildir, kutuya geri yazılır
  const kopuk = sur(yaz(EAN13, { aralik: (i) => (i === 6 ? KOPMA_MS + 20 : 10), son: "Enter" }));
  assert.deepEqual(kopuk.okutmalar, [EAN13.slice(0, 6), EAN13.slice(6)]);
  const kisaParca = sur(yaz(EAN13, { aralik: (i) => (i === 3 ? KOPMA_MS + 20 : 10), son: "Enter" }));
  assert.deepEqual(kisaParca.okutmalar, [EAN13.slice(3)]);
  assert.equal(kisaParca.kutu, EAN13.slice(0, 3));
});

test("insan yazımı (≥ 80 ms): okutma yok, her karakter kutuya düşer, hiçbiri yutulmaz; Enter geçer", () => {
  for (const aralik of [80, 120, 250]) {
    const k = sur(yaz(EAN13, { aralik, son: "Enter" }));
    assert.deepEqual(k.okutmalar, [], `${aralik} ms`);
    assert.equal(k.yutulan, 0, `${aralik} ms`);
    assert.equal(k.kutu, EAN13);
  }
  // Hızlı bir başlangıç ("the" 25 ms) yutmayı başlatır ama ardından gelen insan aralığı yutmayı bırakır: hiçbir şey kaybolmaz
  const k = sur(yaz("theater", { aralik: (i) => (i <= 2 ? 25 : 90), son: "Enter" }));
  assert.deepEqual(k.okutmalar, []);
  assert.equal(k.kutu, "theater");
  // Hızlı ama kısa yazım (5 karakter, 10 ms): yutulur, sessizlikte geri yazılır
  const kisa = sur(yaz("abcde", { aralik: 10 }));
  assert.deepEqual(kisa.okutmalar, []);
  assert.equal(kisa.kutu, "abcde");
});

test("karışık: kutuya elle yazılmışken okutma; elle yazılan kalır, okunan kod kutuya karışmaz", () => {
  const elle = yaz("halı", { aralik: 150 });
  const okut = yaz(EAN13, { bas: sonZaman(elle) + 400, aralik: 6, son: "Enter" });
  const sonra = yaz("x", { bas: sonZaman(okut) + 500 });
  const k = sur([...elle, ...okut, ...sonra]);
  assert.deepEqual(k.okutmalar, [EAN13]);
  assert.equal(k.kutu, "halıx");
});

test("kısıt: okutmadan KOPMA_MS'den kısa önce elle basılan tuş koda karışır; kutuya yazılmaz, sağlamayla reddedilir ya da 'diğer' olur", () => {
  // İnsan adet kutusuna ("1") 80 ms arayla "2" ve "3" yazar, 68 ms sonra okuyucu 0 ms patlamayla okutur: tek dizidir.
  // Zaman insanın tuşunu okuyucunun ilk karakterden sonraki takılmasından ayıramaz; kod bütün dizidir
  const olaylar: TusGirdisi[] = [
    { key: "2", zaman: 1000 },
    { key: "3", zaman: 1080 },
    ...yaz(EAN13, { bas: 1148.6, aralik: 0.1, son: "Enter" }),
  ];
  const k = sur(olaylar, Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
  assert.deepEqual(k.okutmalar, ["23" + EAN13]);
  assert.equal(barkodCoz(k.okutmalar[0]).bicim, "diger", "15 hane: bilinmeyen barkod, ürüne bağlanmaz");
  assert.equal(k.kutu, "1", "elle basılan tuşlar adet kutusunda kalmaz, okuyucunun kodu da kalmaz");
  assert.equal(k.kararlar[k.kararlar.length - 1].yut, true, "Enter yutulur, form gönderilmez");
  // Tek tuş + UPC-A: 13 hane, sağlaması tutmaz (okunamadı uyarısı)
  const upc = sur([{ key: "1", zaman: 0 }, ...yaz("036000291452", { bas: 60, aralik: 0, son: "Enter", sonekAraligi: 0 })], Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
  assert.deepEqual(upc.okutmalar, ["1036000291452"]);
  const c = barkodCoz(upc.okutmalar[0]);
  assert.equal(c.tamam === false && c.neden, "saglama");
  assert.equal(upc.kutu, "1");
  // Son eksiz, okuyucu 5 ms aralıkla ve 40 ms sonra: 10 hane, "diğer"
  const son = sur([{ key: "7", zaman: 0 }, { key: "3", zaman: 90 }, ...yaz("96385074", { bas: 130, aralik: 5 })]);
  assert.deepEqual(son.okutmalar, ["7396385074"]);
  assert.equal(son.kutu, "");
  // İnsan yazımının kendisi (hepsi yavaş) okutmaya dönmez
  assert.deepEqual(sur(yaz(EAN13, { aralik: (i) => (i < 4 ? 90 : 80), son: "Enter" })).okutmalar, []);
});

test("yutulan karakterler, geldiklerinde odakta olan kutuya geri yazılır: geri yazmanın ilk karakterinin sıra numarası", () => {
  // Hızlı yuvarlama ("the" 15 ms): "e" yutulur, sessizlikte geri yazılır; çağıran onu "e" geldiğinde odakta olan kutuya yazar
  const a = new OkutmaAlgilayici();
  const t = a.tus({ key: "t", zaman: 0 });
  const h = a.tus({ key: "h", zaman: 15 });
  const e = a.tus({ key: "e", zaman: 30 });
  assert.equal(t.yut || h.yut, false);
  assert.equal(e.yut, true);
  const s = a.sessizlik(a.sessizlikZamani!);
  assert.equal(s.geriYaz, "e");
  assert.equal(s.geriYazSira, e.sira);
  // Başka tuşla biten dizide de
  const b = new OkutmaAlgilayici();
  b.tus({ key: "a", zaman: 0 });
  b.tus({ key: "b", zaman: 10 });
  const c = b.tus({ key: "c", zaman: 20 });
  const bs = b.tus({ key: "Backspace", zaman: 30 });
  assert.equal(bs.geriYaz, "c");
  assert.equal(bs.geriYazSira, c.sira);
});

test("kısa kod (< 6 karakter) okutma değil: Enter geçer, yutulan karakterler geri yazılır", () => {
  assert.equal(EN_AZ_UZUNLUK, 6);
  const k = sur(yaz("12345", { aralik: 5, son: "Enter" }));
  assert.deepEqual(k.okutmalar, []);
  assert.equal(k.kutu, "12345");
  const enter = k.kararlar[k.kararlar.length - 1];
  assert.equal(enter.yut, false);
  assert.equal(enter.geriYaz, "345", "Enter'dan önce geri yazılır (form doğru değerle gider)");
  assert.deepEqual(sur(yaz("123456", { aralik: 5, son: "Enter" })).okutmalar, ["123456"]);
});

test("iki okutma art arda: Enter'lı ve son eksiz; zamanlayıcı geç kalsa da ikinci dizi önceki okutmayı bitirir", () => {
  const ilk = yaz(EAN13, { aralik: 5, son: "Enter" });
  const ikinci = yaz("96385074", { bas: sonZaman(ilk) + 300, aralik: 5, son: "Enter" });
  assert.deepEqual(sur([...ilk, ...ikinci]).okutmalar, [EAN13, "96385074"]);
  // Son eksiz iki okutma, aralarında sessizlik denetimi hiç çalışmadan (sekme meşgul)
  const a = new OkutmaAlgilayici();
  const okunan: string[] = [];
  for (const g of [...yaz(EAN13, { aralik: 5 }), ...yaz("96385074", { bas: 2000, aralik: 5 })]) {
    const kr = a.tus(g);
    if (kr.okutma) okunan.push(kr.okutma.kod);
  }
  const z = a.sessizlikZamani!;
  const kr = a.sessizlik(z);
  if (kr.okutma) okunan.push(kr.okutma.kod);
  assert.deepEqual(okunan, [EAN13, "96385074"]);
});

test("son eksiz okutmadan hemen sonra gelen Enter geç son ektir, yutulur; daha sonra gelen Enter geçer", () => {
  const olaylar = yaz(EAN13, { aralik: 5 });
  const a = new OkutmaAlgilayici();
  for (const g of olaylar) a.tus(g);
  const z = a.sessizlikZamani!;
  assert.equal(a.sessizlik(z).okutma?.kod, EAN13);
  assert.equal(a.tus({ key: "Enter", zaman: z + 20 }).yut, true);
  // Bir sonraki Enter (ya da süre geçince gelen) geçer
  assert.equal(a.tus({ key: "Enter", zaman: z + 40 }).yut, false);
  const b = new OkutmaAlgilayici();
  for (const g of olaylar) b.tus(g);
  const zb = b.sessizlikZamani!;
  b.sessizlik(zb);
  assert.equal(b.tus({ key: "Enter", zaman: zb + GEC_SONEK_MS + 1 }).yut, false);
});

test("değiştirici tuşlar: Shift'le gelen büyük harf sayılır, Shift'in kendisi diziyi bozmaz", () => {
  const olaylar: TusGirdisi[] = [];
  let t = 1000;
  for (const c of "AB12CD34") {
    if (/[A-Z]/.test(c)) olaylar.push({ key: "Shift", zaman: t, shift: true });
    olaylar.push({ key: c, zaman: (t += 2), shift: /[A-Z]/.test(c) });
    t += 3;
  }
  olaylar.push({ key: "Enter", zaman: t });
  const k = sur(olaylar);
  assert.deepEqual(k.okutmalar, ["AB12CD34"]);
});

test("kısayol (Ctrl / Meta), tuş tekrarı ve denetim tuşları okutma değil; diziyi bitirir", () => {
  // Ctrl+V gibi kısayol: karakter sayılmaz, yutulmaz
  const a = new OkutmaAlgilayici();
  assert.deepEqual(a.tus({ key: "v", zaman: 0, ctrl: true }), { yut: false });
  assert.equal(a.tus({ key: "c", zaman: 1, meta: true }).sira, undefined);
  // AltGr (Ctrl + Alt) karakter yazar: "@"
  assert.notEqual(new OkutmaAlgilayici().tus({ key: "@", zaman: 0, ctrl: true, alt: true }).sira, undefined);
  // Basılı tutulan tuş (30 ms'de bir tekrar) okuyucu hızında ama okutma değil
  const tekrar: TusGirdisi[] = [{ key: "a", zaman: 0 }, ...Array.from({ length: 12 }, (_, i) => ({ key: "a", zaman: 500 + i * 30, repeat: true })), { key: "Enter", zaman: 900 }];
  const k = sur(tekrar);
  assert.deepEqual(k.okutmalar, []);
  // Patlamanın ortasında Backspace: dizi biter, yutulanlar geri yazılır
  const bs = sur([...yaz("123456", { aralik: 5 }), { key: "Backspace", zaman: 1030 }, { key: "Enter", zaman: 1035 }]);
  assert.deepEqual(bs.okutmalar, []);
  assert.equal(bs.kutu, "123456");
  // Shift+Enter son ek değil, denetim tuşudur: dizi okutma sayılmadan biter, olay geçer
  const se = sur([...yaz("123456", { aralik: 5 }), { key: "Enter", zaman: 1030, shift: true }]);
  assert.deepEqual(se.okutmalar, []);
  assert.equal(se.kutu, "123456");
  assert.equal(se.kararlar[se.kararlar.length - 1].yut, false);
});

test("IME olayları (keyCode 229, key Unidentified / Process) yok sayılır: diziyi ne başlatır ne bozar", () => {
  const a = new OkutmaAlgilayici();
  assert.deepEqual(a.tus({ key: "Unidentified", keyCode: 229, zaman: 0 }), { yut: false });
  assert.deepEqual(a.tus({ key: "Process", zaman: 1 }), { yut: false });
  assert.deepEqual(a.tus({ key: "a", keyCode: 229, zaman: 2, composing: true }), { yut: false }, "bileşimdeki IME tuşu");
  assert.equal(a.sessizlikZamani, null, "dizi başlamadı");
  // Patlamanın içine düşen 229 olayı diziyi bölmez
  const olaylar = yaz(EAN13, { aralik: 5 });
  olaylar.splice(5, 0, { key: "Unidentified", keyCode: 229, zaman: olaylar[4].zaman + 1 });
  olaylar.push({ key: "Enter", zaman: sonZaman(olaylar) + 5 });
  assert.deepEqual(sur(olaylar).okutmalar, [EAN13]);
});

test("bileşim sürerken (ekran klavyesiyle sözcük yazılırken) okutma: zaman kuralıyla tanınır, karakterler yutulmaz, Enter yutulur", () => {
  // Arama kutusunda "tow" bileşimi açıkken okuyucu 5 ms aralıkla okutur: tuşlar isComposing ile ama gerçek tuş koduyla gelir
  const olaylar = yaz("96385074", { aralik: 5, son: "Enter" }).map((g) => ({ ...g, composing: true, keyCode: g.key === "Enter" ? 13 : g.key.charCodeAt(0) }));
  const a = new OkutmaAlgilayici();
  const kararlar = olaylar.map((g) => a.tus(g));
  const enter = kararlar[kararlar.length - 1];
  assert.equal(enter.okutma?.kod, "96385074");
  assert.equal(enter.yut, true, "Enter yutulur: form gönderilmez");
  assert.ok(kararlar.slice(0, -1).every((k) => !k.yut && k.sira !== undefined), "bileşimi bozmamak için karakterler kutuya düşer (okutmada kutu geri döner)");
  // Bileşimde insan yazımı okutma değildir
  const insan = sur(yaz("towels", { aralik: 120, son: "Enter" }).map((g) => ({ ...g, composing: true })));
  assert.deepEqual(insan.okutmalar, []);
});

test("DataWedge dize biçimi (tek seferde insertText): en az 6 karakter, tek parça metin", () => {
  assert.equal(tekSeferdeMetinMi("insertText", EAN13), true);
  assert.equal(tekSeferdeMetinMi("insertText", " 96385074 "), true);
  assert.equal(tekSeferdeMetinMi("insertText", "a"), false, "tek karakterlik yazım");
  assert.equal(tekSeferdeMetinMi("insertText", "12345"), false);
  assert.equal(tekSeferdeMetinMi("insertFromPaste", EAN13), false, "yapıştırma okutma değil");
  assert.equal(tekSeferdeMetinMi("insertCompositionText", EAN13), false, "bileşim okutma değil");
  assert.equal(tekSeferdeMetinMi("insertText", "1234\n5678"), false);
  assert.equal(tekSeferdeMetinMi("insertText", null), false);
  // Sıkı: elle yazmaya açık kutu (okutma kutusunun klavye kipi, adet gibi öbür kutular): yalnız 8, 12, 13 haneli sayı
  assert.equal(tekSeferdeMetinMi("insertText", EAN13, { siki: true }), true);
  assert.equal(tekSeferdeMetinMi("insertText", EAN13_BOZUK, { siki: true }), true, "sağlama işleyicide denetlenir (okunamadı uyarısı)");
  assert.equal(tekSeferdeMetinMi("insertText", "96385074", { siki: true }), true);
  assert.equal(tekSeferdeMetinMi("insertText", "036000291452", { siki: true }), true);
  assert.equal(tekSeferdeMetinMi("insertText", "towels", { siki: true }), false, "ekran klavyesinin sözcük önerisi");
  assert.equal(tekSeferdeMetinMi("insertText", "MC-TWL-0042", { siki: true }), false);
  assert.equal(tekSeferdeMetinMi("insertText", "1234567", { siki: true }), false);
  assert.equal(tekSeferdeMetinMi("insertText", "12345678901234", { siki: true }), false);
  assert.equal(tekSeferdeMetinMi("insertFromPaste", EAN13, { siki: true }), false);
});

test("dize biçiminin son eki: metin okutmasından sonra GEC_SONEK_MS içinde gelen Enter / Tab, kutuda elle metin olsa da yutulur", () => {
  const an = (zaman: number, islenme = zaman) => ({ zaman, islenme });
  assert.equal(metinSonekiMi(an(1000), an(1000)), true);
  assert.equal(metinSonekiMi(an(1000), an(1000 + GEC_SONEK_MS)), true);
  assert.equal(metinSonekiMi(an(1000), an(1001 + GEC_SONEK_MS)), false, "geç basılan Enter elle giriştir");
  assert.equal(metinSonekiMi(null, an(1000)), false, "metin okutması yok");
});

test("dize biçiminin son eki: Enter'ın donanım zamanı metnin beforeinput'undan önce kalsa da (görüntüleyici metni geç işledi) son ektir", () => {
  const an = (zaman: number, islenme: number) => ({ zaman, islenme });
  // Doğrulayıcının Chromium'da ürettiği: Enter'ın damgası 716.4, metnin 725.1; Enter metinden sonra işlenir
  assert.equal(metinSonekiMi(an(725.1, 725.3), an(716.4, 726)), true);
  assert.equal(metinSonekiMi(an(1000, 1000), an(970, 1001)), true, "30 ms önce");
  // Metin işlendikten sonra sayfa 400 ms takıldı (okutmanın yeniden çizimi): Enter geç işlenir, damgası yakın
  assert.equal(metinSonekiMi(an(1000, 1000), an(1004, 1400)), true);
  // Metin 400 ms geç oluşturuldu (damgası Enter'dan çok sonra), işlenme anları yakın
  assert.equal(metinSonekiMi(an(1400, 1400), an(1000, 1401)), true);
  // İki saatte de uzak: elle giriş
  assert.equal(metinSonekiMi(an(1000, 1000), an(1400, 1400)), false);
  assert.equal(metinSonekiMi(an(1000, 1000), an(600, 1400)), false);
});

test("ilk karakterden sonraki takılma (DataWedge 0 ms akışta 36 ms, Bluetooth 10 ms akışta 90 ms) okuyucunun ilk karakterini atmaz", () => {
  // Takılma 1. karakterden sonra ortalamada erir: kod bütündür
  for (const [ilk, akis] of [[90, 10], [36, 0.01], [40, 1], [45, 8], [50, 5], [60, 10], [80, 15]] as const) {
    const k = sur(yaz(EAN13, { aralik: (i) => (i === 1 ? ilk : akis), son: "Enter" }));
    assert.deepEqual(k.okutmalar, [EAN13], `${ilk}/${akis} ms`);
    assert.equal(k.kutu, "", `${ilk}/${akis} ms: okuyucunun ilk karakteri kutuda kalmaz`);
  }
  // İlk hanesi 0 olan EAN-13 (kuyruğu da geçerli bir UPC-A'dır): tamamı
  const sifir = sur(yaz("0012345678905", { aralik: (i) => (i === 1 ? 36 : 0.01), son: "Enter" }));
  assert.deepEqual(sifir.okutmalar, ["0012345678905"]);
  assert.equal(sifir.kutu, "");
  // Harfli kod (Code 128, sağlaması yok): bölünmez, tamamı alınır, 'A' arama kutusunda kalmaz
  const harfli = sur(yaz("ABC-12345-X", { aralik: (i) => (i === 1 ? 90 : 10), son: "Enter" }));
  assert.deepEqual(harfli.okutmalar, ["ABC-12345-X"]);
  assert.equal(harfli.kutu, "");
  // Son eksiz de aynı
  const sessiz = sur(yaz(EAN13, { aralik: (i) => (i === 1 ? 90 : 10) }));
  assert.deepEqual(sessiz.okutmalar, [EAN13]);
  assert.equal(sessiz.kutu, "");
  // Sağlaması bozuk okuma (okuyucunun kendisi): tamamı okunamadı uyarısına gider, ilk karakter kutuda kalmaz
  const bozuk = sur(yaz(EAN13_BOZUK, { aralik: (i) => (i === 1 ? 90 : 10), son: "Enter" }));
  assert.deepEqual(bozuk.okutmalar, [EAN13_BOZUK]);
  assert.equal(bozuk.kutu, "");
});

/** İlk karakterden sonra `ilk` ms takılma, sonra `akis` ms aralıkla akış */
const takilmali = (kod: string, ilk: number, akis: number, son?: "Enter") => yaz(kod, { aralik: (i) => (i === 1 ? ilk : akis), son, sonekAraligi: akis });
const TAKILMALAR = [
  [45, 0],
  [75, 10],
] as const;

test("6 karakterlik kod (sayısal ve harfli), ilk karakterden sonra 45/0 ve 75/10 ms takılmayla okutmadır; adet '1' kalır, form gönderilmez", () => {
  assert.equal(EN_AZ_UZUNLUK, 6);
  for (const kod of ["965432", "AB-123"]) {
    for (const [ilk, akis] of TAKILMALAR) {
      const ad = `${kod} ${ilk}/${akis} ms`;
      const k = sur(takilmali(kod, ilk, akis, "Enter"), Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
      assert.deepEqual(k.okutmalar, [kod], ad);
      assert.deepEqual(k.sonekler, ["enter"], ad);
      assert.equal(k.kutu, "1", `${ad}: karakterler adet kutusuna yazılmaz`);
      assert.equal(k.kararlar[k.kararlar.length - 1].yut, true, `${ad}: Enter yutulur`);
      // Son eksiz de aynı
      const s = sur(takilmali(kod, ilk, akis), Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
      assert.deepEqual(s.okutmalar, [kod], `${ad} son eksiz`);
      assert.equal(s.kutu, "1", `${ad} son eksiz`);
    }
  }
});

test("9 ve 14 haneli sayısal kod takılmalı akışta tamamıyla 'diğer' okutmadır: ilk hane kutuda kalmaz, kuyruk EAN sayılmaz", () => {
  for (const kod of ["196385074", "18690000000041", "14006381333931"]) {
    for (const [ilk, akis] of TAKILMALAR) {
      const ad = `${kod} ${ilk}/${akis} ms`;
      const k = sur(takilmali(kod, ilk, akis, "Enter"), Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
      assert.deepEqual(k.okutmalar, [kod], ad);
      const c = barkodCoz(k.okutmalar[0]);
      assert.equal(c.tamam && c.bicim, "diger", ad);
      assert.equal(k.kutu, "1", `${ad}: adet kutusu '1' kalır`);
      assert.equal(k.kararlar[k.kararlar.length - 1].yut, true, `${ad}: form gönderilmez`);
    }
  }
});

test("ilk hanesi 0 olan EAN-13 ve harfli Code 128 takılmalı akışta tam koddur", () => {
  for (const kod of ["0012345678905", "ABC-12345-X", "12MC-TWL-0042"]) {
    for (const [ilk, akis] of TAKILMALAR) {
      const ad = `${kod} ${ilk}/${akis} ms`;
      const k = sur(takilmali(kod, ilk, akis, "Enter"), Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
      assert.deepEqual(k.okutmalar, [kod], ad);
      assert.equal(k.kutu, "1", ad);
      assert.equal(k.kararlar[k.kararlar.length - 1].yut, true, ad);
    }
  }
  assert.equal(barkodCoz("0012345678905").bicim, "ean_13");
});

test("dize biçimi öbür kutularda: telefon, e-posta, tarih, parola ve işaretli kutu (fatura no) okutma saymaz", () => {
  assert.equal(barkodDisiKutu({}), false, "düz yazı kutusu");
  assert.equal(barkodDisiKutu({ tur: "text" }), false);
  assert.equal(barkodDisiKutu({ tur: "number" }), false, "adet kutusu okutma sayar");
  assert.equal(barkodDisiKutu({ tur: "search" }), false);
  for (const tur of ["tel", "email", "url", "password", "date", "time", "datetime-local", "month", "week", "TEL"]) assert.equal(barkodDisiKutu({ tur }), true, tur);
  assert.equal(barkodDisiKutu({ tur: "text", kip: "tel" }), true);
  assert.equal(barkodDisiKutu({ tur: "text", kip: "numeric" }), false, "sayısal kip adet gibidir");
  assert.equal(barkodDisiKutu({ tur: "text", tamamlama: "tel" }), true);
  assert.equal(barkodDisiKutu({ tur: "text", tamamlama: "shipping tel-national" }), true);
  assert.equal(barkodDisiKutu({ tur: "text", tamamlama: "email" }), true);
  assert.equal(barkodDisiKutu({ tur: "text", tamamlama: "one-time-code" }), true);
  assert.equal(barkodDisiKutu({ tur: "text", tamamlama: "cc-number" }), true);
  assert.equal(barkodDisiKutu({ tur: "text", tamamlama: "off" }), false);
  assert.equal(barkodDisiKutu({ tur: "text", tamamlama: "telefon" }), false, "belirteç tam eşleşir");
  assert.equal(barkodDisiKutu({ tur: "text", isaretli: true }), true, "data-barkod-yok");
});

// ── Dördüncü tur (KP-47a): tek saatle sessizlik, tek takılmaya dayanıklı ortalama, sayı kutusunda dize okutması ──

/** `sonra`ıncı karakterden sonra (aralık `sonra` sırasındaki karakterden önce) `ms` takılma, öbür aralıklar `akis`; `sonra` = uzunluk: Enter'dan önce */
const tekTakilmali = (kod: string, sonra: number, ms: number, akis: number, son?: "Enter") =>
  yaz(kod, { aralik: (i) => (i === sonra ? ms : akis), son, sonekAraligi: sonra === [...kod].length ? ms : akis });

/** Her tuş damgasından `gecikme` ms sonra işlenir (Android'in giriş gecikmesi) */
const gecikmeli = (olaylar: TusGirdisi[], gecikme: number) => olaylar.map((g) => ({ ...g, islenme: g.zaman + gecikme }));

test("sessizlik işlenme saatiyle ölçülür: giriş gecikmesi (damga ile işlenme arası) zamanlayıcıyı erkene çekmez", () => {
  const a = new OkutmaAlgilayici();
  // Damgası 0, işlenmesi 30: zamanlayıcı işlenme + 100 + pay'a kurulur
  a.tus({ key: "4", zaman: 0, islenme: 30 });
  assert.equal(a.sessizlikZamani, 30 + SESSIZLIK_MS + SESSIZLIK_PAYI_MS);
  assert.deepEqual(a.sessizlik(115), { yut: false }, "damgadan 115 ms geçti ama işlenmeden 85 ms: dizi sürer");
  // 85 ms takılmadan sonra akış (damga aralığı 85, işlenme aralığı 85): aynı dizi
  const k = sur(gecikmeli(tekTakilmali(EAN13, 1, 85, 0, "Enter"), 30), Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
  assert.deepEqual(k.okutmalar, [EAN13]);
  assert.equal(k.kutu, "1");
  // Son eksiz okutmada geç son ekin süresi damga saatinde: son karakterin damgası + geçen süre
  const b = new OkutmaAlgilayici();
  for (const g of gecikmeli(yaz("96385074", { bas: 0, aralik: 5 }), 30)) b.tus(g);
  const z = b.sessizlikZamani!;
  assert.equal(z, 35 + 30 + SESSIZLIK_MS + SESSIZLIK_PAYI_MS);
  assert.equal(b.sessizlik(z).okutma?.kod, "96385074");
  assert.equal(b.tus({ key: "Enter", zaman: 35 + SESSIZLIK_MS + SESSIZLIK_PAYI_MS + GEC_SONEK_MS, islenme: z + GEC_SONEK_MS }).yut, true, "geç son ek");
});

test("sabit giriş gecikmesi (20 ve 30 ms) ve ilk ya da orta karakterden sonra 75/10 ve 85/0 ms takılma: kod bütün, adet '1' kalır, Enter yutulur", () => {
  for (const gecikme of [20, 30]) {
    for (const kod of ["965432", EAN13, "14006381333931"]) {
      const n = [...kod].length;
      for (const sonra of [1, Math.floor(n / 2)]) {
        for (const [ms, akis] of [
          [75, 10],
          [85, 0],
        ] as const) {
          const ad = `${kod} gecikme ${gecikme}, ${sonra}. karakterden sonra ${ms}/${akis} ms`;
          const k = sur(gecikmeli(tekTakilmali(kod, sonra, ms, akis, "Enter"), gecikme), Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
          assert.deepEqual(k.okutmalar, [kod], ad);
          assert.equal(k.kutu, "1", ad);
          assert.equal(k.kararlar[k.kararlar.length - 1].yut, true, `${ad}: form gönderilmez`);
          // Son eksiz de aynı
          const s = sur(gecikmeli(tekTakilmali(kod, sonra, ms, akis), gecikme), Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
          assert.deepEqual(s.okutmalar, [kod], `${ad} son eksiz`);
          assert.equal(s.kutu, "1", `${ad} son eksiz`);
        }
      }
    }
  }
});

test("kısıt: işlenme aralığı SESSIZLIK_MS + SESSIZLIK_PAYI_MS'yi bulursa (takılmadan sonra gecikme 50 ms'den çok büyür) son eksiz kesinleşir", () => {
  // Damga aralığı 95 (KOPMA_MS altında), takılmadan sonraki tuşlar 55 ms daha geç işlenir: sayfa 150 ms sessizlik gördü
  const bol = (ek: number) => tekTakilmali(EAN13, 7, 95, 0, "Enter").map((g, i) => ({ ...g, islenme: g.zaman + (i >= 7 ? ek : 0) }));
  const k = sur(bol(SESSIZLIK_MS + SESSIZLIK_PAYI_MS - 95));
  assert.deepEqual(k.okutmalar, [EAN13.slice(0, 7), EAN13.slice(7)], "iki parça, ikisi de bilinmeyen barkod (ürüne bağlanmaz)");
  assert.equal(barkodCoz(k.okutmalar[0]).bicim, "diger");
  assert.equal(barkodCoz(k.okutmalar[1]).bicim, "diger");
  // 1 ms eksiği (işlenme aralığı 149) kodu bölmez; eski kısıt (90 ms takılma + 15 ms) da bölmez
  assert.deepEqual(sur(bol(SESSIZLIK_MS + SESSIZLIK_PAYI_MS - 95 - 1)).okutmalar, [EAN13]);
  assert.deepEqual(sur(tekTakilmali(EAN13, 7, 90, 0, "Enter").map((g, i) => ({ ...g, islenme: g.zaman + (i >= 7 ? 15 : 0) }))).okutmalar, [EAN13]);
  // Aynı takılma sabit gecikmeyle (bütün tuşlar 55 ms geç) kodu bölmez
  assert.deepEqual(sur(gecikmeli(tekTakilmali(EAN13, 7, 95, 0, "Enter"), 55)).okutmalar, [EAN13]);
});

test("okutmaOrtalamasi: en uzun tek aralık (KOPMA_MS'yi geçmeyen) dışarıda, en az iki aralık kalır", () => {
  assert.equal(okutmaOrtalamasi([0]), Number.POSITIVE_INFINITY);
  assert.equal(okutmaOrtalamasi([0, 40]), 40, "tek aralık");
  assert.equal(okutmaOrtalamasi([0, 10, 70]), 35, "iki aralık: ikisi de sayılır");
  assert.equal(okutmaOrtalamasi([0, 10, 70, 80]), 10, "üç aralıktan en uzunu (60) dışarıda");
  // 6 karakter, 30 ms akış, tek 95 ms takılma: 5 aralıktan 4'ü
  assert.equal(okutmaOrtalamasi([0, 30, 125, 155, 185, 215]), 30);
  // Yalnız TEK aralık atılır: iki takılma ortalamada kalır
  assert.equal(okutmaOrtalamasi([0, 30, 90, 120, 180, 210]), 37.5);
  // KOPMA_MS'yi geçen aralık atılmaz, ondan kısaların en uzunu atılır (dizide zaten olmaz; algılayıcı orada keser)
  assert.equal(okutmaOrtalamasi([0, 10, 20, 20 + KOPMA_MS + 1]), (10 + KOPMA_MS + 1) / 2);
});

test("20 ve 30 ms akışta tek takılma (60/75/95 ms; ilk, orta ya da son karakterden sonra, Enter'dan önce) kodu kutuya düşürmez", () => {
  const kodlar = ["965432", "AB-123", "96385074", "AB12CD34", "196385074", "ABC-12345", "036000291452", EAN13, "14006381333931"];
  for (const akis of [20, 30]) {
    for (const kod of kodlar) {
      const n = [...kod].length;
      for (const sonra of [1, Math.floor(n / 2), n - 1, n]) {
        for (const ms of [60, 75, 95]) {
          const ad = `${kod} ${akis} ms akış, ${sonra}. karakterden sonra ${ms} ms`;
          const k = sur(tekTakilmali(kod, sonra, ms, akis, "Enter"), Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
          assert.deepEqual(k.okutmalar, [kod], ad);
          assert.equal(k.kutu, "1", ad);
          assert.equal(k.kararlar[k.kararlar.length - 1].yut, true, `${ad}: form gönderilmez`);
          if (sonra < n) {
            const s = sur(tekTakilmali(kod, sonra, ms, akis), Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
            assert.deepEqual(s.okutmalar, [kod], `${ad} son eksiz`);
            assert.equal(s.kutu, "1", `${ad} son eksiz`);
          }
        }
      }
    }
  }
  // Sınır: iki takılma erimez (6 karakter, 30 ms akış, iki 60 ms): ortalama 37,5 ms, kod kutuya düşer
  const iki = sur(yaz("965432", { aralik: (i) => (i === 2 || i === 4 ? 60 : 30), son: "Enter" }), Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
  assert.deepEqual(iki.okutmalar, []);
  assert.equal(iki.kutu, "1965432");
});

test("insan yazımı (40/50/60/80 ms, 6-13 karakter) tek uzun arayla da okutma sayılmaz: her karakter kutuya düşer, Enter geçer", () => {
  for (const aralik of [40, 50, 60, 80]) {
    for (let n = 6; n <= 13; n++) {
      const metin = "4006381333931ABCDEFG".slice(0, n);
      for (const uzun of [null, 90, KOPMA_MS]) {
        for (const yer of uzun === null ? [0] : [1, Math.floor(n / 2), n - 1]) {
          const ad = `${n} karakter ${aralik} ms${uzun === null ? "" : `, ${yer}. aralık ${uzun} ms`}`;
          const k = sur(yaz(metin, { aralik: (i) => (i === yer && uzun !== null ? uzun : aralik), son: "Enter", sonekAraligi: aralik }));
          assert.deepEqual(k.okutmalar, [], ad);
          assert.equal(k.kutu, metin, `${ad}: kutuda`);
          assert.equal(k.kararlar[k.kararlar.length - 1].yut, false, `${ad}: Enter geçer`);
          assert.ok(okutmaOrtalamasi(yaz(metin, { aralik: (i) => (i === yer && uzun !== null ? uzun : aralik) }).map((g) => g.zaman)) > ARALIK_UST_MS, ad);
        }
      }
    }
  }
});

test("dize biçiminde sayı kutusu (type=number, inputmode numeric / decimal): en az 6 karakterlik her metin okutma; öbür kutular yalnız 8, 12, 13 hane", () => {
  assert.equal(sayiKutusu({ tur: "number" }), true);
  assert.equal(sayiKutusu({ tur: "NUMBER" }), true);
  assert.equal(sayiKutusu({ tur: "text", kip: "numeric" }), true);
  assert.equal(sayiKutusu({ tur: "text", kip: "decimal" }), true);
  assert.equal(sayiKutusu({ tur: "text" }), false);
  assert.equal(sayiKutusu({ tur: "search", kip: "search" }), false);
  assert.equal(sayiKutusu({}), false, "çok satırlı alan");
  const adet = { tur: "number" };
  for (const kod of ["965432", "196385074", "14006381333931", "AB-123", "ABC-12345-X", EAN13, "96385074", " 965432 "]) {
    assert.equal(kutudaMetinOkutmasi("insertText", kod, adet), true, `adet ${kod}`);
    assert.equal(kutudaMetinOkutmasi("insertText", kod, { tur: "text", kip: "decimal" }), true, `miktar ${kod}`);
  }
  assert.equal(kutudaMetinOkutmasi("insertText", "12345", adet), false, "5 karakter: okutma değil");
  assert.equal(kutudaMetinOkutmasi("insertText", "12", adet), false, "pano önerisiyle kısa sayı");
  assert.equal(kutudaMetinOkutmasi("insertText", "1234\n5678", adet), false);
  assert.equal(kutudaMetinOkutmasi("insertFromPaste", "965432", adet), false, "yapıştırma okutma değil");
  assert.equal(kutudaMetinOkutmasi("insertText", "965432", { tur: "number", isaretli: true }), false, "işaretli sayı kutusu");
  assert.equal(kutudaMetinOkutmasi("insertText", "965432", { tur: "text", kip: "tel" }), false, "telefon kipi");
  // Öbür yazı kutuları (arama, not): yalnız 8, 12, 13 haneli sayı
  for (const tur of ["text", "search", null]) {
    for (const kod of ["965432", "196385074", "14006381333931", "AB-123", "towels"]) assert.equal(kutudaMetinOkutmasi("insertText", kod, { tur }), false, `${tur} ${kod}`);
    for (const kod of [EAN13, "96385074", "036000291452"]) assert.equal(kutudaMetinOkutmasi("insertText", kod, { tur }), true, `${tur} ${kod}`);
  }
  assert.equal(kutudaMetinOkutmasi("insertText", EAN13, { tur: "tel" }), false);
});

test("okutma kutusu odağı yalnız boşluktan ve dokunarak geçilen düğmeden geri alır: Tab ile kutudan çıkılır (klavye tuzağı yok)", () => {
  for (const giris of ["isaretci", null] as const) assert.equal(odakGeriAlinsinMi("bos", giris, false), true, `boşluk ${giris}`);
  assert.equal(odakGeriAlinsinMi("bos", "klavye", true), true, "Enter'la kaydedilen adet kutusu kayboldu");
  assert.equal(odakGeriAlinsinMi("bos", "klavye", false), false, "klavyeyle basılan düğme kayboldu (Daha fazla): kişi yerini yitirmez");
  /** Odağın nereden kaçtığı yalnız boşlukta sorulur */
  const geriAlinir = (hedef: OdakHedefi, giris: SonGiris) => {
    const sonuc = odakGeriAlinsinMi(hedef, giris, false);
    assert.equal(odakGeriAlinsinMi(hedef, giris, true), sonuc, hedef);
    return sonuc;
  };
  assert.equal(geriAlinir("dugme", "isaretci"), true, "dokunulan düğmenin işi olur, odak kutuya döner");
  assert.equal(geriAlinir("dugme", "klavye"), false, "Tab ile gelinen düğme (ör. Bitir) odakta kalır");
  assert.equal(geriAlinir("dugme", null), false);
  assert.equal(geriAlinir("kendi-dugmesi", "klavye"), false, "kutunun klavye düğmesi");
  assert.equal(geriAlinir("kendi-dugmesi", "isaretci"), false);
  assert.equal(geriAlinir("pencerede", "isaretci"), false);
  assert.equal(geriAlinir("diger", "isaretci"), false, "başka yazı kutusu");
  assert.equal(geriAlinir("secici", "isaretci"), false, "açılan seçici");
  assert.deepEqual([geriAlinir("zemin", "isaretci"), geriAlinir("zemin", "klavye")], [true, false], "sayfada boş yere dokunuldu; İçeriğe atla bağlantısı");
});

test("ekran odağı isteyince: seçimini bitiren seçiciden ve düğmeden alınır; klavyeyle gezinenden, yazı kutusundan ve pencereden alınmaz", () => {
  for (const hedef of ["secici", "dugme", "zemin"] as const) assert.deepEqual([odakIstenince(hedef, "isaretci"), odakIstenince(hedef, null), odakIstenince(hedef, "klavye")], [true, true, false], hedef);
  for (const giris of ["isaretci", "klavye", null] as const) {
    assert.equal(odakIstenince("bos", giris), true);
    for (const hedef of ["diger", "pencerede", "kendi-dugmesi"] as const) assert.equal(odakIstenince(hedef, giris), false, hedef);
  }
});

test("kutu açılınca odağı alır; yalnız seçimini klavyeyle yapanı seçiciden çıkarmaz", () => {
  for (const giris of ["isaretci", "klavye", null] as const) {
    for (const hedef of ["bos", "zemin", "dugme", "diger"] as const) assert.equal(odakAcilista(hedef, giris), true, `${hedef} ${giris}`);
    assert.equal(odakAcilista("secici", giris), giris !== "klavye");
  }
});

// ── Biçim ve sağlama hanesi ───────────────────────────────────────────────────────────────────────────────────

// ── Beşinci tur (KP-47a): işlenme saatindeki sessizliğe pay (SESSIZLIK_PAYI_MS) ──────────────────────────────────

/**
 * `sonra`ıncı karakterden sonra `ms` takılma, öbür aralıklar `akis`; takılmaya kadar tuşlar damgadan `gecikme` ms, takılmadan
 * sonra `gecikme + ek` ms sonra işlenir (Android'de takılmadan sonra giriş gecikmesi büyür). `son`: Enter ya da Tab, son
 * karakterden `akis` ms sonra
 */
const gecikmesiBuyuyen = (kod: string, sonra: number, ms: number, akis: number, gecikme: number, ek: number, son?: "Enter" | "Tab") =>
  yaz(kod, { aralik: (i) => (i === sonra ? ms : akis), son, sonekAraligi: akis }).map((g, i) => ({ ...g, islenme: g.zaman + gecikme + (i >= sonra ? ek : 0) }));

test("95 ms takılma + 10 ms ek giriş gecikmesi kodu bölmez: Enter'lı, Tab'lı ve son eksiz; 6, 8, 13, 14 karakter; ilk, orta, sondan bir önceki karakterden sonra", () => {
  for (const kod of ["965432", "96385074", EAN13, "14006381333931"]) {
    const n = [...kod].length;
    for (const sonra of [1, Math.floor(n / 2), n - 1]) {
      for (const [ms, akis] of [
        [95, 10],
        [95, 20],
        [95, 0],
        [90, 10],
        [75, 20],
      ] as const) {
        for (const son of ["Enter", "Tab", undefined] as const) {
          const ad = `${kod}, ${sonra}. karakterden sonra ${ms}/${akis} ms, gecikme 20 → 30 ms, ${son ?? "son eksiz"}`;
          const olaylar = gecikmesiBuyuyen(kod, sonra, ms, akis, 20, 10, son);
          // Sayfanın gördüğü sessizlik (işlenme aralığı) SESSIZLIK_MS'yi geçer, damga aralığı KOPMA_MS'nin altında kalır
          assert.ok(olaylar[sonra].islenme! - olaylar[sonra - 1].islenme! > SESSIZLIK_MS || ms + 10 <= SESSIZLIK_MS, ad);
          const k = sur(olaylar, Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
          assert.deepEqual(k.okutmalar, [kod], ad);
          assert.deepEqual(k.sonekler, [son === "Enter" ? "enter" : son === "Tab" ? "tab" : "yok"], ad);
          assert.equal(k.kutu, "1", `${ad}: adet '1' kalır`);
          if (son) assert.equal(k.kararlar[k.kararlar.length - 1].yut, true, `${ad}: form gönderilmez, odak kaymaz`);
        }
      }
    }
  }
});

test("pay sınırı: zamanlayıcı son karakterin işlenmesinden SESSIZLIK_MS + SESSIZLIK_PAYI_MS sonra çalışır; 1 ms önce dizi sürer", () => {
  assert.equal(SESSIZLIK_PAYI_MS, 50);
  const a = new OkutmaAlgilayici();
  for (const g of gecikmeli(yaz("965432", { bas: 0, aralik: 10 }), 20)) a.tus(g);
  const sonIslenme = 50 + 20;
  assert.equal(a.sessizlikZamani, sonIslenme + SESSIZLIK_MS + SESSIZLIK_PAYI_MS);
  assert.deepEqual(a.sessizlik(sonIslenme + SESSIZLIK_MS), { yut: false }, "eski eşikte (100 ms) dizi sürer");
  assert.deepEqual(a.sessizlik(sonIslenme + SESSIZLIK_MS + SESSIZLIK_PAYI_MS - 1), { yut: false }, "1 ms önce dizi sürer");
  assert.equal(a.sessizlik(sonIslenme + SESSIZLIK_MS + SESSIZLIK_PAYI_MS).okutma?.kod, "965432");
  // Takılmadan sonraki ek gecikme: işlenme aralığı 95 + ek; 149'a kadar kod bütün, 150'de bölünür (6 karakter, ilk karakterden sonra)
  const ad = (ek: number) => sur(gecikmesiBuyuyen("965432", 1, 95, 10, 20, ek, "Enter"), Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
  for (const ek of [0, 10, 30, 54]) {
    assert.deepEqual(ad(ek).okutmalar, ["965432"], `ek ${ek} ms`);
    assert.equal(ad(ek).kutu, "1", `ek ${ek} ms`);
  }
  const bolunen = ad(SESSIZLIK_MS + SESSIZLIK_PAYI_MS - 95);
  assert.deepEqual(bolunen.okutmalar, [], "kalan kısıt: ilk hane tek başına kesinleşir, kalan 5 karakter kısa");
  assert.equal(bolunen.kutu, "1965432");
  // Takılmanın kendisi KOPMA_MS'yi geçerse (damga aralığı 101) pay bir şey değiştirmez: kopma damgada
  assert.deepEqual(sur(gecikmesiBuyuyen(EAN13, 7, KOPMA_MS + 1, 10, 20, 0, "Enter")).okutmalar, [EAN13.slice(0, 7), EAN13.slice(7)]);
});

test("pay insan yazımını okutma saydırmaz, yutma ve geç son ek kurallarıyla çakışmaz", () => {
  // İnsan yazımı (40-60 ms, tek 90-100 ms ara) değişken giriş gecikmesiyle de kutuya düşer, Enter geçer
  for (const aralik of [40, 50, 60]) {
    for (const uzun of [90, 95, KOPMA_MS]) {
      for (const n of [6, 8, 13]) {
        const metin = "4006381333931".slice(0, n);
        const ad = `${n} karakter ${aralik} ms, tek ${uzun} ms`;
        const k = sur(gecikmesiBuyuyen(metin, Math.floor(n / 2), uzun, aralik, 20, 10, "Enter"));
        assert.deepEqual(k.okutmalar, [], ad);
        assert.equal(k.kutu, metin, ad);
        assert.equal(k.yutulan, 0, `${ad}: hiçbir karakter yutulmaz`);
        assert.equal(k.kararlar[k.kararlar.length - 1].yut, false, `${ad}: Enter geçer`);
      }
    }
  }
  // Hızlı yuvarlamada yutulan karakter pay kadar geç, ama geri yazılır
  const y = new OkutmaAlgilayici();
  y.tus({ key: "t", zaman: 0 });
  y.tus({ key: "h", zaman: 15 });
  assert.equal(y.tus({ key: "e", zaman: 30 }).yut, true);
  assert.deepEqual(y.sessizlik(30 + SESSIZLIK_MS), { yut: false });
  assert.equal(y.sessizlik(30 + SESSIZLIK_MS + SESSIZLIK_PAYI_MS).geriYaz, "e");
  // Son eksiz okutmadan sonra 100-150 ms arasında işlenen Enter (zamanlayıcıdan önce): damgası KOPMA_MS'yi geçse de
  // geçmese de okutmanın son ekidir, yutulur
  for (const sonekAraligi of [KOPMA_MS - 10, KOPMA_MS + 20]) {
    const olaylar = yaz(EAN13, { bas: 0, aralik: 5 });
    const son = sonZaman(olaylar);
    const k = sur([...olaylar, { key: "Enter", zaman: son + sonekAraligi, islenme: son + 130 }], Number.POSITIVE_INFINITY, new OkutmaAlgilayici(), "1");
    assert.deepEqual(k.okutmalar, [EAN13], `Enter ${sonekAraligi} ms sonra`);
    assert.equal(k.kutu, "1");
    assert.equal(k.kararlar[k.kararlar.length - 1].yut, true, `Enter ${sonekAraligi} ms sonra yutulur`);
  }
  // Geç son ek süresi kesinleşmeden sayılır: kesinleşme + GEC_SONEK_MS içindeki Enter yutulur, sonrası geçer
  const olaylar = yaz(EAN13, { bas: 0, aralik: 5 });
  const son = sonZaman(olaylar);
  const kesin = son + SESSIZLIK_MS + SESSIZLIK_PAYI_MS;
  const b = new OkutmaAlgilayici();
  for (const g of olaylar) b.tus(g);
  assert.equal(b.sessizlik(kesin).okutma?.kod, EAN13);
  assert.equal(b.tus({ key: "Enter", zaman: kesin + GEC_SONEK_MS }).yut, true);
  const c = new OkutmaAlgilayici();
  for (const g of olaylar) c.tus(g);
  c.sessizlik(kesin);
  assert.equal(c.tus({ key: "Enter", zaman: kesin + GEC_SONEK_MS + 1 }).yut, false);
});

test("GS1 sağlama hanesi: bilinen örnekler", () => {
  assert.equal(gs1SaglamaHanesi("400638133393"), 1);
  assert.equal(gs1SaglamaHanesi("9638507"), 4);
  assert.equal(gs1SaglamaHanesi("03600029145"), 2);
  assert.equal(gs1SaglamaHanesi("616100000000"), 2);
  // Sağlama hanesi 0: toplam 10'un katı (gerçek etiketlerin onda biri)
  assert.equal(gs1SaglamaHanesi("400000000002"), 0);
  assert.equal(gs1SaglamaHanesi("1234567"), 0);
  assert.equal(gs1SaglamaHanesi("01234565000"), 0);
  assert.equal(gs1Tutar("4000000000020"), true);
  assert.equal(gs1Tutar("4000000000021"), false);
  assert.equal(gs1Tutar(EAN13), true);
  assert.equal(gs1Tutar(EAN13_BOZUK), false);
  assert.equal(gs1Tutar("12a4"), false);
});

test("EAN-13: doğru kabul, yanlış sağlama reddedilir (okunamadı)", () => {
  assert.deepEqual(barkodCoz(EAN13), { tamam: true, kod: EAN13, bicim: "ean_13" });
  assert.deepEqual(barkodCoz("6161000000002"), { tamam: true, kod: "6161000000002", bicim: "ean_13" });
  assert.deepEqual(barkodCoz(EAN13_BOZUK), { tamam: false, kod: EAN13_BOZUK, neden: "saglama", bicim: "ean_13" });
  // Sağlama hanesi 0 olan EAN-13 kabul edilir
  assert.deepEqual(barkodCoz("4000000000020"), { tamam: true, kod: "4000000000020", bicim: "ean_13" });
  // Komşu iki hanenin yer değiştirmesi (en sık okuma / yazma hatası) yakalanır
  assert.equal(barkodCoz("4006381339331").tamam, false);
});

test("EAN-8: doğru kabul, yanlış reddedilir", () => {
  assert.deepEqual(barkodCoz("96385074"), { tamam: true, kod: "96385074", bicim: "ean_8" });
  assert.deepEqual(barkodCoz("96385075"), { tamam: false, kod: "96385075", neden: "saglama", bicim: "ean_8" });
  // Sağlama hanesi 0
  assert.deepEqual(barkodCoz("12345670"), { tamam: true, kod: "12345670", bicim: "ean_8" });
});

test("UPC-A: doğru kabul, yanlış reddedilir", () => {
  assert.deepEqual(barkodCoz("036000291452"), { tamam: true, kod: "036000291452", bicim: "upc_a" });
  assert.deepEqual(barkodCoz("036000291453"), { tamam: false, kod: "036000291453", neden: "saglama", bicim: "upc_a" });
  // Sağlama hanesi 0
  assert.deepEqual(barkodCoz("012345000010"), { tamam: true, kod: "012345000010", bicim: "upc_a" });
});

test("UPC-E: dört genişletme kuralı, sağlama genişletilmiş UPC-A'dan", () => {
  // Son veri hanesi 0–2
  assert.equal(upcEGenislet("04252614"), "042100005264");
  // 3
  assert.equal(upcEGenislet("01234531"), "012300000451");
  // 4
  assert.equal(upcEGenislet("01234543"), "012340000053");
  // 5–9
  assert.equal(upcEGenislet("01234565"), "012345000065");
  assert.equal(upcEGenislet("21234565"), null, "sayı sistemi yalnız 0 ya da 1");
  assert.equal(upcEGenislet("0123456"), null);
  for (const kod of ["04252614", "01234531", "01234543", "01234565"]) assert.equal(gs1Tutar(upcEGenislet(kod)!), true, kod);
  assert.equal(upcETutar("04252614"), true);
  assert.equal(upcETutar("04252615"), false);
  // EAN-8 sağlaması tutmayan ama UPC-E sağlaması tutan kod UPC-E'dir
  assert.deepEqual(barkodCoz("04252614"), { tamam: true, kod: "04252614", bicim: "upc_e", upcA: "042100005264" });
  // İkisi birden tutarsa EAN-8 (kod metni aynı)
  assert.equal(gs1Tutar("01234565"), true);
  assert.equal(barkodCoz("01234565").tamam && barkodCoz("01234565").bicim, "ean_8");
  // Hiçbiri tutmazsa okunamadı (0/1 ile başlıyorsa UPC-E sayılır)
  assert.deepEqual(barkodCoz("04252615"), { tamam: false, kod: "04252615", neden: "saglama", bicim: "upc_e" });
});

test("Code 128 / diğer: dış sağlama hanesi yok, olduğu gibi kabul; AIM kimliği biçimi söyler", () => {
  assert.deepEqual(barkodCoz("MC-TWL-0042"), { tamam: true, kod: "MC-TWL-0042", bicim: "diger" });
  assert.deepEqual(barkodCoz("123456"), { tamam: true, kod: "123456", bicim: "diger" }, "6 haneli sayı EAN/UPC değil");
  assert.deepEqual(barkodCoz("12345678901234"), { tamam: true, kod: "12345678901234", bicim: "diger" });
  // AIM kimliği: ]C0 Code 128 (8, 12, 13 haneli sayı da olsa sağlama aranmaz), ]E0 EAN/UPC
  assert.deepEqual(barkodCoz("]C0" + EAN13_BOZUK), { tamam: true, kod: EAN13_BOZUK, bicim: "code_128" });
  assert.deepEqual(barkodCoz("]E0" + EAN13), { tamam: true, kod: EAN13, bicim: "ean_13" });
  assert.equal(barkodCoz("]E0" + EAN13_BOZUK).tamam, false);
  assert.equal(barkodCoz("]E0ABC123").tamam, false, "EAN simgesinde harf olmaz");
  assert.deepEqual(barkodCoz("]E4" + "96385074"), { tamam: true, kod: "96385074", bicim: "ean_8" });
});

test("geçersiz metin: boş, yalnız boşluk, çok uzun, denetim karakterli", () => {
  assert.deepEqual(barkodCoz(""), { tamam: false, kod: "", neden: "gecersiz" });
  assert.deepEqual(barkodCoz("   "), { tamam: false, kod: "", neden: "gecersiz" });
  assert.equal(barkodCoz("x".repeat(81)).tamam, false);
  assert.equal(barkodCoz("x".repeat(80)).tamam, true);
  assert.equal(barkodCoz("12\u000734").tamam, false);
  assert.deepEqual(barkodCoz(`  ${EAN13}\r`), { tamam: true, kod: EAN13, bicim: "ean_13" }, "baştaki ve sondaki boşluk atılır");
});

// ── İşleyici: sağlama ve susturma ────────────────────────────────────────────────────────────────────────────

test("işleyici: okundu, okunamadı ve susturuldu; susturma 1500 ms son kabulden sayılır", () => {
  assert.equal(TEKRAR_SUSTURMA_MS, 1500);
  const i = new OkutmaIsleyici();
  assert.deepEqual(i.isle(EAN13, "okuyucu", 1000), { tur: "okundu", okutma: { kod: EAN13, bicim: "ean_13", kaynak: "okuyucu", zaman: 1000 } });
  assert.deepEqual(i.isle(EAN13, "okuyucu", 1800), { tur: "susturuldu", kod: EAN13 });
  assert.deepEqual(i.isle(EAN13, "metin", 2499), { tur: "susturuldu", kod: EAN13 }, "susturulan tekrar süreyi uzatmaz ama kaynak fark etmez");
  assert.equal(i.isle(EAN13, "okuyucu", 2500).tur, "okundu");
  // Başka kod araya girince aynı kod yeniden sayılır
  assert.equal(i.isle("96385074", "okuyucu", 2600).tur, "okundu");
  assert.equal(i.isle(EAN13, "okuyucu", 2700).tur, "okundu");
  // Okunamayan susturulmaz ve susturma hafızasını değiştirmez
  assert.deepEqual(i.isle(EAN13_BOZUK, "elle", 2800), { tur: "okunamadi", hata: { kod: EAN13_BOZUK, neden: "saglama", bicim: "ean_13", kaynak: "elle", zaman: 2800 } });
  assert.equal(i.isle(EAN13_BOZUK, "elle", 2801).tur, "okunamadi");
  assert.equal(i.isle(EAN13, "okuyucu", 2900).tur, "susturuldu");
  // UPC-E'nin UPC-A karşılığı sonuçta
  const u = i.isle("04252614", "okuyucu", 3000);
  assert.ok(u.tur === "okundu" && u.okutma.upcA === "042100005264");
});

test("işleyici: susturma kapatılabilir (sayımda aynı ürünü art arda saymak) ve hafızası silinebilir", () => {
  const i = new OkutmaIsleyici({ tekrarSustur: false });
  assert.equal(i.isle(EAN13, "okuyucu", 0).tur, "okundu");
  assert.equal(i.isle(EAN13, "okuyucu", 10).tur, "okundu");
  i.tekrarSustur = true;
  assert.equal(i.isle(EAN13, "okuyucu", 20).tur, "susturuldu");
  i.unut();
  assert.equal(i.isle(EAN13, "okuyucu", 30).tur, "okundu");
});

// ── Etkinlik: yalnız perakende şubede ────────────────────────────────────────────────────────────────────────

const tuzla = { id: "tuzla", kind: "fiziksel" as const, active: true, features: ["karaoke", "siparis", "garson", "yemek_karti", "site"], businessType: "kafe" };
const marina = { id: "marina", kind: "fiziksel" as const, active: true, features: null, businessType: null };
const magaza = { id: "nairobi", kind: "fiziksel" as const, active: true, features: ["barkod", "stok", "sayim"], businessType: "perakende", sector: "ev_yasam", country: "KE" };
const online = { id: "online", kind: "online" as const, active: true, features: null };

test("okuyucuEtkin: yalnız perakende ve barkod / sayım / mal kabul özelliklerinden biri açık şubede", () => {
  assert.equal(okuyucuEtkin(magaza), true);
  assert.equal(okuyucuEtkin({ ...magaza, features: ["malkabul"] }), true);
  assert.equal(okuyucuEtkin({ ...magaza, features: ["sayim"] }), true);
  assert.equal(okuyucuEtkin({ ...magaza, features: ["stok", "iade"] }), false, "okutan özellik kapalı");
  assert.equal(okuyucuEtkin({ ...magaza, features: [] }), false);
  assert.equal(okuyucuEtkin({ ...magaza, active: false }), false, "pasif şube");
  assert.equal(okuyucuEtkin(tuzla), false, "kafe");
  assert.equal(okuyucuEtkin(marina), false, "tipi okunmamış satır kafe sayılır");
  // Kafede perakende kimliği yazılmış olsa da (olmamalı) kafe şubesinde etkin değil
  assert.equal(okuyucuEtkin({ ...tuzla, features: ["barkod", "sayim"] }), false);
  assert.equal(okuyucuEtkin(online), false);
  assert.equal(okuyucuEtkin(null), false);
  assert.equal(okuyucuEtkin(undefined), false);
});

test("okuyucuKapsamdaEtkin: Tümü'de, kafe şubesinde ve kütükte olmayan kapsamda false", () => {
  const subeler = [tuzla, marina, magaza, online];
  assert.equal(okuyucuKapsamdaEtkin(ALL_BRANCHES, subeler), false);
  assert.equal(okuyucuKapsamdaEtkin("tuzla", subeler), false);
  assert.equal(okuyucuKapsamdaEtkin("marina", subeler), false);
  assert.equal(okuyucuKapsamdaEtkin("online", subeler), false);
  assert.equal(okuyucuKapsamdaEtkin("yok", subeler), false);
  assert.equal(okuyucuKapsamdaEtkin("nairobi", subeler), true);
});

// ── Metinler ─────────────────────────────────────────────────────────────────────────────────────────────────

test("metinler iki dilde, aynı anahtarlarla; tanınmayan dil Türkçe; başlıkta sonda nokta yok", () => {
  assert.deepEqual(Object.keys(BARKOD_METINLERI.tr).sort(), Object.keys(BARKOD_METINLERI.en).sort());
  for (const dil of ["tr", "en"] as const) for (const [ad, metin] of Object.entries(BARKOD_METINLERI[dil])) {
    assert.ok(metin.trim().length > 0, `${dil}.${ad}`);
    assert.doesNotMatch(metin, /\.$/, `${dil}.${ad}`);
  }
  assert.equal(barkodMetinleri("en").kutuAdi, "Scan barcode");
  assert.equal(barkodMetinleri("sw").kutuAdi, "Barkod okut");
  assert.equal(okunamadiMetni("saglama", "en"), "Couldn't read the barcode. Scan it again");
  assert.equal(okunamadiMetni("gecersiz", "en"), "That isn't a barcode. Scan again");
  assert.equal(okunamadiMetni("gecersiz", "tr"), "Bu bir barkod değil, yeniden okutun");
});
