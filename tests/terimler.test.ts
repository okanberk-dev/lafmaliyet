// TERİM-1: panelde teknik terimler sade Türkçe, çevrilemeyenler üzerine gelince (dokununca) açıklanır. Sözlük tek kaynak
// (src/lib/terimler.ts), açıklama balonu `Terim` (src/components/ui/terim.tsx), "Menünün kaynağı" kartının sade adları ve
// iç değerlerin değişmemesi. Çalıştırma: npx tsx --test tests/terimler.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, test } from "node:test";

import { hasReducedMotionListener, prefersReducedMotion } from "motion-dom";
import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Terim } from "../src/components/ui/terim";
import { ARA_PX, balonKonumu, BALON_GENISLIK_PX, KENAR_PX, terimAcikMi, UST_YER_PX, type TerimOlay } from "../src/components/ui/terim-core";
import { compileKnowledge } from "../src/lib/assistant/knowledge-build";
import { GECIS_SATIR_ADI, GECIS_SAYI_ADI, GECIS_SAYI_ALANLARI, panelKipiEngeli, type MenuGecisView, type SaklananGecisRaporu } from "../src/lib/menu/gecis-raporu";
import { MENU_KAYNAKLARI, menuKaynagiMetni, menuKaynagiSecenekleri } from "../src/lib/menu/pos-menu";
import { TERIM_BOLUMLERI, TERIMLER, terimlerBelgesi, terimTanimi, type TerimAdi } from "../src/lib/terimler";

import { sahne, sahteOrtam, turAdi, yazi } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
stub("server-only", {});
stub("next/navigation", {
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }),
  usePathname: () => "/panel",
  useSearchParams: () => new URLSearchParams(""),
  redirect: () => {
    throw new Error("redirect");
  },
});

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
// Menü kartının sunucu eylemi: kartın gönderdiği değer kaydedilir
const menuEylemi: { branchId: string; kaynak: string }[] = [];
stub(join(root, "src/server/actions/menu-kaynagi.ts"), {
  setMenuKaynagi: async (x: { branchId: string; kaynak: string }) => {
    menuEylemi.push(x);
    return { ok: true };
  },
});

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (/\.tsx$/.test(name)) out.push(rel);
  }
  return out;
}

/** Ekranda okunan metin (etiketler atılır, kaçışlar çözülür) */
const ekran = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

function html<P extends object>(component: FunctionComponent<P>, props: P): string {
  return renderToStaticMarkup(createElement(component, props));
}

// ---------------------------------------------------------------- Sözlük

test("sözlük: her terimin adı, 1–2 cümlelik açıklaması ve bölümü var; iç ad ve eski ad geçmez", () => {
  const keys = Object.keys(TERIMLER) as TerimAdi[];
  assert.ok(keys.length >= 10);
  for (const k of keys) {
    const t = TERIMLER[k];
    assert.ok(t.ad.length >= 3, k);
    assert.ok((TERIM_BOLUMLERI as readonly string[]).includes(t.bolum), `${k}: bölüm`);
    assert.ok(t.aciklama.length >= 40 && t.aciklama.length <= 320, `${k}: uzunluk ${t.aciklama.length}`);
    // Cümle sayısı: nokta/soru/ünlemden (ve kapanış tırnağından) sonra büyük harfle başlayan sözcük
    const sentences = t.aciklama.split(/(?<=[.!?”])\s+(?=[A-ZÇĞİÖŞÜ])/);
    assert.ok(sentences.length <= 2, `${k}: ${sentences.length} cümle`);
    assert.match(t.aciklama, /[.]$/, `${k}: noktayla biter`);
    assert.doesNotMatch(`${t.ad} ${t.aciklama}`, /lafmaliyet|ladmin|modpos/i, k);
    // Kimlik: küçük harf (FIFO kısaltması hariç), boşluk tek
    if (k !== "FIFO") assert.equal(k, k.toLocaleLowerCase("tr-TR"), `${k}: kimlik küçük harf`);
  }
  assert.equal(terimTanimi("olmayan terim"), null);
  assert.equal(terimTanimi("constructor"), null, "nesne özelliği terim sayılmaz");
  assert.equal(terimTanimi("geçiş dönemi"), TERIMLER["geçiş dönemi"]);
});

test("sözlük: sahibin sorduğu 'Karma' ve menü kartının terimleri açıklamalı; açıklama sade (kip adı, alan adı yok)", () => {
  for (const k of ["geçiş dönemi", "geçiş raporu", "engel"] as const) assert.equal(TERIMLER[k].bolum, "Menünün kaynağı");
  for (const t of Object.values(TERIMLER)) assert.doesNotMatch(t.aciklama, /\bkarma\b|\bkip\b|\bAPI\b|webhook|`/i, t.ad);
});

test("belge: docs/TERIMLER.md sözlükten üretilmiş ve güncel (npm run asistan:bilgi); her terim ve bölüm belgede", () => {
  const doc = read("docs/TERIMLER.md");
  assert.equal(doc, terimlerBelgesi(), "docs/TERIMLER.md eski: npm run asistan:bilgi");
  for (const t of Object.values(TERIMLER)) assert.ok(doc.includes(`- **${t.ad}:** ${t.aciklama}`), t.ad);
  for (const b of new Set(Object.values(TERIMLER).map((t) => t.bolum))) assert.ok(doc.includes(`\n## ${b}\n`), b);
});

test("asistan bilgisi: 'Terimler' belgesi bilgi tabanında; terim açıklaması asistanın okuduğu metne girer", () => {
  const docs = readdirSync(join(root, "docs"))
    .filter((f) => f.endsWith(".md"))
    .map((name) => ({ name, text: read(`docs/${name}`) }));
  const sections = compileKnowledge(docs).filter((s) => s.doc === "TERIMLER.md");
  assert.ok(sections.length >= TERIM_BOLUMLERI.length - 1, `${sections.length} bölüm`);
  const all = sections.map((s) => s.text).join("\n");
  for (const t of Object.values(TERIMLER)) assert.ok(all.includes(t.ad), `bilgi tabanında ${t.ad}`);
  assert.match(all, /Menünün siteden panele taşındığı ara dönemdir/);
});

test("kullanım: ekrandaki her <Terim ad> sözlükte var, sözlükteki her terim bir ekranda kullanılıyor", () => {
  const used = new Map<string, string[]>();
  for (const f of walk("src")) {
    for (const m of read(f).matchAll(/<Terim\s+ad="([^"]+)"/g)) used.set(m[1], [...(used.get(m[1]) ?? []), f]);
  }
  for (const k of used.keys()) assert.ok(Object.hasOwn(TERIMLER, k), `sözlükte olmayan terim: ${k}`);
  for (const k of Object.keys(TERIMLER)) assert.ok(used.has(k), `kullanılmayan terim: ${k}`);
});

// ---------------------------------------------------------------- Bileşen

test("Terim: kesik alt çizgili, odaklanabilir düğme; kapalıyken açıklama sayfada yok (ad ve metin kirlenmez)", () => {
  const out = html(Terim, { ad: "geçiş dönemi" });
  assert.match(out, /<span[^>]*tabindex="0"[^>]*role="button"|<span[^>]*role="button"[^>]*tabindex="0"/);
  assert.match(out, /aria-expanded="false"/);
  assert.match(out, /data-terim="geçiş dönemi"/);
  assert.match(out, /decoration-dashed/, "kesik alt çizgi");
  assert.match(out, />Geçiş dönemi<\/span>/, "çocuk verilmezse sözlükteki yazılış");
  assert.doesNotMatch(out, /aria-describedby/, "kapalıyken bağlantı yok");
  assert.ok(!out.includes(TERIMLER["geçiş dönemi"].aciklama), "açıklama yalnız açıkken yazılır");
  // Çocuk verilirse o görünür (cümle içinde ekli yazılış)
  assert.match(ekran(html(Terim, { ad: "yasal bordro", children: "yasal bordrodan" })), /^ ?yasal bordrodan ?$/);
  // Sözlükte olmayan kimlik: açıklamasız düz metin (düğme değil)
  const bilinmeyen = html(Terim, { ad: "yok-boyle" as TerimAdi, children: "düz" });
  assert.equal(bilinmeyen, "düz");
});

test("Terim: geçiş işlevi olay dizileriyle: masaüstünde üzerine gelince, telefonda dokununca, klavyede odakla açılır; Esc ve dışarı dokunma kapatır", () => {
  // Olay dizisini baştan kapalı durumdan işletir; her adımdan sonraki açık/kapalı durumu döndürür
  const dizi = (...olaylar: TerimOlay[]) => olaylar.reduce<boolean[]>((d, o) => [...d, terimAcikMi(d.at(-1) ?? false, o)], []);
  const fare = "mouse";
  const dokunma = "touch";
  // Masaüstü: gelince açılır, çıkınca kapanır; tıklama balonu kapatmaz
  assert.deepEqual(dizi({ tur: "giris", pointer: fare }, { tur: "tikla", pointer: fare }, { tur: "cikis", pointer: fare }), [true, true, false]);
  // Dokunmatik hover ile açılmaz; dokununca açılır, yine dokununca kapanır
  assert.deepEqual(dizi({ tur: "giris", pointer: dokunma }, { tur: "tikla", pointer: dokunma }, { tur: "cikis", pointer: dokunma }), [false, true, true]);
  assert.deepEqual(dizi({ tur: "tikla", pointer: dokunma }, { tur: "tikla", pointer: dokunma }), [true, false]);
  // Dışarı dokunma, kaydırma, yeniden boyutlandırma ve odak kaybı açık balonu kapatır
  for (const tur of ["disari-dokunma", "kaydirma", "boyutlandirma", "odak-kaybi"] as const) {
    assert.deepEqual(dizi({ tur: "tikla", pointer: dokunma }, { tur }), [true, false], tur);
  }
  // Klavye: görünür odak açar, dokunma odağı açmaz; Enter ve boşluk aç/kapa; Esc kapatır; başka tuş durumu değiştirmez
  assert.deepEqual(dizi({ tur: "odak", gorunurOdak: true }, { tur: "tus", tus: "Escape" }), [true, false]);
  assert.deepEqual(dizi({ tur: "odak", gorunurOdak: false }), [false]);
  assert.deepEqual(dizi({ tur: "tus", tus: "Enter" }, { tur: "tus", tus: "a" }, { tur: "tus", tus: " " }), [true, true, false]);
  // Fare ile açıkken dokunma odağı kaybı değil, yalnız görünmeyen odak: açık kalır
  assert.deepEqual(dizi({ tur: "giris", pointer: fare }, { tur: "odak", gorunurOdak: false }), [true, true]);
});

// Bileşen kanca sahnesinde (tests/helpers/kanca-sahnesi.ts) çizilir: olay işleyicileri gerçek olaylarla çağrılır, açıkken
// kurulan dinleyiciler sahte window / document'a (EventTarget) gerçekten eklenir.
type Olay = Record<string, unknown> & { onlendi?: boolean; durdu?: boolean };
const olay = (o: Record<string, unknown> = {}): Olay => {
  const e: Olay = { ...o };
  e.preventDefault = () => void (e.onlendi = true);
  e.stopPropagation = () => void (e.durdu = true);
  return e;
};
const KUTU = { left: 150, top: 400, width: 60, bottom: 420 };

function terimSahnesi(o: { genislik?: number; pencere?: object | null; azalt?: boolean } = {}) {
  const ortam = sahteOrtam({ window: { innerWidth: o.genislik ?? 375 } });
  // Hareket azaltma tercihi motion'ın cihaz durumundan okunur (tarayıcıda matchMedia'dan dolar)
  prefersReducedMotion.current = o.azalt ?? false;
  hasReducedMotionListener.current = true;
  const s = sahne(Terim, { ad: "geçiş dönemi" });
  const icteki = { nodeType: 1 };
  const kok = () => s.tek((e) => e.type === "span" && e.props["data-terim"] === "geçiş dönemi", "terim");
  (kok().props.ref as { current: unknown }).current = {
    getClientRects: () => [KUTU],
    getBoundingClientRect: () => KUTU,
    closest: (sel: string) => (sel === "dialog[open]" ? (o.pencere ?? null) : null),
    contains: (t: unknown) => t === icteki,
  };
  const balon = () => s.bul((e) => e.props.role === "tooltip");
  const portal = () => s.portallar()[0];
  const acik = () => kok().props["aria-expanded"] as boolean;
  const cagir = (ad: string, e: Olay = olay()) => {
    (kok().props[ad] as (e: unknown) => void)(e);
    return e;
  };
  return { s, ortam, kok, balon, portal, acik, cagir, icteki, kapat: () => (s.kaldir(), ortam.kaldir()) };
}

test("Terim: masaüstünde üzerine gelince açılır; balon role=tooltip, aria-describedby ona bağlı, gövdeye çizilir, temanın belirteçleriyle, telefonda taşmaz", () => {
  const t = terimSahnesi();
  try {
    assert.equal(t.acik(), false);
    assert.equal(t.kok().props["aria-describedby"], undefined);
    assert.equal(t.kok().props.tabIndex, 0);
    t.cagir("onPointerEnter", olay({ pointerType: "mouse" }));
    assert.equal(t.acik(), true);
    const [b] = t.balon();
    assert.ok(b, "balon açık");
    assert.equal(t.kok().props["aria-describedby"], b.props.id, "açıklama balona bağlı");
    assert.equal(yazi(b), TERIMLER["geçiş dönemi"].aciklama);
    assert.equal(t.portal()?.containerInfo, (globalThis as unknown as { document: { body: unknown } }).document.body, "balon gövdeye çizilir");
    const cls = String(b.props.className);
    for (const c of ["bg-ink", "text-on-solid", "max-w-[80vw]", "fixed"]) assert.ok(cls.split(" ").includes(c), c);
    // Yerleşim saf işlevden: 375 px'lik ekranda sözcüğün üstüne, kenardan taşmadan
    const k = balonKonumu(KUTU, 375);
    assert.deepEqual(b.props.style, { left: k.x, top: k.y });
    assert.ok(cls.includes("-translate-y-full"), "üste açılır");
    assert.doesNotMatch(yazi(b), /lafmaliyet|ladmin/i);
    // Fareyle çıkınca kapanır, bağlantı da kalkar
    t.cagir("onPointerLeave", olay({ pointerType: "mouse" }));
    assert.equal(t.acik(), false);
    assert.equal(t.balon().length, 0);
    assert.equal(t.kok().props["aria-describedby"], undefined);
    // Dokunmatik işaretçi üzerine gelmekle açmaz
    t.cagir("onPointerEnter", olay({ pointerType: "touch" }));
    assert.equal(t.acik(), false);
  } finally {
    t.kapat();
  }
  // Dokunma alanı dokunmatikte büyür (sunucu çizimindeki sınıf)
  assert.match(html(Terim, { ad: "geçiş dönemi" }), /pointer-coarse:after:-inset-2/);
});

test("Terim: tıklamanın işaretçisi pointerdown'dan alınır (dokununca aç/kapa, fareyle tıklama kapatmaz); klavyede görünür odak, Enter ve boşluk", () => {
  const t = terimSahnesi();
  try {
    t.cagir("onPointerDown", olay({ pointerType: "touch" }));
    const tik = t.cagir("onClick");
    assert.equal(t.acik(), true, "dokununca açılır");
    assert.ok(tik.onlendi && tik.durdu, "tıklama sayfaya ve üstteki satıra geçmez");
    t.cagir("onPointerDown", olay({ pointerType: "touch" }));
    t.cagir("onClick");
    assert.equal(t.acik(), false, "yine dokununca kapanır");
    t.cagir("onPointerDown", olay({ pointerType: "mouse" }));
    t.cagir("onClick");
    t.cagir("onPointerDown", olay({ pointerType: "mouse" }));
    t.cagir("onClick");
    assert.equal(t.acik(), true, "fareyle tıklama açık balonu kapatmaz");
    t.cagir("onBlur");
    assert.equal(t.acik(), false, "odak kaybı kapatır");
    // Odak: yalnız görünür odak (klavye) açar
    const odak = (gorunur: boolean) => olay({ currentTarget: { matches: (q: string) => q === ":focus-visible" && gorunur } });
    t.cagir("onFocus", odak(false));
    assert.equal(t.acik(), false, "dokunma odağı açmaz");
    t.cagir("onFocus", odak(true));
    assert.equal(t.acik(), true, "klavye odağı açar");
    t.cagir("onBlur");
    // Enter ve boşluk aç/kapa (varsayılan davranış engellenir), başka tuş dokunmaz
    const enter = t.cagir("onKeyDown", olay({ key: "Enter" }));
    assert.equal(t.acik(), true);
    assert.ok(enter.onlendi, "Enter formu göndermez");
    const a = t.cagir("onKeyDown", olay({ key: "a" }));
    assert.equal(t.acik(), true);
    assert.ok(!a.onlendi, "başka tuşa karışılmaz");
    t.cagir("onKeyDown", olay({ key: " " }));
    assert.equal(t.acik(), false);
  } finally {
    t.kapat();
  }
});

test("Terim: açıkken Esc, kaydırma (her kapta: yakalama evresinde), boyutlandırma ve dışarı dokunma kapatır; içeri dokunma kapatmaz; kapanınca dinleyiciler kalkar", () => {
  const t = terimSahnesi();
  try {
    const ac = () => {
      t.cagir("onPointerEnter", olay({ pointerType: "mouse" }));
      assert.equal(t.acik(), true);
    };
    assert.equal(t.ortam.acik(), 0, "kapalıyken dinleyici yok");
    ac();
    assert.equal(t.ortam.acik(), 4);
    const kayd = t.ortam.dinleyiciler.find((d) => d.hedef === "window" && d.tur === "scroll");
    assert.equal((kayd?.secenek as { capture?: boolean })?.capture, true, "tablonun kaydırma kabındaki kaydırma da yakalanır");
    const dokun = t.ortam.dinleyiciler.find((d) => d.hedef === "document" && d.tur === "pointerdown");
    assert.equal(dokun?.secenek, true, "dışarı dokunma yakalama evresinde (açılır pencereden önce)");
    t.ortam.window.dispatchEvent(new Event("scroll"));
    assert.equal(t.acik(), false, "kaydırma");
    assert.equal(t.ortam.acik(), 0, "kapanınca dinleyiciler kalkar");
    ac();
    t.ortam.window.dispatchEvent(new Event("resize"));
    assert.equal(t.acik(), false, "boyutlandırma");
    ac();
    t.ortam.document.dispatchEvent(Object.assign(new Event("keydown"), { key: "a" }));
    assert.equal(t.acik(), true, "başka tuş");
    t.ortam.document.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
    assert.equal(t.acik(), false, "Esc");
    ac();
    const dokunma = (target: unknown) => {
      const e = new Event("pointerdown");
      Object.defineProperty(e, "target", { value: target });
      t.ortam.document.dispatchEvent(e);
    };
    dokunma(t.icteki);
    assert.equal(t.acik(), true, "terimin kendisine dokunma kapatmaz (tıklama aç/kapa eder)");
    dokunma({ nodeType: 1 });
    assert.equal(t.acik(), false, "dışarı dokunma");
    assert.equal(t.ortam.acik(), 0);
  } finally {
    t.kapat();
  }
});

test("Terim: açık bir pencerenin (dialog) içindeyse balon o pencereye çizilir; hareket azaltılınca kaymadan açılır", () => {
  const pencere = { nodeType: 1, tagName: "DIALOG" };
  const t = terimSahnesi({ pencere });
  try {
    t.cagir("onPointerEnter", olay({ pointerType: "mouse" }));
    assert.equal(t.portal()?.containerInfo, pencere, "modal pencere dışına çizilen balon görünmez");
    assert.deepEqual(t.balon()[0].props.initial, { opacity: 0, y: 4, scale: 0.97 }, "hareketle açılır");
  } finally {
    t.kapat();
  }
  const az = terimSahnesi({ azalt: true });
  try {
    az.cagir("onPointerEnter", olay({ pointerType: "mouse" }));
    assert.equal(az.balon()[0].props.initial, false, "hareket azaltılınca kaymaz");
    assert.equal(az.balon()[0].props.exit, undefined);
  } finally {
    az.kapat();
    prefersReducedMotion.current = null;
    hasReducedMotionListener.current = false;
  }
});

test("Terim yerleşimi: üstte yer varsa üste, yoksa alta; telefonda kenardan 12 px içeride kalır", () => {
  const vw = 375;
  const half = Math.min(BALON_GENISLIK_PX / 2, vw * 0.4) + KENAR_PX;
  // Ortada, üstte yer var
  const ust = balonKonumu({ left: 150, top: 400, width: 60, bottom: 420 }, vw);
  assert.deepEqual(ust, { x: 180, y: 400 - ARA_PX, below: false });
  // Üstte yer yok: sözcüğün altına
  const alt = balonKonumu({ left: 150, top: UST_YER_PX - 1, width: 60, bottom: UST_YER_PX + 19 }, vw);
  assert.equal(alt.below, true);
  assert.equal(alt.y, UST_YER_PX + 19 + ARA_PX);
  // Sol ve sağ kenarda: balon (genişliği 80vw sınırında 300 px) ekrandan taşmaz
  const sol = balonKonumu({ left: 0, top: 400, width: 30, bottom: 420 }, vw);
  const sag = balonKonumu({ left: 360, top: 400, width: 15, bottom: 420 }, vw);
  assert.equal(sol.x, half);
  assert.equal(sag.x, vw - half);
  assert.ok(sol.x - Math.min(BALON_GENISLIK_PX, vw * 0.8) / 2 >= 0, "sol kenardan taşmıyor");
  assert.ok(sag.x + Math.min(BALON_GENISLIK_PX, vw * 0.8) / 2 <= vw, "sağ kenardan taşmıyor");
  // Geniş ekranda 16rem'lik balon kenardan en az 12 px
  const genis = balonKonumu({ left: 0, top: 400, width: 20, bottom: 420 }, 1280);
  assert.equal(genis.x, BALON_GENISLIK_PX / 2 + KENAR_PX);
});

// ---------------------------------------------------------------- "Menünün kaynağı" kartı

let MenuKaynagiCard: typeof import("../src/app/panel/subeler/[id]/menu-kaynagi-card").MenuKaynagiCard;
before(async () => {
  ({ MenuKaynagiCard } = await import("../src/app/panel/subeler/[id]/menu-kaynagi-card"));
});

const NOW = "2026-12-02T10:00:00.000Z";
const rapor = (o: Partial<SaklananGecisRaporu> = {}): SaklananGecisRaporu => ({
  version: 1,
  sube: "marina",
  isaret: "41.1796436000",
  kaynak: "karma",
  kip: "karma",
  at: NOW,
  engelleyen: 0,
  genel: [],
  sayilar: { eslesen: 131, alanFarki: 2, kasadaVar: 0, eskiSite: 0, paneldeVar: 2, cakisan: 0, yerel: 0, zatenPanel: 0 },
  satirlar: [],
  alindi: NOW,
  ...o,
});
const view = (o: Partial<MenuGecisView> = {}): MenuGecisView => ({ branchId: "marina", kaynak: "karma", isaret: "41.1796436000", kasa: null, rapor: null, panelEngeli: null, raporsuz: false, now: NOW, ...o });

test("menü kartı: 'Karma' gibi iç adlar görünmez; düğmeler ve durum sade Türkçe; geçiş dönemi, geçiş raporu ve engel açıklamalı", () => {
  const kasa = { uygulanan: "41.1796436000", kip: "karma" as const, at: NOW };
  const engelli = rapor({ engelleyen: 1, satirlar: [{ tur: "cakisan", ad: "Latte", panelId: "1", siteMenuId: "m1", detay: "iki kayıt", engeller: true }] });
  for (const [kaynak, r] of [["site", null], ["karma", rapor()], ["karma", engelli], ["panel", rapor()]] as const) {
    const out = renderToStaticMarkup(createElement(MenuKaynagiCard, { view: view({ kaynak, rapor: r, kasa, panelEngeli: kaynak === "karma" && r ? panelKipiEngeli({ mevcut: "karma", rapor: r, now: new Date(NOW) }) : null }), branchName: "Marina", site: true }));
    const text = ekran(out);
    assert.doesNotMatch(text, /karma/i, `kip ${kaynak}: iç ad görünüyor`);
    assert.doesNotMatch(text, /Panel'e al|Siteye geri al|Kasanın uyguladığı|Panelin istediği|lafmaliyet|ladmin/, `kip ${kaynak}`);
    for (const k of ["Geçiş dönemine al", "Menüyü tamamen panelden al", "Menüyü yine siteden al", "Panelde seçili olan", "Kasada şu an geçerli olan"]) assert.ok(text.includes(k), `kip ${kaynak}: ${k}`);
    if (kaynak === "karma") assert.match(out, /data-terim="geçiş dönemi"/, "geçiş dönemi açıklamalı");
    if (r) assert.match(out, /data-terim="geçiş raporu"/);
  }
  const eng = renderToStaticMarkup(createElement(MenuKaynagiCard, { view: view({ rapor: engelli }), branchName: "Marina", site: true }));
  assert.match(eng, /data-terim="engel"/, "engel açıklamalı");
  assert.match(ekran(eng), /1 engel/);
  // Sitesiz şubede düğme "kasadan" der
  const sitesiz = ekran(renderToStaticMarkup(createElement(MenuKaynagiCard, { view: view({ kaynak: "panel", raporsuz: true }), branchName: "Kadıköy", site: false })));
  assert.match(sitesiz, /Menüyü yine kasadan al/);
  assert.match(sitesiz, /Menüyü tamamen panelden al/);
});

test("iç değerler değişmedi: kip değerleri, kasa sözleşmesinin sayı ve satır türleri, engel metni", () => {
  assert.deepEqual([...MENU_KAYNAKLARI], ["site", "karma", "panel"]);
  assert.deepEqual([...GECIS_SAYI_ALANLARI], ["eslesen", "alanFarki", "kasadaVar", "eskiSite", "paneldeVar", "cakisan", "yerel", "zatenPanel"]);
  assert.deepEqual(Object.keys(GECIS_SAYI_ADI).sort(), [...GECIS_SAYI_ALANLARI].sort());
  assert.deepEqual(Object.keys(GECIS_SATIR_ADI).sort(), ["alan-farki", "cakisan", "eski-site", "eslesen", "kasada-var", "panelde-var", "yerel"]);
  // Günlüğe ve bildirime yazılan kip metni aynen (tests/kasa-menu-ucu.test.ts, tests/menu-gecis-raporu-db.test.ts)
  assert.equal(menuKaynagiMetni("karma", true), "laffogato.net ve Asil yönetim paneli (geçiş dönemi)");
  assert.equal(menuKaynagiMetni("karma", false), "Kasa ve Asil yönetim paneli (geçiş dönemi)");
  assert.equal(menuKaynagiMetni("site", true), "laffogato.net (bugünkü gibi)");
  assert.deepEqual(menuKaynagiSecenekleri(true).map((o) => o.kaynak), ["site", "karma", "panel"]);
  // Sunucudan gelen engel metni de sade: iç ad ve eski düğme adı yok
  const eskiRapor = rapor({ alindi: "2026-11-01T10:00:00.000Z" });
  for (const mevcut of ["site", "karma", "panel"] as const) assert.doesNotMatch(panelKipiEngeli({ mevcut, rapor: null, now: new Date(NOW) }) ?? "", /Karma'ya al|\(Karma\)/);
  assert.match(panelKipiEngeli({ mevcut: "site", rapor: null, now: new Date(NOW) }) ?? "", /Önce geçiş dönemine alın \("Geçiş dönemine al" düğmesi\)/);
  assert.match(panelKipiEngeli({ mevcut: "karma", rapor: eskiRapor, now: new Date(NOW) }) ?? "", /çok eski/);
});

test("menü kartı: düğmeler geçiş dönemi, panel, site sırasında; onaylanınca eyleme iç değer gider; kasadaki düğme adları tırnakta, eski kasanınki parantezde", async () => {
  const kasa = { uygulanan: "41.1796436000", kip: "karma" as const, at: NOW };
  const kart = (v: Partial<MenuGecisView>) => sahne(MenuKaynagiCard, { view: view({ kasa, ...v }), branchName: "Marina", site: true });
  const dugmeler = (s: ReturnType<typeof kart>) => s.bul((e) => turAdi(e) === "Button");
  const onay = (s: ReturnType<typeof kart>) => s.tek((e) => turAdi(e) === "ConfirmDialog", "onay penceresi").props;
  const sec = async (s: ReturnType<typeof kart>, label: string) => {
    const d = dugmeler(s).find((b) => yazi(b).startsWith(label));
    assert.ok(d, label);
    assert.equal(d.props.disabled, false, `${label} açık`);
    (d.props.onClick as () => void)();
    const o = onay(s);
    assert.equal(o.open, true);
    assert.equal(o.confirmLabel, label);
    return o;
  };
  menuEylemi.length = 0;
  // Siteden: sıra karma, panel, site; şu anki kip kapalı
  const site = kart({ kaynak: "site" });
  assert.deepEqual(dugmeler(site).map(yazi), ["Geçiş dönemine al", "Menüyü tamamen panelden al", "Menüyü yine siteden al(şu an)"]);
  assert.equal(dugmeler(site)[2].props.disabled, true);
  const gecis = await sec(site, "Geçiş dönemine al");
  assert.match(String(gecis.description), /\(eski kasada "Panele geçişi dene" ile\)/);
  (gecis.onConfirm as () => void)();
  await site.bekle();
  assert.deepEqual(menuEylemi, [{ branchId: "marina", kaynak: "karma" }], "kartın adı değil iç değer gider");
  assert.equal(onay(site).open, false, "onaydan sonra pencere kapanır");
  // Geçiş döneminden: taze ve engelsiz raporla panel düğmesi açık; kasa engel yoksa kendiliğinden geçer
  const karma = kart({ kaynak: "karma", rapor: rapor() });
  const panel = await sec(karma, "Menüyü tamamen panelden al");
  assert.match(String(panel.description), /kendiliğinden geçer/);
  assert.match(String(panel.description), /eski kasada yetkili kullanıcı Yönetim › Site ve Asil paneli › "Panele geç"e basar/);
  (panel.onConfirm as () => void)();
  await karma.bekle();
  const geri = await sec(kart({ kaynak: "karma", rapor: rapor() }), "Menüyü yine siteden al");
  (geri.onConfirm as () => void)();
  // Panelden geçiş dönemine dönüş: acil dönüş kasanın bugünkü düğme adıyla, eskisi parantezde
  const donus = await sec(kart({ kaynak: "panel", rapor: rapor() }), "Geçiş dönemine al");
  assert.match(String(donus.description), /"Menüyü yine siteden al" \(eski kasada "Menüyü yeniden siteden al"\) hemen döner/);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(menuEylemi.map((x) => x.kaynak), ["karma", "panel", "site"]);
  // Rapor gelmeden: eski kasada elle çıkarılan raporun düğmesi tırnakta
  const raporsuz = ekran(renderToStaticMarkup(createElement(MenuKaynagiCard, { view: view({ kaynak: "karma" }), branchName: "Marina", site: true })));
  assert.match(raporsuz, /eski kasada Yönetim › Site ve Asil paneli › "Panele geçişi dene"ye basılır/);
});

test("sade ad listesi: sayı ve satır adları iç alan adı taşımaz, kasaya ve eski adlara dokunulmadı", () => {
  for (const t of [...Object.values(GECIS_SAYI_ADI), ...Object.values(GECIS_SATIR_ADI)]) {
    assert.doesNotMatch(t, /[a-z][A-Z]|karma|lafmaliyet|ladmin/, t);
    assert.ok(t.length >= 4, t);
  }
  assert.equal(GECIS_SAYI_ADI.alanFarki, "Fiyatı, KDV'si, adı ya da kategorisi farklı olan");
  assert.equal(GECIS_SATIR_ADI["alan-farki"], "Bilgisi farklı");
});

test("ekranlar: terimler sahibin istediği yerlerde (Hesap kuralı sürümü, Eldeki stok, Paraşüt, Kasa raporu, İşlem geçmişi)", () => {
  const at = (file: string, ...terms: TerimAdi[]) => {
    const src = read(file);
    for (const t of terms) assert.match(src, new RegExp(`<Terim ad="${t}"`), `${file}: ${t}`);
  };
  at("src/app/panel/ayarlar/calc-version-card.tsx", "hesap kuralı sürümü", "tek kuruş", "yasal bordro");
  at("src/app/panel/sayim/eldeki/page.tsx", "sürekli stok", "FIFO", "ortalama maliyet", "bekleyen girişler");
  at("src/app/panel/parasut/parasut-client.tsx", "çarpan");
  at("src/app/panel/kasa/page.tsx", "kör sayım");
  at("src/app/panel/kasa/report-sheet.tsx", "devir");
  at("src/app/panel/kasa/okc-card.tsx", "yazarkasa");
  at("src/app/panel/ayarlar/settings-client.tsx", "asistan aracılığıyla");
  // Paraşüt'ün çarpan açıklaması sözlükten (iki yerde aynı metin)
  assert.match(read("src/app/panel/parasut/parasut-client.tsx"), /const FACTOR_TIP: string = TERIMLER\.çarpan\.aciklama;/);
});

test("sayı adları kasanın tanımına uyar: eşlenen 'aynı' demek değil, alan farkı KDV ve kategoriyi de sayar, çakışma aynı site bağıdır", () => {
  assert.equal(GECIS_SAYI_ADI.eslesen, "Panelle eşlenen");
  assert.match(GECIS_SAYI_ADI.alanFarki, /KDV/);
  assert.match(GECIS_SAYI_ADI.alanFarki, /kategori/);
  assert.match(GECIS_SAYI_ADI.cakisan, /site ürününe iki kez bağlı/);
  assert.equal(GECIS_SATIR_ADI.eslesen, "Eşlendi");
  assert.equal(GECIS_SATIR_ADI.cakisan, "İki kez bağlı");
  // "Aynı" sözcüğü eşleşme ya da çakışma adında kalmaz (aynı alanlar demek değildir)
  for (const t of [GECIS_SAYI_ADI.eslesen, GECIS_SAYI_ADI.cakisan, GECIS_SATIR_ADI.eslesen, GECIS_SATIR_ADI.cakisan]) assert.doesNotMatch(t, /\baynı\b/i, t);
});

test("bir ekranda terimin yalnız ilk geçişi balonlu (docs/TASARIM.md): devir ve geçiş dönemi ikinci kez işaretlenmez", () => {
  for (const f of ["src/app/panel/kasa/report-sheet.tsx", "src/app/panel/kasa/cash-summary.tsx"]) {
    assert.equal((read(f).match(/<Terim ad="devir"/g) ?? []).length, 1, f);
  }
  // Menü kartı: panelin satırı balonlu, kasanın satırı (ikinci geçiş) düz metin
  const kasa = { uygulanan: "41.1796436000", kip: "karma" as const, at: NOW };
  const out = renderToStaticMarkup(createElement(MenuKaynagiCard, { view: view({ kaynak: "karma", kasa }), branchName: "Marina", site: true }));
  assert.equal(out.match(/data-terim="geçiş dönemi"/g)?.length, 1, "geçiş dönemi bir kez balonlu");
  const metin = ekran(out);
  assert.match(metin, /Panelde seçili olan laffogato\.net ve Asil yönetim paneli \(\s*geçiş dönemi\s*\)/);
  assert.match(metin, /Kasada şu an geçerli olan laffogato\.net ve Asil yönetim paneli \(geçiş dönemi\) · son bildirim/);
});
