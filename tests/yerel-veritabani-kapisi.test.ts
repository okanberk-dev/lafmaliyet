// Tarayıcı denemeleri ve ölçüm betikleri bağlandıkları veritabanına deneme şube, kişi, ürün ve belge yazıp siler; yalnız bu
// bilgisayardaki Postgres'e karşı koşarlar. Kapı tek yerde: scripts/test-db.ts › isLocalDbUrl (adres ayrıştırılır, ana makine
// adı tam eşitlikle bakılır). Önceki düzenli ifade kapısı kullanıcı adında ya da alt alan adında geçen "localhost"u kabul
// ediyordu (postgres://localhost@uzak.ornek.com/prod).

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { isLocalDbUrl } from "../scripts/test-db";

test("yerel adresler kabul edilir", () => {
  for (const adres of [
    "postgres://localhost/lm_kamera_e2e",
    "postgres://postgres@localhost:5432/lm_e2e",
    "postgresql://ci:ci@127.0.0.1:5432/postgres",
    "postgres://[::1]:5432/lm_e2e",
  ]) {
    assert.equal(isLocalDbUrl(adres), true, adres);
  }
});

test("kullanıcı adında, alt alan adında ya da sorguda geçen localhost uzak adresi yerel yapmaz", () => {
  for (const adres of [
    "postgres://localhost@db.ornek.com/prod",
    "postgres://localhost:parola@db.ornek.com:5432/prod",
    "postgres://127.0.0.1.ornek.com/prod",
    "postgres://localhost.ornek.com/x",
    "postgres://u:p@uzak.ornek.com:5432/x?host=localhost",
    "postgres://uzak.ornek.com/localhost",
    "mysql://localhost/x",
    "localhost",
    "",
  ]) {
    assert.equal(isLocalDbUrl(adres), false, adres);
  }
});

test("yerel veritabanı isteyen her betik ortak kapıyı kullanır, düzenli ifade kapısı kalmadı", () => {
  const dir = "scripts";
  const betikler = readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => join(dir, f))
    .filter((f) => /E2E_DATABASE_URL|OLCUM_SUNUCU_URL/.test(readFileSync(f, "utf8")));
  assert.ok(betikler.length >= 10, `beklenenden az betik: ${betikler.join(", ")}`);
  for (const f of betikler) {
    const metin = readFileSync(f, "utf8");
    assert.match(metin, /import \{ isLocalDbUrl \} from "\.\/test-db";/, f);
    assert.match(metin, /if \(!isLocalDbUrl\((DB_URL|SUNUCU)\)\) \{/, f);
    assert.doesNotMatch(metin, /@\(localhost\|127/, f);
  }
});
