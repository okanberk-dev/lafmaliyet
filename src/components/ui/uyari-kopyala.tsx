"use client";

import { Check, Copy } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { useSayfaDili } from "@/components/dil/dil-saglayici";
import { buttonClass } from "@/components/ui/button";
import type { Dil } from "@/lib/dil";
import { panoyaKopyala } from "@/lib/pano";
import { buUyarininMetni, type UyariDogumu } from "@/lib/uyari/baglam";
import { uyariMetin, type UyariKodu } from "@/lib/uyari/uyari-metin";
import { cn } from "@/lib/utils";

/** Kopyalandı yazısının süresi */
export const KOPYALANDI_MS = 2000;

/**
 * Panoya alınamayan metin: seçili, salt okunur kutu (kişi kendisi kopyalar ya da fotoğrafını çeker). `ustunde`: bildirimin kendi
 * açıklaması; kutu onun yerine geçmez, altına girer
 */
export function KopyaKutusu({ metin, dil, ustunde }: { metin: string; dil?: Dil; ustunde?: ReactNode }) {
  const sayfa = useSayfaDili();
  const m = uyariMetin(dil ?? sayfa).kopya;
  const sec = useCallback((el: HTMLTextAreaElement | null) => {
    el?.focus({ preventScroll: true });
    el?.select();
  }, []);
  return (
    <span className="mt-2 block text-left">
      {ustunde ? <span className="mb-2 block">{ustunde}</span> : null}
      <span className="block text-xs leading-5">{m.kutu}</span>
      <textarea
        ref={sec}
        readOnly
        value={metin}
        rows={metin.split("\n").length + 2}
        aria-label={m.kutuAdi}
        onFocus={(e) => e.currentTarget.select()}
        className="mt-1 block field-sizing-content w-full resize-none rounded-xl border border-line-strong bg-surface p-2 font-mono text-base leading-6 break-words whitespace-pre-wrap text-ink sm:text-xs sm:leading-5"
      />
    </span>
  );
}

/**
 * Uyarının "Kopyala" düğmesi (docs/UYARILAR.md): kodun sabit başlığı, kayıt numarası, ekran, saat, sürüm, şube, cihaz ve rol; ekrandaki
 * cümle, ad ve tutar kopyalanmaz (src/lib/uyari/kopya.ts). İstek göndermez. `dogum`: uyarının çıktığı an ve yer (bildirim
 * sayfa değişse de açık kalabilir); verilmezse düğmenin çizildiği an ve bu ekran. `metin`: hazır metin (Hata kaydı satırı: o olayın ekranı ve saati). `kutu`: panoya alınamayan metni çağıran gösterir
 * (bildirim kartı); yoksa düğmenin altında çıkar. `dil`: sunucuda çizilen kartın dili; verilmezse sayfanınki.
 */
export function KopyalaDugmesi({
  kod,
  kayit = null,
  dogum,
  metin,
  gorunum = "dugme",
  kutu,
  dil,
  className,
}: {
  kod: UyariKodu;
  kayit?: string | null;
  dogum?: UyariDogumu;
  metin?: string;
  gorunum?: "dugme" | "satir" | "bildirim";
  kutu?: (metin: string) => void;
  dil?: Dil;
  className?: string;
}) {
  const sayfa = useSayfaDili();
  const m = uyariMetin(dil ?? sayfa).kopya;
  const [cizildi] = useState(() => new Date());
  const [kopyalandi, setKopyalandi] = useState(false);
  const [kutuda, setKutuda] = useState<string | null>(null);
  const saat = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(saat.current), []);

  const kopyala = async () => {
    const yazi = metin ?? buUyarininMetni({ kod, kayit, an: cizildi, ...dogum });
    if (!(await panoyaKopyala(yazi))) {
      if (kutu) kutu(yazi);
      else setKutuda(yazi);
      return;
    }
    setKutuda(null);
    setKopyalandi(true);
    window.clearTimeout(saat.current);
    saat.current = window.setTimeout(() => setKopyalandi(false), KOPYALANDI_MS);
  };

  const Ikon = kopyalandi ? Check : Copy;
  return (
    <>
      <button
        type="button"
        data-kopyala=""
        data-button={gorunum === "bildirim" ? "" : undefined}
        className={gorunum === "bildirim" ? className : cn(buttonClass(gorunum === "satir" ? "outline" : "secondary", gorunum === "satir" ? "sm" : "md"), className)}
        onClick={() => void kopyala()}
      >
        {gorunum === "bildirim" ? null : <Ikon size={gorunum === "satir" ? 14 : 16} aria-hidden="true" />}
        <span aria-live="polite">{kopyalandi ? m.kopyalandi : m.kopyala}</span>
      </button>
      {kutuda ? <KopyaKutusu metin={kutuda} dil={dil} /> : null}
    </>
  );
}
