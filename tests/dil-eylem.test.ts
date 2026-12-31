// Eylemin hata iletisi kişinin dilinde (docs/DIL.md › Hatalar; src/server/actions/util.ts › attempt, src/server/user-error.ts):
// sonucun biçimi dilden bağımsız (`{ ok: false, error }`), Türkçe gören kişide her ileti bugünküyle harfi harfine aynı.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import type { Dil } from "../src/lib/dil";
import { cozHata, dilli, hataKaydet, zMetin } from "../src/lib/dil/hata";
import { katalog } from "../src/lib/dil/katalog";

const ornek = katalog("örnek", {
  tr: { kapali: (ad: string) => `${ad} kapalı`, alan: "Kasa adı", kural: "Ad boş olamaz" },
  en: { kapali: (ad) => `${ad} is closed`, alan: "Till name", kural: "The name can’t be empty" },
});

let dil: Dil | "bozuk" = "tr";
let util: typeof import("../src/server/actions/util");

before(async () => {
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub(require.resolve("../src/server/dil"), {
    __esModule: true,
    istekDili: async () => {
      if (dil === "bozuk") throw new Error("oturum okunamadı");
      return dil;
    },
  });
  stub(require.resolve("../src/server/errors/action"), { reportActionError: () => {} });
  util = await import("../src/server/actions/util");
});

const dene = async (d: Dil | "bozuk", fn: () => unknown) => {
  dil = d;
  const eski = console.error;
  console.error = () => {};
  try {
    return await util.attempt(async () => fn());
  } finally {
    console.error = eski;
  }
};
const at = (e: unknown) => () => {
  throw e;
};

const GENEL: readonly [ad: string, () => unknown, kod: string, tr: string, en: string][] = [
  [
    "aynı ad",
    at(Object.assign(new Error("x"), { code: "23505" })),
    "P-301",
    "Kaydedilmedi: aynı ad, numara, gün ya da fotoğrafla bir kayıt zaten var. (P-301)",
    "Not saved: a record with the same name, number, day or photo already exists. (P-301)",
  ],
  [
    "sarmalanmış kod",
    at(new Error("x", { cause: { code: "23503", message: 'update or delete on table "a" violates foreign key constraint "b" on table "c"', detail: 'Key (id)=(1) is still referenced from table "c".' } })),
    "P-302",
    "Bu kayıt başka yerlerde kullanıldığı için silinemez (P-302)",
    "This record can’t be deleted because it is used elsewhere (P-302)",
  ],
  [
    "Postgres 18'in RESTRICT kodu",
    at(new Error("x", { cause: { code: "23001", message: 'update or delete on table "a" violates RESTRICT setting of foreign key constraint "b" on table "c"' } })),
    "P-302",
    "Bu kayıt başka yerlerde kullanıldığı için silinemez (P-302)",
    "This record can’t be deleted because it is used elsewhere (P-302)",
  ],
  [
    "taşınma",
    at(new Error("x", { cause: { code: "25006", message: "cannot execute INSERT in a read-only transaction" } })),
    "P-112",
    "Panel şu an yeni sunucusuna taşınıyor; birkaç dakika sonra yeniden deneyin (P-112)",
    "The panel is moving to its new server right now; try again in a few minutes (P-112)",
  ],
  [
    "tanınmayan",
    at(new Error("bağlantı koptu")),
    "P-900",
    "İşlem tamamlanamadı: panelin içinde bir sorun oldu. Sayfayı yenileyip kaydın yapılıp yapılmadığına bakın. (P-900, kayıt #)",
    "Couldn’t finish: something failed inside the panel. Reload and check whether it was saved. (P-900, record #)",
  ],
];

test("ortak iletiler: Türkçesi bugünkü, İngilizcesi katalogdan; kod ve kayıt numarası metnin içinde, sonuçta ayrıca", async () => {
  for (const [ad, fn, kod, tr, en] of GENEL) {
    for (const [dil, metin] of [["tr", tr], ["en", en], ["bozuk", tr]] as const) {
      const r = (await dene(dil, fn)) as { ok: false; error: string; kod?: string; kayit?: string };
      if (metin.includes("#")) assert.match(r.kayit ?? "", /^\d{6}$/, ad);
      const beklenen = { ok: false, error: metin.replace("#", r.kayit ?? "#"), kod, ...(r.kayit ? { kayit: r.kayit } : {}) };
      assert.deepEqual(r, beklenen, `${ad}: ${dil === "bozuk" ? "dil okunamazsa Türkçe" : dil}`);
    }
  }
});

test("UserError: tek dilli metin olduğu gibi, iki dilli kişinin dilinde; message hep Türkçe", async () => {
  const { UserError } = util;
  const duz = new UserError("Şube bulunamadı");
  assert.equal(Object.hasOwn(duz, "dilli"), false, "tek dilli hataya alan eklenmez");
  assert.deepEqual(await dene("en", at(duz)), { ok: false, error: "Şube bulunamadı" });
  const iki = new UserError(dilli(ornek, (m) => m.kapali("Tuzla")), { cause: "neden" });
  assert.equal(iki.message, "Tuzla kapalı");
  assert.equal(iki.cause, "neden");
  assert.deepEqual(await dene("tr", at(iki)), { ok: false, error: "Tuzla kapalı" });
  assert.deepEqual(await dene("en", at(iki)), { ok: false, error: "Tuzla is closed" });
});

test("zod: ortak alan denetimleri iki dilde, kayıtsız ileti olduğu gibi, yolun ilk iletisi", async () => {
  const { zAmount, zText, zMonth, zDate, zRate, zMoney } = util;
  const olay: readonly [() => unknown, string, string][] = [
    [() => zAmount.parse(-1), "Tutar eksi olamaz", "The amount can’t be negative"],
    [() => zAmount.parse("x"), "Tutar girin", "Enter an amount"],
    [() => zMoney.parse(undefined), "Sayı girin", "Enter a number"],
    [() => zRate.parse(2), "Oran %100'den büyük olamaz", "The percentage can’t be over 100%"],
    [() => zMonth.parse("2026-13"), "Geçersiz ay", "Invalid month"],
    [() => zDate.parse("2026-02-30"), "Geçersiz tarih", "Invalid date"],
    [() => zText("Ad").parse(""), "Ad gerekli", "Ad gerekli"],
    [() => zText(dilli(ornek, (m) => m.alan)).parse(""), "Kasa adı gerekli", "Till name is required"],
    [() => zText(dilli(ornek, (m) => m.alan), 3).parse("uzun"), "Kasa adı çok uzun", "Till name is too long"],
    [() => zText("x").refine(() => false, zMetin(ornek, (m) => m.kural)).parse("a"), "Ad boş olamaz", "The name can’t be empty"],
  ];
  for (const [fn, tr, en] of olay) {
    assert.deepEqual(await dene("tr", fn), { ok: false, error: tr });
    assert.deepEqual(await dene("en", fn), { ok: false, error: en });
  }
});

test("kayıt defteri: ileti Türkçe metnin kendisi, aynı Türkçenin iki İngilizcesi olamaz, kayıtsız metin aynen", () => {
  assert.equal(zMetin(ornek, (m) => m.alan), "Kasa adı");
  assert.equal(cozHata("Kasa adı", "en"), "Till name");
  assert.equal(cozHata("Kasa adı", "tr"), "Kasa adı");
  assert.equal(cozHata("Bilinmeyen", "en"), "Bilinmeyen");
  assert.throws(() => hataKaydet({ tr: "Kasa adı", en: "Register name" }), /iki İngilizcesi/);
});
