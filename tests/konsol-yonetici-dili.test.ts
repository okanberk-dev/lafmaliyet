// Yönetim konsolu › Yönetici ekle (docs/DIL.md › Nereden seçilir): var olan hesabın dili sihirbazda kendi değeriyle başlar,
// özette o yazar; yalnız değiştirilirse gider ("Varsayılan"a dönmek dahil). Yeni hesapta Varsayılan'dan başlar.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import type { YoneticiAdayi } from "../src/components/konsol-sihirbaz/yonetici-ekle";
import { sahne, turAdi } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
for (const m of ["dil", "yonetim-hesap", "invites", "settings"]) stub(`../src/server/actions/${m}`, {});

const aday = (id: number, email: string, locale: YoneticiAdayi["locale"]): YoneticiAdayi => ({ id, name: `Aday ${id}`, email, role: "manager", active: true, branchId: null, locale });
const EN = aday(1, "en@ornek.com", "en");
const BOS = aday(2, "bos@ornek.com", null);

async function sihirbaz() {
  const { YoneticiEkleSihirbazi } = await import("../src/components/konsol-sihirbaz/yonetici-ekle");
  const giden: Record<string, unknown>[] = [];
  const kaydet = async (v: Record<string, unknown>) => {
    giden.push(v);
    return { ok: true, data: { kind: "invite", userId: 9, name: "Yeni", email: "yeni@ornek.com", loginUrl: "https://ornek.com/giris" } };
  };
  const s = sahne(YoneticiEkleSihirbazi, {
    adaylar: [EN, BOS],
    kapsamSubeleri: [{ id: "tuzla", name: "Tuzla", active: true, sortOrder: 0, currency: "TRY", deletedAt: null }],
    subeAdi: {},
    emailConfigured: false,
    ikiAdimZorunlu: false,
    kullanicilarAdresi: "/panel/kullanicilar",
    createAction: kaydet as never,
    saveAction: kaydet as never,
  });
  const oge = (ad: string) => s.tek((e) => turAdi(e) === ad).props;
  return {
    s,
    giden,
    hesap: (kaynak: "yeni" | "var") => (s.tek((e) => turAdi(e) === "SecimKartlari" && e.props.name === "ye-kaynak").props.onSec as (v: string) => void)(kaynak),
    eposta: (value: string) => (s.tek((e) => e.props.id === "ye-eposta").props.onChange as (e: unknown) => void)({ target: { value } }),
    dil: () => oge("DilAlani").deger,
    sec: (v: "tr" | "en" | null) => (oge("DilAlani").onDegis as (v: unknown) => void)(v),
    ozet: () => s.bul((e) => turAdi(e) === "BilgiListesi").flatMap((e) => e.props.satirlar as [string, string][]).find(([k]) => k === "Dil")?.[1],
    gonder: async () => {
      (oge("KapsamAlani").onDegis as (v: unknown) => void)({ tur: "tum", subeler: [] });
      (oge("SihirbazCercevesi").onBitir as () => void)();
      void (oge("ConfirmPasswordDialog").onConfirm as (p: string) => Promise<unknown>)("parola");
      await s.bekle();
      return giden.at(-1)!;
    },
  };
}

test("var olan hesap: dil alanı ve özet hesabın kendi dilini gösterir; dokunulmadıysa gönderilmez", async () => {
  const w = await sihirbaz();
  assert.deepEqual([w.dil(), w.ozet()], [null, "Varsayılan"], "yeni hesap");
  w.hesap("var");
  w.eposta(EN.email);
  assert.deepEqual([w.dil(), w.ozet()], ["en", "English"]);
  const g = await w.gonder();
  assert.equal(g.id, EN.id);
  assert.ok(!("locale" in g), "değişmedi: gönderilmez");
});

test("var olan hesap: Varsayılan'a dönülür (null gider); seçim başka adaya ve yeni hesaba geçmez", async () => {
  const w = await sihirbaz();
  w.hesap("var");
  w.eposta(EN.email);
  w.sec(null);
  assert.deepEqual([w.dil(), w.ozet()], [null, "Varsayılan"]);
  w.eposta(BOS.email);
  w.sec("tr");
  assert.equal(w.dil(), "tr");
  w.eposta(EN.email);
  assert.equal(w.dil(), "en", "başka adaya yapılan seçim bu adaya geçmez");
  w.hesap("yeni");
  assert.equal(w.dil(), null);
  w.hesap("var");
  w.sec(null);
  const g = await w.gonder();
  assert.deepEqual([g.id, "locale" in g, g.locale], [EN.id, true, null]);
});

test("yeni hesap: seçilen dil gider, Varsayılan gönderilmez", async () => {
  for (const dil of ["en", null] as const) {
    const w = await sihirbaz();
    w.eposta("yeni@ornek.com");
    if (dil) w.sec(dil);
    const g = await w.gonder();
    assert.equal(g.email, "yeni@ornek.com");
    assert.equal(g.locale, dil ?? undefined);
  }
});
