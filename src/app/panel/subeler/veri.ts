import "server-only";

import { CASH_REPORT_GROUP, PARASUT_GROUP } from "@/lib/branch-settings/groups";
import { settingMode } from "@/lib/branch-settings/rules";
import { silinmemisler, tillBranches } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { ayarKartiTipteAcik } from "@/lib/sube-tipi";
import { settingLinks } from "@/server/branch-settings";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { ayarBagiMetni } from "@/server/kapsam-kosulu";

/**
 * Şubeler listesinin verisi: Silinenler'dekiler dışında kütük (şubelerle sınırlı yöneticide yalnız kendi şubeleri), her
 * fiziksel şubenin kasa raporu alıcılarının ve Paraşüt hesabının durumu (`dil`de yazılı) ve şubelerin e-postası
 */
export async function subelerVerisi(dil: Dil = "tr") {
  const db = getDb();
  const [kutuk, links, parasutLinks, emailRows] = await Promise.all([
    listBranches(db),
    settingLinks(CASH_REPORT_GROUP.id),
    settingLinks(PARASUT_GROUP.id),
    db.select({ id: s.branches.id, email: s.branches.email }).from(s.branches),
  ]);
  // Silinenler'deki şube listede yok (yalnız Yönetim konsolunun Silinenler bölümünde)
  const rows = silinmemisler(kutuk);
  // Birden çok kasa açıkken her fiziksel şubenin satırında kasa raporu alıcılarının ve Paraşüt hesabının durumu
  // ("Tuzla ile aynı"). Paraşüt çipi yalnız Paraşüt'ün kullanıldığı şubede (Türkiye; Şube ayarları'ndaki kartın koşulu):
  // Kenya mağazasının satırında yok, kayıtlı satırı silinmez
  const many = tillBranches(rows).length > 1;
  const settingsText = many ? Object.fromEntries(tillBranches(rows).map((b) => [b.id, ayarBagiMetni(settingMode(CASH_REPORT_GROUP, b, links), rows, dil)])) : {};
  const parasutText = many ? Object.fromEntries(tillBranches(rows).filter((b) => ayarKartiTipteAcik("parasut", b)).map((b) => [b.id, ayarBagiMetni(settingMode(PARASUT_GROUP, b, parasutLinks), rows, dil)])) : {};
  const gorunur = new Set(kutuk.map((b) => b.id));
  return { rows, settingsText, parasutText, emails: Object.fromEntries(emailRows.filter((r) => gorunur.has(r.id)).map((r) => [r.id, r.email])) };
}
