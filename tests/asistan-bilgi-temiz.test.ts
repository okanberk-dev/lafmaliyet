// Asistan bilgi tabanının temizliği (denetim A12, 4 Aralık 2026): docs/*.md'den kod alıntısı, dosya yolu ve uç adresi
// düşünce çevresindeki noktalama kalıntısı ("( )", "(,; ,)", ",,", "ile değişir;,;") metne sızmamalı. Üreticinin
// (src/lib/assistant/knowledge-build.ts › tidyDropped) davranışı ve üretilmiş KNOWLEDGE metninin kendisi sınanır.
// Bilginin docs/ ile güncel olduğunu tests/panel-asistani.test.ts "bilgi tabanı" testi ve CI'ın "Asistan bilgisi güncel mi" adımı denetler.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { compileKnowledge, EXCLUDED_DOCS, plainDoc, sectionsOf, tidyDropped } from "../src/lib/assistant/knowledge-build";
import { KNOWLEDGE } from "../src/lib/assistant/knowledge-data";

/** Kalıntı kalıpları: boş/yalnız ayırıcılı ayraç, çift/yalnız virgül ve noktalı virgül, ayraç kenarında ayırıcı, kaçak işaret */
const KALINTI: readonly [string, RegExp][] = [
  ['"(," ya da "(;" (ayraç ayırıcıyla açılır)', /\(\s*[,;:·]/],
  ['"( )" ya da "()"', /\(\s*\)/],
  ['",)" ya da " ,)" (ayraç ayırıcıyla kapanır)', /[,;:·]\s*\)/],
  ['",," ya da ", ,"', /,\s*,/],
  ['";," ya da ",;" ya da ";;"', /;\s*[,;]|,\s*;/],
  ['" ," ya da " ;" (ayırıcıdan önce boşluk)', /\s[,;]/],
  ['"( x" ya da "x )" (ayraç içi boşluk)', /\(\s|\s\)/],
  ["düşen parçanın geçici işareti", //],
  ["geride kalan dosya adı ya da yolu (.md, .ts, .sql)", /\.(?:md|tsx?|mjs|sql)\b/],
  ["uç adresi (/api/…)", /\/api\//],
  ["yalnız eki kalan ad (\" 'ın\")", /(?:^|\s)['’]\p{Ll}{1,4}(?=[\s.,;:)]|$)/u],
  ['"›" ayraç ya da cümle sonunda yalnız', /›\s*(?:[,;)]|$)/],
];

test("üretilmiş bilgi tabanı (KNOWLEDGE): kod kalıntısı noktalama kalıbı yok", () => {
  assert.ok(KNOWLEDGE.length > 500);
  const bulgu: string[] = [];
  for (const s of KNOWLEDGE) {
    for (const alan of [s.docTitle, s.title, ...s.text.split("\n")]) {
      for (const [ad, re] of KALINTI) if (re.test(alan)) bulgu.push(`${s.doc} › ${s.title}: ${ad}: …${alan.slice(Math.max(0, (re.exec(alan)?.index ?? 0) - 40), (re.exec(alan)?.index ?? 0) + 40)}…`);
    }
  }
  assert.deepEqual(bulgu.slice(0, 10), [], `${bulgu.length} kalıntı: npm run asistan:bilgi ile yeniden üretin, üretici düzeltilmeli`);
});

// Kod adı düşünce başı ya da nesnesi giden cümle (11 Aralık 2026, P7 incelemesi): "Tek noktalar: ve yazan yollarda.",
// "kaynakta işareti kalmadı.". Şube belgesinde (SUBE.md) hiç kalmamalı; teknik ayrıntı "(teknik)" başlıklı bölüme gider ya da
// cümle kod adı olmadan da okunur yazılır. Öteki belgelerde bu kalıbın eski örnekleri var, onlar bu sınamanın dışında
const YARIM_CUMLE: readonly [string, RegExp][] = [
  ['iki noktadan sonra bağlaçla başlayan liste ("Tek noktalar: ve …")', /:\s+(?:ve|ya da|veya|ile)\s/u],
  ['nesnesi düşen işaret ("kaynakta işareti kalmadı")', /\bkaynakta işareti\b/u],
];

test("üretilmiş bilgi tabanı: şube belgesinde kod adı düşünce yarım kalan cümle yok (ad eşlemesi bölümü dahil)", () => {
  const sube = KNOWLEDGE.filter((s) => s.doc === "SUBE.md");
  assert.ok(sube.some((s) => s.title.includes("Ad eşlemesi ve yabancı şube")), "P7 bölümü bilgide");
  assert.ok(!sube.some((s) => /\(teknik\)/.test(s.title)), "teknik bölüm bilgiye girmez");
  const bulgu: string[] = [];
  for (const s of sube) {
    for (const [ad, re] of YARIM_CUMLE) {
      const m = re.exec(s.text);
      if (m) bulgu.push(`${s.title}: ${ad}: …${s.text.slice(Math.max(0, m.index - 40), m.index + 40)}…`);
    }
  }
  assert.deepEqual(bulgu, [], "belgede cümleyi kod adı olmadan da okunur yazın, sonra npm run asistan:bilgi");
});

// Asistandan hariç belgeye bağlantının metni (KP-56 incelemesi, 14 Aralık 2026): üretici belge adını ve "› bölüm adı"nı ilk
// virgülde keserek düşürür; "[MAGAZA-STOK.md › Kim ne görür, ne yapar](…)" bilgide "…, ne yapar · yönetici" ve "(ne yapar'da)"
// kalıntısı bırakıyordu. Bağlantı metni virgülsüz yazılır ("[MAGAZA-STOK.md §14](…)")
test("docs/*.md: asistandan hariç belgeye bağlantının metninde \"›\"dan sonra virgül yok; bilgide kesik bölüm adı kalmadı", () => {
  const dir = join(process.cwd(), "docs");
  const haric = new Set<string>(EXCLUDED_DOCS);
  const bulgu: string[] = [];
  for (const ad of readdirSync(dir).filter((f) => f.endsWith(".md") && !haric.has(f))) {
    const md = readFileSync(join(dir, ad), "utf8");
    for (const m of md.matchAll(/\[([^\]]*?([\w.-]+\.md)\s*›[^\]]*)\]\(/g)) if (haric.has(m[2]) && /›[^\]]*[,;:]/.test(m[1])) bulgu.push(`${ad}: [${m[1]}]`);
  }
  assert.deepEqual(bulgu, [], "bağlantı metnini virgülsüz yazın (ör. [MAGAZA-STOK.md §14](…)), sonra npm run asistan:bilgi");
  // Bilinen üç kalıntı bilgide yok (docs/ROLLER.md, docs/BUGUN.md, docs/SUBE.md)
  const metin = KNOWLEDGE.map((s) => s.text).join("\n");
  for (const k of [", ne yapar ·", "; ne yapar)", "(ne yapar'da)"]) assert.ok(!metin.includes(k), `bilgide kesik bölüm adı: ${k}`);
  // Üretici bu biçimi temiz düşürür
  assert.equal(
    plainDoc("Stoğu açık mağazada alt menü Sayım'la başlar (rol başına hücreler: [MAGAZA-STOK.md §14](MAGAZA-STOK.md#14-kim-ne-görür-ne-yapar-kp-56)). Bugün'ün kapalı ekrana giden satırları da yok."),
    "Stoğu açık mağazada alt menü Sayım'la başlar. Bugün'ün kapalı ekrana giden satırları da yok.",
  );
});

test("üretilmiş bilgi tabanı: bölüm başlığı ve metni boş değil, satır başında yalnız ayırıcı yok", () => {
  for (const s of KNOWLEDGE) {
    assert.ok(s.title.trim().length > 0 && s.docTitle.trim().length > 0, s.doc);
    assert.ok(s.text.trim().length >= 40, `${s.doc} › ${s.title}`);
    for (const satir of s.text.split("\n")) assert.doesNotMatch(satir, /^(?:-\s)?[·,;:]/, `${s.doc} › ${s.title}: ${satir.slice(0, 60)}`);
  }
});

test("plainDoc: kod alıntısı düşünce boş ayraç ve ayırıcı kalıntısı kalmaz (SUBE.md Açılış saatleri örneği)", () => {
  const md = [
    "Kart her açılışta sitenin `GET /api/panel/hours` ucundan okur, Kaydet `POST /api/panel/hours`'a yazar (imza ve anahtar",
    "karaoke/menü bağlantısınınki, `KARAOKE_SYNC_SECRET`; `src/server/site-hours.ts`, sözleşme `src/lib/site-hours.ts`,",
    "sitedeki belge `docs/PANEL-HOURS.md`). Site ve uygulama bu saati kullanır.",
  ].join("\n");
  assert.equal(plainDoc(md), "Kart her açılışta sitenin ucundan okur, Kaydet yazar (imza ve anahtar karaoke/menü bağlantısınınki). Site ve uygulama bu saati kullanır.");
});

test("plainDoc: yalnız koddan oluşan ayraç ve listeler tamamen düşer", () => {
  assert.equal(plainDoc("Var olan uçların (`/api/a`, `/api/b`, `/api/c`) yolu değişmedi."), "Var olan uçların yolu değişmedi.");
  assert.equal(plainDoc("Sunucu eylemleri reddeder (`roleOf`, `active` ve `isRetiredRole`)."), "Sunucu eylemleri reddeder.");
  assert.equal(plainDoc("Kural tek yerde: (`a.ts`, `b.ts`); okuma kuralı sonra gelir."), "Kural tek yerde; okuma kuralı sonra gelir.");
});

test("plainDoc: ayraç satır sonunda bölünse de (paragraf birleşince) temizlenir", () => {
  assert.equal(plainDoc("Bu bölüm tam sözleşmedir. Var olan uçların (`/api/asilpos/kurulum`,\n`/api/asilpos/gun`) yolu değişmedi."), "Bu bölüm tam sözleşmedir. Var olan uçların yolu değişmedi.");
});

test("plainDoc: ayraçta kod ve düz metin birlikteyse yalnız kod düşer, metin kalır", () => {
  assert.equal(plainDoc("Ücret ayarı (`kuralOf`; maaş ve yemek kartı ayrı ele alınır) yönetici içindir."), "Ücret ayarı (maaş ve yemek kartı ayrı ele alınır) yönetici içindir.");
  assert.equal(plainDoc("Satır yalnız yönetici ekranındadır (`x.ts`: Ayarlar'ı açabilen roller)."), "Satır yalnız yönetici ekranındadır (Ayarlar'ı açabilen roller).");
});

test("plainDoc: yalnız etiket kalan parçalar (\"sözleşme\", \"sitedeki belge\") düşer; kodun ekleri de", () => {
  assert.equal(plainDoc("Panel kopya tutmaz (kod `a.ts`, sözleşme `b.ts`, sitedeki belge `c.md`). Anahtar `ICGORU_ESIK`'tedir; sıra düzenlidir."), "Panel kopya tutmaz. Anahtar; sıra düzenlidir.");
});

test("plainDoc: düşenle başlayıp onu anlatan ayraç (özneyi kaybeden) düşer; düz sözcük kodu kalır", () => {
  assert.equal(plainDoc("Rapor otomatikse (`isAuto` false iken boş Z no eksik sayılmaz) sayılan gelir."), "Rapor otomatikse sayılan gelir.");
  assert.equal(plainDoc("Alan `status` olur ve `kapali` yazılır."), "Alan status olur ve kapali yazılır.");
});

test("plainDoc: belge göndermesi okunur adla, başka dosya ve uç adresi düşer", () => {
  const basliklar = new Map([["KASA-RAPORU.md", "Gün sonu kasa raporu"]]);
  assert.equal(plainDoc("Ayrıntı KASA-RAPORU.md › Yönetici bölümünde.", basliklar), 'Ayrıntı "Gün sonu kasa raporu" belgesi › Yönetici bölümünde.');
  assert.equal(plainDoc("Ayrıntı KASA-RAPORU.md bölümünde; kural planlar/ux-sade.md §10 ve docs/arsiv/MODPOS-API.md › Kurulum.", basliklar), 'Ayrıntı "Gün sonu kasa raporu" belgesi bölümünde.');
  assert.equal(plainDoc("Gün sonu çağrısı POST /api/pos/gun ile gelir."), "Gün sonu çağrısı gelir.");
});

test("plainDoc: başlık yalnız koddan oluşsa da kalır; gövdede özü düşen satır (alan listesi) düşer", () => {
  assert.equal(plainDoc("Gün sonu: POST /api/pos/gun", undefined, true), "Gün sonu");
  assert.match(plainDoc("## Gün sonu: POST /api/pos/gun"), /^Gün sonu:?$/);
  assert.equal(plainDoc("- `a.x`, `b.y`, `c.z`, `d.w`\n- Bu satır kalır ve okunur."), "- Bu satır kalır ve okunur.");
});

test("tidyDropped: işaret yoksa metne dokunmaz; art arda düşenler tek olur", () => {
  const D = "";
  assert.equal(tidyDropped("Düz bir cümle (ayraçlı, virgüllü; noktalı)."), "Düz bir cümle (ayraçlı, virgüllü; noktalı).");
  assert.equal(tidyDropped(`Değer ${D}, ${D} ve ${D} alanlarında tutulur ve burada okunur.`), "Değer alanlarında tutulur ve burada okunur.");
});

test("compileKnowledge: belgelerin birbirine göndermeleri belge başlığıyla okunur", () => {
  const out = compileKnowledge([
    { name: "A.md", text: "# Alfa belgesi\n\n## Bölüm\n\nBu bölümde yeterince uzun bir açıklama var; ayrıntı B.md › Giriş bölümünde, kural src/x.ts içinde ve ayrıca bilinmeyen Z.md dosyasında.\n" },
    { name: "B.md", text: "# Beta belgesi\n\n## Giriş\n\nBu da yeterince uzun bir açıklama metni içeren başka bir bölümdür, hepsi bu kadar.\n" },
  ]);
  assert.equal(out.length >= 2, true);
  const alfa = out.find((s) => s.doc === "A.md");
  assert.ok(alfa?.text.includes('"Beta belgesi" belgesi › Giriş'), alfa?.text);
  assert.doesNotMatch(alfa?.text ?? "", /\.md|\.ts|/);
});

test("plainDoc: nesnesi düşen edat da düşer (\"ortamda X ile değişir\" → \"ortamda ile değişir\" yanlış okunur)", () => {
  assert.equal(plainDoc("Şubeyi yalnız asıl yönetici açar (ortamda `ASIL_YONETICI_EPOSTA` ile değişir)."), "Şubeyi yalnız asıl yönetici açar (ortamda değişir).");
  assert.equal(plainDoc("Değişimde önce eski değer `ONCEKI_ANAHTAR` olarak eklenir, sonra yenisi yazılır."), "Değişimde önce eski değer eklenir, sonra yenisi yazılır.");
});

test("plainDoc: öznesi düşen yan cümle düşer (önceki özneye bağlanıp yanlış okunmasın); durum ekli düşen özne değildir", () => {
  assert.equal(plainDoc("Gün Tahmini stoğa girer; `asilpos_days` yazılmaz (gün yeniden okunur). Sonra biter."), "Gün Tahmini stoğa girer. Sonra biter.");
  assert.equal(plainDoc("Kayıt aynı işlemde yazılır. `pos_day` günün son hâlidir; öncekiler burada kalır."), "Kayıt aynı işlemde yazılır. Öncekiler burada kalır.");
  assert.equal(plainDoc("Ham yanıt saklanmaz; `ai_log`'a yalnız maliyet satırı yazılır (zaman, kişi, tutar)."), "Ham yanıt saklanmaz; yalnız maliyet satırı yazılır (zaman, kişi, tutar).");
  // İki nokta ardında alan listesi: açıklama kendi başına okunur
  assert.equal(plainDoc("- Okuma: `parasut_sync` sabah işinde çalışır ve sonucu günlüğe yazar."), "- Okuma: sabah işinde çalışır ve sonucu günlüğe yazar.");
});

test("plainDoc: düşenin ardında olumsuz yüklem varsa yan cümle düşer (olumsuzluk genişlemesin); sıralamanın sonundaki kalır", () => {
  assert.equal(plainDoc("Yalnız banka kısmı karşılaştırılır, Z no'su `okc_z_no`'ya yazılmaz. Sonra biter."), "Yalnız banka kısmı karşılaştırılır. Sonra biter.");
  assert.equal(plainDoc("Kural 9: `saveTool` kaydetmez, kişi Kaydet'e kendisi basar."), "Kural 9: kişi Kaydet'e kendisi basar.");
  assert.equal(plainDoc("Personelde çerez `sube_secimi` yok sayılır, seçici çizilmez."), "Personelde çerez yok sayılır, seçici çizilmez.");
});

test("plainDoc: düşenin kısa açıklama ayracı onunla gider, madde başında okunur ad olarak kalır; bilgi taşıyan ayraç kalır", () => {
  assert.equal(plainDoc("Uçlar: `POST /api/pos/gun` (gün sonu), `GET /api/x` (ürün maliyetleri)."), "");
  assert.equal(plainDoc("- `zam_etkisi` (Hammadde zamlarının etkisi) · Yönetici · ayda kâr kaybı"), "- Hammadde zamlarının etkisi · Yönetici · ayda kâr kaybı");
  assert.equal(plainDoc("Günlük sınır veritabanından sayılır (`asistan_oturumlari`, İstanbul günü); sayma kilitlidir."), "Günlük sınır veritabanından sayılır (İstanbul günü); sayma kilitlidir.");
  assert.equal(plainDoc("Tam yedeğe girer (`BACKUP_SKIP` dışarıda bıraktıkları yalnız şifreli değerler; bu kayıt gizli değildir)."), "Tam yedeğe girer (bu kayıt gizli değildir).");
});

test("plainDoc: satır sonunda bölünen kod ve bağlantı birleşir (ortam değişkeni ve bağlantı adresi sızmaz); kullanıcı iletisi kalır", () => {
  assert.equal(plainDoc("Kasa yanıtı `{ ok: true,\n  LAFMALIYET_SYNC_SECRET }` taşır ve biter."), "Kasa yanıtı taşır ve biter.");
  assert.equal(plainDoc("Ayrıntı [KASA-RAPORU.md ›\n Yönetici](KASA-RAPORU.md#yönetici) bölümünde.", new Map([["KASA-RAPORU.md", "Gün sonu kasa raporu"]])), 'Ayrıntı "Gün sonu kasa raporu" belgesi › Yönetici bölümünde.');
  assert.equal(plainDoc("E-postada `Geçen hafta kasa cirosu 68.900 ₺ · önceki 4 haftaya göre %12 az` satırı çıkar."), "E-postada Geçen hafta kasa cirosu 68.900 ₺ · önceki 4 haftaya göre %12 az satırı çıkar.");
});

test("compileKnowledge: gönderme belgenin kısa adıyla; yalnız numarası kalan başlık okunur; başlıktaki işlev adı düşer", () => {
  const out = compileKnowledge([
    { name: "A.md", text: "# Alfa\n\n## 1. `POST /api/a/giris`\n\nBu adımda kasa yeterince uzun bir açıklamayla girer, ayrıntı B.md › Giriş bölümünde.\n\n## Personel: `GET /api/p` ve `workedStaffRefs` (LM-4b, 24 Kasım 2026)\n\nBu bölümde de yeterince uzun bir açıklama metni var, hepsi bu kadar.\n" },
    { name: "B.md", text: "# Beta belgesi (uzun alt başlık)\n\n## Giriş\n\nBu da yeterince uzun bir açıklama metni içeren başka bir bölümdür, hepsi bu kadar.\n" },
  ]);
  const alfa = out.filter((s) => s.doc === "A.md");
  assert.deepEqual(alfa.map((s) => s.title), ["1. adım", "Personel (LM-4b, 24 Kasım 2026)"]);
  assert.ok(alfa[0].text.includes('"Beta belgesi" belgesi › Giriş'), alfa[0].text);
});

// Ortam değişkeni adı ve geliştirme numaraları (5 Aralık 2026): belgenin düz cümlesinde (kod biçimi dışında) kalan
// "CSP_ENFORCE", "KARAOKE_SYNC_SECRET" gibi adlar ve "PR #188", "laffogato #196", "denetim 21 Kasım #5" gibi numaralar
// asistanın bilgisine girmez; asistan bunları yazılımcı olmayan kullanıcıya söylemesin. İzinli istisna yok.
const ORTAM_ADI = /(?<![\p{L}\d_])[A-Z][A-Z\d]*(?:_(?:[A-Z\d]+|…|\*))+(?![\p{L}\d_])/u;
const IS_NUMARASI = /\bPR\s*#?\d|\bPR-[\p{L}\d]|(?<![\p{L}\d&/#])#\d{1,3}(?!\d)|\bdenetim(?:i)?\s+(?:bulgusu\s+\d|[A-ZÇĞİÖŞÜ]{1,3}-\d)/u;

test("üretilmiş bilgi tabanı: ortam değişkeni adı ve PR / iş / denetim numarası yok", () => {
  const bulgu: string[] = [];
  for (const s of KNOWLEDGE) {
    for (const alan of [s.docTitle, s.title, s.text]) {
      for (const [ad, re] of [["ortam değişkeni adı", ORTAM_ADI], ["iş numarası", IS_NUMARASI]] as const) {
        const m = re.exec(alan);
        if (m) bulgu.push(`${s.doc} › ${s.title}: ${ad}: …${alan.slice(Math.max(0, m.index - 30), m.index + 30)}…`);
      }
    }
  }
  assert.deepEqual(bulgu.slice(0, 10), [], `${bulgu.length} bulgu: belgede kod biçimine alın ya da cümleyi ne işe yaradığıyla yazın, sonra npm run asistan:bilgi`);
});

test("plainDoc: düz metindeki ortam değişkeni adı düşer, cümle anlamını korur", () => {
  assert.equal(plainDoc("Politika CSP_ENFORCE=1 verilene dek yalnız raporlar."), "Politika verilene dek yalnız raporlar.");
  assert.equal(plainDoc("- Sitede bağlantı anahtarı (KARAOKE_SYNC_SECRET) tanımlı değil · Siteye ekleyin"), "- Sitede bağlantı anahtarı tanımlı değil · Siteye ekleyin");
  assert.equal(plainDoc("Kasa ASILPOS_… anahtarlarıyla imzalar, panel doğrular."), "Kasa anahtarlarıyla imzalar, panel doğrular.");
  // Büyük harfli tek sözcük ve kısaltma ad değildir
  assert.equal(plainDoc("KDV ve SGK oranları AsilPOS'tan gelmez."), "KDV ve SGK oranları AsilPOS'tan gelmez.");
});

test("plainDoc: PR, iş ve denetim numarası düşer; sipariş numarası ve panel çapası kalır", () => {
  assert.equal(plainDoc("İsteğe bağlı alanlar (devir, ürünler; AsilPOS PR #188) farklıysa reddedilir."), "İsteğe bağlı alanlar (devir, ürünler) farklıysa reddedilir.");
  assert.equal(plainDoc("Liste eski kasaya göredir (denetim 21 Kasım #5). Durum şubeyi yazar."), "Liste eski kasaya göredir. Durum şubeyi yazar.");
  assert.equal(plainDoc("Kayıt şubenindir (21 Kasım denetimi #19/#24): iki şube ayrıdır."), "Kayıt şubenindir: iki şube ayrıdır.");
  assert.equal(plainDoc("Ad sitenin kuralıyla (laffogato #196) 3 × 366 gün sonra silinir."), "Ad sitenin kuralıyla 3 × 366 gün sonra silinir.");
  assert.equal(plainDoc("Her kural (EX1 PR 9 ve 10) ay bazlı yürür; sürüm (TUT-1 PR-7, 3 Aralık 2026) şubenindir."), "Her kural ay bazlı yürür; sürüm (3 Aralık 2026) şubenindir.");
  assert.equal(plainDoc("Muhasebe paketi kendiliğinden gitmez (denetim E-52, E-53). Ay kapanınca hazırlanır."), "Muhasebe paketi kendiliğinden gitmez. Ay kapanınca hazırlanır.");
  assert.equal(plainDoc('Bildirim: "#10234 hazır" yazar; bağlantı `/panel/ayarlar#kasa` açar.'), 'Bildirim: "#10234 hazır" yazar; bağlantı /panel/ayarlar#kasa açar.');
});

// Parça sınırı (SECTION_CHUNKS) bütün belgeler için: daha uzun bölümün sonu bilgiye girmez. Uzun bölüm anlamlı ###
// alt başlıklara bölünür (içerik kısalmaz). Yeni belge kendiliğinden kapsanır; bilgiye hiç girmeyenler (EXCLUDED_DOCS)
// sayılmaz. Bölünmeyen belge yalnız aşağıdaki listede, adı ve nedeniyle durur.
const SINIR_ISTISNA: Record<string, string> = {
  // Kasa ile panelin teknik sözleşmesi (uçlar, alanlar, gün sonu akışı): bölümleri sözleşmenin birimidir, bölünmez
  // (karar: 5 Aralık 2026). Kullanıcıya dönük özeti KASA-RAPORU.md ve SUBE.md'de.
  "ASILPOS.md": "teknik sözleşme",
};

test("docs/*.md: hiçbir bölüm parça sınırını (SECTION_CHUNKS) aşmaz, belgenin tamamı bilgiye girer (istisnalar listede)", () => {
  const dir = join(process.cwd(), "docs");
  const skip = new Set<string>(EXCLUDED_DOCS);
  const names = readdirSync(dir).filter((f) => f.endsWith(".md") && !skip.has(f)).sort();
  for (const name of Object.keys(SINIR_ISTISNA)) assert.ok(names.includes(name), `istisna listesindeki ${name} yok; listeden çıkarın`);
  const texts = new Map(names.map((f) => [f, readFileSync(join(dir, f), "utf8")]));
  // Derlemedeki gibi belge göndermeleri başlıkla da okunur (compileKnowledge'ın kısa başlığı): iki biçimde de sınır aşılmaz
  const short = (t: string) => t.replace(/\s*\([^()]*\)$/, "").replace(/:\s.*$/, "").trim() || t;
  const titles = new Map(names.map((f) => [f, short(plainDoc((/^#\s+(.+)$/m.exec(texts.get(f) ?? "")?.[1] ?? f.replace(/\.md$/, "")).trim(), undefined, true))]));
  const fazla: string[] = [];
  for (const name of names) {
    if (name in SINIR_ISTISNA) continue;
    const md = texts.get(name) ?? "";
    for (const t of [undefined, titles]) {
      const sinirli = sectionsOf(name, md, t);
      const sinirsiz = sectionsOf(name, md, t, Number.POSITIVE_INFINITY);
      for (const s of sinirsiz) if (!sinirli.some((k) => k.title === s.title) && !fazla.includes(`${name} › ${s.title}`)) fazla.push(`${name} › ${s.title}`);
    }
  }
  assert.deepEqual(fazla, [], "uzun bölümü anlamlı ### alt başlıklara bölün (içerik kısalmaz)");
});
