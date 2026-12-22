import "server-only";

import { createHash } from "node:crypto";

import { eq } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import { ALL_BRANCHES } from "@/lib/branches";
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
import { BELGE_KAPALI, BELGE_TURLERI, OKUTMA_RED_NEDENLERI, okutmaBarkodu, type OkutmaGirdisi, type OkutmaRedNedeni } from "@/lib/perakende/stok-belgesi";
import { can, isAdmin } from "@/lib/roles";
import { isTuruOf } from "@/lib/sube-tipi";
import { getCurrentUser } from "@/server/auth/dal";
import { KAPSAM_METINLERI, kapsamliMi } from "@/lib/yonetici-kapsami";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb, schema as s } from "@/server/db";
import { okutmaSonrasiBildir } from "@/server/notify/magaza-belge-push";
import { sameOrigin } from "@/server/same-origin";
import { UserError } from "@/server/user-error";

import {
  adetDuzelt,
  BELGE_YOK,
  gonderiminToplamlari,
  okutmalariYaz,
  sayimBasligi,
  sayimDurumu,
  sayimSozlugu,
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
  oturum_yok: "Oturum kapandı: yeniden giriş yapın, okutmalar telefonda bekliyor",
  yetki_yok: "Sayımı yalnız yönetici, müdür ve personel yapar",
  gecersiz: "İstek okunamadı",
  cok_buyuk: "Gönderim çok büyük",
  sube_yok: "Önce mağazayı seçin",
  perakende_degil: STOK_PERAKENDE_DEGIL,
  stok_kapali: STOK_KAPALI,
  sube_kapali: STOK_SUBE_KAPALI,
  belge_yok: BELGE_YOK,
  baska_kullanici: "Bu okutmalar başka bir hesabın: o hesapla girip gönderin",
};

export function hataYaniti(hata: SayimIstekHatasi, metin?: string): Response {
  const govde: SayimHataYaniti = { hata, metin: metin ?? HATA_METNI[hata] };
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
 * şube. Şubenin satırı yalnız şubeler tablosundan okunur: kafe şubesi burada durur
 */
async function kapi(sube: unknown, yazim: boolean): Promise<Kapi> {
  // yönetici-kapsamı: kapali şubelerle sınırlı yöneticiye telefonla sayım ayrıca açılır (mağaza dilimi); o zamana kadar oturum
  // kendi tutucusuyla okunur ve kapsamlı yönetici burada durur
  const me = await tutucuyla(getCurrentUser);
  if (!me) throw new KapiHatasi("oturum_yok");
  if (kapsamliMi(me)) throw new KapiHatasi("yetki_yok", KAPSAM_METINLERI.tr.API);
  if (!can(me.role, "stok.say")) throw new KapiHatasi("yetki_yok");
  if (!isAdmin(me.role) && !me.branchId) throw new KapiHatasi("yetki_yok", STOK_SUBESIZ);
  if (typeof sube !== "string" || !sube || sube === ALL_BRANCHES || sube.length > 64) throw new KapiHatasi("sube_yok");
  if (!isAdmin(me.role) && me.branchId !== sube) throw new KapiHatasi("belge_yok");
  const [b] = await getDb()
    .select({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, businessType: s.branches.businessType, features: s.branches.features })
    .from(s.branches)
    .where(eq(s.branches.id, sube));
  if (!b) throw new KapiHatasi("sube_yok");
  if (isTuruOf(b.businessType) !== "perakende") throw new KapiHatasi("perakende_degil");
  if (!hasFeature(b, "stok")) throw new KapiHatasi("stok_kapali");
  if (yazim && !b.active) throw new KapiHatasi("sube_kapali");
  return { kisi: { id: me.id, name: me.name, role: me.role, branchId: me.branchId ?? null }, subeId: b.id };
}

async function kapiyla(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof KapiHatasi) return hataYaniti(e.kod, e.message);
    if (e instanceof UserError) {
      const k = koduOf(e);
      return hataYaniti(k.kod, k.message);
    }
    console.error("[mağaza sayım] yazılamadı:", e instanceof Error ? e.name : "hata");
    return Response.json({ hata: "sunucu", metin: "Sunucu hatası: okutmalar telefonda bekliyor, yeniden denenecek" }, { status: 500, headers: NO_STORE });
  }
}

// ---------------------------------------------------------------- POST olaylar

const RED_KODLARI = new Map(Object.entries(OKUTMA_RED_NEDENLERI).map(([k, v]) => [v as string, k as OkutmaRedNedeni]));

/** Okutma ve düzeltme gönderimi (POST /api/magaza/sayim/olaylar) */
export async function olaylariAl(request: Request): Promise<Response> {
  return kapiyla(async () => {
    if (!sameOrigin(request)) throw new KapiHatasi("yetki_yok", "İstek panelin sayfasından gelmedi");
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
    if (olaySayisi > 200) throw new KapiHatasi("cok_buyuk", "Bir gönderimde en çok 200 okutma");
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
          // Personelin taslak stok çıkışına ilk okutması yetkiliye telefon bildirimi (KP-53; yanıttan sonra, hata fırlatmaz)
          okutmaSonrasiBildir(kisi, z.belge, r);
          for (const x of r.sonuclar) {
            const id = asil.get(x.id) ?? x.id;
            // Yinelenen olayın ürünü de toplamlara girer: yanıtı kaybolan gönderimi yeniden yollayan (ya da kuyruğu başka
            // sekmesi boşaltan) telefon ürünün güncel sayılanını da alır
            sonuclar.push({ id, durum: x.durum === "yinelenen" ? "yinelenen" : x.urunId == null ? "bilinmeyen" : "yazildi", urunId: x.urunId });
            if (x.urunId != null) urunIds.add(x.urunId);
          }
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
      } catch (e) {
        if (!(e instanceof UserError)) throw e;
        if ([BELGE_YOK, STOK_PERAKENDE_DEGIL, STOK_KAPALI, STOK_SUBE_KAPALI, STOK_BASKA_SUBE].includes(e.message)) throw e;
        const kod = e.message === BELGE_KAPALI ? "belge_kapali" : (RED_KODLARI.get(e.message) ?? "gecersiz");
        for (const id of ids) sonuclar.push({ id, durum: "reddedildi", kod, metin: e.message });
      }
    }

    const [toplam, belge] = await Promise.all([gonderiminToplamlari(z.belge, { urunIds: [...urunIds], barkodlar: [...barkodlar] }), sayimBasligi(kisi, z.belge, subeId, undefined, BELGE_TURLERI)]);
    const govde: SayimOlayYaniti = {
      v: SAYIM_SOZLESME_SURUMU,
      sonuclar,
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

// ---------------------------------------------------------------- GET sözlük

/** Sayım sözlüğü (GET /api/magaza/sayim/sozluk?sube=): koşullu (ETag), tarayıcıda her seferinde doğrulanır */
export async function sozluguVer(request: Request): Promise<Response> {
  return kapiyla(async () => {
    const q = new URL(request.url).searchParams;
    const { kisi, subeId } = await kapi(q.get("sube"), false);
    const urunler = await sayimSozlugu(kisi, subeId);
    const govde = JSON.stringify({ v: SAYIM_SOZLESME_SURUMU, urunler });
    const etag = `"${createHash("sha1").update(govde).digest("base64url")}"`;
    const basliklar = { "Cache-Control": "private, no-cache", ETag: etag, Vary: "Cookie" };
    const gelen = request.headers.get("if-none-match");
    if (gelen && gelen.split(",").some((x) => x.trim().replace(/^W\//, "") === etag)) return new Response(null, { status: 304, headers: basliklar });
    return new Response(govde, { headers: { ...basliklar, "Content-Type": "application/json" } });
  });
}
