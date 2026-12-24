/**
 * docs/DIL.md › Mağaza müdürünün ve personelinin yolları: perakende şubesine kilitli müdürün ve personelin açabildiği her
 * yol listede, listedeki her yol gerçekten açık; kimin açtığı doğru yazılı.
 *
 * Şubenin ekran kapısının ön koşulu (src/lib/dil: EV_DILI_KAPILARI): dili İngilizce olabilen her şube tipinde müdürün ve
 * personelin açabildiği her yol çevrilmiş dosyalarda. Eksik yolu olan tipte kapı kapalıdır; test eksik yolu adıyla yazar.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

import { ekranParadaAcik } from "../src/lib/ekran-para";
import { EV_DILI_KAPILARI, evDiliCoz, istekDiliCoz, type EvKaynagi } from "../src/lib/dil";
import { CEVRILMEMIS_SUBE_EKRANLARI, subeEkranlariTamam, turkceYerKaldi } from "../src/lib/dil/ev-ekranlari";
import { canOpen } from "../src/lib/roles";
import { ekranTipteAcik, IS_TURLERI, paraBirimiOf, ULKE_KODLARI } from "../src/lib/sube-tipi";
import { CEVRILEN } from "./helpers/dil-cevrilen.mjs";

const TIPLER = [
  { tip: { businessType: "perakende", sector: "ev_yasam", country: "KE", features: null }, para: "KES" },
  { tip: { businessType: "perakende", sector: "ev_yasam", country: "TR", features: null }, para: "TRY" },
] as const;

/** Sayfa dosyasının adresi ("src/app/panel/kontrol/[id]/page.tsx" → "/panel/kontrol/[id]") */
const adres = (dosya: string) => `/${dosya.replace(/^src\/app\//, "").replace(/\/page\.tsx$/, "")}`.replace(/\/\([^)]*\)/g, "");
const altinda = (yol: string, ust: string) => yol === ust || yol.startsWith(`${ust}/`);

const sayfalar = readdirSync("src/app/panel", { recursive: true, encoding: "utf8" })
  .map((d) => `src/app/panel/${d.replaceAll("\\", "/")}`)
  .filter((d) => d.endsWith("/page.tsx"))
  .map((dosya) => ({ dosya, yol: adres(dosya) }));
const acik = (rol: "manager" | "staff", para?: string) =>
  sayfalar.filter(({ yol }) => canOpen(rol, yol) && TIPLER.some((t) => (!para || t.para === para) && ekranTipteAcik(yol, t.tip as never) && ekranParadaAcik(yol, t.para, t.tip as never)));

const bolum = readFileSync("docs/DIL.md", "utf8").split("## Mağaza müdürünün ve personelinin yolları")[1]?.split(/\n## /)[0] ?? "";
const satirlar = bolum
  .split("\n")
  .filter((x) => x.startsWith("| `"))
  .map((x) => ({ yollar: [...x.split("|")[1].matchAll(/`(\/panel[^`]*)`/g)].map((m) => m[1]), kim: x.split("|")[2].trim(), yalnizTL: x.includes("yalnız Türk lirası") }));
/** Yolun satırı: en uzun eşleşen ("/panel/kasa/teslim", "/panel/kasa"nın değil kendi satırının) */
const satiri = (yol: string) =>
  satirlar.flatMap((s) => s.yollar.map((y) => ({ ...s, y }))).filter((s) => altinda(yol, s.y)).sort((a, b) => b.y.length - a.y.length)[0];

test("mağaza müdürünün ve personelinin açabildiği her yol belgede, kimin açtığı doğru", () => {
  assert.ok(satirlar.length > 5);
  const personel = new Set(acik("staff").map((x) => x.yol));
  const kes = new Set(acik("manager", "KES").map((x) => x.yol));
  for (const { yol } of acik("manager")) {
    const s = satiri(yol);
    assert.ok(s, `${yol} belgede yok (docs/DIL.md)`);
    assert.equal(s.kim, personel.has(yol) ? "İkisi" : "Müdür", yol);
    assert.equal(s.yalnizTL, !kes.has(yol), `${yol}: para birimi notu`);
  }
  for (const yol of personel) assert.ok(satiri(yol), yol);
});

test("belgedeki her yol açık bir sayfadır", () => {
  const acikYollar = acik("manager").map((x) => x.yol);
  for (const y of satirlar.flatMap((s) => s.yollar)) assert.ok(acikYollar.some((a) => altinda(a, y)), `${y} açık değil`);
});

const cevrildi = (dosya: string) => CEVRILEN.some((c: string) => altinda(dosya, c));
/** Şubenin dili ülkesinden ve iş türünden bağımsız seçilir: her birleşim İngilizce olabilir */
const INGILIZCE_SUBELER = ULKE_KODLARI.flatMap((country) => IS_TURLERI.map((businessType) => ({ country, businessType, sector: businessType === "perakende" ? "ev_yasam" : null, features: null })));
const cevrilmemis = (tip: (typeof INGILIZCE_SUBELER)[number]) =>
  sayfalar.filter(({ dosya, yol }) => (canOpen("manager", yol) || canOpen("staff", yol)) && ekranTipteAcik(yol, tip) && ekranParadaAcik(yol, paraBirimiOf(tip.country), tip) && !cevrildi(dosya)).map((x) => x.yol);

test("ekran kapısı yalnız her yolu çevrilmiş şubede açık; mağazanın eksik yolu yok", () => {
  assert.ok(INGILIZCE_SUBELER.length >= 4);
  for (const tip of INGILIZCE_SUBELER) {
    const eksik = cevrilmemis(tip);
    const ad = `${tip.country} ${tip.businessType}`;
    const ev = evDiliCoz({ branchId: "x", branchLocale: "en", ekranlarTamam: subeEkranlariTamam(tip), kapsamDilleri: null })!;
    if (EV_DILI_KAPILARI.ekran[ev.evKaynagi]) assert.deepEqual(eksik, [], `${ad}: ekran kapısı açık ama bu yollar çevrilmemiş`);
    else assert.ok(eksik.length, `${ad}: her yol çevrilmiş, kapı açılabilir (src/lib/dil/ev-ekranlari.ts)`);
    if (tip.businessType === "perakende") assert.deepEqual(eksik, [], `${ad}: çevrilmemiş yol`);
    assert.equal(istekDiliCoz(ev), eksik.length ? "tr" : "en", ad);
  }
  // Çevrilen ekran listeden çıkar, yeni eksik ekran listeye girer
  assert.deepEqual([...new Set(INGILIZCE_SUBELER.flatMap(cevrilmemis))], [...CEVRILMEMIS_SUBE_EKRANLARI]);
});

test("Hesabım'daki \"bazı ekranlar henüz Türkçe\" notu yalnız Türkçe yeri kalmayan kişide kalkar: asistanı olan müdürde durur", () => {
  const not = (role: "admin" | "manager" | "staff", evKaynagi: EvKaynagi | undefined, asistan = true) => turkceYerKaldi({ role, evKaynagi }, asistan);
  assert.equal(not("staff", "sube"), false);
  assert.equal(not("manager", "sube"), true, "asistanın penceresi Türkçe");
  assert.equal(not("manager", "sube", false), false, "asistan kapalı");
  for (const k of ["eksikSube", "kapsam", undefined] as const) assert.equal(not(k === "kapsam" ? "admin" : "staff", k, false), true, String(k));
  // W13 asistanın penceresini çevirince bu test kırılır: kural sadeleşir
  assert.ok(!cevrildi("src/components/panel/assistant/panel-assistant.tsx"));
});
