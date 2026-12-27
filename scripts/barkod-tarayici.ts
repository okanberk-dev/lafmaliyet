/**
 * Barkod okuyucu katmanının gerçek Chromium denemesi (KP-47a; docs/BARKOD.md › Tarayıcı denemesi (teknik)). Kanca
 * (useBarkodOkuyucu) ve okutma kutusu (OkutmaKutusu) esbuild ile geçici bir HTML düzeneğine derlenir; uygulamaya yeni
 * rota eklenmez. Tuşlar Chrome DevTools Protokolü ile gönderilir: Input.dispatchKeyEvent (klavye gibi okuyucu, ZEBRA
 * TC21 DataWedge "Send characters as events"; hızlı, 0 ms, 50 ms ve insan hızında) ve Input.insertText (DataWedge'in
 * varsayılan dize biçimi, IME commitText). Planlı damgalı adımlar (zamanli) tuşu damgasından 20-30 ms sonra göndererek
 * Android'in giriş gecikmesini öykünür; gecikme takılmadan sonra büyüyebilir (takılmaya kadar 20, sonra 28-30 ms). İkinci tur Android Chrome öykünmesiyle (dokunmatik, mobil görüntü alanı,
 * İngilizce metinler) koşar.
 *
 *   npx tsx scripts/barkod-tarayici.ts            # ya da: npm run barkod:tarayici
 *   YALNIZ_ODAK=1 npx tsx scripts/barkod-tarayici.ts   # yalnız okutma kutusunun odağı
 *
 * Neden `npm test`'te değil: Playwright panelin bağımlılığı değil (CI'da Chromium yok) ve deneme gerçek zamanlıdır (tuş
 * aralıkları milisaniye); yük altındaki makinede birim testi gibi her koşuda kararlı olması beklenemez. Saf kuralların
 * hepsi tests/barkod-okuyucu.test.ts'te. `.next` derlemesi varsa (npx next build) panelin CSS'i düzeneğe eklenir ve
 * kutunun ölçüleri (48 px kutu, 44 px düğme) de denetlenir; yoksa ölçü adımı atlanır, pencereler CSS_YOKKEN ile yerleşir.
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
  click(secici: string): Promise<void>;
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
import { AdetFormu } from "@/components/magaza/adet-formu";
import { toggleAssistant } from "@/components/panel/assistant/assistant-open";
import { PanelAssistant } from "@/components/panel/assistant/panel-assistant";
import { PanelSearch } from "@/components/panel/command-palette";
import { Dialog } from "@/components/ui/dialog";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";

const w = window as unknown as Record<string, unknown> & { __olay: Record<string, unknown>[]; __tus: number[]; __dil?: "tr" | "en"; __odak?: boolean };
w.__olay = [];
// Her keydown'un giriş gecikmesi (işlenme anı - damga): kancadan önce kurulur
w.__tus = [];
window.addEventListener("keydown", (e) => { w.__tus.push(performance.now() - e.timeStamp); }, { capture: true });
// __agir: okutmanın işleyicisi bu kadar ms ana iş parçacığını tutar (yavaş el terminalinde yeniden çizim)
const kaydet = (tur: string) => (o: object) => {
  w.__olay.push({ tur, ...o });
  const agir = w.__agir as number | undefined;
  if (agir) { const t = performance.now(); while (performance.now() - t < agir) { /* takılma */ } }
};

function Sayfa() {
  const [etkin, setEtkin] = useState(true);
  const [sustur, setSustur] = useState(true);
  const [ara, setAra] = useState("");
  const [adet, setAdet] = useState("1");
  const [sec, setSec] = useState("1 adet");
  w.__etkin = setEtkin;
  w.__sustur = setSustur;
  useBarkodOkuyucu({ etkin, tekrarSustur: sustur, ses: true, onOkut: kaydet("okut"), onHata: kaydet("hata") });
  return (
    <main style={{ padding: 16, display: "grid", gap: 12, maxWidth: 480 }}>
      <form onSubmit={(e) => { e.preventDefault(); w.__olay.push({ tur: "gonder", ara, adet }); }}>
        <input id="ara" value={ara} onChange={(e) => setAra(e.target.value)} aria-label="Ara" />
        <input id="adet" type="number" value={adet} onChange={(e) => setAdet(e.target.value)} aria-label="Adet" />
        {/* İki kutulu formda Enter'la gönderim için gönder düğmesi (görünmez) */}
        <button type="submit" tabIndex={-1} style={{ position: "absolute", left: -9999 }}>Gönder</button>
      </form>
      <input id="duz" aria-label="Düz" />
      <textarea id="not" aria-label="Not" />
      <select id="sec" value={sec} onChange={(e) => { setSec(e.target.value); w.__olay.push({ tur: "sec", deger: e.target.value }); }} aria-label="Birim">
        <option value="1 adet">1 adet</option>
        <option value="9 paket">9 paket</option>
        <option value="4 koli">4 koli</option>
      </select>
      <div id="ce" contentEditable suppressContentEditableWarning aria-label="Düzenlenebilir" style={{ minHeight: 24, border: "1px solid #ccc" }} />
      <OkutmaKutusu dil={w.__dil ?? "tr"} id="kutu" autoFocus={false} tekrarSustur={sustur}
        onOkut={kaydet("kutu-okut")} onHata={kaydet("kutu-hata")} />
      <button id="bitir" type="button" onClick={() => w.__olay.push({ tur: "bitir" })}>Bitir</button>
      <input id="tel" type="tel" aria-label="Telefon" />
      <input id="fatura" data-barkod-yok="" aria-label="Fatura no" />
      <div id="bos" style={{ height: 200 }} />
    </main>
  );
}

// Kutunun odağı (src/lib/barkod/odak.ts): panelin sayfası gibi odaklanabilir <main>, gerçek adet formu ve gerçek pencere
function IslemPenceresi({ onKapat }: { onKapat: () => void }) {
  const [bekliyor, setBekliyor] = useState(false);
  return (
    <Dialog open onClose={onKapat} title="Taşı">
      {/* Sunucuyu bekleyen işlem: düğme kapanır (odak boşluğa düşer), yanıt gelince pencere sökülür */}
      <button id="tamam" type="button" disabled={bekliyor} onClick={() => { setBekliyor(true); setTimeout(onKapat, (w.__bekleme as number | undefined) ?? 150); }}>Tamam</button>
    </Dialog>
  );
}
function OdakSayfasi() {
  const [duzelt, setDuzelt] = useState(false);
  const [pencere, setPencere] = useState<"kalan" | "giden" | null>(null);
  const [gitti, setGitti] = useState(false);
  const [arama, setArama] = useState(false);
  const [tumu, setTumu] = useState(false);
  // Panel aramasından gidilen ekran: açılınca kendi kutusuna odaklanır
  const [ekran, setEkran] = useState(false);
  w.__git = () => setEkran(true);
  useBarkodOkuyucu({ etkin: true, tekrarSustur: false, ses: false, onOkut: kaydet("okut"), onHata: kaydet("hata") });
  return (
    <>
      {ekran ? <main><input id="tutar" aria-label="Tutar" autoFocus /></main> : null}
      <main id="icerik" hidden={ekran} tabIndex={-1} style={{ padding: 16, display: ekran ? "none" : "grid", gap: 12, maxWidth: 480, outline: "none" }}>
        <OkutmaKutusu dil="tr" id="kutu" ses={false} tekrarSustur={false} onOkut={kaydet("kutu-okut")} onHata={kaydet("kutu-hata")} />
        <input id="ad" aria-label="Adla ara" />
        <button id="duzelt" type="button" onClick={() => setDuzelt(true)}>Adedi düzelt</button>
        {duzelt ? <AdetFormu m={sayimMetinleri("tr")} adet={3} ad="Havlu" onKaydet={(n) => { w.__olay.push({ tur: "adet", n }); setDuzelt(false); }} onVazgec={() => setDuzelt(false)} /> : null}
        <button id="tasi" type="button" onClick={() => { w.__olay.push({ tur: "acildi" }); setPencere("kalan"); }}>Başka bölüme al</button>
        {gitti ? null : <button id="yaz" type="button" onClick={() => setPencere("giden")}>Yerini yaz</button>}
        {pencere ? <IslemPenceresi onKapat={() => { if (pencere === "giden") setGitti(true); setPencere(null); }} /> : null}
        <ul>{Array.from({ length: tumu ? 60 : 30 }, (_, i) => <li key={i} style={{ height: 40 }}><button type="button" id={"satir" + i}>Satır {i}</button></li>)}</ul>
        {tumu ? null : <button id="fazla" type="button" onClick={() => setTumu(true)}>Daha fazla</button>}
      </main>
      {/* İçerik alanının dışı: üst çubuk ve bilgisayarda sayfanın yanında açık duran asistan */}
      <div id="cubuk" style={{ position: "fixed", right: 0, bottom: 0, display: "grid", background: "#fff" }}>
        <button id="ara" type="button" onClick={() => setArama(true)}>Panelde ara</button>
        <input id="soru" aria-label="Soru" />
        <button id="gonder" type="button" onClick={() => w.__olay.push({ tur: "soruldu" })}>Gönder</button>
        <p id="yanit">Yanıt</p>
      </div>
      {/* Telefonun alt menüsü: asistan açıkken de üstte durur */}
      <nav style={{ position: "fixed", left: 0, bottom: 0, zIndex: 70 }}>
        <button id="asistan" type="button" data-assistant-tab onClick={() => { w.__olay.push({ tur: "asistan" }); toggleAssistant(); }}>Asistan</button>
      </nav>
      <PanelAssistant userId={1} rol="manager" dugmeAdi="Panel asistanı" />
      <PanelSearch pages={[{ href: "/panel/kasa", label: "Kasa", icon: () => null }]} index={[]} open={arama} onOpenChange={setArama} hideTrigger />
    </>
  );
}
createRoot(document.getElementById("kok")!).render(w.__odak ? <OdakSayfasi /> : <Sayfa />);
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
    // Panel araması seçilen ekrana gider (__git), asistanın sunucu işlemleri yoktur
    plugins: [
      {
        name: "gezinme",
        setup(b: { onResolve(o: object, f: (a: { path: string }) => object): void; onLoad(o: object, f: (a: { path: string }) => object): void }) {
          b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: "gezinme", namespace: "duzenek" }));
          b.onLoad({ filter: /.*/, namespace: "duzenek" }, () => ({ contents: "const r = { push() { setTimeout(() => window.__git(), 150); }, refresh() {} }; export const useRouter = () => r; export const usePathname = () => '/'; export const useSearchParams = () => new URLSearchParams();", loader: "js" }));
          b.onResolve({ filter: /^next\/(link|image|dynamic)$/ }, (a) => ({ path: a.path, namespace: "duzenek-next" }));
          b.onLoad({ filter: /.*/, namespace: "duzenek-next" }, (a) => ({
            contents: a.path.endsWith("dynamic") ? "export default () => () => null" : "import { createElement } from 'react'; export default (p) => createElement('a', { href: p.href }, p.children); export const useLinkStatus = () => ({ pending: false });",
            loader: "js",
            resolveDir: root,
          }));
          b.onResolve({ filter: /^@\/server\// }, () => ({ path: "islem", namespace: "duzenek-islem" }));
          b.onLoad({ filter: /.*/, namespace: "duzenek-islem" }, () => ({ contents: "module.exports = new Proxy({}, { get: (_, k) => (k === '__esModule' ? true : async () => ({ ok: false })) });", loader: "js" }));
        },
      },
    ],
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

/** Derleme yokken: arama perdesinin ve asistanın yeri (dokunulabilsinler) */
const CSS_YOKKEN = ".fixed{position:fixed}.inset-0{inset:0}.pointer-events-none{pointer-events:none}.pointer-events-auto{pointer-events:auto}[data-component=command-palette]{background:#fff}[data-component=panel-assistant]{inset:0 0 200px 0;background:#fff}";

function html(js: string, css: string | null, dil: "tr" | "en", odak = false): string {
  return `<!doctype html><html lang="${dil}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>${css ?? (odak ? CSS_YOKKEN : "")}</style></head><body><div id="kok"></div>
<script>window.__dil=${JSON.stringify(dil)};window.__odak=${odak};window.fetch=async()=>new Response(JSON.stringify({state:"on",left:50,cap:100}),{headers:{"content-type":"application/json"}});/* tsx, page.evaluate'e verilen işlevlere __name ekler */window.__name=(f)=>f;</script><script>${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
}

// ── Tuşlar ──────────────────────────────────────────────────────────────────────────────────────────────────

const uyu = (ms: number) => new Promise((r) => setTimeout(r, ms));

function tusTanimi(c: string): Record<string, unknown> {
  if (c === "Enter") return { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r", unmodifiedText: "\r" };
  if (c === "Tab") return { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 };
  if (c === "Escape") return { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 };
  if (c === "Backspace") return { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 };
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
  tel: string;
  fatura: string;
  adet: string;
  duz: string;
  not: string;
  sec: string;
  ce: string;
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
    if (a?.isContentEditable) secim = document.getSelection()?.anchorOffset ?? null;
    return {
      olay: w.__olay.splice(0),
      ara: v("ara"),
      tel: v("tel"),
      fatura: v("fatura"),
      adet: v("adet"),
      duz: v("duz"),
      not: v("not"),
      sec: v("sec"),
      ce: document.getElementById("ce")!.textContent ?? "",
      kutu: v("kutu"),
      odak: a?.id || a?.tagName || "",
      secim,
    };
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
  await p.evaluate(() => {
    const w = window as unknown as { __olay: unknown[]; __tus: unknown[] };
    w.__olay.splice(0);
    w.__tus.splice(0);
  });
}

/** Son kurulumdan bu yana gelen tuşların en küçük giriş gecikmesi (ms; işlenme anı - damga) */
async function gecikmeOlc(p: Sayfa): Promise<number> {
  return p.evaluate(() => Math.min(...(window as unknown as { __tus: number[] }).__tus.splice(0)));
}

/** Son kurulumdan bu yana gelen tuşların en küçük ve en büyük giriş gecikmesi (ms; işlenme anı - damga) */
async function gecikmeAraligi(p: Sayfa): Promise<{ en: number; enCok: number }> {
  return p.evaluate(() => {
    const g = (window as unknown as { __tus: number[] }).__tus.splice(0);
    return { en: Math.min(...g), enCok: Math.max(...g) };
  });
}

/** Düzenlenebilir alanı metinle doldurur, imleci `imlec`e koyar */
async function kurCe(p: Sayfa, metin: string, imlec: number): Promise<void> {
  await p.focus("#ce");
  await p.evaluate(
    ([m, i]) => {
      const ce = document.getElementById("ce")!;
      ce.textContent = m;
      const r = document.createRange();
      r.setStart(ce.firstChild ?? ce, ce.firstChild ? i : 0);
      r.collapse(true);
      const s = document.getSelection()!;
      s.removeAllRanges();
      s.addRange(r);
    },
    [metin, imlec] as [string, number],
  );
  await p.evaluate(() => (window as unknown as { __olay: unknown[] }).__olay.splice(0));
}

/** DataWedge'in dize biçimi: 229 tuşu, metin tek seferde (IME commitText), ardından Enter */
async function dize(cdp: Cdp, metin: string, son: "Enter" | "Tab" | null = "Enter"): Promise<void> {
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Unidentified", windowsVirtualKeyCode: 229 });
  await cdp.send("Input.insertText", { text: metin });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Unidentified", windowsVirtualKeyCode: 229 });
  if (son) await tus(cdp, son);
}

/**
 * DataWedge'in dize biçimi, son ekin donanım zamanı `geri` ms GERİDE: Enter, metin işlenmeden önce basılmış gibi
 * (görüntüleyici commitText'i geç işledi). Zaman damgası CDP'nin `timestamp`ıyla (saniye, Unix zamanı) verilir
 */
async function dizeGeride(p: Sayfa, cdp: Cdp, metin: string, geri: number): Promise<void> {
  const t = (await p.evaluate(() => Date.now())) / 1000 - geri / 1000;
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Unidentified", windowsVirtualKeyCode: 229 });
  await cdp.send("Input.insertText", { text: metin });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Unidentified", windowsVirtualKeyCode: 229 });
  const d = tusTanimi("Enter");
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", ...d, timestamp: t });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...d, text: undefined, unmodifiedText: undefined, timestamp: t });
}

/** Tuşları verilen aralıklarla (ms, her tuştan önce) gönderir */
async function aralikla(cdp: Cdp, tuslar: [string, number][]): Promise<void> {
  for (const [c, once] of tuslar) {
    if (once > 0) await uyu(once);
    await tus(cdp, c);
  }
}

/**
 * Okuyucunun ilk karakterden sonraki takılması: ilk karakter, `ilk` ms bekleme, sonra `akis` ms aralıkla (0: art arda)
 * geri kalanı ve Enter. Bekleme 75 ms'yi geçmez: CDP'nin gidiş dönüşüyle gerçek ara 100 ms'yi (KOPMA_MS) aşmasın
 */
async function takilmali(cdp: Cdp, kod: string, ilk: number, akis: number): Promise<void> {
  await tus(cdp, kod[0]);
  await uyu(ilk);
  if (akis === 0) await yaz(cdp, kod.slice(1), 0, "Enter");
  else await aralikla(cdp, [...kod.slice(1)].map((c, i) => [c, i === 0 ? 0 : akis] as [string, number]).concat([["Enter", akis]]));
}

/**
 * Tuşları planlı damgalarla gönderir: her tuşun CDP `timestamp`ı planlanan an, gönderimi o andan `gecikme` ms sonra
 * (Android'in giriş gecikmesi: tuş damgasından 10-30 ms sonra işlenir). `tuslar`: [karakter, önceki tuştan ms]; aynı ana
 * düşenler (0 ms) art arda gönderilir. Damgalar kesin olduğundan bekleme 75 ms sınırına bağlı değildir (aralıkla()).
 * `gecikme` sayı ya da tuşun sırasına (0'dan) göre işlev: takılmadan sonra büyüyen giriş gecikmesi (aynı ana düşen
 * tuşlar, öbeğin ilk tuşunun gecikmesiyle)
 */
async function zamanli(cdp: Cdp, tuslar: [string, number][], gecikme: number | ((sira: number) => number) = 0): Promise<void> {
  const t0 = Date.now() + 20;
  let o = 0;
  const obekler: { an: number; ilk: number; tuslar: string[] }[] = [];
  tuslar.forEach(([c, dt], i) => {
    o += dt;
    if (dt === 0 && obekler.length) obekler[obekler.length - 1].tuslar.push(c);
    else obekler.push({ an: t0 + o, ilk: i, tuslar: [c] });
  });
  for (const ob of obekler) {
    const hedef = ob.an + (typeof gecikme === "number" ? gecikme : gecikme(ob.ilk));
    const kalan = hedef - Date.now();
    if (kalan > 2) await uyu(kalan - 1);
    while (Date.now() < hedef) {
      /* bekle */
    }
    const timestamp = ob.an / 1000;
    const isler: Promise<unknown>[] = [];
    for (const c of ob.tuslar) {
      const d = tusTanimi(c);
      isler.push(cdp.send("Input.dispatchKeyEvent", { type: d.text ? "keyDown" : "rawKeyDown", ...d, timestamp }));
      isler.push(cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...d, text: undefined, unmodifiedText: undefined, timestamp }));
    }
    await Promise.all(isler);
  }
}

/** Kodun planı: `akis` ms akış, `sonra`ıncı karakterden sonra `ms` takılma (sonra = uzunluk: Enter'dan önce), Enter */
function planla(kod: string, akis: number, takilma: { sonra: number; ms: number } | null, son: "Enter" | "Tab" | null = "Enter"): [string, number][] {
  const k = [...kod, ...(son ? [son] : [])];
  return k.map((c, i) => [c, i === 0 ? 0 : takilma && takilma.sonra === i ? takilma.ms : akis] as [string, number]);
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

  await adim(T, "DataWedge 50 ms gecikme: okuyucu hızı değil, kod kutuya düşer (kurulumda 0, en çok 20 ms)", async () => {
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

  // ── İnceleme bulguları (KP-47a) ──

  await adim(T, "klavye tuzağı yok: kutudan Tab kendi düğmesine, sonra Bitir'e geçer; Tab, Tab, Enter Bitir'i çalıştırır; Shift+Tab geri döner", async () => {
    await kur(p, "kutu", "");
    const sira: string[] = [];
    for (let i = 0; i < 2; i++) {
      await tus(cdp, "Tab");
      await uyu(60);
      sira.push((await durum(p)).odak);
    }
    await tus(cdp, "Enter");
    await uyu(60);
    const d = await durum(p);
    await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: 8 });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: 8 });
    await uyu(60);
    const geri = (await durum(p)).odak;
    return bekle(sira[0] === "BUTTON" && sira[1] === "bitir" && tek(d.olay, "bitir").length === 1 && d.odak === "bitir" && geri === "BUTTON", JSON.stringify({ sira, d, geri }));
  });

  await adim(T, "fareyle Bitir'e tıklanınca Bitir çalışır, odak okutma kutusuna döner", async () => {
    await kur(p, "kutu", "");
    await p.evaluate(() => {
      const b = document.getElementById("bitir")!.getBoundingClientRect();
      (window as unknown as { __bitirXY: number[] }).__bitirXY = [b.x + b.width / 2, b.y + b.height / 2];
    });
    const [x, y] = await p.evaluate(() => (window as unknown as { __bitirXY: number[] }).__bitirXY);
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    await uyu(100);
    const d = await durum(p);
    return bekle(tek(d.olay, "bitir").length === 1 && d.odak === "kutu", ozet(d));
  });

  await adim(T, "okutma kutusunda elle yarım metin ('40063') varken dize biçiminde okutma: tek okutma, elle yazılan kalır", async () => {
    await kur(p, "kutu", "40063");
    await dize(cdp, "5901234123457");
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "kutu-okut");
    return bekle(o.length === 1 && o[0].kod === "5901234123457" && o[0].kaynak === "metin" && d.kutu === "40063", ozet(d));
  });

  await adim(T, "okutma kutusu klavye kipinde yarım metin ('12') varken dize biçiminde okutma: kod metne eklenmez, tek okutma", async () => {
    await kur(p, "kutu", "");
    await p.evaluate(() => (document.querySelector("#kutu + button") as HTMLButtonElement).click());
    await uyu(150);
    await kur(p, "kutu", "12", 2);
    await dize(cdp, "4000000000020");
    await uyu(250);
    const d = await durum(p);
    await p.evaluate(() => (document.querySelector("#kutu + button") as HTMLButtonElement).click());
    await uyu(150);
    await kur(p, "kutu", "");
    const o = tek(d.olay, "kutu-okut");
    return bekle(o.length === 1 && o[0].kod === "4000000000020" && o[0].bicim === "ean_13" && d.kutu === "12", ozet(d));
  });

  await adim(T, "dize biçiminde adet kutusu odaktayken okutma: kod adete yazılmaz, okutma sayılır, Enter formu göndermez", async () => {
    await kur(p, "adet", "1");
    await dize(cdp, "4006381555555");
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "okut");
    return bekle(d.adet === "1" && o.length === 1 && o[0].kod === "4006381555555" && o[0].kaynak === "metin" && !tek(d.olay, "gonder").length, ozet(d));
  });

  await adim(T, "dize biçiminde arama kutusu odaktayken okutma (Tab son eki): kutu dokunulmadan, odak kaymaz", async () => {
    await kur(p, "ara", "hali", 2);
    await dize(cdp, "50123452", "Tab");
    await uyu(250);
    const d = await durum(p);
    return bekle(d.ara === "hali" && d.odak === "ara" && tek(d.olay, "okut").length === 1, ozet(d));
  });

  await adim(T, "dize biçiminde harfli metin (sözcük önerisi gibi) öbür kutuya olduğu gibi yazılır, okutma sayılmaz", async () => {
    await kur(p, "duz", "");
    await dize(cdp, "towels", null);
    await uyu(250);
    const d = await durum(p);
    return bekle(d.duz === "towels" && !tek(d.olay, "okut").length, ozet(d));
  });

  await adim(T, "açılır liste odaktayken okutma: seçili birim değişmez", async () => {
    await p.focus("#sec");
    await p.evaluate(() => (window as unknown as { __olay: unknown[] }).__olay.splice(0));
    await uyu(1500);
    await yaz(cdp, "96385074", 10, "Enter");
    await uyu(250);
    const d = await durum(p);
    return bekle(d.sec === "1 adet" && tek(d.olay, "okut").length === 1, ozet(d));
  });

  await adim(T, "düzenlenebilir alanda okutma: metin ve imleç aynı kalır", async () => {
    await kurCe(p, "metin", 2);
    await yaz(cdp, "20123451", 10, "Enter");
    await uyu(250);
    const d = await durum(p);
    return bekle(d.ce === "metin" && d.secim === 2 && tek(d.olay, "okut").length === 1, ozet(d));
  });

  await adim(T, "düzenlenebilir alanda hızlı yuvarlama ('the' 15 ms): yutulan harf geri yazılır, kaybolmaz", async () => {
    await kurCe(p, "x", 1);
    await yaz(cdp, "the", 15);
    await uyu(250);
    const d = await durum(p);
    return bekle(d.ce === "xthe" && !tek(d.olay, "okut").length, ozet(d));
  });

  await adim(T, "hızlı yuvarlamadan hemen sonra başka kutuya geçilince yutulan harf ilk kutuya yazılır", async () => {
    await kur(p, "not", "");
    await kur(p, "duz", "x", 1);
    await yaz(cdp, "the", 15);
    await uyu(30);
    await p.focus("#not");
    await uyu(250);
    const d = await durum(p);
    return bekle(d.duz === "xthe" && d.not === "", ozet(d));
  });

  await adim(T, "kısıt: okutmadan 60 ms önce adet kutusuna elle basılan '2' koda karışır ('diğer'), adet '1' kalır, form gönderilmez", async () => {
    await kur(p, "adet", "1");
    await tus(cdp, "2");
    await uyu(60);
    await yaz(cdp, EAN13, 0, "Enter");
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "okut");
    return bekle(o.length === 1 && o[0].kod === "2" + EAN13 && o[0].bicim === "diger" && d.adet === "1" && !tek(d.olay, "gonder").length, ozet(d));
  });

  await adim(T, "kısıt: okutmadan 60 ms önce elle basılan '1' + UPC-A: sağlama tutmaz (okunamadı), adet '1' kalır, form gönderilmez", async () => {
    await kur(p, "adet", "1");
    await tus(cdp, "1");
    await uyu(60);
    await yaz(cdp, "036000291452", 0, "Enter");
    await uyu(250);
    const d = await durum(p);
    const h = tek(d.olay, "hata");
    return bekle(h.length === 1 && h[0].neden === "saglama" && !tek(d.olay, "okut").length && d.adet === "1" && !tek(d.olay, "gonder").length, ozet(d));
  });

  await adim(T, "IME bileşimi sürerken okutma: okutma sayılır, kod kutuya kalmaz, form gönderilmez", async () => {
    await kur(p, "ara", "");
    await cdp.send("Input.imeSetComposition", { text: "tow", selectionStart: 3, selectionEnd: 3 });
    await uyu(50);
    await yaz(cdp, "5901234123464", 5, "Enter");
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "okut");
    return bekle(o.length === 1 && o[0].kod === "5901234123464" && !d.ara.includes("590") && !tek(d.olay, "gonder").length, ozet(d));
  });

  // ── Doğrulama bulguları (KP-47a, ikinci tur) ──

  // Takılma 75 ms bekleyerek: CDP'nin gidiş dönüşüyle gerçek ara 100 ms'yi (KOPMA_MS) aşmasın; 90 ms birim testinde
  await adim(T, "ilk karakterden sonra 75 ms takılma (Bluetooth, 10 ms akış) + Enter: adet değişmez, kod tam (EAN-13)", async () => {
    const kod = "8690000000012";
    await kur(p, "adet", "1");
    await aralikla(cdp, [...kod].map((c, i) => [c, i === 0 ? 0 : i === 1 ? 75 : 10] as [string, number]).concat([["Enter", 10]]));
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "okut");
    return bekle(d.adet === "1" && o.length === 1 && o[0].kod === kod && !tek(d.olay, "hata").length && !tek(d.olay, "gonder").length, ozet(d));
  });

  await adim(T, "ilk karakterden sonra 45 ms takılma, sonra 0 ms akış (DataWedge) + Enter: adet değişmez, kod tam", async () => {
    const kod = "8690000000029";
    await kur(p, "adet", "1");
    await tus(cdp, kod[0]);
    await uyu(45);
    await yaz(cdp, kod.slice(1), 0, "Enter");
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "okut");
    return bekle(d.adet === "1" && o.length === 1 && o[0].kod === kod && !tek(d.olay, "hata").length, ozet(d));
  });

  await adim(T, "harfli kod (ABC-12345-X) ilk karakterden sonra 75 ms takılmayla: kod bölünmez, 'A' arama kutusunda kalmaz", async () => {
    await kur(p, "ara", "");
    await aralikla(cdp, [..."ABC-12345-X"].map((c, i) => [c, i === 0 ? 0 : i === 1 ? 75 : 10] as [string, number]).concat([["Enter", 10]]));
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "okut");
    return bekle(d.ara === "" && o.length === 1 && o[0].kod === "ABC-12345-X" && !tek(d.olay, "gonder").length, ozet(d));
  });

  // ── Önek ayırma kaldırıldı (KP-47a, üçüncü tur): ilk karakterden sonraki takılmada kod bütündür ──

  // Aynı kod iki takılmayla art arda okutulur: susturma kapalı
  await p.evaluate(() => (window as unknown as { __sustur: (v: boolean) => void }).__sustur(false));
  for (const [ilk, akis] of [
    [45, 0],
    [75, 10],
  ] as const) {
    for (const [kod, bicim] of [
      ["965432", "diger"],
      ["AB-123", "diger"],
      ["196385074", "diger"],
      ["18690000000041", "diger"],
      ["14006381333931", "diger"],
      ["0012345678905", "ean_13"],
      ["ABC-12345-X", "diger"],
    ] as const) {
      await adim(T, `adet '1' odaktayken ${kod} ilk karakterden sonra ${ilk}/${akis} ms takılmayla + Enter: kod tam (${bicim}), adet '1' kalır, form gönderilmez`, async () => {
        await kur(p, "adet", "1");
        await takilmali(cdp, kod, ilk, akis);
        await uyu(250);
        const d = await durum(p);
        const o = tek(d.olay, "okut");
        return bekle(d.adet === "1" && o.length === 1 && o[0].kod === kod && o[0].bicim === bicim && !tek(d.olay, "hata").length && !tek(d.olay, "gonder").length, ozet(d));
      });
    }
  }
  await p.evaluate(() => (window as unknown as { __sustur: (v: boolean) => void }).__sustur(true));

  await adim(T, "dize biçiminde arama kutusu, Enter'ın donanım zamanı metinden 10 ms ve 30 ms önce: form gönderilmez, tek okutma", async () => {
    const sonuc: Durum[] = [];
    for (const [geri, kod] of [[10, "5901234123457"], [30, "9780201379624"]] as const) {
      await kur(p, "ara", "");
      await dizeGeride(p, cdp, kod, geri);
      await uyu(250);
      sonuc.push(await durum(p));
    }
    return bekle(sonuc.every((d) => d.ara === "" && tek(d.olay, "okut").length === 1 && !tek(d.olay, "gonder").length), JSON.stringify(sonuc));
  });

  await adim(T, "dize biçiminde arama kutusu, Enter'ın damgası metinden 400 ms önce (metin geç işlendi): form gönderilmez", async () => {
    await kur(p, "ara", "");
    await dizeGeride(p, cdp, "6161000000019", 400);
    await uyu(250);
    const d = await durum(p);
    return bekle(d.ara === "" && tek(d.olay, "okut").length === 1 && !tek(d.olay, "gonder").length, ozet(d));
  });

  await adim(T, "dize biçiminde okutmanın işleyicisi sayfayı 400 ms tutar, Enter metinle aynı anda basılmış: form gönderilmez", async () => {
    await kur(p, "ara", "");
    await p.evaluate(() => ((window as unknown as { __agir: number }).__agir = 400));
    await dizeGeride(p, cdp, "8690000000036", 0);
    await uyu(600);
    await p.evaluate(() => ((window as unknown as { __agir: number }).__agir = 0));
    const d = await durum(p);
    return bekle(d.ara === "" && tek(d.olay, "okut").length === 1 && !tek(d.olay, "gonder").length, ozet(d));
  });

  await adim(T, "okutma kutusunda '40063' varken dize, Enter'ın donanım zamanı 30 ms önce: tek okutma, elle yazılan kalır", async () => {
    await kur(p, "kutu", "40063");
    await dizeGeride(p, cdp, "5000112637922", 30);
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "kutu-okut");
    return bekle(o.length === 1 && o[0].kod === "5000112637922" && o[0].kaynak === "metin" && d.kutu === "40063" && !tek(d.olay, "kutu-hata").length, ozet(d));
  });

  await adim(T, "okutma kutusu klavye kipinde dize okutmasından sonra elle '7' ve Enter (300 ms içinde): Enter son ek değil, elle giriş", async () => {
    await kur(p, "kutu", "");
    await p.evaluate(() => (document.querySelector("#kutu + button") as HTMLButtonElement).click());
    await uyu(150);
    await kur(p, "kutu", "");
    await dize(cdp, "96385074", null);
    await aralikla(cdp, [["7", 80], ["Enter", 80]]);
    await uyu(250);
    const d = await durum(p);
    await p.evaluate(() => (document.querySelector("#kutu + button") as HTMLButtonElement).click());
    await uyu(150);
    const o = tek(d.olay, "kutu-okut");
    return bekle(o.length === 2 && o[0].kaynak === "metin" && o[1].kaynak === "elle" && o[1].kod === "7" && d.kutu === "", ozet(d));
  });

  await adim(T, "telefon kutusuna (type=tel) tek seferde 12 haneli numara (pano önerisi): kutuya yazılır, okutma ya da uyarı yok", async () => {
    await kur(p, "tel", "");
    await dize(cdp, "254712345678", null);
    await uyu(250);
    const d = await durum(p);
    return bekle(d.tel === "254712345678" && !tek(d.olay, "okut").length && !tek(d.olay, "hata").length, ozet(d));
  });

  await adim(T, "data-barkod-yok işaretli kutuya (fatura no) tek seferde 8 haneli geçerli EAN-8 gibi sayı: kutuya yazılır, okutma yok", async () => {
    await kur(p, "fatura", "");
    await dize(cdp, "12345670", null);
    await uyu(250);
    const d = await durum(p);
    return bekle(d.fatura === "12345670" && !tek(d.olay, "okut").length && !tek(d.olay, "hata").length, ozet(d));
  });

  await adim(T, "işaretli kutuda bile klavye gibi okuyucunun tuş okutması tanınır, kod kutuya düşmez", async () => {
    await kur(p, "fatura", "F-1");
    await yaz(cdp, "8690000000043", 5, "Enter");
    await uyu(250);
    const d = await durum(p);
    return bekle(d.fatura === "F-1" && tek(d.olay, "okut").length === 1, ozet(d));
  });

  // ── Dördüncü tur (KP-47a): tek saatle sessizlik, tek takılmaya dayanıklı ortalama, sayı kutusunda dize okutması ──

  const okutmaTam = (d: Durum, kod: string) => {
    const o = tek(d.olay, "okut");
    return d.adet === "1" && o.length === 1 && o[0].kod === kod && !tek(d.olay, "hata").length && !tek(d.olay, "gonder").length;
  };

  await p.evaluate(() => (window as unknown as { __sustur: (v: boolean) => void }).__sustur(false));
  for (const gecikme of [20, 30]) {
    for (const [ms, akis] of [
      [75, 10],
      [85, 0],
    ] as const) {
      for (const yer of ["ilk", "orta"] as const) {
        for (const kod of ["965432", EAN13, "14006381333931"]) {
          const sonra = yer === "ilk" ? 1 : Math.floor(kod.length / 2);
          await adim(T, `giriş gecikmesi ${gecikme} ms: adet '1' odaktayken ${kod} ${yer} karakterden sonra ${ms}/${akis} ms takılmayla + Enter: kod tam, adet '1' kalır, form gönderilmez`, async () => {
            await kur(p, "adet", "1");
            await zamanli(cdp, planla(kod, akis, { sonra, ms }), gecikme);
            await uyu(400);
            const olculen = await gecikmeOlc(p);
            const d = await durum(p);
            return bekle(olculen >= gecikme - 1 && okutmaTam(d, kod), `gecikme ${olculen.toFixed(1)} ms ${ozet(d)}`);
          });
        }
      }
    }
  }

  for (const yer of ["ilk", "orta"] as const) {
    for (const ms of [60, 75, 95]) {
      for (const kod of ["965432", EAN13, "14006381333931"]) {
        const sonra = yer === "ilk" ? 1 : Math.floor(kod.length / 2);
        await adim(T, `20 ms akış, ${kod} ${yer} karakterden sonra tek ${ms} ms takılma + Enter: kod tam, adet '1' kalır, form gönderilmez`, async () => {
          await kur(p, "adet", "1");
          await zamanli(cdp, planla(kod, 20, { sonra, ms }));
          await uyu(400);
          const d = await durum(p);
          return bekle(okutmaTam(d, kod), ozet(d));
        });
      }
    }
  }
  await p.evaluate(() => (window as unknown as { __sustur: (v: boolean) => void }).__sustur(true));

  // ── Beşinci tur (KP-47a): takılmadan sonra giriş gecikmesi büyür (20 → 28-30 ms); sessizlik eşiğine pay ──
  // Sayfa takılmada 100 ms'den uzun sessizlik görür (95 + 10 = 105 ms işlenme aralığı), damga aralığı KOPMA_MS'nin altında
  await p.evaluate(() => (window as unknown as { __sustur: (v: boolean) => void }).__sustur(false));
  for (const ek of [8, 10]) {
    for (const ms of [75, 90, 95]) {
      for (const kod of ["965432", "96385074", EAN13, "14006381333931"]) {
        for (const yer of ["ilk", "orta", "sondan bir önceki"] as const) {
          const n = [...kod].length;
          const sonra = yer === "ilk" ? 1 : yer === "orta" ? Math.floor(n / 2) : n - 1;
          await adim(T, `gecikme 20 → ${20 + ek} ms: adet '1' odaktayken ${kod} ${yer} karakterden sonra ${ms}/10 ms takılmayla + Enter: kod tam, adet '1' kalır, form gönderilmez`, async () => {
            await kur(p, "adet", "1");
            await zamanli(cdp, planla(kod, 10, { sonra, ms }), (i) => (i >= sonra ? 20 + ek : 20));
            await uyu(400);
            const g = await gecikmeAraligi(p);
            const d = await durum(p);
            return bekle(g.en >= 19 && g.enCok >= 20 + ek - 1 && okutmaTam(d, kod), `gecikme ${g.en.toFixed(1)}-${g.enCok.toFixed(1)} ms ${ozet(d)}`);
          });
        }
      }
    }
  }
  for (const son of ["Tab", null] as const) {
    for (const kod of ["965432", "96385074", EAN13, "14006381333931"]) {
      for (const yer of ["ilk", "sondan bir önceki"] as const) {
        const n = [...kod].length;
        const sonra = yer === "ilk" ? 1 : n - 1;
        await adim(T, `gecikme 20 → 30 ms: adet '1' odaktayken ${kod} ${yer} karakterden sonra 95/20 ms takılmayla, ${son ?? "son eksiz"}: kod tam, adet '1' kalır${son ? ", odak kaymaz" : ""}`, async () => {
          await kur(p, "adet", "1");
          await zamanli(cdp, planla(kod, 20, { sonra, ms: 95 }, son), (i) => (i >= sonra ? 30 : 20));
          await uyu(450);
          const g = await gecikmeAraligi(p);
          const d = await durum(p);
          return bekle(g.enCok >= 29 && okutmaTam(d, kod) && d.odak === "adet", `gecikme ${g.en.toFixed(1)}-${g.enCok.toFixed(1)} ms ${ozet(d)}`);
        });
      }
    }
  }
  await p.evaluate(() => (window as unknown as { __sustur: (v: boolean) => void }).__sustur(true));

  await adim(T, "hızlı daktilo (40 ms) ortada tek 95 ms arayla: okutma değil, metin arama kutusunda, Enter formu gönderir", async () => {
    await kur(p, "ara", "");
    await zamanli(cdp, planla("965432", 40, { sonra: 3, ms: 95 }));
    await uyu(300);
    const d = await durum(p);
    const g = tek(d.olay, "gonder");
    return bekle(d.ara === "965432" && g.length === 1 && g[0].ara === "965432" && !tek(d.olay, "okut").length, ozet(d));
  });

  for (const kod of ["965432", "196385074", "14006381333931", "AB-123"]) {
    await adim(T, `dize biçiminde adet kutusu (type=number) odaktayken ${kod} + Enter: okutma, adet '1' kalır, form gönderilmez`, async () => {
      await kur(p, "adet", "1");
      await dize(cdp, kod);
      await uyu(250);
      const d = await durum(p);
      const o = tek(d.olay, "okut");
      return bekle(d.adet === "1" && o.length === 1 && o[0].kod === kod && o[0].kaynak === "metin" && !tek(d.olay, "gonder").length, ozet(d));
    });
  }

  await adim(T, "kısıt: dize biçiminde arama kutusuna 965432 (8, 12, 13 hane değil): kutuya yazılır, Enter formu gönderir", async () => {
    await kur(p, "ara", "");
    await dize(cdp, "965432");
    await uyu(250);
    const d = await durum(p);
    const g = tek(d.olay, "gonder");
    return bekle(d.ara === "965432" && g.length === 1 && !tek(d.olay, "okut").length, ozet(d));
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

  await adim(T, "adet kutusuna dokunduktan sonra dize biçiminde okutma: adet değişmez, form gönderilmez", async () => {
    await p.tap("#adet");
    await uyu(100);
    await p.evaluate(() => (window as unknown as { __olay: unknown[] }).__olay.splice(0));
    await dize(cdp, "6162000000016");
    await uyu(250);
    const d = await durum(p);
    return bekle(d.adet === "1" && tek(d.olay, "okut").length === 1 && !tek(d.olay, "gonder").length, ozet(d));
  });

  await adim(T, "adet kutusuna dokunduktan sonra dize biçiminde harfli kod (AB-123): okutma, adet değişmez, form gönderilmez", async () => {
    await p.tap("#adet");
    await uyu(100);
    await p.evaluate(() => (window as unknown as { __olay: unknown[] }).__olay.splice(0));
    await dize(cdp, "AB-123");
    await uyu(250);
    const d = await durum(p);
    const o = tek(d.olay, "okut");
    return bekle(d.adet === "1" && o.length === 1 && o[0].kod === "AB-123" && !tek(d.olay, "gonder").length, ozet(d));
  });

  await adim(T, "Bitir düğmesine dokununca Bitir çalışır, odak okutma kutusuna döner", async () => {
    await p.tap("#kutu");
    await p.evaluate(() => (window as unknown as { __olay: unknown[] }).__olay.splice(0));
    await p.tap("#bitir");
    await uyu(150);
    const d = await durum(p);
    return bekle(tek(d.olay, "bitir").length === 1 && d.odak === "kutu", ozet(d));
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

/** Okutma kutusunun odağı (src/lib/barkod/odak.ts): iş bitince kutuya döner, açık pencereden ve klavyeyle gezenden almaz */
async function odak(tarayici: Tarayici, js: string, css: string | null, dokunmatik: boolean): Promise<void> {
  const ctx = await tarayici.newContext(dokunmatik ? { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } });
  const T = `Odak (${dokunmatik ? "dokunmatik" : "fare"})`;
  const hatalar: string[] = [];
  let p!: Sayfa;
  let cdp!: Cdp;
  const bas = (secici: string) => (dokunmatik ? p.tap(secici) : p.click(secici));
  const neresi = () => p.evaluate(() => document.activeElement?.id || document.activeElement?.tagName || "");
  const olaylar = () => p.evaluate(() => (window as unknown as { __olay: Record<string, unknown>[] }).__olay.splice(0));
  const taze = async () => {
    p = await ctx.newPage();
    p.on("pageerror", (e) => hatalar.push(e.message));
    p.on("console", (m) => m.type() === "error" && hatalar.push(m.text()));
    await p.setContent(html(js, css, "tr", true), { waitUntil: "load" });
    await p.waitForFunction("document.activeElement?.id === 'kutu'");
    cdp = await ctx.newCDPSession(p);
  };
  /** Kutuya dize biçiminde okutma gelir: bir kez sayılır, son eki başka düğmeye basmaz */
  const okunur = async (): Promise<string | null> => {
    const yer = await neresi();
    await olaylar();
    await dize(cdp, EAN13);
    await uyu(150);
    const o = await olaylar();
    return bekle(yer === "kutu" && o.length === 1 && o[0].tur === "kutu-okut" && o[0].kod === EAN13, JSON.stringify({ yer, o }));
  };

  await taze();
  await adim(T, "adet kaydedilince ve Vazgeç'te odak kutuya döner, okutma sayılır", async () => {
    await bas("#duzelt");
    await uyu(80);
    const acik = await neresi();
    await bas("form button[type=submit]");
    await uyu(80);
    const kaydet = await okunur();
    await bas("#duzelt");
    await uyu(80);
    await bas("form button[type=button]");
    await uyu(80);
    return bekle(acik === "INPUT", acik) ?? kaydet ?? (await okunur());
  });

  await adim(T, "adet geçersizse odak adet kutusunda kalır: yazılan sayı okutma olmaz", async () => {
    await bas("#duzelt");
    await uyu(80);
    await olaylar();
    for (let i = 0; i < 2; i++) await tus(cdp, "Backspace");
    await bas("form button[type=submit]");
    await uyu(80);
    const yer = await neresi();
    await yaz(cdp, "5", 60, "Enter");
    await uyu(300);
    const o = await olaylar();
    // Enter'la kaydedince form kaybolur: odak yine kutuya döner
    return bekle(yer === "INPUT" && o.length === 1 && o[0].tur === "adet" && o[0].n === 5, JSON.stringify({ yer, o })) ?? (await okunur());
  });

  await adim(T, "sunucuyu bekleyip kapanan pencereden sonra odak açan düğmede kalmaz: okutma sayılır, pencere yeniden açılmaz", async () => {
    await bas("#tasi");
    await uyu(120);
    await bas("#tamam");
    await uyu(400);
    return okunur();
  });

  await adim(T, "pencereyi açan düğme iş bitince kaybolduysa da odak kutuya döner", async () => {
    await bas("#yaz");
    await uyu(120);
    await bas("#tamam");
    await uyu(400);
    return okunur();
  });

  await adim(T, "panel araması açıkken kutu odağı almaz: aramaya yazılan okutma olmaz; arama kapanınca odak döner", async () => {
    const palet = "[data-component=command-palette]";
    const kapandi = () => p.waitForFunction(`!document.querySelector("${palet}")`);
    await bas("#ara");
    await uyu(400);
    await yaz(cdp, "lat", 60);
    await bas(`${palet} button[aria-label="Aramayı temizle"]`);
    await uyu(80);
    await olaylar();
    await yaz(cdp, "say", 60, "Enter");
    await uyu(300);
    const o = await olaylar();
    const aranan = await p.evaluate((s) => document.querySelector<HTMLInputElement>(`${s} input`)?.value, palet);
    // Perdeye dokununca arama kapanır, odak kutuya döner
    await bas("[data-scroll-lock]");
    await kapandi();
    await uyu(80);
    return bekle(aranan === "say" && !o.length, JSON.stringify({ aranan, o })) ?? (await okunur());
  });

  await adim(T, "asistanda düğmeye ve yazıya dokununca kutu odağı almaz: soruya yazılan okutma olmaz", async () => {
    await bas("#soru");
    await uyu(80);
    await bas("#gonder");
    await uyu(80);
    const dugme = await neresi();
    await bas("#soru");
    await uyu(80);
    await bas("#yanit");
    await uyu(80);
    const yazi = await neresi();
    await olaylar();
    await yaz(cdp, "say", 60, "Enter");
    await uyu(300);
    const o = await olaylar();
    // Sayfaya dokununca odak yine kutunun
    await bas("#satir1");
    await uyu(80);
    return bekle(dugme !== "kutu" && yazi !== "kutu" && !o.length, JSON.stringify({ dugme, yazi, o })) ?? (await okunur());
  });

  await taze();
  await adim(T, "pencere sunucuyu beklerken okuyucu okutursa: kapanınca odak yine kutuya döner, son ek pencereyi yeniden açmaz", async () => {
    await p.evaluate(() => void ((window as unknown as Record<string, unknown>).__bekleme = 600));
    await bas("#tasi");
    await uyu(120);
    await bas("#tamam");
    await uyu(120);
    await dize(cdp, EAN13);
    await uyu(800);
    const yer = await neresi();
    await olaylar();
    await tus(cdp, "Enter");
    await uyu(150);
    const o = await olaylar();
    return bekle(yer === "kutu" && !o.length, JSON.stringify({ yer, o })) ?? (await okunur());
  });

  await taze();
  await adim(T, "asistan ✕ ile de sekmesiyle de kapanınca odak kutuya döner: okutmanın son eki asistanı yeniden açmaz", async () => {
    const pencere = "[data-component=panel-assistant]";
    for (const kapat of [`${pencere} header button:last-of-type`, "#asistan"]) {
      await bas("#asistan");
      await p.waitForFunction(`document.querySelector("${pencere}")`);
      await uyu(150);
      await bas(kapat);
      await p.waitForFunction(`!document.querySelector("${pencere}")`);
      await uyu(150);
      const yer = await neresi();
      await olaylar();
      await tus(cdp, "Enter");
      await uyu(150);
      const o = await olaylar();
      const hata = bekle(yer === "kutu" && !o.length, JSON.stringify({ kapat, yer, o })) ?? (await okunur());
      if (hata) return hata;
    }
    return null;
  });

  await taze();
  await adim(T, "panel araması kapanırken başka kutuya dokunulduysa odak orada kalır: yazılan tutar yarım kalmaz", async () => {
    await bas("#ara");
    await uyu(400);
    await tus(cdp, "Escape");
    await uyu(250);
    await bas("#soru");
    await yaz(cdp, "185", 60);
    await uyu(600);
    await yaz(cdp, "50", 60);
    const r = await p.evaluate(() => ({ yer: document.activeElement?.id, deger: document.querySelector<HTMLInputElement>("#soru")!.value }));
    return bekle(r.yer === "soru" && r.deger.endsWith("18550"), JSON.stringify(r));
  });

  if (!dokunmatik) {
    await taze();
    await adim(T, "yazı kutusundan açılan asistan ✕ ile kapanınca odak o kutuya döner: yazının gerisi okutma olmaz", async () => {
      for (let i = 0; i < 8; i++) {
        await p.click("#ad");
        await yaz(cdp, "hav", 40);
        await p.evaluate(() => (document.querySelector("#asistan") as HTMLElement).click());
        await uyu(120);
        await p.click("[data-component=panel-assistant] header button:last-of-type");
        await uyu(120);
        await olaylar();
        await yaz(cdp, "lu", 60, "Enter");
        await uyu(100);
        const yer = await neresi();
        const o = await olaylar();
        if (yer !== "ad" || o.length) return JSON.stringify({ i, yer, o });
      }
      return null;
    });
    await taze();
    await adim(T, "klavyeyle açılan panel araması Esc ile kapanınca odak onu açan düğmeye döner", async () => {
      await p.focus("#ara");
      await tus(cdp, "Enter");
      await uyu(400);
      const acik = await neresi();
      await tus(cdp, "Escape");
      await p.waitForFunction("!document.querySelector('[data-component=command-palette]')");
      await uyu(80);
      const yer = await neresi();
      return bekle(acik === "INPUT" && yer === "ara", JSON.stringify({ acik, yer }));
    });
    await taze();
    await adim(T, "klavyeyle basılıp kaybolan düğme (Daha fazla): sayfa başa dönmez, Shift+Tab yeni satırların sonuna gider", async () => {
      await p.focus("#fazla");
      const once = await p.evaluate(() => scrollY);
      await tus(cdp, "Enter");
      await uyu(80);
      const yer = await neresi();
      await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: 8 });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: 8 });
      await uyu(80);
      const sonra = await neresi();
      const y = await p.evaluate(() => scrollY);
      return bekle(yer !== "kutu" && sonra === "satir59" && once > 0 && y >= once, JSON.stringify({ yer, sonra, once, y }));
    });
  }

  await taze();
  await adim(T, "panel aramasından açılan ekranın kendi kutusu odakta kalır: yazılan rakam oraya gider", async () => {
    await bas("#ara");
    await uyu(400);
    await yaz(cdp, "kas", 60, "Enter");
    await p.waitForFunction("document.querySelector('#tutar')");
    await p.waitForFunction("!document.querySelector('[data-component=command-palette]')");
    await uyu(100);
    await yaz(cdp, "50", 60);
    const r = await p.evaluate(() => ({ yer: document.activeElement?.id, deger: document.querySelector<HTMLInputElement>("#tutar")!.value }));
    return bekle(r.yer === "tutar" && r.deger === "50", JSON.stringify(r));
  });

  sonuclar.push({ tur: T, ad: "konsolda hata yok", tamam: !hatalar.length, ayrinti: hatalar.join(" | ") });
  await ctx.close();
}

async function main() {
  const js = await derle();
  const css = panelCss();
  let pw: { chromium: { launch(o?: { args: string[] }): Promise<Tarayici> } };
  try {
    pw = yukle("playwright");
  } catch {
    console.error("Playwright bulunamadı: bu deneme Playwright ve Chromium kurulu bir makinede koşar.");
    process.exit(2);
  }
  // Zamanlayıcı bir sonraki çizimi beklemesin: Chrome tıklamadan sonra önce çizer, başka tarayıcı beklemeyebilir
  const tarayici = await pw.chromium.launch({ args: ["--disable-features=DeferRendererTasksAfterInput"] });
  console.log(`Chromium ${tarayici.version()}, paket ${Math.round(js.length / 1024)} KB, CSS ${css ? "var" : "yok"}`);
  try {
    if (!process.env.YALNIZ_ODAK) await masaustu(tarayici, js, css);
    if (!process.env.YALNIZ_ODAK) await android(tarayici, js, css);
    await odak(tarayici, js, css, false);
    await odak(tarayici, js, css, true);
  } finally {
    await tarayici.close();
  }
  for (const s of sonuclar) console.log(`${s.tamam ? "✓" : "✗"} ${s.tur} › ${s.ad}${s.tamam ? "" : `\n    ${s.ayrinti}`}`);
  const dusen = sonuclar.filter((s) => !s.tamam).length;
  console.log(`${sonuclar.length - dusen}/${sonuclar.length} adım geçti`);
  process.exit(dusen ? 1 : 0);
}

void main();
