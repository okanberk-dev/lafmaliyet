// Ekranın para ağacı (P3; src/lib/ekran-para.ts): bir sayfanın ve onun KULLANDIĞI yerel kodun (src/ içi; node_modules
// hariç) tutar biçimleyip biçimlemediği. Eleştirinin 9. bulgusu: yalnız sayfa dosyasına bakan tarama ortak bileşeni
// kaçırır. Dosya düzeyinde içe aktarma ağacı ise her sayfayı "paralı" bulur (vardiya `@/lib/reminders`'tan yalnız
// `addDays`'i alır, ama aynı dosyada ödeme özetini `money()` ile yazan işlev de durur). O yüzden tarama SİMGE düzeyindedir:
// sayfanın bütün üst düzey bildirimlerinden başlar; her bildirimin gövdesinde kullanılan (tür konumu dışındaki) adları izler:
// içe aktarılan adın kaynak dosyadaki bildirimine, aynı dosyanın başka bir üst düzey bildirimine geçer. `import * as` ve
// `import()` dosyanın tamamını ağaca alır.
//
// Bulgu üç türlü:
//   tl     `src/lib/format.ts`'in tl ailesine (tl, tl2, tlUnit, money) ulaşan kullanım (ad ağaçta)
//   simge  ağaçtaki bir bildirimin metninde "₺" ya da kelime olarak "TL" ("(TL)", " TL", `${x}TL`; dize, şablon, JSX
//          metni; yorum sayılmaz) ya da Intl'in para birimi biçimi (`style: "currency"`)
//   sabit  yalnız hazır ekran taramasında (`hazirEkranBulgulari`): biçimi seçimden ya da şubeden almayıp sabitleyen kod:
//          `ANA_PARA_BICIMI`'ye ulaşan kullanım (ör. `para: ParaBicimi = ANA_PARA_BICIMI` varsayılanı) ya da sabit
//          değerli `paraBicimi("TRY")` çağrısı. Para biçimi araçları (seciliPara, seciliParaDurumu, subeParasi,
//          kapsamParasi, useParaBicimi, SayfaParasi) sınırdır: içleri izlenmez
//   `import * as f from "@/lib/format"` tl bulgusudur (dosyanın tamamı, tl ailesi dahil)
//
// İstisna satır içi ve gerekçelidir: bulgunun satırında ya da bir üst satırında `// para-ağacı: <gerekçe>` yorumu (gerekçe
// en az 12 karakter). İstisnalı bildirimin içi izlenmez (gerekçe onun ve kullandıklarının sorumluluğunu alır).

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import ts from "typescript";

const ROOT = join(__dirname, "..", "..");
const FORMAT = join(ROOT, "src", "lib", "format.ts");
const LIB_PARA = join(ROOT, "src", "lib", "para.ts");
/**
 * Hazır ekran taramasının sınırı: biçimi seçimden ya da şubeden veren araçlar (içlerinde ana para birimi doğal olarak
 * geçer: "Tümü"nün biçimi). Dosya → adlar (yeniden dışa aktarımlar dahil)
 */
const PARA_ARACLARI = new Map<string, readonly string[]>([
  [join(ROOT, "src", "server", "para.ts"), ["seciliPara", "seciliParaDurumu", "subeParasi", "kapsamParasi"]],
  [LIB_PARA, ["subeParasi", "kapsamParasi", "kapsamParaBirimiKodu", "subeParaBirimi"]],
  [join(ROOT, "src", "components", "panel", "para-kapsami.tsx"), ["useParaBicimi"]],
  [join(ROOT, "src", "components", "panel", "para-sayfasi.tsx"), ["SayfaParasi"]],
]);
/** Biçimleyicinin TRY'ye bağlı işlevleri (src/lib/format.ts) */
export const TL_AILESI = ["tl", "tl2", "tlUnit", "money"] as const;
/**
 * "₺" ya da kelime olarak "TL": önünde harf ya da rakam olmayan, ardından kelime süren "TL" ("Tutar (TL)", tek başına "TL",
 * `${x}TL`, " TL"); "HTML", "TLS", "KTL" sayılmaz
 */
const SIMGE = /₺|(?:^|[^\p{L}\p{N}])TL\b/u;
const ISTISNA = /\/\/\s*para-ağacı:\s*(.{12,})/;

export interface ParaBulgusu {
  tur: "tl" | "simge" | "sabit";
  /** Kökten bulguya giden yol: "dosya#ad" */
  yol: string[];
  dosya: string;
  satir: number;
  metin: string;
}

interface Baglanti {
  /** Çözülmüş dosya; yerel değilse null */
  dosya: string | null;
  /** İçe aktarılan ad; "*" dosyanın tamamı */
  ad: string;
}

interface Modul {
  sf: ts.SourceFile;
  satirlar: string[];
  /** Üst düzey ad → bildirim düğümleri */
  bildirimler: Map<string, ts.Node[]>;
  /** Yerel ad → içe aktarma */
  ice: Map<string, Baglanti>;
  /** `export { a as b } from` ve `export * from` */
  disari: Map<string, Baglanti>;
  hepsiDisari: string[];
  /** Varsayılan dışa aktarımın düğümü */
  varsayilan: ts.Node[];
}

const moduller = new Map<string, Modul>();

function coz(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = join(ROOT, "src", spec.slice(2));
  else if (spec.startsWith(".")) base = join(dirname(from), spec);
  else return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

function modul(dosya: string): Modul {
  const hazir = moduller.get(dosya);
  if (hazir) return hazir;
  const text = readFileSync(dosya, "utf8");
  const sf = ts.createSourceFile(dosya, text, ts.ScriptTarget.Latest, true, dosya.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const m: Modul = { sf, satirlar: text.split("\n"), bildirimler: new Map(), ice: new Map(), disari: new Map(), hepsiDisari: [], varsayilan: [] };
  const ekle = (ad: string, n: ts.Node) => m.bildirimler.set(ad, [...(m.bildirimler.get(ad) ?? []), n]);
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
      const c = st.importClause;
      if (!c || c.isTypeOnly) continue;
      const hedef = coz(dosya, st.moduleSpecifier.text);
      if (c.name) m.ice.set(c.name.text, { dosya: hedef, ad: "default" });
      if (c.namedBindings && ts.isNamespaceImport(c.namedBindings)) m.ice.set(c.namedBindings.name.text, { dosya: hedef, ad: "*" });
      if (c.namedBindings && ts.isNamedImports(c.namedBindings)) {
        for (const el of c.namedBindings.elements) if (!el.isTypeOnly) m.ice.set(el.name.text, { dosya: hedef, ad: (el.propertyName ?? el.name).text });
      }
    } else if (ts.isExportDeclaration(st)) {
      if (st.isTypeOnly) continue;
      const hedef = st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier) ? coz(dosya, st.moduleSpecifier.text) : undefined;
      if (!st.exportClause) {
        if (hedef) m.hepsiDisari.push(hedef);
      } else if (ts.isNamedExports(st.exportClause)) {
        for (const el of st.exportClause.elements) {
          if (el.isTypeOnly) continue;
          const yerel = (el.propertyName ?? el.name).text;
          m.disari.set(el.name.text, hedef === undefined ? { dosya, ad: yerel } : { dosya: hedef, ad: yerel });
        }
      }
    } else if (ts.isExportAssignment(st)) {
      m.varsayilan.push(st);
    } else if (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isEnumDeclaration(st)) {
      if (st.name) ekle(st.name.text, st);
      if (st.modifiers?.some((x) => x.kind === ts.SyntaxKind.DefaultKeyword)) m.varsayilan.push(st);
    } else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        const adlar: string[] = [];
        const topla = (b: ts.BindingName) => {
          if (ts.isIdentifier(b)) adlar.push(b.text);
          else for (const e of b.elements) if (!ts.isOmittedExpression(e)) topla(e.name);
        };
        topla(d.name);
        for (const ad of adlar) ekle(ad, d);
      }
    } else if (!ts.isInterfaceDeclaration(st) && !ts.isTypeAliasDeclaration(st) && !ts.isModuleDeclaration(st)) {
      // Üst düzey ifade (yan etki): dosya ağaca girince çalışır
      ekle("<yan-etki>", st);
    }
  }
  moduller.set(dosya, m);
  return m;
}

/** Düğümün içinde kullanılan değer adları (tür konumları atlanır), metinler ve sabit değerli `paraBicimi("…")` çağrıları */
function tara(
  n: ts.Node,
  adlar: Map<string, number[]>,
  metinler: { pos: number; text: string }[],
  dinamik: string[],
  sf: ts.SourceFile,
  sabitler: { pos: number; text: string }[],
): void {
  const gez = (x: ts.Node): void => {
    if (ts.isTypeNode(x) || ts.isInterfaceDeclaration(x) || ts.isTypeAliasDeclaration(x)) return;
    if (ts.isIdentifier(x)) {
      const p = x.parent;
      // Nesne özelliği adı, üye erişiminin sağ yanı ve JSX özniteliğinin adı başka bir bildirime gitmez
      const ozellikAdi =
        (p && ts.isPropertyAccessExpression(p) && p.name === x) ||
        (p && ts.isPropertyAssignment(p) && p.name === x) ||
        (p && ts.isJsxAttribute(p) && p.name === x) ||
        (p && (ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p)) && p.name === x);
      if (!ozellikAdi) adlar.set(x.text, [...(adlar.get(x.text) ?? []), x.getStart(sf)]);
    }
    if (ts.isShorthandPropertyAssignment(x)) adlar.set(x.name.text, [...(adlar.get(x.name.text) ?? []), x.getStart(sf)]);
    if (ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x) || ts.isTemplateHead(x) || ts.isTemplateMiddle(x) || ts.isTemplateTail(x) || ts.isJsxText(x)) {
      metinler.push({ pos: x.getStart(sf), text: x.text });
    }
    // Intl'in para birimi biçimi ({ style: "currency" }) de tutar yazar
    if (ts.isPropertyAssignment(x) && ts.isIdentifier(x.name) && x.name.text === "style" && ts.isStringLiteral(x.initializer) && x.initializer.text === "currency") {
      metinler.push({ pos: x.getStart(sf), text: '₺ (Intl style: "currency")' });
    }
    if (ts.isCallExpression(x) && x.expression.kind === ts.SyntaxKind.ImportKeyword && x.arguments[0] && ts.isStringLiteral(x.arguments[0])) {
      dinamik.push(x.arguments[0].text);
    }
    // Sabit değerli para biçimi: paraBicimi("TRY"), f.paraBicimi(`KES`)
    if (ts.isCallExpression(x)) {
      const c = x.expression;
      const ad = ts.isIdentifier(c) ? c.text : ts.isPropertyAccessExpression(c) ? c.name.text : null;
      const a = x.arguments[0];
      if (ad === "paraBicimi" && a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a))) sabitler.push({ pos: x.getStart(sf), text: x.getText(sf) });
    }
    ts.forEachChild(x, gez);
  };
  gez(n);
}

function istisnaMi(m: Modul, satir: number): boolean {
  return [satir, satir - 1].some((i) => i >= 0 && ISTISNA.test(m.satirlar[i] ?? ""));
}

/**
 * Simge düzeyinde ağaç gezintisi: kökün bütün üst düzey bildirimlerinden başlar, her ziyaret edilen (dosya, ad) için
 * `ziyaret`'i çağırır; "dur" dönen düğüm açılmaz. Açılan bildirimlerin metinleri `metin`'e verilir (istisnalılar hariç)
 */
function gez(
  kok: string,
  sinir: ReadonlySet<string>,
  ziyaret: (dosya: string, ad: string, yol: string[]) => "dur" | "devam",
  metin?: (m: { yol: string[]; dosya: string; satir: number; text: string }) => void,
  sabit?: (m: { yol: string[]; dosya: string; satir: number; text: string }) => void,
  kokAd = "*",
): void {
  const goruldu = new Set<string>();
  const kuyruk: { dosya: string; ad: string; yol: string[] }[] = [{ dosya: join(ROOT, kok), ad: kokAd, yol: [] }];
  while (kuyruk.length) {
    const { dosya, ad, yol } = kuyruk.shift()!;
    const anahtar = `${dosya}#${ad}`;
    if (goruldu.has(anahtar) || sinir.has(dosya)) continue;
    goruldu.add(anahtar);
    const rel = relative(ROOT, dosya);
    const buYol = [...yol, `${rel}#${ad}`];
    if (ziyaret(dosya, ad, buYol) === "dur") continue;
    const m = modul(dosya);
    let dugumler: ts.Node[];
    if (ad === "*") dugumler = [...m.bildirimler.values()].flat().concat(m.varsayilan);
    else if (ad === "default") dugumler = m.varsayilan;
    else dugumler = m.bildirimler.get(ad) ?? [];
    // Yan etkili üst düzey ifadeler dosya ağaca girince çalışır
    if (ad !== "*") dugumler = dugumler.concat(m.bildirimler.get("<yan-etki>") ?? []);
    const yonlen = m.disari.get(ad);
    if (yonlen?.dosya) kuyruk.push({ dosya: yonlen.dosya, ad: yonlen.ad, yol: buYol });
    if (!dugumler.length && !yonlen && ad !== "*") for (const h of m.hepsiDisari) kuyruk.push({ dosya: h, ad, yol: buYol });
    for (const d of dugumler) {
      const bas = m.sf.getLineAndCharacterOfPosition(d.getStart(m.sf)).line;
      if (istisnaMi(m, bas)) continue;
      const adlar = new Map<string, number[]>();
      const metinler: { pos: number; text: string }[] = [];
      const dinamik: string[] = [];
      const sabitler: { pos: number; text: string }[] = [];
      tara(d, adlar, metinler, dinamik, m.sf, sabitler);
      for (const t of metinler) {
        const satir = m.sf.getLineAndCharacterOfPosition(t.pos).line;
        if (istisnaMi(m, satir)) continue;
        metin?.({ yol: buYol, dosya: rel, satir: satir + 1, text: t.text });
      }
      for (const t of sabitler) {
        const satir = m.sf.getLineAndCharacterOfPosition(t.pos).line;
        if (istisnaMi(m, satir)) continue;
        sabit?.({ yol: buYol, dosya: rel, satir: satir + 1, text: t.text });
      }
      for (const [a, yerler] of adlar) {
        // Her kullanımının satırında istisna olan ad izlenmez
        if (yerler.every((pos) => istisnaMi(m, m.sf.getLineAndCharacterOfPosition(pos).line))) continue;
        const ic = m.ice.get(a);
        if (ic?.dosya) {
          kuyruk.push({ dosya: ic.dosya, ad: ic.ad, yol: buYol });
        } else if (!ic && a !== ad && m.bildirimler.has(a)) {
          kuyruk.push({ dosya, ad: a, yol: buYol });
        }
      }
      for (const spec of dinamik) {
        const h = coz(dosya, spec);
        if (h) kuyruk.push({ dosya: h, ad: "*", yol: buYol });
      }
    }
  }
}

/**
 * Kök dosyanın (sayfa) bütün üst düzey bildirimlerinden başlayıp tl ailesine ve "₺" / " TL" metnine ulaşan yolları
 * bulur. `sinir` verilirse o dosyalara girilmez (ör. kapı bileşeni: kendisi kapıdır). `kokAd` verilirse kök dosyanın
 * yalnız o bildiriminden başlar (ekran olmayan çıktı: zilin eylemi, e-postanın göndereni; dosyanın öbür işlevleri taranmaz)
 */
export function paraAgaci(kok: string, opts: { sinir?: readonly string[]; sabit?: boolean; kokAd?: string } = {}): ParaBulgusu[] {
  if (opts.kokAd !== undefined && !modul(join(ROOT, kok)).bildirimler.has(opts.kokAd)) throw new Error(`${kok} içinde ${opts.kokAd} bildirimi yok`);
  const sinir = new Set((opts.sinir ?? []).map((p) => join(ROOT, p)));
  const bulgular: ParaBulgusu[] = [];
  gez(
    kok,
    sinir,
    (dosya, ad, yol) => {
      if (opts.sabit) {
        if (PARA_ARACLARI.get(dosya)?.includes(ad)) return "dur";
        if (dosya === LIB_PARA && ad === "ANA_PARA_BICIMI") {
          bulgular.push({ tur: "sabit", yol, dosya: relative(ROOT, dosya), satir: 0, metin: ad });
          return "dur";
        }
      }
      if (dosya !== FORMAT) return "devam";
      // `import * as f from "@/lib/format"` (ya da dinamik import) dosyanın tamamını alır: tl ailesi de içinde. Para
      // birimine göre biçim (`paraBicimi`) ve sayı, yüzde, tarih biçimleyicileri bulgu değildir
      if (ad === "*" || (TL_AILESI as readonly string[]).includes(ad)) bulgular.push({ tur: "tl", yol, dosya: relative(ROOT, dosya), satir: 0, metin: ad });
      return "dur";
    },
    (t) => {
      if (SIMGE.test(t.text)) bulgular.push({ tur: "simge", yol: t.yol, dosya: t.dosya, satir: t.satir, metin: t.text.trim().slice(0, 60) });
    },
    opts.sabit
      ? (t) => {
          // Aynı çağrı birden çok yoldan (dosyanın tamamı, varsayılan dışa aktarım, ad) görülür: bir kez
          if (!bulgular.some((b) => b.tur === "sabit" && b.dosya === t.dosya && b.satir === t.satir)) {
            bulgular.push({ tur: "sabit", yol: t.yol, dosya: t.dosya, satir: t.satir, metin: t.text.slice(0, 60) });
          }
        }
      : undefined,
    opts.kokAd,
  );
  return bulgular;
}

/**
 * Kökten (sayfa, düzen) `hedef` dosyanın `adlar`ından birine (ya da dosyanın tamamına: `import *`, dinamik import) ulaşan
 * ilk yol; ulaşılmıyorsa null. Para biçimi kancasının (useParaBicimi) panelin kabuğunun dışında kullanılmadığını denetler
 */
export function ulasimYolu(kok: string, hedef: string, adlar: readonly string[]): string[] | null {
  const hedefDosya = join(ROOT, hedef);
  let bulunan: string[] | null = null;
  gez(kok, new Set(), (dosya, ad, yol) => {
    if (bulunan) return "dur";
    if (dosya === hedefDosya && (ad === "*" || adlar.includes(ad))) {
      bulunan = yol;
      return "dur";
    }
    return dosya === FORMAT ? "dur" : "devam";
  });
  return bulunan;
}

/**
 * Para birimine hazır ekranın bulguları (src/lib/ekran-para.ts "hazir"; docs/PARA-BICIMI.md): ekranın ve kullandığı yerel
 * kodun ağacında tl ailesi (`tl`, `tl2`, `tlUnit`, `money`) doğrudan içe aktarılmaz, "₺" / " TL" yazılmaz, biçim Türk
 * lirasına sabitlenmez (`ANA_PARA_BICIMI`, `paraBicimi("TRY")`; ortak yardımcının varsayılanı da). Tutar yalnız
 * `seciliPara` / `useParaBicimi` / `subeParasi` / `kapsamParasi` üstünden ya da onlardan gelen değişken birimle
 * `paraBicimi(birim)` ile biçimlenir. Boş liste kurala uyar
 */
export function hazirEkranBulgulari(kok: string, opts: { sinir?: readonly string[]; kokAd?: string } = {}): ParaBulgusu[] {
  return paraAgaci(kok, { ...opts, sabit: true });
}

/** Bulguyu tek satırda yazar (test iletisi) */
export function bulguMetni(b: ParaBulgusu): string {
  const ne = b.tur === "tl" ? `tl ailesi (${b.metin})` : b.tur === "sabit" && !b.satir ? `sabit biçim (${b.metin})` : `"${b.metin}" (${b.dosya}:${b.satir})`;
  return `${ne} ← ${b.yol.join(" → ")}`;
}

/**
 * Ağaçta tl ailesini DOĞRUDAN içe aktaran dosyalar (hazır ekran kuralı: biçimleyiciye geçmiş ekran `tl`'yi değil
 * `paraBicimi`'yi kullanır; P5 biçimleyiciyi getirince devreye girer)
 */
export function tlIceAktaranlar(kok: string, opts: { sinir?: readonly string[] } = {}): string[] {
  return [...new Set(paraAgaci(kok, opts).filter((b) => b.tur === "tl").map((b) => b.yol[b.yol.length - 2]?.split("#")[0] ?? b.dosya))];
}
