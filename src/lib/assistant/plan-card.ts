/*
 * Çok adımlı planın kartı ve sonuç iletileri (saf; AS1-4, docs/ASISTAN-ISLEMLER.md § 1.17; tasarım
 * docs/planlar/asistan-2.md § 4.3 ve § 4.6; testi tests/asistan-plan.test.ts). Sıra ve telafi kuralı plan-steps.ts'te;
 * burada yalnız:
 *
 * - Planın tek kartı: adımların kendi kartlarının (her biri tek kartın önizlemesinin yazdığı) birleşimi. Fark ve para
 *   etkisi adım adım kalır: para etkisi her adımın kendi önizlemesinin motorla hesapladığıdır, burada toplanmaz ya da
 *   yeniden hesaplanmaz (bir adımın gideri ötekinin kasasıyla toplanmaz).
 * - Adımın kaç kayıt değiştirdiği (planın 50 kayıt sınırı) ve iki adımın aynı kayda dokunup dokunmadığı (dokunursa ikinci
 *   adımın önizlemesi birincinin yazımını görmez; onayda bayat düşerdi: plan hiç açılmaz). Paylaşılan kayıt da sayılır:
 *   aynı tedarikçinin hesabındaki sayılmamış ödemeye dayanan iki "fatura ödendi" adımı (ikincinin kartı birincinin
 *   harcayacağı parayı yeniden sayardı; ikinci adım bayat düşer, birincisi geri alınırdı).
 * - Bir adımın kartının hesabına giren kaydı plandaki başka adım değiştiriyorsa (ürünün fiyatı ve reçetesindeki
 *   hammaddenin fiyatı) plan açılır, o adımın kartı uyarır: maliyet ve marj şimdiki fiyatla hesaplandı (planReads).
 * - Sonuç ve geri alma iletileri.
 */

import type { Dil } from "@/lib/dil";

import { kartMetin } from "./kart-metin";
import type { OpMoney } from "./op-contract";
import { cariKartMetin } from "./cari-kart-metin";
import { giderKartMetin } from "./gider-kart-metin";
import { gorunumKartMetin } from "./gorunum-kart-metin";
import { gunlukKartMetin } from "./gunluk-kart-metin";
import { stokKartMetin } from "./stok-kart-metin";
import { odemeKartMetin } from "./odeme-kart-metin";
import { onizlemeMetin } from "./onizleme-metin";
import { isOpName, type OpName } from "./op-specs";
import { CONFIRM_AMOUNTS_MAX, confirmAmountsOf, type OpCard, type OpEffect, type OpPlanStepCard, type OpVerify } from "./ops";
import type { PlanRun, PlanUndo } from "./plan-steps";
import { urunKartMetin } from "./urun-kart-metin";

/** Planın kartının sunucunun yazdığı kısmı (kimlik, süre, araç ve not sonra eklenir) */
export type PlanCardBody = Omit<OpCard, "id" | "expiresAt" | "note" | "tool">;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const uniq = <T>(xs: readonly T[]) => [...new Set(xs)];

/** Sıra numaraları (0'dan) → adım numaraları (1'den), sırayla */
const adimlar = (indexes: readonly number[]) => [...indexes].sort((a, b) => a - b).map((i) => i + 1);

/** "1., 2. ve 4. adım" / "steps 1, 2 and 4" */
export const stepList = (indexes: readonly number[], dil: Dil = "tr"): string => kartMetin(dil).plan.adimlar(adimlar(indexes));

/** Yeni kaydın adı, büyük küçük harf ve kenar boşluğu dışında */
const plainName = (v: unknown) => String(v).trim().toLocaleLowerCase("tr");

/** Planın kısa kimliği (kartta ve işlem geçmişinde "plan #…") */
export const planShortId = (id: string) => id.replace(/-/g, "").slice(0, 8);

/**
 * Planın tek kartı. Üstte: kaç adım, adımların başlıkları, şubeler, günler, bütün dış etkiler, planın geri alma yolu ve
 * planın uyarısı. Adımların kendi satırları, para etkisi ve uyarıları `steps`'te (kart adım adım çizer). `dil`: adımların
 * kartlarının dili
 */
export function planCardBody(steps: readonly OpPlanStepCard[], dil: Dil = "tr"): PlanCardBody {
  const m = kartMetin(dil).plan;
  const n = steps.length;
  const last = steps[n - 1];
  const manual = !last.undoable;
  const undo = manual ? m.geriAlElle(n, clip(last.title, 80), last.undo) : m.geriAl;
  const photo = steps.find((s) => typeof s.photoId === "number" && s.photoId > 0)?.photoId ?? null;
  const amounts = steps.flatMap((s, i) => confirmAmountsOf(s).map((a) => ({ label: m.adimdaki(i + 1, a.label), amount: a.amount }))).slice(0, CONFIRM_AMOUNTS_MAX);
  return {
    title: clip(m.baslik(n, steps.map((s) => s.title).join("; ")), 300),
    subject: m.konu(n),
    branch: clip(uniq(steps.map((s) => s.branch).filter(Boolean)).join(", "), 120),
    day: clip(uniq(steps.map((s) => s.day).filter(Boolean)).join(", "), 160),
    lines: [],
    effects: uniq(steps.flatMap((s) => s.effects)) as OpEffect[],
    undo,
    undoable: steps.some((s) => s.undoable),
    warnings: [m.uyari],
    ...(photo ? { photoId: photo } : {}),
    steps: steps.map((s) => ({ ...s })),
    // Yüksek riskli adımların yeniden yazılacak tutarları, adımın sırasıyla (AS1-5, § 4.7); yoksa alan hiç yazılmaz
    ...(amounts.length ? { confirmAmounts: amounts } : {}),
  };
}

/** Bir adımın para etkisi satırları (kartta adımın altında; tek kartınkiyle aynı) */
export const stepMoney = (s: Pick<OpPlanStepCard, "money">): OpMoney[] => (Array.isArray(s.money) ? s.money : []);

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" ? (v as Rec) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * Adımın değiştirdiği kayıt sayısı (planın sınırı PLAN_MAX_RECORDS): toplu vardiyada değişen hücreler, tek kişinin
 * vardiyasında yazılan günler, ötekilerde bir kayıt
 */
export function stepRecords(name: OpName, args: unknown, before: unknown): number {
  const a = rec(args);
  if (name === "vardiya_hucre_yaz") return Math.max(1, arr(a.changes).length);
  if (name === "vardiya_hafta_yaz" || name === "vardiya_hafta_kopyala" || name === "vardiya_gun_bosalt") {
    const old = new Map(arr(rec(before).rows).map((r) => [String(rec(r).ref), arr(rec(r).cells)]));
    let n = 0;
    for (const r of arr(a.rows)) {
      const cells = arr(rec(r).cells);
      const was = old.get(String(rec(r).ref)) ?? [];
      n += cells.filter((c, i) => c !== (was[i] ?? "")).length;
    }
    return Math.max(1, n);
  }
  return 1;
}

/**
 * Adımın dokunduğu kayıtlar (aynı planda iki adım aynı kayda dokunamaz). Yeni kayıt açan işlemlerde (hatırlatıcı, gider,
 * kasadan çıkan, zayi, mal girişi, tedarikçi ödemesi) boş: iki ayrı yeni kayıt birbirini bozmaz. Vardiyada şubenin haftası
 * tek kayıttır (aynı haftayı iki adım yazarsa ikincinin farkı birincinin yazımını görmez)
 */
export function stepKeys(name: OpName, args: unknown): string[] {
  const a = rec(args);
  switch (name) {
    case "urun_tukendi_yap":
    case "urun_satisa_ac":
    case "urun_kapali_tut":
      return [`menu:${String(a.siteMenuId)}`];
    case "parasut_urun_bagla":
      return [`parasut:${String(a.productKey)}`, ...(a.updatePrice === true ? [`hammadde:${String(a.ingredientId)}`] : [])];
    case "hatirlatici_odendi":
    case "hatirlatici_duzenle":
    case "hatirlatici_ertele":
    case "hatirlatici_kapat":
      return [`hatirlatici:${String(a.reminderId)}`];
    // Yeni hatırlatıcı açar, ama aynı giderin ikinci hatırlatıcısı reddedilir: iki adım birbirini göremezdi
    case "sabit_giderden_hatirlatici":
      return [`sabit-gider:${String(a.fixedExpenseId)}`];
    case "fatura_odendi":
    case "fatura_vadesi_ertele":
    case "fatura_vadesi_ayarla":
    case "fatura_kategorisi":
    case "fatura_kontrol_edildi":
    case "faturanin_geldigi_sube":
      return [`fatura:${String(a.invoiceId)}`];
    case "kasadan_alim_gidere_yaz":
    case "kasadan_alim_listeden_cikar":
    case "kasa_satiri_ayri_tut":
      return [`kasa-satiri:${String(a.cashOutId)}`];
    // Tedarikçinin faturasız alımı; hesaptaki parayı harcayan kartın `keys`i ayrıca "cari:<kart>" (preview.ts)
    case "faturasiz_alim_odendi":
    case "faturasiz_alim_ertele":
    case "faturasiz_alim_vadesi":
    case "faturasiz_alim_bekle":
    case "aday_fatura_ayri_alim":
      return [`borc:${String(a.debtId)}`];
    // Öneriyi karara bağlayan kart hammaddenin fiyatını da yazar (`ingredientId`)
    case "hammadde_fiyati_degistir":
    case "hammadde_tahmini":
    case "hammadde_aktiflik":
    case "hammadde_bilgisi_duzenle":
    case "fiyat_onerisini_onayla":
    case "fiyat_onerisini_reddet":
    case "fiyat_kararini_geri_al":
    case "fatura_okut":
    // Fiyat kararı ve bağlama ayın alımını da yazar
    case "alim_yok_isaretle":
      return [`hammadde:${String(a.ingredientId)}`];
    case "parasut_hammadde_degil":
      return [`parasut:${String(a.productKey)}`];
    // Aynı ad ve boy ikinci kez açılmaz: iki adım birbirini göremezdi
    case "urun_ac":
      return [`yeni-urun:${plainName(a.name)}:${String(a.size)}`];
    case "hammadde_ac":
      return [`yeni-hammadde:${plainName(a.name)}`];
    case "urun_fiyati_degistir":
    case "zam_uyarisini_kapat":
      return [`urun:${String(a.productId)}`];
    case "vardiya_hucre_yaz":
    case "vardiya_hafta_yaz":
    case "vardiya_hafta_kopyala":
    case "vardiya_gun_bosalt":
      return [`vardiya:${String(a.branchId)}:${String(a.monday)}`];
    // Kişinin maaş satırı tek kayıttır: aynı kişinin ücreti ve son ayı iki adımda değişmez (ikincinin bordro farkı birincinin yazımını görmezdi)
    case "personel_bitis_ayi":
    case "personel_ucret_degistir":
      return [`personel:${String(a.id)}`];
    // Bir ürünün bekleyen önerisi tek kayıttır: ikinci öneri birincinin yerine geçerdi
    case "recete_degisikligi_oner":
      return [`recete-oneri:${String(a.productId)}`];
    // Şubenin o ayki tek kaleminin sayımı (AS1-6): ikinci adımın bayatlığı birincinin yazımını görmezdi
    case "sayim_miktari":
      return [`sayim:${String(a.branchId)}:${String(a.month)}:${String(a.ingredientId)}`];
    // Ay bazlı ayarın sürümleri tek kayıttır (AS1-6): iki adım aynı ayarı değiştirmez
    case "aylik_ayar_degistir":
      return [`ayar:${String(a.key)}`];
    case "nakit_bakiye":
    case "nakit_tahmin_kalemi":
      return ["nakit-plani"];
    case "hakedis_ay_kaydi":
      return [`hakedis:${String(a.channel)}:${String(a.month)}`];
    case "gelir_gider_hucresi":
      return [`hucre:${String(a.month)}:${String(a.rowKey)}`];
    case "ay_notu":
      return [`ay-notu:${String(a.branchId)}:${String(a.month)}`];
    // Yenisi aynı adla ikinci kez açılmaz: iki adım birbirini göremezdi
    case "sabit_gider_kaydet":
    case "sabit_gider_bitir":
      return [typeof a.id === "number" ? `sabit-gider:${a.id}` : `yeni-gider:${plainName(a.name)}`];
    case "yatirim_kaydi":
      return [typeof a.id === "number" ? `yatirim:${a.id}` : `yeni-yatirim:${plainName(a.name)}`];
    case "kasa_epostasini_yeniden_gonder":
      return [`kasa-epostasi:${String(a.id)}`];
    case "kritik_stok_esigi":
      return [`esik:${String(a.branchId)}:${String(a.ingredientId)}`];
    case "bulgu_yaz":
    case "bulgu_cozuldu":
      return [typeof a.id === "number" ? `bulgu:${a.id}` : `yeni-bulgu:${plainName(a.title)}`];
    // Bir planda bir listenin tek maddesi: liste topluca işaretlenmez
    case "kontrol_maddesi_yanitla":
      return [`kontrol:${String(a.templateId)}:${String(a.day)}`];
    case "kontrol_listesi_ac":
      return [`yeni-liste:${plainName(a.name)}`];
    case "kontrol_listesi_duzenle":
    case "kontrol_listesi_etkinlik":
      return [`liste:${String(a.id)}`];
    case "kontrol_maddesi_kaydet":
      return [typeof a.id === "number" ? `liste-maddesi:${a.id}` : `yeni-madde:${String(a.templateId)}:${plainName(a.label)}`];
    case "kontrol_maddesi_tasi":
      return [`liste-maddesi:${String(a.id)}`, `liste-sirasi:${String(a.templateId)}`];
    case "kontrol_maddesi_geri_ekle":
      return [`liste-maddesi:${String(a.id)}`];
    // Oda tek
    case "karaoke_sayaci_baslat":
    case "karaoke_uzat":
    case "karaoke_bitir":
      return ["karaoke"];
    case "hatirlaticim_kaydet":
    case "hatirlaticim_tamamla":
    case "hatirlaticim_ertele":
      return [typeof a.id === "number" ? `hatirlaticim:${a.id}` : `yeni-hatirlaticim:${plainName(a.title)}:${String(a.dueDate)}`];
    case "site_satislarini_yenile":
      return arr(a.aylar).map((ay) => `site-satis:${String(ay)}`);
    default:
      return [];
  }
}

/** Planın adımı: işlem, çözülmüş bağımsız değişkenler ve önizlemenin verdiği paylaşılan kayıtlar (types.ts › Plan) */
export type PlanStepKeys = { name: OpName; args: unknown; keys?: readonly string[]; touches?: readonly string[]; reads?: readonly string[] };

/** Adımın değiştirdiği bütün kayıtlar: args'tan çıkanlar ve önizlemenin verdikleri (tedarikçinin hesabı) */
const writesOf = (s: PlanStepKeys) => [...new Set([...stepKeys(s.name, s.args), ...(s.keys ?? [])])];

/**
 * Aynı kayda dokunan ilk iki adım (sıra numarası 0'dan) ve kayıt; yoksa null. Tedarikçinin bütün açık kalemlerinden sayan adım
 * (`keys`: "acik:<kart>"), onlardan birini değiştiren adımla (`touches`) da çakışır: kartının tahmini öteki adım yazılınca tutmaz, onaydan sonra bütün plan geri alınırdı
 */
export function planClash(steps: readonly PlanStepKeys[]): { at: [number, number]; key: string; hesap?: true } | null {
  const seen = new Map<string, number>();
  for (const [i, s] of steps.entries()) {
    for (const k of writesOf(s)) {
      const j = seen.get(k);
      if (j !== undefined && j !== i) return { at: [j, i], key: k };
      seen.set(k, i);
    }
  }
  for (const [i, s] of steps.entries())
    for (const k of s.touches ?? []) {
      const j = seen.get(k);
      if (j !== undefined && j !== i) return { at: [Math.min(i, j), Math.max(i, j)], key: k, hesap: true };
    }
  return null;
}

/** Çakışmanın modele dönen metni (plan açılmaz). dil-sabit-blok: model okur */
export function clashMessage(c: { at: [number, number]; key: string; hesap?: true }): string {
  const [a, b] = c.at.map((i) => i + 1);
  if (c.hesap)
    return `${a}. ve ${b}. adım aynı tedarikçinin hesabını değiştiriyor; ödemenin kartı öteki adım yazılınca neyin kapanacağını bilemez. Plan kartı açılmadı: önce birini tek kartla hazırla, onaylanınca ötekini.`;
  if (c.key.startsWith("cari:"))
    return `${a}. ve ${b}. adım aynı tedarikçinin hesabındaki sayılmamış ödemeden sayılacak; ${b}. adımın kartı ${a}. adımın harcayacağı parayı yeniden sayardı. Plan kartı açılmadı: önce birini tek kartla hazırla, onaylanınca ötekini; ya da kullanıcı biri ayrıca ödendi dediyse onu ayricaOdendi ile iste.`;
  return `${a}. ve ${b}. adım aynı kaydı değiştiriyor; ikisini tek adımda birleştir (aynı haftanın vardiyası tek vardiya_hafta_yaz). Plan kartı açılmadı.`;
}

/**
 * Her adım için kartının hesabına giren kaydı değiştiren öteki adımlar (sıra numarası 0'dan; yoksa boş): önce ya da sonra
 * gelmesi fark etmez, planın sonunda o kayıt kartın hesapladığı değerde olmaz
 */
export function planReads(steps: readonly PlanStepKeys[]): number[][] {
  const writes = steps.map(writesOf);
  return steps.map((s, i) => {
    const reads = new Set(s.reads ?? []);
    return reads.size ? writes.flatMap((w, j) => (j !== i && w.some((k) => reads.has(k)) ? [j] : [])) : [];
  });
}

/** Kartın hesabına giren kaydı başka adım değiştiriyor: adımın kartının en üstteki uyarısı */
export function readsWarning(name: OpName, others: readonly number[], dil: Dil = "tr"): string {
  const m = kartMetin(dil).plan;
  return (name === "recete_degisikligi_oner" ? m.okuRecete : name === "urun_fiyati_degistir" ? m.okuFiyat : m.okuGenel)(adimlar(others));
}

// ---------------------------------------------------------------- Sonuç iletileri

/** Planın bütün adımları yapıldı */
export const planDoneMessage = (n: number, dil: Dil = "tr") => kartMetin(dil).plan.yapildi(n);

/** Plan uygulanamadı ya da sonucu belirsiz: hangi adım, neden, neyin uygulanmış kaldığı */
export function planRunMessage(run: Exclude<PlanRun, { status: "done" }>, appliedBefore: number, dil: Dil = "tr"): string {
  const m = kartMetin(dil).plan;
  const k = run.failedAt + 1;
  return run.status === "failed" ? m.yapilamadi(k, run.error, appliedBefore) : m.belirsiz(k, run.error, adimlar(run.stillApplied));
}

/** Kartla geri alınmayan işlemlerin ekrandaki yolu (önizlemenin `undoable: false` kartında yazdığı; preview.ts) */
const ELLE_GERI: Partial<Record<OpName, (m: typeof onizlemeMetin.tr, o: typeof odemeKartMetin.tr, c: typeof cariKartMetin.tr, u: typeof urunKartMetin.tr, g: typeof giderKartMetin.tr, st: typeof stokKartMetin.tr, gn: typeof gunlukKartMetin.tr, go: typeof gorunumKartMetin.tr) => string>> = {
  parasut_urun_bagla: (m) => m.bagla.geriElle,
  tedarikci_odemesi_ekle: (m) => m.tedarikci.geri,
  kasadan_cikan_ekle: (m) => m.kasa.geri,
  harcama_ekle: (m) => m.harcama.geri,
  zayi_ikram_ekle: (m) => m.zayi.geri,
  mal_girisi_ekle: (m) => m.giris.geri,
  personel_ise_giris: (m) => m.personel.giris.geri,
  sayim_miktari: (m) => m.sayim.geriElle,
  // Yazılı vadesi olmayan faturada (yazılı vadede kartın Geri al'ı vardır)
  fatura_vadesi_ertele: (_m, o) => o.vade.geriElle,
  fatura_vadesi_ayarla: (_m, o) => o.vade.geriElle,
  kasadan_alim_gidere_yaz: (_m, o) => o.kasa.geriYaz,
  tedarikci_borcu_ekle: (_m, _o, c) => c.borc.geri,
  faturasiz_alim_odendi: (_m, _o, c) => c.odendi.geriGenel,
  faturasiz_alim_ertele: (_m, _o, c) => c.vade.geriElle,
  faturasiz_alim_vadesi: (_m, _o, c) => c.vade.geriElle,
  faturasiz_alim_bekle: (_m, _o, c) => c.bekle.geri,
  // Zaten kapalı üründe (satıştaki üründe kartın Geri al'ı vardır)
  urun_kapali_tut: (_m, _o, _c, u) => u.kapali.geriElle,
  urun_ac: (_m, _o, _c, u) => u.urunAc.geri,
  hammadde_ac: (_m, _o, _c, u) => u.hammadde.geriAc,
  fiyat_kararini_geri_al: (_m, _o, _c, u) => u.oneri.geriElle,
  fatura_okut: (_m, _o, _c, u) => u.oneri.okutGeri,
  // Önceden değeri olmayan ya da yeni açılan kayıtta (değeri olanda kartın Geri al'ı vardır)
  nakit_bakiye: (_m, _o, _c, _u, g) => g.nakit.bakiyeElle,
  hakedis_ay_kaydi: (_m, _o, _c, _u, g) => g.hakedis.geriElle,
  gelir_gider_hucresi: (_m, _o, _c, _u, g) => g.hucre.geriElle,
  sabit_gider_kaydet: (_m, _o, _c, _u, g) => g.gider.geriElle,
  yatirim_kaydi: (_m, _o, _c, _u, g) => g.yatirim.geriElle,
  kasa_epostasini_yeniden_gonder: (_m, _o, _c, _u, g) => g.eposta.geri,
  kritik_stok_esigi: (_m, _o, _c, _u, _g, st) => st.esik.geriElle,
  kontrol_maddesi_yanitla: (_m, _o, _c, _u, _g, _st, gn) => gn.yanit.geriElle,
  kontrol_maddesi_kaydet: (_m, _o, _c, _u, _g, _st, gn) => gn.madde.geriElle,
  kontrol_maddesi_geri_ekle: (_m, _o, _c, _u, _g, _st, gn) => gn.madde.geriElle,
  karaoke_uzat: (_m, _o, _c, _u, _g, _st, gn) => gn.karaoke.geriElleUzat,
  karaoke_bitir: (_m, _o, _c, _u, _g, _st, gn) => gn.karaoke.geriElleBitir,
  site_satislarini_yenile: (_m, _o, _c, _u, _g, _st, _gn, go) => go.site.geri,
};

/** İşlemin elle geri alma yolu istenen dilde; bilinmiyorsa boş */
export const elleGeriYolu = (tool: string, dil: Dil): string => (isOpName(tool) ? (ELLE_GERI[tool]?.(onizlemeMetin(dil), odemeKartMetin(dil), cariKartMetin(dil), urunKartMetin(dil), giderKartMetin(dil), stokKartMetin(dil), gunlukKartMetin(dil), gorunumKartMetin(dil)) ?? "") : "");

/**
 * Planın Geri al'ının sonucu: geri alınanlar, kartla geri alınmayan son adım, durduğu yer. `dil`: basanın dili, `kartin`:
 * kartın dili. İkisi ayrıysa adımın yolu karttan değil katalogdan yazılır: ileti tek dilde kalır
 */
export function planUndoMessage(r: PlanUndo, steps: readonly Pick<OpPlanStepCard, "tool" | "undo">[], dil: Dil = "tr", kartin: Dil = dil): string {
  const m = kartMetin(dil).plan;
  const yol = (st: Pick<OpPlanStepCard, "tool" | "undo"> | undefined) => (!st ? "" : dil === kartin ? st.undo : elleGeriYolu(st.tool, dil));
  const manual = m.elle(adimlar(r.manual), r.manual.map((i) => yol(steps[i])).filter(Boolean).join(" "));
  if (r.status === "undone") return m.geriAlindi(r.messages.length, manual);
  const stopped = r.stillApplied[r.stillApplied.length - 1];
  return m.geriAlinamadi(stopped + 1, r.error, r.messages.length, adimlar(r.stillApplied), manual);
}

/**
 * Adımların doğrulamaları → planınki: biri tutmadıysa tutmayanlar (farklar "2. adım: …" önekiyle), biri okunamadıysa
 * okunamadı, hepsi tuttuysa tuttu
 */
export function planVerify(steps: readonly (OpVerify | null)[], dil: Dil = "tr"): OpVerify {
  const diffs = steps.flatMap((v, i) => (v?.state === "mismatch" ? v.diffs.map((d) => kartMetin(dil).plan.adimdaki(i + 1, d)) : []));
  if (diffs.length) return { state: "mismatch", diffs };
  if (steps.some((v) => v?.state === "unread" || v?.state === "checking")) return { state: "unread" };
  return { state: "match" };
}
