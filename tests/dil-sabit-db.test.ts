// Panel → kasa: kişi dilleri (docs/ASILPOS.md › Personel bağlantısı › Kişi dilleri; AsilPOS docs/03-ENTEGRASYON.md §4.8),
// gerçek Postgres'te, imzalı istekle ve yol işleyicisinin kendisiyle.
// - Kimse dil seçmediyse bağlantı yanıtı bayt bayt bugünkü yanıttır; alan yoktur.
// - Dil seçen bağlı personel yalnız kendi şubesinin yanıtında, yalnız kimliği ve diliyle; `surum` değişmez.
// - Kasa elinde dil tuttuğunu bildirirse (`kdil`) boş harita gider: seçimini kaldıran kişinin dili kasada da kalkar.
// - Biçim kasanın çözücüsüyle aynı (sözleşme): anahtar `s:<kimlik>`, değer "tr" ya da "en", en çok 500 satır.
// - İlk personelin `dil`i yalnız seçildiyse vardır; seçilmeyen yanıt bugünküyle aynı alanları taşır.
//
// DIL_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).

import assert from "node:assert/strict";
import { constants, generateKeyPairSync, privateDecrypt } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, inArray } from "drizzle-orm";
import type { NextRequest } from "next/server";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { signedHeaders } from "../src/lib/karaoke/signature";
import * as s from "../src/server/db/schema";

import { dilOrtami, type DilOrtami } from "./helpers/dil-db";

const SERVER_URL = process.env.DIL_TEST_DATABASE_URL;
const ANAHTAR: Record<string, string> = {
  tuzla: "tuzla-kasasi-uydurma-anahtar-0123456789-abcdefgh",
  marina: "marina-kasasi-uydurma-anahtar-0123456789-abcdef",
  nairobi: "nairobi-kasasi-uydurma-anahtar-0123456789-abcde",
};
type Sube = keyof typeof ANAHTAR;

/** Kasanın çözücüsünün aynısı (AsilPOS server/lib/panel-kisi-dili.ts › kisiDilleriniOku): sözleşme iki depoda birlikte değişir */
function kasaOkur(json: unknown): Record<string, "tr" | "en"> | null {
  if (!json || typeof json !== "object" || (json as { ok?: unknown }).ok !== true) return null;
  const alan = (json as { kisiDilleri?: unknown }).kisiDilleri;
  if (!alan || typeof alan !== "object" || Array.isArray(alan)) return null;
  const out: Record<string, "tr" | "en"> = {};
  for (const [ref, dil] of Object.entries(alan).slice(0, 500)) if (/^s:[1-9]\d{0,8}$/.test(ref) && (dil === "tr" || dil === "en")) out[ref] = dil;
  return out;
}

describe("Kişi dilleri: panelden kasaya", { skip: !SERVER_URL && "DIL_TEST_DATABASE_URL yok" }, () => {
  let o: DilOrtami;
  let route: { GET: (r: NextRequest) => Promise<Response> };
  let ilk: typeof import("../src/server/asilpos/ilk-personel");
  const kisi = {} as Record<"ada" | "bora" | "cem", { hesap: number; personel: number }>;

  const sor = async (sube: Sube, ek: Record<string, string> = {}) => {
    const u = new URL("https://panel.ornek.com/api/panel/pos/baglanti");
    for (const [k, v] of Object.entries({ sube, uygulanan: "", ksurum: "0.49.0", kbuild: "202612010900", ...ek })) u.searchParams.set(k, v);
    const satirlar: string[] = [];
    const info = console.info;
    console.info = (x: unknown) => void satirlar.push(String(x));
    try {
      const r = await route.GET(new Request(u.href, { headers: signedHeaders(ANAHTAR[sube], "GET", u, "", Date.now()) }) as unknown as NextRequest);
      const metin = await r.text();
      return { durum: r.status, metin, json: JSON.parse(metin) as Record<string, unknown>, gunluk: satirlar.join("\n") };
    } finally {
      console.info = info;
    }
  };
  const sec = (k: keyof typeof kisi, locale: "tr" | "en" | null) => o.db.update(s.users).set({ locale }).where(eq(s.users.id, kisi[k].hesap));

  before(async () => {
    o = await dilOrtami(SERVER_URL!, `lm_dil_sabit_${process.pid}`, "asil@ornek.com");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const [id, secret] of Object.entries(ANAHTAR)) await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
    for (const [k, branchId] of [["ada", "tuzla"], ["bora", "tuzla"], ["cem", "nairobi"]] as const) {
      const [h] = await o.db.insert(s.users).values({ name: k, email: `${k}@ornek.com`, role: "staff", branchId, passwordHash: "davet-bekliyor" }).returning({ id: s.users.id });
      const [p] = await o.db.insert(s.staff).values({ name: k, branchId, userId: h.id }).returning({ id: s.staff.id });
      kisi[k] = { hesap: h.id, personel: p.id };
    }
    // Panel hesabı olmayan personel haritaya hiç girmez
    await o.db.insert(s.staff).values({ name: "deniz", branchId: "tuzla" });
    route = await import("../src/app/api/panel/pos/baglanti/route");
    ilk = await import("../src/server/asilpos/ilk-personel");
  });
  after(async () => o?.kapat());
  beforeEach(async () => {
    await o.db.update(s.users).set({ locale: null }).where(inArray(s.users.id, Object.values(kisi).map((k) => k.hesap)));
  });

  test("kimse dil seçmediyse alan yok; dil seçilince yanıtın geri kalanı bayt bayt aynı, özet ve günlük değişmez", async () => {
    for (const sube of ["tuzla", "marina", "nairobi"]) {
      const once = await sor(sube);
      assert.equal(once.durum, 200, sube);
      assert.ok(!("kisiDilleri" in once.json), sube);
      assert.equal(kasaOkur(once.json), null, "kasa elindekini korur");
    }
    const once = await sor("tuzla");
    await sec("ada", "en");
    const sonra = await sor("tuzla");
    assert.equal(sonra.metin, `${once.metin.slice(0, -1)},"kisiDilleri":{"s:${kisi.ada.personel}":"en"}}`);
    assert.equal(sonra.json.surum, once.json.surum);
    assert.equal(sonra.gunluk, once.gunluk);
    assert.ok(!/kdil|kisi|s:\d/i.test(sonra.gunluk), sonra.gunluk);
  });

  test("yalnız anahtarın şubesi ve yalnız seçilmiş diller; ad ve e-posta gitmez", async () => {
    await sec("ada", "en");
    await sec("bora", "tr");
    await sec("cem", "en");
    assert.deepEqual((await sor("tuzla")).json.kisiDilleri, { [`s:${kisi.ada.personel}`]: "en", [`s:${kisi.bora.personel}`]: "tr" });
    assert.deepEqual((await sor("nairobi")).json.kisiDilleri, { [`s:${kisi.cem.personel}`]: "en" });
    assert.ok(!("kisiDilleri" in (await sor("marina")).json), "personeli olmayan şube");
    assert.ok(!/ada|bora|ornek\.com/.test((await sor("tuzla")).metin));
  });

  test("kdil: kasa dil tuttuğunu bildirince boş harita gider; sıfır, bozuk ve boş değer bugünkü yanıt", async () => {
    const once = (await sor("tuzla")).metin;
    assert.deepEqual((await sor("tuzla", { kdil: "2" })).json.kisiDilleri, {});
    assert.deepEqual(kasaOkur((await sor("tuzla", { kdil: "2" })).json), {}, "kasa elindekileri siler");
    for (const kdil of ["", "0", "-1", "abc", "1e3", "99999"]) assert.equal((await sor("tuzla", { kdil })).metin, once, kdil);
  });

  test("sözleşme: panelin yolladığı harita kasanın çözücüsünden eksiksiz geçer", async () => {
    await sec("ada", "en");
    await sec("bora", "tr");
    const { json } = await sor("tuzla", { kdil: "1" });
    assert.deepEqual(kasaOkur(json), json.kisiDilleri);
    const { KISI_DILLERI_MAX } = await import("../src/server/asilpos/kisi-dilleri");
    assert.equal(KISI_DILLERI_MAX, 500);
  });

  test("ilk personel: dil yalnız seçildiyse kasaya gider; PIN yine yalnız kasada çözülür", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const acik = publicKey.export({ format: "der", type: "spki" }).toString("base64");
    const coz = (v: string) => privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(v, "base64")).toString("utf8");
    await ilk.saveIlkPersonel(o.db, "nairobi", [{ rol: "mudur", ad: "Bora", pin: "640274" }, { rol: "patron", ad: "Ada", pin: "640273", dil: "en" }], "Asıl");
    const liste = await ilk.personelForKasa(o.db, "nairobi", acik);
    assert.deepEqual(
      liste?.map(({ pin, ...p }) => ({ ...p, pin: coz(pin) })),
      [
        { rol: "patron", ad: "Ada", dil: "en", pin: "640273" },
        { rol: "mudur", ad: "Bora", pin: "640274" },
      ],
    );
    assert.deepEqual(Object.keys(liste![1]), ["rol", "ad", "pin"], "seçilmeyende alan yok");
  });
});
