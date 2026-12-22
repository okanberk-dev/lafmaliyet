// Çevrilmiş dosyada koda gömülü metin kalmaz (docs/DIL.md › Bir ekranı çevirmek). Kurallar tests/helpers/dil-tarama.ts'te,
// çevrilmiş dosyaların listesi tests/helpers/dil-cevrilen.mjs'de. Çevrilecekleri listelemek için:
//   npx tsx tests/helpers/dil-tarama.ts <yol öneki> …

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { CEVRILEN } from "./helpers/dil-cevrilen.mjs";
import { KOK } from "./helpers/dil-katalog";
import { dosyalari, kaynakTara, tara } from "./helpers/dil-tarama";

const kurallar = (kaynak: string, dosya = "x.tsx") => kaynakTara(dosya, kaynak).map((b) => b.kural);

test("tarama: gömülü metin yakalanır", () => {
  assert.deepEqual(kurallar("const x = <p>Şube seçin</p>;"), ["harf"]);
  assert.deepEqual(kurallar("const x = <p>Kaydet</p>;"), ["gorunur"]);
  assert.deepEqual(kurallar("const x = <p>Save changes</p>;"), ["gorunur"], "dili ne olursa olsun");
  assert.deepEqual(kurallar('const x = <input placeholder="Search" />;'), ["gorunur"]);
  assert.deepEqual(kurallar('const x = <b aria-label={acik ? "Close" : "Open"} />;'), ["gorunur", "gorunur"]);
  assert.deepEqual(kurallar("const x = <b title={`Total ${n}`} />;"), ["gorunur"]);
  assert.deepEqual(kurallar('const x = { label: "Orders", href: "/panel" };'), ["gorunur"]);
  assert.deepEqual(kurallar('toast.success("Saved"); toast("Saved");'), ["gorunur", "gorunur"]);
  assert.deepEqual(kurallar('throw new UserError("Closed");'), ["gorunur"]);
  assert.deepEqual(kurallar('z.string().min(1, { message: "Required" });'), ["gorunur"]);
  assert.deepEqual(kurallar('const m = "Tutar eksik";'), ["sozcuk"]);
  assert.deepEqual(kurallar("const m = `${n} kayıt`;"), ["harf"]);
  assert.deepEqual(kurallar('const x = <Kutu action={acik ? <Button value="kasa">Yeni</Button> : null} />;'), ["gorunur"], "atlanan özelliğin içindeki JSX");
});

test("tarama: kod, kimlik, marka ve gerekçeli istisna takılmaz", () => {
  for (const k of [
    'import x from "Çok/uzun";',
    'const x = <p className="flex kasa items-center" data-tur="masa kasa">{m.kaydet}</p>;',
    'if (tur === "adet" || tur === "kasa") f("sayim");',
    'const o = { "şube adı": 1 };',
    "const x = <p>AsilPOS</p>;",
    "const x = <p>{n} ₺ · %</p>;",
    'console.error("Şube okunamadı");',
    'a.localeCompare(b, "tr"); const r = /[çğış]/;',
    'const x = <p title={tur === "yeni kayıt" ? m.a : m.b} />;'.replace("yeni kayıt", "yeni"),
    'const x = "Muhtasar beyannamesi"; // dil-sabit: resmî dosya adı',
    '{/* dil-sabit: dosya */}\nconst y = "Şube";',
    "type T = { a: 'Şube' };",
  ])
    assert.deepEqual(kaynakTara("x.tsx", k), [], k);
});

test("tarama: çevrilmiş dosya Türkçe biçimleyicileri doğrudan içe aktarmaz", () => {
  assert.deepEqual(kurallar('import { tl, dayTR } from "@/lib/format";'), ["bicimleyici"]);
  assert.deepEqual(kurallar('import { parseNumberTR as oku } from "@/lib/calc/expr";'), ["bicimleyici"]);
  assert.deepEqual(kurallar('import { countText } from "@/lib/calc/adet";'), ["bicimleyici"]);
  assert.deepEqual(kurallar('import { useBicim } from "@/components/dil/dil-saglayici";'), []);
});

test("çevrilmiş dosyalarda gömülü metin yok", () => {
  assert.deepEqual(CEVRILEN.filter((o) => !existsSync(join(KOK, o)) || !dosyalari([o]).length), [], "olmayan yol");
  assert.deepEqual(tara(CEVRILEN).map((b) => `${b.dosya}:${b.satir} [${b.kural}] ${b.metin}`), []);
});
