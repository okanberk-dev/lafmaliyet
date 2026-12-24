/**
 * docs/DIL.md › Mağaza müdürünün ve personelinin yolları: perakende şubesine kilitli müdürün ve personelin açabildiği her
 * yol listede, listedeki her yol gerçekten açık; kimin açtığı doğru yazılı. Bu işin çevirdiği yollar listelerde de var.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

import { ekranParadaAcik } from "../src/lib/ekran-para";
import { canOpen } from "../src/lib/roles";
import { ekranTipteAcik } from "../src/lib/sube-tipi";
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

test("günlük ekranların yolları çevrilmiş dosyalarda", () => {
  const gunluk = acik("manager").filter(({ yol }) => ["/panel/kontrol", "/panel/vardiya", "/panel/yardim/personel", "/panel/raporlar/iscilik"].some((y) => altinda(yol, y)));
  assert.equal(gunluk.length, 6);
  for (const { dosya } of gunluk) assert.ok(CEVRILEN.some((c: string) => altinda(dosya, c)), dosya);
});
