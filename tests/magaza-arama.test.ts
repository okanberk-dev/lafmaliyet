// Mağaza aramasının eşanlamlıları ve harf katlaması (src/lib/perakende/magaza-arama.ts): İngilizce yazan kişi Türkçe adlı ve
// Türkçe renkli ürünü bulur. Tablo AsilPOS kasasının tablosunun kopyasıdır; özetleri burada sabittir: panelde elle değişen
// ya da kasadakinden ayrılan tablo testi düşürür (kasanın tablosu değişince yeniden kopyalanır, özet yenilenir). Veritabanı
// yolunun aynı sonucu verdiği tests/magaza-urun-db.test.ts'te.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { skuGosterimi } from "../src/lib/perakende/katalog";
import { aramaParcalari, fold, hepsiTabloda, magazaEsanlamlari, magazaEslesir, NITELIK_ESANLAMLILARI, similarTokens, tekil, URUN_ESANLAMLILARI } from "../src/lib/perakende/magaza-arama";

const satir = (ad: string, renk = "") => ({ icerik: fold(`${ad} ${renk}`), sozcukler: similarTokens(fold(ad)), nitelikler: similarTokens(fold(renk)) });
const bulur = (q: string, ad: string, renk = "") => magazaEslesir(aramaParcalari(q), satir(ad, renk));
const ozet = (tablo: Record<string, string>) => createHash("sha256").update(JSON.stringify(Object.entries(tablo))).digest("hex");

test("tablo kasanınkiyle aynı (AsilPOS 0.92.0): sözcükler, karşılıkları ve sırası", () => {
  assert.equal(Object.keys(URUN_ESANLAMLILARI).length, 284);
  assert.equal(ozet(URUN_ESANLAMLILARI), "d51ae36f376bfb952d9dcc017ce88e099af8a4c9e1d43850a7a448c1301318f9");
  assert.equal(Object.keys(NITELIK_ESANLAMLILARI).length, 92);
  assert.equal(ozet(NITELIK_ESANLAMLILARI), "a61fb7078a53f0cac0e0d273f16e381cd740a911e7cb236d077bf1b9714bf062");
  // Yazım kuralı: anahtar küçük harf İngilizce, değer katlanmış kökler (düzenli ifadeye kaçışsız girer)
  for (const t of [URUN_ESANLAMLILARI, NITELIK_ESANLAMLILARI])
    for (const [en, tr] of Object.entries(t)) {
      assert.match(en, /^[a-z]+( [a-z]+){0,2}$/, en);
      assert.match(tr, /^[a-z]+([ |][a-z]+)*$/, `${en}: ${tr}`);
    }
});

test("harf katlaması: Türkçe harf, büyük küçük harf ve aksan farkı kalkar", () => {
  assert.equal(fold("Çift Kişilik"), "cift kisilik");
  assert.equal(fold("ÇİFT KIŞILIK"), "cift kisilik");
  assert.equal(fold("Işıltı Yüz Havlusu Ğ Ö Û"), "isilti yuz havlusu g o u");
  assert.equal(fold("I\u0307pek"), "ipek", "ayrık yazılmış İ");
});

test("ürün türü: İngilizce sözcük ve ifade, tekil ve çoğul, Türkçe ekler ve yumuşama", () => {
  for (const [q, ad] of [
    ["towel", "Deneme Yüz Havlusu"],
    ["Towels", "Deneme Havlu 50x90"],
    ["duvet covers", "Deneme Nevresim Takımı"],
    ["pillowcase", "Deneme Yastık Kılıfı"],
    ["plate", "Deneme Yemek Tabağı"],
    ["mug", "Deneme Kupa"],
    ["glasses", "Deneme Su Bardağı"],
    ["knives", "Deneme Bıçak"],
    ["6 piece set", "Deneme 6 Parça Tabak Takımı"],
    ["cover for sofa", "Deneme Koltuk Örtüsü"],
    ["deneme towel", "Deneme Havlu"],
  ] as const)
    assert.equal(bulur(q, ad), true, `${q} → ${ad}`);
});

test("renk adda ve nitelikte; her sözcük tutmalı; kısa kök yalnız aynen, tür sözcüğü nitelikte aranmaz", () => {
  for (const [q, renk] of [["blue", "Mavi"], ["orange", "Turuncu"], ["cream", "Krem"], ["green", "Yeşil"], ["navy blue", "Lacivert"], ["light blue", "Açık Mavi"]] as const)
    assert.equal(bulur(q, "Deneme Kupa", renk), true, q);
  assert.equal(bulur("mug, blue", "Deneme Kupa", "Mavi"), true);
  assert.equal(bulur("blue mug", "Deneme Kupa", "Sarı"), false);
  assert.equal(bulur("blue mug", "Deneme Tabak", "Mavi"), false);
  assert.equal(bulur("grey", "Grill Izgara"), false);
  assert.equal(bulur("coffee", "Deneme Kemer", "Kahverengi"), false);
  assert.equal(bulur("hand towel", "Elma Desenli Havlu"), false);
  assert.equal(bulur("bag", "Deneme Tabağı"), false);
  assert.equal(bulur("  ", "Deneme Havlu"), false);
});

test("eşanlamlılar yalnız dili Türkçe olmayan mağazada; tekil; sözlükteki sorgu", () => {
  assert.deepEqual([{ locale: "en" }, { locale: "tr" }, { locale: null }, {}].map(magazaEsanlamlari), [true, false, false, false]);
  assert.deepEqual(["towels", "glasses", "dishes", "boxes", "vases", "pcs", "mug"].map(tekil), ["towel", "glass", "dish", "box", "vase", "pc", "mug"]);
  assert.deepEqual(["bag", "blue mug", "havlu", "blue havlu", ""].map((q) => hepsiTabloda(aramaParcalari(q))), [true, true, false, false, false]);
});

test("tablo yalnız aramada: ekran ve metin dosyaları onu okumaz", () => {
  const kullanan = (readdirSync("src", { recursive: true, encoding: "utf8" }) as string[]).filter((f) => /\.tsx?$/.test(f) && readFileSync(join("src", f), "utf8").match(/from "(@\/lib\/perakende|\.)\/magaza-arama"/)).sort();
  assert.deepEqual(kullanan, [
    "lib/perakende/stok-ozeti-suz.ts",
    "server/perakende/depo-bolumu.ts",
    "server/perakende/katalog.ts",
    "server/perakende/stok-belgesi.ts",
    "server/perakende/stok-ozeti.ts",
    "server/perakende/urun-arama.ts",
  ]);
  // Tablo istemciye inmesin: süzgeci yalnız sunucu okur
  const suzen = (readdirSync("src", { recursive: true, encoding: "utf8" }) as string[]).filter((f) => /\.tsx?$/.test(f) && /stok-ozeti-suz"/.test(readFileSync(join("src", f), "utf8")));
  // Azalan ürün haberi aynı az kalan süzgecini kullanır, aramasını değil
  assert.deepEqual(suzen.sort(), ["server/perakende/az-kalan-haberi.ts", "server/perakende/stok-ozeti.ts"]);
});

test("stok kodu: ekranda sondaki nokta yok, içteki kalır", () => {
  assert.deepEqual(["NV-BEJ-200.", "NV.BEJ.200", "NV-1 .", "NV-1", "."].map(skuGosterimi), ["NV-BEJ-200", "NV.BEJ.200", "NV-1", "NV-1", "."]);
});
