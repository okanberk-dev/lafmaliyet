// "Kaydedilmedi" yalnız hiçbir şeyin yazılmadığı kesinse yazılır (docs/UYARILAR.md): yanıtı yolda kaybolan kontrol listesi işareti ve
// stok sayımı. Kontrol listesi gerçek bileşenle, sunucu eylemi taklit; sayımın bildirimi src/app/panel/sayim/kayit-hatasi.ts.
// Çalıştırma: npx tsx --test tests/uyari-kayit-dogrulugu.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, before, test } from "node:test";

import { toast } from "sonner";

import type { RunForm as RunFormTuru } from "../src/app/panel/kontrol/[id]/run-form";
import { sayimFormMetin } from "../src/app/panel/sayim/form-metin";
import { sayimKayitHatasi } from "../src/app/panel/sayim/kayit-hatasi";
import { uyariOku } from "../src/lib/uyari/cumle";
import { sahne, sahteOrtam, type SahteOrtam } from "./helpers/kanca-sahnesi";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
/** Sunucuda duran işaretler ve yanıtı düşüren ağ */
const sunucu = { satir: 0, cevap: async (): Promise<unknown> => ({ ok: true, data: { completedNow: false } }) };
stub("server-only", {});
stub("next/navigation", { ...require("next/navigation"), useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }) });
stub("../src/server/actions/checklists", { answerChecklistItem: () => sunucu.cevap() });
let RunForm: typeof RunFormTuru;
before(async () => {
  ({ RunForm } = await import("../src/app/panel/kontrol/[id]/run-form"));
});

let ortam: SahteOrtam | null = null;
afterEach(() => {
  toast.dismiss();
  ortam?.kaldir();
  ortam = null;
});
const kur = (cevrimici: boolean) => {
  const navigator = { onLine: cevrimici, userAgent: "", maxTouchPoints: 0 };
  ortam = sahteOrtam({ window: { location: { pathname: "/panel/kontrol/acilis", reload() {} }, setTimeout, clearTimeout, setInterval, clearInterval }, document: { documentElement: { lang: "tr" }, visibilityState: "visible", hidden: false }, navigator });
  return navigator;
};
const sonBildirim = () => {
  const t = toast.getHistory().at(-1) as { title?: unknown } | undefined;
  return String(t?.title);
};

test("kontrol listesi: işaret yazıldı ama yanıt gelmedi → 'yapılmış olabilir' (P-202); istek hiç gitmediyse 'Kaydedilmedi' (P-201)", async () => {
  const item = { id: 1, label: "Süt dolabı", type: "check", section: null, required: true, sort: 1 };
  const props = {
    templateId: 1, day: "2026-12-28", title: "Açılış", items: [item], answers: [], completedAt: null, renderedAt: "2026-12-28T09:00:00.000Z", photos: false, me: "Örnek",
  } as unknown as Parameters<typeof RunFormTuru>[0];
  const isaretle = async () => {
    const s = sahne(RunForm, props);
    const kap = s.tek((el) => typeof el.props.submit === "function", "madde");
    const oldu = await (kap.props.submit as (i: unknown, op: unknown) => Promise<boolean>)(item, { op: "check" });
    await s.bekle();
    s.kaldir();
    return oldu;
  };
  const nav = kur(true);
  sunucu.cevap = async () => {
    sunucu.satir += 1;
    throw new TypeError("Failed to fetch");
  };
  assert.equal(await isaretle(), false);
  assert.equal(sunucu.satir, 1);
  assert.match(sonBildirim(), /yapılmış olabilir.*\(P-202\)$/);
  assert.doesNotMatch(sonBildirim(), /Kaydedil(?:e)?medi/);

  nav.onLine = false;
  sunucu.cevap = () => Promise.reject(new TypeError("Failed to fetch"));
  await isaretle();
  assert.match(sonBildirim(), /^Kaydedilmedi: .*\(P-201\)$/);
});

test("stok sayımı: atılan kaydın bildirimi neyin yazıldığını söyler; belirsizse 'kaydedilemedi' demez", () => {
  const nav = kur(true);
  const soz = sayimFormMetin("tr").form;
  const cagri: string[] = [];
  const hata = (e: unknown, adim: { sayim: boolean; gitmedi: boolean }) => sayimKayitHatasi(e, adim, soz, { yenile: () => cagri.push("yenile"), yeniden: () => cagri.push("yeniden") });
  const kopuk = new TypeError("Failed to fetch");

  const belirsiz = hata(kopuk, { sayim: false, gitmedi: false });
  assert.match(belirsiz.baslik, /yapılmış olabilir.*\(P-202\)$/);
  assert.equal(belirsiz.secenek.description, soz.yazdiklarinizBuCihazdaDuruyor);
  belirsiz.secenek.action.onClick();

  nav.onLine = false;
  const gitmedi = hata(kopuk, { sayim: false, gitmedi: true });
  assert.match(gitmedi.baslik, /^Kaydedilmedi: .*\(P-201\)$/);
  // Çevrimdışıyken başlayan istek, sonra internet geldi: gitmiş olabilir
  nav.onLine = true;
  assert.match(hata(kopuk, { sayim: false, gitmedi: true }).baslik, /\(P-202\)$/);

  // Sayım yazıldı, ek kalemlerin yanıtı gelmedi: başlık yazılanı, açıklama kalanı; kod açıklamanın sonunda (Kopyala oradan)
  const ek = hata(kopuk, { sayim: true, gitmedi: false });
  assert.equal(ek.baslik, "Kalemlerin sayımı kaydedildi, ek kalemlerde sorun çıktı");
  assert.ok(ek.secenek.description.startsWith(soz.yazdiklarinizBuCihazdaDuruyor));
  assert.match(ek.secenek.description, /Panelden yanıt gelmedi; kayıt yapılmış olabilir.*\(P-202\)$/);
  assert.equal(uyariOku(ek.secenek.description)?.kod, "P-202");

  // Sayfa eski: yeniden denemek hep düşer, düğme yeniler
  const eski = hata(Object.assign(new Error("x"), { name: "UnrecognizedActionError" }), { sayim: false, gitmedi: false });
  assert.match(eski.baslik, /^Kaydedilmedi: panel güncellendi.*\(P-204\)$/);
  assert.equal(eski.secenek.action.label, "Yenile");
  eski.secenek.action.onClick();
  assert.deepEqual(cagri, ["yeniden", "yenile"]);
});

test("sayım formu bildirimini oradan kurar", () => {
  const form = yalinKaynak("src/app/panel/sayim/stock-form.tsx");
  assert.match(form, /sayimKayitHatasi\(e, adim, soz\.form, /);
  assert.doesNotMatch(yalinKaynak("src/app/panel/sayim/form-metin.ts"), /bağlantı yok gibi/);
});
