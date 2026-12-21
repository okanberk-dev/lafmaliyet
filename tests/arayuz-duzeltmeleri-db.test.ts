// 23 Ekim arayüz taramasının sayfa düzeltmeleri gerçek Postgres'te, sayfanın sunucu ağacı çözülerek (P4:
// tests/arayuz-duzeltmeleri.test.ts'in sayfa kaynağına bakan denetimlerinin yerine):
// - Bugün'ün başlığı gece 05:00'e kadar iş gününün adıyla ("… gecesi"), ardından günün özeti;
// - Yardım'ın "Menü düzeni" cevabı kenar çubuğunun rol ağacından (navTreeFor) yazılır;
// - personel Sayım'da yalnız açabildiği ayı açar: başka ay istenirse ay adrese yazılarak açabildiği aya döner
//   (?izinsiz=), süzgeçler kalır; ay seçicisinde yalnız açabildiği aylar. Yönetici her ayı açar.
//
// Kurulum tests/helpers/para-altin-db.ts'inki (başlangıç verisi ve iki şubenin tohumu, saat 25 Kasım 2026 09:30).
// ARAYUZ_DB_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi: test kendi geçici veritabanını açar,
// migration'ları ve başlangıç verisini uygular, sonunda siler.
// Çalıştırma: ARAYUZ_DB_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npx tsx --test tests/arayuz-duzeltmeleri-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, mock, test } from "node:test";

import { isValidElement, type ReactElement } from "react";

import { navTreeFor } from "../src/components/panel/nav";
import { longDateTR } from "../src/lib/reminders";

import { girisYap, kur, SIMDI, type Ortam } from "./helpers/para-altin-db";
import { coz, istemciKancalari } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.ARAYUZ_DB_TEST_DATABASE_URL;
const DB_NAME = `laffogato_arayuz_${process.pid}`;

type Oge = ReactElement<Record<string, unknown>>;

/** Çözülmüş sunucu ağacında yüklemi tutan öğeler (çocuklar ve öğe değerli prop'lar dahil) */
function ara(n: unknown, yuklem: (el: Oge) => boolean, out: Oge[] = []): Oge[] {
  if (Array.isArray(n)) for (const x of n) ara(x, yuklem, out);
  else if (isValidElement(n)) {
    const el = n as Oge;
    if (yuklem(el)) out.push(el);
    for (const v of Object.values(el.props ?? {})) if (isValidElement(v) || Array.isArray(v)) ara(v, yuklem, out);
  }
  return out;
}
const adi = (el: Oge) => {
  const t = el.type as { name?: string; displayName?: string } | string;
  return typeof t === "string" ? t : (t.displayName ?? t.name ?? "");
};

describe("Bugün'ün başlığı, Yardım'ın menü metni ve Sayım'ın ay kuralı, veritabanında", { skip: !SERVER_URL && "ARAYUZ_DB_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let TodayPage: () => unknown;
  let HelpPage: () => unknown;
  let StockPage: (p: { searchParams: Promise<Record<string, string>> }) => unknown;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "yok");
    istemciKancalari("/panel");
    TodayPage = (await import("../src/app/panel/bugun/page")).default as never;
    HelpPage = (await import("../src/app/panel/yardim/page")).default as never;
    StockPage = (await import("../src/app/panel/sayim/page")).default as never;
  });

  after(async () => {
    await o?.kapat();
  });

  test("Bugün: başlık gece 05:00'e kadar iş gününün adıyla ('… gecesi'), ardından günün özeti", async () => {
    await girisYap(o, o.users.tuzlaStaff, "tuzla");
    const baslik = async (an: string) => {
      mock.timers.setTime(new Date(an).getTime());
      const basliklar = ara(await coz(TodayPage()), (e) => adi(e) === "PageHeader" && e.props.description !== "Yükleniyor…");
      assert.equal(basliklar.length, 1, an);
      return String(basliklar[0].props.description);
    };
    try {
      const gunduz = await baslik("2026-11-25T09:30:00+03:00");
      assert.ok(gunduz.startsWith(`${longDateTR("2026-11-25")} · `), gunduz);
      assert.ok(gunduz.length > `${longDateTR("2026-11-25")} · `.length, "günün özeti");
      const gece = await baslik("2026-11-26T02:00:00+03:00");
      assert.ok(gece.startsWith(`${longDateTR("2026-11-25")} gecesi · `), gece);
      const sabah = await baslik("2026-11-26T05:00:00+03:00");
      assert.ok(sabah.startsWith(`${longDateTR("2026-11-26")} · `), sabah);
    } finally {
      mock.timers.setTime(SIMDI.getTime());
    }
  });

  test("Yardım: 'Menü düzeni' kenar çubuğunun ağacından; yönetici menüsü gruplarıyla, personel listesi ve Hesabım", async () => {
    await girisYap(o, o.users.admin, "tuzla");
    const [faq] = ara(await coz(HelpPage()), (e) => adi(e) === "HelpFaq");
    assert.ok(faq, "Yardım'ın soruları");
    const menu = (faq.props.groups as { items: { id: string; text: string }[] }[]).flatMap((g) => g.items).find((i) => i.id === "menu");
    assert.ok(menu, "Menü düzeni sorusu");
    const yonetici = navTreeFor("admin")
      .map((n) => (n.children ? `${n.label} (${n.children.map((c) => c.label).join(", ")})` : n.label))
      .join(" · ");
    const personel = [...navTreeFor("staff").flatMap((n): { label: string }[] => n.children ?? [n]).map((n) => n.label), "Hesabım"];
    const liste = `${personel.slice(0, -1).join(", ")} ve ${personel.at(-1)}`;
    // Aranan metin (textOf) öğe sınırlarında boşluk bırakır: boşluklar tekleşir, noktalamadan önceki atılır
    const metin = menu.text.replace(/\s+/g, " ").replace(/ ([.,])/g, "$1");
    assert.ok(metin.includes(`Sol menü: ${yonetici}.`), metin);
    assert.ok(metin.includes(`Personel yalnızca ${liste} ekranlarını görür.`), metin);
  });

  test("Sayım: personel yalnız açabildiği ayı açar, ay adrese yazılır; yönetici her ayı", async () => {
    const ac = async (sp: Record<string, string>) => {
      try {
        return { agac: await coz(StockPage({ searchParams: Promise.resolve(sp) })) };
      } catch (e) {
        const to = (e as { to?: string }).to;
        if (to === undefined) throw e;
        return { yonlendirme: to };
      }
    };
    const aylar = (r: { agac?: unknown }) => {
      const [secici] = ara(r.agac, (e) => adi(e) === "CountMonthPicker");
      assert.ok(secici, "ay seçicisi");
      return secici.props.months as string[];
    };
    // 25 Kasım (ayın 10'u geçti): personel yalnız bu ayı sayar
    await girisYap(o, o.users.tuzlaStaff, "tuzla");
    assert.deepEqual(await ac({ ay: "2026-10" }), { yonlendirme: "/panel/sayim?ay=2026-11&izinsiz=2026-10" }, "geçen ay kapalı: bu aya, nedeniyle");
    assert.deepEqual(await ac({ ay: "2026-10", ara: "süt", durum: "eksik" }), { yonlendirme: "/panel/sayim?ay=2026-11&izinsiz=2026-10&ara=s%C3%BCt&durum=eksik" }, "süzgeçler kalır");
    assert.deepEqual(await ac({}), { yonlendirme: "/panel/sayim?ay=2026-11" }, "ay adrese yazılır");
    const kendi = await ac({ ay: "2026-11" });
    assert.equal(kendi.yonlendirme, undefined);
    assert.deepEqual(aylar(kendi), ["2026-11"], "seçicide yalnız açabildiği ay");
    // Yönetici: geçen ay da açılır, seçicide verisi olan aylar ve bu ay
    await girisYap(o, o.users.admin, "tuzla");
    const yonetici = await ac({ ay: "2026-10" });
    assert.equal(yonetici.yonlendirme, undefined, "yönetici geçen ayı açar");
    const secilebilir = aylar(yonetici);
    assert.ok(secilebilir.includes("2026-10") && secilebilir.includes("2026-11"), secilebilir.join(", "));
    assert.ok(secilebilir.length > 2, `verisi olan aylar da: ${secilebilir.join(", ")}`);
  });
});
