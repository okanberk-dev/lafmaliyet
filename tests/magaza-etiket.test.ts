// Raf ve ürün etiketi (KP-52; docs/PERAKENDE-KATALOG.md › Etiket), veritabanısız: sağlama hanesi ve mağaza içi kod, simge
// seçimi (çizilen barkod gerçek okuyucuyla, etiketin tamamı çizilip okunur), yerleşim ve kısaltma, sayfa ve başlangıç, fiyatın
// PDF'te şubenin biçimiyle durması, eski fiyatı üstü çizili indirim etiketi (kapalıyken dosya bayt bayt aynı), istek sınırları, metinler, özelliğin durumunun kasaya giden profili değiştirmemesi.
// Çalıştırma: npx tsx --test tests/magaza-etiket.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { decodePDFRawStream, PDFDocument, PDFRawStream } from "pdf-lib";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";

import { kasaProfili } from "../src/lib/asilpos/profil";
import { barkodDenkleri, gs1Tutar } from "../src/lib/gs1";
import {
  barkodCizimi,
  cizilmemeNedeni,
  ean13Yap,
  ETIKET_BOYLARI,
  ETIKET_EN_COK,
  ETIKET_KAGITLARI,
  etiketinYeri,
  etiketIstegiOku,
  etiketKisalir,
  etiketMetni,
  etiketYerlesimi,
  etiketYuzdesi,
  indirimdeMi,
  kisalt,
  KOPYA_EN_COK,
  MAGAZA_ICI_BLOKLARI,
  mm,
  modulGenisligi,
  nitelikKisalt,
  ortadanKisalt,
  satirlaraBol,
  sayfadaEtiket,
  sayfaSayisi,
  sonrakiMagazaIci,
  yazilabilir,
  type BarkodCizimi,
  type Cizgi,
  type Etiket,
  type A4Boyu,
  type EtiketBoyu,
  type Olcer,
} from "../src/lib/perakende/etiket";
import { fiyatAdimi, yuzdeIleYuvarla } from "../src/lib/perakende/urun-ekrani";
import { yaziEni } from "../src/lib/perakende/etiket-yazi";
import { etiketBirimi, etiketDosyaAdi, etiketMetinleri } from "../src/lib/perakende/etiket-metin";
import { fiyatMetni, hataMetni } from "../src/lib/perakende/urun-metin";
import { OZELLIK_KATALOGU, ozellikBilgisi } from "../src/lib/sube-tipi";
import { etiketPdf } from "../src/server/perakende/etiket-pdf";
import { loadFonts } from "../src/server/vardiya/pdf";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const AN = new Date("2026-12-22T09:00:00Z");
/** Kaba ölçer: harf başına yarım kare (yerleşim kuralları gerçek yazı tipine bağlı değil) */
const OLC: Olcer = (m, kalin, boy) => [...m].length * boy * (kalin ? 0.58 : 0.55);
const etiket = (x: Partial<Etiket> = {}): Etiket => ({ ad: "Örnek Ürün", nitelik: "Beige · 200x220", fiyat: "1,250 KES", birim: "", barkod: "4006381333931", ...x });
const cizim = (kod: string): BarkodCizimi => {
  const c = barkodCizimi(kod);
  assert.ok(c.simge, `${kod} çizilir`);
  return c as BarkodCizimi;
};

// ---------------------------------------------------------------- Mağaza içi kod

test("mağaza içi kod: 20-29 öneki, doğru sağlama hanesi; sıra ilerler, dolan bloktan sonraki önek", () => {
  assert.equal(ean13Yap("400638133393"), "4006381333931");
  assert.throws(() => ean13Yap("40063813339"), /12 hane/);
  assert.equal(sonrakiMagazaIci({}), "2000000000015");
  assert.equal(sonrakiMagazaIci({ "2000": 1 }), "2000000000022");
  assert.equal(sonrakiMagazaIci({ "2000": 99_999_999 }), ean13Yap("210000000001"));
  assert.equal(sonrakiMagazaIci({ "2000": 99_999_999, "2100": 41 }), ean13Yap("210000000042"));
  assert.equal(sonrakiMagazaIci(Object.fromEntries(MAGAZA_ICI_BLOKLARI.map((b) => [b, 99_999_999]))), null);
  const goruldu = new Set<string>();
  let sira = 0;
  for (let i = 0; i < 1500; i++) {
    const kod = sonrakiMagazaIci({ "2000": sira })!;
    assert.ok(/^2\d{12}$/.test(kod) && gs1Tutar(kod), kod);
    assert.equal(barkodCizimi(kod).simge, "ean_13");
    goruldu.add(kod);
    sira = Number(kod.slice(4, 12));
  }
  assert.equal(goruldu.size, 1500, "hiçbiri yinelenmez");
});

// ---------------------------------------------------------------- Simge

test("simge: EAN-13, UPC-A ve EAN-8 kendi simgesiyle; başka kod Code 128; sağlaması tutmayan 8, 12, 13 hane hiç çizilmez", () => {
  assert.equal(barkodCizimi("4006381333931").simge, "ean_13");
  assert.equal(barkodCizimi("036000291452").simge, "upc_a");
  assert.equal(barkodCizimi("96385074").simge, "ean_8");
  for (const k of ["MC-0123", "12345", "1234567890", "10614141000415", "A.B/C+1"]) assert.equal(barkodCizimi(k).simge, "code_128", k);
  for (const k of ["4006381333932", "036000291453", "96385070"]) assert.deepEqual(barkodCizimi(k), { simge: null, neden: "saglama" }, k);
  assert.deepEqual(barkodCizimi(null), { simge: null, neden: "yok" });
  assert.deepEqual(barkodCizimi(""), { simge: null, neden: "yok" });
  for (const k of ["ŞAL-1", "MC 01", "]C1ABC", "A\tB"]) assert.deepEqual(barkodCizimi(k), { simge: null, neden: "karakter" }, k);
  // Boya göre: uzun metin küçük etikete sığmaz, büyüğüne sığar
  assert.equal(cizilmemeNedeni("ABCDEFGH-123456", "kucuk"), "uzun");
  assert.equal(cizilmemeNedeni("ABCDEFGH-123456", "orta"), null);
  assert.equal(cizilmemeNedeni("X".repeat(60), "orta"), "uzun");
});

test("çizgiler: modül en az 0,25 mm, EAN-13'te sessiz alan solda 11, sağda 7 modül; her boyda sığar ve etiketin içinde kalır", () => {
  for (const boy of ETIKET_BOYLARI) {
    for (const kod of ["4006381333931", "036000291452", "96385074", "2000000000015"]) {
      const c = cizim(kod);
      const g = modulGenisligi(c, boy);
      assert.ok(g !== null && g >= mm(0.254) - 1e-9, `${boy} ${kod}: ${g}`);
      const kose = etiketinYeri(1, boy).x;
      const cubuk = etiketYerlesimi(etiket({ barkod: kod }), boy, OLC, kose).filter((x) => x.tur === "cubuk");
      const sol = Math.min(...cubuk.map((x) => x.x));
      const sag = Math.max(...cubuk.map((x) => x.x + (x.tur === "cubuk" ? x.en : 0)));
      assert.ok(sol >= c.sessiz[0] * g - 0.13, `${boy} ${kod}: solda sessiz alan`);
      assert.ok(mm(ETIKET_KAGITLARI[boy].en) - sag >= c.sessiz[1] * g - 0.13, `${boy} ${kod}: sağda sessiz alan`);
      // Çubuk 600 nokta/inç yazıcının noktasından başlar
      for (const x of cubuk) assert.ok(Math.abs((x.x + kose) / 0.12 - Math.round((x.x + kose) / 0.12)) < 1e-6);
    }
  }
  assert.equal(cizim("4006381333931").moduller.length, 95);
  assert.deepEqual(cizim("4006381333931").sessiz, [11, 7]);
  assert.equal(cizim("96385074").moduller.length, 67);
});

/** Etiketi 600 nokta/inç resme çizer (yalnız çubuklar; yazı çubuklara değmediği ayrı denetlenir) ve kameranın okuyucusuyla okur */
async function oku(e: Etiket, boy: A4Boyu) {
  const k = ETIKET_KAGITLARI[boy];
  const px = (v: number) => Math.round(v / 0.12);
  const [w, h] = [px(mm(k.en)), px(mm(k.boy))];
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (const c of etiketYerlesimi(e, boy, OLC)) {
    if (c.tur !== "cubuk") continue;
    for (let y = px(c.y); y < px(c.y + c.boy); y++) for (let x = px(c.x); x < px(c.x + c.en); x++) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
  }
  return readBarcodes({ data, width: w, height: h, colorSpace: "srgb" } as ImageData, { tryHarder: true });
}

test("okuyucu: çizilen barkod kayıtlı kodun kendisi ya da denk yazımı olarak okunur, başka bir şey okunmaz", async () => {
  const wasm = readFileSync(join(root, "node_modules/zxing-wasm/dist/reader/zxing_reader.wasm"));
  prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer } });
  const kodlar = ["4006381333931", "8680000000013", "2000000000015", "0036000291452", "036000291452", "96385074", "MC-0123", "12345", "1234567890", "10614141000415", "A1b2C3", "ab~!#1"];
  // On ilk hanenin on ayrı dizilişi
  for (let i = 0; i < 10; i++) kodlar.push(ean13Yap(`${i}59012341234`.slice(0, 12)));
  for (const boy of ETIKET_BOYLARI) {
    for (const kod of kodlar) {
      if (cizilmemeNedeni(kod, boy) === "uzun") continue;
      const r = await oku(etiket({ barkod: kod }), boy);
      assert.equal(r.length, 1, `${boy} ${kod}: tek barkod`);
      assert.ok(r[0].text === kod || barkodDenkleri(kod).includes(r[0].text), `${boy} ${kod}: ${r[0].text}`);
      assert.equal(/^Code128$/.test(r[0].format.replace(/[^A-Za-z0-9]/g, "")), cizim(kod).simge === "code_128", `${kod}: ${r[0].format}`);
    }
    for (const kod of ["4006381333932", "ŞAL-1", null]) assert.deepEqual(await oku(etiket({ barkod: kod }), boy), [], `${boy} ${kod}: çizgi yok`);
  }
});

test("çizilemeyen kod yazıyla durur; barkodsuz ürünün etiketinde ad, nitelik ve fiyat", () => {
  const yazilar = (c: Cizgi[]) => c.flatMap((x) => (x.tur === "yazi" ? [x.metin] : []));
  for (const boy of ETIKET_BOYLARI) {
    assert.ok(yazilar(etiketYerlesimi(etiket({ barkod: "4006381333932" }), boy, OLC)).includes("4006381333932"));
    const yok = etiketYerlesimi(etiket({ ad: "Kupa", nitelik: "Mavi", barkod: null }), boy, OLC);
    assert.deepEqual(yazilar(yok).sort(), ["1,250 KES", "Kupa", "Mavi"]);
    assert.ok(yok.every((x) => x.tur === "yazi"));
    assert.deepEqual(yazilar(etiketYerlesimi(etiket(), boy, OLC)).filter((x) => /^\d+$/.test(x)), ["4", "006381", "333931"], "hanelerin tamamı yazar");
  }
});

// ---------------------------------------------------------------- Yazı ve yerleşim

test("ad: olduğu gibi basılır, satırlara bölünür, sığmayan ortasından '…' ile kısalır; büyük küçük harfi değişmez", () => {
  const en = (m: string) => [...m].length;
  assert.deepEqual(satirlaraBol("Duvet Cover Set", 20, 2, en), ["Duvet Cover Set"]);
  assert.deepEqual(satirlaraBol("Duvet Cover Set", 11, 2, en), ["Duvet Cover", "Set"]);
  assert.deepEqual(satirlaraBol("İĞNE oyalı ŞAL takımı", 10, 2, en), ["İĞNE oyalı", "ŞAL takımı"]);
  assert.deepEqual(satirlaraBol("aaaa bbbb cccc dddd", 9, 2, en), ["aaaa bbbb", "cccc dddd"]);
  assert.deepEqual(satirlaraBol("aaaa bbbb cccc dddd eeee", 9, 2, en), ["aaaa bbbb", "cccc…eeee"], "başı ve sonu kalır");
  assert.equal(ortadanKisalt("abcdefghij", 5, en), "ab…ij");
  assert.equal(ortadanKisalt("abcde", 5, en), "abcde");
  assert.deepEqual(satirlaraBol("abcdefghij", 4, 3, en), ["abcd", "efgh", "ij"], "boşluksuz uzun sözcük harften bölünür");
  assert.deepEqual(satirlaraBol("", 4, 3, en), []);
  assert.equal(kisalt("Kırık Beyaz", 7, en), "Kırık…");
  for (const boy of ETIKET_BOYLARI) {
    const uzun = etiketYerlesimi(etiket({ ad: "Çok Uzun Ürün Adı ".repeat(20), nitelik: "Uzun nitelik ".repeat(20), fiyat: "123,456,789 KES" }), boy, OLC);
    const [w, h] = [mm(ETIKET_KAGITLARI[boy].en), mm(ETIKET_KAGITLARI[boy].boy)];
    for (const c of uzun) {
      const en2 = c.tur === "yazi" ? OLC(c.metin, c.kalin, c.boy) : c.en;
      assert.ok(c.x >= 0 && c.x + en2 <= w + 0.01 && c.y >= 0 && c.y + (c.tur === "yazi" ? 0 : c.boy) <= h, `${boy}: ${JSON.stringify(c)} etiketin içinde`);
    }
    const metin = uzun.flatMap((c) => (c.tur === "yazi" ? [c.metin] : []));
    assert.ok(metin.includes("123,456,789 KES"), "fiyat hiç kısalmaz");
    // Yazı çubukların üstüne binmez (kılavuz çubukların arasındaki haneler hariç)
    const ust = Math.min(...uzun.flatMap((c) => (c.tur === "cubuk" ? [c.y] : [])));
    for (const c of uzun) if (c.tur === "yazi" && !/^\d+$/.test(c.metin) && (boy !== "raf" || !c.metin.includes("KES"))) assert.ok(c.y < ust, `${boy}: ${c.metin}`);
  }
});

test("küçük etikette fiyatın yanına sığmayan renk ve ebat adın son satırına geçer, kesilmez", () => {
  const c = (ad: string) => etiketYerlesimi(etiket({ ad, nitelik: "Kırık Beyaz · 200x220 cm" }), "kucuk", OLC).flatMap((x) => (x.tur === "yazi" && x.metin !== "1,250 KES" ? [x] : [])).slice(0, 3);
  // Tek satıra sığan ad kendi boyunda; sığmayan ad iki sık satırda bütün durur
  assert.deepEqual(c("Nevresim Takımı").slice(0, 2).map((x) => [x.metin, x.boy]), [["Nevresim Takımı", 6], ["Kırık Beyaz · 200x220 cm", 5.5]]);
  assert.deepEqual(c("Nevresim Takımı Çift Kişilik Pamuklu Uzun Ad").map((x) => [x.metin, x.boy]), [["Nevresim Takımı Çift Kişilik", 5], ["Pamuklu Uzun Ad", 5], ["Kırık Beyaz · 200x220 cm", 5]]);
});

test("birim fiyatın yanında yazar ve hiç kısalmaz; uzun nitelikte önce en uzun değer kısalır, ebat kalır", () => {
  const yazi = (c: Cizgi[]) => c.flatMap((x) => (x.tur === "yazi" ? [x] : []));
  for (const boy of ETIKET_BOYLARI) {
    const y = yazi(etiketYerlesimi(etiket({ ad: "Perdelik Kumaş", nitelik: "Kırık Beyaz Desenli · 200x220x30 cm", birim: "/ metre" }), boy, OLC));
    const fiyat = y.find((x) => x.metin === "1,250 KES")!;
    const birim = y.find((x) => x.metin === "/ metre")!;
    assert.ok(fiyat && birim, `${boy}: fiyat ve birim tam`);
    assert.equal(birim.y, fiyat.y, boy);
    const bosluk = birim.x - (fiyat.x + OLC(fiyat.metin, true, fiyat.boy));
    assert.ok(bosluk > 0 && bosluk < fiyat.boy, `${boy}: birim fiyatın hemen sağında (${bosluk})`);
    assert.ok(birim.boy >= 5, `${boy}: birim okunur (${birim.boy})`);
    assert.ok(birim.x + OLC(birim.metin, false, birim.boy) <= mm(ETIKET_KAGITLARI[boy].en), `${boy}: etiketin içinde`);
    // Aynı adın yalnız ebadı farklı iki çeşidi ayırt edilir
    const nitelik = (ebat: string) => yazi(etiketYerlesimi(etiket({ ad: "Kupa", nitelik: `${"Kırık Beyaz Çizgili Desenli ".repeat(3).trim()} · ${ebat}`, birim: "/ metre" }), boy, OLC)).map((x) => x.metin).find((x) => x.startsWith("Kırık"))!;
    assert.match(nitelik("200x220x30 cm"), /^Kırık .*… · 200x220x30 cm$/, boy);
    assert.notEqual(nitelik("200x220x30 cm"), nitelik("160x220x30 cm"), boy);
  }
  const en = (m: string) => [...m].length;
  assert.equal(nitelikKisalt("Mavi · 200x220", 14, en), "Mavi · 200x220");
  assert.equal(nitelikKisalt("Kırık Beyaz · 200x220", 17, en), "Kırık… · 200x220");
  assert.ok(en(nitelikKisalt("aaaaaaaa · bbbbbbbb · cccccccc · dddddddd", 12, en)) <= 12, "çok dar yerde de sığar");
});

test("yalnız sonu farklı adlar: hiçbir boyda aynı basılmaz; sığmayan ad önce küçülür, yine sığmazsa ortasından kısalır ve söylenir", () => {
  const yazi = (e: Etiket, boy: EtiketBoyu) => etiketYerlesimi(e, boy, yaziEni).flatMap((x) => (x.tur === "yazi" ? [x] : []));
  const adi = (e: Etiket, boy: EtiketBoyu) => yazi(e, boy).filter((x) => x.kalin && x.metin !== e.fiyat).map((x) => x.metin).join(" ");
  const uzunAd = "Example Ranforce Printed Reversible Duvet Cover Set With Fitted Sheet And Two Pillowcases In A Gift Box, Limited Winter Collection";
  for (const boy of ETIKET_BOYLARI) {
    for (const nitelik of ["", "Beige", "Antique White · 200x220 cm"]) {
      for (const bas of ["Example Ranforce Duvet Cover Set", "Example Ranforce Duvet Cover Set With Fitted Sheet", uzunAd]) {
        const [a, b] = ["Single", "Double"].map((son) => etiket({ ad: `${bas} ${son}`, nitelik, fiyat: "12,500 KES" }));
        assert.notEqual(adi(a, boy), adi(b, boy), `${boy}, ${nitelik}: ${adi(a, boy)}`);
        assert.match(adi(a, boy), /Single$/, boy);
        // Kısalan her etiket söylenir, tam basılan söylenmez
        assert.equal(etiketKisalir(a, boy, yaziEni), adi(a, boy) !== a.ad, `${boy}: ${adi(a, boy)}`);
        assert.equal(adi(a, boy).includes("…"), bas === uzunAd, `${boy}, ${nitelik}: ${adi(a, boy)}`);
        for (const x of yazi(a, boy)) assert.ok(x.boy >= 5, `${boy}: ${x.metin} okunur (${x.boy})`);
      }
    }
    // Kısalan nitelik de söylenir
    assert.equal(etiketKisalir(etiket({ ad: "Kupa", nitelik: "Kırık Beyaz Çizgili Desenli ".repeat(6) }), boy, yaziEni), true, boy);
    assert.equal(etiketKisalir(etiket({ ad: "Kupa", nitelik: "" }), boy, yaziEni), false, boy);
  }
});

test("küçülen ve sıkışan yazılar birbirine, fiyata ve çubuklara binmez", () => {
  // Inter'in büyük harfi yazının 0,73'ü, tabanın altına inen kuyruğu 0,21'i
  const kutu = (x: Cizgi) => (x.tur === "yazi" ? { sol: x.x, sag: x.x + yaziEni(x.metin, x.kalin, x.boy), ust: x.y - x.boy * 0.73, alt: x.y + x.boy * 0.21 } : { sol: x.x, sag: x.x + x.en, ust: x.y, alt: x.y + x.boy });
  for (const boy of ETIKET_BOYLARI) {
    for (const birim of ["", "/ metre"]) {
      for (let n = 1; n <= 24; n++) {
        const e = etiket({ ad: "Örgü Yastık ".repeat(n).trim(), nitelik: "Kırık Beyaz Çizgili · 200x220 cm", fiyat: "12,500 KES", birim });
        const c = etiketYerlesimi(e, boy, yaziEni).filter((x) => x.tur !== "yazi" || !/^\d+$/.test(x.metin));
        const [w, h] = [mm(ETIKET_KAGITLARI[boy].en), mm(ETIKET_KAGITLARI[boy].boy)];
        for (const [i, x] of c.entries()) {
          const a = kutu(x);
          assert.ok(a.sol >= 0 && a.sag <= w + 0.01 && a.ust >= 0 && a.alt <= h, `${boy} ${n}: etiketin içinde`);
          if (x.tur !== "yazi") continue;
          for (const y of c.slice(i + 1)) {
            const b = kutu(y);
            assert.ok(a.sag <= b.sol || b.sag <= a.sol || a.alt <= b.ust + 0.05 || b.alt <= a.ust + 0.05, `${boy} ${n}: "${x.metin}" ile ${y.tur === "yazi" ? `"${y.metin}"` : "çubuk"}`);
          }
        }
      }
    }
  }
});

test("yazı genişlikleri: tablo PDF'in iki yazı tipiyle aynı, yazılabilen her karakter tabloda", async () => {
  const doc = await PDFDocument.create();
  doc.registerFontkit((await import("@pdf-lib/fontkit")).default);
  const { regular, bold } = loadFonts();
  const [normal, kalin] = [await doc.embedFont(regular, { subset: false }), await doc.embedFont(bold, { subset: false })];
  let sayi = 0;
  for (let k = 0x20; k < 0x3000; k++) {
    const ch = String.fromCharCode(k);
    if (ch.normalize("NFC") !== ch || !yazilabilir(ch) || etiketMetni(ch) !== ch) continue;
    sayi++;
    for (const [f, k2] of [[normal, false], [kalin, true]] as const) assert.ok(Math.abs(yaziEni(ch, k2, 1000) - f.widthOfTextAtSize(ch, 1000)) < 0.01, `U+${k.toString(16)}: ${f.widthOfTextAtSize(ch, 1000)}`);
  }
  assert.ok(sayi > 300, String(sayi));
});

test("karakter: Türkçe harfler yazılır, ayrık yazılmış harf birleşir, yazı tipinde olmayan '?' olur ve söylenir", () => {
  const tr = "ığüşöç İĞÜŞÖÇ ½ × ° é ñ ₺ “x” – …";
  assert.equal(etiketMetni(tr), tr);
  assert.ok(yazilabilir(tr));
  assert.equal(etiketMetni("s\u0327al"), "şal");
  assert.equal(etiketMetni("12\u2033"), '12"');
  assert.equal(etiketMetni("Yorgan 棉"), "Yorgan ?");
  assert.equal(yazilabilir("Yorgan 棉"), false);
});

test("yazı tipi: kuralın 'yazılır' dediği her karakter PDF'in iki yazı tipinde de var", async () => {
  const fontkit = (await import("@pdf-lib/fontkit")).default as unknown as { create(b: Uint8Array): { characterSet: number[] } };
  const { regular, bold } = loadFonts();
  for (const b of [regular, bold]) {
    const kume = new Set(fontkit.create(b).characterSet);
    for (let k = 0x20; k < 0x3000; k++) {
      const ch = String.fromCharCode(k);
      if (ch.normalize("NFC") === ch && yazilabilir(ch) && etiketMetni(ch) === ch) assert.ok(kume.has(k), `U+${k.toString(16)}`);
    }
  }
});

// ---------------------------------------------------------------- Sayfa

test("sayfa: üç boy A4'e sığar; başlangıç ilk sayfadaki boş etiketleri atlar", () => {
  assert.deepEqual(ETIKET_BOYLARI.map(sayfadaEtiket), [65, 21, 14]);
  for (const boy of ETIKET_BOYLARI) {
    const k = ETIKET_KAGITLARI[boy];
    assert.ok(k.sol + (k.sutun - 1) * k.adimX + k.en <= 210, boy);
    assert.ok(k.ust + (k.satir - 1) * k.adimY + k.boy <= 297, boy);
    assert.ok(k.adimX >= k.en && k.adimY >= k.boy, `${boy}: etiketler binmez`);
  }
  assert.equal(sayfaSayisi(0, "orta"), 0);
  assert.equal(sayfaSayisi(21, "orta"), 1);
  assert.equal(sayfaSayisi(21, "orta", 2), 2);
  assert.equal(sayfaSayisi(1400, "kucuk"), 22);
  assert.deepEqual(etiketinYeri(0, "orta", 5), { sayfa: 0, x: mm(7.21 + 66.04), y: mm(15.15 + 38.1) });
  assert.deepEqual(etiketinYeri(17, "orta", 5), { sayfa: 1, x: mm(7.21), y: mm(15.15) });
});

test("istek: yalnız tanınan boy, sınırdaki kopya ve sayfadaki başlangıç; 'adet' yalnız mal kabulde", () => {
  const ok = { hedef: { ids: [3, 5] }, boy: "orta", kopya: 2, baslangic: 21 };
  assert.deepEqual(etiketIstegiOku(ok), ok);
  assert.deepEqual(etiketIstegiOku({ ...ok, hedef: { suzgec: { arama: "kupa", kategori: 4, durum: "acik" } } })?.hedef, { suzgec: { arama: "kupa", durum: "acik" } });
  assert.deepEqual(etiketIstegiOku({ ...ok, hedef: { belge: 9 }, kopya: "adet" }), { ...ok, hedef: { belge: 9 }, kopya: "adet" });
  for (const x of [
    null,
    "x",
    { ...ok, hedef: { ids: [] } },
    { ...ok, hedef: { ids: ["1", 1.5, -2] } },
    { ...ok, hedef: { belge: "9" } },
    { ...ok, hedef: {} },
    { ...ok, boy: "dev" },
    { ...ok, kopya: 0 },
    { ...ok, kopya: KOPYA_EN_COK + 1 },
    { ...ok, kopya: "adet" },
    { ...ok, baslangic: 22 },
    { ...ok, baslangic: 0 },
  ])
    assert.equal(etiketIstegiOku(x), null, JSON.stringify(x));
});

// ---------------------------------------------------------------- PDF

/** Sayfaların çizim komutları (açılmış) */
async function icerik(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => {
    const akis = p.node.normalizedEntries().Contents!;
    return akis
      .asArray()
      .map((ref) => doc.context.lookup(ref))
      .filter((x) => x instanceof PDFRawStream)
      .map((x) => Buffer.from(decodePDFRawStream(x).decode()).toString("latin1"))
      .join("\n");
  });
}

/** Metnin PDF'teki yazılışı (yazı tipinin harf numaraları) */
async function kodu(metin: string, kalin: boolean): Promise<string> {
  const fontkit = (await import("@pdf-lib/fontkit")).default as unknown as { create(b: Uint8Array): { glyphForCodePoint(k: number): { id: number } } };
  const f = fontkit.create(kalin ? loadFonts().bold : loadFonts().regular);
  return [...metin].map((ch) => f.glyphForCodePoint(ch.codePointAt(0)!).id.toString(16).toUpperCase().padStart(4, "0")).join("");
}

test("PDF: fiyat şubenin para biriminde ve biçiminde, ad dosyadaki gibi; kopya ve başlangıç sayfaya oturur", async () => {
  const kes = fiyatMetni(1_250_00, "KES", "en-KE");
  const tl = fiyatMetni(1_250_50, "TRY", "tr-TR");
  assert.equal(kes.replace(/\s/g, " "), "1,250 KES");
  assert.equal(tl.replace(/\s/g, " "), "1.250,50 ₺");
  for (const boy of ETIKET_BOYLARI) {
    const pdf = await etiketPdf({ baslik: "Örnek Mağaza", dil: "en", boy, baslangic: sayfadaEtiket(boy), etiketler: [{ etiket: etiket({ ad: "Şal İĞNE", fiyat: kes }), kopya: 2 }, { etiket: etiket({ ad: "Kupa", fiyat: tl }), kopya: 1 }], an: AN });
    const sayfalar = await icerik(pdf);
    assert.equal(sayfalar.length, 2, "başlangıç son etiket: kalan iki etiket ikinci sayfada");
    const say = async (s: string, metin: string) => s.split(await kodu(metin, true)).length - 1;
    assert.deepEqual(await Promise.all(sayfalar.map((s) => say(s, kes))), [1, 1], boy);
    assert.deepEqual(await Promise.all(sayfalar.map((s) => say(s, tl))), [0, 1], boy);
    assert.deepEqual(await Promise.all(sayfalar.map((s) => say(s, "Şal İĞNE"))), [1, 1], boy);
    const doc = await PDFDocument.load(pdf);
    const { width, height } = doc.getPage(0).getSize();
    assert.ok(Math.abs(width - 595.28) < 0.01 && Math.abs(height - 841.89) < 0.01, "A4");
    assert.equal(doc.getTitle(), "Örnek Mağaza");
  }
});

test("PDF: 1.400 ürün tek dosyada; en büyük dosya (5.000 etiket) tek yanıtın sınırının (4,5 MB) altında", async () => {
  const etiketler = Array.from({ length: ETIKET_EN_COK }, (_, i) => ({ etiket: etiket({ ad: `Örnek Ürün ${i} Çift Kişilik Pamuklu`, barkod: ean13Yap(String(868_000_000_000 + i)) }), kopya: 1 }));
  assert.equal((await icerik(await etiketPdf({ baslik: "x", dil: "tr", boy: "kucuk", baslangic: 1, etiketler: etiketler.slice(0, 1400), an: AN }))).length, 22);
  const buyuk = await etiketPdf({ baslik: "x", dil: "tr", boy: "raf", baslangic: 1, etiketler, an: AN });
  assert.ok(buyuk.length < 3_000_000, `${buyuk.length} bayt`);
});

// ---------------------------------------------------------------- İndirim (eski fiyat üstü çizili)

test("indirim kapalıyken dosya bayt bayt eskisi: indirim etiketinden önceki sürümün üç boydaki dosyaları", async () => {
  const etiketler = [
    { etiket: etiket(), kopya: 2 },
    { etiket: etiket({ ad: "Örgü Yastık Çift Kişilik Pamuklu Uzun Ad", nitelik: "Kırık Beyaz Çizgili · 200x220 cm", fiyat: "1.250,50 ₺", birim: "/ metre", barkod: "MC-0123" }), kopya: 3 },
    { etiket: etiket({ ad: "Kupa", nitelik: "", fiyat: "12,500 KES", barkod: null }), kopya: 1 },
  ];
  const sabit: Record<A4Boyu, string> = {
    kucuk: "4f0230160a807d4c7a48ca3dccdbe7c0a2c35901bc74a6a53596011cf8004dc6",
    orta: "f17870f9c5df48deef16f968ce43123972c9a2b8ed21d50047547a47307a377d",
    raf: "aa67541ff33e6f35574d1367f2211d3a38be77bf443aefd54908a29cae653a56",
  };
  for (const boy of ETIKET_BOYLARI) {
    const pdf = await etiketPdf({ baslik: "Örnek Mağaza", dil: "en", boy, baslangic: 3, etiketler, an: AN });
    assert.equal(createHash("sha256").update(pdf).digest("hex"), sabit[boy], boy);
  }
});

test("yüzde aşağı yuvarlanır, %1'in altı yazmaz; indirim yalnız liste fiyatı satış fiyatından büyükse", () => {
  assert.equal(etiketYuzdesi(1_500_00, 1_250_00), 16, "16,67 → 16");
  assert.equal(etiketYuzdesi(1_000_00, 700_00), 30);
  assert.equal(etiketYuzdesi(1_000_00, 700_01), 29, "29,999 → 29");
  assert.equal(etiketYuzdesi(3_00, 2_00), 33);
  assert.equal(etiketYuzdesi(100_00, 1), 99);
  assert.equal(etiketYuzdesi(1_000_00, 990_00), 1);
  assert.equal(etiketYuzdesi(1_000_00, 990_01), null);
  // Tam sayıya denk gelen yüzde kesirden dolayı bir eksik yazmaz
  for (let y = 1; y < 100; y++) assert.equal(etiketYuzdesi(1_999_00, 1_999_00 - 1_999 * y), y);
  assert.equal(etiketYuzdesi(2_147_483_647, 1), 99);
  // Fiyat, yüzdenin şubenin adımına yuvarlanmışı: etiket indirimin kendi yüzdesini yazar
  assert.equal(etiketYuzdesi(12_990_00, 11_042_00, 100), 15, "11.041,50 → 11.042 KES");
  assert.equal(etiketYuzdesi(990_00, 842_00, 100), 15, "841,50 → 842 KES");
  assert.equal(etiketYuzdesi(129_90, 110_42), 15, "110,415 → 110,42 TRY");
  assert.equal(etiketYuzdesi(12_990_00, 11_042_01, 100), 14, "yuvarlanmış fiyat değil");
  assert.equal(etiketYuzdesi(12_990_00, 11_043_00, 100), 14, "bir şilin fazlası");
  // Ucuz üründe yuvarlama yüzdeyi değiştirir: gerçek yüzde yazar
  assert.equal(etiketYuzdesi(30_00, 26_00, 100), 13, "%15 → 25,5 → 26 KES");
  assert.equal(etiketYuzdesi(10_00, 9_00, 100), 10);
  assert.equal(etiketYuzdesi(3_00, 2_00, 100), 33);
  for (const kesir of [0, 2])
    for (let y = 1; y < 100; y++)
      for (const liste of [200_00, 1_333_00, 4_990_00, 12_990_00, 1_234_567_00]) {
        const yazan = etiketYuzdesi(liste, yuzdeIleYuvarla(liste, 10_000 - y * 100, kesir), fiyatAdimi(kesir));
        assert.equal(yazan, y, `${liste} %${y} kesir ${kesir}`);
      }
  assert.equal(indirimdeMi({ fiyat: 100, listeFiyati: 101 }), true);
  for (const listeFiyati of [null, 99, 100]) assert.equal(indirimdeMi({ fiyat: 100, listeFiyati }), false, String(listeFiyati));
  assert.equal(indirimdeMi({ fiyat: 0, listeFiyati: 100 }), false, "fiyatı 0 olanın etiketi basılmaz");
});

/** İndirimli etiketin parçaları */
const parcalar = (e: Etiket, boy: EtiketBoyu) => {
  const c = etiketYerlesimi(e, boy, yaziEni);
  const yazi = (metin: string | undefined) => c.flatMap((x) => (x.tur === "yazi" && x.metin === metin ? [x] : []))[0];
  const dolgu = (ne: "ustu" | "zemin") => c.flatMap((x) => (x.tur === "cizgi" && x.ne === ne ? [x] : []));
  return { c, fiyat: yazi(e.fiyat), eski: yazi(e.eskiFiyat), yuzde: yazi(`-${e.yuzde}%`), ustu: dolgu("ustu"), zemin: dolgu("zemin") };
};

test("indirimli etiket: eski fiyatın üstünde tek çizgi, satış fiyatı büyük; yüzde siyah zeminde beyaz, yer yoksa ilk o düşer", () => {
  for (const boy of ETIKET_BOYLARI) {
    const e = etiket({ ad: "Kupa", nitelik: "", eskiFiyat: "1,500 KES", yuzde: 16 });
    const p = parcalar(e, boy);
    assert.ok(p.fiyat && p.eski && p.yuzde, `${boy}: üçü de yazar`);
    assert.ok(p.fiyat.kalin && !p.eski.kalin && p.fiyat.boy >= p.eski.boy * 1.4, `${boy}: ${p.fiyat.boy} / ${p.eski.boy}`);
    assert.equal(p.fiyat.boy, parcalar(etiket({ ad: "Kupa", nitelik: "" }), boy).fiyat.boy, `${boy}: satış fiyatı indirimsiz etiketteki boyda`);
    assert.equal(p.ustu.length, 1);
    const [u] = p.ustu;
    assert.ok(u.x < p.eski.x && u.x + u.en > p.eski.x + yaziEni(p.eski.metin, false, p.eski.boy), `${boy}: çizgi metnin iki yanından taşar`);
    const orta = p.eski.y - (p.eski.boy * 0.73) / 2;
    assert.ok(Math.abs(u.y + u.boy / 2 - orta) < 0.01 && u.boy < p.eski.boy * 0.15, `${boy}: çizgi rakamların ortasında`);
    const [z] = p.zemin;
    assert.equal(p.yuzde.ters, true);
    assert.ok(z.x < p.yuzde.x && z.x + z.en > p.yuzde.x + yaziEni(p.yuzde.metin, true, p.yuzde.boy) && z.y < p.yuzde.y - p.yuzde.boy * 0.73 && z.y + z.boy > p.yuzde.y, `${boy}: yazı zeminin içinde`);
    // Çubuklar indirimsizdekiyle aynı: eski fiyat barkoda dokunmaz
    const cubuk = (c: Cizgi[]) => c.filter((x) => x.tur === "cubuk");
    assert.deepEqual(cubuk(p.c), cubuk(etiketYerlesimi(etiket(), boy, yaziEni)), boy);
    // Yüzde yoksa (%1'in altı) zemin de yok
    const yuzdesiz = parcalar({ ...e, yuzde: undefined }, boy);
    assert.ok(yuzdesiz.eski && !yuzdesiz.zemin.length && !yuzdesiz.c.some((x) => x.tur === "yazi" && x.ters), boy);
  }
  // Uzun fiyatta yüzde düşer, iki fiyat da kalır
  for (const boy of ["kucuk", "orta"] as const) {
    const p = parcalar(etiket({ fiyat: "1,250,000 KES", eskiFiyat: "1,500,000 KES", yuzde: 16 }), boy);
    assert.ok(p.fiyat && p.eski && p.ustu.length === 1 && !p.yuzde && !p.zemin.length, boy);
  }
  // Küçük etikette renk yüzdenin önünde gelir; iki fiyatın yanına sığmayan ebat adın altına geçer, kesilmez
  const renkli = parcalar(etiket({ ad: "Kupa", nitelik: "Mavi", eskiFiyat: "1,500 KES", yuzde: 16 }), "kucuk");
  assert.ok(renkli.c.some((x) => x.tur === "yazi" && x.metin === "Mavi" && x.y < 25) && renkli.eski && !renkli.yuzde);
  const ebatli = parcalar(etiket({ ad: "Kupa", nitelik: "Beige · 200x220", eskiFiyat: "1,500 KES", yuzde: 16 }), "kucuk");
  assert.ok(ebatli.c.some((x) => x.tur === "yazi" && x.metin === "Beige · 200x220" && x.y < 25) && ebatli.eski && ebatli.yuzde);
});

test("indirimli etikette hiçbir yazı, zemin ve çizgi birbirine ve çubuklara binmez; iki fiyat da kısalmaz ve okunur", () => {
  type Kutu = { sol: number; sag: number; ust: number; alt: number };
  const kutu = (x: Cizgi): Kutu => (x.tur === "yazi" ? { sol: x.x, sag: x.x + yaziEni(x.metin, x.kalin, x.boy), ust: x.y - x.boy * 0.73, alt: x.y + x.boy * 0.21 } : { sol: x.x, sag: x.x + x.en, ust: x.y, alt: x.y + x.boy });
  const fiyatlar = [
    ["1,250 KES", "1,500 KES"],
    ["12,500 KES", "15,000 KES"],
    ["1,250,000 KES", "1,500,000 KES"],
    ["999 KES", "1,500,000 KES"],
    ["1.250,50 ₺", "1.500,00 ₺"],
    ["125.000,00 ₺", "150.000,00 ₺"],
    ["1.250.000,00 ₺", "1.500.000,00 ₺"],
  ];
  for (const boy of ETIKET_BOYLARI) {
    for (const birim of ["", "/ metre", "/ kg"]) {
      for (const [fiyat, eskiFiyat] of fiyatlar) {
        for (const nitelik of ["", "Mavi", "Kırık Beyaz Çizgili · 200x220 cm"]) {
          for (let n = 1; n <= 13; n += 3) {
            const e = etiket({ ad: "Örgü Yastık ".repeat(n).trim(), nitelik, fiyat, eskiFiyat, yuzde: 16, birim });
            const p = parcalar(e, boy);
            const ne = `${boy} ${fiyat} ${birim} "${nitelik}" ${n}`;
            assert.ok(p.fiyat && p.eski && p.ustu.length === 1, `${ne}: iki fiyat da tam`);
            assert.ok(p.eski.boy >= 4.99 && p.fiyat.boy > p.eski.boy, `${ne}: ${p.fiyat.boy} / ${p.eski.boy}`);
            // Çizgi eski fiyatla, zemin yüzdeyle birliktedir; ikisi dışındakilere değmez
            const c = p.c.filter((x) => x.tur === "cubuk" || !(x.tur === "yazi" && (/^\d+$/.test(x.metin) || x.ters)));
            const [w, h] = [mm(ETIKET_KAGITLARI[boy].en), mm(ETIKET_KAGITLARI[boy].boy)];
            for (const [i, x] of c.entries()) {
              const a = kutu(x);
              assert.ok(a.sol >= 0 && a.sag <= w + 0.01 && a.ust >= 0 && a.alt <= h, `${ne}: etiketin içinde`);
              if (x.tur === "cubuk") continue;
              for (const y of c.slice(i + 1)) {
                if ((x === p.eski && y === p.ustu[0]) || (y === p.eski && x === p.ustu[0])) continue;
                const b = kutu(y);
                assert.ok(a.sag <= b.sol || b.sag <= a.sol || a.alt <= b.ust + 0.05 || b.alt <= a.ust + 0.05, `${ne}: ${JSON.stringify(x)} ile ${JSON.stringify(y)}`);
              }
            }
          }
        }
      }
    }
  }
});

test("eski fiyat adı ve niteliği ayrıca kısaltmaz: pencerenin 'sığmıyor' uyarısı iki durumda da doğru", () => {
  let kisalan = 0;
  for (const boy of ETIKET_BOYLARI) {
    for (const nitelik of ["", "Mavi", "Beige · 200x220", "Kırık Beyaz Çizgili · 200x220 cm", "Kırık Beyaz Çizgili Desenli Kumaş · 200x220x30 cm"]) {
      for (const [fiyat, eskiFiyat] of [["1,250 KES", "1,500 KES"], ["1,250,000 KES", "1,500,000 KES"]]) {
        for (let n = 1; n <= 160; n += 3) {
          const e = etiket({ ad: "Örgü Yastık Çift Kişilik ".repeat(8).slice(0, n).trim(), nitelik, fiyat });
          const duz = etiketKisalir(e, boy, yaziEni);
          if (duz) kisalan++;
          assert.equal(etiketKisalir({ ...e, eskiFiyat, yuzde: 16 }, boy, yaziEni), duz, `${boy} ${n} "${nitelik}" ${fiyat}`);
        }
      }
    }
  }
  assert.ok(kisalan > 50, `${kisalan}: kısalan adlar da denendi`);
});

test("indirimli etiketin barkodu da okunur", async () => {
  for (const boy of ETIKET_BOYLARI) {
    for (const barkod of ["4006381333931", "MC-0123"]) {
      const r = await oku(etiket({ barkod, eskiFiyat: "1,500 KES", yuzde: 16 }), boy);
      assert.deepEqual(r.map((x) => x.text), [barkod], boy);
    }
  }
});

test("PDF: indirimli etikette iki fiyat ve yüzde yazar, yüzde beyaz; indirimsiz ürünün etiketi yanında değişmez; en büyük dosya sınırın altında", async () => {
  const pdf = (etiketler: { etiket: Etiket; kopya: number }[], boy: EtiketBoyu) => etiketPdf({ baslik: "Örnek Mağaza", dil: "en", boy, baslangic: 1, etiketler, an: AN });
  const duz = { etiket: etiket({ ad: "Tabak" }), kopya: 1 };
  for (const boy of ETIKET_BOYLARI) {
    const [s] = await icerik(await pdf([duz, { etiket: etiket({ ad: "Kupa", nitelik: "", eskiFiyat: "1,500 KES", yuzde: 16 }), kopya: 1 }], boy));
    const say = async (metin: string, kalin: boolean) => s.split(`<${await kodu(metin, kalin)}>`).length - 1;
    assert.deepEqual([await say("1,250 KES", true), await say("1,500 KES", false), await say("-16%", true)], [2, 1, 1], boy);
    assert.match(s, new RegExp(`\\n1 g\\nBT\\n[^]*?<${await kodu("-16%", true)}> Tj\\nET\\n0 g\\n`), `${boy}: yüzde beyaz, sonrası yine siyah`);
    assert.equal(s.split("\n1 g\n").length, 2, "beyaz yalnız yüzdede");
    // Aynı sayfadaki indirimsiz etiketin komutları tek başına basıldığındakiyle aynı
    const [yalniz] = await icerik(await pdf([duz], boy));
    assert.ok(s.startsWith(yalniz.slice(0, yalniz.lastIndexOf("Q")).trimEnd()), boy);
  }
  const buyuk = await pdf(Array.from({ length: ETIKET_EN_COK }, (_, i) => ({ etiket: etiket({ ad: `Örnek Ürün ${i} Çift Kişilik Pamuklu`, barkod: ean13Yap(String(868_000_000_000 + i)), eskiFiyat: "1,500 KES", yuzde: 16 }), kopya: 1 })), "raf");
  assert.ok(buyuk.length < 3_000_000, `${buyuk.length} bayt`);
});

test("istek: indirim yalnız istendiyse taşınır; başka türden değer reddedilir", () => {
  const ok = { hedef: { ids: [3] }, boy: "raf", kopya: 1, baslangic: 1 };
  assert.deepEqual(etiketIstegiOku({ ...ok, indirim: true }), { ...ok, indirim: true });
  assert.deepEqual(etiketIstegiOku({ ...ok, indirim: false }), ok);
  for (const indirim of ["true", 1, null, {}]) assert.equal(etiketIstegiOku({ ...ok, indirim }), null, JSON.stringify(indirim));
});

// ---------------------------------------------------------------- Metin ve bağlam

test("metin: iki dilin anahtarları aynı, İngilizcede Türkçe harf yok; ret cümleleri çevrilir", () => {
  const [tr, en] = [etiketMetinleri("tr"), etiketMetinleri("en")];
  assert.deepEqual(Object.keys(en), Object.keys(tr));
  const duz = (m: object): string[] => Object.values(m).flatMap((v) => (typeof v === "function" ? [String(v("2", "3", 4))] : typeof v === "string" ? [v] : duz(v as object)));
  for (const x of duz(en)) assert.doesNotMatch(x, /[çğıöşüÇĞİÖŞÜ]/, x);
  assert.equal(etiketBirimi("adet", "en"), "");
  assert.equal(etiketBirimi("takim", "tr"), "");
  assert.equal(etiketBirimi("metre", "tr"), "/ metre");
  assert.equal(etiketBirimi("metre", "en"), "/ metre");
  assert.equal(etiketBirimi("kg", "en"), "/ kg");
  assert.equal(etiketDosyaAdi("en", "2026-12-22"), "labels-2026-12-22.pdf");
  const kaynak = turkceKaynak("src/server/perakende/etiket.ts") + turkceKaynak("src/app/api/magaza/etiket/route.ts");
  const cumleler = [
    ...[...kaynak.matchAll(/(?:ret\(|export const \w+ = )"([^"]+)"/g)].map((m) => m[1]),
    "Bir dosyada en çok 5.000 etiket olur: ürünü ya da kopyayı azaltın",
    "Bir seferde en çok 25 ürüne kod verilir",
  ];
  assert.ok(cumleler.length >= 8, String(cumleler.length));
  for (const c of cumleler) {
    const e = hataMetni(c, "en");
    assert.notEqual(e, c, c);
    assert.doesNotMatch(e, /[çğıöşüÇĞİÖŞÜ]/, e);
    assert.notEqual(e, hataMetni("Bilinmeyen bir cümle", "en"), `${c}: kendi çevirisi var`);
  }
});

test("özellik 'var' oldu; kasaya giden profil yalnız kimlikleri taşır, durum değişikliği onu değiştirmez", () => {
  for (const id of ["etiket", "hediyefisi"]) assert.equal(ozellikBilgisi(id)?.durum, "var", id);
  const sube = { id: "magaza1", name: "Örnek Mağaza", kind: "fiziksel", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: ["barkod", "stok", "hediyefisi", "etiket"] } as unknown as Parameters<typeof kasaProfili>[0];
  const once = JSON.stringify(kasaProfili(sube));
  assert.match(once, /"etiket"/);
  assert.doesNotMatch(once, /durum|sirada/);
  const satirlar = OZELLIK_KATALOGU.filter((o) => o.id === "etiket" || o.id === "hediyefisi") as { durum: string }[];
  try {
    for (const o of satirlar) o.durum = "sirada";
    assert.equal(JSON.stringify(kasaProfili(sube)), once);
  } finally {
    for (const o of satirlar) o.durum = "var";
  }
});

test("uç ve pencere: kapılar, köken denetimi, yazı tipinin pakete girmesi; pencere yalnız boyu hatırlar", () => {
  const uc = read("src/app/api/magaza/etiket/route.ts");
  for (const x of [/kapsamKapisi\(me, "sube"\)/, /can\(me\.role, "katalog\.yonet"\)/, /sameOrigin\(request\)/, /private, no-store/]) assert.match(uc, x);
  assert.match(read("next.config.ts"), /"\/api\/magaza\/etiket": \["\.\/src\/server\/vardiya\/fonts\/\*\.ttf"\]/);
  assert.doesNotMatch(read("src/components/magaza/etiket-penceresi.tsx"), /localStorage|sessionStorage|document\.cookie/);
  for (const p of ["src/app/panel/magaza/urunler/page.tsx", "src/app/panel/magaza/_fis/belge.tsx", "src/app/panel/magaza/urunler/[id]/page.tsx", "src/app/panel/magaza/etiket/page.tsx"]) assert.match(read(p), /hasFeature\(k\.sube, "etiket"\)/, p);
  // Tarayıcıda yalnız boy hatırlanır, basılacak ürünler sekmenin listesinde (docs/PERAKENDE-KATALOG.md §9.10)
  assert.deepEqual(read("src/lib/perakende/etiket-hafizasi.ts").match(/setItem\(.*\)/g), ["setItem(anahtar(subeId), boy)"]);
});
