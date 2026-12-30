// M-A3: panelde kullanıcıya görünen metinde eski adlar ve eski kasa menü yolları yok. "lafmaliyet" ve "ladmin" yerine
// "Asil yönetim paneli"; kasa yolları kasanın bugünkü ekran adlarıyla (src/lib/asilpos/kasa-yollari.ts; kasa deposu
// src/components/admin/sections.ts). Yalnız görünen metin: eski ad DEĞERLERİ (adresler, ortam değişkenleri, saklanan
// anahtarlar, iç değerler, günlük satırları) aynen kalır (tests/asilpos-adi*.test.ts, tests/eski-veri-adlari*.test.ts).
// Çalıştırma: npx tsx --test tests/gorunen-adlar.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { test } from "node:test";

import { KASA_BANKA_GUN_SONU, KASA_GIDEN_KUTUSU, KASA_MENUYU_YENILE, KASA_PANELE_GECIS, KASA_SUBE_KIMLIGI, KASA_YONETIM, KASA_YONETIM_ADLARI, yonetimYolu } from "../src/lib/asilpos/kasa-yollari";
import { GAP_TEXT, bankFailedText } from "../src/lib/asilpos/gun-sonu";
import { rejectionText } from "../src/lib/asilpos/status";
import { THEME_KEY } from "../src/lib/theme";
import { SEMA_DOSYALARI } from "./helpers/bolunmus-kaynak";

const require = createRequire(import.meta.url);
const ts = require("typescript") as typeof import("typescript");

const root = join(__dirname, "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(rel);
  }
  return out;
}

/** Görünen metin parçası: dize, şablon parçası ve JSX metni (içe aktarma yolları atılır) */
interface Parca {
  dosya: string;
  satir: number;
  metin: string;
  jsx: boolean;
}

function parcalar(dosya: string): Parca[] {
  const kaynak = readFileSync(join(root, dosya), "utf8");
  const sf = ts.createSourceFile(dosya, kaynak, ts.ScriptTarget.Latest, true, dosya.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: Parca[] = [];
  const gez = (n: import("typescript").Node) => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return;
    let metin: string | null = null;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) metin = n.text;
    else if (ts.isJsxText(n)) metin = n.text;
    if (metin !== null) out.push({ dosya, satir: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, metin, jsx: ts.isJsxText(n) });
    ts.forEachChild(n, gez);
  };
  gez(sf);
  return out;
}

const KAYNAK = walk("src");
const TUM = KAYNAK.flatMap(parcalar);

/** Görünen metin sayılan parçalar: JSX metni ve boşluk içeren (cümle) dizeler; tek sözcüklü iç değerler ("ladmin", "modpos-rapor") değil */
const gorunen = TUM.filter((p) => p.jsx || /\s/.test(p.metin));

/** Adres, ortam değişkeni, saklanan anahtar ve kaynak adı gibi değerler: görünen ad değil, değişmez */
const DEGER = /ladmin\.(?:laffogato\.net|invalid)|lafmaliyet\.vercel\.app|(?:LAFMALIYET|LADMIN)_[A-Z0-9_]*|ladmin-tema|__ladminTema|lafmaliyet-[a-z-]+/g;
const goster = (p: Parca) => `${p.dosya}:${p.satir}: ${p.metin.replace(/\s+/g, " ").trim().slice(0, 140)}`;

test("panelde görünen metinde 'lafmaliyet' ve 'ladmin' yok (adresler, ortam değişkenleri ve iç değerler hariç)", () => {
  const ihlal = gorunen.filter((p) => /ladmin|lafmaliyet/i.test(p.metin.replace(DEGER, ""))).map(goster);
  assert.deepEqual(ihlal, []);
});

test("görünen metinde 'ModPOS' yok: kasanın eski adı 'eski kasa' (arama anahtarları, model istemi, günlük ve SQL hariç)", () => {
  // Panelin eski kasa için sürdürdüğü adlar: nav.ts arama anahtarları (görünmez), fotoğraf okuma istemi (modele; ekranda yok),
  // günlük satırları ("[asilpos modpos] …"), yedek SQL'i ve veritabanı yolları
  const IZINLI_DOSYA = new Set(["src/components/panel/nav.ts", "src/lib/photo-read/prompts.ts", "src/lib/backup/format.ts", "src/server/asilpos/modpos-isaret.ts", ...SEMA_DOSYALARI, "src/lib/assistant/knowledge-build.ts"]);
  // knowledge-data.ts docs/*.md'den üretilir; belgelerdeki ModPOS geliştirici ayrıntısıdır (uç yolu, dosya adı, iç ad)
  const ihlal = gorunen
    .filter((p) => !IZINLI_DOSYA.has(p.dosya) && p.dosya !== "src/lib/assistant/knowledge-data.ts" && !/^\s*\[asilpos modpos\]/.test(p.metin) && /modpos/i.test(p.metin))
    .map(goster);
  assert.deepEqual(ihlal, []);
});

test("eski kasa menü yolları yok: Yönetim › Entegrasyon, 'Site ve lafmaliyet', kalkmış 'dönemini çek' düğmesi", () => {
  const ESKI = /Yönetim\s*›\s*Entegrasyon|Entegrasyon'daki|Site ve laf|dönemini çek(?!\p{L})/iu;
  assert.deepEqual(gorunen.filter((p) => ESKI.test(p.metin)).map(goster), []);
  const belge = readFileSync(join(root, "docs/ASILPOS.md"), "utf8").replace(/\n\s*/g, " ");
  assert.doesNotMatch(belge, /Yönetim › Entegrasyon|Entegrasyon'daki|Entegrasyon'da kendi|Site ve laf/, "docs/ASILPOS.md");
  // Kalkmış düğme belgede yalnız "kalktı" diye anılır (geçmiş olay), kullanım yönergesi olarak değil
  for (const m of belge.matchAll(/.{0,100}"Eski kasa dönemini çek".{0,60}/g)) assert.match(m[0], /kalktı/, m[0]);
});

test("kasa yolları: her 'Yönetim › …' yolu kasanın bugünkü Yönetim bölümlerinden biriyle başlar (Yönetim konsolu panelin kendisi)", () => {
  // Kasa deposu (src/components/admin/sections.ts) bölüm adları, 30 Aralık 2026; "Etiket" mağaza kasasında (docs/PERAKENDE-KATALOG.md §9.5)
  assert.deepEqual([...KASA_YONETIM_ADLARI].sort(), ["Asil paneli", "Ayarlar ve yedek", "Bağlantı bilgileri", "Etiket", "Hata kaydı", "Müşteri ekranı", "Paket platformları", "Personel", "Site ve Asil paneli", "Yazarkasa POS", "Ürünler"].sort());
  const ihlal: string[] = [];
  for (const p of TUM) {
    for (const m of p.metin.matchAll(/Yönetim\s*›\s*([^›"”'’.;,)\n]+)/g)) {
      const parca = m[1].trim();
      if (/^konsolu/.test(parca)) continue;
      if (!KASA_YONETIM_ADLARI.some((a) => parca === a || parca.startsWith(`${a} `) || parca.startsWith(`${a}'`))) ihlal.push(`${goster(p)} → ${parca}`);
    }
  }
  assert.deepEqual(ihlal, []);
});

test("kasa yolu sabitleri ve onları kullanan cümleler (kasanın ekran adlarıyla)", () => {
  assert.equal(yonetimYolu("siteVePanel"), "Yönetim › Site ve Asil paneli");
  assert.equal(yonetimYolu("paketPlatformlari"), "Yönetim › Paket platformları");
  assert.equal(KASA_MENUYU_YENILE, "Yönetim › Ürünler › Menüyü yenile");
  assert.equal(KASA_BANKA_GUN_SONU, "Yönetim › Yazarkasa POS › Gün sonu (banka)");
  assert.equal(KASA_SUBE_KIMLIGI, "Yönetim › Ayarlar ve yedek › Şube kimliği");
  assert.equal(KASA_GIDEN_KUTUSU, "Yönetim › Site ve Asil paneli (siteye bağlı olmayan kasada Yönetim › Asil paneli) ekranındaki giden kutusu");
  assert.equal(KASA_PANELE_GECIS.dene, 'kasada Yönetim › Site ve Asil paneli › "Menüyü panelden almayı dene"ye basın (eski kasada "Panele geçişi dene"; güncel kasa raporu kendiliğinden de gönderir)');
  assert.equal(KASA_PANELE_GECIS.gec, 'Yönetim › Site ve Asil paneli › "Menüyü tamamen panelden al" (eski kasada "Panele geç")');
  assert.equal(Object.keys(KASA_YONETIM).length, KASA_YONETIM_ADLARI.length);
  // Gün sonu boşluğu notları ve reddin yönergeleri
  assert.equal(GAP_TEXT.bankUnknown, "Banka POS: Pavo gün sonunun sonucu belirsiz; AsilPOS'ta Yönetim › Yazarkasa POS › Gün sonu (banka) › Doğrula");
  assert.match(GAP_TEXT.bankNotClosed, /AsilPOS'ta Yönetim › Yazarkasa POS › Gün sonu \(banka\) › Cihazda gün sonu al$/);
  assert.match(bankFailedText({ errorCode: "5085", message: "Günsonu alınamadı (kod 5085)" }), /AsilPOS'ta Yönetim › Yazarkasa POS › Gün sonu \(banka\) › Cihazda gün sonu al$/);
  const red = rejectionText({ at: "2026-11-24T10:00:00Z", status: 409, error: "wrong_branch", date: "2026-11-23", field: null, zNo: null, sentZNo: null, clearedAt: null, sube: "tuzla", expected: "marina" }, "2026-11-24");
  assert.match(red, /AsilPOS'ta Yönetim › Ayarlar ve yedek › Şube kimliğini düzeltin, sonra /);
});

test("sekme, uygulama ve manifest adı 'Asil yönetim paneli' (tasarım A3: sekmede)", () => {
  const layout = readFileSync(join(root, "src/app/layout.tsx"), "utf8");
  const panelLayout = readFileSync(join(root, "src/app/panel/layout.tsx"), "utf8");
  const manifest = readFileSync(join(root, "src/app/manifest.ts"), "utf8");
  assert.match(layout, /default: "Asil yönetim paneli"/);
  assert.match(layout, /template: "%s · Asil yönetim paneli"/);
  assert.match(layout, /applicationName: "Asil yönetim paneli"/);
  assert.match(panelLayout, /template: "%s · Asil yönetim paneli"/);
  assert.match(manifest, /name: "Asil yönetim paneli"/);
  for (const [ad, kaynak] of [["layout", layout], ["panel/layout", panelLayout], ["manifest", manifest]] as const) assert.doesNotMatch(kaynak, /L'Affogato Yönetim|%s · L'Affogato/, ad);
});

test("giden kutusu yolu iki adı da söyler: kasa ekranı siteye bağlı olmayan şubede 'Asil paneli' diye gösterir", () => {
  assert.match(KASA_GIDEN_KUTUSU, /Yönetim › Site ve Asil paneli \(siteye bağlı olmayan kasada Yönetim › Asil paneli\) ekranındaki giden kutusu$/);
  assert.equal(KASA_YONETIM.siteVePanelSitesiz, "Asil paneli");
});

test("eski ad değerleri değişmedi: saklanan anahtar, ortam değişkeni adı ve iç değerler aynen", () => {
  assert.equal(THEME_KEY, "ladmin-tema", "tarayıcıda saklanan tema anahtarı");
  const anahtar = readFileSync(join(root, "src/components/sube-islemleri/kasa-anahtari.tsx"), "utf8");
  assert.match(anahtar, /LAFMALIYET_SYNC_SECRET/, "kasanın ortam değişkeni adı");
  assert.match(anahtar, /type SubeIslemYeri = "ladmin" \| "konsol"/, "iç değer");
  const host = readFileSync(join(root, "src/lib/yonetim-host.ts"), "utf8");
  assert.match(host, /ladmin: `\$\{app\}\/panel`/, "konsolun panel bağlantısının anahtarı");
  assert.match(readFileSync(join(root, "src/server/ai/assistant/prompt.ts"), "utf8"), /\(ladmin\.laffogato\.net\)/, "adres");
});

test("asistanın bilgi tabanı (docs/*.md'den üretilen) 'lafmaliyet' ve 'ladmin' demez", () => {
  const veri = readFileSync(join(root, "src/lib/assistant/knowledge-data.ts"), "utf8").replace(DEGER, "");
  const bulunan = [...veri.matchAll(/.{0,40}(?:ladmin|lafmaliyet).{0,40}/gi)].map((m) => m[0]);
  assert.deepEqual(bulunan, []);
  assert.ok(relative(root, join(root, "src/lib/assistant/knowledge-data.ts")).length > 0);
});
