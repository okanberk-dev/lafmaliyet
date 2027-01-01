import "server-only";

import { KartReddi, option, question, QuestionError } from "@/lib/assistant/ask";
import { onizlemeMetin } from "@/lib/assistant/onizleme-metin";
import { sinirMetin } from "@/lib/assistant/sinir-metin";
import { ALL_BRANCHES, type BranchRow, type BranchScope, costBranchDefault, tillBranches, toplamaSubeleri, yabanciParaKapsami } from "@/lib/branches";
import { CIKTI_PARA_SINIFI, yabanciKapsamKapali, type CiktiAdi, type CiktiParaKaydi } from "@/lib/cikti-para";
import { DILLER, type Dil } from "@/lib/dil";
import { cleanName, foldName, IsletmeGeneliRet, ToolInputError } from "@/lib/mcp/answers/common";
import { kapsamParasi, subeParasi } from "@/lib/para";
import { BASKA_PARA_KAYDI, YABANCI_ISLETME_GENELI } from "@/lib/yabanci-rapor";
import { ortakGorunur } from "@/server/kapsam-kosulu";

/*
 * İşlem önizlemelerinin ortak çözücüleri (salt okunur; docs/ASISTAN-ISLEMLER.md › Veri talimat değildir). Model kimlik
 * vermez, ad verir: ad sunucunun okuduğu satırlarla eşleşir. Tek eşleşme yoksa kart açılmaz: aday yoksa ToolInputError,
 * birden çok aday varsa seçenekli soru (QuestionError; metni asistana, seçenekleri kullanıcının ekranına gider).
 */

/** Adın iki kayda uyduğu durumun sorusu: alan, düğmelerin başlığı ve aynı adlı kayıtları ayıran bilgi */
export interface NameQuestion<T> {
  field: string;
  text: string;
  /**
   * Aynı adlı kayıtların ayırt edicisi ("Tuzla · 15.01.2027"), verilen dilde (kartınkinde değil: yanıt öteki dilin seçeneği
   * olabilir). Ücret, e-posta, vergi numarası yazılmaz: metin asistana da gider
   */
  detail?: (r: T, dil: Dil) => string | null;
  /** Kişiye gösterilen ad, kayıttakinden başkaysa (panelin açtığı gider kategorisi): seçenek bu adla yazılır, yanıt iki adıyla da okunur */
  gosterilen?: (r: T, dil: Dil) => string;
}

/** Ayırt edici metnin karşılaştırması: yalnız harf ve rakam (asistan noktayı ya da tireyi değiştirse de eşleşir) */
export const plainKey = (text: string) =>
  foldName(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(" ");

/**
 * Kayıtların seçenek metni: adı tekse adı, aynı ad iki kayıttaysa ad ve ayırt edicisi ("Kira · Tuzla · 15.01.2027"); o da
 * aynıysa sırası ("· 2. kayıt"). Aynı kayıtlardan her seferinde aynı metin çıkar: kullanıcının seçtiği metin sonraki çağrıda
 * aynı kaydı bulur
 */
export function optionTexts<T>(rows: readonly T[], nameOf: (r: T) => string, detail: NameQuestion<T>["detail"], dil: Dil = "tr"): Map<T, string> {
  const count = (texts: readonly string[]) => texts.reduce((m, x) => m.set(foldName(x), (m.get(foldName(x)) ?? 0) + 1), new Map<string, number>());
  const names = count(rows.map(nameOf));
  const base = rows.map((r) => {
    const name = cleanName(nameOf(r));
    const extra = names.get(foldName(nameOf(r)))! > 1 ? detail?.(r, dil) : null;
    return extra ? `${name} · ${cleanName(extra)}` : name;
  });
  const same = count(base);
  const seen = new Map<string, number>();
  return new Map(
    rows.map((r, i) => {
      const key = foldName(base[i]);
      if (same.get(key) === 1) return [r, base[i]];
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      return [r, onizlemeMetin(dil).siradaki(base[i], n)];
    }),
  );
}

/**
 * Yanıtın seçenek metni olduğu kayıtlar: önce isteğin dilinde, yoksa öteki dilde. Soru sorulduktan sonra panelin dili
 * değişirse kullanıcının dokunduğu seçenek yine aynı kaydı bulur
 */
export function optionHits<T>(rows: readonly T[], nameOf: (r: T) => string, detail: NameQuestion<T>["detail"], answer: string, dil: Dil = "tr"): T[] {
  const key = plainKey(answer);
  for (const d of [dil, ...DILLER.filter((x) => x !== dil)]) {
    const texts = optionTexts(rows, nameOf, detail, d);
    const hits = rows.filter((r) => plainKey(texts.get(r)!) === key);
    if (hits.length) return hits;
  }
  return [];
}

/** Kaydın sorudaki seçenek metni, iki dilde: kişi düğmesine bastıysa kartı hangi kaydın istediği kesindir */
export const secenekMetinleri = <T>(rows: readonly T[], r: T, nameOf: (r: T) => string, detail: NameQuestion<T>["detail"]): string[] => DILLER.map((d) => optionTexts(rows, nameOf, detail, d).get(r)!);

/**
 * Adla tek kayıt: önce birebir (büyük / küçük harf, Türkçe harf ve aksan farkı yok), sonra sorunun seçenek metni
 * ("Kira · Tuzla · 15.01.2027"; hangi dilde sorulduysa), sonra adında geçen. Araç çıktısında kısaltılmış ad ("…" ile
 * biten) başıyla eşleşir. Hiç yoksa ToolInputError, birden çok aday varsa `ask` ile seçenekli soru. `rows` her çağrıda aynı
 * sırayla verilmeli. Hatanın metnini yalnız model okur (Türkçe); kişiye giden soru ve seçenekler `dil`'de.
 */
export function pickByName<T>(rows: readonly T[], query: string, nameOf: (r: T) => string, what: string, hint: string, ask: NameQuestion<T>, dil: Dil = "tr"): T {
  const raw = query.trim();
  const cut = raw.endsWith("…") ? foldName(raw.slice(0, -1)) : null;
  const q = foldName(raw);
  const exact = rows.filter((r) => (cut ? foldName(nameOf(r)).startsWith(cut) : foldName(nameOf(r)) === q));
  if (exact.length === 1) return exact[0];
  if (!exact.length && !cut) {
    const chosen = optionHits(rows, nameOf, ask.detail, raw, dil);
    if (chosen.length === 1) return chosen[0];
    const { gosterilen } = ask;
    for (const d of gosterilen ? DILLER : []) {
      const okunan = optionHits(rows, (r) => gosterilen!(r, d), ask.detail, raw, d);
      if (okunan.length === 1) return okunan[0];
    }
  }
  const pool = exact.length ? exact : rows.filter((r) => foldName(nameOf(r)).includes(cut ?? q));
  if (pool.length === 1) return pool[0];
  if (!pool.length) throw new ToolInputError(`${what} bulunamadı: “${cleanName(raw, 60)}”.${hint ? ` ${hint}` : ""}`);
  const texts = optionTexts(rows, nameOf, ask.detail, dil);
  const names = pool.map((r) => texts.get(r)!);
  const { gosterilen } = ask;
  const secenekler = gosterilen ? optionTexts(rows, (r) => gosterilen(r, dil), ask.detail, dil) : texts;
  throw new QuestionError(
    `Birden çok ${what.toLocaleLowerCase("tr-TR")} eşleşti: ${names.slice(0, 8).join(", ")}. Kullanıcıya hangisi olduğunu sor.`,
    question(ask.field, ask.text, pool.map((r) => option(secenekler.get(r)!))),
  );
}

/** "işletme geneli", "genel", "hepsi"; İngilizce seçeneğin sözü ve yakın yazımları */
// dil-sabit: söz tanıma
const COMPANY_WIDE = new Set(["isletme geneli", "isletme", "genel", "hepsi", "tumu", "tum subeler", "whole business", "business-wide", "company-wide"]);
export const isletmeGeneliMi = (raw: string) => COMPANY_WIDE.has(foldName(raw));

/**
 * Kartın şubesi para birimi Türk lirası olmayan şubeyse ve kart tutar taşıyorsa (P6; src/lib/cikti-para.ts) kart açılmaz:
 * ToolInputError'un metni kapalı metindir (tutar yok), asistan kullanıcıya aktarır. Yazım zaten reddedilir (P3,
 * paraAcikOlmali); önizleme de "₺" göstermez
 */
export function paraKartiKapisi(cikti: CiktiAdi, branchId: string | null | undefined, branches: readonly BranchRow[]): void {
  // Aracın yanıtını model okur: her dilde Türkçe
  const metin = yabanciKapsamKapali(cikti, branchId, branches, "tr");
  if (metin) throw new ToolInputError(metin);
}

/**
 * Kartın şubesi (adıyla verilen ya da seçili) için iki kapı: tutar taşıyan, henüz biçimleyiciye geçmemiş kart yabancı
 * para birimli şubede kapalı (`paraKartiKapisi`); hazır kartta (PN10: kasadan çıkan, harcama) kaydın şubesi seçimin para
 * biriminde olmalı. Nairobi seçiliyken Tuzla'nın kaydı (Türk lirası) ya da "Tümü"den Nairobi'nin kaydı (şilin) kartta
 * açılmaz: aynı sohbette iki para birimi karışmaz, ekranın formuyla aynı kural (src/server/para.ts ayniParaKaydi)
 */
function subeKapisi(cikti: CiktiAdi, sube: BranchRow, scope: BranchScope, branches: readonly BranchRow[]): void {
  paraKartiKapisi(cikti, sube.id, branches);
  if (CIKTI_PARA_SINIFI[cikti].sinif !== "hazir") return;
  if (subeParasi(sube).birim !== kapsamParasi(scope, branches).birim) throw new ToolInputError(BASKA_PARA_KAYDI);
}

/**
 * Kartın "Tümü"deki şube sorusunun şubeleri: tutar taşıyan kartta ana para birimindeki kasalar (P4, P6: toplamaSubeleri),
 * para dışı kartta (vardiya) bütün fiziksel şubeler
 */
function soruSubeleri(cikti: CiktiAdi, branches: readonly BranchRow[]): BranchRow[] {
  // dil-sabit: kapı tablosu, sınıfı okunur
  const k: CiktiParaKaydi = CIKTI_PARA_SINIFI[cikti];
  // para-kapsamı: para dışı kart (vardiya) "Tümü"de bütün fiziksel şubeleri sorar (P4 kararı)
  return k.sinif === "parasiz" ? tillBranches(branches) : toplamaSubeleri(branches);
}

/**
 * Şubeye özgü yazımın şubesi (kasa, zayi, vardiya): verilen ad ya da kimlik etkin bir fiziksel şube olmalı. Verilmezse
 * paneldeki seçim; "Tümü" seçiliyken şube belirsizdir (yazımlar sessizce Tuzla'ya düşerdi): kart açılmaz, asistan sorar.
 * Adla sorulan şube bütün fiziksel şubelerde aranır; tutar taşıyan kartın şubesi yabancı para birimli şubeyse kart açılmaz
 * (`paraKartiKapisi`). "Tümü"nün sorusu `soruSubeleri`'yle
 */
export function physicalBranch(raw: string | undefined, scope: BranchScope, branches: readonly BranchRow[], cikti: CiktiAdi, dil: Dil = "tr"): BranchRow {
  // para-kapsamı: adla arama ve seçili şube bütün fiziksel şubelerde; "Tümü"nün sorusu soruSubeleri ile
  const physical = tillBranches(branches);
  if (raw) {
    const q = foldName(raw);
    const hit = physical.find((b) => b.id === raw || foldName(b.name) === q);
    if (!hit) throw new KartReddi(onizlemeMetin(dil).red.subeYok(cleanName(raw, 40), physical.map((b) => b.name).join(", ")));
    subeKapisi(cikti, hit, scope, branches);
    return hit;
  }
  const chosen = physical.find((b) => b.id === scope);
  if (chosen) {
    subeKapisi(cikti, chosen, scope, branches);
    return chosen;
  }
  const offered = soruSubeleri(cikti, branches).map((b) => b.name);
  throw new QuestionError(
    `Panelde “Tümü” seçili; bu kayıt tek bir şubeye yazılır. Kullanıcıya hangi şube olduğunu sor (${offered.join(", ")}); kendin seçme.`,
    question("sube", onizlemeMetin(dil).soru.sube, offered.map((n) => option(n))),
  );
}

/** İşletme geneli kayıt, şubelerle sınırlı yöneticide yalnız işletme geneli onunsa (formlar da seçeneği ona çizmez) */
function isletmeGeneliKapisi(): void {
  // Kişinin dilindeki sözü kapı yazar (arac-kapisi.ts › aracCalistir)
  if (!ortakGorunur()) throw new IsletmeGeneliRet(sinirMetin("tr").isletme);
}

/**
 * Gider ve hatırlatıcının şubesi: fiziksel şube ya da işletme geneli (null; yalnız kullanıcı açıkça "işletme geneli" dediyse).
 * Verilmezse seçili şube; "Tümü"de tek etkin fiziksel şube varsa o, birden çoksa şube belirsizdir (şube ayrımı 1, 2 Aralık
 * 2026; eskiden sessizce işletme geneliydi): kart açılmaz, asistan kullanıcıya sorar. Dönüş: kayıt şubesi (null = işletme
 * geneli) ve yazımın kapsamı.
 */
export function expenseBranch(raw: string | undefined, scope: BranchScope, branches: readonly BranchRow[], cikti: CiktiAdi, dil: Dil = "tr"): { branchId: string | null; scope: BranchScope; label: string } {
  const { isletmeGeneli, soru } = onizlemeMetin(dil);
  if (raw && COMPANY_WIDE.has(foldName(raw))) {
    // İşletme geneli kayıt Türk lirasıyla: yabancı para birimli şubenin görünümünden yazılmaz (PN10; para kartında
    // önizlemenin kapısı zaten kapatmıştır)
    if (yabanciParaKapsami(scope, branches)) throw new ToolInputError(YABANCI_ISLETME_GENELI);
    isletmeGeneliKapisi();
    // şube-ayrımı: asistan.isletme-geneli
    return { branchId: null, scope: ALL_BRANCHES, label: isletmeGeneli };
  }
  if (raw) {
    const b = physicalBranch(raw, scope, branches, cikti, dil);
    return { branchId: b.id, scope: b.id, label: b.name };
  }
  // Seçili yabancı para birimli şube: para kartı açılmaz (işletme geneli kayıt da o şubenin görünümünden yazılmaz); hazır
  // kartta (PN10) kayıt seçili şubenin kendisine
  paraKartiKapisi(cikti, scope, branches);
  // Etkin kasası olmayan yabancı şube seçiliyse kayıt Türk lirası varsayılanına (işletme geneli) düşmez: kart açılmaz
  if (yabanciParaKapsami(scope, branches)) {
    // para-kapsamı: toplama değil, seçili yabancı şubenin kendisi (kasası varsa kayıt ona; Tümü'nün sorusu soruSubeleri ile)
    const yabanciSecili = tillBranches(branches).find((b) => b.id === scope);
    if (!yabanciSecili) throw new ToolInputError(BASKA_PARA_KAYDI);
    return { branchId: yabanciSecili.id, scope: yabanciSecili.id, label: yabanciSecili.name };
  }
  // "Tümü"nün sorusu ve tek şube kuralı ana para birimindeki kasalarla (P6): yabancı şube "tek şube" sayılmaz
  const physical = soruSubeleri(cikti, branches);
  const d = costBranchDefault(scope, physical);
  if ("ask" in d) {
    const genel = ortakGorunur();
    throw new QuestionError(
      `Panelde “Tümü” seçili ve birden çok şube var; bu kayıt hangi şubenin? Kullanıcıya sor (${physical.map((b) => b.name).join(", ")}${genel ? " ya da işletme geneli" : ""}); kendin seçme.`,
      question("sube", soru.subenin, [...physical.map((b) => option(b.name)), ...(genel ? [option(isletmeGeneli)] : [])]),
    );
  }
  const chosen = physical.find((b) => b.id === d.id);
  if (!chosen) isletmeGeneliKapisi();
  // şube-ayrımı: asistan.isletme-geneli
  return chosen ? { branchId: chosen.id, scope: chosen.id, label: chosen.name } : { branchId: null, scope: ALL_BRANCHES, label: isletmeGeneli };
}
