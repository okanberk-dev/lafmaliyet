import Link from "next/link";

import { sayimToplaYolu } from "@/lib/perakende/magaza-ekranlari";
import { sayimToplaMetinleri } from "@/lib/perakende/sayim-topla-metin";
import type { SubeDili } from "@/lib/sube-tipi";

import { Uyari } from "./sayim-bitir";

/**
 * Kasanın, geri çekilen toplamayı önceden uygulamış olduğu sonradan öğrenildi ve arada yenisi onaylandı: stok iki kez düzeltilmiş
 * olabilir (src/server/perakende/sayim-topla.ts `gecUygulananToplamalar`). `yer` verilirse toplama ekranına bağlantı
 */
export function GecToplama({ id, yer, dil }: { id: number; yer?: number | null; dil: SubeDili }) {
  const m = sayimToplaMetinleri(dil);
  return (
    <div data-gec-toplama={id}>
      <Uyari ton="warn">
        {m.gec(id)}{" "}
        {yer === undefined ? null : (
          <Link href={sayimToplaYolu(yer)} className="inline-flex min-h-11 items-center font-medium text-accent-ink underline underline-offset-2" data-gec-topla={sayimToplaYolu(yer)}>
            {m.dugme}
          </Link>
        )}
      </Uyari>
    </div>
  );
}
