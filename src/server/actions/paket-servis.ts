"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { PAKET_SERVIS_PLATFORM_IDS } from "@/lib/asilpos/paket-servis";
import { BRANCH_ID_MAX } from "@/lib/branches";
import { requireAdmin } from "@/server/auth/dal";
import { deletePaketServis, savePaketServis, setPaketServisOtomatik, uretYemeksepetiKimligi } from "@/server/asilpos/paket-servis";
import { getDb } from "@/server/db";
import { kapsamKaydiKapisi } from "@/server/kapsam-kosulu";

import { attempt } from "./util";

// Şube ayarları › Paket servis bağlantıları (docs/ASILPOS.md › Şube kurulumu › Paket servis bağlantıları). Yalnız
// yönetici; tek işlem, işlem geçmişine yalnız alan etiketleri. Doğrulama iletileri değeri taşımaz (Zod'un iletileri
// sınırı söyler, değeri değil; alan kuralı src/lib/asilpos/paket-servis.ts paketServisDegeri).

const zBranch = z.string().trim().min(1).max(BRANCH_ID_MAX);
const saveInput = z.object({
  branchId: zBranch,
  platform: z.enum(PAKET_SERVIS_PLATFORM_IDS, { message: "Platform bulunamadı" }),
  /** Kasadaki ayar adı → yazılan değer; boş değer "değiştirme" */
  values: z.record(z.string().max(60), z.string().max(2000, "Değer çok uzun")),
});

/** Platformun yazılan alanlarını kaydeder; boş bırakılan alan değişmez. Kasa en geç 10 dakikada alır */
export async function savePaketServisBaglantisi(input: z.input<typeof saveInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = saveInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const out = await getDb().transaction((tx) => savePaketServis(tx, d, me));
    if (out.saved.length) refresh();
    return out;
  });
}

const deleteInput = z.object({
  branchId: zBranch,
  platform: z.enum(PAKET_SERVIS_PLATFORM_IDS, { message: "Platform bulunamadı" }),
});

/** Platformun bütün kayıtlarını siler (ekranda onaylı) */
export async function deletePaketServisBaglantisi(input: z.input<typeof deleteInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = deleteInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const out = await getDb().transaction((tx) => deletePaketServis(tx, d, me));
    if (out.removed.length) refresh();
    return out;
  });
}

const otomatikInput = z.object({ branchId: zBranch, otomatik: z.boolean() });

/**
 * Şubenin "Anahtar gelince platformu kendiliğinden aç" işareti (varsayılan açık). Kasa en geç 10 dakikada alır; açık
 * platformu kapatmaz
 */
export async function savePaketServisOtomatik(input: z.input<typeof otomatikInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = otomatikInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const out = await getDb().transaction((tx) => setPaketServisOtomatik(tx, d, me));
    if (out.changed) refresh();
    return out;
  });
}

const kimlikInput = z.object({ branchId: zBranch, kod: z.string().trim().max(32).optional(), yenile: z.boolean().optional() });

/**
 * Yemeksepeti POS kimliği (remoteId) üretir ve kaydeder; isteğe bağlı Yemeksepeti restoran kodu birlikte. Var olan kimlik
 * yalnız `yenile` ile değişir (ekranda onaylı). Kasa en geç 10 dakikada alır ve AsilPOS Uzaktan'a kaydeder
 */
export async function uretYemeksepetiKimligiAction(input: z.input<typeof kimlikInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = kimlikInput.parse(input);
    kapsamKaydiKapisi(d.branchId, me);
    const out = await getDb().transaction((tx) => uretYemeksepetiKimligi(tx, d, me));
    refresh();
    return out;
  });
}
