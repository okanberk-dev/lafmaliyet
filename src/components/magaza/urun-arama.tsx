"use client";

import { Loader2, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";
import { Button } from "@/components/ui/button";
import { fieldControl, Select } from "@/components/ui/form";
import { MAGAZA_URUNLER_YOLU, urunYolu } from "@/lib/perakende/magaza-ekranlari";
import { listeAdresi, type ListeDurumu } from "@/lib/perakende/urun-ekrani";
import { hataMetni, urunMetinleri } from "@/lib/perakende/urun-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { magazaUrununuAc } from "@/server/actions/magaza-urun";

/*
 * Ürünler'in arama kutusu (KP-23): ad (içinde), barkod (tam), stok kodu (başı) ya da grup kodu (tam). Okutulan ya da yazılıp
 * Enter'a basılan kod bir ürünün barkoduyla TAM tutarsa ürün doğrudan açılır; tutmazsa liste aranır (stok kodu da listede:
 * "MC-01" MC-010'u da getirir).
 * Klavye gibi okuyucunun (Zebra DataWedge, KP-47a) tuş patlaması sayfa kancasıyla yakalanır (kutu odakta olmasa da); dize
 * biçimi kutuya yazar ve Enter gönderir: ikisi aynı yola düşer
 */
export function UrunArama({ subeId, dil, okuyucu, q, durum, kategori }: { subeId: string; dil: SubeDili; okuyucu: boolean; q: string; durum: ListeDurumu; kategori: string | null }) {
  const m = urunMetinleri(dil);
  const router = useRouter();
  const [metin, setMetin] = useState(q);
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const kutu = useRef<HTMLInputElement>(null);

  const ara = async (deger: string) => {
    const t = deger.trim();
    setHata(null);
    if (!t) {
      router.push(listeAdresi(MAGAZA_URUNLER_YOLU, { durum, kategori }));
      return;
    }
    setBekliyor(true);
    try {
      const r = await magazaUrununuAc(subeId, t);
      if (r.ok && r.id != null) {
        router.push(urunYolu(r.id));
        return;
      }
      if (!r.ok) setHata(hataMetni(r.metin, dil));
      router.push(listeAdresi(MAGAZA_URUNLER_YOLU, { q: t, durum, kategori }));
    } catch {
      router.push(listeAdresi(MAGAZA_URUNLER_YOLU, { q: t, durum, kategori }));
    } finally {
      setBekliyor(false);
    }
  };

  useBarkodOkuyucu({
    etkin: okuyucu,
    onOkut: (o) => {
      setMetin(o.kod);
      void ara(o.kod);
    },
    tekrarSustur: false,
  });

  return (
    <form
      role="search"
      className="flex min-w-0 flex-1 flex-col gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        void ara(metin);
      }}
      lang={dil}
    >
      <label htmlFor="urun-ara" className="sr-only">
        {m.araEtiket}
      </label>
      <div className="flex min-w-0 gap-2">
        <div className="relative min-w-0 flex-1">
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-mute" aria-hidden="true" />
          <input
            ref={kutu}
            id="urun-ara"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            value={metin}
            placeholder={m.araYerTutucu}
            onChange={(e) => setMetin(e.target.value)}
            className={cn(fieldControl, "h-11 pr-11 pl-10")}
            data-urun-ara=""
          />
          {metin ? (
            <button
              type="button"
              className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-full text-ink-mute hover:text-ink"
              aria-label={m.temizle}
              onClick={() => {
                setMetin("");
                kutu.current?.focus();
                if (q) router.push(listeAdresi(MAGAZA_URUNLER_YOLU, { durum, kategori }));
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <Button type="submit" variant="dark" size="lg" disabled={bekliyor} data-urun-ara-dugme="">
          {bekliyor ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
          {m.ara}
        </Button>
      </div>
      {hata ? (
        <p className="text-xs text-bad" role="alert">
          {hata}
        </p>
      ) : null}
    </form>
  );
}

/** Telefonda kategori seçimi (ağacın yerine açılır liste): seçim adresi değiştirir */
export function KategoriSecici({
  dil,
  secenekler,
  kategori,
  q,
  durum,
  className,
}: {
  dil: SubeDili;
  secenekler: { yol: string; ad: string; derinlik: number; sayi: number }[];
  kategori: string | null;
  q: string;
  durum: ListeDurumu;
  className?: string;
}) {
  const m = urunMetinleri(dil);
  const router = useRouter();
  return (
    <label className={cn("flex flex-col gap-1", className)}>
      <span className="text-[13px] font-medium text-ink-soft">{m.kategoriSec}</span>
      <Select
        value={kategori ?? ""}
        onChange={(e) => router.push(listeAdresi(MAGAZA_URUNLER_YOLU, { q, durum, kategori: e.target.value || null }))}
        className="h-11"
        data-kategori-secici=""
      >
        <option value="">{m.tumKategoriler}</option>
        {secenekler.map((s) => (
          <option key={s.yol} value={s.yol}>
            {`${" ".repeat(s.derinlik)}${s.ad} (${s.sayi.toLocaleString(dil === "en" ? "en-GB" : "tr-TR")})`}
          </option>
        ))}
      </Select>
    </label>
  );
}
