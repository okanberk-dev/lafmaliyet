import "server-only";

import { namedTill } from "@/lib/branches";
import { whatsappLink, whatsappText } from "@/lib/cash-report";
import type { Role } from "@/lib/constants";
import { subeDili } from "@/lib/dil";
import { staffAsilposAutoOf, staffAutoNote, staffPhotoDiffs } from "@/lib/asilpos/foto";
import { blindReport } from "@/lib/asilpos/kor-kasa";
import { cashAudience } from "@/lib/roles";
import { subeninParasi } from "@/lib/para";
import { asilposAutoReport } from "@/server/asilpos/foto";
import { listBranches } from "@/server/branches";
import { cashReportExtras } from "@/server/data/cash-photos";
import { cashReportIntegrity, loadCashSettings, type CashReportDTO } from "@/server/data/cash-reports";
import { dayWaste } from "@/server/data/waste";
import { getDb } from "@/server/db";

/**
 * Kayıtlı kasa raporunun WhatsApp metni, sunucuda tek yerden (TUT-1 PR-1; docs/KASA-RAPORU.md › WhatsApp metni). Kasa
 * sayfası metni sayfanın zaten okuduğu verilerle aynı işlevle (`whatsappText`) ve aynı kurallarla kurar; Günden güne'nin
 * WhatsApp düğmesi, "WhatsApp ile gönder"in kayıtlı rapor yolu (`cashReportWhatsapp`) ve kaydın yanıtı
 * (`submitCashReport`) bunu çağırır: zayi ve ikram, fotoğraflar, AsilPOS'tan farklı yazılanlar, açılış ↔ devir ve kör
 * kasa kuralı her yolda aynı. Tuzla ve Marina aynı kuraldan geçer; şubeye göre koşul yok.
 *
 * - Kör kasa (`blind`, personelin AsilPOS günü): sayımsız metin (açılış, sayılan, teslim, fark, devir ve "Değişen" yok).
 * - Personelin AsilPOS'un otomatik gününde fotoğraf farkı ve notun yönetici yönergesi metne girmez (Kasa sayfasındaki
 *   gibi; okunamazsa gizli).
 * - Müdüre yöneticinin kategorisindeki kasadan çıkan satır yalnız tutarıyla (cashReportExtras).
 */
export async function cashWhatsapp(r: CashReportDTO, viewer: { role: Role }, opts: { blind: boolean }): Promise<{ text: string; link: string }> {
  const admin = cashAudience(viewer.role) === "admin";
  const [settings, branches, auto] = await Promise.all([
    loadCashSettings(r.branchId),
    listBranches(),
    // Personelin otomatik raporu (fotoğraf farkı ve yönetici yönergesi gizli); okunamazsa gizli
    admin ? Promise.resolve(false as const) : asilposAutoReport(getDb(), r.id).catch(() => "error" as const),
  ]);
  const asilposAuto = staffAsilposAutoOf({ admin, hasReport: true, photoAuto: null, reportAuto: auto });
  // Birden çok kasa açıkken başlıkta raporun şubesi (iki şubenin metni aynı sohbete düşer)
  const branchName = namedTill(branches, r.branchId)?.name ?? null;
  // Metin yalnız Türkiye şubesinde çizilir (KP-10); tutarlar raporun şubesinin para biriminde (orada Türk lirası)
  const para = subeninParasi(branches, r.branchId);
  // Metin şubenin dilinde: kopyalayanın dili onu değiştirmez (docs/DIL.md)
  const dil = subeDili(branches.find((b) => b.id === r.branchId)?.locale);
  const waste = await dayWaste(r.date, r.branchId, dil);
  if (opts.blind) {
    const shown = blindReport(r);
    const extras = await cashReportExtras(shown, viewer.role, true, dil);
    const photoDiffs = staffPhotoDiffs(extras.photoDiffs ?? null, { admin: false, asilposAuto });
    const text = whatsappText(shown, { by: r.submittedByName, revision: r.revision, waste, branchName, ...extras, photoDiffs, countedBy: r.countedByName, para }, { blind: true, dil });
    return { text, link: whatsappLink(text, settings.whatsapp) };
  }
  const [extras, integrity] = await Promise.all([cashReportExtras(r, viewer.role, false, dil), cashReportIntegrity(r, dil)]);
  const shown = asilposAuto ? { ...r, note: staffAutoNote(r.note, r, dil, "gonderi") } : r;
  const photoDiffs = staffPhotoDiffs(extras.photoDiffs ?? null, { admin, asilposAuto });
  const text = whatsappText(shown, { by: r.submittedByName, revision: r.revision, waste, branchName, ...extras, photoDiffs, ...integrity, para }, { dil });
  return { text, link: whatsappLink(text, settings.whatsapp) };
}
