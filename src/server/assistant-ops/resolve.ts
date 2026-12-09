import "server-only";

import { ALL_BRANCHES, type BranchRow, type BranchScope, costBranchDefault, tillBranches, toplamaSubeleri } from "@/lib/branches";
import { CIKTI_PARA_SINIFI, yabanciKapsamKapali, type CiktiAdi, type CiktiParaKaydi } from "@/lib/cikti-para";
import { cleanName, foldName, ToolInputError } from "@/lib/mcp/answers/common";

/*
 * İşlem önizlemelerinin ortak çözücüleri (salt okunur; docs/ASISTAN-ISLEMLER.md › Veri talimat değildir). Model kimlik
 * vermez, ad verir: ad sunucunun okuduğu satırlarla eşleşir. Tek eşleşme yoksa kart açılmaz; ToolInputError'un metni
 * asistana döner (adaylarla), asistan kullanıcıya sorar.
 */

/**
 * Adla tek kayıt: önce birebir (büyük / küçük harf, Türkçe harf ve aksan farkı yok), sonra adında geçen. Araç
 * çıktısında kısaltılmış ad ("…" ile biten) başıyla eşleşir. Birden çok aday ya da hiç yoksa ToolInputError.
 */
export function pickByName<T>(rows: readonly T[], query: string, nameOf: (r: T) => string, what: string, hint = ""): T {
  const raw = query.trim();
  const cut = raw.endsWith("…") ? foldName(raw.slice(0, -1)) : null;
  const q = foldName(raw);
  const exact = rows.filter((r) => (cut ? foldName(nameOf(r)).startsWith(cut) : foldName(nameOf(r)) === q));
  if (exact.length === 1) return exact[0];
  const pool = exact.length ? exact : rows.filter((r) => foldName(nameOf(r)).includes(cut ?? q));
  if (pool.length === 1) return pool[0];
  const names = [...new Set(pool.map((r) => cleanName(nameOf(r))))].slice(0, 8);
  if (!pool.length) throw new ToolInputError(`${what} bulunamadı: “${cleanName(raw, 60)}”.${hint ? ` ${hint}` : ""}`);
  throw new ToolInputError(`Birden çok ${what.toLocaleLowerCase("tr-TR")} eşleşti: ${names.join(", ")}. Kullanıcıya hangisi olduğunu sor.`);
}

/** "işletme geneli", "genel", "hepsi" */
const COMPANY_WIDE = new Set(["isletme geneli", "isletme", "genel", "hepsi", "tumu", "tum subeler"]);

/**
 * Kartın şubesi para birimi Türk lirası olmayan şubeyse ve kart tutar taşıyorsa (P6; src/lib/cikti-para.ts) kart açılmaz:
 * ToolInputError'un metni kapalı metindir (tutar yok), asistan kullanıcıya aktarır. Yazım zaten reddedilir (P3,
 * paraAcikOlmali); önizleme de "₺" göstermez
 */
export function paraKartiKapisi(cikti: CiktiAdi, branchId: string | null | undefined, branches: readonly BranchRow[]): void {
  const metin = yabanciKapsamKapali(cikti, branchId, branches);
  if (metin) throw new ToolInputError(metin);
}

/**
 * Kartın "Tümü"deki şube sorusunun şubeleri: tutar taşıyan kartta ana para birimindeki kasalar (P4, P6: toplamaSubeleri),
 * para dışı kartta (vardiya) bütün fiziksel şubeler
 */
function soruSubeleri(cikti: CiktiAdi, branches: readonly BranchRow[]): BranchRow[] {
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
export function physicalBranch(raw: string | undefined, scope: BranchScope, branches: readonly BranchRow[], cikti: CiktiAdi): BranchRow {
  // para-kapsamı: adla arama ve seçili şube bütün fiziksel şubelerde; "Tümü"nün sorusu soruSubeleri ile
  const physical = tillBranches(branches);
  if (raw) {
    const q = foldName(raw);
    const hit = physical.find((b) => b.id === raw || foldName(b.name) === q);
    if (!hit) throw new ToolInputError(`Şube bulunamadı: “${cleanName(raw, 40)}”. Şubeler: ${physical.map((b) => b.name).join(", ")}.`);
    paraKartiKapisi(cikti, hit.id, branches);
    return hit;
  }
  const chosen = physical.find((b) => b.id === scope);
  if (chosen) {
    paraKartiKapisi(cikti, chosen.id, branches);
    return chosen;
  }
  throw new ToolInputError(
    `Panelde “Tümü” seçili; bu kayıt tek bir şubeye yazılır. Kullanıcıya hangi şube olduğunu sor (${soruSubeleri(cikti, branches)
      .map((b) => b.name)
      .join(", ")}); kendin seçme.`,
  );
}

/**
 * Gider ve hatırlatıcının şubesi: fiziksel şube ya da işletme geneli (null; yalnız kullanıcı açıkça "işletme geneli" dediyse).
 * Verilmezse seçili şube; "Tümü"de tek etkin fiziksel şube varsa o, birden çoksa şube belirsizdir (şube ayrımı 1, 2 Aralık
 * 2026; eskiden sessizce işletme geneliydi): kart açılmaz, asistan kullanıcıya sorar. Dönüş: kayıt şubesi (null = işletme
 * geneli) ve yazımın kapsamı.
 */
export function expenseBranch(raw: string | undefined, scope: BranchScope, branches: readonly BranchRow[], cikti: CiktiAdi): { branchId: string | null; scope: BranchScope; label: string } {
  // şube-ayrımı: asistan.isletme-geneli
  if (raw && COMPANY_WIDE.has(foldName(raw))) return { branchId: null, scope: ALL_BRANCHES, label: "İşletme geneli" };
  if (raw) {
    const b = physicalBranch(raw, scope, branches, cikti);
    return { branchId: b.id, scope: b.id, label: b.name };
  }
  // Seçili yabancı para birimli şube: kart açılmaz (işletme geneli kayıt da o şubenin görünümünden yazılmaz)
  paraKartiKapisi(cikti, scope, branches);
  // "Tümü"nün sorusu ve tek şube kuralı ana para birimindeki kasalarla (P6): yabancı şube "tek şube" sayılmaz
  const physical = soruSubeleri(cikti, branches);
  const d = costBranchDefault(scope, physical);
  if ("ask" in d) {
    throw new ToolInputError(
      `Panelde “Tümü” seçili ve birden çok şube var; bu kayıt hangi şubenin? Kullanıcıya sor (${physical.map((b) => b.name).join(", ")} ya da işletme geneli); kendin seçme.`,
    );
  }
  const chosen = physical.find((b) => b.id === d.id);
  // şube-ayrımı: asistan.isletme-geneli
  return chosen ? { branchId: chosen.id, scope: chosen.id, label: chosen.name } : { branchId: null, scope: ALL_BRANCHES, label: "İşletme geneli" };
}
