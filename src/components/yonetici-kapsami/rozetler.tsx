import { Badge, type Tone } from "@/components/ui/badge";
import type { Dil } from "@/lib/dil";
import { kapsamRozetleri, type HesapKapsami, type KapsamRozeti } from "@/lib/yonetici-kapsami";

const TON: Record<KapsamRozeti["tur"], Tone> = { tum: "gray", sube: "blue", fazla: "amber", kapali: "red" };

/**
 * Yöneticinin gördüğü şubeler (docs/ROLLER.md › Şubelerle sınırlı yönetici): "Bütün şubeler" ya da şube adları (en çok üç,
 * fazlası "+n"; hepsinin adı ipucunda). Konsol › Yöneticiler, konsolun şube sayfası ve panel › Kullanıcılar aynısını
 * gösterir. Asıl yöneticide ve öbür rollerde (`kapsam` yok) hiçbir şey çizmez. `dil`: ekranın dili (konsol vermez, Türkçe)
 */
export function KapsamRozetleri({ kapsam, dil = "tr" }: { kapsam: HesapKapsami | null | undefined; dil?: Dil }) {
  if (!kapsam) return null;
  const hepsi = kapsam.tur === "secili" ? kapsam.subeler.map((b) => b.name).join(", ") : undefined;
  return kapsamRozetleri(kapsam, dil).map((r) => (
    <Badge key={r.tur} tone={TON[r.tur]} title={r.tur === "sube" || r.tur === "fazla" ? hepsi : undefined}>
      {r.metin}
    </Badge>
  ));
}
