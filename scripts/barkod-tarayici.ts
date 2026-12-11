/**
 * Barkod okuyucu katmanının gerçek Chromium denemesi (KP-47a; docs/BARKOD.md › Tarayıcı denemesi (teknik)). Kanca
 * (useBarkodOkuyucu) ve okutma kutusu (OkutmaKutusu) esbuild ile geçici bir HTML düzeneğine derlenir; uygulamaya yeni
 * rota eklenmez. Tuşlar Chrome DevTools Protokolü ile gönderilir: Input.dispatchKeyEvent (klavye gibi okuyucu, ZEBRA
 * TC21 DataWedge "Send characters as events"; hızlı, 0 ms, 50 ms ve insan hızında) ve Input.insertText (DataWedge'in
 * varsayılan dize biçimi, IME commitText). İkinci tur Android Chrome öykünmesiyle (dokunmatik, mobil görüntü alanı,
 * İngilizce metinler) koşar.
 *
 *   npx tsx scripts/barkod-tarayici.ts            # ya da: npm run barkod:tarayici
 *
 * Neden `npm test`'te değil: Playwright panelin bağımlılığı değil (CI'da Chromium yok) ve deneme gerçek zamanlıdır (tuş
 * aralıkları milisaniye); yük altındaki makinede birim testi gibi her koşuda kararlı olması beklenemez. Saf kuralların
 * hepsi tests/barkod-okuyucu.test.ts'te. `.next` derlemesi varsa (npx next build) panelin CSS'i düzeneğe eklenir ve
 * kutunun ölçüleri (48 px kutu, 44 px düğme) de denetlenir; yoksa ölçü adımı atlanır.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const root = process.cwd();
const yukle = createRequire(join(root, "package.json"));

// ── Kullanılan kadarının tipi (Playwright ve esbuild panelin bağımlılığı değil; require ile yüklenir) ──────────────────

interface Cdp {
  send(yontem: string, parametre?: Record<string, unknown>): Promise<unknown>;
}
interface Sayfa {
  setContent(html: string, o: { waitUntil: "load" }): Promise<void>;
  evaluate<T, A = undefined>(f: (a: A) => T | Promise<T>, a?: A): Promise<T>;
  waitForFunction(f: string): Promise<unknown>;
  tap(secici: string): Promise<void>;
  focus(secici: string): Promise<void>;
  touchscreen: { tap(x: number, y: number): Promise<void> };
  on(olay: "pageerror", f: (e: Error) => void): void;
  on(olay: "console", f: (m: { type(): string; text(): string }) => void): void;
}
interface Baglam {
  newPage(): Promise<Sayfa>;
  newCDPSession(p: Sayfa): Promise<Cdp>;
  close(): Promise<void>;
}
interface Tarayici {
  newContext(o?: Record<string, unknown>): Promise<Baglam>;
  close(): Promise<void>;
  version(): string;
}
interface Esbuild {
  build(o: Record<string, unknown>): Promise<{ outputFiles: { text: string }[] }>;
}

// ── Düzenek ─────────────────────────────────────────────────────────────────────────────────────────────────

const GIRIS = `
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";
import { OkutmaKutusu } from "@/components/barkod/okutma-kutusu";

const w = window as unknown as Record<string, unknown> & { __olay: Record<string, unknown>[]; __dil?: "tr" | "en" };
w.__olay = [];
const kaydet = (tur: string) => (o: object) => { w.__olay.push({ tur, ...o }); };

function Sayfa() {
  const [etkin, setEtkin] = useState(true);
  const [sustur, setSustur] = useState(true);
  const [ara, setAra] = useState("");
  w.__etkin = setEtkin;
  w.__sustur = setSustur;
  useBarkodOkuyucu({ etkin, tekrarSustur: sustur, ses: true, onOkut: kaydet("okut"), onHata: kaydet("hata") });
  return (
    <main style={{ padding: 16, display: "grid", gap: 12, maxWidth: 480 }}>
      <form onSubmit={(e) => { e.preventDefault(); w.__olay.push({ tur: "gonder", ara }); }}>
        <input id="ara" value={ara} onChange={(e) => setAra(e.target.value)} aria-label="Ara" />
      </form>
      <input id="duz" aria-label="Düz" />
      <textarea id="not" aria-label="Not" />
      <OkutmaKutusu dil={w.__dil ?? "tr"} id="kutu" autoFocus={false} tekrarSustur={sustur}
        onOkut={kaydet("kutu-okut")} onHata={kaydet("kutu-hata")} />
      <div id="bos" style={{ height: 200 }} />
    </main>
  );
}
createRoot(document.getElementById("kok")!).render(<Sayfa />);
`;

async function derle(): Promise<string> {
  const esbuild = yukle("esbuild") as Esbuild;
  const r = await esbuild.build({
    stdin: { contents: GIRIS, loader: "tsx", resolveDir: root, sourcefile: "barkod-duzenek.tsx" },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    tsconfig: join(root, "tsconfig.json"),
    define: { "process.env.NODE_ENV": '"development"' },
    banner: { js: "globalThis.process ??= { env: {} };" },
    logLevel: "error",
  });
  return r.outputFiles[0].text;
}

/** Panelin derlenmiş CSS'i (varsa): kutunun ölçüsü gerçek sınıflarla denetlenir */
function panelCss(): string | null {
  const yerler = [join(root, ".next/static/chunks"), join(root, ".next/static/css")];
  const css = yerler.flatMap((d) => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(d, f), "utf8")) : []));
  return css.length ? css.join("\n") : null;
}

function html(js: string, css: string | null, dil: "tr" | "en"): string {
  return `<!doctype html><html lang="${dil}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>${css ?? ""}</style></head><body><div id="kok"></div>
<script>window.__dil=${JSON.stringify(dil)};/* tsx, page.evaluate'e verilen işlevlere __name ekler */window.__name=(f)=>f;</script><script>${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
}

// ── Tuşlar ──────────────────────────────────────────────────────────────────────────────────────────────────

const uyu = (ms: number) => new Promise((r) => setTimeout(r, ms));

function tusTanimi(c: string): Record<string, unknown> {
  if (c === "Enter") return { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r", unmodifiedText: "\r" };
  if (c === "Tab") return { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 };
  if (/^[0-9]$/.test(c)) return { key: c, code: `Digit${c}`, windowsVirtualKeyCode: 48 + Number(c), text: c, unmodifiedText: c };
  if (/^[A-Z]$/.test(c)) return { key: c, code: `Key${c}`, windowsVirtualKeyCode: c.charCodeAt(0), text: c, unmodifiedText: c.toLowerCase(), modifiers: 8 };
  if (/^[a-z]$/.test(c)) return { key: c, code: `Key${c.toUpperCase()}`, windowsVirtualKeyCode: c.toUpperCase().charCodeAt(0), text: c, unmodifiedText: c };
  if (c === "-") return { key: "-", code: "Minus", windowsVirtualKeyCode: 189, text: "-", unmodifiedText: "-" };
  return { key: c, text: c, unmodifiedText: c };
}

async function tus(cdp: Cdp, c: string): Promise<void> {
  const t = tusTanimi(c);
  await cdp.send("Input.dispatchKeyEvent", { type: t.text ? "keyDown" : "rawKeyDown", ...t });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...t, text: undefined, unmodifiedText: undefined });
}

/** Metni verilen aralıkla yazar (0: bekleme yok, olaylar art arda); `son` Enter ya da Tab */
async function yaz(cdp: Cdp, metin: string, aralik: number, son?: "Enter" | "Tab"): Promise<void> {
  const tuslar = [...metin, ...(son ? [son] : [])];
  if (aralik === 0) {
    await Promise.all(tuslar.map((c) => tus(cdp, c)));
    return;
  }
  for (let i = 0; i < tuslar.length; i++) {
    if (i > 0) await uyu(aralik);
    await tus(cdp, tuslar[i]);
  }
}

// ── Denetimler ──────────────────────────────────────────────────────────────────────────────────────────────

interface Durum {
  olay: Record<string, unknown>[];
  ara: string;
  duz: string;
  not: string;
  kutu: string;
  odak: string;
  secim: number | null;
}

async function durum(p: Sayfa): Promise<Durum> {
  return p.evaluate(() => {
    const w = window as unknown as { __olay: Record<string, unknown>[] };
    const v = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
    const a = document.activeElement as HTMLInputElement | null;
    let secim: number | null = null;
    try {
      secim = a?.selectionStart ?? null;
    } catch {
      secim = null;
    }
    return { olay: w.__olay.splice(0), ara: v("ara"), duz: v("duz"), not: v("not"), kutu: v("kutu"), odak: a?.id || a?.tagName || "", secim };
  });
}

async function kur(p: Sayfa, id: string, deger: string, secim?: number): Promise<void> {
  await p.focus(`#${id}`);
  await p.evaluate(
    ([i, d, s]) => {
      const el = document.getElementById(i) as HTMLInputElement;
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, d);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      if (s !== null) el.setSelectionRange(s, s);
    },
    [id, deger, secim ?? null] as [string, string, number | null],
  );
  await p.evaluate(() => (window as unknown as { __olay: unknown[] }).__olay.splice(0));
}

const sonuclar: { tur: string; ad: string; tamam: boolean; ayrinti: string }[] = [];

async function adim(tur: string, ad: string, f: () => Promise<string | null>): Promise<void> {
  try {
    const hata = await f();
    sonuclar.push({ tur, ad, tamam: hata === null, ayrinti: hata ?? "" });
  } catch (e) {
    sonuclar.push({ tur, ad, tamam: false, ayrinti: e instanceof Error ? e.message : String(e) });
  }
}

function bekle(kosul: boolean, mesaj: string): string | null {
  return kosul ? null : mesaj;
}

const tek = (o: Record<string, unknown>[], tur: string) => o.filter((x) => x.tur === tur);
const ozet = (d: Durum) => JSON.stringify(d);

const EAN13 = "4006381333931";
const EAN13_BOZUK = "4006381333932";

async function masaustu(tarayici: Tarayici, js: string, css: string | null): Promise<void> {
  const ctx = await tarayici.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  const hatalar: string[] = [];
  p.on("pageerror", (e) => hatalar.push(e.message));
  p.on("console", (m) => m.type() === "error" && hatalar.push(m.text()));
  await p.setContent(html(js, css, "tr"), { waitUntil: "load" });
  await p.waitForFunction("document.getElementById('kutu') !== null");
  const cdp = await ctx.newCDPSession(p);
  const T = "Masaüstü Chrome";

  await adim(T, "insan yazımı (120 ms) denetimli kutuya düşer", async () => {
    await kur(p, "ara", "");
    await yaz(cdp, "hali", 120);
    await uyu(250);
    const d = await durum(p);
    return bekle(d.ara === "hali" && !tek(d.olay, "okut").length, ozet(d));
  });

  await adim(T, "okutma (5 ms) + Enter: kod kutuya düşmez, form gönderilmez, kutu dokunulmadan kalır", async () => {
    await yaz(cdp, EAN13, 5, "Enter");
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "okut");
    return bekle(d.ara === "hali" && o.length === 1 && o[0].kod === EAN13 && o[0].bicim === "ean_13" && o[0].kaynak === "okuyucu" && !tek(d.olay, "gonder").length, ozet(d));
  });

  await adim(T, "0 ms patlama + Enter (DataWedge varsayılanı)", async () => {
    await yaz(cdp, "96385074", 0, "Enter");
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "okut");
    return bekle(d.ara === "hali" && o.length === 1 && o[0].kod === "96385074" && o[0].bicim === "ean_8" && !tek(d.olay, "gonder").length, ozet(d));
  });

  await adim(T, "son eksiz patlama (3 ms): sessizlikten sonra okutma", async () => {
    await yaz(cdp, "MC-TWL-0042", 3);
    await uyu(300);
    const d = await durum(p);
    const o = tek(d.olay, "okut");
    return bekle(d.ara === "hali" && o.length === 1 && o[0].kod === "MC-TWL-0042" && o[0].bicim === "diger", ozet(d));
  });

  await adim(T, "Tab son eki: denetimsiz kutu ve imleç yerinde, odak kaymaz", async () => {
    await kur(p, "duz", "abc", 1);
    await yaz(cdp, "036000291452", 5, "Tab");
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "okut");
    return bekle(d.duz === "abc" && d.odak === "duz" && d.secim === 1 && o.length === 1 && o[0].bicim === "upc_a", ozet(d));
  });

  await adim(T, "çok satırlı alanın ortasında okutma: metin ve imleç aynı, satır sonu eklenmez", async () => {
    await kur(p, "not", "hello world", 5);
    await yaz(cdp, "04252614", 4, "Enter");
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "okut");
    return bekle(d.not === "hello world" && d.secim === 5 && o.length === 1 && o[0].bicim === "upc_e" && o[0].upcA === "042100005264", ozet(d));
  });

  await adim(T, "sağlaması bozuk EAN-13: okunamadı (hata), kutu dokunulmadan kalır", async () => {
    await kur(p, "ara", "");
    await yaz(cdp, EAN13_BOZUK, 5, "Enter");
    await uyu(250);
    const d = await durum(p);
    const h = tek(d.olay, "hata");
    return bekle(d.ara === "" && h.length === 1 && h[0].neden === "saglama" && !tek(d.olay, "okut").length && !tek(d.olay, "gonder").length, ozet(d));
  });

  await adim(T, "aynı kod 1,5 sn içinde iki kez: susturulur; susturma kapalıyken ikisi de sayılır", async () => {
    await yaz(cdp, "6161000000002", 4, "Enter");
    await uyu(300);
    await yaz(cdp, "6161000000002", 4, "Enter");
    await uyu(250);
    const d1 = await durum(p);
    await p.evaluate(() => (window as unknown as { __sustur: (v: boolean) => void }).__sustur(false));
    await uyu(50);
    await yaz(cdp, "6161000000002", 4, "Enter");
    await uyu(300);
    await yaz(cdp, "6161000000002", 4, "Enter");
    await uyu(250);
    const d2 = await durum(p);
    await p.evaluate(() => (window as unknown as { __sustur: (v: boolean) => void }).__sustur(true));
    return bekle(tek(d1.olay, "okut").length === 1 && tek(d2.olay, "okut").length === 2 && d2.ara === "", `${ozet(d1)} ${ozet(d2)}`);
  });

  await adim(T, "insan 13 hane yazıp Enter'a basar (90 ms): kod kutuda, form gönderilir, okutma yok", async () => {
    await kur(p, "ara", "");
    await yaz(cdp, EAN13, 90, "Enter");
    await uyu(250);
    const d = await durum(p);
    const g = tek(d.olay, "gonder");
    return bekle(d.ara === EAN13 && g.length === 1 && g[0].ara === EAN13 && !tek(d.olay, "okut").length, ozet(d));
  });

  await adim(T, "DataWedge 50 ms gecikme: okuyucu hızı değil, kod kutuya düşer (kurulumda en çok 30 ms)", async () => {
    await kur(p, "duz", "");
    await yaz(cdp, EAN13, 50, "Enter");
    await uyu(250);
    const d = await durum(p);
    return bekle(d.duz === EAN13 && !tek(d.olay, "okut").length, ozet(d));
  });

  await adim(T, "kafe gibi: etkin=false iken dinleyici yok, hızlı patlama da kutuya düşer", async () => {
    await p.evaluate(() => (window as unknown as { __etkin: (v: boolean) => void }).__etkin(false));
    await uyu(50);
    await kur(p, "duz", "");
    await yaz(cdp, EAN13, 5, "Enter");
    await uyu(250);
    const d = await durum(p);
    await p.evaluate(() => (window as unknown as { __etkin: (v: boolean) => void }).__etkin(true));
    await uyu(50);
    return bekle(d.duz === EAN13 && !tek(d.olay, "okut").length, ozet(d));
  });

  await adim(T, "odakta yazı kutusu yokken okutma", async () => {
    await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await yaz(cdp, "96385074", 5, "Enter");
    await uyu(250);
    const d = await durum(p);
    return bekle(tek(d.olay, "okut").length === 1, ozet(d));
  });

  await adim(T, "okutma kutusu: DataWedge dize biçimi (229 + insertText + Enter) tek okutma, kutu boş", async () => {
    await kur(p, "kutu", "");
    await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Unidentified", windowsVirtualKeyCode: 229 });
    await cdp.send("Input.insertText", { text: EAN13 });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Unidentified", windowsVirtualKeyCode: 229 });
    await tus(cdp, "Enter");
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "kutu-okut");
    return bekle(d.kutu === "" && o.length === 1 && o[0].kaynak === "metin" && o[0].kod === EAN13 && !tek(d.olay, "okut").length, ozet(d));
  });

  await adim(T, "okutma kutusu: elle yazılıp Enter (120 ms) okutma sayılır; bozuk sağlama hata", async () => {
    await kur(p, "kutu", "");
    await yaz(cdp, "96385074", 120, "Enter");
    await uyu(200);
    const d1 = await durum(p);
    await yaz(cdp, EAN13_BOZUK, 110, "Enter");
    await uyu(200);
    const d2 = await durum(p);
    const o = tek(d1.olay, "kutu-okut");
    const h = tek(d2.olay, "kutu-hata");
    return bekle(o.length === 1 && o[0].kaynak === "elle" && d1.kutu === "" && h.length === 1 && h[0].neden === "saglama" && d2.kutu === "", `${ozet(d1)} ${ozet(d2)}`);
  });

  await adim(T, "okutma kutusu odaktayken klavye gibi okuyucu: kanca okur, kutu boş kalır, çift sayılmaz", async () => {
    await kur(p, "kutu", "");
    await yaz(cdp, "036000291452", 5, "Enter");
    await uyu(250);
    const d = await durum(p);
    return bekle(d.kutu === "" && tek(d.olay, "okut").length === 1 && !tek(d.olay, "kutu-okut").length, ozet(d));
  });

  if (hatalar.length) sonuclar.push({ tur: T, ad: "konsolda hata yok", tamam: false, ayrinti: hatalar.join(" | ") });
  else sonuclar.push({ tur: T, ad: "konsolda hata yok", tamam: true, ayrinti: "" });
  await ctx.close();
}

async function android(tarayici: Tarayici, js: string, css: string | null): Promise<void> {
  const ctx = await tarayici.newContext({
    viewport: { width: 360, height: 740 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: "Mozilla/5.0 (Linux; Android 11; TC21) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  });
  const p = await ctx.newPage();
  const hatalar: string[] = [];
  p.on("pageerror", (e) => hatalar.push(e.message));
  p.on("console", (m) => m.type() === "error" && hatalar.push(m.text()));
  await p.setContent(html(js, css, "en"), { waitUntil: "load" });
  await p.waitForFunction("document.getElementById('kutu') !== null");
  const cdp = await ctx.newCDPSession(p);
  const T = "Android Chrome (TC21 öykünmesi)";

  await adim(T, "kutu: inputmode none, İngilizce erişilebilir ad; klavye düğmesi açar ve kapatır", async () => {
    const once = await p.evaluate(() => {
      const k = document.getElementById("kutu") as HTMLInputElement;
      const b = k.parentElement!.querySelector("button")!;
      return { im: k.inputMode, ad: k.getAttribute("aria-label"), yer: k.placeholder, dugme: b.getAttribute("aria-label") };
    });
    await p.tap("#kutu + button");
    await uyu(150);
    const acik = await p.evaluate(() => {
      const k = document.getElementById("kutu") as HTMLInputElement;
      const b = k.parentElement!.querySelector("button")!;
      return { im: k.inputMode, basili: b.getAttribute("aria-pressed"), dugme: b.getAttribute("aria-label"), odak: document.activeElement?.id };
    });
    await p.tap("#kutu + button");
    await uyu(150);
    const kapali = await p.evaluate(() => ({ im: (document.getElementById("kutu") as HTMLInputElement).inputMode, odak: document.activeElement?.id }));
    return bekle(
      once.im === "none" && once.ad === "Scan barcode" && once.dugme === "Type with keyboard" && acik.im === "text" && acik.basili === "true" && acik.dugme === "Back to scanning" && acik.odak === "kutu" && kapali.im === "none" && kapali.odak === "kutu",
      JSON.stringify({ once, acik, kapali }),
    );
  });

  await adim(T, "DataWedge dize biçimi: insertText okutma sayılır, Enter son eki yutulur", async () => {
    await p.tap("#kutu");
    await p.evaluate(() => (window as unknown as { __olay: unknown[] }).__olay.splice(0));
    await cdp.send("Input.insertText", { text: "6161000000002" });
    await tus(cdp, "Enter");
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "kutu-okut");
    return bekle(d.kutu === "" && o.length === 1 && o[0].kaynak === "metin" && o[0].bicim === "ean_13", ozet(d));
  });

  await adim(T, "DataWedge tuş olayları (Send characters as events, 0 ms): kanca okur, kutu boş", async () => {
    await yaz(cdp, EAN13, 0, "Enter");
    await uyu(250);
    const d = await durum(p);
    return bekle(d.kutu === "" && tek(d.olay, "okut").length === 1 && !tek(d.olay, "kutu-okut").length, ozet(d));
  });

  await adim(T, "boş yere dokununca odak okutma kutusuna döner", async () => {
    await p.touchscreen.tap(300, 700);
    await uyu(150);
    const d = await durum(p);
    return bekle(d.odak === "kutu", ozet(d));
  });

  if (css) {
    await adim(T, "ölçü: kutu en az 48 px, klavye düğmesi en az 44 × 44 px", async () => {
      const o = await p.evaluate(() => {
        const k = document.getElementById("kutu")!.getBoundingClientRect();
        const b = document.querySelector("#kutu + button")!.getBoundingClientRect();
        return { kutu: k.height, dw: b.width, dh: b.height };
      });
      return bekle(o.kutu >= 48 && o.dw >= 44 && o.dh >= 44, JSON.stringify(o));
    });
  } else {
    sonuclar.push({ tur: T, ad: "ölçü (atlandı: .next derlemesi yok, önce npx next build)", tamam: true, ayrinti: "" });
  }

  sonuclar.push({ tur: T, ad: "konsolda hata yok", tamam: !hatalar.length, ayrinti: hatalar.join(" | ") });
  await ctx.close();
}

async function main() {
  const js = await derle();
  const css = panelCss();
  let pw: { chromium: { launch(): Promise<Tarayici> } };
  try {
    pw = yukle("playwright");
  } catch {
    console.error("Playwright bulunamadı: bu deneme Playwright ve Chromium kurulu bir makinede koşar.");
    process.exit(2);
  }
  const tarayici = await pw.chromium.launch();
  console.log(`Chromium ${tarayici.version()}, paket ${Math.round(js.length / 1024)} KB, CSS ${css ? "var" : "yok"}`);
  try {
    await masaustu(tarayici, js, css);
    await android(tarayici, js, css);
  } finally {
    await tarayici.close();
  }
  for (const s of sonuclar) console.log(`${s.tamam ? "✓" : "✗"} ${s.tur} › ${s.ad}${s.tamam ? "" : `\n    ${s.ayrinti}`}`);
  const dusen = sonuclar.filter((s) => !s.tamam).length;
  console.log(`${sonuclar.length - dusen}/${sonuclar.length} adım geçti`);
  process.exit(dusen ? 1 : 0);
}

void main();
