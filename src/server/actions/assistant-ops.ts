"use server";

import { CONFIRM_AMOUNTS_MAX, onayIstegi, type OnayIstegi, type OpOutcome } from "@/lib/assistant/ops";
import { sinirMetin } from "@/lib/assistant/sinir-metin";
import type { Dil } from "@/lib/dil";
import { kanalAcik } from "@/server/ai/asistan-kanali";
import { requireRoleSinif, type CurrentUser } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { istekDili } from "@/server/dil";
import { cancelOp, confirmOp, readOp, undoOp, type OpUser } from "@/server/assistant-ops/confirm";

/*
 * Panel asistanının onay kartı düğmeleri (docs/ASISTAN-ISLEMLER.md). Yazım YALNIZ burada olur: kişinin tarayıcısı çağırınca.
 * `hemen` sınıfındaki işte onay kişinin sözüdür (kart canlı akıştan gelir gelmez tarayıcı çağırır), `birKez` işte Onayla'sı,
 * `ikiKez` işte Onayla'sı ve Kesin yap'ı; sınıfa sunucu karar verir (izin-kapisi.ts). Model hiçbirini veremez: bu bir Server
 * Action'dır (Next'in köken denetimi), sohbet ucu bunu çağırmaz. Oturum burada okunur; yönetici ya da şubesinde müdür değilse hiçbir şey yapılmaz (kurallar confirm.ts'te:
 * müdür yalnız kendi işlemlerinde ve şubesinde, AS1-6). Asıl eylemler kendi yetki denetimlerini (`requireAdmin`,
 * `requireCan`, şube kilidi) ve refresh()'lerini çalıştırır: ekran onaydan sonra yenilenir. Şubelerle sınırlı yöneticide
 * (docs/ROLLER.md) düğme kanalla birlikte açılır ve kapanır (asistan-kanali.ts); kartın işini ve şubesini confirm.ts'in kapısı sorar.
 */

/**
 * Oturumun kart kullanıcısı: kapı yönetici ve müdür (`requireRoleSinif`; personel bugünkü gibi kendi ana ekranına döner), rol
 * oturumdan, müdürde şubesiyle (confirm.ts onun işlemlerine ve şubesine bakar)
 */
function opUser(me: CurrentUser): OpUser {
  // yönetici-kapsamı: muaf kartın sahibinin rolü; sınırlı yöneticinin işini ve şubesini confirm.ts sorar (kartReddi)
  const role = me.role === "admin" ? "admin" : me.role === "manager" ? "manager" : "staff";
  return { id: me.id, name: me.name, role, branchId: role === "manager" ? (me.branchId ?? null) : null };
}

/** Kanalı kapalı sınırlı yöneticide düğme çalışmaz, kart olduğu gibi bekler; öbür hesaplarda hep null */
async function kanalRet(me: CurrentUser, dil: Dil): Promise<OpOutcome | null> {
  return (await kanalAcik("yazili", me)) ? null : { status: "refused", message: sinirMetin(dil).kapali, undoUntil: null };
}

/**
 * Kartın onayı: planı tek kullanımlık tüketir, yeniden doğrular, asıl eylemi çağırır. İki kez sorulan işte ilk çağrı yalnız
 * birinci onaydır (hiçbir şey yazılmaz, yanıtta ikinci soru ve anahtar), ikincisi o anahtarla yazar. `typed`: yüksek riskli
 * kartta ikinci onaydan önce yeniden yazılan tutarlar (AS1-5); sunucu saklı kartla karşılaştırır. `istek`: ops.ts OnayIstegi
 */
export async function confirmAssistantOp(opId: string, typed: readonly string[] = [], istek: OnayIstegi = {}): Promise<OpOutcome> {
  return tutucuyla(async () => {
    const me = await requireRoleSinif("sube", "admin", "manager");
    const dil = await istekDili();
    return (await kanalRet(me, dil)) ?? confirmOp(opUser(me), opId, new Date(), Array.isArray(typed) ? typed.slice(0, CONFIRM_AMOUNTS_MAX) : [], dil, onayIstegi(istek));
  });
}

/** Kartın Vazgeç'i: bekleyen plan kapanır, hiçbir şey değişmez */
export async function cancelAssistantOp(opId: string): Promise<OpOutcome> {
  return tutucuyla(async () => {
    const me = await requireRoleSinif("sube", "admin", "manager");
    const dil = await istekDili();
    return (await kanalRet(me, dil)) ?? cancelOp(opUser(me), opId, new Date(), dil);
  });
}

/** Kartın durumu (salt okur): sayfa işlem sürerken yenilendiyse kart sonucu buradan okur */
export async function readAssistantOp(opId: string): Promise<OpOutcome> {
  return tutucuyla(async () => {
    const me = await requireRoleSinif("sube", "admin", "manager");
    const dil = await istekDili();
    return (await kanalRet(me, dil)) ?? readOp(opUser(me), opId, new Date(), dil);
  });
}

/**
 * Sonuç kartının Geri al'ı (yalnız katalogda geri alması tanımlı işlemlerde, 1 saat). `diffSeen`: kart tutmayan doğrulamanın
 * farkını gösteriyor; göstermiyorsa fark varken geri alınmaz, fark döner
 */
export async function undoAssistantOp(opId: string, diffSeen: boolean): Promise<OpOutcome> {
  return tutucuyla(async () => {
    const me = await requireRoleSinif("sube", "admin", "manager");
    const dil = await istekDili();
    return (await kanalRet(me, dil)) ?? undoOp(opUser(me), opId, new Date(), diffSeen === true, dil);
  });
}
