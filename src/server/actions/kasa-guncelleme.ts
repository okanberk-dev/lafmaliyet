"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { asilposAyarHata } from "@/lib/asilpos/ayar-hata-metin";
import { asilposDurumMetin } from "@/lib/asilpos/durum-metin";
import { islemHedefi, kasaUcuIletisi, KURULUM_ID, simdiGuncelleMetni, type EslenmisKurulum } from "@/lib/asilpos/kasa-guncelleme";
import { ikiDilde } from "@/lib/dil/hata";
import type { StepUpConfirm } from "@/lib/step-up";
import { logActivity } from "@/server/actions/log";
import { attempt } from "@/server/actions/util";
import { kasaListesi, kasaUcunaGonder, type KasaUcuYaniti } from "@/server/asilpos/kasa-guncelleme";
import { requireAnaAdmin } from "@/server/auth/dal";
import { requireStepUp } from "@/server/auth/step-up";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";
import { istekDili } from "@/server/dil";
import { UserError } from "@/server/user-error";

/*
 * Yönetim konsolu › Lisans ve güncelleme › Kasaların güncellemesi (O1; docs/ASILPOS.md › Konsoldan kasa güncellemesi):
 * AsilPOS Merkez'in "Şimdi güncelle", "Sürümü sabitle" ve "Sabitlemeyi kaldır"ı, panelin imzalı isteğiyle
 * (src/server/asilpos/kasa-guncelleme.ts; kasa ucu api/_panel-kasa.ts). Yalnız asıl yönetici, yalnız konsol oturumuyla
 * (requireAnaAdmin) ve kendi parolasıyla (requireStepUp; hedef denetlendikten sonra, kasa ucuna gitmeden önce: açık
 * kalmış bir konsol oturumu kasalara tek dokunuşla komut gönderemesin). Hedef kurulum sunucuda Merkez'in güncel listesinden yeniden denetlenir (`hedefKasa`: panel şubesiyle
 * eşleşen, o şubenin güncel kurulumu; Merkez başka işletmelerin kasalarını da listeler). Kasa ucu lisansı, kurulumu,
 * sürümün kanalda olduğunu ve menü kipi / göç uyumunu kendisi denetler; kasa yeni sürümü yalnız gün kapalıyken kurar. Her
 * işlem panelin işlem geçmişine ve Uzaktan › Geçmiş'e yazılır; günlükteki ad sunucunun listesinden (istemciden değil).
 * İşlem geçmişi Türkçedir; dönen ileti isteğin dilinde (docs/DIL.md).
 */

const kurulum = z.string().regex(KURULUM_ID, asilposAyarHata.tr.kasa.anlasilamadi);

/** Hedef kurulumu Merkez'in listesinden denetler; geçmezse liste yenilenir (ekran eskimiştir) ve reddedilir */
async function hedefKasa(kurulumId: string) {
  const [r, tum] = await Promise.all([kasaListesi(), listBranches(getDb())]);
  if (!r.ok) throw new UserError(kasaUcuIletisi(r.error));
  // Kasası olan yalnız fiziksel şube (online kanalın kimliğine denk gelen bir şube kodu eşleşmesin); Silinenler'deki şube yok
  const subeler = tum.filter((b) => b.kind === "fiziksel" && !b.deletedAt);
  const h = islemHedefi(r.liste, kurulumId, subeler);
  if (!h.ok) {
    refresh();
    throw new UserError(kasaUcuIletisi(h.error));
  }
  const subeAdi = subeler.find((b) => b.id === h.satir.subeId)?.name ?? h.satir.subeId;
  return { satir: h.satir, liste: r.liste, etiket: kasaEtiketi(h.satir, subeAdi) };
}

const kasaEtiketi = (s: EslenmisKurulum, subeAdi: string | null) => [subeAdi, s.kurulum.ad].filter(Boolean).join(" · ") || s.kurulum.id;

/** Ucun hatası: durum değişmiş olabilirse (409, 404, zaman aşımı) liste yenilenir */
function ucHatasi(r: Extract<KasaUcuYaniti, { ok: false }>): never {
  if (r.yenile) refresh();
  throw new UserError(kasaUcuIletisi(r.error));
}

/** "Şimdi güncelle": kasa bir sonraki bağlantısında güncellemeyi alır, gün kapalıyken kurar */
export async function kasaSimdiGuncelle(input: { kurulum: string }, confirm?: StepUpConfirm) {
  return attempt(async () => {
    const me = await requireAnaAdmin("kasaGuncelleme");
    const d = z.object({ kurulum }).parse(input);
    const { etiket } = await hedefKasa(d.kurulum);
    await requireStepUp(me, confirm, `Kasayı şimdi güncelle: ${etiket}`, "AsilPOS"); // dil-sabit: işlem geçmişi
    const r = await kasaUcunaGonder("simdi-guncelle", { kurulum: d.kurulum });
    if (!r.ok) ucHatasi(r);
    const m = simdiGuncelleMetni(r.body, "tr");
    await logActivity(me, m.baslik, `${etiket} · ${m.metin}`.slice(0, 500), { branchId: null });
    refresh();
    if (!m.ok) throw new UserError(ikiDilde((dil) => simdiGuncelleMetni(r.body, dil).metin));
    return { metin: simdiGuncelleMetni(r.body, await istekDili()).metin };
  });
}

/** "Sürümü sabitle": kasaya "Bu sürümde kalsın" komutu (kanalın son 10 sürümünden biri); kasa bağlanınca uygular */
export async function kasaSurumuSabitle(input: { kurulum: string; build: number }, confirm?: StepUpConfirm) {
  return attempt(async () => {
    const me = await requireAnaAdmin("kasaGuncelleme");
    const d = z.object({ kurulum, build: z.number().int().positive() }).parse(input);
    const { etiket, liste } = await hedefKasa(d.kurulum);
    const surum = liste.surumler.find((v) => v.build === d.build)?.surum ?? null;
    await requireStepUp(me, confirm, `Kasanın sürümünü sabitle: ${etiket} · ${surum ?? `derleme ${d.build}`}`, "AsilPOS"); // dil-sabit: işlem geçmişi
    const r = await kasaUcunaGonder("sabitle", { kurulum: d.kurulum, build: d.build });
    if (!r.ok) ucHatasi(r);
    await logActivity(me, "Kasanın sürümü sabitlendi (konsol)", `${etiket} · ${surum ?? `derleme ${d.build}`}`, { branchId: null });
    refresh();
    return { metin: asilposDurumMetin(await istekDili()).guncelle.sabitlendi(surum) };
  });
}

/** "Sabitlemeyi kaldır": kasa olağan güncellemeye döner. `at`: ekranın gördüğü sabitleme (arada yenisi konduysa reddedilir) */
export async function kasaSabitlemeyiKaldir(input: { kurulum: string; at: number }, confirm?: StepUpConfirm) {
  return attempt(async () => {
    const me = await requireAnaAdmin("kasaGuncelleme");
    const d = z.object({ kurulum, at: z.number().int().nonnegative() }).parse(input);
    const { etiket } = await hedefKasa(d.kurulum);
    await requireStepUp(me, confirm, `Kasanın sabitlemesini kaldır: ${etiket}`, "AsilPOS"); // dil-sabit: işlem geçmişi
    const r = await kasaUcunaGonder("sabit-kaldir", { kurulum: d.kurulum, at: d.at });
    if (!r.ok) ucHatasi(r);
    await logActivity(me, "Kasanın sürüm sabitlemesi kaldırıldı (konsol)", etiket, { branchId: null });
    refresh();
    return { metin: asilposDurumMetin(await istekDili()).guncelle.sabitKalkti };
  });
}
