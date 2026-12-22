/**
 * Stok ekranlarının görünüm kuralı TEK yerde (ST1-5b, K9; tasarım docs/planlar/surekli-stok.md §11.1, §11.6): Eldeki stok,
 * Mal girişi ve panel asistanının stok araçları (ST1-7; src/server/ai/assistant/stok-tools.ts) kimin neyi gördüğünü buradan
 * sorar. Kişi ekranda neyi görmüyorsa asistanın aracından da göremez.
 *
 * - **Yönetici** ("admin" düzeyi): eldeki miktar, değer (KDV hariç, FIFO), asgari seviye, bekleyenler, dönem ve mühür; mal
 *   girişinin tutarı.
 * - **Müdür ve personel** ("staff" düzeyi; müdür bu ekranlarda personel gibidir, `adminLevel`): yalnız biten ve azalan
 *   malzemelerin adı ve durumu; miktar, asgari seviye, "kaç gün" ve TL yok. Mal girişi listesinde tutar yok.
 */
import type { Role } from "@/lib/constants";
import { adminLevel } from "@/lib/roles";

import type { LedgerAlert } from "./uyari";

/** Stok ekranlarının düzeyi: yalnız yönetici "admin"; müdür ve personel "staff" (rakam görmez) */
export function stockLedgerAudience(role: Role): "admin" | "staff" {
  // yönetici-kapsamı: sube görünüm düzeyi; şube sayfanın kapsamından
  return adminLevel(role);
}

/** Personelin (ve müdürün) satırı: yalnız malzemenin adı ve durumu; rakam alanı yok */
export interface StaffAlertRow {
  name: string;
  status: LedgerAlert["status"];
}

/** Görünümden personelin satırları: miktarsız (Eldeki stok'un personel görünümü ve asistanın aracı aynı satırları verir) */
export function staffAlertRows(view: { alerts: readonly Pick<LedgerAlert, "name" | "status">[] }): StaffAlertRow[] {
  return view.alerts.map((a) => ({ name: a.name, status: a.status }));
}
