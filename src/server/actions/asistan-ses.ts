"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { asistanAyarMetin } from "@/lib/asistan-ses/ayar-metin";
import { asistanKurulumMetin } from "@/lib/asistan-ses/kurulum-metin";
import { BRANCH_ID_PATTERN } from "@/lib/branches";
import { dilli, zMetin } from "@/lib/dil/hata";
import { num } from "@/lib/format"; // dil-sabit: işlem geçmişi
import { loadAsistanSesAyari, saveAsistanSesAyari } from "@/server/asistan-ses/ayar";
import { ASISTAN_ROLLERI, AYLIK_TAVAN_EN_AZ_USD, AYLIK_TAVAN_EN_COK_USD, GUNLUK_SINIR_EN_AZ, GUNLUK_SINIR_EN_COK, ISLETME_ADI_EN_UZUN, type AsistanSesAyari } from "@/server/asistan-ses/bayrak";
import { KurulumKapali, kurulumuOnizle, kurulumYetkisi, kurulumuUygula, type OnizlemeSonucu, type UygulamaSonucu } from "@/server/asistan-ses/kurulum-dugmesi";
import { kurulumDugmesiDeps } from "@/server/asistan-ses/kurulum-sunucu";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { asistanGuncellemesiniSifirla } from "@/server/jobs/asistan-guncelleme";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

/*
 * Ayarlar › Asistan (docs/ASISTAN-SES.md › Ayarlar): yalnız yönetici. Kayıt zod'dan geçer (personel rolü seçenekte yok),
 * deneme şubesi panelin etkin bir şubesi olmalı; her kayıt İşlem geçmişi'ne kısa bir satır yazar.
 * Sesli asistanın kurulumu (önizleme ve uygulama) yalnız asıl yöneticinin: yetki ve ortam kurulum-dugmesi.ts'te denetlenir.
 */

/** Rolün satırdaki adı. dil-sabit-blok: işlem geçmişi */
const ROL_ADI: Record<(typeof ASISTAN_ROLLERI)[number], string> = { admin: "yönetici", manager: "müdür" };

/** Zod iletisi iki dilde: değeri Türkçesidir, kişinin dilindekini `attempt` yazar */
const z2 = (f: (m: (typeof asistanAyarMetin)["tr"]["ret"]) => string) => zMetin(asistanAyarMetin, (m) => f(m.ret));
const sinirDisi = z2((m) => m.arasi(GUNLUK_SINIR_EN_AZ, GUNLUK_SINIR_EN_COK));

const tavanDisi = z2((m) => m.arasi(AYLIK_TAVAN_EN_AZ_USD, AYLIK_TAVAN_EN_COK_USD));

const ayarSemasi = z
  .object({
    enabled: z.boolean(),
    deneme: z.boolean(),
    denemeSubesi: z.string().regex(BRANCH_ID_PATTERN, z2((m) => m.subeSecin)).nullable(),
    roller: z.array(z.enum(ASISTAN_ROLLERI)).min(1, z2((m) => m.rolSecin)).max(ASISTAN_ROLLERI.length),
    gunlukSinir: z
      .number({ message: z2((m) => m.sayi) })
      .int(z2((m) => m.tamSayi))
      .min(GUNLUK_SINIR_EN_AZ, sinirDisi)
      .max(GUNLUK_SINIR_EN_COK, sinirDisi),
    mikrofon: z.boolean(),
    binKrediUsd: z.number({ message: z2((m) => m.sayi) }).positive(z2((m) => m.sifir)).max(1000, z2((m) => m.buyuk)).nullable().optional(),
    /** Sesin aylık harcama sınırı ve (üstte) kredinin fiyatı: yalnız asıl yöneticinin formu gönderir */
    aylikTavanUsd: z
      .number({ message: z2((m) => m.sayi) })
      .int(z2((m) => m.tamSayi))
      .min(AYLIK_TAVAN_EN_AZ_USD, tavanDisi)
      .max(AYLIK_TAVAN_EN_COK_USD, tavanDisi)
      .optional(),
    isletmeAdi: z.string().trim().max(ISLETME_ADI_EN_UZUN, z2((m) => m.harf(ISLETME_ADI_EN_UZUN))),
  })
  .strict();

export type AsistanSesAyarGirdisi = z.input<typeof ayarSemasi>;

/** İşlem geçmişinin kısa satırı. dil-sabit-blok: kaydedenin dili ne olursa olsun Türkçe */
function ozet(a: AsistanSesAyari, subeAdi: string | null, tavanDegisti: boolean): string {
  const kimler = a.deneme ? `deneme: yalnız yönetici, ${subeAdi ?? "şube seçilmedi"}` : `roller: ${a.roller.map((r) => ROL_ADI[r]).join(", ")}`;
  return [a.enabled ? "açık" : "kapalı", kimler, `günde ${num(a.gunlukSinir)} görüşme`, a.mikrofon ? "mikrofon açık" : "mikrofon kapalı", ...(tavanDegisti ? [`sesin aylık sınırı ${num(a.aylikTavanUsd)} $`] : [])].join(" · ");
}

/** Ayarlar › Asistan: bütün alanlar birlikte kaydedilir */
export async function updateAsistanSes(input: AsistanSesAyarGirdisi) {
  return attempt(async () => {
    const me = await requireAdmin();
    const data = ayarSemasi.parse(input);
    const subeler = await listBranches();
    const sube = data.denemeSubesi ? subeler.find((b) => b.id === data.denemeSubesi) : null;
    if (data.denemeSubesi && (!sube || !sube.active)) throw new UserError(dilli(asistanAyarMetin, (m) => m.ret.denemeSubesiYok));
    if (data.enabled && data.deneme && !sube) throw new UserError(dilli(asistanAyarMetin, (m) => m.ret.denemeSubesiSecin));
    const eski = await loadAsistanSesAyari();
    const aylikTavanUsd = data.aylikTavanUsd ?? eski.aylikTavanUsd;
    const binKrediUsd = data.binKrediUsd === undefined ? eski.binKrediUsd : data.binKrediUsd;
    const asil = kurulumYetkisi(me, process.env);
    if (aylikTavanUsd !== eski.aylikTavanUsd && !asil) throw new UserError(dilli(asistanAyarMetin, (m) => m.ret.tavanYetki));
    // Bildirilmeyen harcama bu fiyatla hesaplanır: düşürülürse aylık sınır dolmaz
    if (binKrediUsd !== eski.binKrediUsd && !asil) throw new UserError(dilli(asistanAyarMetin, (m) => m.ret.krediYetki));
    const saved = await saveAsistanSesAyari({ ...data, aylikTavanUsd, binKrediUsd, roller: [...data.roller] });
    await logActivity(me, "Asistan ayarı", ozet(saved, sube?.name ?? null, aylikTavanUsd !== eski.aylikTavanUsd));
    // Asistan kapalıyken çıkan sürüm de kendiliğinden güncellensin (docs/ASISTAN-SES.md › Kendiliğinden güncelleme)
    if (saved.enabled && !eski.enabled) await asistanGuncellemesiniSifirla();
    refresh();
    return saved;
  });
}

/** Yetkisi ya da ortamı uygun olmayan çağrı, kişinin dilinde cümleyle döner */
async function kapiyla<T>(is: () => Promise<T>): Promise<T> {
  try {
    return await is();
  } catch (e) {
    if (e instanceof KurulumKapali) throw new UserError(dilli(asistanKurulumMetin, (m) => m.engel[e.neden]));
    throw e;
  }
}

/** Sesli asistanda ne değişecek: ses hizmetine hiçbir şey yazmaz */
export async function asistanKurulumunuOnizle() {
  return attempt(async (): Promise<OnizlemeSonucu> => {
    const me = await requireAdmin();
    const r = await kapiyla(() => kurulumuOnizle(me, kurulumDugmesiDeps()));
    // Fark yoksa son kurulumun kaydı yenilenir: kart "Güncel" olsun
    if (r.durum === "guncel") refresh();
    return r;
  });
}

const parmakIziSemasi = z.string().regex(/^[0-9a-f]{64}$/, zMetin(asistanKurulumMetin, (m) => m.onizlemeEski));

/** Onaylanan önizlemeyi yazar; önizlemeden sonra asistan değiştiyse yazmaz, yeni önizlemeyi döndürür */
export async function asistanKurulumunuUygula(parmakIzi: string) {
  return attempt(async (): Promise<UygulamaSonucu> => {
    const me = await requireAdmin();
    const onaylanan = parmakIziSemasi.parse(parmakIzi);
    const r = await kapiyla(() => kurulumuUygula(me, onaylanan, kurulumDugmesiDeps()));
    // dil-sabit-blok: işlem geçmişi
    if (r.durum === "tamam") await logActivity(me, "Asistan ayarı", ["sesli asistanın kurulumu güncellendi", r.uygulanamayanlar.length ? `${num(r.uygulanamayanlar.length)} ayar uygulanamadı` : null].filter(Boolean).join(" · "));
    else if (r.durum === "durdu" && r.yazim !== "yok") await logActivity(me, "Asistan ayarı", "sesli asistanın kurulumu yarıda kaldı");
    refresh();
    return r;
  });
}
