"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { cleanName } from "@/lib/count-item";
import { requireAdmin } from "@/server/auth/dal";
import { paneleAl, paneleAlDetay, yereliBagla } from "@/server/asilpos/yerel-urunler";
import { listBranches } from "@/server/branches";
import { kapsamYazimKapisi } from "@/server/kapsam-kosulu";

import { logActivity } from "./log";
import { attempt } from "./util";

// Ürünler › "Kasada var, panelde yok" (HER-ÜRÜN panel payı; kasa K7): kasada açılmış, panelde karşılığı olmayan ürünü
// panelde açmak ya da aynı adlı panel ürününe bağlamak. Yalnız yönetici; kasaya hiçbir şey yazılmaz.

const zBranch = z.string().regex(/^[a-z][a-z0-9-]{1,23}$/, "Geçersiz şube");
const zKasaId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Geçersiz kasa ürünü");

const zPaneleAl = z.object({
  branchId: zBranch,
  kasaId: zKasaId,
  name: z
    .string({ message: "Ürün adını yazın" })
    .transform(cleanName)
    .pipe(z.string().min(2, "Ürün adı en az 2 harf olmalı").max(120, "Ürün adı çok uzun")),
  categoryId: z.number({ message: "Kategori seçin" }).int().positive("Kategori seçin"),
  rows: z
    .array(z.object({ posName: z.string().min(1).max(160), size: z.enum(["M", "L", "Tek"], { message: "Boy seçin" }) }))
    .min(1, "En az bir boy seçin")
    .max(2, "Bir ürünün en çok iki boyu var"),
});

const branchName = async (id: string) => (await listBranches()).find((b) => b.id === id)?.name ?? id;

/** "Panele al": ürün panelde kasanın adı (düzeltilebilir), fiyatı ve satır adlarıyla açılır; reçete boş */
export async function takeLocalProduct(input: z.input<typeof zPaneleAl>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const data = zPaneleAl.parse(input);
    kapsamYazimKapisi(data.branchId, me);
    const r = await paneleAl(me, data);
    await logActivity(me, "Yeni ürün (kasadan)", paneleAlDetay(data.name, await branchName(data.branchId), r), { branchId: data.branchId });
    refresh();
    return r;
  });
}

/** "Bağla": kasanın bağsız satır adları panelde aynı adla var olan ürüne */
export async function bindLocalProduct(input: { branchId: string; kasaId: string }) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const data = z.object({ branchId: zBranch, kasaId: zKasaId }).parse(input);
    kapsamYazimKapisi(data.branchId, me);
    const r = await yereliBagla(data);
    await logActivity(
      me,
      "Kasa ürünü bağlandı",
      `${r.names.map((n) => `“${n.posName}” → ${n.product}`).join(", ")} · ${await branchName(data.branchId)} kasası${r.lines ? `; ${r.lines} geçmiş satır bağlandı${r.digerSube ? ` (${r.digerSube} tanesi başka şubenin)` : ""}` : ""}`,
      { branchId: data.branchId },
    );
    refresh();
    return r;
  });
}
