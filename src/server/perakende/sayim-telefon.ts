import "server-only";

import { createHash } from "node:crypto";

import { eq } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import { tumuMu } from "@/lib/branches";
import { cozHata } from "@/lib/dil/hata";
import { magazaHata } from "@/lib/perakende/hata-metin";
import {
  olayDenetle,
  SAYIM_GOVDE_EN_COK,
  SAYIM_ISTEK_HATALARI,
  SAYIM_SON_OKUTMA,
  SAYIM_SOZLESME_SURUMU,
  sayimZarfiSemasi,
  type SayimHataYaniti,
  type SayimIstekHatasi,
  type SayimOlaySonucu,
  type SayimOlayYaniti,
} from "@/lib/perakende/sayim-ucu";
import { cihazAdiOf } from "@/lib/perakende/sayim-onay";
import type { SozlukYaniti } from "@/lib/perakende/sayim-sozluk";
import { BELGE_KAPALI, BELGE_TURLERI, OKUTMA_RED_NEDENLERI, okutmaBarkodu, type OkutmaGirdisi, type OkutmaRedNedeni } from "@/lib/perakende/stok-belgesi";
import { can, isAdmin } from "@/lib/roles";
import { isTuruOf } from "@/lib/sube-tipi";
import { tasiniyorMetin } from "@/lib/tasiniyor-metin";
import { KAPSAM_METINLERI } from "@/lib/yonetici-kapsami";
import { getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { getDb, schema as s } from "@/server/db";
import { tasiniyorMu, tasiniyorYaniti } from "@/server/db/tasiniyor";
import { istekDili } from "@/server/dil";
import { okutmaSonrasiBildir } from "@/server/notify/magaza-belge-push";
import { sameOrigin } from "@/server/same-origin";
import { UserError } from "@/server/user-error";

import { magazaKisisiOf, magazayiGorur } from "./kisi";
import {
  adetDuzelt,
  BELGE_YOK,
  belgeDurumu,
  gonderiminToplamlari,
  okutmalariYaz,
  sayimBasligi,
  sayimDurumu,
  sayimSozlugu,
  sayimStokKodlari,
  STOK_BASKA_SUBE,
  STOK_KAPALI,
  STOK_PERAKENDE_DEGIL,
  STOK_SUBE_KAPALI,
  STOK_SUBESIZ,
  STOK_TUMU,
  STOK_YETKI_YOK,
  type StokKisisi,
} from "./stok-belgesi";

/*
 * Telefonun sayım uçları (KP-48a; sözleşme docs/MAGAZA-STOK.md › Telefonun okutma ucu): oturumla açılır (yol işleyicisi,
 * proxy'nin dışında; oturumu kendisi okur), `stok.say` ister, POST yalnız panelin kendi sayfasından (Origin = Host). İş
 * kuralı veri katmanında (src/server/perakende/stok-belgesi.ts okutmalariYaz, adetDuzelt): burada yalnız zarf, kapı ve
 * yanıtın biçimi.
 *
 * Kapı sırası: oturum → yetki → şube (yalnız şubeler tablosu: kafe şubesinde `perakende_degil`, mağaza tablolarına hiç
 * gidilmez) → belge (bu şubenin olmalı; başka şubenin belgesi `belge_yok`). Mal kabul ve stok çıkışı da aynı uçlarla okutulur
 * (KP-49; sözleşme aynı, GET belge yanıtının başlığına yalnız `tur` eklendi). Kör sayım: yanıtlarda beklenen, fark, stok ve
 * kasanın sonucu yok; yalnız sayılan.
 */

export const NO_STORE = { "Cache-Control": "no-store" } as const;

const HATA_METNI: Record<SayimIstekHatasi, string> = {
  oturum_yok: magazaHata.tr.telefon.oturumYok,
  yetki_yok: magazaHata.tr.telefon.yetkiYok,
  gecersiz: magazaHata.tr.telefon.gecersiz,
  cok_buyuk: magazaHata.tr.telefon.buyuk,
  sube_yok: magazaHata.tr.telefon.subeYok,
  perakende_degil: STOK_PERAKENDE_DEGIL,
  stok_kapali: STOK_KAPALI,
  sube_kapali: STOK_SUBE_KAPALI,
  belge_yok: BELGE_YOK,
  baska_kullanici: magazaHata.tr.telefon.baskaKullanici,
};

/** Telefonun ekranı kodu kendi dilinde yazar (sayim-metin.ts › redMetni); `metin` kodu tanımayan eski sekme içindir, isteğin dilinde */
async function hataYaniti(hata: SayimIstekHatasi, metin: string): Promise<Response> {
  const govde: SayimHataYaniti = { hata, metin: cozHata(metin, await istekDili()) };
  return Response.json(govde, { status: SAYIM_ISTEK_HATALARI[hata], headers: NO_STORE });
}

class KapiHatasi extends Error {
  constructor(
    readonly kod: SayimIstekHatasi,
    metin?: string,
  ) {
    super(metin ?? HATA_METNI[kod]);
  }
}

/** Veri katmanının doğal cümlesi → ucun kodu (bilinmeyen cümle `gecersiz`, metniyle) */
function koduOf(e: UserError): KapiHatasi {
  const m = e.message;
  if (m === BELGE_YOK || m === STOK_BASKA_SUBE) return new KapiHatasi("belge_yok");
  if (m === STOK_PERAKENDE_DEGIL) return new KapiHatasi("perakende_degil");
  if (m === STOK_KAPALI) return new KapiHatasi("stok_kapali");
  if (m === STOK_SUBE_KAPALI) return new KapiHatasi("sube_kapali");
  if (m === STOK_TUMU) return new KapiHatasi("sube_yok");
  if (m === STOK_YETKI_YOK || m === STOK_SUBESIZ) return new KapiHatasi("yetki_yok");
  return new KapiHatasi("gecersiz", m);
}

interface Kapi {
  kisi: StokKisisi;
  subeId: string;
}

/**
 * Oturum, yetki ve şube. Müdür ve personel yalnız kendi şubesi (başka şube istenirse belge yok sayılır); yönetici seçtiği
 * şube, şubelerle sınırlı yönetici yalnız kendi şubeleri. Şubenin satırı yalnız şubeler tablosundan okunur: kafe şubesi burada durur
 */
async function kapi(sube: unknown, yazim: boolean): Promise<Kapi> {
  const me = await getCurrentUser();
  if (!me) throw new KapiHatasi("oturum_yok");
  if (kapsamKapisi(me, "sube")) throw new KapiHatasi("yetki_yok", KAPSAM_METINLERI.tr.API);
  if (!can(me.role, "stok.say")) throw new KapiHatasi("yetki_yok");
  // yönetici-kapsamı: muaf şubesiz personelin kuralı; sınırlı yöneticinin hep açık şubesi var (oturum)
  if (!isAdmin(me.role) && !me.branchId) throw new KapiHatasi("yetki_yok", STOK_SUBESIZ);
  if (typeof sube !== "string" || !sube || tumuMu(sube) || sube.length > 64) throw new KapiHatasi("sube_yok");
  const kisi = magazaKisisiOf(me);
  if (!magazayiGorur(kisi, sube)) throw new KapiHatasi("belge_yok");
  const [b] = await getDb()
    .select({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, businessType: s.branches.businessType, features: s.branches.features })
    .from(s.branches)
    .where(eq(s.branches.id, sube));
  if (!b) throw new KapiHatasi("sube_yok");
  if (isTuruOf(b.businessType) !== "perakende") throw new KapiHatasi("perakende_degil");
  if (!hasFeature(b, "stok")) throw new KapiHatasi("stok_kapali");
  if (yazim && !b.active) throw new KapiHatasi("sube_kapali");
  return { kisi, subeId: b.id };
}

async function kapiyla(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    // Panel taşınıyor: okutmalar telefonda bekler, sonra yeniden gönderilir
    if (tasiniyorMu(e)) return tasiniyorYaniti(e, { hata: "sunucu", metin: tasiniyorMetin(await istekDili()).ileti })!;
    if (e instanceof KapiHatasi) return await hataYaniti(e.kod, e.message);
    if (e instanceof UserError) {
      const k = koduOf(e);
      return await hataYaniti(k.kod, k.message);
    }
    console.error("[mağaza sayım] yazılamadı:", e instanceof Error ? e.name : "hata");
    return Response.json({ hata: "sunucu", metin: cozHata(magazaHata.tr.telefon.sunucu, await istekDili()) }, { status: 500, headers: NO_STORE });
  }
}

// ---------------------------------------------------------------- POST olaylar

const RED_KODLARI = new Map(Object.entries(OKUTMA_RED_NEDENLERI).map(([k, v]) => [v as string, k as OkutmaRedNedeni]));

/** Okutma ve düzeltme gönderimi (POST /api/magaza/sayim/olaylar) */
export async function olaylariAl(request: Request): Promise<Response> {
  return kapiyla(async () => {
    if (!sameOrigin(request)) throw new KapiHatasi("yetki_yok", magazaHata.tr.telefon.koken);
    if (Number(request.headers.get("content-length") ?? 0) > SAYIM_GOVDE_EN_COK) throw new KapiHatasi("cok_buyuk");
    const metin = await request.text();
    if (metin.length > SAYIM_GOVDE_EN_COK) throw new KapiHatasi("cok_buyuk");
    let ham: unknown;
    try {
      ham = JSON.parse(metin);
    } catch {
      throw new KapiHatasi("gecersiz");
    }
    const olaySayisi = Array.isArray((ham as { olaylar?: unknown })?.olaylar) ? (ham as { olaylar: unknown[] }).olaylar.length : 0;
    if (olaySayisi > 200) throw new KapiHatasi("cok_buyuk", magazaHata.tr.belge.okutma.cok(200));
    const p = sayimZarfiSemasi.safeParse(ham);
    if (!p.success || (!p.data.olaylar && !p.data.duzeltme) || Number.isNaN(new Date(p.data.gonderim).getTime())) throw new KapiHatasi("gecersiz");
    const z = p.data;
    const { kisi, subeId } = await kapi(z.sube, true);
    if (z.kisi !== kisi.id) throw new KapiHatasi("baska_kullanici");
    await sayimBasligi(kisi, z.belge, subeId, undefined, BELGE_TURLERI);

    const sonuclar: SayimOlaySonucu[] = [];
    const urunIds = new Set<number>();
    const barkodlar = new Set<string>();
    // Cihaz adı telefondan (modeli bilen tarayıcı); yoksa tarayıcının tanıtımından ("Android telefon", "iPhone"). Kuyruk sayısı
    // isteğe bağlı (KP-48b): Bitir'in "hâlâ okutuyor olabilir" uyarısı için
    const ortak = { cihaz: z.cihaz, cihazAdi: z.cihazAdi ?? cihazAdiOf(request.headers.get("user-agent")), gonderim: z.gonderim };
    const secenek = { kuyrukta: z.kuyrukta ?? null };
    if (z.olaylar) {
      const gecerli: OkutmaGirdisi[] = [];
      const gorulen = new Set<string>();
      for (const o of z.olaylar) {
        const d = olayDenetle(o);
        if (!d.ok) {
          if (d.id) sonuclar.push({ id: d.id, durum: "reddedildi", kod: d.kod });
          continue;
        }
        const id = d.olay.id.toLowerCase();
        if (gorulen.has(id)) {
          sonuclar.push({ id: d.olay.id, durum: "yinelenen" });
          continue;
        }
        gorulen.add(id);
        gecerli.push(d.olay);
      }
      if (gecerli.length) {
        const asil = new Map(gecerli.map((o) => [o.id.toLowerCase(), o.id]));
        try {
          const r = await okutmalariYaz(kisi, z.belge, { ...ortak, olaylar: gecerli }, undefined, secenek);
          // Personelin taslak stok çıkışına ilk okutması yetkiliye telefon bildirimi (yanıttan sonra, hata fırlatmaz)
          okutmaSonrasiBildir(kisi, z.belge, r);
          for (const x of r.sonuclar) {
            const id = asil.get(x.id) ?? x.id;
            // Yinelenen olayın ürünü de toplamlara girer: yanıtı kaybolan gönderimi yeniden yollayan (ya da kuyruğu başka
            // sekmesi boşaltan) telefon ürünün güncel sayılanını da alır
            sonuclar.push({ id, durum: x.durum === "yinelenen" ? "yinelenen" : x.urunId == null ? "bilinmeyen" : "yazildi", urunId: x.urunId });
            if (x.urunId != null) urunIds.add(x.urunId);
          }
          for (const x of r.ekUrunler ?? []) urunIds.add(x);
          for (const x of r.reddedilen) sonuclar.push({ id: asil.get(x.id) ?? x.id, durum: "reddedildi", kod: x.neden, metin: x.metin });
          for (const o of gecerli) {
            const k = okutmaBarkodu(o.barkod);
            if (k) barkodlar.add(k);
          }
        } catch (e) {
          if (!(e instanceof UserError) || e.message !== BELGE_KAPALI) throw e;
          for (const o of gecerli) sonuclar.push({ id: o.id, durum: "reddedildi", kod: "belge_kapali", metin: BELGE_KAPALI });
        }
      }
    } else if (z.duzeltme) {
      const d = z.duzeltme;
      const ids = [d.geriAlmaId, ...(d.yeniOlayId ? [d.yeniOlayId] : [])];
      try {
        const r = await adetDuzelt(kisi, z.belge, { olayId: d.olayId, yeniAdet: d.yeniAdet, geriAlmaId: d.geriAlmaId, yeniOlayId: d.yeniOlayId, zaman: d.zaman, ...ortak, ...secenek });
        for (const x of r.sonuclar) {
          sonuclar.push({ id: ids.find((i) => i.toLowerCase() === x.id) ?? x.id, durum: x.durum === "yinelenen" ? "yinelenen" : x.urunId == null ? "bilinmeyen" : "yazildi", urunId: x.urunId });
          if (x.urunId != null) urunIds.add(x.urunId);
        }
        for (const x of r.ekUrunler ?? []) urunIds.add(x);
      } catch (e) {
        if (!(e instanceof UserError)) throw e;
        if ([BELGE_YOK, STOK_PERAKENDE_DEGIL, STOK_KAPALI, STOK_SUBE_KAPALI, STOK_BASKA_SUBE].includes(e.message)) throw e;
        const kod = e.message === BELGE_KAPALI ? "belge_kapali" : (RED_KODLARI.get(e.message) ?? "gecersiz");
        for (const id of ids) sonuclar.push({ id, durum: "reddedildi", kod, metin: e.message });
      }
    }

    const dil = await istekDili();
    const [toplam, belge] = await Promise.all([gonderiminToplamlari(z.belge, { urunIds: [...urunIds], barkodlar: [...barkodlar] }), sayimBasligi(kisi, z.belge, subeId, undefined, BELGE_TURLERI)]);
    const govde: SayimOlayYaniti = {
      v: SAYIM_SOZLESME_SURUMU,
      sonuclar: sonuclar.map((x) => (x.metin ? { ...x, metin: cozHata(x.metin, dil) } : x)),
      ozet: toplam.ozet,
      urunler: toplam.urunler,
      bilinmeyenler: toplam.bilinmeyenler,
      belge: { id: belge.id, durum: belge.durum, okutmayaAcik: belge.okutmayaAcik },
      simdi: new Date().toISOString(),
    };
    return Response.json(govde, { headers: NO_STORE });
  });
}

// ---------------------------------------------------------------- GET belge

/** Sayım ekranının verisi (GET /api/magaza/sayim/belge?sube=&belge=&cihaz=): başlık, sayılan toplamlar, cihazın son okutmaları */
export async function belgeyiVer(request: Request): Promise<Response> {
  return kapiyla(async () => {
    const q = new URL(request.url).searchParams;
    const { kisi, subeId } = await kapi(q.get("sube"), false);
    const d = await sayimDurumu(kisi, Number(q.get("belge")), subeId, { cihaz: q.get("cihaz"), son: SAYIM_SON_OKUTMA, turler: BELGE_TURLERI });
    return Response.json({ v: SAYIM_SOZLESME_SURUMU, ...d, simdi: new Date().toISOString() }, { headers: NO_STORE });
  });
}

// ---------------------------------------------------------------- GET durum

/** Belgenin durumu (GET /api/magaza/sayim/durum?sube=&belge=): kasayı bekleyen sayfa değişikliği buradan görür; okutma ekranı (`cihaz`) belgede kimin okuttuğunu da. Rakam yok */
export async function durumuVer(request: Request): Promise<Response> {
  return kapiyla(async () => {
    const q = new URL(request.url).searchParams;
    const { kisi, subeId } = await kapi(q.get("sube"), false);
    const cihaz = q.get("cihaz");
    return Response.json(await belgeDurumu(kisi, Number(q.get("belge")), subeId, cihaz !== null && cihaz.length <= 70 ? cihaz : null), { headers: NO_STORE });
  });
}

// ---------------------------------------------------------------- GET sözlük

/** Sayım sözlüğü (GET /api/magaza/sayim/sozluk?sube=): koşullu (ETag), tarayıcıda her seferinde doğrulanır */
export async function sozluguVer(request: Request): Promise<Response> {
  return kapiyla(async () => {
    const q = new URL(request.url).searchParams;
    const { kisi, subeId } = await kapi(q.get("sube"), false);
    const [urunler, { kodlar, kapali }] = await Promise.all([sayimSozlugu(kisi, subeId), sayimStokKodlari(kisi, subeId)]);
    const govde = JSON.stringify({ v: SAYIM_SOZLESME_SURUMU, urunler, ...(kodlar.length ? { kodlar } : {}), ...(kapali.length ? { kapaliKodlar: kapali } : {}) } satisfies SozlukYaniti);
    const etag = `"${createHash("sha1").update(govde).digest("base64url")}"`;
    const basliklar = { "Cache-Control": "private, no-cache", ETag: etag, Vary: "Cookie" };
    const gelen = request.headers.get("if-none-match");
    if (gelen && gelen.split(",").some((x) => x.trim().replace(/^W\//, "") === etag)) return new Response(null, { status: 304, headers: basliklar });
    return new Response(govde, { headers: { ...basliklar, "Content-Type": "application/json" } });
  });
}
