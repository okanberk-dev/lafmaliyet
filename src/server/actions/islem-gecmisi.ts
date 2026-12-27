"use server";

import { z } from "zod";

import type { Dil } from "@/lib/dil";
import { ikiDilde, zMetin } from "@/lib/dil/hata";
import {
  ACTIVITY_KIND_IDS,
  dayLabeler,
  ESKI_ARALIK_IDS,
  ESKI_ARAMA_EN_COK,
  eskiAralikGunleri,
  eskiImlecCoz,
  eskiKisiCoz,
  eskiKisiSecenekleri,
  aramaSozcukleri,
  logBranchLabeler,
  logEntryOf,
  type ActivityKindId,
  type EskiAralik,
  type EskiKayit,
  type EskiKisi,
} from "@/lib/islem-gecmisi";
import { islemGecmisiHata, islemGecmisiMetin } from "@/lib/islem-gecmisi-metin";
import { todayTR } from "@/lib/reminders";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { eskiIslemSatirlari, islemHesaplari } from "@/server/data/islem-gecmisi";
import { getDb } from "@/server/db";
import { istekDili } from "@/server/dil";
import { ekranAcikOlmali } from "@/server/ekran-tipi";

import { attempt, UserError } from "./util";

export interface EskiIslemGirdisi {
  aralik: EskiAralik;
  /** Özel aralığın iki ucu (YYYY-MM-DD); öteki aralıklarda okunmaz */
  bas?: string | null;
  bit?: string | null;
  /** İşlem türü (kartın türleri ya da "diger"); boş: hepsi */
  tur?: ActivityKindId | "" | null;
  /** "hesap:<kimlik>" ya da "hesapsiz"; boş: herkes */
  kisi?: EskiKisi | "" | null;
  ara?: string | null;
  /** Önceki sayfanın döndürdüğü imleç ("Daha fazla"); boş: ilk sayfa */
  imlec?: string | null;
}

export interface EskiIslemSonucu {
  /** Aralığın çözülmüş iki ucu (kartın saat diliminde) */
  aralik: { bas: string; bit: string };
  kayitlar: EskiKayit[];
  sonraki: string | null;
  /** Kişi seçicisinin seçenekleri (yalnız ilk sayfada) */
  kisiler?: { value: EskiKisi; label: string }[];
}

const girdi = z.object({
  aralik: z.enum(ESKI_ARALIK_IDS, { message: zMetin(islemGecmisiHata, (m) => m.aralik) }),
  bas: z.string().max(10).nullish(),
  bit: z.string().max(10).nullish(),
  tur: z
    .string()
    .nullish()
    .refine((v) => !v || (ACTIVITY_KIND_IDS as readonly string[]).includes(v), zMetin(islemGecmisiHata, (m) => m.tur)),
  kisi: z
    .string()
    .max(30)
    .nullish()
    .refine((v) => !v || eskiKisiCoz(v) !== null, zMetin(islemGecmisiHata, (m) => m.kisi)),
  ara: z.string().max(ESKI_ARAMA_EN_COK, zMetin(islemGecmisiHata, (m) => m.arama)).nullish(),
  imlec: z
    .string()
    .max(60)
    .nullish()
    .refine((v) => !v || eskiImlecCoz(v) !== null, zMetin(islemGecmisiHata, (m) => m.sayfa)),
});

/** Özel aralığın reddi, istenen dilde */
function aralikHatasi(g: z.output<typeof girdi>, bugun: string, dil: Dil): string | null {
  const a = eskiAralikGunleri(g.aralik, bugun, g.bas, g.bit, dil);
  return "hata" in a ? a.hata : null;
}

/**
 * Ayarlar › İşlem geçmişi › Daha eski kayıtlar (docs/AYARLAR.md § 11): kartın son 60 kaydının ötesi. Tarih aralığı (bu
 * hafta, bu ay, geçen ay, en çok 366 günlük özel aralık), tür, kişi ve metin araması sunucuda; sayfa 50, imleçle "Daha
 * fazla". Yalnız yönetici (müdür ve personel kendi ana ekranına yönlenir); Ayarlar'ın kapalı olduğu şubede (para birimi ya
 * da tipi) reddedilir. Şube kapsamı kartınki: şube seçiliyken yalnız o şubenin kayıtları, şubesiz kayıt "Tümü"de; şubelerle
 * sınırlı yönetici yalnız kendi şubelerininkini ve kendi yaptığı şubesiz kaydı (islemKosulu). Yalnız
 * okur: kayıt silmez, değiştirmez, işlem geçmişine yazmaz.
 */
export async function eskiIslemKayitlari(input: EskiIslemGirdisi) {
  return attempt(async (): Promise<EskiIslemSonucu> => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/ayarlar");
    const g = girdi.parse(input);
    const dil = await istekDili();
    const bugun = todayTR();
    const aralik = eskiAralikGunleri(g.aralik, bugun, g.bas, g.bit, dil);
    if ("hata" in aralik) throw new UserError(ikiDilde((d) => aralikHatasi(g, bugun, d) ?? aralik.hata));
    const scope = await currentBranchScope();
    const db = getDb();
    const imlec = eskiImlecCoz(g.imlec);
    const [{ satirlar, sonraki }, accounts, branches] = await Promise.all([
      eskiIslemSatirlari(db, scope, {
        ...aralik,
        tur: (g.tur || null) as ActivityKindId | null,
        kisi: eskiKisiCoz(g.kisi),
        sozcukler: aramaSozcukleri(g.ara),
        dil,
        imlec,
      }, me),
      islemHesaplari(db, scope, me),
      listBranches(),
    ]);
    const accountById = new Map(accounts.map((x) => [x.id, x]));
    const branchNames = new Map(branches.map((b) => [b.id, b.name]));
    const ctx = { accounts, accountById, dayLabel: dayLabeler(new Date(), dil), branch: logBranchLabeler(branches, scope, dil), dil };
    const kayitlar = satirlar.map((l) => ({ ...logEntryOf(l, ctx), subeAdi: l.branchId ? (branchNames.get(l.branchId) ?? l.branchId) : islemGecmisiMetin(dil).isletmeGeneli }));
    return { aralik, kayitlar, sonraki, ...(imlec ? {} : { kisiler: eskiKisiSecenekleri(accounts, dil) }) };
  });
}
