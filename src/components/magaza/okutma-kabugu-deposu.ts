"use client";

import { algilayiciSec, KAMERA_WASM } from "@/lib/barkod/kamera";
import { KABUK_DEPOSU, KABUK_ISCISI, KABUK_KAPSAMI, KABUK_YOLU, kabukDosyalari, kabukKaydiOku, okutmaSayfasi, type KabukKaydi } from "@/lib/perakende/okutma-kabugu";

/*
 * Bağlantı yokken açılan okutma sayfasının telefondaki dosyaları ve belge bilgileri (docs/MAGAZA-STOK.md › Bağlantı yokken açılış).
 * İstekler çerezsizdir: sunucu kişiye özel yanıt veremez. Depo her işin başında bir kez açılır; iş sürerken çıkış yapılırsa silinen
 * depoya giden yazım kimseye görünmez.
 */

const KAYIT_ONEKI = "/__okutma/";
/** Takılan istek hazırlığı (ve öbür sekmenin beklediği kilidi) tutmasın */
const INDIRME_SURESI_MS = 60_000;
const kayitYolu = (belge: number) => `${KAYIT_ONEKI}${belge}`;
const yolOf = (r: Request) => new URL(r.url).pathname;

async function indir(yol: string, cache: RequestCache): Promise<Response> {
  const r = await fetch(yol, { credentials: "omit", cache, signal: AbortSignal.timeout(INDIRME_SURESI_MS) });
  // dil-sabit: teknik; ekrana çıkmaz
  if (!r.ok || r.redirected) throw new Error(`${yol}: ${r.status}`);
  return r;
}

/**
 * Kabuğu ve dosyalarını saklar. Dosyaların adı içeriğine göredir, var olan yeniden inmez. Kabuğun HTML'i en son, hepsi inince
 * değişir: yarıda kalan yeni sürümde eskisi bütün dosyalarıyla açılmayı sürdürür. `wasm`: kamera WebAssembly okuyucusuyla çalışacak.
 * Yarıda kaldıysa false
 */
export async function kabuguHazirla({ wasm }: { wasm: boolean }): Promise<boolean> {
  const is = () => hazirla(wasm).then(() => true, () => false);
  // Yan yana iki sekme birbirinin dosyasını silmesin
  return typeof navigator !== "undefined" && navigator.locks ? navigator.locks.request(KABUK_DEPOSU, is) : is();
}

/** Tam sayfada: işçiyi kaydeder, kabuğu saklar. `okuyucu`: ekranda kamera var. Yarıda kaldıysa false */
export async function kabuguKur(okuyucu: boolean): Promise<boolean> {
  await navigator.serviceWorker.register(KABUK_ISCISI, { scope: KABUK_KAPSAMI });
  const yerel = (globalThis as { BarcodeDetector?: { getSupportedFormats?(): Promise<readonly string[]> } }).BarcodeDetector;
  const bicimler = okuyucu ? await yerel?.getSupportedFormats?.().catch(() => null) : null;
  return kabuguHazirla({ wasm: okuyucu && algilayiciSec(bicimler) === "dolgu" });
}

async function hazirla(wasm: boolean): Promise<void> {
  const depo = await caches.open(KABUK_DEPOSU);
  const kabuk = await indir(KABUK_YOLU, "no-cache");
  const html = await kabuk.clone().text();
  if ((await (await depo.match(KABUK_YOLU))?.text()) === html && (!wasm || (await depo.match(KAMERA_WASM)))) return;

  const dosyalar = new Set<string>();
  for (let sira = [...kabukDosyalari(html), ...(wasm ? [KAMERA_WASM] : [])]; sira.length; ) {
    for (const yol of sira) dosyalar.add(yol);
    const icerikler = await Promise.all(
      sira.map(async (yol) => {
        let r = await depo.match(yol);
        if (!r) {
          r = await indir(yol, "default");
          await depo.put(yol, r.clone());
        }
        return yol.endsWith(".js") ? r.text() : "";
      }),
    );
    // Tembel yüklenen parçaların (kamera penceresi) adı derlenmiş kodun içindedir
    sira = [...new Set(icerikler.flatMap(kabukDosyalari))].filter((yol) => !dosyalar.has(yol));
  }
  await depo.put(KABUK_YOLU, kabuk);
  for (const r of await depo.keys()) {
    const yol = yolOf(r);
    if (yol !== KABUK_YOLU && !dosyalar.has(yol) && !yol.startsWith(KAYIT_ONEKI)) await depo.delete(r);
  }
}

/** Belgenin açılış bilgisi; telefonda başka kişininki kalmaz */
export async function kabukKaydiYaz(k: KabukKaydi): Promise<void> {
  try {
    const depo = await caches.open(KABUK_DEPOSU);
    for (const r of await depo.keys()) {
      if (!yolOf(r).startsWith(KAYIT_ONEKI)) continue;
      const eski = (await (await depo.match(r))?.json().catch(() => null)) as KabukKaydi | null | undefined;
      if (eski?.kisi !== k.kisi) await depo.delete(r);
    }
    await depo.put(kayitYolu(k.belge.id), new Response(JSON.stringify(k), { headers: { "Content-Type": "application/json" } }));
  } catch {
    // depo kapalı ya da dolu: sayfa yalnız bağlantıyla açılır
  }
}

/** Belge okutmaya kapandı */
export async function kabukKaydiSil(belge: number): Promise<void> {
  try {
    if (await caches.has(KABUK_DEPOSU)) await (await caches.open(KABUK_DEPOSU)).delete(kayitYolu(belge));
  } catch {
    // depo kapalı
  }
}

/** Adresteki belgenin bilgisi (silinmiş depoyu yeniden açmaz) */
export async function kabukKaydiBul(yol: string): Promise<KabukKaydi | null> {
  const s = okutmaSayfasi(yol);
  if (!s) return null;
  try {
    const r = await caches.match(kayitYolu(s.id), { cacheName: KABUK_DEPOSU });
    return r ? kabukKaydiOku(await r.json(), s.tur, s.id) : null;
  } catch {
    return null;
  }
}
