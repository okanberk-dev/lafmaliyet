/**
 * AsilPOS bağlantı kartı, kasa anahtarı, Uzaktan anahtarı, Silinenler ve geçiş günü uydurma verilerle: her durum, pencere ve
 * bildirim (tests/dil-asilpos-ayar.test.ts). Anahtar ve kurulum kodu hiçbir veride yok; formdaki değer uydurma harflerdir.
 */

import { createElement, type FunctionComponent, type ReactNode } from "react";

import type { AnahtarUyumu, HedefSonucu } from "../../src/lib/asilpos/anahtar-uyumu";
import type { AsilposCardInput, AsilposRejection, AsilposState } from "../../src/lib/asilpos/status";
import type { AnahtarEksigi, UzaktanDurumu } from "../../src/lib/asilpos/uzaktan-anahtari";
import type { Dil } from "../../src/lib/dil";
import type { AsilposBranchData } from "../../src/components/sube-islemleri/kasa-anahtari";
import type { AsilposCardData } from "../../src/server/asilpos/status";

import { dildeCiz } from "./kullanici-cizimleri";
import { coz } from "./sunucu-cizimi";
import { bildirimTaklidi, eylemTaklidi, koy, RET, SUBELER, TAMAM, type Olay, type Parca } from "./sube-cizimleri";

const BUGUN = "2026-11-25";
const AN = "2026-11-24T20:30:00.000Z";
export const ORTAM = { ASILPOS_CLOUD_SECRET: "x", ASILPOS_SITE_SECRET: "x" };

// ---------------------------------------------------------------- Metin üreten işlevler

const ret = (x: Partial<AsilposRejection>): AsilposRejection => ({ at: AN, status: 400, error: "invalid", field: null, date: null, zNo: null, sentZNo: null, clearedAt: null, ...x });

/** Kasanın alabileceği her ret, bilinen ve bilinmeyen alanlarıyla */
export const RETLER: Record<string, AsilposRejection> = {
  "Z çakıştı": ret({ status: 409, error: "z_conflict", date: "2026-11-24", zNo: 41, sentZNo: 42 }),
  "Z çakıştı, no yok": ret({ status: 409, error: "z_conflict", date: "2025-12-30" }),
  "Z çakıştı, gün yok": ret({ status: 409, error: "z_conflict", zNo: 41, sentZNo: 42 }),
  küsurat: ret({ date: "2026-11-24", field: "z.total", reason: "kesir", expected: "KES" }),
  "küsurat, alan ve gün yok": ret({ reason: "kesir", expected: "KES" }),
  sözleşme: ret({ date: "2026-11-24", field: "z.total" }),
  "sözleşme, gövde okunamadı": ret({}),
  "başka şube": ret({ status: 409, error: "wrong_branch", date: "2026-11-24", sube: "east", expected: "marina" }),
  "başka şube, eski kayıt": ret({ status: 409, error: "wrong_branch" }),
  "para birimi": ret({ status: 409, error: "currency_mismatch", date: "2026-11-24", currency: "TRY", expected: "KES" }),
  "para birimi, beklenen yok": ret({ status: 409, error: "currency_mismatch", currency: "TRY" }),
  "para birimi, gönderilen yok": ret({ status: 409, error: "currency_mismatch", date: "2026-11-24", expected: "KES" }),
  "para birimi, ikisi de yok": ret({ status: 409, error: "currency_mismatch" }),
  "panel yazamadı": ret({ status: 500, error: "server_error" }),
  "panel yazamadı, günlü": ret({ status: 500, error: "server_error", date: "2026-11-24" }),
  bilinmeyen: ret({ status: 418, error: "other" }),
  "bilinmeyen, günlü": ret({ status: 418, error: "other", date: "2026-11-24" }),
};

const BOS: AsilposState = { lastOk: null, lastError: null, rejections: {}, unverified: null };
const kart = (x: Partial<AsilposCardInput>): AsilposCardInput => ({ secretProblem: null, secretSource: "panel", secretEnvName: "ASILPOS_SYNC_SECRET", secretLegacy: false, switchDay: null, today: BUGUN, state: BOS, lastDay: null, totalDays: 0, trialDays: 0, missing: [], rejectionDays: {}, ...x });
const SON = { date: "2026-11-24", zNo: 42, receivedAt: AN };
const gunluRet = (ad: string) => ({ [RETLER[ad].date!]: RETLER[ad] });

/** Bağlantının her durumu: anahtar yok ya da kullanılmıyor, geçiş günü yok, ileride, geçmişte; günler, eksik günler, retler */
export const KARTLAR: Record<string, AsilposCardInput> = {
  "hiç kurulmadı": kart({ secretProblem: "missing", secretSource: null }),
  "anahtar yok, eski günler var": kart({ secretProblem: "missing", totalDays: 4 }),
  "anahtar yok, bir eski gün": kart({ secretProblem: "missing", totalDays: 1 }),
  "anahtar kısa": kart({ secretProblem: "short" }),
  "anahtar kısa, eski kurulum": kart({ secretProblem: "short", secretLegacy: true, secretSource: "ortam" }),
  "anahtar sitenin": kart({ secretProblem: "same_as_site" }),
  "anahtar sitenin, eski kurulum": kart({ secretProblem: "same_as_site", secretLegacy: true }),
  "anahtar başka şubenin": kart({ secretProblem: "same_as_other_branch" }),
  "geçiş seçili, anahtar yok": kart({ secretProblem: "missing", switchDay: "2026-11-10", lastDay: SON }),
  "geçiş seçili, anahtar yok, eski kurulum": kart({ secretProblem: "missing", secretLegacy: true, switchDay: "2026-11-10" }),
  "geçiş seçili, anahtar başka şubenin": kart({ secretProblem: "same_as_other_branch", switchDay: "2026-11-10" }),
  "bağlı, gün gelmedi": kart({}),
  "bağlı, deneme": kart({ lastDay: SON, totalDays: 6 }),
  "bağlı, bir deneme günü": kart({ lastDay: { ...SON, date: "2025-12-30" }, totalDays: 1 }),
  "geçiş yarın": kart({ switchDay: "2026-11-26", lastDay: SON, trialDays: 3 }),
  "geçiş ileride": kart({ switchDay: "2026-12-05", trialDays: 1 }),
  "geçiş gelecek yıl": kart({ switchDay: "2027-01-05" }),
  "geçiş bugün": kart({ switchDay: BUGUN }),
  "kasa AsilPOS": kart({ switchDay: "2026-11-10", lastDay: SON, totalDays: 15 }),
  "kasa AsilPOS, deneme günleri": kart({ switchDay: "2026-11-10", lastDay: SON, trialDays: 5 }),
  "kasa AsilPOS, bir deneme günü": kart({ switchDay: "2026-11-10", lastDay: SON, trialDays: 1 }),
  "geçişten beri gelmedi": kart({ switchDay: "2026-11-10", lastDay: { ...SON, date: "2026-11-02" } }),
  "bir gün eksik": kart({ switchDay: "2026-11-10", lastDay: SON, missing: ["2026-11-20"] }),
  "çok gün eksik": kart({ switchDay: "2026-11-01", lastDay: SON, missing: ["2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18"] }),
  "açık ret": kart({ switchDay: "2026-11-10", lastDay: SON, state: { ...BOS, rejections: gunluRet("Z çakıştı") }, rejectionDays: { "2026-11-24": { zNo: 41, lines: 9, receivedAt: "2026-11-24T10:00:00.000Z" } } }),
  "iki açık ret": kart({ state: { ...BOS, rejections: { ...gunluRet("sözleşme"), "2026-11-23": { ...RETLER["başka şube"], date: "2026-11-23" } } } }),
  "ret, bağlantı kapalı": kart({ secretProblem: "missing", state: { ...BOS, rejections: gunluRet("sözleşme") } }),
  "gönderim bekliyor": kart({ state: { ...BOS, rejections: { "2026-11-24": { ...RETLER["Z çakıştı"], clearedAt: "2026-11-25T05:00:00.000Z" } } } }),
  "iki gönderim bekliyor": kart({ state: { ...BOS, rejections: { ...gunluRet("Z çakıştı"), ...gunluRet("Z çakıştı, no yok") } } }),
  "güne bağlanamayan taze ret": kart({ state: { ...BOS, lastError: RETLER["panel yazamadı"] } }),
  "güne bağlanamayan eski ret": kart({ state: { ...BOS, lastError: RETLER["sözleşme, gövde okunamadı"], lastOk: { at: "2026-11-25T01:00:00.000Z", date: "2026-11-24", zNo: 42, lines: 9, counted: true } } }),
  "imzasız istek": kart({ state: { ...BOS, unverified: { count: 1234, lastAt: AN, lastStatus: 401 } } }),
  "imzasız istek, sonra gün geldi": kart({ state: { ...BOS, unverified: { count: 1, lastAt: AN, lastStatus: 413 }, lastOk: { at: "2026-11-25T01:00:00.000Z", date: "2026-11-24", zNo: 42, lines: 9, counted: true } } }),
};

const UZAK: Record<string, HedefSonucu | null> = {
  sınanmadı: null,
  kabul: { durum: "ok", http: 200, anahtar: "simdiki" } as HedefSonucu,
  "önceki değer": { durum: "ok", http: 200, anahtar: "onceki" } as HedefSonucu,
  "kabul, önceki tanımlı": { durum: "ok", http: 200, anahtar: "simdiki", oncekiTanimli: true } as HedefSonucu,
  red: { durum: "red", http: 401 } as HedefSonucu,
  kapalı: { durum: "kapali", http: 503 } as HedefSonucu,
  "sınanamadı, yanıt": { durum: "hata", http: 502 } as HedefSonucu,
  "sınanamadı, ağ": { durum: "hata", http: null } as unknown as HedefSonucu,
};

/** Metin üreten saf işlevlerin her çıktısı (`dil`: okuyanın dili) */
export async function asilposMetinleri(dil: Dil): Promise<Record<string, unknown>> {
  const st = await import("../../src/lib/asilpos/status");
  const kd = await import("../../src/lib/asilpos/kasa-durumu");
  const kg = await import("../../src/lib/asilpos/kasa-guncelleme");
  const au = await import("../../src/lib/asilpos/anahtar-uyumu");
  const sw = await import("../../src/lib/asilpos/switch");
  const { canliBaslik } = await import("../../src/lib/asilpos/kasa-acilis");
  const { silinenSureMetni } = await import("../../src/lib/sube-silme");
  const esle = <A, B>(o: Record<string, A>, f: (x: A) => B) => Object.fromEntries(Object.entries(o).map(([ad, x]) => [ad, f(x)]));
  const durumlar: Parameters<typeof kd.kasaDurumMetni>[0][] = [
    { durum: "yok" },
    { durum: "bekliyor", sonGecerlilik: "2026-12-12T09:00:00.000Z" },
    { durum: "kurulu", sonGun: "2026-11-24", bekleyen: null },
    { durum: "kurulu", sonGun: null, bekleyen: null },
  ];
  const pencere = (o: Partial<Parameters<typeof sw.switchEffects>[0]>) => sw.switchEffects({ branchName: "South", modposNames: ["North"], stockEstimate: true, isTuru: "kafe", ...o, dil } as Parameters<typeof sw.switchEffects>[0]);
  return {
    ret: esle(RETLER, (e) => st.rejectionText(e, BUGUN, dil)),
    silinen: esle({ ...RETLER, "Z çakıştı, silindi": { ...RETLER["Z çakıştı"], clearedAt: AN } }, (e) => (e.error === "z_conflict" ? st.clearedText(e, BUGUN, dil) : null)),
    imzasız: [401, 413].map((lastStatus) => st.unverifiedText({ count: 1234, lastAt: AN, lastStatus }, dil)),
    özet: esle(KARTLAR, (c) => {
      const o = st.asilposCardSummary(c, dil);
      return { renk: o.tone, rozet: o.badge, başlık: o.headline, satırlar: o.lines, not: o.raporNotu, kısa: o.short, uyarı: o.alerts };
    }),
    "kasa durumu": durumlar.map((d) => [kd.kasaDurumMetni(d, dil), kd.yeniKurulumOnayi(d, dil)]),
    uç: esle(UZAK, (r) => [au.durumMetni(r, dil), ...[true, false, undefined].map((d) => au.hedefNotlari(r, d, dil))]),
    "şimdi güncelle": ["istendi", "guncel", "kip", "sabit", undefined].flatMap((sonuc) => [{ sonuc }, { sonuc, surum: "0.125.0" }].map((r) => kg.simdiGuncelleMetni(r, dil))),
    "geçiş günü": ["", "2026-01-01", "2027-06-01", "2026-12-05"].map((d) => sw.switchDayProblem(d, BUGUN, dil)),
    "geçişe kalan": ["2026-11-25", "2026-11-26", "2026-12-05"].map((d) => sw.daysUntilText(d, BUGUN, dil)),
    "geçişin etkileri": { kafe: pencere({}), "eski kasa yok": pencere({ modposNames: [], stockEstimate: false }), "iki eski kasa": pencere({ modposNames: ["North", "West"] }), mağaza: pencere({ isTuru: "perakende" }) },
    canlı: canliBaslik("South", dil),
    "silinen süre": ["2026-11-24T09:00:00.000Z", "2026-10-26T09:00:00.000Z", "2026-10-01T09:00:00.000Z"].map((d) => silinenSureMetni(new Date(d), new Date("2026-11-25T06:30:00.000Z"), dil)),
  };
}

// ---------------------------------------------------------------- Ekranın parçaları

const gun = (date: string, x: object = {}) => ({ date, zNo: 42, zTotal: 12345.5, receipts: 1200, lines: 34, receivedAt: AN, counted: true, ...x });
const veri = (x: Partial<AsilposCardData>): AsilposCardData => ({ ...kart({}), branchId: "marina", days: [], unmatched: [], unmatchedCount: 0, unmatchedIkram: [], unmatchedIkramCount: 0, ...x }) as AsilposCardData;
const ADLAR = [{ posName: "Item One", qty: 12, days: 3 }, { posName: "Item Two", qty: 1, days: 1 }];
const URUNLER = [{ id: 1, name: "Item One", category: "C" }] as never[];
const STORE = "east";
const KAFE = "marina";

/** Ekranın okuduğu kart verisi, şubeye göre (loadAsilposCard yerine) */
let kartVerisi: (id: string) => AsilposCardData = () => veri({});
let uyumState: AnahtarUyumu | null = null;
let sinirli: { anaIsletme: boolean } | null = null;
let istekDil: Dil = "tr";

const URL_ORTAM = { ASILPOS_CLOUD_URL: "https://uzaktan.ornek.com", ASILPOS_SITE_URL: "https://ornek.com" };

/** Sunucunun yerine sahteler; ekran modüllerinden önce çağrılır */
export function asilposTaklitleri(): void {
  koy("server-only", {});
  eylemTaklidi("../../src/server/actions/asilpos", ["deleteAsilposDay", "testAsilposKeys", "saveAsilposSwitchDay"]);
  eylemTaklidi("../../src/server/actions/sales", ["matchAsilposName"]);
  eylemTaklidi("../../src/server/actions/branch-settings", ["saveAsilposSecret"]);
  eylemTaklidi("../../src/server/actions/branches", ["restoreBranch", "purgePreview", "purgeBranch"]);
  bildirimTaklidi();
  koy("../../src/server/dil", { istekDili: async () => istekDil });
  koy("../../src/server/kapsam-kosulu", { kapsamliKisiOf: () => sinirli });
  koy("../../src/server/asilpos/status", {
    loadAsilposCard: async (_db: unknown, id: string) => {
      const v = kartVerisi(id);
      if (!v) throw new Error("okunamadı");
      return v;
    },
  });
  koy("../../src/server/asilpos/anahtar-uyumu", { loadAnahtarUyumuKarti: async (_db: unknown, now: Date, _env?: unknown, dil?: Dil) => uyumKarti(now, dil) });
}

/** loadAnahtarUyumuKarti'nin saf yarısı, uydurma durumla */
async function uyumKarti(now: Date, dil: Dil = "tr") {
  if (!uyumState) return null;
  const a = await import("../../src/lib/asilpos/anahtar-uyumu");
  const sinama = uyumState.sinama;
  return {
    hedefler: a.HEDEFLER.map((hedef) => ({ hedef, ad: a.hedefAdi(hedef, dil), sonuc: sinama?.sonuc[hedef] ?? null, notlar: a.hedefNotlari(sinama?.sonuc[hedef] ?? null, uyumState!.destek[hedef], dil) })),
    sinama,
    eskiDegerlerle: false,
    kasalar: a.kasalarinDurumu(uyumState, "s2", now),
    uyarilar: a.anahtarUyarilari({ state: uyumState, surum: "s2", now, env: { ...ORTAM, ...URL_ORTAM }, kendiAnahtarli: ["East"], dil }),
  };
}

const uyum = (uzaktan: HedefSonucu | null, site: HedefSonucu | null, kasalar: Record<string, string>, destek: AnahtarUyumu["destek"] = {}): AnahtarUyumu =>
  ({
    sinama: uzaktan || site ? { surum: "s2", at: AN, tetik: "elle", sonuc: { ...(uzaktan ? { uzaktan } : {}), ...(site ? { site } : {}) } } : null,
    kasalar: Object.fromEntries(Object.entries(kasalar).map(([id, uygulanan]) => [id, { uygulanan, guncel: "s2", at: AN }])),
    destek,
  }) as unknown as AnahtarUyumu;

type Sunucu = { kart: (id: string) => AsilposCardData; uyum?: AnahtarUyumu | null; sinirli?: { anaIsletme: boolean }; scope?: string; anaAdmin?: boolean; sube?: string; subeler?: typeof SUBELER };

/** Sunucuda çizilen kartlar: Ayarlar › AsilPOS (kasa) ya da `sube` verilince şubenin sayfasındaki kasa durumu */
const SUNUCU: Record<string, Sunucu> = {
  ...Object.fromEntries(
    Object.entries(KARTLAR).flatMap(([ad, k]) => [
      [`kasa durumu, ${ad}`, { sube: STORE, kart: () => veri({ ...k, branchId: STORE, totalDays: Math.max(k.totalDays, 1), days: [gun("2026-11-24", { counted: false })] as never[] }) }],
      [`Ayarlar, ${ad}`, { scope: KAFE, kart: () => veri(k) }],
    ]),
  ),
  "kasa durumu okunamadı": { sube: STORE, kart: () => null as never },
  "Ayarlar okunamadı": { scope: KAFE, kart: () => null as never },
  "Ayarlar, başka şube seçili": { scope: "tuzla", kart: () => veri({}) },
  "Ayarlar, başka şube seçili, iki kasa": { scope: "tuzla", kart: () => veri({}), subeler: [...SUBELER.slice(0, 2), { ...SUBELER[1], id: "south2", name: "South Two" }] },
  "Ayarlar, günler ve bağlanmayan adlar": {
    scope: KAFE,
    anaAdmin: true,
    kart: () => veri({ switchDay: "2026-11-10", lastDay: SON, totalDays: 40, days: [gun("2026-11-24"), gun("2026-11-09", { counted: false })] as never[], unmatched: ADLAR, unmatchedCount: 14, unmatchedIkram: ADLAR, unmatchedIkramCount: 2 }),
  },
  "Ayarlar, bağlanmayan adlar, geçiş yok": { scope: KAFE, kart: () => veri({ unmatched: ADLAR, unmatchedCount: 2, unmatchedIkram: ADLAR, unmatchedIkramCount: 1200 }) },
  "Ayarlar, sınırlı yönetici, bağlanmayan adlar": { scope: KAFE, sinirli: { anaIsletme: false }, kart: () => veri({ unmatched: ADLAR, unmatchedCount: 14 }) },
  "Ayarlar, Tümü, yabancı kasa da var": { scope: "hepsi", uyum: uyum(null, null, {}), kart: (id) => veri({ branchId: id, days: [gun("2026-11-24")] as never[], unmatchedCount: 3, unmatched: ADLAR }) },
  "anahtarlar uyumlu": { scope: KAFE, uyum: uyum(UZAK.kabul, UZAK["kabul, önceki tanımlı"], { marina: "s2" }, { uzaktan: true, site: false }), kart: () => veri({}) },
  "anahtarlar, uçlar reddediyor": { scope: KAFE, uyum: uyum(UZAK.red, UZAK.kapalı, { marina: "s2", tuzla: "s2" }, { uzaktan: true }), kart: () => veri({}) },
  "anahtarlar, kasa bekliyor": { scope: KAFE, uyum: uyum(UZAK.red, UZAK.red, { marina: "s1", tuzla: "s1", east: "s1" }, { site: true }), kart: () => veri({}) },
  "anahtarlar, panelinki eski": { scope: KAFE, uyum: uyum(UZAK["önceki değer"], UZAK["sınanamadı, ağ"], { marina: "s2", tuzla: "s1" }), kart: () => veri({}) },
};

/** Sunucu kartının çizimi, istenen dilde */
export async function sunucuCizimleri(): Promise<Record<string, (dil: Dil) => Promise<string>>> {
  const { AsilposCard } = await import("../../src/app/panel/ayarlar/asilpos-card");
  const { SubeKasaDurumu } = await import("../../src/app/panel/subeler/[id]/kasa-durumu");
  const { DilKoku } = await import("../../src/components/dil/dil-koku");
  return Object.fromEntries(
    Object.entries(SUNUCU).map(([ad, x]) => [
      ad,
      async (dil: Dil) => {
        istekDil = dil;
        kartVerisi = x.kart;
        uyumState = x.uyum ?? null;
        sinirli = x.sinirli ?? null;
        const el = x.sube
          ? // Şubenin sayfası çevrilmiş bölümün içindedir (page.tsx DilKoku)
            createElement(DilKoku, null, createElement(SubeKasaDurumu as unknown as FunctionComponent<object>, { branchId: x.sube, now: new Date() } as object))
          : createElement(AsilposCard as unknown as FunctionComponent<object>, { products: URUNLER, scope: x.scope ?? KAFE, branches: x.subeler ?? SUBELER, anaAdmin: x.anaAdmin ?? false } as object);
        // Çevresi hep Türkçe (Ayarlar sayfası gibi): dili kartın kendisi verir
        return dildeCiz("tr", (await coz(el)) as ReactNode, { yol: "/panel/ayarlar" });
      },
    ]),
  );
}

const anahtar = (x: Partial<AsilposBranchData> = {}): AsilposBranchData => ({ branchId: STORE, switchDay: null, stored: "saved", source: "panel", problem: null, envName: "ASILPOS_SYNC_SECRET", sourceModpos: false, till: true, legacy: false, ...x });
const uzaktan = (eksik: AnahtarEksigi, ad: string | null = "ASILPOS_CLOUD_SECRET_EAST"): UzaktanDurumu => ({ durum: "bekliyor", ad, eksik });
const ETKI = (dil: Dil, isTuru: string) => import("../../src/lib/asilpos/switch").then((m) => m.switchEffects({ branchName: "South", modposNames: ["North"], stockEstimate: true, isTuru, dil } as Parameters<typeof m.switchEffects>[0]));

export async function asilposParcalari(): Promise<Record<string, Parca>> {
  const { AsilposBranchCard, AsilposOldSecretCard } = await import("../../src/components/sube-islemleri/kasa-anahtari");
  const { UzaktanAnahtariNotu } = await import("../../src/components/sube-islemleri/uzaktan-anahtari");
  const { GeriAlDugmesi, KaliciSilDugmesi } = await import("../../src/components/sube-islemleri/silinenler");
  const { AsilposSwitchDayForm } = await import("../../src/components/sube-islemleri/gecis-gunu");
  const { AsilposDayDelete, AsilposKeyTest, AsilposUnmatchedList } = await import("../../src/app/panel/ayarlar/asilpos-client");
  const { canliBaslik } = await import("../../src/lib/asilpos/kasa-acilis");
  const etki = { tr: { kafe: await ETKI("tr", "kafe"), magaza: await ETKI("tr", "perakende") }, en: { kafe: await ETKI("en", "kafe"), magaza: await ETKI("en", "perakende") } };
  const p = (bilesen: unknown, props: (dil: Dil) => object): Parca => ({ bilesen, props }) as unknown as Parca;
  const kartP = (data: AsilposBranchData, ek: object | ((dil: Dil) => object) = {}) => p(AsilposBranchCard, (dil) => ({ data, ...(typeof ek === "function" ? ek(dil) : ek) }));
  const gecis = (x: object, tur: "kafe" | "magaza" = "kafe") => p(AsilposSwitchDayForm, (dil) => ({ branchId: STORE, effects: etki[dil][tur], value: null, today: BUGUN, min: "2026-10-01", max: "2027-02-23", linked: true, ...x }));
  const out: Record<string, Parca> = {
    "anahtar, konsol, canlı": kartP(anahtar(), (dil) => ({ yer: "konsol", canli: canliBaslik("East", dil) })),
    "anahtar, konsol, yok": kartP(anahtar({ stored: "none", source: null, problem: "missing" }), { yer: "konsol" }),
    "anahtar, konsol, eski kurulum": kartP(anahtar({ stored: "saved", legacy: true }), { yer: "konsol" }),
    "anahtar, konsol, eski kasa, deneme": kartP(anahtar({ sourceModpos: true, till: false }), { yer: "konsol" }),
    "anahtar, panel, asıl yönetici": kartP(anahtar({ switchDay: "2026-11-10", yabanci: { gecisUrl: "https://ornek.com/yonetim" } }), { konsolUrl: "https://ornek.com/yonetim" }),
    "anahtar, panel, geçiş günü yok": kartP(anahtar({ yabanci: { gecisUrl: "https://ornek.com/yonetim" } }), { konsolUrl: "https://ornek.com/yonetim" }),
    "anahtar, panel, öbür yönetici": kartP(anahtar({ yabanci: { gecisUrl: null } })),
    "anahtar, panel, kafe": kartP(anahtar({ branchId: KAFE, legacy: true, source: "ortam", stored: "none", switchDay: "2026-11-10", menuKaynagi: "Menu" })),
    "anahtar, panel, eski kasa, sayılıyor": kartP(anahtar({ sourceModpos: true })),
    "anahtar, panel, eski kasa, deneme": kartP(anahtar({ sourceModpos: true, till: false })),
    "eski anahtar, konsol": p(AsilposOldSecretCard, () => ({ branchId: STORE, yer: "konsol" })),
    "eski anahtar, panel": p(AsilposOldSecretCard, () => ({ branchId: STORE, konsolUrl: "https://ornek.com/yonetim" })),
    "eski anahtar, öbür yönetici": p(AsilposOldSecretCard, () => ({ branchId: STORE })),
    "Uzaktan, şubenin anahtarı": p(UzaktanAnahtariNotu, () => ({ uzaktan: { durum: "sube", ad: "ASILPOS_CLOUD_SECRET_EAST" }, ekran: "sube" })),
    "Uzaktan, adı yok": p(UzaktanAnahtariNotu, () => ({ uzaktan: uzaktan("yok", null), ekran: "sube" })),
    "geri al": p(GeriAlDugmesi, () => ({ id: STORE, name: "East" })),
    "kalıcı sil": p(KaliciSilDugmesi, () => ({ id: STORE, name: "East" })),
    "geçiş günü, boş": gecis({}),
    "geçiş günü, dolu": gecis({ value: "2026-11-10" }),
    "geçiş günü, dolu, bağlantı yok": gecis({ value: "2026-11-10", linked: false }),
    "geçiş günü, mağaza": gecis({}, "magaza"),
    "gün sil, metinli": p(AsilposDayDelete, () => ({ branchId: STORE, date: "2026-11-24", zNo: 41, lines: 34, label: "X" })),
    "gün sil": p(AsilposDayDelete, () => ({ branchId: STORE, date: "2026-11-24", zNo: 41, lines: 1 })),
    "anahtarları sına": p(AsilposKeyTest, () => ({})),
    "bağlanmayan adlar": p(AsilposUnmatchedList, () => ({ items: ADLAR, more: 4, products: URUNLER })),
    "bağlanmayan ikram": p(AsilposUnmatchedList, () => ({ items: ADLAR, more: 1, products: URUNLER, ikram: true })),
  };
  for (const problem of ["missing", "short", "same_as_site", "same_as_other_branch"] as const) {
    out[`anahtar, panel, ${problem}`] = kartP(anahtar({ problem }));
    out[`anahtar, okunamıyor, ${problem}`] = kartP(anahtar({ problem, stored: "unreadable", legacy: problem === "missing" }), { yer: "konsol" });
  }
  for (const eksik of ["yok", "kisa", "ortakla-ayni", "baska-subeyle-ayni"] as const) for (const ekran of ["kurulum", "sube"] as const) out[`Uzaktan, ${eksik}, ${ekran}`] = p(UzaktanAnahtariNotu, () => ({ uzaktan: uzaktan(eksik), ekran }));
  return out;
}

/** Uydurma form değeri: anahtar değildir, uzunluk kuralını geçer */
const UYDURMA = "x".repeat(40);
const onizle = (x: object) => TAMAM({ id: STORE, name: "East", engeller: [], silinecek: [], bosaltilacak: [], birakilacakFoto: 0, ...x });

export function asilposOlaylari(): Record<string, Olay> {
  const sor = (n: number) => async (d: Parameters<Olay[1]>[0]) => {
    d.bas(n);
    await d.s.bekle();
    await d.parolayla();
  };
  const adYaz = (n: number, ad: string) => async (d: Parameters<Olay[1]>[0]) => {
    d.bas(0);
    await d.s.bekle();
    d.yaz(`kalici-ad-${STORE}`, ad);
    d.pencerede(n);
  };
  const gecisYaz = (gun: string, bas = true) => async (d: Parameters<Olay[1]>[0]) => {
    d.yaz(`asilpos-gecis-${STORE}`, gun);
    if (!bas) return;
    d.bas(0);
    await d.s.bekle();
    d.pencerede(1);
  };
  const kaydet = async (d: Parameters<Olay[1]>[0]) => {
    d.yaz("asilpos-anahtar", UYDURMA);
    await sor(0)(d);
  };
  return {
    "anahtar kaydet": ["anahtar, konsol, canlı", kaydet, TAMAM({ saved: true })],
    "anahtar kaydet, ret": ["anahtar, konsol, yok", kaydet, RET],
    "anahtar kısa yazıldı": ["anahtar, konsol, yok", (d) => d.yaz("asilpos-anahtar", "x")],
    "anahtar sil": ["anahtar, konsol, canlı", sor(1), TAMAM({ saved: false })],
    "anahtar sil, eski kurulum": ["anahtar, konsol, eski kurulum", sor(1), TAMAM({ saved: false })],
    "eski anahtar sil": ["eski anahtar, konsol", sor(0), TAMAM({ saved: false })],
    "eski anahtar sil, ret": ["eski anahtar, konsol", sor(0), RET],
    "geri al": ["geri al", (d) => (d.bas(0), d.onayla()), TAMAM({})],
    "geri al, ret": ["geri al", (d) => (d.bas(0), d.onayla()), RET],
    "kalıcı sil penceresi, engelli": ["kalıcı sil", (d) => d.bas(0), onizle({ engeller: [{ metin: "Blocked", sayi: 2 }] })],
    "kalıcı sil penceresi, okunamadı": ["kalıcı sil", (d) => d.bas(0), RET],
    "kalıcı sil": ["kalıcı sil", adYaz(1, "east"), onizle({ silinecek: [{ tablo: "expenses", sayi: 3 }, { tablo: "counts", sayi: 1 }], bosaltilacak: [{ tablo: "users", sayi: 2 }], birakilacakFoto: 5 })],
    "kalıcı sil, bir kayıt": ["kalıcı sil", adYaz(1, "east"), onizle({ silinecek: [{ tablo: "expenses", sayi: 1 }], bosaltilacak: [{ tablo: "users", sayi: 1 }], birakilacakFoto: 1 })],
    "kalıcı sil, ad tutmuyor": ["kalıcı sil", adYaz(1, "West"), onizle({ silinecek: [{ tablo: "expenses", sayi: 3 }] })],
    "geçiş günü kaydet": ["geçiş günü, boş", gecisYaz("2026-11-20"), TAMAM({ change: "Change" })],
    "geçiş günü kaydet, ileride": ["geçiş günü, dolu, bağlantı yok", gecisYaz("2026-12-05"), TAMAM({ change: null })],
    "geçiş günü kaydet, mağaza": ["geçiş günü, mağaza", gecisYaz("2026-10-20"), RET],
    "geçiş günü geçersiz": ["geçiş günü, boş", gecisYaz("2027-06-01", false)],
    "geçiş günü çok erken": ["geçiş günü, boş", gecisYaz("2026-01-01", false)],
    "geçiş günü boşaltıldı": ["geçiş günü, dolu", gecisYaz("", false)],
    "geçiş günü kaldır": ["geçiş günü, dolu", async (d) => (d.bas(0), await d.s.bekle(), d.pencerede(1)), TAMAM({ change: "Change" })],
    "gün sil": ["gün sil", async (d) => (d.s.tek((e) => typeof e.props.onClick === "function").props.onClick as () => void)(), TAMAM({ zNo: 41, lines: 1 })],
    "gün sil, onayla": ["gün sil, metinli", sor(0), TAMAM({ zNo: 41, lines: 34 })],
    "gün sil, bir satır": ["gün sil, metinli", sor(0), TAMAM({ zNo: 41, lines: 1 })],
    "gün sil, ret": ["gün sil, metinli", sor(0), RET],
    "anahtarları sına, uyumlu": ["anahtarları sına", (d) => d.bas(0), TAMAM({ ok: true, panelEski: false, ozet: "Summary" })],
    "anahtarları sına, panelinki eski": ["anahtarları sına", (d) => d.bas(0), TAMAM({ ok: false, panelEski: true, ozet: "Summary" })],
    "anahtarları sına, uyuşmuyor": ["anahtarları sına", (d) => d.bas(0), TAMAM({ ok: false, panelEski: false, ozet: "Summary" })],
    "anahtarları sına, ret": ["anahtarları sına", (d) => d.bas(0), RET],
    ...Object.fromEntries(
      (["bağlanmayan adlar", "bağlanmayan ikram"] as const).flatMap((ad) =>
        [{ productId: 1, isService: false }, { productId: null, isService: true }].map((v): [string, Olay] => [
          `${ad}, ${v.isService ? "hizmet" : "ürün"}`,
          [
            ad,
            async (d) => {
              d.bas(0);
              await d.s.bekle();
              (d.s.tek((e) => typeof e.props.onPick === "function").props.onPick as (x: object) => void)(v);
            },
            TAMAM({ others: 1200 }),
          ],
        ]),
      ),
    ),
  };
}
