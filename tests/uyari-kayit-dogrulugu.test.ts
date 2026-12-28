// "Kaydedilmedi" yalnız hiçbir şeyin yazılmadığı kesinse yazılır (docs/UYARILAR.md): yanıtı yolda kaybolan kontrol listesi işareti ve
// stok sayımı. Kontrol listesi gerçek bileşenle, sunucu eylemi taklit; sayımın bildirimi src/app/panel/sayim/kayit-hatasi.ts.
// Çalıştırma: npx tsx --test tests/uyari-kayit-dogrulugu.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, before, test } from "node:test";

import { renderToStaticMarkup } from "react-dom/server";
import { toast } from "sonner";

import type { RunForm as RunFormTuru } from "../src/app/panel/kontrol/[id]/run-form";
import { sayimFormMetin } from "../src/app/panel/sayim/form-metin";
import { sayimKayitHatasi } from "../src/app/panel/sayim/kayit-hatasi";
import { eylemSonucu } from "../src/components/ui/action-error";
import type { Uyari as UyariTuru } from "../src/components/magaza/sayim-bitir";
import { depoBolumuHatasi } from "../src/lib/perakende/depo-bolumu-metin";
import { hataGoster } from "../src/lib/perakende/urun-metin";
import { uyariOku } from "../src/lib/uyari/cumle";
import { sahne, sahteOrtam, type SahteOrtam } from "./helpers/kanca-sahnesi";
import { yalinKaynak } from "./helpers/yalin-kaynak";

// sonner bildirimi bir sonraki karede kapatır
Object.assign(globalThis, { requestAnimationFrame: (fn: () => void) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout });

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
stub("../src/server/actions/bolum-sayimi", {});
stub("../src/server/actions/stok-belgesi", {});
let RunForm: typeof RunFormTuru;
let Uyari: typeof UyariTuru;
before(async () => {
  ({ RunForm } = await import("../src/app/panel/kontrol/[id]/run-form"));
  ({ Uyari } = await import("../src/components/magaza/sayim-bitir"));
});

let ortam: SahteOrtam | null = null;
/** Test düşse de kapanacak sahne (içindeki saat süreci açık tutar) */
let acilan: { kaldir(): void } | null = null;
afterEach(() => {
  toast.dismiss();
  acilan?.kaldir();
  acilan = null;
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

test("kontrol listesi: belirsiz işaretin kartını başka maddenin sonucu değiştirmez, aynı maddenin başarısı kapatır", async () => {
  kur(true);
  const maddeler = [1, 2].map((id) => ({ id, label: `Madde ${id}`, type: "check", section: null, required: true, sort: id }));
  const props = {
    templateId: 1, day: "2026-12-28", title: "Açılış", items: maddeler, answers: [], completedAt: null, renderedAt: "2026-12-28T09:00:00.000Z", photos: false, me: "Örnek",
  } as unknown as Parameters<typeof RunFormTuru>[0];
  const s = sahne(RunForm, props);
  acilan = s;
  const isaretle = async (n: number) => {
    const [kap] = s.bul((el) => typeof el.props.submit === "function");
    await (kap.props.submit as (i: unknown, op: unknown) => Promise<boolean>)(maddeler[n], { op: "check" });
    await s.bekle();
  };
  const acik = () => (toast.getToasts() as { title?: unknown }[]).map((t) => String(t.title));
  const duser = (hata: string) => async () => ({ ok: false, error: hata });
  sunucu.cevap = () => Promise.reject(new TypeError("Failed to fetch"));
  await isaretle(0);
  assert.equal(acik().filter((x) => /\(P-202\)$/.test(x)).length, 1);
  // Öteki madde kesin olarak kaydedilmedi: birincinin sonucu hâlâ belirsiz, kartı durur
  sunucu.cevap = () => Promise.reject(Object.assign(new Error("x"), { name: "UnrecognizedActionError" }));
  await isaretle(1);
  assert.deepEqual(acik().map((x) => x.slice(-7)).sort(), ["(P-202)", "(P-204)"]);
  sunucu.cevap = async () => ({ ok: true, data: { completedNow: false } });
  await isaretle(1);
  assert.deepEqual(acik().map((x) => x.slice(-7)), ["(P-202)"]);
  // Aynı madde bu kez oldu
  sunucu.cevap = duser("Bu liste değişti");
  await isaretle(0);
  assert.ok(acik().some((x) => /\(P-202\)$/.test(x)), "reddedilen deneme sonucu belirli kılmaz");
  sunucu.cevap = async () => ({ ok: true, data: { completedNow: false } });
  await isaretle(0);
  assert.ok(!acik().some((x) => /\(P-202\)$/.test(x)));
});

test("stok sayımı: atılan kaydın bildirimi neyin yazıldığını söyler; belirsizse 'kaydedilemedi' demez", () => {
  const nav = kur(true);
  const soz = sayimFormMetin("tr").form;
  const cagri: string[] = [];
  const hata = (e: unknown, adim: { sayim: boolean; gitmedi: boolean }) => sayimKayitHatasi(e, adim, soz, { yenile: () => cagri.push("yenile"), yeniden: () => cagri.push("yeniden") });
  const kopuk = new TypeError("Failed to fetch");

  const belirsiz = hata(kopuk, { sayim: false, gitmedi: false });
  assert.match(belirsiz.error, /yapılmış olabilir.*\(P-202\)$/);
  assert.equal(belirsiz.secenek.description, soz.yazdiklarinizBuCihazdaDuruyor);
  belirsiz.secenek.action.onClick();

  nav.onLine = false;
  const gitmedi = hata(kopuk, { sayim: false, gitmedi: true });
  assert.match(gitmedi.error, /^Kaydedilmedi: .*\(P-201\)$/);
  // Çevrimdışıyken başlayan istek, sonra internet geldi: gitmiş olabilir
  nav.onLine = true;
  assert.match(hata(kopuk, { sayim: false, gitmedi: true }).error, /\(P-202\)$/);

  // Sayım yazıldı, ek kalemlerin yanıtı gelmedi: başlık yazılanı, açıklama kalanı; kod açıklamanın sonunda (Kopyala oradan)
  const ek = hata(kopuk, { sayim: true, gitmedi: false });
  assert.equal(ek.error, "Kalemlerin sayımı kaydedildi, ek kalemlerde sorun çıktı");
  assert.ok(ek.secenek.description.startsWith(soz.yazdiklarinizBuCihazdaDuruyor));
  assert.match(ek.secenek.description, /Panelden yanıt gelmedi; kayıt yapılmış olabilir.*\(P-202\)$/);
  assert.equal(uyariOku(ek.secenek.description)?.kod, "P-202");

  // Sayfa eski: yeniden denemek hep düşer, düğme yeniler
  const eski = hata(Object.assign(new Error("x"), { name: "UnrecognizedActionError" }), { sayim: false, gitmedi: false });
  assert.match(eski.error, /^Kaydedilmedi: panel güncellendi.*\(P-204\)$/);
  assert.equal(eski.secenek.action.label, "Yenile");
  eski.secenek.action.onClick();
  assert.deepEqual(cagri, ["yeniden", "yenile"]);
});

test("sayım formu bildirimini oradan kurar", () => {
  const form = yalinKaynak("src/app/panel/sayim/stock-form.tsx");
  assert.match(form, /sayimKayitHatasi\(e, adim, soz\.form, /);
  assert.doesNotMatch(yalinKaynak("src/app/panel/sayim/form-metin.ts"), /bağlantı yok gibi/);
});

test("hatasını kendi satırında gösteren ekran: atılan eylem de sonuç olur, 'yapılmış olabilir' der; mağazanın dilinde", async () => {
  const nav = kur(true);
  assert.deepEqual(await eylemSonucu(async () => ({ ok: true as const, data: 5 }), "kayit"), { ok: true, data: 5 });
  assert.deepEqual(await eylemSonucu(async () => ({ ok: false as const, error: "Bu sayım kapandı" }), "kayit"), { ok: false, error: "Bu sayım kapandı" });
  const kopan = () => Promise.reject<{ ok: true }>(new TypeError("Failed to fetch"));
  const yazan = await eylemSonucu(kopan, "kayit");
  assert.ok(!yazan.ok);
  assert.match(yazan.error, /yapılmış olabilir.*\(P-202\)$/);
  const okuyan = await eylemSonucu(kopan, "oku");
  assert.ok(!okuyan.ok && /\(P-202\)$/.test(okuyan.error) && !/yapılmış olabilir/.test(okuyan.error));
  // İngilizce mağaza, Türkçe sayfa: aynı uyarı İngilizce, kodu aynı
  for (const en of [hataGoster(yazan.error, "en", "tr"), depoBolumuHatasi("en", yazan.error)]) assert.match(en, /^No answer from the panel; .*\(P-202\)$/);
  nav.onLine = false;
  const gitmeyen = await eylemSonucu(kopan, "kayit");
  assert.ok(!gitmeyen.ok && /^Kaydedilmedi: .*\(P-201\)$/.test(gitmeyen.error));
  // Satırın altında Kopyala; kodsuz satırda yok
  const ciz = (metin: string) => renderToStaticMarkup(Uyari({ ton: "bad", alert: true, children: metin }));
  assert.match(ciz(yazan.error), /role="alert"[^]*\(P-202\)[^]*data-kopyala/);
  assert.doesNotMatch(ciz("Sayılacak bölüm seçin"), /data-kopyala/);
});

// Öbür mağaza ekranları gerçek bileşenleriyle, hatası düşürülen eylemlerin listesiyle birlikte: tests/uyari-magaza-ekranlari.test.ts
test("mağaza sayımı: toplama, toplama onayı, yeni bölüm ve bölüm adı eylemSonucu ile yazılır", () => {
  for (const [f, eylemler] of [
    ["sayim-topla.tsx", ["sayimToplamasiOnizle", "sayimlariTopla"]],
    ["toplama-belgesi.tsx", ["stokSayiminiOnayla"]],
    ["sayim-ac-formu.tsx", ["magazaBolumuEkle"]],
    ["sayim-ekrani.tsx", ["magazaDepoBolumuKaydet"]],
  ] as const) {
    const kaynak = yalinKaynak(`src/components/magaza/${f}`);
    for (const e of eylemler) assert.match(kaynak, new RegExp(`eylemSonucu\\(\\(\\) => ${e}\\(`), `${f}: ${e}`);
  }
  assert.match(yalinKaynak("src/components/magaza/sayim-ekrani.tsx"), /sayimYazimi\.current\.then\(\(\) => eylemSonucu\(is, "kayit"\)\)/);
});
