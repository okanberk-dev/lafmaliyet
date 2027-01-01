// Şubelerle sınırlı yöneticinin yazılı asistanı, pencere tarafı (T37; docs/ROLLER.md › Şubelerle sınırlı yönetici): kapı kimde
// çizer ve istemciye ne verir, pencere ne gösterir (TR ve EN, telefon ve masaüstü), hazır sorular hangi araca gider, asistan
// kurulumda kapalıyken ne denir. Bütün şubeleri gören yönetici ve müdür aynı sahnede: onlarda fark yok.
//
// Çalıştırma: npx tsx --test tests/asistan-sinirli-pencere.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, test } from "node:test";

import type { Context, ReactElement, ReactNode } from "react";

import { DilSaglayici } from "../src/components/dil/dil-saglayici";
import { pencereMetin } from "../src/components/panel/assistant/pencere-metin";
import { BOTTOM_NAV, bottomNavFor } from "../src/components/panel/nav";
import { SINIRLI_ARACLAR, SINIRLI_KANALLAR } from "../src/lib/assistant/arac-kapsami";
import { asistanHata } from "../src/lib/assistant/hata-metin";
import { PAGE_SUGGESTIONS, suggestionsFor } from "../src/lib/assistant/page-context";
import { sohbetMetin } from "../src/lib/assistant/sohbet-metin";
import { DEFAULT_BRANCHES, kumeKapsami, type BranchRow } from "../src/lib/branches";
import { yabanciKapsamKapali, type CiktiAdi } from "../src/lib/cikti-para";
import type { Dil } from "../src/lib/dil";
import { canOpenFor, kapsamImzasi, type KapsamKisisi } from "../src/lib/yonetici-kapsami";

import { sahne, sahteOrtam, type Sahne } from "./helpers/kanca-sahnesi";
import { agacMetni } from "./helpers/sunucu-cizimi";

const require = createRequire(import.meta.url);
const koy = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
const DILLER: Dil[] = ["tr", "en"];

// ---------------------------------------------------------------- Kapı (sunucu)

const sube = (id: string, ek: Partial<BranchRow> = {}) => ({ ...DEFAULT_BRANCHES[0], id, name: `Ad-${id}`, kind: "fiziksel", businessType: "kafe", currency: "TRY", active: true, ...ek }) as BranchRow;
const KUTUK = [sube("tuzla"), sube("marina"), sube("online", { kind: "online" }), sube("nairobi", { businessType: "perakende", currency: "KES" }), sube("magaza", { businessType: "perakende" })];
const sinirli = (...subeKapsami: string[]) => ({ id: 7, role: "admin", branchId: null, subeKapsami, anaIsletme: false }) as unknown as KapsamKisisi & { id: number };
const ASIL = { id: 1, role: "admin", branchId: null } as unknown as KapsamKisisi & { id: number };
const MUDUR = { id: 2, role: "manager", branchId: "tuzla" } as unknown as KapsamKisisi & { id: number };

const istek = { kisi: null as (KapsamKisisi & { id: number }) | null, scope: "tuzla", kutukOkumasi: 0, sesKarari: 0 };
const SESLI = { rol: "admin", mikrofon: true, deneme: false, kapsamAdi: null };
koy("server-only", {});
koy("../src/server/auth/dal", { getCurrentUser: async () => istek.kisi });
koy("../src/server/branch-scope", { branchScope: async () => ({ scope: istek.scope }) });
koy("../src/server/branches", { listBranches: async () => (istek.kutukOkumasi++, KUTUK) });
koy("../src/server/dil", { istekDili: async () => "tr" });
koy("../src/server/para", { seciliParaDurumu: async () => ({ birim: "TRY" }) });
koy("../src/server/asistan-ses/ayar", { loadAsistanSesAyari: async () => ({}) });
koy("../src/server/asistan-ses/kisi", { kullanici: async () => null });
koy("../src/server/asistan-ses/gorunum", { sesliSekmeKarari: async () => (istek.sesKarari++, SESLI) });

/** Kapının istemciye verdiği özellikler (çizmiyorsa null), sırasıyla; kütük ve ses kararı kaç kez soruldu */
async function kapi(kisi: typeof istek.kisi, scope = "tuzla") {
  Object.assign(istek, { kisi, scope, kutukOkumasi: 0, sesKarari: 0 });
  const { PanelAssistantGate } = await import("../src/components/panel/assistant/assistant-gate");
  const kok = (await PanelAssistantGate()) as ReactElement<{ children: ReactElement<Record<string, unknown>> }> | null;
  const pencere = kok?.props.children ?? null;
  return { props: pencere && pencere.props, key: pencere?.key ?? null, kutuk: istek.kutukOkumasi, ses: istek.sesKarari, agac: agacMetni(pencere ? pencere.props : null) };
}

test("kapı: kafesi olan sınırlı yöneticiye çizilir; yalnız mağazası, yalnız online kanalı ya da hiç şubesi olmayana çizilmez", async () => {
  for (const s of [["tuzla"], ["tuzla", "marina"], ["online", "marina"], ["tuzla", "nairobi"]]) assert.equal((await kapi(sinirli(...s))).props?.rol, "sinirli", s.join("+"));
  for (const s of [["nairobi"], ["magaza"], ["online"], ["online", "magaza"], []]) assert.equal((await kapi(sinirli(...s))).props, null, s.join("+") || "şubesiz");
});

test("kapı: kanal anahtarı kapatılınca sınırlı yöneticide çizilmez, öbürlerinde değişmez", async () => {
  const anahtar = SINIRLI_KANALLAR as Record<string, boolean>;
  anahtar.yazili = false;
  try {
    assert.equal((await kapi(sinirli("tuzla", "marina"))).props, null);
    assert.ok((await kapi(ASIL)).props);
    assert.ok((await kapi(MUDUR)).props);
  } finally {
    anahtar.yazili = true;
  }
  process.env.ASISTAN_KAPALI = "1";
  try {
    assert.equal((await kapi(sinirli("tuzla"))).props, null, "asistan bu kurulumda kapalı");
  } finally {
    delete process.env.ASISTAN_KAPALI;
  }
});

test("kapı: tarayıcıya küme belirteci, şube listesi ve ses kararı gitmez; 'Tümü' hepsi, tek şube kendi kimliği", async () => {
  const kisi = sinirli("tuzla", "marina");
  const tumu = await kapi(kisi, kumeKapsami(["tuzla", "marina"], false));
  assert.deepEqual(tumu.props, { userId: 7, kapsam: kapsamImzasi(kisi), branch: "hepsi", para: "TRY", rol: "sinirli", dugmeAdi: "Panel asistanı" });
  assert.equal(tumu.key, kapsamImzasi(kisi), "kapsam değişince pencere yeniden kurulur");
  assert.doesNotMatch(tumu.agac, /kume:|Ad-|sesli/);
  assert.equal(tumu.ses, 0, "sesli sekme kararı hiç sorulmaz");
  assert.equal((await kapi(kisi, "marina")).props?.branch, "marina");
});

test("kapı: bütün şubeleri gören yönetici ve müdür aynı özellikleri alır, kütük onlar için okunmaz", async () => {
  const asil = await kapi(ASIL, "hepsi");
  assert.equal(JSON.stringify(Object.entries(asil.props!)), JSON.stringify(Object.entries({ userId: 1, kapsam: undefined, branch: "hepsi", para: "TRY", sesli: SESLI, dugmeAdi: "Panel asistanı" })));
  assert.deepEqual([asil.kutuk, asil.ses], [0, 1]);
  const mudur = await kapi(MUDUR);
  assert.equal(JSON.stringify(Object.entries(mudur.props!)), JSON.stringify(Object.entries({ userId: 2, kapsam: undefined, branch: "tuzla", para: "TRY", rol: "manager", dugmeAdi: "Panel asistanı" })));
  assert.deepEqual([mudur.kutuk, mudur.ses], [0, 0]);
  assert.equal((await kapi({ ...ASIL, role: "staff" } as typeof ASIL)).props, null, "personel");
  assert.equal((await kapi(null)).props, null, "oturum yok");
});

// ---------------------------------------------------------------- Alt menü

test("alt menü: sınırlı yöneticide Asistan ortada, hücre sayısı aynı ve öbür hücrelerin hepsi ona açık", () => {
  const menuler: [string, KapsamKisisi, Parameters<typeof bottomNavFor>[1]][] = [
    ["tek kafe", sinirli("tuzla"), { para: "TRY" }],
    ["iki kafe", sinirli("tuzla", "marina"), { para: "TRY" }],
    ["kafe ve yurt dışı mağazası, mağaza seçili", sinirli("tuzla", "nairobi"), { para: "KES", tip: "perakende" as never, features: ["barkod", "stok", "sayim"] }],
  ];
  for (const [ad, kisi, secenek] of menuler) {
    const sade = bottomNavFor("admin", secenek);
    const menu = bottomNavFor("admin", { ...secenek, assistant: true }).filter((i) => !i.href || canOpenFor(kisi, i.href));
    assert.equal(menu.length, sade.length, ad);
    assert.equal(menu.length, BOTTOM_NAV.admin.length, ad);
    assert.equal(menu.findIndex((i) => i.action === "assistant"), 2, ad);
  }
});

// ---------------------------------------------------------------- Pencere

const yer = { pathname: "/panel/bugun", search: "", hash: "" };
let telefon = false;
const ortam = sahteOrtam({
  window: { location: yer, setTimeout, matchMedia: (q: string) => ({ matches: telefon && /64rem/.test(q), media: q, addEventListener() {}, removeEventListener() {} }) },
  document: { getElementById: () => null, querySelector: () => null, documentElement: { dataset: {} }, body: {} },
});
const g = globalThis as Record<string, unknown>;
const eskiFetch = globalThis.fetch;
Object.assign(g, { requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
g.HTMLElement ??= class {};
koy("next/navigation", { ...(require("next/navigation") as object), useRouter: () => ({ refresh() {} }), usePathname: () => yer.pathname });
after(() => {
  globalThis.fetch = eskiFetch;
  ortam.kaldir();
  for (const k of ["requestAnimationFrame", "cancelAnimationFrame", "HTMLElement"]) delete g[k];
});

type Rol = "admin" | "manager" | "sinirli";
const ACIK = { state: "on", left: 50, cap: 60, message: null as string | null };
const bekle = (ms = 5) => new Promise((r) => setTimeout(r, ms));

/** Açık pencere: `durum` ucun açılışta verdiği, `yanit` sorunun yanıtı; giden sorular `giden`de */
async function pencere(rol: Rol, dil: Dil, o: { telefon?: boolean; yol?: string; para?: string; sesli?: unknown; durum?: typeof ACIK; yanit?: () => Response } = {}) {
  telefon = o.telefon ?? false;
  yer.pathname = o.yol ?? "/panel/bugun";
  const giden: Record<string, unknown>[] = [];
  globalThis.fetch = (async (_adres: string, secenek?: RequestInit) => {
    if (secenek?.method !== "POST") return Response.json(o.durum ?? ACIK);
    giden.push(JSON.parse(String(secenek.body)) as Record<string, unknown>);
    return o.yanit!();
  }) as typeof fetch;
  const { PanelAssistant } = await import("../src/components/panel/assistant/panel-assistant");
  const { setAssistantOpen } = await import("../src/components/panel/assistant/assistant-open");
  const saglayici = sahne(DilSaglayici as unknown as (p: object) => ReactNode, { dil, children: null }).agac as ReactElement<{ value: unknown }>;
  setAssistantOpen(false);
  const ekran = sahne(
    PanelAssistant as unknown as (p: object) => ReactNode,
    { userId: 7, kapsam: "tuzla.sube", branch: "hepsi", para: o.para ?? "TRY", dugmeAdi: "Panel asistanı", ...(rol === "admin" ? { sesli: o.sesli ?? null } : { rol }) },
    { baglam: new Map<Context<unknown>, unknown>([[saglayici.type as unknown as Context<unknown>, saglayici.props.value]]) },
  );
  setAssistantOpen(true);
  await bekle();
  return { ekran, giden };
}
type El = ReactElement<Record<string, unknown>>;
const yazi = (n: ReactNode): string => {
  if (n == null || typeof n === "boolean") return "";
  if (Array.isArray(n)) return n.map(yazi).join(" ");
  return typeof n === "object" ? yazi((n as El).props?.children as ReactNode) : String(n);
};
const isaretli = (ekran: Sahne<object>, ad: string) => ekran.bul((e) => ad in e.props) as El[];
const oneriler = (ekran: Sahne<object>) => ekran.bul((e) => e.type === "button" && /min-h-9/.test(String(e.props.className)) && !("data-deep-toggle" in e.props)).map((e) => yazi(e as never).trim());
/** Pencerede görünen ve ekran okuyucunun okuduğu bütün metin */
const metni = (ekran: Sahne<object>) => `${yazi(ekran.agac)} ${ekran.bul(() => true).flatMap((e) => ["aria-label", "title", "placeholder"].map((k) => e.props[k] ?? "")).join(" ")}`;

/** Bu kişide olmayan her şeyin sözü: sormadan yapılan iş, kapalı konu, fiş, ses sekmesi, hafıza, kalıcı izin, Ayarlar, bütün ya da öteki şubeler */
const OLMAYAN: Record<Dil, RegExp> = {
  tr: /hemen yap|küçük iş|söyleyince|geri al|tükendi|hatırlatıcı|fiş|fotoğraf|sesli asistan|hafıza|(?<!\p{L})izin|ayarlar|bütün şube|tüm şube|öteki şube|diğer şube|nasıl kullanıl|başabaş|nakit planı|ay sonu tahmini/iu,
  en: /as soon as|small job|undo|sold out|reminder|receipt|photo|voice assistant|memory|permission|settings|all branches|other branches|how to use|break even|cash plan|month-end/i,
};

test("pencere: sınırlı yöneticinin karşılaması, alt satırı ve telefon metni kendi şubelerini ve kartla onayı söyler; olmayan işin sözü hiçbir yerde geçmez", async () => {
  for (const dil of DILLER)
    for (const tel of [false, true]) {
      const { ekran } = await pencere("sinirli", dil, { telefon: tel });
      const k = pencereMetin(dil).karsilama;
      const metin = metni(ekran);
      for (const x of [k.sinirli, k.sinirliKisa, pencereMetin(dil).altAdSinirli]) assert.ok(metin.includes(x), x);
      for (const x of [k.yonetici, k.mudur, k.kisa, pencereMetin(dil).altAd]) assert.ok(!metin.includes(x), x);
      assert.doesNotMatch(metin, OLMAYAN[dil], `${dil} ${tel ? "telefon" : "masaüstü"}`);
      assert.match(k.sinirli, dil === "tr" ? /^Merhaba! Şubelerinizin .*siz onaylamadan hiçbir şey değişmez/ : /^Hello! .*your branches.*nothing changes until you approve/);
      assert.deepEqual(oneriler(ekran), [...suggestionsFor("/panel/bugun", "sinirli", dil)]);
      ekran.kaldir();
    }
});

test("pencere: fiş düğmesi ve dosya seçici yalnız bütün şubeleri gören yöneticide; sınırlıda sesli sekme yok, derin analiz ve geçmiş var", async () => {
  const say = async (rol: Rol, sesli?: unknown) => {
    const { ekran } = await pencere(rol, "tr", { sesli });
    const r = {
      fis: isaretli(ekran, "data-receipt-button").length + ekran.bul((e) => e.type === "input" && e.props.type === "file").length,
      sekme: ekran.bul((e) => e.props.role === "tablist").length,
      derin: isaretli(ekran, "data-deep-toggle").length,
      gecmis: ekran.bul((e) => e.props["aria-label"] === pencereMetin.tr.gecmis.ad).length,
    };
    ekran.kaldir();
    return r;
  };
  assert.deepEqual(await say("sinirli"), { fis: 0, sekme: 0, derin: 1, gecmis: 1 });
  assert.deepEqual(await say("manager"), { fis: 0, sekme: 0, derin: 1, gecmis: 1 });
  assert.deepEqual(await say("admin", SESLI), { fis: 2, sekme: 1, derin: 1, gecmis: 1 });
});

test("pencere: telefonda sınırlı yöneticinin dokunulan her düğmesi en az 44 px", async () => {
  const { ekran } = await pencere("sinirli", "tr", { telefon: true });
  const dugmeler = ekran.bul((e) => e.type === "button");
  assert.ok(dugmeler.length >= 7);
  for (const d of dugmeler) assert.match(String(d.props.className), /max-lg:size-11|(?:^|\s)size-11|max-lg:h-11|max-lg:min-h-11|min-h-11/, yazi(d as never) || String(d.props["aria-label"]));
  ekran.kaldir();
});

test("pencere: soru ekranın seçimiyle gider; derin analiz açılırsa onunla, fotoğraf hiç", async () => {
  const { ekran, giden } = await pencere("sinirli", "tr", { yanit: () => new Response(`${JSON.stringify({ type: "text", text: "Tamam." })}\n${JSON.stringify({ type: "done", reason: "end", left: 48 })}\n`) });
  (isaretli(ekran, "data-deep-toggle")[0].props.onClick as () => void)();
  (ekran.tek((e) => e.type === "textarea", "yazı kutusu").props.onChange as (e: unknown) => void)({ target: { value: "Dünkü gün sonu nasıldı?" } });
  (ekran.tek((e) => e.type === "form", "form").props.onSubmit as (e: unknown) => void)({ preventDefault() {} });
  await bekle(20);
  assert.equal(giden.length, 1);
  const { message, deep, page, kapsam, photo } = giden[0] as { message: string; deep?: boolean; page: { branch?: string }; kapsam?: string; photo?: unknown };
  assert.deepEqual([message, deep, page.branch, kapsam, photo], ["Dünkü gün sonu nasıldı?", true, "hepsi", "tuzla.sube", undefined]);
  ekran.kaldir();
});

// ---------------------------------------------------------------- Hazır sorular

/** Hazır sorunun yanıtlandığı araç: sınırlı yöneticiye açık olmalı. Yeni soru buraya yazılmadan eklenemez */
const SORUNUN_ARACI: Record<string, string> = {
  "Dünkü gün sonu nasıldı?": "gun_sonu",
  "Dün kasa tuttu mu?": "gun_sonu",
  "Bugün kim çalışıyor?": "vardiya",
  "Bu hafta kimin vardiyası eksik?": "vardiya",
  "Bu haftanın planını özetle": "vardiya",
  "Bu ay nasıl gidiyor?": "ay_ozeti",
  "Bekleyen ne var?": "bekleyen_isler",
  "Onay bekleyen ne var?": "bekleyen_isler",
  "Bugün ne yapmam lazım?": "bekleyen_isler",
  "Bu hafta girilmemiş kasa günü var mı?": "kasa_raporlari",
  "Bugün kasadan ne çıktı?": "kasadan_cikanlar",
  "Geciken ödemeler neler?": "odemeler",
  "Bu hafta ne ödemem lazım?": "odemeler",
  "Dün en çok ne sattı?": "gunluk_satislar",
  "Bu hafta en çok satanlar?": "gunluk_satislar",
  "Hafta içi ve hafta sonu satışı nasıl?": "gunluk_satislar",
  "Ne bitmek üzere?": "stok_durumu",
  "Tahmini stokta kritik malzemeler?": "stok_tahmini",
  "Son mal girişleri neler?": "stok_hareketleri",
  "Dünkü ikram ve zayi ne kadar?": "zayi_ikram",
  "Bu ay neler zayi oldu?": "zayi_ikram",
};
const sinirliListeler = (dil: Dil) => [...Object.values(sohbetMetin(dil).sinirliOneriler), sohbetMetin(dil).genelOneriler];

test("hazır sorular: hepsi sınırlı yöneticiye açık bir araca gider; iki dilde aynı ekranlar ve aynı sayıda", () => {
  const sorular = new Set(sinirliListeler("tr").flat());
  assert.deepEqual([...sorular].sort(), Object.keys(SORUNUN_ARACI).sort());
  for (const [soru, arac] of Object.entries(SORUNUN_ARACI)) assert.ok(SINIRLI_ARACLAR.has(arac), `${soru} → ${arac}`);
  assert.deepEqual(Object.keys(sohbetMetin.en.sinirliOneriler), Object.keys(sohbetMetin.tr.sinirliOneriler));
  assert.deepEqual(sinirliListeler("en").map((l) => l.length), sinirliListeler("tr").map((l) => l.length));
  for (const l of [...sinirliListeler("tr"), ...sinirliListeler("en")]) assert.ok(l.length >= 3 && l.length <= 4 && new Set(l).size === l.length);
  // Çevirisi katalogda zaten olan soru iki listede de aynı cümle
  const ceviri = (o: (dil: Dil) => readonly string[]) => Object.fromEntries(o("tr").map((x, i) => [x, o("en")[i]]));
  const bugunku = { ...ceviri((d) => Object.values(sohbetMetin(d).oneriler).flat()), ...ceviri((d) => sohbetMetin(d).genelOneriler), ...ceviri((d) => sohbetMetin(d).mudurOnerileri) };
  for (const [tr, en] of Object.entries(ceviri((d) => Object.values(sohbetMetin(d).sinirliOneriler).flat()))) if (tr in bugunku) assert.equal(en, bugunku[tr], tr);
});

test("hazır sorular: konusu kapalı ekranda genel öneriler, alt ekranda üst ekranınkiler", () => {
  for (const dil of DILLER) {
    const { genelOneriler, sinirliOneriler } = sohbetMetin(dil);
    for (const yol of ["/panel", "/panel/gelir-gider", "/panel/urunler", "/panel/urunler/fiyatlar", "/panel/faturalar", "/panel/tedarikciler", "/panel/parasut", "/panel/hammaddeler", "/panel/kapsam-disi", null]) assert.deepEqual(suggestionsFor(yol, "sinirli", dil), genelOneriler, String(yol));
    assert.deepEqual(suggestionsFor("/panel/hatirlaticilar/nakit", "sinirli", dil), sinirliOneriler["/panel/hatirlaticilar"]);
    assert.deepEqual(suggestionsFor("/panel/kasa", "sinirli", dil), sinirliOneriler["/panel/kasa"]);
  }
});

test("hazır sorular: yurt dışı şubesinin ekranında yalnız orada da yanıtlananlar; ekranı da pencere verir", async () => {
  const kes = [{ id: "nairobi", name: "Nairobi", currency: "KES" }];
  const kapali = (soru: string) => yabanciKapsamKapali(`arac:${SORUNUN_ARACI[soru]}` as CiktiAdi, "nairobi", kes);
  for (const yol of Object.keys(sohbetMetin.tr.sinirliOneriler)) for (const soru of suggestionsFor(yol, "sinirli", "tr", "KES")) assert.equal(kapali(soru), null, `${yol}: ${soru}`);
  assert.ok(kapali("Ne bitmek üzere?"), "stok orada kapalı: ekranın kendi listesi verilseydi yanıtsız kalırdı");
  const { ekran } = await pencere("sinirli", "tr", { yol: "/panel/sayim", para: "KES" });
  assert.deepEqual(oneriler(ekran), [...sohbetMetin.tr.genelOneriler]);
  ekran.kaldir();
  // Bütün şubeleri gören yöneticide ekranın para birimi öneriyi değiştirmez
  for (const { path, items } of PAGE_SUGGESTIONS) assert.deepEqual(suggestionsFor(path, "admin", "tr", "KES"), items);
});

// ---------------------------------------------------------------- Asistan kurulumda kapalıyken

test("kapalıyken: anahtar, ayar ya da kredi sorununda sınırlı yönetici Ayarlar'a değil asıl yöneticiye yönlendirilir; öbürlerinde sunucunun metni", async () => {
  for (const dil of DILLER) {
    const servis = asistanHata(dil).servis;
    const bizim = pencereMetin(dil).kapi.kapaliSinirli;
    assert.doesNotMatch(bizim, /Ayarlar|Settings|Vercel|Anthropic|KEY/);
    for (const kod of ["off", "nokey"] as const)
      for (const rol of ["sinirli", "admin", "manager"] as const) {
        const { ekran } = await pencere(rol, dil, { durum: { ...ACIK, state: kod, message: servis[kod] } });
        const metin = yazi(ekran.agac);
        assert.equal(metin.includes(bizim), rol === "sinirli", `${rol} ${kod}`);
        assert.equal(metin.includes(servis[kod]), rol !== "sinirli", `${rol} ${kod}`);
        ekran.kaldir();
      }
    // Sınır doldu: kişinin kendi işi, sunucunun metni kalır
    const dolu = asistanHata(dil).sinir(60);
    const { ekran } = await pencere("sinirli", dil, { durum: { ...ACIK, state: "cap", left: 0, message: dolu } });
    assert.ok(yazi(ekran.agac).includes(dolu));
    ekran.kaldir();
  }
});

test("kapalıyken: soru sorulunca dönen ret ve akıştaki servis hatası da aynı metinle; öbür hatalar olduğu gibi", async () => {
  const sor = async (rol: Rol, yanit: () => Response) => {
    const { ekran } = await pencere(rol, "tr", { yanit });
    (ekran.tek((e) => e.type === "textarea", "yazı kutusu").props.onChange as (e: unknown) => void)({ target: { value: "Bekleyen ne var?" } });
    (ekran.tek((e) => e.type === "form", "form").props.onSubmit as (e: unknown) => void)({ preventDefault() {} });
    await bekle(20);
    const metin = yazi(ekran.agac);
    ekran.kaldir();
    return metin;
  };
  const servis = asistanHata.tr.servis;
  const bizim = pencereMetin.tr.kapi.kapaliSinirli;
  const ret = (code: string, error: string) => () => Response.json({ error, code, left: 0 }, { status: 503 });
  const akis = (code: string, message: string) => () => new Response(`${JSON.stringify({ type: "error", code, message })}\n`);
  for (const [ad, yanit, sunucu] of [
    ["off", ret("off", servis.off), servis.off],
    ["nokey", ret("nokey", servis.nokey), servis.nokey],
    ["auth", akis("auth", servis.auth), servis.auth],
    ["billing", akis("billing", servis.billing), servis.billing],
  ] as const) {
    const metin = await sor("sinirli", yanit);
    assert.ok(metin.includes(bizim), ad);
    assert.ok(!metin.includes(sunucu), ad);
    assert.ok((await sor("admin", yanit)).includes(sunucu), `yönetici, ${ad}`);
  }
  for (const yanit of [akis("rate", servis.rate), ret("rate", servis.rate)]) assert.ok((await sor("sinirli", yanit)).includes(servis.rate));
});
