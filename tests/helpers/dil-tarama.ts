/**
 * Çevrilmiş dosyada koda gömülü kalmış metin taraması (docs/DIL.md › Bir ekranı çevirmek; tests/dil-kapsam.test.ts).
 * Kendi başına da çalışır, çevrilecekleri listeler:
 *
 *   npx tsx tests/helpers/dil-tarama.ts src/app/giris src/components/ui
 *
 * Metin üç kuraldan birine takılır:
 *   1. Türkçe harf içeren her metin (nerede olursa olsun);
 *   2. Türkçe harfsiz Türkçe sözcük, metin cümle gibi yazılmışsa (boşluklu ya da büyük harfle başlıyor) ya da şablonda bir
 *      değerin yanında boşlukla duruyorsa (`nakit ${tutar}`); koddaki Türkçe kimlikler ("adet", `kasa-${id}`) takılmaz;
 *   3. kullanıcının gördüğü yerdeki harfli her metin, dili ne olursa olsun: JSX metni, görünür özellikler, `label`, `title`
 *      gibi alanlar, bildirim ve onay işlevlerinin ilk değeri, `UserError`, zod iletisi.
 * Ayrıca sayfanın Türkçe biçimleyicileri doğrudan içe aktarması (`useBicim` / `bicim(dil)` kullanılmalı) ve dili verilmezse
 * Türkçe dönen işlevin ya da bileşenin dilsiz kullanılması (`dilsizTara`). Bir de iki çevrilmiş ekran tuzağı:
 *   - katalog metniyle karşılaştırma (`p.status !== m.receteYok`): kayıttaki değer dile göre değişmez, karşılaştırma
 *     İngilizcede sessizce yanlış çıkar (`karsilastirma`);
 *   - başka dosyadan gelen Türkçe sabit (`BRANCH_REQUIRED`): dosyanın kendisinde Türkçe görünmez (`sabitTara`);
 *   - kayıttaki değerin olduğu gibi yazılması (`{r.reason}`, `(${c.unit})`): birim ve neden kayıtta Türkçedir, ekrana
 *     adını çeviren işlevle çıkar (`birimAdi`, `qtyText`, `wasteReasonText`; `ham`).
 * Resmî ad da (KDV) katalogdan gelir: İngilizcesi "VAT".
 *
 * Asistanın önizlemesinde aracın modele dönen metni Türkçedir ve atlanır (MODEL_METNI). Kişiye giden neden `KartReddi` ve
 * sorunun kendisidir, onlara bakılır; kapısı src/lib/assistant/ask.ts › kisiyeRet.
 *
 * İstisna: satırda ya da bir üst satırda `dil-sabit: <neden>` yorumu; bütünüyle modelin okuduğu bir tanımın başındaki yorumda
 * `dil-sabit-blok: <neden>` (tanımın tamamı); katalog dosyaları (`*metin.ts`).
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import ts from "typescript";

import { KORUNAN_TERIMLER, MARKALAR, sozcukler } from "../../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../../src/lib/dil/turkce-ascii";

import { KOK, tsDosyalari } from "./dil-katalog";

export interface Bulgu {
  dosya: string;
  satir: number;
  kural: "harf" | "sozcuk" | "gorunur" | "bicimleyici" | "dilsiz" | "karsilastirma" | "sabit" | "ham";
  metin: string;
}

const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const MARKA = new Set(MARKALAR.map((m) => m.toLowerCase()));
/** İngilizcesi başka yazılan resmî adlar ("KDV" → "VAT") */
const RESMI = new Set(KORUNAN_TERIMLER.map((t) => t.toLowerCase()).filter((t) => !MARKA.has(t)));
/** Değeri kayıtta Türkçe duran alanlar */
const KAYIT_ALANI = new Set(["unit", "countUnit", "reason"]);

const GORUNUR_OZELLIK = new Set(["title", "placeholder", "aria-label", "aria-description", "aria-roledescription", "aria-valuetext", "alt", "label", "description", "baslik", "aciklama", "hint", "emptyText", "unit"]);
const GORUNUR_ALAN = new Set(["label", "title", "description", "baslik", "aciklama", "placeholder", "text"]);
/** Değeri hiç görünmeyen özellikler. `name` yalnız form ögesinde kimliktir; bileşende (`<Kart name="…" />`) ekrana çıkabilir */
const ATLANAN_OZELLIK = /^(className|href|id|key|lang|role|type|value|src|rel|target|method|action|autoComplete|inputMode|htmlFor|style|d|viewBox|fill|stroke|data-.*|.*ClassName)$/;
const atlananMi = (a: ts.JsxAttribute, sf: ts.SourceFile): boolean => {
  const ad = a.name.getText(sf);
  return ATLANAN_OZELLIK.test(ad) || (ad === "name" && /^[a-z]/.test(a.parent.parent.tagName.getText(sf)));
};
const ILK_DEGER = /^(toast(\.\w+)?|notify\w*|confirm\w*|bildir\w*)$/;
const ZOD_ILETI = new Set(["message", "error"]);
const BICIMLEYICI: Record<string, ReadonlySet<string>> = {
  "@/lib/format": new Set(["tl", "money", "num", "pct", "monthLabel", "monthShort", "dateTR", "dateTimeTR", "tl2", "tlUnit"]),
  "@/lib/calc/expr": new Set(["parseNumberTR", "parsePercentInput", "formatPercentInput"]),
  "@/lib/calc/adet": new Set(["parseCount", "countText"]),
};

/** Asistanın önizlemesinde modele dönen metni alan işlevler ve o metnin sırası (0'dan) */
const MODEL_METNI: Record<string, readonly number[]> = { ToolInputError: [0], HaftaKopyaReddi: [0], QuestionError: [0], NO_CHANGE: [0], pickByName: [3, 4], pickProduct: [3], pickStaff: [4], batchPlan: [3, 5] };
/** Çağrının modele dönen metni dışında kalan değerleri; böyle bir çağrı değilse null */
const modelMetni = (n: ts.Node, sf: ts.SourceFile): ts.Expression[] | null => {
  if (!ts.isNewExpression(n) && !ts.isCallExpression(n)) return null;
  const ad = n.expression.getText(sf);
  return Object.hasOwn(MODEL_METNI, ad) ? [...(n.arguments ?? [])].filter((_, i) => !MODEL_METNI[ad].includes(i)) : null;
};

const harfli = (s: string) => /\p{L}/u.test(s.replace(/&\w+;/g, ""));
const yalnizMarka = (s: string) => sozcukler(s.replace(/&\w+;/g, " ")).every((w) => w.length === 1 || MARKA.has(w.toLowerCase()));

export function kaynakTara(dosya: string, kaynak: string): Bulgu[] {
  const sf = ts.createSourceFile(dosya, kaynak, ts.ScriptTarget.Latest, true, /x$/.test(dosya) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const satirlar = kaynak.split("\n");
  const out: Bulgu[] = [];
  const ekle = (n: ts.Node, kural: Bulgu["kural"], metin: string) => {
    const satir = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
    if (/dil-sabit:/.test(satirlar[satir] ?? "") || /dil-sabit:/.test(satirlar[satir - 1] ?? "")) return;
    out.push({ dosya, satir: satir + 1, kural, metin: metin.replace(/\s+/g, " ").trim().slice(0, 140) });
  };
  const metinDenetle = (n: ts.Node, s: string, gorunur: boolean) => {
    if (!harfli(s)) return;
    if (TURKCE_HARF.test(s) && !yalnizMarka(s)) return ekle(n, "harf", s);
    if (!gorunur && s.includes("var(--")) return;
    if (gorunur && !yalnizMarka(s)) return ekle(n, "gorunur", s);
    if ((/\p{L}\s+\p{L}/u.test(s) || /^\s*[A-Z]/.test(s)) && sozcukler(s).some((w) => (TURKCE_ASCII.has(w.toLowerCase()) || RESMI.has(w.toLowerCase())) && !MARKA.has(w.toLowerCase()))) ekle(n, "sozcuk", s);
  };
  /** Düğümün değeri görünür yerde mi: koşullu, birleştirmeli ve şablonlu ifadelerin dalları da */
  const gorunurMu = (n: ts.Node): boolean => {
    let c: ts.Node = n;
    for (let p = n.parent; p; c = p, p = p.parent) {
      if (ts.isConditionalExpression(p)) {
        if (p.condition === c) return false;
        continue;
      }
      if (ts.isParenthesizedExpression(p) || ts.isTemplateSpan(p) || ts.isTemplateExpression(p) || ts.isAsExpression(p)) continue;
      if (ts.isBinaryExpression(p)) {
        const op = p.operatorToken.kind;
        if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.PlusToken) continue;
        if (op === ts.SyntaxKind.AmpersandAmpersandToken && p.right === c) continue;
        return false;
      }
      if (ts.isJsxExpression(p)) {
        if (ts.isJsxAttribute(p.parent)) return GORUNUR_OZELLIK.has(p.parent.name.getText(sf));
        return true;
      }
      if (ts.isJsxAttribute(p)) return GORUNUR_OZELLIK.has(p.name.getText(sf));
      if (ts.isPropertyAssignment(p) && p.initializer === c) {
        const ad = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : "";
        if (GORUNUR_ALAN.has(ad)) return true;
        return ZOD_ILETI.has(ad) && zodCagrisi(p.parent.parent);
      }
      if (ts.isNewExpression(p)) return p.expression.getText(sf) === "UserError" && p.arguments?.[0] === c;
      if (ts.isCallExpression(p)) return p.arguments[0] === c && ILK_DEGER.test(p.expression.getText(sf));
      return false;
    }
    return false;
  };
  const zodCagrisi = (n: ts.Node) => ts.isCallExpression(n) && /^z\.|\.(min|max|regex|refine|email|length)$/.test(n.expression.getText(sf));
  const icindekiJsx = (n: ts.Node): void => (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n) ? gez(n) : ts.forEachChild(n, icindekiJsx));
  // Katalogdan alınan nesnenin adı: `const m = useMetin(…)`, `const m = zayiMetin(dil)`
  const katalogAdi = new Set<string>();
  const katalogCagrisi = (n: ts.Node): boolean => ts.isCallExpression(n) && /^(useMetin|useKitMetni)$|[a-z]Metin$/.test(n.expression.getText(sf));
  const katalogTopla = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && katalogCagrisi(n.initializer)) katalogAdi.add(n.name.text);
    ts.forEachChild(n, katalogTopla);
  };
  katalogTopla(sf);
  const katalogMetni = (n: ts.Node): boolean => {
    if (ts.isParenthesizedExpression(n)) return katalogMetni(n.expression);
    if (ts.isCallExpression(n)) return ts.isPropertyAccessExpression(n.expression) && katalogMetni(n.expression);
    return ts.isPropertyAccessExpression(n) && (katalogCagrisi(n.expression) || (ts.isIdentifier(n.expression) && katalogAdi.has(n.expression.text)));
  };
  /** Değer ekrana olduğu gibi mi çıkıyor: JSX çocuğu, görünür özellik ya da katalog işlevinin değeri (`[a, b].join(" · ")` dahil) */
  const hamGorunur = (n: ts.Node): boolean => {
    let c: ts.Node = n;
    for (let p = n.parent; p; c = p, p = p.parent) {
      if (ts.isConditionalExpression(p)) {
        if (p.condition === c) return false;
      } else if (ts.isBinaryExpression(p)) {
        const op = p.operatorToken.kind;
        if (op !== ts.SyntaxKind.QuestionQuestionToken && op !== ts.SyntaxKind.BarBarToken && op !== ts.SyntaxKind.PlusToken && !(op === ts.SyntaxKind.AmpersandAmpersandToken && p.right === c)) return false;
      } else if (ts.isPropertyAccessExpression(p)) {
        if (!/^(filter|join|trim)$/.test(p.name.text)) return false;
      } else if (ts.isCallExpression(p)) {
        if (p.expression !== c) return katalogMetni(p.expression);
      } else if (ts.isJsxExpression(p)) return !ts.isJsxAttribute(p.parent) || GORUNUR_OZELLIK.has(p.parent.name.getText(sf));
      else if (!ts.isParenthesizedExpression(p) && !ts.isTemplateSpan(p) && !ts.isTemplateExpression(p) && !ts.isArrayLiteralExpression(p) && !ts.isNonNullExpression(p)) return false;
    }
    return false;
  };
  const ESITLIK = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]);
  const gez = (n: ts.Node): void => {
    if (ts.isBinaryExpression(n) && ESITLIK.has(n.operatorToken.kind) && (katalogMetni(n.left) || katalogMetni(n.right))) ekle(n, "karsilastirma", n.getText(sf));
    if (ts.isPropertyAccessExpression(n) && KAYIT_ALANI.has(n.name.text) && !katalogMetni(n) && hamGorunur(n)) ekle(n, "ham", n.getText(sf));
    if (ts.isCaseClause(n) && katalogMetni(n.expression)) ekle(n, "karsilastirma", n.expression.getText(sf));
    if (ts.isImportDeclaration(n)) {
      const nereden = (n.moduleSpecifier as ts.StringLiteral).text;
      const yasak = BICIMLEYICI[nereden];
      const adlar = n.importClause?.namedBindings;
      if (yasak && adlar && ts.isNamedImports(adlar)) for (const e of adlar.elements) if (yasak.has((e.propertyName ?? e.name).text)) ekle(e, "bicimleyici", `${(e.propertyName ?? e.name).text} (${nereden})`);
      return;
    }
    if (ts.isExportDeclaration(n) || ts.isTypeNode(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return;
    // Atlanan özelliğin kendi değeri görünmez; içindeki JSX görünür (`action={<Button>…</Button>}`)
    if (ts.isJsxAttribute(n) && atlananMi(n, sf)) return void ts.forEachChild(n, icindekiJsx);
    if (n.parent === sf && ts.getLeadingCommentRanges(kaynak, n.getFullStart())?.some((c) => /dil-sabit-blok:/.test(kaynak.slice(c.pos, c.end)))) return;
    const model = modelMetni(n, sf);
    if (model) return void model.forEach(gez);
    if (ts.isCallExpression(n)) {
      const ad = n.expression.getText(sf);
      if (/^console\.|\.localeCompare$/.test(ad)) return;
      // İşlem geçmişi satırı veridir: herkes aynı Türkçe kaydı görür
      if (ad === "logActivity") return;
    }
    // Arama sözcükleri görünmez ve bilerek iki dillidir (nav.ts, paletDilde)
    if (ts.isPropertyAssignment(n) && n.name.getText(sf) === "keywords") return;
    if (ts.isPropertyAssignment(n)) return gez(n.initializer);
    if (ts.isJsxText(n)) {
      if (harfli(n.text) && !yalnizMarka(n.text)) ekle(n, TURKCE_HARF.test(n.text) ? "harf" : "gorunur", n.text);
      return;
    }
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return metinDenetle(n, n.text, gorunurMu(n));
    if (ts.isTemplateExpression(n)) {
      const tam = n.head.text + n.templateSpans.map((s) => ` ${s.literal.text}`).join("");
      const once = out.length;
      metinDenetle(n, tam, gorunurMu(n));
      // Tek küçük harfli sözcük, değerin yanında ("nakit 3.100 ₺"): boşlukla ayrılmış tam sözcükse metindir
      const parcali = n.head.text + n.templateSpans.map((s) => `\0${s.literal.text}`).join("");
      if (out.length === once && !tam.includes("var(--") && parcali.split(/\s+/).length > 1 && parcali.split(/\s+/).some((w) => /^[a-z]+[.,:;]?$/.test(w) && TURKCE_ASCII.has(w.replace(/\W/, "")) && !MARKA.has(w))) ekle(n, "sozcuk", tam);
      n.templateSpans.forEach((s) => gez(s.expression));
      return;
    }
    ts.forEachChild(n, gez);
  };
  gez(sf);
  return out;
}

/** Önekler altındaki kaynak dosyalar (katalog dosyaları hariç) */
export const dosyalari = (onekler: readonly string[], hepsi = tsDosyalari("src")): string[] =>
  hepsi.filter((f) => !/metin\.ts$/.test(f) && onekler.some((o) => f === o || f.startsWith(o.endsWith("/") ? o : `${o}/`)));

export const tara = (onekler: readonly string[]): Bulgu[] => dosyalari(onekler).flatMap((f) => kaynakTara(f, readFileSync(join(KOK, f), "utf8")));

/** Dili verilmezse Türkçe dönen dışa açık işlev (`dil` kaçıncı değeri) ya da bileşen (`dil` özelliği): "yol#ad" → sıra, bileşende -1 */
export function dilVarsayilanlilar(dosyalar: readonly { dosya: string; kaynak: string }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const { dosya, kaynak } of dosyalar) {
    if (!/\bdil\b[^,)=\n]*= /.test(kaynak)) continue;
    const sf = ts.createSourceFile(dosya, kaynak, ts.ScriptTarget.Latest, true, /x$/.test(dosya) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const bak = (ad: string, p: ts.NodeArray<ts.ParameterDeclaration>) => {
      const i = p.findIndex((x) => ts.isIdentifier(x.name) && x.name.text === "dil" && x.initializer);
      const ozellik = p[0] && ts.isObjectBindingPattern(p[0].name) && p[0].name.elements.some((e) => e.name.getText(sf) === "dil" && e.initializer);
      if (i >= 0) out.set(`${dosya}#${ad}`, i);
      else if (ozellik) out.set(`${dosya}#${ad}`, -1);
    };
    for (const n of sf.statements) {
      if (ts.isFunctionDeclaration(n) && n.name) bak(n.name.text, n.parameters);
      if (ts.isVariableStatement(n)) for (const d of n.declarationList.declarations) if (ts.isIdentifier(d.name) && d.initializer && ts.isArrowFunction(d.initializer)) bak(d.name.text, d.initializer.parameters);
    }
  }
  return out;
}

/** Çevrilmiş dosyada bu işlevlerin dil verilmeden çağrılması: yazı İngilizce ekranda Türkçe kalırdı */
export function dilsizKaynakTara(dosya: string, kaynak: string, varsayilanlilar: ReadonlyMap<string, number>): Bulgu[] {
  const sf = ts.createSourceFile(dosya, kaynak, ts.ScriptTarget.Latest, true, /x$/.test(dosya) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const yerel = new Map<string, number>();
  for (const [k, i] of varsayilanlilar) if (k.startsWith(`${dosya}#`)) yerel.set(k.slice(dosya.length + 1), i);
  for (const n of sf.statements) {
    if (!ts.isImportDeclaration(n) || !n.importClause?.namedBindings || !ts.isNamedImports(n.importClause.namedBindings)) continue;
    const yol = (n.moduleSpecifier as ts.StringLiteral).text;
    const taban = yol.startsWith("@/") ? join("src", yol.slice(2)) : yol.startsWith(".") ? join(dirname(dosya), yol) : null;
    if (!taban) continue;
    for (const e of n.importClause.namedBindings.elements)
      for (const uzanti of [".ts", ".tsx", "/index.ts"]) {
        const i = varsayilanlilar.get(`${taban}${uzanti}#${(e.propertyName ?? e.name).text}`);
        if (i !== undefined) yerel.set(e.name.text, i);
      }
  }
  const out: Bulgu[] = [];
  const ekle = (n: ts.Node, ad: string) => out.push({ dosya, satir: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, kural: "dilsiz", metin: ad });
  const gez = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const i = yerel.get(n.expression.text);
      if (i !== undefined && i >= 0 && n.arguments.length <= i) ekle(n, n.expression.text);
    }
    const model = modelMetni(n, sf);
    if (model) return void model.forEach(gez);
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && ts.isIdentifier(n.tagName) && yerel.get(n.tagName.text) === -1) {
      if (!n.attributes.properties.some((p) => ts.isJsxSpreadAttribute(p) || p.name.getText(sf) === "dil")) ekle(n, n.tagName.text);
    }
    ts.forEachChild(n, gez);
  };
  gez(sf);
  return out;
}

const oku = (f: string) => readFileSync(join(KOK, f), "utf8");

/** Adı büyük harfli dışa açık sabit Türkçe metin mi (yazılı metin, kataloğun `.tr` yarısı ya da kayıtlı ileti): "yol#AD" */
export function turkceSabitler(dosyalar: readonly { dosya: string; kaynak: string }[]): Set<string> {
  const out = new Set<string>();
  const aktarilan: [string, string][] = [];
  /** Seçenek ya da görünüm nesnesi (`{ value, label }`, `{ icon, tone, label }`): adını çeviren işlevle birlikte kullanılır */
  const nesneListesi = (n: ts.Expression): boolean =>
    ts.isAsExpression(n) ? nesneListesi(n.expression) : ts.isArrayLiteralExpression(n) ? n.elements.some(ts.isObjectLiteralExpression) : ts.isObjectLiteralExpression(n) && n.properties.some((x) => ts.isPropertyAssignment(x) && ts.isObjectLiteralExpression(x.initializer));
  const turkceMi = (n: ts.Node): boolean => {
    if (ts.isTypeNode(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n)) return false;
    // Kataloğun kendisi iki dillidir
    if (ts.isCallExpression(n) && n.expression.getText() === "katalog") return false;
    if (ts.isPropertyAccessExpression(n) && n.name.text === "tr") return /etin$/.test(n.expression.getText());
    if (ts.isCallExpression(n) && /^(hataKaydet|dilli|ikiDilde)$/.test(n.expression.getText())) return true;
    if (ts.isPropertyAssignment(n)) return turkceMi(n.initializer);
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return TURKCE_HARF.test(n.text) && !yalnizMarka(n.text);
    if (ts.isTemplateExpression(n)) return TURKCE_HARF.test(n.getText());
    return ts.forEachChild(n, (c) => turkceMi(c) || undefined) ?? false;
  };
  for (const { dosya, kaynak } of dosyalar) {
    const sf = ts.createSourceFile(dosya, kaynak, ts.ScriptTarget.Latest, true, /x$/.test(dosya) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    for (const n of sf.statements) {
      if (ts.isVariableStatement(n) && n.modifiers?.some((x) => x.kind === ts.SyntaxKind.ExportKeyword))
        for (const d of n.declarationList.declarations) if (ts.isIdentifier(d.name) && BUYUK.test(d.name.text) && d.initializer && !nesneListesi(d.initializer) && turkceMi(d.initializer)) out.add(`${dosya}#${d.name.text}`);
      if (ts.isExportDeclaration(n) && n.exportClause && ts.isNamedExports(n.exportClause) && n.moduleSpecifier)
        for (const e of n.exportClause.elements) for (const y of yollari(dosya, (n.moduleSpecifier as ts.StringLiteral).text)) aktarilan.push([`${dosya}#${e.name.text}`, `${y}#${(e.propertyName ?? e.name).text}`]);
    }
  }
  for (let once = -1; once !== out.size; ) {
    once = out.size;
    for (const [ad, asil] of aktarilan) if (out.has(asil)) out.add(ad);
  }
  return out;
}
const BUYUK = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/;
const yollari = (dosya: string, yol: string): string[] => {
  const taban = yol.startsWith("@/") ? join("src", yol.slice(2)) : yol.startsWith(".") ? join(dirname(dosya), yol) : null;
  return taban ? [".ts", ".tsx", "/index.ts"].map((u) => `${taban}${u}`) : [];
};

/**
 * Çevrilmiş dosyanın içe aktardığı Türkçe sabiti ekrana yazması. Hata olarak atılan sabit (`new UserError(X)`, zod iletisi)
 * serbest: İngilizcesi kayıttan gelir (tests/dil-ileti.test.ts); karşılaştırma ve işlem geçmişi satırı da
 */
export function sabitKaynakTara(dosya: string, kaynak: string, sabitler: ReadonlySet<string>): Bulgu[] {
  const sf = ts.createSourceFile(dosya, kaynak, ts.ScriptTarget.Latest, true, /x$/.test(dosya) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const satirlar = kaynak.split("\n");
  const yerel = new Set<string>();
  const ayarGruplari = new Set<string>();
  for (const n of sf.statements) {
    if (!ts.isImportDeclaration(n) || !n.importClause?.namedBindings || !ts.isNamedImports(n.importClause.namedBindings)) continue;
    for (const e of n.importClause.namedBindings.elements)
      if (yollari(dosya, (n.moduleSpecifier as ts.StringLiteral).text).some((y) => sabitler.has(`${y}#${(e.propertyName ?? e.name).text}`))) {
        yerel.add(e.name.text);
        if (yollari(dosya, (n.moduleSpecifier as ts.StringLiteral).text).includes("src/lib/branch-settings/groups.ts") && /_GROUP$/.test((e.propertyName ?? e.name).text)) ayarGruplari.add(e.name.text);
      }
  }
  const out: Bulgu[] = [];
  const serbest = (n: ts.Node): boolean => {
    for (let c = n, p = n.parent; p; c = p, p = p.parent) {
      if (ts.isNewExpression(p) && /Error$/.test(p.expression.getText(sf))) return true;
      if (ts.isCallExpression(p) && c !== p.expression && /^z\.|\.(min|max|regex|refine|email|length)$|^(hataKaydet|cozHata|logActivity)$/.test(p.expression.getText(sf))) return true;
      if (ts.isBinaryExpression(p) && /^[!=]==?$/.test(p.operatorToken.getText(sf))) return true;
      if (ts.isStatement(p)) return false;
    }
    return false;
  };
  /** Şube ayarı grubu (`CALENDAR_GROUP`) okuma ve yazmada nesne olarak geçer; ekrana çıkabilecek yanı adıdır (`.label`, src/lib/branch-settings/metin.ts çevirir) */
  const grupNesnesi = (n: ts.Identifier) => ayarGruplari.has(n.text) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.expression === n && n.parent.name.text === "label");
  const gez = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) || ts.isTypeNode(n)) return;
    if (ts.isIdentifier(n) && yerel.has(n.text) && !grupNesnesi(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n) && !serbest(n)) {
      const satir = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
      if (!/dil-sabit:/.test(satirlar[satir] ?? "") && !/dil-sabit:/.test(satirlar[satir - 1] ?? "")) out.push({ dosya, satir: satir + 1, kural: "sabit", metin: n.text });
    }
    ts.forEachChild(n, gez);
  };
  gez(sf);
  return out;
}

export function sabitTara(onekler: readonly string[]): Bulgu[] {
  const hepsi = tsDosyalari("src");
  const s = turkceSabitler(hepsi.map((f) => ({ dosya: f, kaynak: oku(f) })));
  return dosyalari(onekler, hepsi).flatMap((f) => sabitKaynakTara(f, oku(f), s));
}

export function dilsizTara(onekler: readonly string[]): Bulgu[] {
  const hepsi = tsDosyalari("src");
  const v = dilVarsayilanlilar(hepsi.map((f) => ({ dosya: f, kaynak: oku(f) })));
  return dosyalari(onekler, hepsi).flatMap((f) => dilsizKaynakTara(f, oku(f), v));
}

if (process.argv[1] && /dil-tarama\.ts$/.test(process.argv[1])) {
  const b = tara(process.argv.slice(2));
  for (const x of b) console.log(`${x.dosya}:${x.satir} [${x.kural}] ${x.metin}`);
  const say = new Map<string, number>();
  for (const x of b) say.set(x.dosya, (say.get(x.dosya) ?? 0) + 1);
  console.error([...say].map(([f, n]) => `${String(n).padStart(4)} ${f}`).join("\n"));
  console.error(`${b.length} metin, ${say.size} dosya`);
}
