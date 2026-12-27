"use server";

import { z } from "zod";

import { yedekIndirMetin } from "@/app/panel/ayarlar/yedek-metin";
import { isAutoBackupName } from "@/lib/backup/auto";
import { backupFileName, documentsDownloadBytes, documentsTooBigText, PANEL_DOCUMENTS_MAX_BYTES } from "@/lib/backup/format";
import { ikiDilde, zMetin } from "@/lib/dil/hata";
import { authMetin } from "@/lib/auth-metin";
import { requireAdmin } from "@/server/auth/dal";
import { requirePassword } from "@/server/auth/step-up";
import { storedBackupHandle } from "@/server/backup/auto";
import { backupHandle, readLastBackup, uploadsTotal } from "@/server/backup/state";

import { attempt, UserError } from "./util";

const parola = z.string().max(200, zMetin(authMetin, (m) => m.onay.hatali));
const schema = z.object({ password: parola, documents: z.boolean() });

/**
 * Ayarlar › Yedek › Yedeği indir: yöneticinin kendi parolasıyla onaylanır (yedek paneldeki bütün veriyi taşır; açık
 * kalmış bir oturumla indirilmesin). Dosyayı bu eylem değil /api/yedek verir: burada yalnız iki dakika geçerli, bu
 * kişiye özel bir indirme bağlantısı üretilir. Sayfada bir şey değişmez (refresh yok); son yedek, dosya tamamen
 * gönderilince rotada yazılır.
 */
export async function prepareBackupDownload(input: z.input<typeof schema>) {
  return attempt(async () => {
    const me = await requireAdmin();
    const data = schema.parse(input);
    // dil-sabit: işlem geçmişi
    await requirePassword(me, data.password, "Yedek");
    if (data.documents) {
      const [{ bytes }, last] = await Promise.all([uploadsTotal(), readLastBackup()]);
      const estimate = documentsDownloadBytes(bytes, last);
      if (estimate > PANEL_DOCUMENTS_MAX_BYTES) {
        throw new UserError(ikiDilde((dil) => yedekIndirMetin(dil).hata.belgeSigmaz(documentsTooBigText(estimate, dil))));
      }
    }
    const fileName = backupFileName(new Date());
    return { url: `/api/yedek?t=${encodeURIComponent(backupHandle(me.id, data.documents, fileName))}`, fileName };
  });
}

const storedSchema = z.object({ password: parola, name: z.string().max(120).refine(isAutoBackupName, zMetin(yedekIndirMetin, (m) => m.hata.bulunamadi)) });

/**
 * Ayarlar › Yedek › Otomatik yedekler › İndir: saklanan haftalık yedeğin indirme bağlantısı. Elle indirmeyle aynı
 * kalıp: yöneticinin kendi parolası, iki dakika geçerli ve bu kişiye özel bağlantı; dosyayı /api/yedek/kayitli verir.
 */
export async function prepareStoredBackupDownload(input: z.input<typeof storedSchema>) {
  return attempt(async () => {
    const me = await requireAdmin();
    const data = storedSchema.parse(input);
    // dil-sabit: işlem geçmişi
    await requirePassword(me, data.password, "Yedek", data.name);
    return { url: `/api/yedek/kayitli?t=${encodeURIComponent(storedBackupHandle(me.id, data.name))}`, fileName: data.name };
  });
}
