// "Kaydedilmedi" yalnız hiçbir şeyin yazılmadığı kesinse yazılır (docs/UYARILAR.md): yanıtı yolda kaybolan kontrol listesi işareti ve
// stok sayımı. Kontrol listesi gerçek bileşenle, sunucu eylemi taklit; sayımın bildirimi src/app/panel/sayim/kayit-hatasi.ts.
// Çalıştırma: npx tsx --test tests/uyari-kayit-dogrulugu.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, before, test } from "node:test";

import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { isValidElement, type Context } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { toast, useSonner, type ToastT } from "sonner";

import type { RunForm as RunFormTuru } from "../src/app/panel/kontrol/[id]/run-form";
import type { SoldOutCard as SoldOutCardTuru } from "../src/app/panel/siparisler/sold-out-card";
import { hucreKarti } from "../src/app/panel/gelir-gider/cell-rules";
import { sayimFormMetin } from "../src/app/panel/sayim/form-metin";
import { sayimKayitHatasi } from "../src/app/panel/sayim/kayit-hatasi";
import { eylemSonucu } from "../src/components/ui/action-error";
import { KodluMetin } from "../src/components/ui/kodlu-metin";
import { EN_AZ_OKUMA_MS, UyariEslikcisi } from "../src/components/ui/uyari-eslikcisi";
import type { Uyari as UyariTuru } from "../src/components/magaza/sayim-bitir";
import { depoBolumuHatasi } from "../src/lib/perakende/depo-bolumu-metin";
import { hataGoster } from "../src/lib/perakende/urun-metin";
import { islemCumlesi, uyariOku } from "../src/lib/uyari/cumle";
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
stub("../src/server/actions/menu-status", { setSoldOut: () => sunucu.cevap(), holdSoldOut: () => sunucu.cevap() });
stub("../src/server/actions/bolum-sayimi", {});
stub("../src/server/actions/stok-belgesi", {});
let RunForm: typeof RunFormTuru;
let SoldOutCard: typeof SoldOutCardTuru;
let Uyari: typeof UyariTuru;
before(async () => {
  ({ RunForm } = await import("../src/app/panel/kontrol/[id]/run-form"));
  ({ SoldOutCard } = await import("../src/app/panel/siparisler/sold-out-card"));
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

// Kontrol listesi bildirim eşlikçisiyle birlikte: kartların bir arada durması, aynı kartın sonraki denemesi, başka şube ve gün
{
  const MADDELER = [1, 2].map((id) => ({ id, label: `Madde ${id}`, type: "check", section: null, required: true, sort: id }));
  const kopuk = () => Promise.reject(new TypeError("Failed to fetch"));
  const oldu = async () => ({ ok: true, data: { completedNow: false } });
  const otur = async () => {
    for (let i = 0; i < 25; i++) await new Promise((r) => setTimeout(r, 1));
  };
  const eslik = () => {
    const nav = kur(true);
    Object.assign(ortam!.window, { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms === EN_AZ_OKUMA_MS ? 5 : ms) });
    let liste: ToastT[] = [];
    const sahneler: { kaldir(): void }[] = [];
    acilan = { kaldir: () => sahneler.forEach((s) => s.kaldir()) };
    const Izle = () => ((liste = useSonner().toasts), null);
    sahneler.push(sahne(Izle, {}), sahne(UyariEslikcisi, {}, { baglam: new Map<Context<unknown>, unknown>([[PathnameContext as Context<unknown>, "/panel/kontrol/1"]]) }));
    const yazi = (x: unknown) => String(isValidElement(x) && x.type === KodluMetin ? (x.props as { metin: string }).metin : x);
    return {
      nav,
      ekle: <S extends { kaldir(): void }>(s: S): S => (sahneler.push(s), s),
      kodlar: () => liste.map((t) => /\((P-\d{3})\)$/.exec(yazi(t.title))?.[1]),
      /** Formun açtığı madde işaretlenir */
      form: (ek: object = {}) => {
        const s = sahne(RunForm, { templateId: 1, day: "2026-12-28", title: "Açılış", items: MADDELER, answers: [], completedAt: null, renderedAt: "2026-12-28T09:00:00.000Z", photos: false, me: "Örnek", ...ek } as unknown as Parameters<typeof RunFormTuru>[0]);
        sahneler.push(s);
        return async (n: number, cevap: () => Promise<unknown>) => {
          sunucu.cevap = cevap;
          const [kap] = s.bul((el) => typeof el.props.submit === "function");
          await (kap.props.submit as (i: unknown, op: unknown) => Promise<boolean>)(MADDELER[n], { op: "check" });
          await s.bekle();
          await otur();
        };
      },
    };
  };

  test("kontrol listesi: iki madde de belirsizken biri olunca ötekinin uyarısı durur", async () => {
    const e = eslik();
    const isaretle = e.form();
    await isaretle(0, kopuk);
    await isaretle(1, kopuk);
    assert.deepEqual(e.kodlar(), ["P-202", "P-202"]);
    await isaretle(1, oldu);
    assert.deepEqual(e.kodlar(), ["P-202"]);
    await isaretle(0, oldu);
    assert.deepEqual(e.kodlar(), []);
  });

  test("kontrol listesi: belirsiz işaret çevrimdışı yeniden denenince 'Kaydedilmedi'ye dönmez, internet gelince kapanmaz", async () => {
    const e = eslik();
    const isaretle = e.form();
    await isaretle(0, kopuk);
    e.nav.onLine = false;
    await isaretle(0, kopuk);
    assert.deepEqual(e.kodlar(), ["P-202"]);
    e.nav.onLine = true;
    ortam!.window.dispatchEvent(new Event("online"));
    await otur();
    assert.deepEqual(e.kodlar(), ["P-202"]);
  });

  test("kontrol listesi: başka şubede ya da başka günde aynı maddenin başarısı belirsiz uyarıyı kapatmaz", async () => {
    for (const baska of [{ branch: "b" }, { branch: "a", day: "2026-12-29" }, { branch: "a", templateId: 2 }]) {
      const e = eslik();
      await e.form({ branch: "a" })(0, kopuk);
      await e.form(baska)(0, oldu);
      assert.deepEqual(e.kodlar(), ["P-202"], JSON.stringify(baska));
      await e.form({ branch: "a" })(0, oldu);
      assert.deepEqual(e.kodlar(), []);
      acilan?.kaldir();
      acilan = null;
      ortam?.kaldir();
      ortam = null;
    }
  });

  test("tükenenler: 'Kapalı tut' belirsizken 'Satışa aç' kesin düşerse ikisi de yazar; ürünün durumu yazılınca ikisi de kapanır", async () => {
    const e = eslik();
    const urun = { id: "u1", name: "Latte", siteName: "Latte", category: "Kahve", sizes: [], state: "card", marker: null, reopenable: true };
    const s = e.ekle(sahne(SoldOutCard, { role: "admin", entries: [urun], serverNow: Date.now() } as unknown as Parameters<typeof SoldOutCardTuru>[0]));
    const bas = async (ad: string, cevap: () => Promise<unknown>) => {
      sunucu.cevap = cevap;
      const [d] = s.bul((x) => typeof x.props.onClick === "function" && [x.props.children].flat().includes(ad));
      assert.ok(d && !d.props.disabled, ad);
      (d.props.onClick as () => void)();
      await s.bekle();
      await otur();
    };
    const dustu = (kod: "P-107" | "P-304") => async () => ({ ok: false, error: islemCumlesi({ kod, kapali: null, kesinYazilmadi: kod === "P-304", yazildi: false, kayit: null }, "tr") });
    await bas("Kapalı tut", dustu("P-107"));
    assert.deepEqual(e.kodlar(), ["P-107"]);
    await bas("Satışa aç", dustu("P-304"));
    assert.deepEqual(e.kodlar().sort(), ["P-107", "P-304"]);
    await bas("Satışa aç", async () => ({ ok: true, data: { changed: true, message: "Latte satışa açıldı" } }));
    assert.deepEqual(e.kodlar().filter(Boolean), []);
  });
}

test("gelir gider tablosu: hücrenin uyarısı ayın, satırın ve (ciro, açık gün) şubenindir", () => {
  assert.notEqual(hucreKarti("2026-12", "revenue", "a"), hucreKarti("2026-12", "revenue", "b"));
  assert.notEqual(hucreKarti("2026-12", "openDays", "a"), hucreKarti("2026-12", "openDays", null));
  assert.notEqual(hucreKarti("2026-12", "kira", "a"), hucreKarti("2026-11", "kira", "a"));
  // Öteki satırlar şubesiz yazılır: başka şube seçiliyken de aynı kayıt
  assert.equal(hucreKarti("2026-12", "kira", "a"), hucreKarti("2026-12", "kira", "b"));
});

test("yanıtı gelmeyen kaydın bildirimi sabit kimlik almaz: bir kaydın belirsiz uyarısı ötekinin yerine geçmesin", () => {
  const kok = join(__dirname, "..", "src");
  const sabit = readdirSync(kok, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f))
    .flatMap((f) => [...readFileSync(join(kok, f), "utf8").matchAll(/toastUnreachable\(\w+, ("[^"]+"|\{[^}]*\bid: "[^"]+")/g)].map((x) => `${f}: ${x[1]}`));
  assert.deepEqual(sabit, []);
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
test("mağaza sayımı: toplama, toplama onayı, sayım açma ve düzeltmeyi geri alma eylemSonucu ile yazılır", () => {
  for (const [f, eylemler] of [
    ["sayim-topla.tsx", ["sayimToplamasiOnizle", "sayimlariTopla"]],
    ["toplama-belgesi.tsx", ["stokSayiminiOnayla"]],
    ["sayim-ac-formu.tsx", ["magazaSayimiAc"]],
    ["sayim-ekrani.tsx", ["magazaBarkodDuzeltmesiniGeriAl"]],
  ] as const) {
    const kaynak = yalinKaynak(`src/components/magaza/${f}`);
    for (const e of eylemler) assert.match(kaynak, new RegExp(`eylemSonucu\\(\\(\\) => ${e}\\(`), `${f}: ${e}`);
  }
  assert.match(yalinKaynak("src/components/magaza/sayim-ekrani.tsx"), /sayimYazimi\.current\.then\(\(\) => eylemSonucu\(yaz, "kayit"\)\)/);
});
