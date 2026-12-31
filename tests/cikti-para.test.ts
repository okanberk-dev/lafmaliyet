// Ekran dışı çıktıların para birimi kaydı (P6; plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1; docs/SUBE.md ›
// Tümü ve para birimi › Ekran dışı çıktılar). Kaynak taraması ve saf kurallar:
//
// (a) Kayıt eksiksiz: Claude bağlantısının ve panel asistanının her aracı, sesli asistanın her aracı, her işlem kartı, belge
//     döndüren her uç ve e-posta ya da cihaz bildirimi gönderen her dosya src/lib/cikti-para.ts'te. Yeni araç ya da uç
//     kayda girmeden eklenemez; kayıtta olmayan (silinmiş) araç da kalmaz.
// (b) Kapı bağlı: tutar taşıyan her aracın ve kartın kapısı kendi kaydının adıyla çağrılır (MCP scoped, asistanın
//     paraKapisi / deps.kapali, sesli asistanın kapısı, işlem kartlarının paraKapili sarmalı, dosya uçları).
// (c) Kapalı metin hiçbir tutar, "₺" ve "TL" yazmaz; kapı "Tümü"de ve Türk lirası şubesinde hiçbir şeyi kapatmaz.
//
// Veritabanındaki sınama: tests/para-cikti-db.test.ts. Çalıştırma: npx tsx --test tests/cikti-para.test.ts

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { PackageDownload } from "../src/app/panel/ayarlar/package-download";
import { OP_NAMES } from "../src/lib/assistant/op-specs";
import { ALL_BRANCHES, type BranchRow } from "../src/lib/branches";
import { CIKTI_HAZIR, CIKTI_PARA_SINIFI, type CiktiAdi, type CiktiParaKaydi, paraKapaliMetni, yabanciKapsamKapali } from "../src/lib/cikti-para";
import { SES_ARAC_ADLARI } from "../src/server/asistan-ses/matris";

const ROOT = process.cwd();
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
function walk(dir: string): string[] {
  if (!existsSync(join(ROOT, dir))) return [];
  return readdirSync(join(ROOT, dir)).flatMap((n) => {
    const p = `${dir}/${n}`;
    return statSync(join(ROOT, p)).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

const KAYIT = CIKTI_PARA_SINIFI as Readonly<Record<string, CiktiParaKaydi>>;
const anahtarlar = (onek: string) =>
  Object.keys(KAYIT)
    .filter((k) => k.startsWith(onek))
    .map((k) => k.slice(onek.length))
    .sort();

/** Araç tanımlarının adları (`name: "ay_ozeti",`): Claude bağlantısı, panel asistanı, sesli asistan */
const ARAC_DOSYALARI = [
  "src/server/mcp/tools.ts",
  "src/server/ai/assistant/read-tools.ts",
  "src/server/ai/assistant/stok-tools.ts",
  "src/server/ai/assistant/isletme-tools.ts",
  "src/server/ai/assistant/tool-defs.ts",
  "src/server/ai/assistant/op-tools.ts",
  "src/server/asistan-ses/ek-araclar.ts",
];
const aracAdlari = () => [...new Set(ARAC_DOSYALARI.flatMap((f) => [...read(f).matchAll(/^\s+name: "([a-z_]+)",$/gm)].map((m) => m[1])))].sort();

test("(a) kayıt eksiksiz: her araç (Claude bağlantısı, panel asistanı, sesli asistan) kayıtta; kayıtta olmayan araç yok", () => {
  const adlar = aracAdlari();
  assert.ok(adlar.length >= 30, `${adlar.length} araç`);
  for (const ad of SES_ARAC_ADLARI) assert.ok(adlar.includes(ad), `sesli asistanın aracı tanımlarda yok: ${ad}`);
  assert.deepEqual(anahtarlar("arac:"), adlar, "araçlar ile kayıttaki `arac:` anahtarları aynı olmalı (yeni aracı src/lib/cikti-para.ts'e ekleyin)");
});

test("(a) kayıt eksiksiz: her işlem kartı kayıtta", () => {
  assert.deepEqual(anahtarlar("islem:"), [...OP_NAMES].sort());
});

test("(a) kayıt eksiksiz: belge döndüren her uç kayıtta", () => {
  const uclar = walk("src/app/api")
    .filter((f) => f.endsWith("/route.ts") && /application\/pdf|spreadsheetml|Content-Disposition/.test(read(f)))
    .map((f) => f.replace(/^src\/app/, "").replace(/\/route\.ts$/, ""))
    .sort();
  assert.ok(uclar.includes("/api/export") && uclar.includes("/api/muhasebe/paket"), uclar.join(", "));
  assert.deepEqual(anahtarlar("dosya:"), uclar);
});

/** E-posta gönderen ana dosyalar ve kayıtları; öteki gönderenler `bildirim:<dosya>` */
const EPOSTA_DOSYASI: Record<string, CiktiAdi> = {
  "src/server/notify/digest.ts": "eposta:sabah-ozeti",
  "src/server/weekly/send.ts": "eposta:haftalik-ozet",
  "src/server/cash/report-email.ts": "eposta:kasa-raporu",
  "src/server/asilpos/gun-sonu.ts": "eposta:gun-sonu",
};
/** Gönderimin kendisi (Resend, web push): çıktı üretmez */
const GONDERIM_ARACI = ["src/server/notify/resend.ts", "src/server/notify/resend-http.ts", "src/server/push/send.ts", "src/server/notify/dile-gore.ts"];

test("(a) kayıt eksiksiz: e-posta ya da cihaz bildirimi gönderen her dosya kayıtta", () => {
  const gonderenler = walk("src")
    .filter((f) => !GONDERIM_ARACI.includes(f) && /\b(sendEmail|sendPush|dileGoreGonder)\(/.test(read(f)))
    .sort();
  assert.ok(gonderenler.length >= 15, `${gonderenler.length} gönderen`);
  const bildirim = gonderenler.filter((f) => !EPOSTA_DOSYASI[f]);
  assert.deepEqual(anahtarlar("bildirim:"), bildirim, "yeni gönderen dosyayı src/lib/cikti-para.ts'e `bildirim:<dosya>` olarak ekleyin");
  for (const [f, k] of Object.entries(EPOSTA_DOSYASI)) {
    assert.ok(gonderenler.includes(f), `${f}: artık göndermiyor`);
    assert.ok(KAYIT[k], k);
  }
  // Kayıttaki e-postalar: dört ana e-posta ve deneme e-postası
  assert.deepEqual(anahtarlar("eposta:"), ["deneme", "gun-sonu", "haftalik-ozet", "kasa-raporu", "sabah-ozeti"]);
});

test("(b) kapı bağlı: tutar taşıyan her araç ve kart kendi kaydının adıyla kapıdan geçer", () => {
  const kaynak = ARAC_DOSYALARI.map(read).join("\n");
  const ses = new Set(read("src/server/asistan-ses/ek-araclar.ts").match(/^\s+name: "([a-z_]+)",$/gm)?.map((m) => /"([a-z_]+)"/.exec(m)![1]) ?? []);
  for (const ad of anahtarlar("arac:")) {
    const k = KAYIT[`arac:${ad}`];
    if (k.sinif === "parasiz" || ses.has(ad)) continue;
    assert.ok(kaynak.includes(`"arac:${ad}"`), `arac:${ad}: tutar taşıyan aracın kapısı kendi kaydıyla çağrılmıyor`);
  }
  // Sesli asistanın her aracı uçtaki ortak kapıdan geçer (araç adından kayıt; tip her adın kayıtta olduğunu denetler)
  assert.match(read("src/server/asistan-ses/kapi.ts"), /yabanciKapsamKapali\(sesCiktisi\(arac\), hedef, subeler\)/);
  assert.match(read("src/server/asistan-ses/kapi.ts"), /`arac:\$\{arac\}` satisfies CiktiAdi/);
  // İşlem kartları: bütün önizlemeler para kapısından geçer; şubeyi adıyla soran kart çözücüsünde
  const onizleme = read("src/server/assistant-ops/preview.ts");
  assert.match(onizleme, /paraKartiKapisi\(`islem:\$\{name\}`, ctx\.scope, ctx\.branches\)/);
  assert.match(onizleme, /export const PREVIEWS = Object\.fromEntries\(\(Object\.keys\(ONIZLEMELER\) as OpName\[\]\)\.map\(\(n\) => \[n, paraKapili\(/);
  for (const m of onizleme.matchAll(/(physicalBranch|expenseBranch)\(input\.sube, ctx\.scope, ctx\.branches(, "[^"]+")?\)/g)) assert.ok(m[2], `${m[0]}: kartın kaydı verilmiyor`);
  // PN10: hazır kartın şubesi seçimin para biriminde (çözücüde iki yerde), adıyla seçilen hatırlatıcının şubesi de kapıdan
  const cozucu = read("src/server/assistant-ops/resolve.ts");
  assert.equal(cozucu.match(/subeKapisi\(cikti, (hit|chosen), scope, branches\);/g)?.length, 2);
  assert.match(onizleme, /paraKartiKapisi\("islem:hatirlatici_odendi", r\.branchId, ctx\.branches\);/);
  // Claude bağlantısının araçları: scoped kaydı alır
  const cagrilar = [...read("src/server/mcp/tools.ts").matchAll(/(?<!function )\bscoped\(([^,()]+), ([^,]+),/g)];
  assert.ok(cagrilar.length >= 6, `${cagrilar.length} scoped çağrısı`);
  for (const m of cagrilar) assert.match(m[2], /^"arac:[a-z_]+"$/, `${m[0]}: kayıt yok`);
  // Dosya uçları
  assert.match(read("src/app/api/export/route.ts"), /yabanciKapsamKapali\("dosya:\/api\/export", scope, branches, dil\)/);
  assert.match(read("src/app/api/muhasebe/paket/route.ts"), /yabanciKapsamKapali\("dosya:\/api\/muhasebe\/paket", scope, branches, dil\)/);
  assert.match(read("src/server/muhasebe/paket.ts"), /yabanciKapsamKapali\("dosya:\/api\/muhasebe\/paket", scope, branches\)/);
  // Sesli asistanın kendi araçları: aracın çözdüğü şube ikinci kez sorulur (kapının adayları çözücüden ayrışsa da)
  assert.match(read("src/server/asistan-ses/ek-okuyucular.ts"), /const hedef = kiskac\(picked\.scope\);[\s\S]*yabanciKapsamKapali\(sesCiktisi\(arac\), hedef, branches\)/);
  assert.match(read("src/server/asistan-ses/ek-araclar.ts"), /d\.kapsamla\(\(args as \{ sube\?: string \}\)\.sube, \(\) => t\.run\(args, ctx\), t\.name\)/);
  // Sabah özeti: Türk lirası grupları ana para birimindeki kasalarla, yabancı kasanın alıcısı o şubenin ayrı e-postasını
  // alır (PN09; tests/ozet-yabanci-para.test.ts)
  const digest = read("src/server/notify/digest.ts");
  assert.match(digest, /const tills = toplamaSubeleri\(branchRows\);\n\s+const foreignTills = yabanciKasalar\(branchRows\);/);
  assert.match(digest, /yabanciOzetGruplari\(recipientRows, foreignTills\)\.map\(async \(g\) => \(\{ \.\.\.\(await foreignDigestContent\(today, g\.sube, fresh, itemBranch\)\)/);
  assert.match(read("src/server/actions/reminders.ts"), /yabanciKapsamKapali\("eposta:sabah-ozeti", scope, branches\)/);
});

const B = (id: string, o: Partial<BranchRow> = {}): BranchRow => ({ id, name: id[0].toUpperCase() + id.slice(1), kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 1, ...o });
const SUBELER: BranchRow[] = [B("tuzla"), B("marina", { sortOrder: 2 }), B("online", { kind: "online", posSource: "yok", sortOrder: 3 }), B("nairobi", { name: "Nairobi", sortOrder: 4, country: "KE", currency: "KES" })];

test("(c) kapalı metin: hiçbir tutar, '₺' ve 'TL' yok; şubenin adı ve para birimi var", () => {
  for (const k of Object.keys(KAYIT) as CiktiAdi[]) {
    const m = paraKapaliMetni(k, { name: "Nairobi", currency: "KES" });
    assert.doesNotMatch(m, /\d|₺|\bTL\b/, `${k}: ${m}`);
    assert.match(m, /^Nairobi başka para birimiyle \(KES\) çalışıyor; .+ henüz bu para biriminde (verilmiyor|hazırlanamıyor)\.$/, m);
  }
  assert.equal(paraKapaliMetni("arac:ay_ozeti", { name: "Nairobi", currency: "KES" }), "Nairobi başka para birimiyle (KES) çalışıyor; ay özeti henüz bu para biriminde verilmiyor.");
});

test("(c) kapı: Tümü, Türk lirası şubesi, online kanal ve bilinmeyen kimlik açık; yabancı şubede yalnız para dışı çıktı açık", () => {
  for (const k of Object.keys(KAYIT) as CiktiAdi[]) {
    for (const kapsam of [ALL_BRANCHES, "tuzla", "marina", "online", "bilinmeyen", null, undefined]) assert.equal(yabanciKapsamKapali(k, kapsam, SUBELER), null, `${k} / ${kapsam}`);
    const kapali = yabanciKapsamKapali(k, "nairobi", SUBELER);
    assert.equal(kapali === null, KAYIT[k].sinif !== "para", k);
  }
  // Yabancı para biriminde verilen çıktılar (P8a): kasa raporu e-postası ve deneme e-postası; P8b-3: gün sonu e-postaları,
  // asistanın gün sonu, Bugün özeti ve bekleyen işleri; PN08: hazır ekranların okuma araçları (ay özeti, kasa raporları,
  // günlük satışlar, AsilPOS durumu; sesli asistanın gelir-gider, kaçak, zayi ve hatırlatıcıları); PN09: sabah ve
  // haftalık özet (yabancı kasanın ayrı e-postası); PN10: hazır ekranlara yazan kasadan çıkan ve harcama kartları ile
  // dışa aktarım dosyası; PN11: yabancı şubenin aylık muhasebe dosyası şubenin para biriminde (Türk lirası şubesini uç
  // reddeder). Para dışı araçlar (vardiya, arama, tahmini stok) açık
  assert.deepEqual(CIKTI_HAZIR, [
    "eposta:sabah-ozeti",
    "eposta:haftalik-ozet",
    "eposta:kasa-raporu",
    "eposta:gun-sonu",
    "arac:ay_ozeti",
    "arac:kasa_raporlari",
    "arac:zayi_ikram",
    "arac:gun_sonu",
    "arac:gunluk_satislar",
    "arac:asilpos_durumu",
    "arac:bugun_ozeti",
    "arac:bekleyen_isler",
    // 0.169.0: Kasa ekranının satırları şubenin para biriminde
    "arac:kasadan_cikanlar",
    "arac:gunluk_ciro_kiyas",
    "arac:bugunun_icgoruleri",
    "arac:gelir_gider",
    "arac:kacak_kayip",
    "arac:zayi",
    "arac:hatirlaticilar",
    "islem:kasadan_cikan_ekle",
    "islem:harcama_ekle",
    "dosya:/api/export",
    "dosya:/api/export/rapor",
    "dosya:/api/muhasebe/yabanci-aylik",
    "dosya:/api/magaza/etiket",
    "bildirim:src/server/actions/cash-report.ts",
  ]);
  for (const k of ["arac:vardiya", "arac:ara", "arac:stok_tahmini", "islem:vardiya_hucre_yaz", "arac:panel_rehberi"] as CiktiAdi[]) assert.equal(KAYIT[k].sinif, "parasiz", k);
  // PN10'da da kapalı kalanlar: muhasebe paketi (Türkiye muhasebesi), Ödemeler'e yazan hatırlatıcı kartları (ekranı
  // kapalı), Türkiye kataloğundan maliyet yazan zayi ve mal girişi kartları
  for (const k of [
    "dosya:/api/muhasebe/paket",
    "arac:urun_karliligi",
    "arac:receteler",
    "arac:neden_dustu",
    "islem:hatirlatici_ekle",
    "islem:hatirlatici_odendi",
    "islem:zayi_ikram_ekle",
    "islem:mal_girisi_ekle",
  ] as CiktiAdi[])
    assert.equal(KAYIT[k].sinif, "para", k);
});

test("(b) indirme bağlantıları: tutar taşıyan dosyaya bağlanan her ekran kapıyı sorar ve kapalıysa bağlantı yerine metin çizer", () => {
  // `download` öznitelikli bağlantıda tarayıcı ucun 409'unu ve açıklamasını göstermez (başarısız indirme başlar): kapı ekranda
  const ekranlar = [...walk("src/app"), ...walk("src/components")].filter((f) => !f.startsWith("src/app/api/"));
  for (const yol of anahtarlar("dosya:")) {
    if (KAYIT[`dosya:${yol}`].sinif !== "para") continue;
    const baglayan = ekranlar.filter((f) => new RegExp(`["\`]${yol.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}[?"\`]`).test(read(f)));
    assert.ok(baglayan.length, `${yol}: bağlanan ekran bulunamadı (tarama bozuldu)`);
    for (const f of baglayan) assert.match(read(f), /<KapaliDosya /, `${f}: ${yol} bağlantısı kapalı metni çizmiyor`);
    assert.ok(
      ekranlar.some((f) => read(f).includes(`yabanciKapsamKapali("dosya:${yol}"`)),
      `${yol}: bağlantıyı çizen ekran kapıyı sormuyor`,
    );
  }
});

test("(b) muhasebe paketi: şubenin paketi kapalıyken bağlantısı yerine metin, bütün şubelerin paketi açık; kapalı değilken bugünkü bağlantılar", () => {
  const months = [{ month: "2026-11", title: "Kasım 2026" }];
  const metin = yabanciKapsamKapali("dosya:/api/muhasebe/paket", "nairobi", SUBELER)!;
  const kapali = renderToStaticMarkup(createElement(PackageDownload, { months, branch: { id: "nairobi", name: "Nairobi" }, kapali: metin }));
  assert.ok(kapali.includes(metin.replace(/'/g, "&#x27;")), kapali);
  assert.doesNotMatch(kapali, /sube=nairobi/);
  assert.match(kapali, /href="\/api\/muhasebe\/paket\?ay=2026-11" download=""/);
  const acik = renderToStaticMarkup(createElement(PackageDownload, { months, branch: { id: "tuzla", name: "Tuzla" } }));
  assert.match(acik, /href="\/api\/muhasebe\/paket\?ay=2026-11&amp;sube=tuzla" download=""/);
  assert.doesNotMatch(acik, /role="note"/);
});
