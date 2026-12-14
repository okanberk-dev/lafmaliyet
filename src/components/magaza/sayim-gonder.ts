"use client";

import { cihazAdiOf } from "@/lib/perakende/sayim-onay";
import { hataKarari, kuyrukOku, partidenSonraKalan, partiyiReddet, siradakiParti, yanitiIsle } from "@/lib/perakende/sayim-kuyruk";
import { SAYIM_OLAY_UCU, SAYIM_SOZLESME_SURUMU, type SayimOlayYaniti } from "@/lib/perakende/sayim-ucu";

import type { Depo } from "./sayim-depo";

/*
 * Telefonun sayım isteği ve açık olmayan bir sayımın kuyruğunu arka planda gönderme (KP-48a; docs/MAGAZA-STOK.md › Telefonun
 * okutma ucu › Kuyruk). Sayım ekranı kendi kuyruğunu kendisi boşaltır (sayim-ekrani.tsx); bu dosya kişinin telefonda kalmış
 * ÖBÜR sayımlarının kuyruğunu (sekme kapanmış, sayım değişmiş) aynı kurallarla gönderir: yazılan, yinelenen ve bilinmeyen
 * silinir, reddedilen (kapanmış sayım `belge_kapali`) "yazılamadı" listesine taşınır, ağ ya da sunucu hatasında kuyruk bekler.
 */

const ISTEK_SURESI_MS = 15_000;

/** Sayım ucuna istek: zaman aşımlı, çerezle, önbelleksiz */
export async function sayimIstegi(url: string, init?: RequestInit): Promise<Response> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ISTEK_SURESI_MS);
  try {
    return await fetch(url, { ...init, signal: c.signal, credentials: "same-origin", cache: "no-store" });
  } finally {
    clearTimeout(t);
  }
}

/**
 * Bir kuyruğu sırayla gönderir; kuyruk boşaldıysa true, ağ ya da geçici hata yüzünden beklemede kaldıysa false. Kuyruk yalnız
 * sahibinin oturumuyla gönderilir (uç da `kisi`'yi oturumla karşılaştırır)
 */
export async function kuyruguGonder(depo: Depo, k: { anahtar: string; kisi: number; belge: number; sube: string; cihaz: string }): Promise<boolean> {
  const oku = (ham: unknown) => kuyrukOku(ham, k.kisi, k.belge);
  for (let tur = 0; tur < 50; tur++) {
    const kayit = oku(await depo.oku(k.anahtar));
    const parti = siradakiParti(kayit);
    if (!parti) return true;
    const govde = {
      v: SAYIM_SOZLESME_SURUMU,
      sube: k.sube,
      belge: k.belge,
      kisi: k.kisi,
      cihaz: k.cihaz,
      cihazAdi: cihazAdiOf(navigator.userAgent),
      kuyrukta: partidenSonraKalan(kayit, parti),
      gonderim: new Date().toISOString(),
      ...(parti.tur === "okutma" ? { olaylar: parti.olaylar } : { duzeltme: parti.duzeltme }),
    };
    let r: Response;
    try {
      r = await sayimIstegi(SAYIM_OLAY_UCU, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(govde) });
    } catch {
      return false;
    }
    if (r.ok) {
      const y = (await r.json()) as SayimOlayYaniti;
      await depo.degistir(k.anahtar, (ham) => yanitiIsle(oku(ham), y, Date.now()));
      continue;
    }
    if (hataKarari(r.status) !== "reddet") return false;
    const hata = ((await r.json().catch(() => null)) as { hata?: string; metin?: string } | null) ?? {};
    await depo.degistir(k.anahtar, (ham) => partiyiReddet(oku(ham), parti, hata.hata ?? `http_${r.status}`, hata.metin, Date.now()));
  }
  return false;
}
