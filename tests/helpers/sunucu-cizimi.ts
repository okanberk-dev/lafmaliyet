// Sayfanın sunucu çizimi ve ekran okuyucunun okuduğu metin (veritabanı testleri: tests/yabanci-rapor-db.test.ts P10a,
// tests/yabanci-kayit-db.test.ts P10b). Sayfa modülleri `istemciKancalari` çağrıldıktan sonra yüklenmeli.

import { createRequire } from "node:module";

import { cloneElement, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { prerenderToNodeStream } from "react-dom/static";

import type { TerimAdi } from "../../src/lib/terimler";

const require = createRequire(import.meta.url);

const stub = (id: string, exports: unknown): void => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};

/**
 * Üzerine gelince açılan açıklama balonları (InfoTip, Terim) sunucu çiziminde kapalıdır: metinleri yerlerine yazılır ki
 * sayfanın bütün sözleri okunsun. Sayfa modüllerinden önce çağrılır
 */
export function balonlariAc(): void {
  stub("../../src/components/ui/info-tip", { InfoTip: ({ text }: { text: ReactNode }) => createElement("span", null, " ", text, " ") });
  const { terimMetni } = require("../../src/lib/terimler") as typeof import("../../src/lib/terimler");
  const sozu = (ad: TerimAdi) => [terimMetni(ad, "tr"), terimMetni(ad, "en")].map((t) => (t ? `${t.ad}: ${t.aciklama}` : "")).join(" ");
  stub("../../src/components/ui/terim", { Terim: ({ ad, children }: { ad: TerimAdi; children?: ReactNode }) => createElement("span", null, children, " ", sozu(ad), " ") });
}

/**
 * İstemci bileşenlerinin kancaları (yönlendirici, adres) ve Next'in istek dışı işlevleri; stil modülleri (grafik
 * bileşenleri) sınıf adı yerine adın kendisi. `pathname` usePathname'in döndürdüğü adres
 */
export function istemciKancalari(pathname = "/panel"): void {
  require.extensions[".css"] = (m) => {
    m.exports = new Proxy({}, { get: (_, key) => (key === "__esModule" ? false : typeof key === "string" ? key : undefined) });
  };
  const nav = require("next/navigation") as Record<string, unknown>;
  stub("next/navigation", {
    ...nav,
    useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {}, forward() {} }),
    usePathname: () => pathname,
    useSearchParams: () => new URLSearchParams(""),
    useParams: () => ({}),
    useSelectedLayoutSegment: () => null,
    useSelectedLayoutSegments: () => [],
  });
  const nextServer = require("next/server") as typeof import("next/server");
  stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
}

/**
 * Sunucu ağacının async bileşenlerini (sayfanın içeriği, kapı, içgörü bölümü) çağırıp çözer; istemci ve eşzamanlı
 * bileşenler çizime kalır. Prop'taki öğeler de (başlığın düğmeleri, kapının başlığı) çözülür
 */
export async function coz(node: unknown): Promise<unknown> {
  if (Array.isArray(node)) return Promise.all(node.map(coz));
  if (!isValidElement(node)) return node;
  const el = node as ReactElement<Record<string, unknown>>;
  const t = el.type as unknown;
  if (typeof t === "function" && t.constructor.name === "AsyncFunction") return coz(await (t as (p: unknown) => Promise<unknown>)(el.props));
  const props: Record<string, unknown> = {};
  let degisti = false;
  for (const [k, v] of Object.entries(el.props ?? {})) {
    if (isValidElement(v) || Array.isArray(v)) {
      props[k] = await coz(v);
      degisti = true;
    }
  }
  return degisti ? cloneElement(el, props) : el;
}

/** Ağacı söz çözülene dek bekleyerek çizer (React'in akışlı ön çizimi: useParaBicimi'nin sözü, Suspense) */
export async function ciz(node: unknown): Promise<string> {
  const { prelude } = await prerenderToNodeStream((await coz(node)) as ReactNode);
  const parcalar: Buffer[] = [];
  for await (const p of prelude) parcalar.push(Buffer.from(p as Uint8Array));
  return Buffer.concat(parcalar).toString("utf8").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

/** Boş öğeler (kapanış etiketi yok) */
const BOS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/**
 * Ekran okuyucunun okuduğu metin: etiketler, betik ve stil gövdeleri, yorumlar ve `aria-hidden` altı atılır (kayan sayacın
 * hane şeritleri değil son değeri: "777.777 KES"); etiket sınırı boşluk olur. Düzenli ifadeyle süzmez, baştan sona tarar
 * (yalnız React'in sunucu çıktısını okur; süzgeç değildir)
 */
export function metin(html: string): string {
  const kucuk = html.toLowerCase();
  let out = "";
  let gizli = 0;
  let i = 0;
  while (i < html.length) {
    if (html[i] !== "<") {
      const j = html.indexOf("<", i);
      const son = j < 0 ? html.length : j;
      if (!gizli) out += html.slice(i, son);
      i = son;
      continue;
    }
    if (html.startsWith("<!--", i)) {
      const j = html.indexOf("-->", i + 4);
      i = j < 0 ? html.length : j + 3;
      continue;
    }
    const kapanis = html.indexOf(">", i);
    if (kapanis < 0) break;
    const ic = html.slice(i + 1, kapanis);
    i = kapanis + 1;
    out += " ";
    const kapatan = ic.startsWith("/");
    const govde = kapatan ? ic.slice(1) : ic;
    let k = 0;
    while (k < govde.length && /[\w-]/.test(govde[k])) k++;
    const ad = govde.slice(0, k).toLowerCase();
    if (!ad) continue;
    if (kapatan) {
      if (gizli) gizli--;
      continue;
    }
    if (ad === "script" || ad === "style") {
      // Gövde atlanır: kapanış etiketine dek (büyük küçük harf fark etmez)
      const j = kucuk.indexOf(`</${ad}`, i);
      const jk = j < 0 ? -1 : html.indexOf(">", j);
      i = jk < 0 ? html.length : jk + 1;
      continue;
    }
    const nitelik = govde.slice(k);
    if (nitelik.endsWith("/") || BOS.has(ad)) continue;
    if (gizli) gizli++;
    else if (/\baria-hidden(="true")?(\s|\/?$)/.test(nitelik)) gizli = 1;
  }
  return out;
}

/** Sunucu ağacının tamamı metin olarak: istemci bileşenlerine giden prop'lar da (sayfa verisi) */
export function agacMetni(node: unknown): string {
  const gorulen = new WeakSet<object>();
  return (
    JSON.stringify(node, (k, v: unknown) => {
      // Öğenin türü (modül nesnesi) ve React'in iç alanları veri değil; aynı nesne ikinci kez yazılmaz (döngü)
      if (k === "type" && typeof v === "object") return undefined;
      if (k.startsWith("_")) return undefined;
      if (typeof v !== "object" || v === null) return v;
      if (gorulen.has(v)) return undefined;
      gorulen.add(v);
      return v instanceof Map || v instanceof Set ? [...v] : v;
    }) ?? ""
  );
}
