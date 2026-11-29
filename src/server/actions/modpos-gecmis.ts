"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { MODPOS_IMPORT_MAX_BYTES, parseModposImport } from "@/lib/asilpos/modpos-ice-aktarim";
import { dateTR, money } from "@/lib/format";
import { adminActor } from "@/lib/roles";
import { planModposImport, undoModposImport, writeModposImport } from "@/server/asilpos/modpos-gecmis";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

/*
 * Ayarlar › ModPOS geçmişi (docs/ASILPOS.md › ModPOS geçmişini içe aktarma). Her dışa aktarım bir POST ucudur ve önce
 * yönetici oturumunu denetler. Önizleme hiçbir şey yazmaz; onay aynı dosyayı yeniden okur ve önizlemenin parmak iziyle
 * karşılaştırır (dosya değiştiyse yazmaz). Kasa raporu ve föy satırlarına hiç dokunulmaz.
 */

/** Formdaki dosya ve şube: dosya okunur, şube denetlenir */
async function readForm(formData: FormData) {
  const file = formData.get("file");
  if (!(file instanceof File) || !file.size) throw new UserError("Dosya seçin");
  if (file.size > MODPOS_IMPORT_MAX_BYTES) throw new UserError("Dosya çok büyük (en çok 1 MB)");
  if (!file.name.toLowerCase().endsWith(".json")) throw new UserError("Desteklenen dosya: .json (gunler.json)");
  const branchId = z.string().trim().min(1, "Şube seçin").max(24).parse(formData.get("branchId"));
  const branch = (await listBranches()).find((b) => b.id === branchId);
  if (!branch || branch.kind !== "fiziksel") throw new UserError("Şube bulunamadı");
  const parsed = parseModposImport(await file.text());
  if (!parsed.ok) throw new UserError(parsed.error);
  if (parsed.sube && parsed.sube !== branch.id) throw new UserError(`Dosya "${parsed.sube}" şubesinin; seçili şube ${branch.name}`);
  return { branch, days: parsed.days, fileName: file.name.slice(0, 120) };
}

/** Önizleme: kaç gün yazılır, kaçı var olan rapor / föy yüzünden kasaya gitmez, kaçı alınmaz. Hiçbir şey yazmaz */
export async function previewModposHistory(formData: FormData) {
  return attempt(async () => {
    await requireAdmin();
    const { branch, days } = await readForm(formData);
    const plan = await planModposImport(getDb(), branch.id, days);
    const { write, ...rest } = plan;
    return { ...rest, branchName: branch.name, total: days.length, writeCount: write.length };
  });
}

/** Onay: dosyayı yeniden okur, önizlemeyle aynıysa yazılacak günleri tek işlemde yazar ve işlem geçmişine düşer */
export async function importModposHistory(formData: FormData) {
  return attempt(async () => {
    const me = adminActor(await requireAdmin());
    const { branch, days, fileName } = await readForm(formData);
    const db = getDb();
    const plan = await planModposImport(db, branch.id, days);
    const expected = z.string().max(64).parse(formData.get("fingerprint"));
    if (expected !== plan.fingerprint) throw new UserError("Dosya önizlemeden sonra değişti: yeniden önizleyin");
    if (!plan.write.length) throw new UserError("Yazılacak gün yok (hepsi geçiş günü ya da sonrası)");
    const { batch, written } = await writeModposImport(db, { branchId: branch.id, days: plan.write, by: me.name, fileName });
    const c = plan.counts;
    const range = plan.from && plan.to ? `${dateTR(plan.from)} – ${dateTR(plan.to)}` : "";
    const shadow = c.rapor + c.foy;
    await logActivity(
      me,
      "ModPOS geçmişi içe aktarıldı",
      `${branch.name} · ${range}: ${written} gün (${c.yeni} yeni${c.guncel ? `, ${c.guncel} önceki içe aktarmanın yerine` : ""}${shadow ? `, ${shadow} günde kasa raporu ya da föy geçer` : ""}${c.gecis ? `, geçiş günü ve sonrası ${c.gecis} gün alınmadı` : ""}) · kasaya giden ciro ${money(plan.ciro)}`,
      { branchId: branch.id },
    );
    refresh();
    return { batch, written, counts: c };
  });
}

/** Bir içe aktarmayı geri alır: o içe aktarmanın satırları silinir (rapor ve föy değişmez) */
export async function undoModposHistory(batchInput: string) {
  return attempt(async () => {
    const me = adminActor(await requireAdmin());
    const batch = z.string().uuid("Geçersiz içe aktarma").parse(batchInput);
    const r = await undoModposImport(getDb(), batch);
    if (!r.deleted) throw new UserError("Bu içe aktarmanın satırı kalmamış");
    const name = (await listBranches()).find((b) => b.id === r.branchId)?.name ?? r.branchId ?? "";
    await logActivity(
      me,
      "ModPOS içe aktarması geri alındı",
      `${name} · ${r.from && r.to ? `${dateTR(r.from)} – ${dateTR(r.to)}` : ""}: ${r.deleted} gün silindi`,
      { branchId: r.branchId },
    );
    refresh();
    return { deleted: r.deleted };
  });
}
