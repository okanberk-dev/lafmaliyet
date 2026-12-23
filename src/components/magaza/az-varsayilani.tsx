"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { azEsigiOku, magazaAzEsigiGecerli } from "@/lib/perakende/az-kalan";
import { stokOzetiMetinleri } from "@/lib/perakende/stok-ozeti-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { magazaAzVarsayilaniKaydet } from "@/server/actions/magaza-urun";

import { useHataMetni } from "./hata-metni";
import { Uyari } from "./sayim-bitir";

/*
 * Mağazanın varsayılan az kalan eşiği (docs/MAGAZA-STOK.md › Az kalan eşiği): Stok özetinin Az kalan süzgecinde, ürünleri
 * yazabilen kişide. Kendi eşiği yazılmamış ürünler bu sayıyla az kalan sayılır; kayıttan sonra liste ve sayaç yenilenir.
 * Sınır istemcide yalnız cümleyi erken söyler, kural sunucuda. Dokunmatik hedefler 44 px, 320 px'te alan ve düğme sarılır
 */
export function AzVarsayilani({ subeId, dil, esik }: { subeId: string; dil: SubeDili; esik: number }) {
  const hataMetni = useHataMetni();
  const m = stokOzetiMetinleri(dil).azVarsayilan;
  const router = useRouter();
  const [bekliyor, basla] = useActionTransition();
  const [deger, setDeger] = useState(String(esik));
  const [hata, setHata] = useState<string | null>(null);

  const kaydet = () => {
    const yeni = azEsigiOku(deger);
    setHata(null);
    if (!magazaAzEsigiGecerli(yeni)) return void setHata(m.gecersiz);
    basla(async () => {
      const r = await magazaAzVarsayilaniKaydet(subeId, yeni);
      if (!r.ok) return void setHata(hataMetni(r.metin, dil));
      router.refresh();
    });
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-card bg-surface p-4 ring-1 ring-line"
      onSubmit={(e) => {
        e.preventDefault();
        kaydet();
      }}
      data-az-varsayilan={esik}
    >
      <div className="flex flex-wrap items-end gap-3">
        <Field label={m.etiket} htmlFor="az-varsayilan" className="w-56 max-w-full">
          <Input id="az-varsayilan" value={deger} inputMode="numeric" maxLength={3} autoComplete="off" disabled={bekliyor} onChange={(e) => setDeger(e.target.value)} className="tabular" data-az-varsayilan-deger="" />
        </Field>
        <Button type="submit" variant="secondary" size="lg" disabled={bekliyor || deger.trim() === String(esik)} data-az-varsayilan-kaydet="">
          {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
          {bekliyor ? m.kaydediliyor : m.kaydet}
        </Button>
      </div>
      <p className="text-xs text-ink-mute">
        {m.aciklama} {m.urunIpucu}
      </p>
      {hata ? (
        <Uyari ton="bad" alert>
          {hata}
        </Uyari>
      ) : null}
    </form>
  );
}
