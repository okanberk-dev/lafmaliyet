// Giriş sayfasındaki TR | EN düğmesi (docs/DIL.md › Ortak cihaz): düğmenin kullanıldığı yalnız o girişin formuna yazılır.
// Giriş ve çıkış sayfayı yenilemeden olur, modülün belleği sekmede yaşar: oturum açılınca unutulur, ortak cihazda sonraki
// kişinin girişine geçmez. Giriş sayfaları arasında (parola belirleme, kod adımı) geçerken durur.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { sahne, sahteOrtam, turAdi } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
stub("next/navigation", { useRouter: () => ({ refresh() {}, replace() {} }) });
stub("../src/server/actions/dil", { kisiDiliniKaydet: async (dil: string | null) => ({ ok: true, data: { dil: dil ?? "tr" } }) });
stub("../src/server/actions/yonetim-hesap", {});

test("düğmenin kullanıldığı oturum açılınca unutulur: sonraki kişinin formunda yok", async () => {
  const { GirisDili, DilAlanlari } = await import("../src/components/dil/dil-secimi");
  const { DilSaglayici } = await import("../src/components/dil/dil-saglayici");
  const g = globalThis as unknown as { location?: unknown };
  const eskiYer = g.location;
  const ortam = sahteOrtam({ document: { cookie: "", documentElement: { lang: "tr" } } });
  g.location = new URL("http://localhost/giris");
  try {
    const dugme = sahne(GirisDili, {});
    const form = sahne(DilAlanlari, {});
    const secildi = (s = form) => s.bul((e) => e.type === "input" && e.props.name === "dilSecildi").length === 1;
    const bas = (d: "tr" | "en") => (dugme.tek((e) => turAdi(e) === "DilSecenekleri").props.onSec as (v: string) => void)(d);

    assert.equal(secildi(), false, "düğmeye basılmadı");
    bas("en");
    assert.equal(secildi(), true, "düğmeyi kullanan kişinin formunda var");
    sahne(DilSaglayici, { dil: "en", kok: "giris", children: null });
    sahne(DilSaglayici, { dil: "en", children: null });
    assert.equal(secildi(), true, "giriş sayfaları arasında durur");

    // A girdi: panelin kabuğu çizildi. Çıkış ve B'nin girişi sayfa yenilenmeden aynı sekmede
    const kabuk = sahne(DilSaglayici, { dil: "tr", kok: "oturum", children: null });
    assert.equal(secildi(), false, "oturum açılınca unutulur");
    kabuk.kaldir();
    assert.equal(secildi(sahne(DilAlanlari, {})), false, "sonraki kişinin formunda yok");

    // B düğmeyi kendisi kullanırsa ona sorulur; yeniden görünen kabuk yine unutturur
    bas("tr");
    assert.equal(secildi(), true);
    sahne(DilSaglayici, { dil: "tr", kok: "oturum", children: null });
    assert.equal(secildi(), false);
  } finally {
    ortam.kaldir();
    g.location = eskiYer;
  }
});

test("Hesabım: kaydedilen seçim sunucudan gelince yerel seçim düşer; aynı sekmede seçimi olmayan sonraki kişide görünmez", async () => {
  const { HesapDili } = await import("../src/components/dil/dil-secimi");
  const s = sahne(HesapDili, { deger: null as "tr" | "en" | null });
  const secenekler = () => s.tek((e) => turAdi(e) === "DilSecenekleri").props;
  (secenekler().onSec as (v: string) => void)("en");
  await s.bekle();
  assert.equal(secenekler().deger, "en", "hemen işaretlenir");
  s.ciz({ deger: "en" });
  assert.equal(secenekler().deger, "en");
  s.ciz({ deger: null });
  assert.equal(secenekler().deger, "", "seçimi olmayan kişide Varsayılan işaretli");
});
