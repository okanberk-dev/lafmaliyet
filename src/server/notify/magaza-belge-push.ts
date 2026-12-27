import "server-only";

import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { after } from "next/server";

import { branchFeatures } from "@/lib/branch-features";
import { gecerliDil, magazaDiliCoz, type Dil } from "@/lib/dil";
import { magazaEkraniAcik } from "@/lib/perakende/magaza-ekranlari";
import { magazaPushMetni } from "@/lib/perakende/magaza-bildirim";
import { can, isAdmin } from "@/lib/roles";
import { yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import type { Role } from "@/lib/constants";
import { getBranch } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { sendPush, type PushResult } from "@/server/push/send";

import { reachableUsers } from "./reachable";

/*
 * Mağaza belgelerinin telefon bildirimi (docs/BILDIRIMLER.md › Mağaza belgeleri): belge yetkilinin işine düşünce,
 * yöneticilere ve o mağazanın müdürüne "Onay bildirimleri" konusunda kısa bildirim (metin alıcının dilinde, seçmemişse şubenin; tutar ve adet yok;
 * src/lib/perakende/magaza-bildirim.ts). İki an:
 * - sayım: kasa farkı yazıp sayım `incelemede`ye geçince (kasanın `sonuc` bildirimi; src/server/asilpos/stok-belgesi.ts). Aynı
 *   sonucun yeniden gönderimi (`tekrar`) bildirim göndermez. "Saymaya devam"dan sonra yeniden bitirilen sayım yeni sürümle yeniden
 *   onaya düşer ve bir kez daha bildirir; telefonda aynı belgenin etiketi öncekinin yerine geçer.
 * - stok çıkışı: tamamlayamayan kişi (personel) taslak çıkışa ilk okutmayı gönderince (belge listede "Onay bekliyor" olur;
 *   sunucu eylemi ve telefonun okutma ucu). Belgenin EN ESKİ okutması bu gönderimdeyse gider: aynı anda gelen iki gönderimden
 *   yalnız biri, yeniden denenen gönderim (yeni yazılan yok) hiç.
 * İş kuralına dokunmaz: veri katmanı (src/server/perakende/stok-belgesi.ts) işlemini bitirdikten sonra ince katman çağırır,
 * bildirim yanıttan sonra gider (`after`), hata fırlatmaz; bildirim servisi düşse de belge etkilenmez.
 */

export type MagazaBelgeOlayi =
  | { tur: "sayim"; belgeId: number; subeId: string }
  /** Çıkışın şubesi belgeden okunur (eylem ve telefonun ucu belgenin kimliğini bilir; kapıyı veri katmanı geçirmiştir) */
  | { tur: "cikis"; belgeId: number; olaylar: readonly string[] };

/** Gönderim (testte sahtesi verilir) */
export type PushGonderici = typeof sendPush;

/**
 * İnce katmanın çağrısı (işlem commit edildikten sonra). Bildirim yanıttan sonra gider; istek dışında (betik, test) gitmez.
 * Hata fırlatmaz
 */
export function magazaBelgesiniBildir(o: MagazaBelgeOlayi): void {
  try {
    after(() =>
      magazaBelgePush(getDb(), o).catch((e: unknown) => {
        console.error("[push] mağaza belgesi", (e as Error).message);
      }),
    );
  } catch {
    // İstek dışında bildirim gönderilmez
  }
}

/**
 * Okutma gönderiminden sonra (sunucu eylemi ve telefonun ucu): gönderen çıkışı tamamlayabiliyorsa (yetkili) ya da yeni yazılan
 * okutma yoksa hiçbir şey; değilse çıkışın bildirimi denenir (belgenin türü ve ilk okutma `magazaBelgePush`'ta denetlenir)
 */
export function okutmaSonrasiBildir(kisi: { role: Role }, belgeId: number, sonuc: { yazilan: number; sonuclar: readonly { id: string; durum: string }[] }): void {
  if (can(kisi.role, "stok.onay") || sonuc.yazilan <= 0) return;
  const olaylar = sonuc.sonuclar.filter((x) => x.durum === "yazildi").map((x) => x.id);
  if (olaylar.length) magazaBelgesiniBildir({ tur: "cikis", belgeId, olaylar });
}

/**
 * Bildirimi gönderir. Belge yeniden okunur: gönderim anında hâlâ bekliyorsa (sayım `incelemede`, çıkış taslak) ve mağaza açık,
 * perakende ve stoğu açıksa gider. Alıcılar bildirim alabilen (`reachableUsers`) yöneticiler (şubelerle sınırlıysa mağaza onun şubesi) ve o
 * mağazanın müdürü (`stok.onay`), ikisinde de "Onay bildirimleri" açık cihazları; personel, başka mağazanın müdürü ve kafe şubelerinin
 * hesapları alıcı değil. Gönderilecek yoksa null
 */
export async function magazaBelgePush(
  db: DB,
  o: MagazaBelgeOlayi,
  // Çağrı açık yazılır: çıktı kaydının taraması (tests/cikti-para.test.ts) gönderen dosyayı `sendPush(` ile bulur
  gonder: PushGonderici = (topic, message, opts) => sendPush(topic, message, opts),
): Promise<PushResult | null> {
  const t = s.magazaStokBelgeleri;
  const [belge] = await db
    .select({ id: t.id, subeId: t.branchId, tur: t.tur, durum: t.durum })
    .from(s.magazaStokBelgeleri)
    .where(o.tur === "sayim" ? and(eq(s.magazaStokBelgeleri.id, o.belgeId), eq(s.magazaStokBelgeleri.branchId, o.subeId)) : eq(s.magazaStokBelgeleri.id, o.belgeId))
    .limit(1);
  if (!belge) return null;
  if (o.tur === "sayim" ? belge.tur !== "sayim" || belge.durum !== "incelemede" : belge.tur !== "cikis" || belge.durum !== "taslak") return null;
  if (o.tur === "cikis") {
    const k = s.magazaStokOkutmalari;
    const [ilk] = await db.select({ id: k.id }).from(k).where(eq(k.belgeId, belge.id)).orderBy(asc(k.varisAt), asc(k.id)).limit(1);
    const bunlar = new Set(o.olaylar.map((x) => x.toLowerCase()));
    if (!ilk || !bunlar.has(ilk.id.toLowerCase())) return null;
  }
  const sube = await getBranch(db, belge.subeId);
  if (!sube || !sube.active || !magazaEkraniAcik(branchFeatures(sube), sube)) return null;
  const alicilar = (await reachableUsers(db))
    // yönetici-kapsamı: sube sınırlı yönetici yalnız kendi mağazasının belgesinde
    .filter((u) => can(u.role, "stok.onay") && (isAdmin(u.role) ? yoneticiSubeyiGorur(u, belge.subeId) : u.branchId === belge.subeId))
    .map((u) => u.id);
  if (!alicilar.length) return null;
  // Alıcılar dillerine göre öbeklenir (docs/DIL.md): kimse dil seçmemişse tek gönderim, şubenin dilinde
  const secenler = await db.select({ id: s.users.id, locale: s.users.locale }).from(s.users).where(and(inArray(s.users.id, alicilar), isNotNull(s.users.locale)));
  const secim = new Map(secenler.map((u) => [u.id, u.locale]));
  const obekler = new Map<Dil, number[]>();
  for (const id of alicilar) {
    const l = secim.get(id);
    const dil = magazaDiliCoz({ locale: gecerliDil(l) ? l : null }, sube.locale);
    obekler.set(dil, [...(obekler.get(dil) ?? []), id]);
  }
  const toplam: PushResult = { sent: 0, removed: 0, failed: 0 };
  for (const [dil, userIds] of obekler) {
    const metin = magazaPushMetni({ tur: o.tur, belgeId: belge.id, subeId: belge.subeId, subeAdi: sube.name, dil });
    const r = await gonder("approvals", { kind: "approvals", ...metin }, { userIds, ttl: 24 * 3600, urgency: "normal" });
    if (obekler.size === 1) return r;
    toplam.sent += r.sent;
    toplam.removed += r.removed;
    toplam.failed += r.failed;
  }
  return toplam;
}
