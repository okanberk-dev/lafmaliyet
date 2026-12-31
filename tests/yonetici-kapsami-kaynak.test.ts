// Yöneticinin şube kapsamı, kaynak taramaları (docs/ROLLER.md › Şubelerle sınırlı yönetici; kapalı varsayılan K5):
// - T1: kayıt ile kod aynı: KAPSAMLI_EYLEMLER = sınıflı kapısı olan sunucu eylemleri, KAPSAMLI_YUZEYLER = sınıflı panel sayfaları;
// - T2, T3: yöneticiyi ya da şubesizi serbest okuyan deyim ve "Tümü" karşılaştırması işaretli ya da bekleyenler listesinde
//   (sayı yalnız azalır; yeni kod işaretsiz ekleyemez);
// - T4: DEFAULT_BRANCH_ID yeni dosyaya girmez; T5: getCurrentUser okuyan her dosyada rota kapısı ya da işaret;
// - T6: tam kütük okuması işaretli; T7: bayrağı kapatan yazım yalnız izinli yerde; T8: fırsatçı iş yapan sınıflı dosyada işaret;
// - T9: şubesi boş olabilen her sütunun sınıfı yazılı; T10: bütün şubelere uygulanan tabloya yazan eylem G reddini çağırır;
// - T11: oturum okuyan her rota işleyicisi isteğin tutucusunu kurar; eylemler attempt ya da tutucuyla ile (bekleyenler hariç).
// Çalıştırma: npx tsx --test tests/yonetici-kapsami-kaynak.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { KAPSAMLI_EYLEMLER, KAPSAMLI_YUZEYLER, SUBESIZ_SINIF } from "../src/lib/yonetici-kapsami";

import {
  BEKLEYEN_GENEL,
  BEKLEYEN_ISARETLER,
  BEKLEYEN_KISKAC,
  BEKLEYEN_SUBESIZ,
  BEKLEYEN_TUTUCU,
  BEKLEYEN_VARSAYILAN_SUBE,
} from "./helpers/yonetici-kapsami-bekleyen";
import {
  dosyalar,
  genelYazanDosyalar,
  ISARET,
  isaretsizSayim,
  KOKLER,
  sarilmamisRotalar,
  SERBEST_DEYIMLER,
  sinifliEylemler,
  sinifliSayfalar,
  subesizSutunlar,
  TUMU_DEYIMLERI,
  tutucusuzEylemler,
  varsayilanSubeDosyalari,
} from "./helpers/yonetici-kapsami-tarama";

const root = process.cwd();
const oku = (f: string) => readFileSync(f, "utf8");

/** Bekleyen sayım: her dosyanın bugünkü sayısı kayıttakinden büyük olamaz, kayıtsız dosyada sıfır */
function azalir(simdi: Record<string, number>, kayit: Readonly<Record<string, number>>, ne: string) {
  const fazla = Object.entries(simdi)
    .filter(([f, n]) => n > (kayit[f] ?? 0))
    .map(([f, n]) => `${f}: ${n} (bekleyen ${kayit[f] ?? 0})`);
  assert.deepEqual(fazla, [], `${ne}: işaretsiz yeni geçiş; satırın üstüne "// yönetici-kapsamı: <sınıf> <neden>" yazın ya da kuralı uygulayın`);
}

test("T1: kayıt ile kod aynı (sınıflı eylemler ve sayfalar)", () => {
  assert.deepEqual(sinifliEylemler(root), { ...KAPSAMLI_EYLEMLER });
  assert.deepEqual(sinifliSayfalar(root), { ...KAPSAMLI_YUZEYLER });
});

test("T2: yöneticiyi ya da şubesizi serbest okuyan deyimler işaretli ya da bekleyen", () => {
  azalir(isaretsizSayim(root, KOKLER, SERBEST_DEYIMLER), BEKLEYEN_ISARETLER, "T2");
});

test("T3: \"Tümü\" karşılaştırmaları işaretli ya da bekleyen (kapsamlı yönetici hepsi görmez)", () => {
  azalir(isaretsizSayim(root, KOKLER, TUMU_DEYIMLERI), BEKLEYEN_KISKAC, "T3");
});

test("T4: DEFAULT_BRANCH_ID yeni dosyaya girmez (kapsamlıda yazımın varsayılanı kapsamVarsayilani)", () => {
  const yeni = varsayilanSubeDosyalari(root).filter((f) => !BEKLEYEN_VARSAYILAN_SUBE.includes(f) && f !== "src/lib/yonetici-kapsami.ts");
  assert.deepEqual(yeni, []);
});

test("T5: getCurrentUser okuyan her dosyada rota kapısı ya da işaret", () => {
  const eksik = KOKLER.flatMap((k) => dosyalar(root, k))
    .filter((f) => f !== "src/server/auth/dal.ts" && /\bgetCurrentUser\(\)/.test(oku(f)))
    .filter((f) => !/\bkapsamKapisi\(/.test(oku(f)) && !ISARET.test(oku(f)));
  assert.deepEqual(eksik, []);
});

test("T6: tam kütük okuması (listBranchesTam) her çağrıda işaretli", () => {
  for (const f of KOKLER.flatMap((k) => dosyalar(root, k))) {
    const satirlar = oku(f).split("\n");
    satirlar.forEach((s, i) => {
      if (/\blistBranchesTam\(/.test(s) && !/function listBranchesTam/.test(s)) assert.match(`${satirlar[i - 1]}\n${s}`, /yönetici-kapsamı: tam-kutuk \S/, `${f}:${i + 1}`);
    });
  }
});

test("T7: bayrağı kapatan yazım (branchScoped: false) yalnız izinli yerde (I5): şema varsayılanı ve yöneticiliği almak", () => {
  const IZINLI = new Set<string>(["src/server/db/schema/temel.ts", "src/server/actions/settings.ts"]);
  const yazan = KOKLER.flatMap((k) => dosyalar(root, k)).filter((f) => /branchScoped: false|branch_scoped = false/.test(oku(f)));
  assert.deepEqual(
    yazan.filter((f) => !IZINLI.has(f)),
    [],
  );
});

test("T8: sınıflı rota ya da eylem dosyasında yanıttan sonraki iş (after) işaretli", () => {
  const sinifli = new Set([...Object.keys(KAPSAMLI_EYLEMLER).map((k) => k.split("#")[0]!), ...dosyalar(root, "src/app").filter((f) => /kapsamKapisi\(\w+, "\w+"\)/.test(oku(f)))]);
  for (const f of sinifli) if (/\bafter\(/.test(oku(f))) assert.match(oku(f), /yönetici-kapsamı: kapali fırsatçı/, f);
});

test("T9: şubesi boş olabilen her sütunun sınıfı SUBESIZ_SINIF'te (kayıtsız G sayılır)", () => {
  const kayitsiz = subesizSutunlar(root).filter((k) => !SUBESIZ_SINIF[k]);
  assert.deepEqual(kayitsiz.filter((k) => !BEKLEYEN_SUBESIZ.includes(k)), []);
  for (const [k, v] of Object.entries(SUBESIZ_SINIF)) if (v.sinif === "T") assert.ok(v.kanit.trim().length > 10, `${k}: T'nin kanıtı`);
});

test("T10: bütün şubelere uygulanan tablolara yazan eylem G reddini çağırır (genelYazimRet ya da kapsam-kosulu.ts kapıları)", () => {
  const eksik = genelYazanDosyalar(root).filter((f) => !/\b(?:genelYazimRet|genelYazimKapisi|genelKayitKapisi)\(/.test(oku(f)));
  assert.deepEqual(eksik.filter((f) => !BEKLEYEN_GENEL.includes(f)), []);
});

test("T11: oturum okuyan her rota işleyicisi sarılı; eylemler isteğin tutucusunu kurar (bekleyenler hariç)", () => {
  assert.deepEqual(sarilmamisRotalar(root), []);
  assert.deepEqual(
    tutucusuzEylemler(root).filter((k) => !BEKLEYEN_TUTUCU.includes(k)),
    [],
    "yeni eylem attempt ya da tutucuyla ile sarılmalı (src/server/auth/istek-tutucusu.ts)",
  );
});

test("bekleyen listeleri gerçek: listedeki her dosya hâlâ var ve sayı güncel (liste yalnız küçülür)", () => {
  const simdi = isaretsizSayim(root, KOKLER, SERBEST_DEYIMLER);
  const eski = Object.keys(BEKLEYEN_ISARETLER).filter((f) => !(f in simdi));
  assert.deepEqual(eski, [], "işaretlenmiş ya da silinmiş dosyayı BEKLEYEN_ISARETLER'den çıkarın");
  const tutucu = tutucusuzEylemler(root);
  assert.deepEqual(
    BEKLEYEN_TUTUCU.filter((k) => !tutucu.includes(k)),
    [],
    "sarılmış eylemi BEKLEYEN_TUTUCU'dan çıkarın",
  );
});

// ---------------------------------------------------------------- Konsol: seçim sessizce "Bütün şubeler" olmaz (S3, S4)

test("konsol: yönetici açan ve yöneticilik veren her pencere şubeleri sorar; seçilmeden gönderilmez", () => {
  const y = oku("src/app/yonetim/(konsol)/yoneticiler/yoneticiler-client.tsx");
  const w = oku("src/components/konsol-sihirbaz/yonetici-ekle.tsx");
  // Yönetici ekle, Yöneticilik ver ve sihirbaz boş seçimle başlar
  assert.equal((y.match(/useState<KapsamTaslagi>\(BOS_KAPSAM_TASLAGI\)/g) ?? []).length, 2);
  assert.equal((w.match(/useState<KapsamTaslagi>\(BOS_KAPSAM_TASLAGI\)/g) ?? []).length, 1);
  assert.match(y, /form="yonetici-ekle" disabled=\{!secim\}/);
  assert.match(y, /<Button disabled=\{!aday \|\| !secim\}/);
  assert.match(w, /izinliAdim\(\[kisiTamam, kapsam !== null, girisTamam\]\)/);
  // Yönetici hesabı yazan her çağrı seçimi gönderir
  for (const [f, src] of [["yoneticiler-client", y], ["yonetici-ekle", w]] as const)
    for (const m of src.matchAll(/mode: "(?:password|invite)", name:[^\n]*role: "admin"[^\n]*/g)) assert.match(m[0], /\bkapsam\b/, `${f}: ${m[0].slice(0, 80)}`);
  // Boş seçimde klavye alana girebilir
  assert.match(oku("src/components/ui/segmented.tsx"), /tabIndex=\{on \|\| \(secimsiz && i === 0\) \? 0 : -1\}/);
});

test("konsol: şubenin sayfasında yöneticileri; yeni yönetici yalnız davetle ve yalnız bu şubeyle; kapatma uyarısı", () => {
  const sayfa = oku("src/app/yonetim/(konsol)/sube/[id]/page.tsx");
  const kart = oku("src/app/yonetim/(konsol)/sube/[id]/sube-yoneticileri.tsx");
  const eylem = oku("src/server/actions/yonetici-kapsami.ts");
  assert.ok(sayfa.indexOf("<SubeninYoneticileri") > sayfa.indexOf("<KasaProgramiKarti") && sayfa.indexOf("<SubeninYoneticileri") < sayfa.indexOf('id="kapatma-silme"'), "ızgaradan sonra, kapatma ve silmeden önce");
  assert.ok(sayfa.indexOf("branch.deletedAt") < sayfa.indexOf("<SubeninYoneticileri"), "Silinenler'deki şubede yok");
  assert.match(eylem, /mode: "invite", name: kisi\.name, email: kisi\.email, role: "admin", active: true, branchId: null, kapsam: \{ tur: "secili", subeler: \[sube\.id\] \}/);
  // Bütün eylemler tek gövdeden: kapı, parola, kilitli satır, oturum sürümü
  assert.equal((eylem.match(/requireAnaAdmin\("yoneticiKapsami"\)/g) ?? []).length, 2);
  assert.match(eylem, /sessionVersion: sql`\$\{s\.users\.sessionVersion\} \+ 1`/);
  assert.match(eylem, /\{ branchId: null \},/, "işlem geçmişi satırı şubesiz");
  // Son şube çıkarılmaz: erişimi kapatma önerilir
  assert.match(kart, /setSoru\(\{ tur: son \? "kapat" : "cikar", u \}\)/);
  assert.match(kart, /setUserActive\(u\.id, false, confirm\)/);
  for (const f of ["src/app/yonetim/(konsol)/sube/[id]/sube-islemleri.tsx", "src/components/konsol-sihirbaz/sube-kapat.tsx"]) assert.match(oku(f), /kapananSubeUyarisi\(/, f);
  for (const f of ["src/app/yonetim/(konsol)/sube/[id]/sube-yoneticileri.tsx", "src/components/yonetici-kapsami/kapsam-alani.tsx", "src/components/yonetici-kapsami/rozetler.tsx"]) assert.doesNotMatch(oku(f), /[–—]/, f);
});

// ---------------------------------------------------------------- Hesaplar, personel, şubeler (S8)

test("hesap ekranı ve ayarlar: şubesiz personel, SGK oranları, Paraşüt ve anahtar sınaması yalnız işletme geneliyle; öbür şubeye bağlantı çizilmez", () => {
  assert.match(oku("src/app/panel/kullanicilar/page.tsx"), /subeZorunlu=\{kapsamli && !me\.anaIsletme\}/);
  assert.match(oku("src/app/panel/personel/page.tsx"), /oranlarKilitli=\{isletmeDuzeyi\(me\) !== "admin"\}/);
  assert.match(oku("src/app/panel/personel/staff-editor.tsx"), /const ratesOpen = ratesAcik && !oranlarKilitli;/);
  assert.match(oku("src/app/panel/subeler/[id]/page.tsx"), /const isletmeGeneli = isletmeDuzeyi\(me\) === "admin";/);
  assert.match(oku("src/app/panel/ayarlar/asilpos-card.tsx"), /kapsamliKisiOf\(\)\s*\? null\s*: loadAnahtarUyumuKarti\(/);
  for (const f of ["src/components/panel/same-as-toggle.tsx", "src/app/panel/kasa/cash-settings.tsx"]) assert.match(oku(f), /mode\.kind === "linked" && !link\.gizli \? \(\s*<ButtonLink/, f);
  // Hesap eylemlerinin hepsi hedefi okur okumaz kişinin şubeleriyle denetler (parola sorusundan ve asıl yönetici metninden önce)
  const ayar = oku("src/server/actions/settings.ts");
  assert.equal((ayar.match(/hesapKapisi\(me, /g) ?? []).length, 6);
  assert.equal((ayar.match(/hesapKapisi\(me, \w+\);\s*(?:const touches|const guarded = asilHesapRet)/g) ?? []).length, 6);
  assert.equal((oku("src/server/actions/invites.ts").match(/hesapKapisi\(me, u\);/g) ?? []).length, 2);
});

// ---------------------------------------------------------------- Bildirimler ve Ayarlar (S10)

test("E-posta bildirimleri: sınırlı yöneticide ortak ayarlar, deneme ve şimdi gönder çizilmez; yöneticilerin adları gitmez", () => {
  const ekran = oku("src/app/panel/hatirlaticilar/notifications-section.tsx");
  const sinirsiz = ekran.slice(ekran.indexOf("{sinirli ? null : (\n                <>"));
  assert.ok(sinirsiz.indexOf("sendTestNotification()") > 0 && sinirsiz.indexOf("runDigestNow()") > 0, "deneme ve şimdi gönder yalnız bütün şubeleri görende");
  assert.match(ekran, /\{sinirli \? null : \(\n\s+<details className="group rounded-card/, "gönderim ayarları");
  assert.match(ekran, /\{sinirli \? \(\n\s+<Badge tone=\{enabled/, "açma kapama yerine durumu");
  assert.match(ekran, /\{sinirli \? null : <option value="">\{m\.butunSubeler\}<\/option>\}/);
  const sayfa = oku("src/app/panel/hatirlaticilar/page.tsx");
  assert.match(sayfa, /weekly=\{weekly && sinirli \? \{ \.\.\.weekly, recipients: \[\] \} : weekly\}/);
});

test("Ayarlar: sınırlı yöneticiye kapalı kartlar iki dalda da çizilmez; asistan görüşmelerinin kapısı sınıfsız", () => {
  const sayfa = oku("src/app/panel/ayarlar/page.tsx");
  const dar = sayfa.slice(sayfa.indexOf("async function SubeAyarlari("), sayfa.indexOf("const disaAktarAdi"));
  for (const kart of ["ClosedPeriodCard", "JobsCard", "ErrorLogCard", "PhotoReadingCard", "AsistanCard", "DatabaseCard", "BackupCard", "SettingsForm", "SiteLinksCard", "CategoriesEditor", "loadModel"]) assert.ok(!dar.includes(kart), kart);
  const genis = sayfa.slice(sayfa.indexOf("async function SettingsContent("));
  assert.match(genis, /if \(sinirli && !me\.anaIsletme\) return <SubeAyarlari me=\{me\} dil=\{dil\} \/>;/);
  assert.match(genis, /\{sinirli \? null : <ClosedPeriodCard dil=\{dil\} \/>\}/);
  assert.match(genis, /\{sinirli \? null : \(\n\s+<CardSlot>\n\s+<JobsCard dil=\{dil\} \/>\n\s+<ErrorLogCard dil=\{dil\} arama=\{arama\} \/>/);
  assert.match(genis, /\{sinirli \? \(\n\s+<ExportCard [^\n]+\n\s+\) : \(\n\s+<>\n\s+<PhotoReadingCard dil=\{dil\} \/>\n\s+<AsistanCard dil=\{dil\} \/>\n\s+<CardSlot>\n\s+<DatabaseCard dil=\{dil\} \/>\n\s+<BackupCard dil=\{dil\} \/>/);
  assert.match(oku("src/app/panel/ayarlar/asistan-gorusmeleri/page.tsx"), /await requireAdmin\(\);/);
});
