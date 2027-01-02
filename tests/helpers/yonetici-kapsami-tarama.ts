// Yöneticinin şube kapsamının kaynak taramaları (tests/yonetici-kapsami-kaynak.test.ts; docs/ROLLER.md › Şubelerle sınırlı
// yönetici): hangi kapı hangi sınıfı veriyor, hangi rota ve eylem isteğin tutucusunu kuruyor, kapsamı serbest okuyan deyim
// nerede işaretsiz. Sayımların bugünkü hâli tests/helpers/yonetici-kapsami-bekleyen.ts'te (her dilim azaltır).

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";

import { actionGatesOf, serverActionFiles } from "./action-gates";

export const SINIFLAR = ["sube", "isletme", "kendi", "genel"] as const;
/** İşaret: `// yönetici-kapsamı: <sınıf ya da kapali|muaf> <neden>` */
export const ISARET = /\/\/ yönetici-kapsamı: (sube|isletme|kendi|genel|kapali|muaf|tam-kutuk|kiskac-disi) \S/;

export function dosyalar(root: string, dir: string, uzanti = /\.tsx?$/): string[] {
  return readdirSync(join(root, dir)).flatMap((n) => {
    const p = `${dir}/${n}`;
    return statSync(join(root, p)).isDirectory() ? dosyalar(root, p, uzanti) : uzanti.test(n) ? [p] : [];
  });
}

/** Sınıf argümanı: requireUser/requireAdmin'de ilk, requireCan'da ikinci, requireRoleSinif'te ilk dize */
function sinifArg(kind: string, args: readonly string[]): string | undefined {
  const a = kind === "requireCan" ? args[1] : kind === "requireUser" || kind === "requireAdmin" || kind === "requireRoleSinif" ? args[0] : undefined;
  return a && (SINIFLAR as readonly string[]).includes(a) ? a : undefined;
}

/** Sınıflı kapısı olan sunucu eylemleri: "dosya#eylem" → sınıf */
export function sinifliEylemler(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of serverActionFiles(root))
    for (const a of actionGatesOf(root, f)) {
      const siniflar = a.gates.map((g) => sinifArg(g.kind, g.args)).filter(Boolean);
      // requireRoleSinif yetki kapılarında requireRole sayılır, sınıfı kapıda kalmaz: gövdede ayrıca aranır
      const metin = readFileSync(join(root, f), "utf8");
      const rs = new RegExp(`function ${a.name}\\b[\\s\\S]*?requireRoleSinif\\("(\\w+)"`).exec(metin);
      if (rs) siniflar.push(rs[1]);
      if (siniflar.length) out[`${a.file}#${a.name}`] = siniflar[0]!;
    }
  return out;
}

/** Panel sayfasının yolu: src/app/panel/a/(grup)/b/page.tsx → /panel/a/b */
export function sayfaYolu(file: string): string {
  return file
    .replace(/^src\/app/, "")
    .replace(/\/page\.tsx$/, "")
    .split("/")
    .filter((p) => !/^\(.*\)$/.test(p))
    .join("/");
}

/**
 * Mağaza sayfalarının ortak kapısı: `magazaKapisi` (ve onu çağıran `urunKapisi`) yeteneği değişkenle, sınıfı burada yazılı
 * verir (src/app/panel/magaza/sayim/kapi.tsx). Sınıf kapının kaynağından okunur
 */
function magazaKapisininSinifi(root: string): string | undefined {
  return /export async function magazaKapisi\([^]*?\brequireCan\(yetenek, "(\w+)"\)/.exec(readFileSync(join(root, "src/app/panel/magaza/sayim/kapi.tsx"), "utf8"))?.[1];
}

/**
 * Sayfa mağaza kapısından mı geçiyor: kendisi ya da çizdiği ortak fiş ekranı (src/app/panel/magaza/_fis). `_fis/ortak.ts` sayfa
 * gövdesi değil: ondan yalnız yardımcı alan sayfanın kapısı kendinde aranır
 */
function magazaKapisindan(root: string, metin: string): boolean {
  const fis = /from "(?:\.\.\/)+_fis\/(belge|liste|yeni)"/.exec(metin);
  return /\b(?:magazaKapisi|urunKapisi)\(/.test(fis ? readFileSync(join(root, `src/app/panel/magaza/_fis/${fis[1]}.tsx`), "utf8") : metin);
}

/** Sınıflı kapısı olan panel sayfaları: yol → sınıf (sayfa dosyasında sınıflı requireUser/requireAdmin/requireCan ya da mağaza kapısı) */
export function sinifliSayfalar(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const magaza = magazaKapisininSinifi(root);
  for (const f of dosyalar(root, "src/app/panel").filter((x) => x.endsWith("/page.tsx"))) {
    const metin = readFileSync(join(root, f), "utf8");
    const m = /\brequire(?:User|Admin)\("(\w+)"\)|\brequireCan\("[\w.]+",\s*"(\w+)"\)|\brequireRoleSinif\("(\w+)"/.exec(metin);
    if (m) out[sayfaYolu(f)] = m[1] ?? m[2] ?? m[3]!;
    else if (magaza && magazaKapisindan(root, metin)) out[sayfaYolu(f)] = magaza;
  }
  return out;
}

const METODLAR = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
/**
 * Oturumu doğrudan okuyan rota modülleri ve oturumu yardımcısında okuyan uçlar: telefonla sayım ve yazılı asistan (araçları
 * akan yanıtın gövdesinde çalışır, tutucu orada da gerekir). Sesli asistan oturumu kendi tutucusuyla okur ve kapsamlı
 * yöneticiyi orada durdurur
 */
const OTURUM_OKUYAN = /from "@\/server\/auth\/dal"/;
/** İsteğin dili oturumdaki kişiden okunur (src/server/dil.ts); `formIletisi` dili formdan alır */
const DIL_OKUYAN = /\b(istekDili|iletiCevir|magazaDili|requestUser)\(/;
const YARDIMCIDAN_OKUYAN = /from "@\/server\/(?:perakende\/sayim-telefon|ai\/assistant\/service)"/;

/** T11: oturum okuyan rotalarda sarılmamış işleyiciler ("dosya#METOD") */
export function sarilmamisRotalar(root: string): string[] {
  const out: string[] = [];
  for (const f of dosyalar(root, "src/app").filter((x) => x.endsWith("/route.ts"))) {
    const metin = readFileSync(join(root, f), "utf8");
    if (!YARDIMCIDAN_OKUYAN.test(metin) && !DIL_OKUYAN.test(metin)) {
      if (!OTURUM_OKUYAN.test(metin)) continue;
      // Yönetim konsolu yalnız konsol oturumunu okur (getYonetimUser): panel oturumu yok
      if (!/getCurrentUser|require(User|Admin|Can|Role|SignedIn)\(/.test(metin)) continue;
    }
    for (const m of METODLAR) {
      if (new RegExp(`export (async )?function ${m}\\b`).test(metin)) out.push(`${f}#${m}`);
      else if (new RegExp(`export const ${m} = `).test(metin) && !new RegExp(`export const ${m} = kapsamliRota\\(`).test(metin)) out.push(`${f}#${m}`);
    }
  }
  return out.sort();
}

/** T11: dışa açık eylemi tutucusuz çalışan sunucu eylemleri (kapı çağırır ama attempt ya da tutucuyla ile sarılmamış) */
export function tutucusuzEylemler(root: string): string[] {
  const out: string[] = [];
  for (const f of serverActionFiles(root)) {
    const metin = readFileSync(join(root, f), "utf8");
    const sf = ts.createSourceFile(f, metin, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    for (const st of sf.statements) {
      if (!ts.isFunctionDeclaration(st) || !st.name || !st.body) continue;
      if (!ts.getModifiers(st)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
      const govde = st.body.getText(sf);
      const okur = (x: string) => /\b(require\w*|getCurrentUser)\(/.test(x) || DIL_OKUYAN.test(x);
      if (!okur(govde)) continue;
      // Oturumu okuyan ilk deyim sarmalayıcının kendisi olmalı (önündeki "başlangıç anı" gibi deyimler oturum okumaz)
      const ilk = st.body.statements.map((x) => x.getText(sf)).find(okur) ?? "";
      if (/^return (await )?(attempt\w*|tutucuyla)(<\w+(\[\])?>)?\(/.test(ilk)) continue;
      out.push(`${f}#${st.name.text}`);
    }
  }
  return out.sort();
}

/** T2'nin deyimleri: yöneticiyi ya da şubesizi serbest okuyan yerler */
export const SERBEST_DEYIMLER = [
  /\bisAdmin\(/,
  /role === "admin"/,
  /role !== "admin"/,
  /\badminLevel\(/,
  /\blinksAnyPhoto\(/,
  /"sube\.tumu"/,
  /\bBRANCH_ROLES\b/,
  /branchId === null/,
  /branchId == null/,
  /!\w+(\?)?\.branchId\b/,
];
/** T3: "Tümü" karşılaştırmaları */
export const TUMU_DEYIMLERI = [/[!=]== ALL_BRANCHES\b/];

/** Dosyanın tamamı kapsamlı yöneticiye kapalı: `// yönetici-kapsamı: kapali dosya: <neden>` (T2 ve T3 satır satır aramaz) */
export const DOSYA_ISARETI = /^\/\/ yönetici-kapsamı: kapali dosya: \S/m;

/** Dosya başına işaretsiz geçiş sayısı (işaret aynı ya da önceki satırda; dosyası kapalı işaretliyse sayılmaz) */
export function isaretsizSayim(root: string, kokler: readonly string[], deyimler: readonly RegExp[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const kok of kokler)
    for (const f of dosyalar(root, kok)) {
      const metin = readFileSync(join(root, f), "utf8");
      if (DOSYA_ISARETI.test(metin)) continue;
      const satirlar = metin.split("\n");
      let n = 0;
      satirlar.forEach((satir, i) => {
        if (/^\s*(\/\/|\*|\/\*|import\b)/.test(satir)) return;
        const kac = deyimler.reduce((t, d) => t + (satir.match(new RegExp(d.source, "g"))?.length ?? 0), 0);
        if (!kac) return;
        if (ISARET.test(satir) || ISARET.test(satirlar[i - 1] ?? "")) return;
        n += kac;
      });
      if (n) out[f] = n;
    }
  return out;
}

/** Kaynakların kökleri (T2, T3) */
export const KOKLER = ["src/server", "src/lib", "src/components", "src/app"] as const;

/** T4: DEFAULT_BRANCH_ID geçen dosyalar */
export function varsayilanSubeDosyalari(root: string): string[] {
  return KOKLER.flatMap((k) => dosyalar(root, k)).filter((f) => /\bDEFAULT_BRANCH_ID\b/.test(readFileSync(join(root, f), "utf8"))).sort();
}

/** T9: şemadaki şubesi boş olabilen sütunların tabloları ("tablo.branch_id") */
export function subesizSutunlar(root: string): string[] {
  const out: string[] = [];
  for (const f of dosyalar(root, "src/server/db/schema")) {
    const metin = readFileSync(join(root, f), "utf8");
    const re = /pgTable\(\s*"(\w+)"/g;
    const tablolar = [...metin.matchAll(re)].map((m) => ({ ad: m[1]!, at: m.index! }));
    tablolar.forEach((t, i) => {
      const govde = metin.slice(t.at, tablolar[i + 1]?.at ?? metin.length);
      if (/branchIdNullable\(\)/.test(govde)) out.push(`${t.ad}.branch_id`);
    });
  }
  return out.sort();
}

/** T10: G tablolarına yazan sunucu eylemi dosyaları (insert, update, delete) */
export function genelYazanDosyalar(root: string): string[] {
  const G = /\b(?:insert|update|delete)\(s\.(specialDays|checklistTemplates|expenseCategories|notificationRecipients)\)/;
  return serverActionFiles(root).filter((f) => G.test(readFileSync(join(root, f), "utf8"))).sort();
}
