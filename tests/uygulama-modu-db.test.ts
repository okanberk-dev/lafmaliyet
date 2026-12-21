// Hesap'taki "Telefona uygulama olarak ekle" kartı yalnız yöneticide (K19), gerçek Postgres'te Hesap sayfasının sunucu
// ağacı çözülerek (P4: tests/uygulama-modu.test.ts'in sayfa kaynağına bakan denetiminin yerine). Personelin ve müdürün
// Hesap'ı aynı kalır; yöneticide kart bir kez, "uygulama" çapasıyla (Yardım ve bildirim oraya iner). Muhasebeci kaldırılan
// rol: oturumu tanınmaz, Hesap'ı açamaz (src/lib/roles.ts › RETIRED_ROLES).
//
// Kurulum tests/helpers/para-altin-db.ts'inki. UYGULAMA_MODU_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres
// sunucusunun adresi: test kendi geçici veritabanını açar, migration'ları ve başlangıç verisini uygular, sonunda siler.
// Çalıştırma: UYGULAMA_MODU_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npx tsx --test tests/uygulama-modu-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { isValidElement, type ReactElement } from "react";

import { girisYap, kur, type Ortam } from "./helpers/para-altin-db";
import { coz, istemciKancalari } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.UYGULAMA_MODU_TEST_DATABASE_URL;
const DB_NAME = `laffogato_uygulama_modu_${process.pid}`;

type Oge = ReactElement<Record<string, unknown>>;

/** Çözülmüş ağaçta yüklemi tutan öğeler; `ust`: öğenin bir üstündeki öğe */
function ara(n: unknown, yuklem: (el: Oge) => boolean, ust: Oge | null = null, out: { el: Oge; ust: Oge | null }[] = []) {
  if (Array.isArray(n)) for (const x of n) ara(x, yuklem, ust, out);
  else if (isValidElement(n)) {
    const el = n as Oge;
    if (yuklem(el)) out.push({ el, ust });
    for (const v of Object.values(el.props ?? {})) if (isValidElement(v) || Array.isArray(v)) ara(v, yuklem, el, out);
  }
  return out;
}
const adi = (el: Oge) => {
  const t = el.type as { name?: string; displayName?: string } | string;
  return typeof t === "string" ? t : (t.displayName ?? t.name ?? "");
};

describe("Hesap: uygulama olarak ekle kartı yalnız yöneticide, veritabanında", { skip: !SERVER_URL && "UYGULAMA_MODU_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let AccountPage: () => unknown;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "yok");
    istemciKancalari("/panel/hesap");
    AccountPage = (await import("../src/app/panel/hesap/page")).default as never;
  });

  after(async () => {
    await o?.kapat();
  });

  test("yönetici: kart bir kez, 'uygulama' çapalı kartın içinde; personel ve müdürde yok", async () => {
    const kartlar = async (kim: number) => {
      await girisYap(o, kim, "tuzla");
      const agac = await coz(AccountPage());
      assert.ok(ara(agac, (e) => adi(e) === "PasswordForm").length > 0, "Hesap'ın içeriği çizildi");
      return ara(agac, (e) => adi(e) === "InstallAppCard");
    };
    const yonetici = await kartlar(o.users.admin);
    assert.equal(yonetici.length, 1);
    assert.equal(yonetici[0].ust?.props.id, "uygulama");
    for (const [ne, kim] of [
      ["personel", o.users.tuzlaStaff],
      ["müdür", o.users.tuzlaManager],
      ["Marina personeli", o.users.marinaStaff],
    ] as const) {
      assert.deepEqual(await kartlar(kim), [], ne);
    }
  });
});
