"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { hasFeature } from "@/lib/branch-features";
import { POS_MENU_GROUP } from "@/lib/branch-settings/groups";
import { BRANCH_ID_MAX } from "@/lib/branches";
import { dilli } from "@/lib/dil/hata";
import { dateTimeTR } from "@/lib/format"; // dil-sabit: işlem geçmişi
import { kasaHata } from "@/lib/kasa-hata-metin";
import { panelKipiEngeli } from "@/lib/menu/gecis-raporu";
import { MENU_KAYNAKLARI, menuKaynagiMetni, menuKaynagiYazimHatasi, panelRaporsuz } from "@/lib/menu/pos-menu";
import { requireAdmin } from "@/server/auth/dal";
import { loadKasaDurumu } from "@/server/asilpos/kasa-durumu";
import { writeMenuKaynagi } from "@/server/asilpos/menu";
import { readGecisRaporu } from "@/server/asilpos/menu-rapor";
import { logSetting, resolveBranchSetting } from "@/server/branch-settings";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";
import { kapsamKaydiKapisi } from "@/server/kapsam-kosulu";
import { lockMenu } from "@/server/site-menu/sync";

import { attempt, UserError } from "./util";

const input = z.object({ branchId: z.string().trim().min(1).max(BRANCH_ID_MAX), kaynak: z.enum(MENU_KAYNAKLARI) });

/**
 * Şube ayarları › AsilPOS › "Menünün kaynağı" (tasarım docs/planlar/kasa-menu-panelden.md §5.1, §5.3; P3, P6): yalnız
 * yönetici. "Geçiş dönemine al", "Menüyü tamamen panelden al", "Menüyü yine siteden al" (iç değerler `karma`, `panel`, `site`). `site` ↔ `karma` serbest (geri alma yolu: `panel` → `karma`);
 * **`panel`'e almak kasanın raporu şartıyla**: şube `karma`da, kasanın son raporu var, 24 saatten eski değil ve engelsiz
 * (panelKipiEngeli; rapor ve kip menü kilidinin altında okunur: ekranda temiz görünen rapor bu arada değiştiyse eylem
 * yine reddeder). Sitesi olmayan şube `karma` alamaz; `panel`'i yalnız kasası kurulu değilken (kasada ürün yok) ve
 * raporsuz alır (DS-1, panelRaporsuz; kasası kurulu sitesiz şube bugünkü gibi reddedilir). Tek işlem: önce menü kilidi,
 * sonra kip ve şubenin menü işareti (writeMenuKaynagi), İşlem geçmişi şubesiyle. Kip aynıysa hiçbir şey yazılmaz. Kasa
 * yeni kipi bağlantı sorusundan ya da menü ucundan öğrenir; `karma`yı gün kapalıyken uygular, `panel`'e kendiliğinden
 * geçmez (kasada "Panele geç")
 */
export async function setMenuKaynagi(raw: z.input<typeof input>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = input.parse(raw);
    kapsamKaydiKapisi(d.branchId, me);
    const branch = (await listBranches()).find((b) => b.id === d.branchId);
    if (!branch || branch.kind !== "fiziksel") throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadiSayfayiYenileyin));
    const site = hasFeature(branch, "site");
    // Sitesiz şube: kasası kurulu değilse `panel` raporsuz (siteli şubede kasa durumu okunmaz, kural bugünkü gibi)
    const raporsuz = !site && panelRaporsuz(site, (await loadKasaDurumu(branch.id)).durum === "kurulu");
    const refused = menuKaynagiYazimHatasi(d.kaynak, site, raporsuz);
    if (refused) throw new UserError(refused);
    const r = await getDb().transaction(async (tx) => {
      await lockMenu(tx);
      // Kip yalnız bu eylemden yazılır ve o da menü kilidi altında: okunan eski değer yazıma dek değişmez
      const before = (await resolveBranchSetting(POS_MENU_GROUP, branch.id, tx)).value.kaynak;
      // `panel`: kasanın raporu şartı (tasarım §5.3: engelleyen satır varken eylem reddeder)
      let not = "";
      if (d.kaynak === "panel" && raporsuz) {
        if (before !== "panel") not = " (kasası kurulu değil; kasanın raporu gerekmez)"; // dil-sabit: işlem geçmişi
      } else if (d.kaynak === "panel") {
        const rapor = await readGecisRaporu(tx, branch.id);
        const engel = panelKipiEngeli({ mevcut: before, rapor, now: new Date() }, "tr");
        if (engel) throw new UserError(engel);
        if (rapor && before !== "panel") not = ` (kasanın raporu engelsiz: ${rapor.sayilar.eslesen} eşleşen, ${rapor.sayilar.paneldeVar} açılacak; ${dateTimeTR(rapor.alindi)})`; // dil-sabit: işlem geçmişi
      }
      const w = await writeMenuKaynagi(tx, branch.id, d.kaynak, me.name);
      if (w.changed) await logSetting(tx, me, "Menünün kaynağı", `${branch.name}: ${menuKaynagiMetni(before, site, "tr")} → ${menuKaynagiMetni(d.kaynak, site, "tr")}${not}`, branch.id); // dil-sabit: işlem geçmişi
      return w;
    });
    if (r.changed) refresh();
    return { changed: r.changed, kaynak: d.kaynak };
  });
}
