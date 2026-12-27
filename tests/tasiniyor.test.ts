import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ErrorView } from "../src/components/panel/error-view";
import { actionErrorText } from "../src/components/ui/action-error";
import { ESKI_KURULUM_YOLU } from "../src/lib/asilpos/eski-adlar";
import { TASINIYOR_KODU, tasiniyorKoduMu, tasiniyorMetin } from "../src/lib/tasiniyor-metin";
import { TASINIYOR_BEKLEME_SN, TasiniyorHatasi, tasiniyorMu, tasiniyorYaniti } from "../src/server/db/tasiniyor";

/**
 * Panel taşınırken eski veritabanı salt okunurdur (docs/planlar/coolify-tasima.md). Kasaların, AsilPOS Uzaktan'ın ve
 * sitenin yazdığı hiçbir uç bunu 4xx, 200 ya da başka bir kodla yanıtlayamaz. Gerçek veritabanıyla denemesi:
 * tests/tasiniyor-db.test.ts. Burada: yeni eklenen uç kuralın dışında kalamaz; ekranlar cümleyi gösterir.
 */

const KOK = process.cwd();
const oku = (yol: string) => readFileSync(join(KOK, yol), "utf8");

function rotalar(dizin: string): string[] {
  return readdirSync(join(KOK, dizin), { withFileTypes: true }).flatMap((e) => {
    const yol = `${dizin}/${e.name}`;
    return e.isDirectory() ? rotalar(yol) : e.name === "route.ts" ? [yol] : [];
  });
}

/** Yol dosyası işleyicisini başka dosyadan veriyorsa (`export { POST } from "@/…"`) o dosya da */
function kaynagi(yol: string): string {
  const metin = oku(yol);
  const nereden = metin.match(/^export \{[^}]+\} from "([^"]+)"/m)?.[1];
  if (!nereden) return metin;
  const taban = nereden.startsWith("@/") ? `src/${nereden.slice(2)}` : relative(KOK, join(KOK, dirname(yol), nereden));
  return metin + oku(existsSync(join(KOK, `${taban}.ts`)) ? `${taban}.ts` : `${taban}/index.ts`);
}

/** Kasanın, Uzaktan'ın ve sitenin çağırdığı yollar */
const MAKINE = ["src/app/api/panel", "src/app/api/pos", "src/app/api/asilpos", `src/app${dirname(ESKI_KURULUM_YOLU)}`];

/** Kuralın dışındakiler, nedeniyle: yanıtın kendisi hiçbir şey yazmaz */
const YAZMAYAN: Record<string, string> = {
  "src/app/api/panel/pos/baglanti/route.ts": "yanıtı yalnız okur; kasanın bildirdiği sürüm ve uyum raporu yanıttan sonra yazılır, düşerse sonraki soruda yeniden gelir",
};

test("kasanın, Uzaktan'ın ve sitenin her ucu salt okunur veritabanını 503 ve Retry-After ile yanıtlar", () => {
  const yollar = MAKINE.flatMap(rotalar);
  assert.ok(yollar.length >= 24, String(yollar.length));
  const eksik = yollar.filter((y) => !kaynagi(y).includes("tasiniyorYaniti(") && !(y in YAZMAYAN));
  assert.deepEqual(eksik, [], "Uç `return tasiniyorYaniti(e) ?? Response.json(…)` ile yanıtlamalı (src/server/db/tasiniyor.ts); yanıtı hiçbir şey yazmıyorsa nedeniyle YAZMAYAN'a eklenir");
  // Liste eskimez: istisna edilen dosya durur ve hâlâ istisnadır
  for (const y of Object.keys(YAZMAYAN)) assert.ok(yollar.includes(y) && !kaynagi(y).includes("tasiniyorYaniti("), y);
  // Uçların genel "sunucu hatası" yanıtı kontrolsüz verilmez
  for (const y of yollar) {
    const ciplak = kaynagi(y).split("\n").filter((s) => /return .*status: 500/.test(s) && !/tasiniyor(Yaniti)?\(e/.test(s));
    assert.deepEqual(ciplak, [], y);
  }
});

test("kişilerin yazan yolları kendi hata metninden önce taşınmaya bakar", () => {
  const yazan = rotalar("src/app/api").filter((y) => !MAKINE.some((m) => y.startsWith(`${m}/`)) && /export const POST = kapsamliRota/.test(oku(y)) && /status: 500|, 500\)/.test(oku(y)));
  // Yazmayanlar: köşe ipucu yalnız okur (kaydı kendi yutar), etiket PDF'i yalnız okur
  const YALNIZ_OKUR = ["src/app/api/foto/kenar/route.ts", "src/app/api/magaza/etiket/route.ts"];
  assert.deepEqual(yazan.filter((y) => !oku(y).includes("tasiniyorHataYaniti(e)")).sort(), YALNIZ_OKUR);
  assert.match(oku("src/server/perakende/sayim-telefon.ts"), /if \(tasiniyorMu\(e\)\) return tasiniyorYaniti\(/);
});

test("yanıt: 503, Retry-After, saklanmaz; başka hatada null", async () => {
  const hata = Object.assign(new Error("Failed query"), { cause: Object.assign(new Error("cannot execute INSERT in a read-only transaction"), { code: "25006" }) });
  const r = tasiniyorYaniti(hata);
  assert.ok(r, "yanıt yok");
  assert.deepEqual([r.status, r.headers.get("retry-after"), r.headers.get("cache-control"), await r.json()], [503, String(TASINIYOR_BEKLEME_SN), "no-store", { error: "tasiniyor" }]);
  assert.equal(tasiniyorMu(new TasiniyorHatasi()), true);
  for (const e of [null, undefined, "25006", new Error("25006"), Object.assign(new Error("x"), { code: "23505" }), Object.assign(new Error("x"), { code: "25001" })]) assert.equal(tasiniyorYaniti(e), null);
  // Kendine dönen `cause` zinciri takılmaz
  const dongu: { cause?: unknown } = {};
  dongu.cause = dongu;
  assert.equal(tasiniyorMu(dongu), false);
});

test("kasanın kalıcı ret ya da başka bir durum saydığı kodlar yanıtta kullanılmaz", () => {
  // Kasa (server/sync): `not_configured` ve `no_storage` panelde ayar eksik, `currency_not_ready` kur bekleniyor,
  // `belge_…` belge düştü demek
  assert.doesNotMatch(oku("src/server/db/tasiniyor.ts"), /not_configured|no_storage|currency_not_ready|belge_/);
});

test("ekran: atılan eylemin ve sayfanın hatası taşınma cümlesini gösterir, iki dilde", () => {
  const cumle = "Panel şu an yeni sunucusuna taşınıyor; birkaç dakika sonra yeniden deneyin";
  assert.equal(tasiniyorMetin.tr.ileti, cumle);
  assert.ok(tasiniyorMetin.en.ileti.length > 20 && tasiniyorMetin.en.ileti !== cumle);
  // Tarayıcıya giden hata: ileti silinmiş, yalnız kod
  const hata = Object.assign(new Error("An error occurred in the Server Components render."), { digest: TASINIYOR_KODU });
  assert.equal(tasiniyorKoduMu(hata), true);
  assert.equal(tasiniyorKoduMu(Object.assign(new Error("x"), { digest: "123" })), false);
  assert.equal(tasiniyorKoduMu(null), false);
  assert.equal(actionErrorText(hata), cumle);
  const ekran = renderToStaticMarkup(createElement(ErrorView, { error: hata, retry: () => {} }));
  assert.match(ekran, /Panel şu an yeni sunucusuna taşınıyor; birkaç dakika sonra yeniden deneyin\./);
  const baska = renderToStaticMarkup(createElement(ErrorView, { error: Object.assign(new Error("x"), { digest: "123" }), retry: () => {} }));
  assert.doesNotMatch(baska, /taşınıyor/);
});
