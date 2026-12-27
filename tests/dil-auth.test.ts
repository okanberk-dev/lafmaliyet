import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { authMetin, kilitIletisi } from "../src/lib/auth-metin";
import { cozHata } from "../src/lib/dil/hata";
import { onayHata } from "../src/lib/mcp/onay-metin";
import { hatirlaticiHata, hatirlaticiSiniri } from "../src/lib/hatirlatici-ortak-metin";
import { canliHata } from "../src/server/actions/canli-hata-metin";

/**
 * Eylem ve giriş iletilerinin Türkçesi kendi yerinde sabit durur, İngilizcesi katalogdan okunur (docs/DIL.md › Hata
 * iletileri): Türkçesi değişen ileti İngilizcesiz kalmasın
 */
const KOK = join(import.meta.dirname, "..", "src");

function* dosyalar(d: string): Generator<string> {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) yield* dosyalar(p);
    else if (/\.tsx?$/.test(e.name) && !/metin\.ts$|turkce-ascii\.ts$/.test(e.name)) yield p;
  }
}
const KAYNAK = [...dosyalar(KOK)].map((p) => readFileSync(p, "utf8").replace(/\\"/g, '"')).join("\n");

function* yapraklar(tr: unknown, en: unknown, yol: string): Generator<[yol: string, tr: string, en: string]> {
  if (typeof tr === "string") yield [yol, tr, en as string];
  else if (tr && typeof tr === "object") for (const [k, v] of Object.entries(tr)) yield* yapraklar(v, (en as Record<string, unknown>)[k], `${yol}.${k}`);
}

/** Sayısı sabitten gelen ileti kaynakta şablondur (`${DAKIKA} dakika`) */
const kalip = (tr: string) => new RegExp(tr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\d+/g, String.raw`(?:\d+|\$\{[^}]+\})`));
/** Kaynak iletiyi kopyalamayıp kataloğundan okuyorsa (`authMetin.tr.hesap.x`, `dilli(canliHata, (m) => m.x)`) sözler ayrılamaz */
const katalogdan = (yol: string) => {
  const [ad, ...alan] = yol.split(".");
  return KAYNAK.includes(`${ad}.tr.${alan.join(".")};`) || KAYNAK.includes(`dilli(${ad}, (m) => m.${alan.join(".")})`);
};
/** Alan adı ortak denetimden birleşir (src/server/actions/util.ts › zText) */
const ALAN = /^Başlık (?:gerekli|çok uzun)$/;

test("her iletinin Türkçesi kaynaktakiyle aynı ve İngilizcesi okunuyor", () => {
  const yok: string[] = [];
  let n = 0;
  for (const [ad, k] of Object.entries({ authMetin, onayHata, hatirlaticiHata, canliHata })) {
    for (const [yol, tr, en] of yapraklar(k.tr, k.en, ad)) {
      n++;
      if (!KAYNAK.includes(tr) && !kalip(tr).test(KAYNAK) && !ALAN.test(tr) && !katalogdan(yol)) yok.push(`${yol}: ${tr}`);
      assert.equal(cozHata(tr, "en"), en, yol);
      assert.equal(cozHata(tr, "tr"), tr, yol);
      assert.notEqual(en, tr, yol);
    }
  }
  assert.ok(n > 60, String(n));
  assert.deepEqual(yok, []);
});

test("kataloğu ayrı duran iletiyi atan eylem kaydı yükler", () => {
  // Türkçesi kendi yerinde sabit; kaydı yüklemeyen süreçte ileti İngilizcesiz kalırdı
  for (const f of ["branches"]) assert.match(readFileSync(join(KOK, `server/actions/${f}.ts`), "utf8"), /^import (?:\{ canliHata \} from )?"\.\/canli-hata-metin";$/m, f);
});

test("sayı taşıyan iletiler de çevrilir", () => {
  assert.equal(cozHata(hatirlaticiSiniri(true, 50), "en"), "You can have at most 50 open reminders; delete the ones that are done or not needed");
  assert.match(cozHata(hatirlaticiSiniri(false, 50), "en"), /^This person has 50 open reminders/);
  assert.match(hatirlaticiSiniri(true, 50), /^En fazla 50 açık hatırlatıcı/);
  assert.ok(kilitIletisi);
});

test("bilinmeyen ileti olduğu gibi kalır", () => {
  assert.equal(cozHata("Bu sözün karşılığı yok", "en"), "Bu sözün karşılığı yok");
});
