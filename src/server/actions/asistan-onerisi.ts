"use server";

import type { OneriSonucu } from "@/lib/assistant/oneri";
import { requireAdmin } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { oneriyiAc, oneriyiKapat } from "@/server/asistan-onerisi";
import { currentBranchScope } from "@/server/branch-scope";
import { cozHata } from "@/lib/dil/hata";
import { istekDili } from "@/server/dil";

/*
 * İçgörüler kartındaki "Asistanın önerisi"nin düğmeleri (AS1-7; docs/ASISTAN-ISLEMLER.md § 1.20). Asistanın araçları
 * değildir: model çağıramaz, yalnız kullanıcının dokunuşu. Yazım yapmaz: "Kartı aç" yalnız bekleyen onay kartını açar
 * (planOp), "Kapat" yalnız kişinin öneri kaydına yazar. Genel bakış sayfası şeride prop olarak verir (OneriEylemleri). Kartın Onayla'sı ayrı eylemdir (assistant-ops.ts) ve asıl eylemin
 * kendi yetki, kapalı ay ve mühür denetimlerini çalıştırır. Oturum burada okunur: yalnız yönetici (personel ve müdür kendi
 * ana ekranına döner). Öneri kartı şubelerle sınırlı yöneticide kapalıdır: kapı sınıfsız, eylemler ona da kapanır.
 */

/** "Kartı aç": öneriyi yeniden denetler ve onay kartını açar (hiçbir şey yazılmaz); kart asistanın sohbetine düşer */
export async function asistanOnerisiniAc(oneri: unknown): Promise<OneriSonucu> {
  return tutucuyla(async () => {
    const me = await requireAdmin();
    const dil = await istekDili();
    const r = await oneriyiAc({ id: me.id, role: me.role }, oneri, { scope: await currentBranchScope(), dil });
    return r.ok ? r : { ok: false, message: cozHata(r.message, dil) };
  });
}

/** "Kapat": öneri bu kişiye 7 gün gelmez */
export async function asistanOnerisiniKapat(oneri: unknown): Promise<{ ok: true } | { ok: false; message: string }> {
  return tutucuyla(async () => {
    const me = await requireAdmin();
    const r = await oneriyiKapat({ id: me.id, role: me.role }, oneri);
    return r.ok ? r : { ok: false, message: cozHata(r.message, await istekDili()) };
  });
}
