"use client";

import { Check, LoaderCircle, Sparkles } from "lucide-react";
import { useState } from "react";

import { ONERI_BASLIGI, ONERI_SINIRI, oneriMesajlari, type OneriEylemleri } from "@/lib/assistant/oneri";
import type { IcgoruOnerisi } from "@/lib/calc/icgoruler";

import { sendToAssistant } from "./assistant-inbox";
import { setAssistantOpen } from "./assistant-open";

const YANIT_YOK = "Sunucudan yanıt alınamadı. Yeniden deneyin; hiçbir şey değişmedi.";

/**
 * İçgörünün altındaki "Asistanın önerisi" (AS1-7; docs/ASISTAN-ISLEMLER.md § 1.20): taslak tek satır ("Latte M fiyatı
 * 85 ₺ → 95 ₺"), dayanağı ve iki düğme. "Kartı aç" onay kartını sunucuda açar (model çağrısı yok, hiçbir şey yazılmaz) ve
 * asistanın sohbetine bırakır: kullanıcı kartı orada onaylar, Vazgeç'e basar ya da fiyatı yazarak düzeltir. "Kapat" öneriyi
 * 7 gün kapatır. Düğmeler en az 44 px; ileti ekran okuyucuya okunur. `eylemler`: sunucu eylemleri, sayfadan prop olarak
 * (src/server/actions/asistan-onerisi.ts)
 */
export function OneriSeridi({ oneri, eylemler }: { oneri: IcgoruOnerisi; eylemler: OneriEylemleri }) {
  const [durum, setDurum] = useState<"hazir" | "aciliyor" | "kapaniyor" | "acildi" | "kapandi">("hazir");
  const [ileti, setIleti] = useState<string | null>(null);
  const mesgul = durum === "aciliyor" || durum === "kapaniyor";

  const ac = async () => {
    // Kart zaten sohbette: yalnız asistan açılır (ikinci kart hazırlanmaz)
    if (durum === "acildi") return setAssistantOpen(true);
    if (mesgul) return;
    setDurum("aciliyor");
    setIleti(null);
    try {
      const r = await eylemler.ac({ islem: oneri.islem, girdi: oneri.girdi });
      if (!r.ok) {
        setDurum("hazir");
        setIleti(r.message);
        return;
      }
      // Sohbetin metni motorun bugünkü taslağınındır (sunucu yeniden kurdu; sayfa açıkken fiyat değişmiş olabilir)
      sendToAssistant(oneriMesajlari(r.oneri, r.card));
      setDurum("acildi");
    } catch {
      setDurum("hazir");
      setIleti(YANIT_YOK);
    }
  };

  const kapat = async () => {
    if (mesgul) return;
    setDurum("kapaniyor");
    setIleti(null);
    try {
      const r = await eylemler.kapat({ islem: oneri.islem, girdi: oneri.girdi });
      if (!r.ok) {
        setDurum("hazir");
        setIleti(r.message);
        return;
      }
      setDurum("kapandi");
    } catch {
      setDurum("hazir");
      setIleti(YANIT_YOK);
    }
  };

  if (durum === "kapandi") {
    return (
      <p role="status" className="px-3 pb-3 pl-[58px] text-[12.5px] leading-[18px] text-ink-mute max-sm:pl-3">
        Öneri kapatıldı; {ONERI_SINIRI.susturGun} gün gelmez.
      </p>
    );
  }

  return (
    <div className="px-3 pb-3 pl-[58px] max-sm:pl-3" data-component="asistan-onerisi">
      <section aria-label={ONERI_BASLIGI} className="rounded-card bg-panel px-3 py-2.5">
        <p className="flex items-center gap-1 text-[12px] leading-4 font-medium text-accent-ink max-sm:text-[13px]">
          <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
          {ONERI_BASLIGI}
        </p>
        <p className="mt-1 text-[14px] leading-5 font-medium break-words text-ink tabular">{oneri.metin}</p>
        <p className="mt-0.5 text-[12.5px] leading-[18px] text-ink-mute max-sm:text-[13px]">{oneri.neden} Kartı onaylamadıkça hiçbir şey değişmez.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void ac()}
            disabled={mesgul}
            className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-primary px-4 text-[14px] font-semibold text-on-primary hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60"
          >
            {durum === "aciliyor" ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : durum === "acildi" ? <Check className="size-4" aria-hidden="true" /> : null}
            {durum === "aciliyor" ? "Hazırlanıyor…" : durum === "acildi" ? "Kart asistanda" : "Kartı aç"}
          </button>
          {durum === "acildi" ? null : (
            <button
              type="button"
              onClick={() => void kapat()}
              disabled={mesgul}
              aria-label={`Öneriyi kapat (${ONERI_SINIRI.susturGun} gün gelmez)`}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full px-4 text-[14px] font-medium text-ink-mute ring-1 ring-line-strong hover:bg-ink/[0.05] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:opacity-50"
            >
              Kapat
            </button>
          )}
        </div>
        {ileti ? (
          <p role="status" className="mt-2 text-[12.5px] leading-[18px] text-warn-ink dark:text-brass-300">
            {ileti}
          </p>
        ) : null}
      </section>
    </div>
  );
}
