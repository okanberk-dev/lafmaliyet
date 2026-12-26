// Çevrilmiş dosyada koda gömülü metin kalmaz (docs/DIL.md › Bir ekranı çevirmek). Kurallar tests/helpers/dil-tarama.ts'te,
// çevrilmiş dosyaların listesi tests/helpers/dil-cevrilen.mjs'de. Çevrilecekleri listelemek için:
//   npx tsx tests/helpers/dil-tarama.ts <yol öneki> …

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { CEVRILEN } from "./helpers/dil-cevrilen.mjs";
import { KOK } from "./helpers/dil-katalog";
import { dilsizKaynakTara, dilsizTara, dilVarsayilanlilar, dosyalari, kaynakTara, sabitKaynakTara, sabitTara, tara, turkceSabitler } from "./helpers/dil-tarama";

const kurallar = (kaynak: string, dosya = "x.tsx") => kaynakTara(dosya, kaynak).map((b) => b.kural);

test("tarama: gömülü metin yakalanır", () => {
  assert.deepEqual(kurallar("const x = <p>Şube seçin</p>;"), ["harf"]);
  assert.deepEqual(kurallar("const x = <p>Kaydet</p>;"), ["gorunur"]);
  assert.deepEqual(kurallar("const x = <p>Save changes</p>;"), ["gorunur"], "dili ne olursa olsun");
  assert.deepEqual(kurallar('const x = <input placeholder="Search" />;'), ["gorunur"]);
  assert.deepEqual(kurallar('const x = <b aria-label={acik ? "Close" : "Open"} />;'), ["gorunur", "gorunur"]);
  assert.deepEqual(kurallar("const x = <b title={`Total ${n}`} />;"), ["gorunur"]);
  assert.deepEqual(kurallar('const x = { label: "Orders", href: "/panel" };'), ["gorunur"]);
  assert.deepEqual(kurallar('const durum = { tone: "gray" as const, text: "Closed" };'), ["gorunur"], "rozetin yazısı");
  assert.deepEqual(kurallar('toast.success("Saved"); toast("Saved");'), ["gorunur", "gorunur"]);
  assert.deepEqual(kurallar('throw new UserError("Closed");'), ["gorunur"]);
  assert.deepEqual(kurallar('z.string().min(1, { message: "Required" });'), ["gorunur"]);
  assert.deepEqual(kurallar('const m = "Tutar eksik";'), ["sozcuk"]);
  assert.deepEqual(kurallar("const m = `${n} kayıt`;"), ["harf"]);
  assert.deepEqual(kurallar('const x = <Kutu action={acik ? <Button value="kasa">Yeni</Button> : null} />;'), ["gorunur"], "atlanan özelliğin içindeki JSX");
  assert.deepEqual(kurallar('const x = <Kart name="Bütün menü" />;'), ["harf"], "bileşenin adı ekrana çıkar");
  assert.deepEqual(kurallar("const s = [`nakit ${money(n)}`, `${n} adet`];"), ["sozcuk", "sozcuk"], "değerin yanındaki tek sözcük");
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
    'const x = <input name="şube" />;',
    "const id = `kasa-${n}`; const k = `adet:${n}`; const c = `flex ${ek}`;",
  ])
    assert.deepEqual(kaynakTara("x.tsx", k), [], k);
});

test("tarama: asistanın önizlemesinde modele dönen metin atlanır, kişiye çıkan ret ve soru atlanmaz", () => {
  assert.deepEqual(kurallar('throw new ToolInputError(`${ad} bulunamadı.`);'), []);
  assert.deepEqual(kurallar('throw new QuestionError("Kullanıcıya sor.", question("gun", m.soru, []));'), []);
  assert.deepEqual(kurallar('throw new QuestionError("Kullanıcıya sor.", question("gun", "Hangi gün?", []));'), ["harf"]);
  assert.deepEqual(kurallar('throw new KartReddi("Şube bulunamadı");'), ["harf"]);
  assert.deepEqual(kurallar('pickByName(rows, ad, (r) => r.name, "Ürün", "Adını ara ile bulun.", { field: "urun", text: "Hangi ürün?" }, dil);'), ["harf"], "yalnız soru");
});

test("tarama: dil-sabit-blok yalnız altındaki tanımı atlar", () => {
  assert.deepEqual(kurallar('/** Modele giden blok. dil-sabit-blok: model okur */\nfunction blok() {\n  return ["Şube", "Ürün"];\n}\nconst b = "Şube";'), ["harf"]);
});

test("tarama: çevrilmiş dosya Türkçe biçimleyicileri doğrudan içe aktarmaz", () => {
  assert.deepEqual(kurallar('import { tl, dayTR } from "@/lib/format";'), ["bicimleyici"]);
  assert.deepEqual(kurallar('import { parseNumberTR as oku } from "@/lib/calc/expr";'), ["bicimleyici"]);
  assert.deepEqual(kurallar('import { countText } from "@/lib/calc/adet";'), ["bicimleyici"]);
  assert.deepEqual(kurallar('import { useBicim } from "@/components/dil/dil-saglayici";'), []);
});

test("tarama: dili verilmezse Türkçe dönen işlev ve bileşen dilsiz kullanılmaz", () => {
  const v = dilVarsayilanlilar([
    { dosya: "src/lib/x.ts", kaynak: 'export function etiket(n: number, dil: Dil = "tr") { return n; }\nexport const kisa = (dil: Dil = "tr") => dil;\nexport function zorunlu(n: number, dil: Dil) { return n; }' },
    { dosya: "src/components/y.tsx", kaynak: 'export function Baslik({ ad, dil = "tr" }: P) { return null; }' },
  ]);
  const adlar = (kaynak: string) => dilsizKaynakTara("src/components/z.tsx", kaynak, v).map((b) => b.metin);
  assert.deepEqual(adlar('import { etiket as e, kisa } from "@/lib/x";\nimport { Baslik } from "./y";\nconst a = [e(1), kisa()]; const b = <Baslik ad="x" />;'), ["e", "kisa", "Baslik"]);
  assert.deepEqual(adlar('import { etiket, kisa } from "@/lib/x";\nimport { Baslik } from "./y";\nconst a = [etiket(1, dil), kisa(dil)]; const b = <Baslik ad="x" dil={dil} />;'), []);
  assert.deepEqual(adlar('import { etiket } from "@/lib/baska";\nconst a = etiket(1);'), [], "aynı adlı başka işlev");
});

test("tarama: kayıttaki değer katalog metniyle karşılaştırılmaz", () => {
  assert.deepEqual(kurallar("const m = genelBakisMetin(dil); const l = x.filter((p) => p.status !== m.receteYok);"), ["karsilastirma"]);
  assert.deepEqual(kurallar("const m = useMetin(k); if (m.tur === x || x === (m.ad(3))) f();"), ["karsilastirma", "karsilastirma"]);
  assert.deepEqual(kurallar("const m = useMetin(k); switch (x) { case m.kasa: f(); }"), ["karsilastirma"]);
  assert.deepEqual(kurallar("const x = y === zayiMetin(dil).diger;"), ["karsilastirma"]);
  assert.deepEqual(kurallar("const l = rows.filter((m) => m.id === id && m.status !== kod);"), [], "katalog olmayan nesne");
});

test("tarama: kayıttaki birim ve neden ekrana çevrilmeden yazılmaz; resmî adın İngilizcesi katalogdan", () => {
  assert.deepEqual(kurallar("const x = <p>{r.unit}</p>;"), ["ham"]);
  assert.deepEqual(kurallar("const x = <p>{`${c.group} · ${c.unit}`}</p>;"), ["ham"]);
  assert.deepEqual(kurallar('const x = <p>{[m.a, r.reason].filter(Boolean).join(" · ")}</p>;'), ["ham"]);
  assert.deepEqual(kurallar('const m = useMetin(k); const x = <Field label={m.miktar(p ? ` (${p.unit})` : "")} />;'), ["ham"]);
  assert.deepEqual(kurallar("const x = <p>{r.reason && neden(r.reason, dil)} {ad(dil)[r.status]} {birimAdi(r.unit, dil)}</p>;"), []);
  assert.deepEqual(kurallar('const x = <li key={`${r.name}|${r.unit}`} data-durum={r.status}>{r.status === "a" ? m.a : m.b}</li>;'), []);
  assert.deepEqual(kurallar("parts.push(`KDV ${tutar}`);"), ["sozcuk"]);
});

test("tarama: başka dosyadan gelen Türkçe sabit ekrana yazılmaz", () => {
  const s = turkceSabitler([
    { dosya: "src/lib/a.ts", kaynak: 'export const GEREKLI = "Şube seçin";\nexport const NOTU = aMetin.tr.not;\nexport const ILETI = hataKaydet(ikiDilde((dil) => aMetin(dil).x));\nexport const EN_COK = 5;\nexport const YOL = "/panel";\nexport const SECENEK = [{ value: "a", label: "Açık" }];\nexport const ADLAR = { a: "Açık" };' },
    { dosya: "src/lib/b.ts", kaynak: 'export { NOTU as BASKA } from "./a";' },
  ]);
  assert.deepEqual([...s].map((x) => x.split("#")[1]).sort(), ["ADLAR", "BASKA", "GEREKLI", "ILETI", "NOTU"]);
  const bul = (govde: string) => sabitKaynakTara("src/app/x.tsx", `import { GEREKLI, ADLAR, EN_COK, ILETI } from "@/lib/a";\nimport { BASKA } from "@/lib/b";\n${govde}`, s).map((b) => b.metin);
  assert.deepEqual(bul("toast.error(GEREKLI); const x = <p title={ADLAR.a}>{BASKA}</p>;"), ["GEREKLI", "ADLAR", "BASKA"]);
  assert.deepEqual(bul("if (x === GEREKLI) throw new UserError(ILETI); f(EN_COK); // dil-sabit: örnek\nf(BASKA);"), [], "karşılaştırma, atılan ileti ve gerekçeli istisna");
  const grup = new Set(["src/lib/branch-settings/groups.ts#TAKVIM_GROUP", "src/lib/a.ts#OZET_GROUP"]);
  const grupBul = (govde: string) => sabitKaynakTara("src/app/x.tsx", `import { TAKVIM_GROUP } from "@/lib/branch-settings/groups";\nimport { OZET_GROUP } from "@/lib/a";\n${govde}`, grup).map((b) => b.metin);
  assert.deepEqual([grupBul("oku(TAKVIM_GROUP); f(TAKVIM_GROUP.id);"), grupBul("const x = <p>{TAKVIM_GROUP.label}</p>;")], [[], ["TAKVIM_GROUP"]], "ayar grubunun yalnız adı ekrana çıkar");
  assert.deepEqual(grupBul("const x = <p>{OZET_GROUP}</p>;"), ["OZET_GROUP"], "adı _GROUP ile biten başka sabit ayar grubu değildir");
});

test("çevrilmiş dosyalarda başka dosyadan gelen Türkçe sabit yok", () => {
  assert.deepEqual(sabitTara(CEVRILEN).map((b) => `${b.dosya}:${b.satir} ${b.metin}`), []);
});

test("çevrilmiş dosyalarda dilsiz çağrı yok", () => {
  assert.deepEqual(dilsizTara(CEVRILEN).map((b) => `${b.dosya}:${b.satir} ${b.metin}`), []);
});

test("çevrilmiş dosyalarda gömülü metin yok", () => {
  assert.deepEqual(CEVRILEN.filter((o) => !existsSync(join(KOK, o)) || !dosyalari([o]).length), [], "olmayan yol");
  assert.deepEqual(tara(CEVRILEN).map((b) => `${b.dosya}:${b.satir} [${b.kural}] ${b.metin}`), []);
});

// İstemci kancası sunucuda çağrılamaz: derleme ve tip denetimi geçer, sayfa açılınca düşer. "use client" yazmayan dosya dil
// kancası kullanıyorsa onu yalnız istemci dosyaları içe aktarır
test("dil kancası kullanan dosyaya sunucuda çizilen dosyadan ulaşılmaz", () => {
  const dosyalar = (readdirSync(join(KOK, "src"), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => join("src", f));
  const kaynak = new Map(dosyalar.map((f) => [f, readFileSync(join(KOK, f), "utf8")]));
  const istemci = (f: string) => /^"use client"/m.test(kaynak.get(f)!);
  const aktaranlar = new Map<string, string[]>();
  for (const [f, k] of kaynak)
    for (const [, tip, yol] of k.matchAll(/^(?:import|export)( type)?\s(?:[^;]*?\sfrom\s)?"([^"]+)";?/gm)) {
      if (tip || !/^[.@]/.test(yol)) continue;
      const taban = yol.startsWith("@/") ? join("src", yol.slice(2)) : join(dirname(f), yol);
      const hedef = [`${taban}.tsx`, `${taban}.ts`, join(taban, "index.ts"), join(taban, "index.tsx")].find((x) => kaynak.has(x));
      if (hedef) aktaranlar.set(hedef, [...(aktaranlar.get(hedef) ?? []), f]);
    }
  /** Dosyaya sunucudan ulaşan yol; yalnız istemciden ulaşılıyorsa null */
  const sunucuYolu = (f: string, gorulen = new Set<string>()): string[] | null => {
    if (istemci(f) || gorulen.has(f)) return null;
    gorulen.add(f);
    if (/\/(page|layout|route|loading|not-found)\.tsx?$/.test(f)) return [f];
    for (const a of aktaranlar.get(f) ?? []) {
      const y = sunucuYolu(a, gorulen);
      if (y) return [...y, f];
    }
    return null;
  };
  const kancali = dosyalar.filter((f) => /\b(useMetin|useDil|useBicim|useIstekDili|useParaBicimi|useKasaParasi)\(/.test(kaynak.get(f)!.replace(/^\s*(\/\/|\/?\*).*$/gm, "")));
  assert.ok(kancali.length > 50, `kancalı dosya: ${kancali.length}`);
  assert.deepEqual(kancali.map((f) => sunucuYolu(f)?.join(" → ")).filter(Boolean), []);
});
