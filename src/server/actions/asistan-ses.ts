"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { BRANCH_ID_PATTERN } from "@/lib/branches";
import { num } from "@/lib/format";
import { saveAsistanSesAyari } from "@/server/asistan-ses/ayar";
import { ASISTAN_ROLLERI, GUNLUK_SINIR_EN_AZ, GUNLUK_SINIR_EN_COK, ISLETME_ADI_EN_UZUN, type AsistanSesAyari } from "@/server/asistan-ses/bayrak";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

/*
 * Ayarlar › Asistan (docs/ASISTAN-SES.md › Ayarlar): yalnız yönetici. Kayıt zod'dan geçer (personel rolü seçenekte yok),
 * deneme şubesi panelin etkin bir şubesi olmalı; her kayıt İşlem geçmişi'ne kısa bir satır yazar.
 */

const ROL_ADI: Record<(typeof ASISTAN_ROLLERI)[number], string> = { admin: "yönetici", manager: "müdür", accountant: "muhasebeci" };

const ayarSemasi = z
  .object({
    enabled: z.boolean(),
    deneme: z.boolean(),
    denemeSubesi: z.string().regex(BRANCH_ID_PATTERN, "Şube seçin").nullable(),
    roller: z.array(z.enum(ASISTAN_ROLLERI)).min(1, "En az bir rol seçin").max(ASISTAN_ROLLERI.length),
    gunlukSinir: z
      .number({ message: "Sayı girin" })
      .int("Tam sayı girin")
      .min(GUNLUK_SINIR_EN_AZ, `${GUNLUK_SINIR_EN_AZ} ile ${GUNLUK_SINIR_EN_COK} arası`)
      .max(GUNLUK_SINIR_EN_COK, `${GUNLUK_SINIR_EN_AZ} ile ${GUNLUK_SINIR_EN_COK} arası`),
    mikrofon: z.boolean(),
    binKrediUsd: z.number({ message: "Sayı girin" }).positive("Sıfırdan büyük olmalı").max(1000, "Çok büyük").nullable(),
    isletmeAdi: z.string().trim().max(ISLETME_ADI_EN_UZUN, `En çok ${ISLETME_ADI_EN_UZUN} harf`),
  })
  .strict();

export type AsistanSesAyarGirdisi = z.input<typeof ayarSemasi>;

/** İşlem geçmişinin kısa satırı */
function ozet(a: AsistanSesAyari, subeAdi: string | null): string {
  const kimler = a.deneme ? `deneme: yalnız yönetici, ${subeAdi ?? "şube seçilmedi"}` : `roller: ${a.roller.map((r) => ROL_ADI[r]).join(", ")}`;
  return [a.enabled ? "açık" : "kapalı", kimler, `günde ${num(a.gunlukSinir)} görüşme`, a.mikrofon ? "mikrofon açık" : "mikrofon kapalı"].join(" · ");
}

/** Ayarlar › Asistan: bütün alanlar birlikte kaydedilir */
export async function updateAsistanSes(input: AsistanSesAyarGirdisi) {
  return attempt(async () => {
    const me = await requireAdmin();
    const data = ayarSemasi.parse(input);
    const subeler = await listBranches();
    const sube = data.denemeSubesi ? subeler.find((b) => b.id === data.denemeSubesi) : null;
    if (data.denemeSubesi && (!sube || !sube.active)) throw new UserError("Deneme şubesi bulunamadı ya da kapalı");
    if (data.enabled && data.deneme && !sube) throw new UserError("Deneme modunda asistanı açmak için deneme şubesini seçin");
    const saved = await saveAsistanSesAyari({ ...data, roller: [...data.roller] });
    await logActivity(me, "Asistan ayarı", ozet(saved, sube?.name ?? null));
    refresh();
    return saved;
  });
}
