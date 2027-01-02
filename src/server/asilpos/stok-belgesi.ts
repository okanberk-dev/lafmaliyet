import "server-only";

import { checkAsilposRequest, wrongBranchBody } from "@/lib/asilpos/request";
import {
  AN_ILERI_PAYI_MS,
  arsivBelgeleriCoz,
  DEVIR_SEVIYESI,
  GOVDE_EN_COK,
  govdeCoz,
  imlecCoz,
  KASA_KIMLIGI,
  kasaGonderimi,
  sorguSeviyesi,
  STOK_ISARET_HIZI,
  STOK_OLAY_HIZI,
  STOK_RETRY_AFTER_S,
  STOK_UC_HIZI,
  type BildirimTuru,
  type DurumGovdesi,
  type GecisGovdesi,
  type OlaylarGovdesi,
  type OzetGovdesi,
  type SonucGovdesi,
  type UygulandiGovdesi,
} from "@/lib/perakende/stok-kasa";
import { anSaklanabilir } from "@/lib/perakende/stok-belgesi";
import { createLimiter } from "@/server/auth/rate-limit";
import { getDb, type DB } from "@/server/db";
import { magazaBelgesiniBildir } from "@/server/notify/magaza-belge-push";
import { KasaBelgeHatasi, kasaDurumuYaz, kasaOkutmalariYaz, kasaSonucuYaz, kasaUygulandiYaz } from "@/server/perakende/stok-belgesi";
import { gecisiIsle, uygulananBelgeler } from "@/server/perakende/stok-devir";
import { belgeListesi, kasaOzetiYaz, stokIsareti } from "@/server/perakende/stok-kasa";

import type { EndpointResult } from "./ingest";

/**
 * Mağaza stok belgesinin kasa uçları (KP-46b; sözleşme docs/MAGAZA-STOK-SOZLESME.md, kasadaki eşi AsilPOS deposunun
 * docs/03-ENTEGRASYON.md §4l; not docs/MAGAZA-STOK.md › Kasa uçları). Hepsi yalnız AsilPOS'un imzasıyla (şubenin kasa anahtarı;
 * sorgu imzaya girer), oturumla açılmaz, önbelleğe alınmaz. Denetim sırası: anahtar yok 503, gövde sınırı 413, imza 401,
 * sorgudaki şube anahtarınki değilse 409 `wrong_branch`, hız sınırı 429 + Retry-After (liste ve bildirimler şube başına
 * dakikada 30; olaylar kasa kimliği başına 60), gövde 400 `invalid` + `field` (ya da dizi sınırı 413), gövdedeki şube
 * anahtarınki değilse 409 `wrong_branch`; sonra veri katmanı (tekrar anahtarı her denetimden önce; şube perakende değil 409
 * `perakende_degil`, belge bu şubede yok 404 `belge_yok`, sürüm ya da durum değişti 409 `belge_degisti`, başka kasa 409
 * `baska_kasa`, okutmaya kapalı 409 `belge_kapali`).
 *
 * Şube İMZANIN şubesidir: sorgudaki ve gövdedeki `sube` yalnız denetimdir; başka şubenin belgesi kimliği bilinse de "yok".
 * Sunucu günlüğüne tek satır: anahtarın şubesi, uç, belge, sürüm, sonuç (gövde ve anahtar yazılmaz).
 */

export const stokBelgeLimiter = createLimiter(STOK_UC_HIZI);
export const stokOlayLimiter = createLimiter(STOK_OLAY_HIZI);
export const stokIsaretLimiter = createLimiter(STOK_ISARET_HIZI);

export interface StokUcGirdisi {
  secret: string | null;
  branchId: string | null;
  url: URL;
  body: string;
  timestamp: string | null;
  signature: string | null;
  now?: Date;
}

export interface StokUcSonucu extends EndpointResult {
  headers: Record<string, string>;
  branchId: string | null;
}

type Limiter = { hit(key: string, now?: number): boolean };
type Deps = { db?: DB; limiter?: Limiter };

const sonuc = (status: number, body: Record<string, unknown>, branchId: string | null = null, headers: Record<string, string> = {}): StokUcSonucu => ({ status, body, headers, branchId });
const hizSiniri = (branchId: string) => sonuc(429, { error: "rate_limited" }, branchId, { "Retry-After": String(STOK_RETRY_AFTER_S) });

/** İmza ve sorgudaki şube: geçerse anahtarın şubesi */
function imzaDenetimi(input: StokUcGirdisi, method: "GET" | "POST", maxBytes: number): StokUcSonucu | string {
  const check = checkAsilposRequest({ ...input, method, maxBytes, now: (input.now ?? new Date()).getTime() });
  if (!check.ok) return sonuc(check.status, { error: check.error });
  // yönetici-kapsamı: muaf makine ucu, imzasız istek
  if (input.branchId === null) return sonuc(401, { error: "unauthorized" });
  const wrong = wrongBranchBody(input.url, input.branchId);
  if (wrong) return sonuc(409, wrong, input.branchId);
  return input.branchId;
}

/** Veri katmanının kasaya dönük hatası HTTP yanıtına (sözleşme › Hata kodları) */
function hataYaniti(e: KasaBelgeHatasi, branchId: string): StokUcSonucu {
  switch (e.kod) {
    case "belge_yok":
      return sonuc(404, { error: "belge_yok" }, branchId);
    case "belge_degisti":
      return sonuc(409, { error: "belge_degisti", durum: e.ek.durum, surum: e.ek.surum }, branchId);
    case "invalid":
      return sonuc(400, { error: "invalid", field: String(e.ek.field ?? "govde") }, branchId);
    default:
      return sonuc(409, { error: e.kod }, branchId);
  }
}

/** Günlüğün tek satırı; alanlar sabit kodlar ve sayılar (gövde, anahtar, kişi adı yazılmaz) */
function gunlukSatiri(uc: string, r: StokUcSonucu, ek: { belge?: number; surum?: number; not?: string } = {}): void {
  const b = r.body as { error?: unknown; tekrar?: unknown; field?: unknown };
  const durum = r.status === 200 ? (b.tekrar === true ? "tekrar" : "ok") : String(b.error ?? r.status);
  const alan = r.status === 400 ? ` alan=${String(b.field).replace(/[^\w.-]/g, "?")}` : "";
  console.info(`[asilpos stok ${uc}] anahtar=${r.branchId ?? "-"} durum=${r.status} sonuc=${durum} belge=${ek.belge ?? "-"} surum=${ek.surum ?? "-"}${alan}${ek.not ? ` ${ek.not}` : ""}`);
}

// ---------------------------------------------------------------- Kısa stok sorusu

/**
 * GET /api/panel/pos/stok/isaret?sube= (sözleşme › Kısa stok sorusu): `{ ok: true, stok: { isaret, v }, sonra, suren, simdi }`. Kasa
 * "yeni belge var mı" diye sorar; sıradaki soruya kadar bekleyeceği süreyi (`sonra`, saniye) panel söyler. En sık giden kasa isteği
 * olduğundan kabul edilen soru günlüğe yazılmaz
 */
export async function servePosStokIsareti(input: Omit<StokUcGirdisi, "body">, deps: Deps = {}): Promise<StokUcSonucu> {
  const r = await isaretiSun(input, deps);
  if (r.status !== 200) gunlukSatiri("isaret", r);
  return r;
}

async function isaretiSun(input: Omit<StokUcGirdisi, "body">, deps: Deps): Promise<StokUcSonucu> {
  const on = imzaDenetimi({ ...input, body: "" }, "GET", 0);
  if (typeof on !== "string") return on;
  const now = (input.now ?? new Date()).getTime();
  if (!(deps.limiter ?? stokIsaretLimiter).hit(on, now)) return hizSiniri(on);
  try {
    return sonuc(200, { ok: true, ...(await stokIsareti(on, deps.db ?? getDb(), now)), simdi: new Date().toISOString() }, on);
  } catch (e) {
    if (e instanceof KasaBelgeHatasi) return hataYaniti(e, on);
    throw e;
  }
}

// ---------------------------------------------------------------- Belge listesi

/**
 * GET /api/panel/pos/stok/belgeler?sube=&kasa=&v=&devam= (sözleşme › Belge listesi): `{ v, sube, simdi, isaret, depolar?, belgeler,
 * acik, devam? }` (`depolar` yalnız `v` 3 ve üstünde). Sorgu `v` panelin bildiği seviye, `kasa` kasa kimliği, `devam` önceki
 * sayfanın imleci olmalı (değilse 400 ve alanı)
 */
export async function servePosStokBelgeleri(input: Omit<StokUcGirdisi, "body">, deps: Deps = {}): Promise<StokUcSonucu> {
  const r = await belgeleriSun(input, deps);
  gunlukSatiri("belgeler", r, { not: r.status === 200 ? `belge_sayisi=${(r.body.belgeler as unknown[]).length}${r.body.devam ? " devam=1" : ""}` : undefined });
  return r;
}

async function belgeleriSun(input: Omit<StokUcGirdisi, "body">, deps: Deps): Promise<StokUcSonucu> {
  const on = imzaDenetimi({ ...input, body: "" }, "GET", 0);
  if (typeof on !== "string") return on;
  const branchId = on;
  if (!(deps.limiter ?? stokBelgeLimiter).hit(branchId, (input.now ?? new Date()).getTime())) return hizSiniri(branchId);
  const q = input.url.searchParams;
  const v = sorguSeviyesi(q.get("v"));
  if (v === null) return sonuc(400, { error: "invalid", field: "v" }, branchId);
  if (!q.get("sube")) return sonuc(400, { error: "invalid", field: "sube" }, branchId);
  const kasa = q.get("kasa") ?? "";
  if (!KASA_KIMLIGI.test(kasa)) return sonuc(400, { error: "invalid", field: "kasa" }, branchId);
  const devamHam = q.get("devam");
  const devam = devamHam === null ? null : imlecCoz(devamHam);
  if (devamHam !== null && devam === null) return sonuc(400, { error: "invalid", field: "devam" }, branchId);
  try {
    const l = await belgeListesi(branchId, kasa, devam, deps.db ?? getDb(), v);
    return sonuc(
      200,
      { v, sube: branchId, simdi: new Date().toISOString(), isaret: l.isaret, ...(l.depolar ? { depolar: l.depolar } : {}), belgeler: l.belgeler, acik: l.acik, ...(l.devam ? { devam: l.devam } : {}) },
      branchId,
    );
  } catch (e) {
    if (e instanceof KasaBelgeHatasi) return hataYaniti(e, branchId);
    throw e;
  }
}

// ---------------------------------------------------------------- Uygulanan belgeler

/**
 * GET /api/panel/pos/stok/uygulananlar?sube=&kasa=&v=4&belge=&devam= (sözleşme › Denemenin devri): `{ v, sube, simdi, belgeler,
 * devam? }`. `v` yalnız `DEVIR_SEVIYESI`; `belge` virgülle en çok 100 kimlik, `devam` önceki sayfanın imleci (değilse 400 ve alanı)
 */
export async function servePosUygulananlar(input: Omit<StokUcGirdisi, "body">, deps: Deps = {}): Promise<StokUcSonucu> {
  const r = await uygulananlariSun(input, deps);
  gunlukSatiri("uygulananlar", r, { not: r.status === 200 ? `belge_sayisi=${(r.body.belgeler as unknown[]).length}${r.body.devam ? " devam=1" : ""}` : undefined });
  return r;
}

async function uygulananlariSun(input: Omit<StokUcGirdisi, "body">, deps: Deps): Promise<StokUcSonucu> {
  const on = imzaDenetimi({ ...input, body: "" }, "GET", 0);
  if (typeof on !== "string") return on;
  const branchId = on;
  if (!(deps.limiter ?? stokBelgeLimiter).hit(branchId, (input.now ?? new Date()).getTime())) return hizSiniri(branchId);
  const q = input.url.searchParams;
  const bozuk = (field: string) => sonuc(400, { error: "invalid", field }, branchId);
  if (q.get("v") !== String(DEVIR_SEVIYESI)) return bozuk("v");
  if (!q.get("sube")) return bozuk("sube");
  const kasa = q.get("kasa") ?? "";
  if (!KASA_KIMLIGI.test(kasa)) return bozuk("kasa");
  const belgeHam = q.get("belge");
  const ids = belgeHam === null ? null : arsivBelgeleriCoz(belgeHam);
  if (belgeHam !== null && ids === null) return bozuk("belge");
  const devamHam = q.get("devam");
  const devam = devamHam === null ? null : imlecCoz(devamHam);
  // Bu uçta an veritabanında karşılaştırılır: saklanamayan an sorguyu düşürürdü
  if (devamHam !== null && (devam === null || !anSaklanabilir(new Date(devam.an)))) return bozuk("devam");
  try {
    const l = await uygulananBelgeler(branchId, kasa, ids, devam, deps.db ?? getDb());
    return sonuc(200, { v: DEVIR_SEVIYESI, sube: branchId, simdi: new Date().toISOString(), belgeler: l.belgeler, ...(l.devam ? { devam: l.devam } : {}) }, branchId);
  } catch (e) {
    if (e instanceof KasaBelgeHatasi) return hataYaniti(e, branchId);
    throw e;
  }
}

// ---------------------------------------------------------------- Bildirimler

/**
 * POST /api/panel/pos/stok/belge/sonuc, /durum, /uygulandi, /api/panel/pos/stok/ozet, /api/panel/pos/stok/belge/olaylar,
 * /api/panel/pos/stok/gecis (sözleşme › Bildirimler, Denemenin devri): kabul 200 `{ ok: true, simdi, tekrar }` (olaylarda
 * `{ ok: true, simdi, yazilan, yinelenen }`, geçişte ayrıca `yok` ve `baskaKasa`);
 * aynı tekrar anahtarı ikinci kayıt açmaz
 */
export async function receivePosStokBildirimi(tur: BildirimTuru, input: StokUcGirdisi, deps: Deps = {}): Promise<StokUcSonucu> {
  const ek: { belge?: number; surum?: number; not?: string } = {};
  const r = await bildirimiAl(tur, input, deps, ek);
  gunlukSatiri(tur, r, ek);
  return r;
}

async function bildirimiAl(tur: BildirimTuru, input: StokUcGirdisi, deps: Deps, ek: { belge?: number; surum?: number; not?: string }): Promise<StokUcSonucu> {
  const on = imzaDenetimi(input, "POST", GOVDE_EN_COK[tur]);
  if (typeof on !== "string") return on;
  const branchId = on;
  const now = (input.now ?? new Date()).getTime();
  if (tur !== "olaylar" && !(deps.limiter ?? stokBelgeLimiter).hit(branchId, now)) return hizSiniri(branchId);
  const p = govdeCoz(tur, input.body, branchId);
  if (!p.ok) {
    if (p.hata === "wrong_branch") return sonuc(409, { error: "wrong_branch", sube: p.sube, expected: branchId }, branchId);
    if (p.hata === "too_large") return sonuc(413, { error: "too_large" }, branchId);
    return sonuc(400, { error: "invalid", field: p.field }, branchId);
  }
  const db = deps.db ?? getDb();
  try {
    const g = p.data;
    if ("belge" in g) ek.belge = g.belge;
    if ("surum" in g) ek.surum = g.surum;
    let tekrar: boolean;
    switch (tur) {
      case "sonuc": {
        const d = g as SonucGovdesi;
        ({ tekrar } = await kasaSonucuYaz(branchId, { belge: d.belge, surum: d.surum, kasa: d.kasa, anahtar: d.anahtar, egitim: d.egitim, satirlar: d.satirlar, sayilmayanlar: d.sayilmayanlar, kasadaYok: d.kasadaYok, disarida: d.disarida }, db));
        // Sayım onaya geldi (incelemede): yöneticilere ve mağazanın müdürüne telefon bildirimi (yanıttan sonra, hata
        // fırlatmaz). Aynı sonucun yeniden gönderimi (`tekrar`) bildirmez
        if (!tekrar) magazaBelgesiniBildir({ tur: "sayim", belgeId: d.belge, subeId: branchId });
        break;
      }
      case "durum": {
        const d = g as DurumGovdesi;
        ek.not = `neden=${d.neden}`;
        ({ tekrar } = await kasaDurumuYaz(branchId, { belge: d.belge, surum: d.surum, kasa: d.kasa, anahtar: d.anahtar, neden: d.neden, sayi: d.sayi }, db));
        break;
      }
      case "uygulandi": {
        const d = g as UygulandiGovdesi;
        ({ tekrar } = await kasaUygulandiYaz(
          branchId,
          { belge: d.belge, surum: d.surum, kasa: d.kasa, anahtar: d.anahtar, egitim: d.egitim, an: d.an, uygulanan: d.uygulanan, uygulanmayan: d.uygulanmayan, bakiyeler: d.bakiyeler, depoBakiyeleri: d.depoBakiyeleri },
          db,
        ));
        break;
      }
      case "ozet": {
        const d = g as OzetGovdesi;
        // `an` panel saatine çevrilmiştir: panelin saatinden çok ilerideyse kasanın saati bozuk (kabul edilse özet donardı)
        if (d.an.getTime() > now + AN_ILERI_PAYI_MS) return sonuc(400, { error: "invalid", field: "an" }, branchId);
        ek.not = `neden=${d.neden}${d.egitim ? " egitim=1" : ""} urun=${d.bakiyeler.length}${d.depoBakiyeleri ? ` depo=${d.depoBakiyeleri.length}` : ""}`;
        ({ tekrar } = await kasaOzetiYaz(branchId, d, db));
        break;
      }
      case "gecis": {
        const d = g as GecisGovdesi;
        // Bozuk saatle gelen an, sonraki doğru düzeltmeleri "eski" bırakırdı
        if (d.an.getTime() > now + AN_ILERI_PAYI_MS) return sonuc(400, { error: "invalid", field: "an" }, branchId);
        const o = await gecisiIsle(branchId, d, db);
        ek.not = `neden=${d.neden} belge_sayisi=${d.belgeler.length} duzeltme=${d.duzeltmeler.length} gercek=${o.gercek} duzeltilen=${o.duzeltilen} dondu=${o.dondu}${o.yok.length ? ` yok=${o.yok.length}` : ""}${o.baskaKasa.length ? ` baska_kasa=${o.baskaKasa.length}` : ""}`;
        return sonuc(200, { ok: true, simdi: new Date().toISOString(), tekrar: o.tekrar, yok: o.yok, baskaKasa: o.baskaKasa }, branchId);
      }
      case "olaylar": {
        const d = g as OlaylarGovdesi;
        if (!(deps.limiter ?? stokOlayLimiter).hit(`${branchId}:${d.kasa}`, now)) return hizSiniri(branchId);
        const k = kasaGonderimi(d);
        if (!k) return sonuc(400, { error: "invalid", field: "olaylar" }, branchId);
        const o = await kasaOkutmalariYaz(branchId, { belge: d.belge, kasa: d.kasa, gonderim: k.gonderim, kisiler: k.kisiler }, db);
        ek.not = `yazilan=${o.yazilan} yinelenen=${o.yinelenen}${o.reddedilen ? ` reddedilen=${o.reddedilen}` : ""}`;
        return sonuc(200, { ok: true, simdi: o.simdi, yazilan: o.yazilan, yinelenen: o.yinelenen }, branchId);
      }
    }
    return sonuc(200, { ok: true, simdi: new Date().toISOString(), tekrar }, branchId);
  } catch (e) {
    if (e instanceof KasaBelgeHatasi) return hataYaniti(e, branchId);
    throw e;
  }
}
