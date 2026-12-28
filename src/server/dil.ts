import "server-only";

import { eq, inArray } from "drizzle-orm";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { cache } from "react";

import "@/lib/auth-metin";

import { isAnaAdmin } from "@/lib/asil-yonetici";
import { evDiliCoz, gecerliDil, iletiDiliCoz, istekDiliCoz, magazaDiliCoz, VARSAYILAN_DIL, type Dil, type KisiDiliGirdisi } from "@/lib/dil";
import { DIL_CEREZI } from "@/lib/dil/cerez";
import { cozHata } from "@/lib/dil/hata";
import { BRANCH_ROLES } from "@/lib/roles";
import { tasiniyorMetin } from "@/lib/tasiniyor-metin";
import { isYonetimHost } from "@/lib/yonetim-host";
import { getYonetimUser, oturumDilKisisi } from "@/server/auth/dal";
import { requestUser } from "@/server/auth/istek-kullanicisi";
import { getDb, schema as s } from "@/server/db";
import { tasiniyorMu, tasiniyorYaniti } from "@/server/db/tasiniyor";
import { istekAni } from "@/server/istek-ani";

/**
 * İsteğin dili (docs/DIL.md; kurallar src/lib/dil): oturumdaki kişinin dili (konsol adresinde konsol oturumunun); oturum
 * yoksa giriş sayfasının dili. Yalnız istek anında çizilen bölümde (Suspense içinde) ve eylemde çağrılır; önceden
 * çizilen kabukta dile bağlı metin durmaz.
 */

/** İstek dışında (betik, zamanlanmış iş, istek bağlamı kurmayan test) null; Next'in kendi kesmeleri yeniden fırlatılır */
async function istekte<T>(oku: () => Promise<T>): Promise<T | null> {
  try {
    return await oku();
  } catch (e) {
    unstable_rethrow(e);
    return null;
  }
}

/**
 * İstekteki kişi; oturum yoksa null. Oturum şube seçimiyle aynı okumadan gelir (`requestUser`: ek sorgu yok); iki adımlıyı
 * henüz kurmamış kişi de kendi dilinde görür
 */
const istekKisisi = cache(async (): Promise<KisiDiliGirdisi | null> => {
  await istekAni();
  const host = await istekte(async () => (await headers()).get("host"));
  return isYonetimHost(host) ? getYonetimUser() : ((await requestUser()) ?? istekte(oturumDilKisisi));
});

/** Giriş sayfasının dili: bu cihazda düğmeyle seçilmişse o, yoksa Türkçe (tarayıcının diline bakılmaz) */
export async function girisDili(): Promise<Dil> {
  const v = await istekte(async () => (await cookies()).get(DIL_CEREZI)?.value);
  return gecerliDil(v) ? v : VARSAYILAN_DIL;
}

/** Panelin ve konsolun ekranlarının, eylemlerin iletilerinin ve asistanın dili */
export const istekDili = cache(async (): Promise<Dil> => {
  const kisi = await istekKisisi();
  return kisi ? istekDiliCoz(kisi) : girisDili();
});

/** Eylemin `attempt` dışında döndürdüğü iletinin isteğin dilindeki sözü (src/lib/dil/hata.ts); sonucun biçimi değişmez */
export async function iletiCevir<T extends { error?: string }>(sonuc: T): Promise<T> {
  return sonuc.error ? { ...sonuc, error: cozHata(sonuc.error, await istekDili()) } : sonuc;
}

/** Yolun (route) hata yanıtı kişinin dilinde: metin Türkçesiyle verilir, defterdeki karşılığı yazılır */
export async function hataYaniti(metin: string, status: number): Promise<Response> {
  return Response.json({ error: cozHata(metin, await istekDili()) }, { status });
}

/** Panel taşınırken yazan yolların yanıtı kişinin dilinde (src/server/db/tasiniyor.ts); hata taşınmadan değilse null */
export async function tasiniyorHataYaniti(e: unknown): Promise<Response | null> {
  return tasiniyorMu(e) ? tasiniyorYaniti(e, { error: tasiniyorMetin(await istekDili()).ileti }) : null;
}

/** Girişten önceki formun dili: sayfanın gösterildiği dil formdadır (`dil`), yoksa isteğin dili */
export async function formIletisi(formData: FormData): Promise<(metin: string) => string> {
  const v = formData.get("dil");
  const dil = gecerliDil(v) ? v : await istekDili();
  return (metin) => cozHata(metin, dil);
}

/** Mağaza ekranlarının dili: kişinin seçimi, yoksa seçili şubenin dili */
export async function magazaDili(sube: { locale?: string | null } | null | undefined): Promise<Dil> {
  return magazaDiliCoz((await istekKisisi()) ?? {}, sube?.locale);
}

/** Kişilere giden iletilerin dili (e-posta, bildirim, zil; zamanlanmış işler): kimlik → dil. Bilinmeyen kimlik yok */
export async function iletiDilleriOf(userIds: readonly number[], db: Pick<ReturnType<typeof getDb>, "select"> = getDb()): Promise<Map<number, Dil>> {
  const kimlikler = [...new Set(userIds)];
  if (!kimlikler.length) return new Map();
  const kisiler = await db
    .select({ id: s.users.id, email: s.users.email, role: s.users.role, locale: s.users.locale, branchId: s.users.branchId, branchScoped: s.users.branchScoped, branchLocale: s.branches.locale })
    .from(s.users)
    .leftJoin(s.branches, eq(s.branches.id, s.users.branchId))
    .where(inArray(s.users.id, kimlikler));
  // yönetici-kapsamı: muaf kişinin kendi kapsamının dili (veri değil)
  const kapsamli = kisiler.filter((u) => u.role === "admin" && u.branchScoped && !isAnaAdmin(u)).map((u) => u.id);
  const kapsam = kapsamli.length
    ? await db
        .select({ userId: s.userBranchScopes.userId, locale: s.branches.locale, deletedAt: s.branches.deletedAt })
        .from(s.userBranchScopes)
        .innerJoin(s.branches, eq(s.branches.id, s.userBranchScopes.branchId))
        .where(inArray(s.userBranchScopes.userId, kapsamli))
    : [];
  return new Map(
    kisiler.map((u) => {
      const ev = evDiliCoz({
        // yönetici-kapsamı: muaf yalnız iletinin dili; sınırlı yöneticinin şubeleri alt satırda
        branchId: (BRANCH_ROLES as readonly string[]).includes(u.role) ? u.branchId : null,
        branchLocale: u.branchLocale,
        // İletinin kapısı ekranların çevrilip çevrilmediğine bakmaz
        ekranlarTamam: true,
        kapsamDilleri: kapsamli.includes(u.id) ? kapsam.filter((k) => k.userId === u.id && !k.deletedAt).map((k) => k.locale) : null,
      });
      return [u.id, iletiDiliCoz({ locale: u.locale, ...ev })] as const;
    }),
  );
}

/** Bir kişiye giden iletinin ve davet, parola bağlantısının dili */
export const iletiDiliOf = async (userId: number): Promise<Dil> => (await iletiDilleriOf([userId])).get(userId) ?? VARSAYILAN_DIL;

/** Sekme başlığının sonundaki ad; Türkçesi düzenlerin kalıbı (src/app/panel/layout.tsx, konsolun layout.tsx'i) */
const BASLIK_EKI = { panel: "Asil admin panel", konsol: "Management console" } as const;

/**
 * Çevrilmiş sayfanın `generateMetadata`'sı: `baslik` kişinin dilinde. Türkçede düzenin kalıbı eki koyar (bugünkü başlık);
 * İngilizcede başlık tam yazılır: düzenin kalıbı önceden çizilir, kişiyi bilmez
 */
export async function sayfaBasligi(baslik: (dil: Dil) => string, alan: keyof typeof BASLIK_EKI = "panel"): Promise<Metadata> {
  const dil = await istekDili();
  return { title: ekliBaslik(baslik(dil), dil, alan) };
}

/** Başlığın `title` alanı, ardındaki ad `dil`de: Türkçede düzenin kalıbı, İngilizcede tam başlık. Dilini kendi bulan sayfa (giriş, davet) doğrudan kullanır */
export const ekliBaslik = (baslik: string, dil: Dil, alan: keyof typeof BASLIK_EKI = "panel"): NonNullable<Metadata["title"]> =>
  dil === "tr" ? baslik : { absolute: `${baslik} · ${BASLIK_EKI[alan]}` };

/**
 * Mağaza sayfasının `generateMetadata`'sı: başlık ekranın dilinde hazır gelir (magazaDili: kişinin, seçmemişse şubenin dili),
 * ardındaki panelin adı kişinin dilinde. Dil seçmeyende düzenin kalıbı eki koyar (bugünkü başlık)
 */
export async function hazirBaslik(baslik: string): Promise<Metadata> {
  return { title: ekliBaslik(baslik, await istekDili()) };
}
