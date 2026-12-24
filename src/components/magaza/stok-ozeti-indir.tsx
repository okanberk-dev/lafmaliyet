"use client";

import { Download, Loader2 } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import type { StokSuzgeci } from "@/lib/perakende/stok-ozeti";
import { stokOzetiMetinleri } from "@/lib/perakende/stok-ozeti-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { magazaIngilizcesi } from "@/lib/perakende/hata-metin";
import { magazaStokOzetiDosyasi } from "@/server/actions/magaza-stok-ozeti";

import { genelMetin } from "./sayim-bitir";

/*
 * Stok özeti başlığındaki "Listeyi indir" düğmesi (docs/MAGAZA-STOK.md › Stok özeti ekranı › Listeyi indir): ekranın
 * süzgeci, araması, yeri ve bölümü (İç depolar) ve sekmesiyle (gerçek ya da deneme) bütün satırlar, .xlsx. Dosyayı sunucu yazar, eylemden base64 gelir
 * (src/components/magaza/ice-aktarma.tsx indir kalıbı; bu bileşen dosya yazıcısını istemciye taşımaz). Ret şubenin
 * dilinde düğmenin altında yazar. Düğme 44 px (size="lg").
 */

const XLSX_TURU = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function StokOzetiIndir({ subeId, dil, suzgec, q, deneme, yer, bolum }: { subeId: string; dil: SubeDili; suzgec: StokSuzgeci; q: string; deneme: boolean; yer: string | null; bolum: string | null }) {
  const m = stokOzetiMetinleri(dil);
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);

  const indir = async () => {
    if (bekliyor) return;
    setBekliyor(true);
    setHata(null);
    try {
      const r = await magazaStokOzetiDosyasi(subeId, { suzgec, arama: q, deneme, yer, bolum });
      if (!r.ok) {
        setHata(r.kod !== "genel" ? m.indirHatasi[r.kod] : dil === "en" ? (magazaIngilizcesi(r.metin) ?? m.indirHatasi.genel) : r.metin);
        return;
      }
      const ikili = atob(r.deger.base64);
      const bayt = new Uint8Array(ikili.length);
      for (let i = 0; i < ikili.length; i++) bayt[i] = ikili.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bayt], { type: XLSX_TURU }));
      const a = document.createElement("a");
      a.href = url;
      a.download = r.deger.ad;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      // Next'in kendi hataları geri atılır; ağ kesildi ya da panel güncellendi: şubenin dilinde genel cümle
      unstable_rethrow(e);
      setHata(genelMetin(dil));
    } finally {
      setBekliyor(false);
    }
  };

  return (
    <div className="flex max-w-xs flex-col items-start gap-1.5 sm:items-end" data-stok-indir="">
      <Button type="button" variant="outline" size="lg" onClick={indir} disabled={bekliyor} aria-busy={bekliyor || undefined}>
        {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Download size={18} aria-hidden="true" />}
        {bekliyor ? m.indiriliyor : m.indir}
      </Button>
      {hata ? (
        <p role="alert" className="text-sm text-bad sm:text-right" data-stok-indir-hata="">
          {hata}
        </p>
      ) : null}
    </div>
  );
}
