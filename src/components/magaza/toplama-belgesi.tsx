"use client";

import { Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { MAGAZA_BOLUMLER_YOLU, MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayimToplaMetinleri } from "@/lib/perakende/sayim-topla-metin";
import type { BelgeDurumu } from "@/lib/perakende/stok-belgesi";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, yeniDeneme } from "@/lib/uyari/cumle";
import { stokSayiminiOnayla } from "@/server/actions/stok-belgesi";
import type { ToplamaBilgisi } from "@/server/perakende/sayim-topla";

import { GecToplama } from "./gec-toplama";
import { useHataMetni } from "./hata-metni";
import { Uyari } from "./sayim-bitir";

/*
 * Toplama belgesinin kartı (docs/MAGAZA-STOK.md › Önceki sayımları toplama; `stok.onay`): hangi sayım hangi bölüm oldu, kasaya
 * giderken ne kadar süreceği. Onay önizlemede verilmiştir, kasanın yanıtıyla kendiliğinden geçer; geçmediyse (`engel`) nedeni ve
 * onaylamanın işe yarayacağı durumda "Onayla"; yazılacak ürünü kalmayan toplama kapanmıştır (`kapandi`). Rakamlar belgenin fark
 * listesindedir
 */

/** Onaylamak bir şeyi değiştirmez: belge iptal edilir */
const ONAYLANMAZ: readonly ToplamaBilgisi["engel"][] = ["deneme", "kasada_yok"];

export function ToplamaBelgesi({ belgeId, surum, durum, dil, toplama, yer }: { belgeId: number; surum: number; durum: BelgeDurumu; dil: SubeDili; toplama: ToplamaBilgisi; /** Null: Mağaza */ yer: number | null }) {
  const m = sayimToplaMetinleri(dil).belge;
  const router = useRouter();
  const hataMetni = useHataMetni();
  const [hata, setHata] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();
  const { engel, kapandi } = toplama;
  const onayla = () => {
    setHata(yeniDeneme);
    basla(async () => {
      const r = await eylemSonucu(() => stokSayiminiOnayla(belgeId, { sayilmayanlar: "degistirme", surum }), "kayit");
      if (!r.ok) return setHata(denemeHatasi(hataMetni(r.error, dil)));
      setHata(null);
      router.refresh();
    });
  };
  const yolda = durum === "kasada" || durum === "onaylandi";
  return (
    <section className="flex flex-col gap-3 rounded-card bg-surface p-4 ring-1 ring-line" aria-label={m.tur} data-toplama-belgesi={durum} data-engel={engel}>
      {toplama.gec ? <GecToplama id={toplama.gec} yer={yer} dil={dil} /> : null}
      {kapandi ? <Uyari ton="warn">{m.kapandi[engel === "kasada_yok" ? engel : "degisti"]}</Uyari> : engel ? <Uyari ton="warn">{m.engel[engel]}</Uyari> : null}
      {engel && !kapandi && !ONAYLANMAZ.includes(engel) ? (
        <Button variant="primary" size="lg" className="max-sm:w-full sm:self-start" disabled={bekliyor} aria-busy={bekliyor || undefined} onClick={onayla} data-toplamayi-onayla="">
          {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
          {bekliyor ? m.onaylaniyor : m.onayla}
        </Button>
      ) : null}
      {hata ? (
        <Uyari ton="bad" alert>
          {hata}
        </Uyari>
      ) : null}
      {yolda ? <p className="text-sm text-ink">{m.kasayaGidiyor}</p> : null}
      {toplama.yazilmayan ? <p className="text-sm text-ink">{m.yazilmayan(toplama.yazilmayan)}</p> : null}
      {toplama.kalan && durum !== "iptal" && durum !== "geri_cekildi" ? <p className="text-sm text-ink">{m.kalan(toplama.kalan)}</p> : null}
      <div>
        <h2 className="text-sm font-medium text-ink">{m.sayimlar}</h2>
        <ul className="mt-1 flex flex-wrap gap-2" data-toplanan-sayimlar="">
          {toplama.sayimlar.map((x) => (
            <li key={x.id} className="max-w-full">
              <Link href={`${MAGAZA_SAYIM_YOLU}/${x.id}`} className="inline-flex min-h-11 max-w-full items-center rounded-card bg-sunken px-3.5 py-2 text-sm text-ink [overflow-wrap:anywhere] hover:bg-line">
                #{x.id} · {x.bolum}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      {yer === null ? (
        <Link href={MAGAZA_BOLUMLER_YOLU} className="inline-flex min-h-11 items-center self-start text-sm font-medium text-accent-ink underline underline-offset-2">
          {m.adlariDegistir}
        </Link>
      ) : null}
    </section>
  );
}
