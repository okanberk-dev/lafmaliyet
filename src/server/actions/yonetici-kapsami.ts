"use server";

import { eq, sql } from "drizzle-orm";
import { refresh, revalidatePath } from "next/cache";
import { z } from "zod";

import { isAnaAdminEmail, yoneticiHesabi } from "@/lib/asil-yonetici";
import { silinmis } from "@/lib/branches";
import { dilli } from "@/lib/dil/hata";
import { kullaniciHata } from "@/lib/kullanici-hata-metin";
import type { StepUpConfirm } from "@/lib/step-up";
import {
  anaIsletmeyiKapsar,
  hesapKapsami,
  kapsamDaralir,
  kapsamParmakIzi,
  kapsamSecimiAdi,
  kapsamSecimiOf,
  KONSOL_METINLERI,
  SUBENIN_YONETICILERI,
  subesizKalan,
  type KapsamSecimi,
  type KutukSatiri,
} from "@/lib/yonetici-kapsami";
import { requireAnaAdmin } from "@/server/auth/dal";
import { requireStepUp } from "@/server/auth/step-up";
import { listBranchesTam } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { gecerliKapsam, kapsamDisiBaglantilariKapat, kapsamSatirlariniYaz, zKapsamSecimi } from "@/server/yonetici-kapsami";

import { logActivity } from "./log";
import { createUser } from "./settings";
import { attempt, UserError } from "./util";

/*
 * Yöneticinin gördüğü şubeler (docs/ROLLER.md › Şubelerle sınırlı yönetici): yalnız asıl yönetici, yalnız Yönetim
 * konsolunda ve kendi parolasıyla değiştirir. Her değişiklik yöneticinin açık oturumlarını kapatır (oturum sürümü tam bir
 * artar) ve işlem geçmişine yazılır. `seen`: pencerenin açıldığı andaki seçimin parmak izi; arada değiştiyse yazılmaz.
 */

const zId = z.number().int().positive();
const zSeen = z.string().max(20_000);

type Okuyan = DB | Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Hesabın bugünkü seçimi (Silinenler'deki şube sayılmaz: listelerde de görünmez); hedef uygun değilse ret */
async function hedefiOku(db: Okuyan, userId: number, kutuk: readonly KutukSatiri[], kilitle: boolean) {
  const sorgu = db
    .select({ id: s.users.id, name: s.users.name, email: s.users.email, role: s.users.role, branchScoped: s.users.branchScoped })
    .from(s.users)
    .where(eq(s.users.id, userId))
    .limit(1);
  const [u] = await (kilitle ? sorgu.for("update") : sorgu);
  if (!u) throw new UserError(dilli(kullaniciHata, (m) => m.bulunamadi));
  if (!yoneticiHesabi(u.role)) throw new UserError(KONSOL_METINLERI.YALNIZ_YONETICI);
  if (isAnaAdminEmail(u.email)) throw new UserError(KONSOL_METINLERI.ASIL_SINIRLANMAZ);
  const satirlar = u.branchScoped ? await db.select({ id: s.userBranchScopes.branchId }).from(s.userBranchScopes).where(eq(s.userBranchScopes.userId, userId)) : [];
  const secim = kapsamSecimiOf(
    hesapKapsami(
      { role: u.role, branchScoped: u.branchScoped, asil: false },
      satirlar.map((r) => r.id),
      kutuk,
    )!,
  );
  return { u, secim };
}

/** Şubenin sayfasından gelen kimlik: kütükte ve Silinenler'de olmayan şube */
function sayfaninSubesi(subeId: string, kutuk: readonly KutukSatiri[]): KutukSatiri {
  const b = kutuk.find((x) => x.id === subeId);
  if (!b || silinmis(b)) throw new UserError(KONSOL_METINLERI.SUBE_YOK);
  return b;
}

/**
 * Bütün kapsam değişikliklerinin ortak gövdesi: kapı (asıl yönetici, konsol) → hedef → yeni seçimin denetimi → değişiklik
 * yoksa yazmadan biter → kendi parolası → tek işlemde kilit, `seen`, satırlar, bayrak, oturum sürümü ve (daraltmada) eski
 * bağlantılar → işlem geçmişi. `yeni` bugünkü seçimden yeni seçimi kurar ya da reddeder; `subeId` şubenin sayfasından
 * gelen değişiklikte o şube (kütükte ve silinmemiş olmalı; işlem geçmişinde adı yazılır)
 */
async function kapsamiDegistir(o: {
  userId: number;
  seen: string;
  confirm?: StepUpConfirm;
  subeId?: string;
  yeni: (once: KapsamSecimi, kutuk: readonly KutukSatiri[]) => KapsamSecimi;
}): Promise<{ kapanan: number }> {
  const me = await requireAnaAdmin("yoneticiKapsami");
  const userId = zId.parse(o.userId);
  const seen = zSeen.parse(o.seen);
  const db = getDb();
  // yönetici-kapsamı: tam-kutuk konsol: kapsam seçimi bütün kütükle doğrulanır
  const kutuk = await listBranchesTam();
  const sube = o.subeId === undefined ? null : sayfaninSubesi(o.subeId, kutuk);
  const { u, secim: once } = await hedefiOku(db, userId, kutuk, false);
  const sonra = gecerliKapsam(o.yeni(once, kutuk), kutuk);
  if (kapsamParmakIzi(once) === kapsamParmakIzi(sonra)) {
    refresh();
    return { kapanan: 0 };
  }
  await requireStepUp(me, o.confirm, `yöneticinin şubelerini değiştirme: ${u.email}`); // dil-sabit: işlem geçmişi
  const kapanan = await db.transaction(async (tx) => {
    const simdi = await hedefiOku(tx, userId, kutuk, true);
    if (kapsamParmakIzi(simdi.secim) !== seen || kapsamParmakIzi(simdi.secim) !== kapsamParmakIzi(once)) return null;
    await kapsamSatirlariniYaz(tx, userId, sonra, me.id);
    await tx
      .update(s.users)
      .set({ branchScoped: sonra.tur === "secili", sessionVersion: sql`${s.users.sessionVersion} + 1` })
      .where(eq(s.users.id, userId));
    if (sonra.tur === "tum" || !kapsamDaralir(once, sonra)) return 0;
    return kapsamDisiBaglantilariKapat(tx, sonra.subeler, anaIsletmeyiKapsar(sonra.subeler, kutuk));
  });
  refresh();
  if (kapanan === null) throw new UserError(KONSOL_METINLERI.SEEN_DEGISTI);
  revalidatePath("/yonetim/yoneticiler");
  if (sube) revalidatePath(`/yonetim/sube/${sube.id}`);
  await logActivity(
    me,
    "Yöneticinin şubeleri değişti",
    `${u.name} (${u.email}): ${kapsamSecimiAdi(once, kutuk, "tr")} → ${kapsamSecimiAdi(sonra, kutuk, "tr")}${sube ? ` · ${SUBENIN_YONETICILERI.BASLIK}: ${sube.name}` : ""}${kapanan ? ` · ${kapanan} bekleyen bağlantı kapandı` : ""}`,
    { branchId: null },
  );
  return { kapanan };
}

/** Konsol › Yöneticiler › İşlemler › Şubeleri değiştir: "Bütün şubeler" ya da seçili şubeler */
export async function yoneticiKapsaminiKaydet(userId: number, secim: KapsamSecimi, seen: string, confirm?: StepUpConfirm) {
  return attempt(async () => {
    const yeni = zKapsamSecimi.parse(secim);
    return kapsamiDegistir({ userId, seen, confirm, yeni: () => yeni });
  });
}

/** Şubeler › şube › Var olan yöneticiye bu şubeyi ekle: yalnız zaten şubelerle sınırlı yöneticiye */
export async function subeyiYoneticiyeEkle(subeId: string, userId: number, seen: string, confirm?: StepUpConfirm) {
  return attempt(async () =>
    kapsamiDegistir({
      userId,
      seen,
      confirm,
      subeId: z.string().max(64).parse(subeId),
      yeni: (once) => {
        if (once.tur === "tum") throw new UserError(SUBENIN_YONETICILERI.ZATEN_GORUYOR);
        return { tur: "secili", subeler: [...once.subeler.filter((id) => id !== subeId), subeId] };
      },
    }),
  );
}

/**
 * Şubeler › şube › Bu şubeden çıkar. Son (açık) şube çıkarılmaz: boş liste hiçbir zaman "bütün şubeler" olmaz; ekran bunun
 * yerine erişimi kapatmayı önerir (setUserActive)
 */
export async function yoneticiyiSubedenCikar(subeId: string, userId: number, seen: string, confirm?: StepUpConfirm) {
  return attempt(async () =>
    kapsamiDegistir({
      userId,
      seen,
      confirm,
      subeId: z.string().max(64).parse(subeId),
      yeni: (once, kutuk) => {
        if (once.tur === "tum") throw new UserError(SUBENIN_YONETICILERI.ZATEN_GORUYOR);
        if (!once.subeler.includes(subeId)) return once;
        const kalan = subesizKalan(once, subeId, kutuk);
        if (!kalan) throw new UserError(KONSOL_METINLERI.SON_SUBE);
        return kalan;
      },
    }),
  );
}

/** Şubeler › şube › Yalnız bu şubeyle sınırla: bütün şubeleri gören yöneticiyi, açık onayla, tek şubeye indirir */
export async function yoneticiyiSubeyleSinirla(subeId: string, userId: number, seen: string, confirm?: StepUpConfirm) {
  return attempt(async () =>
    kapsamiDegistir({
      userId,
      seen,
      confirm,
      subeId: z.string().max(64).parse(subeId),
      yeni: (once) => {
        if (once.tur !== "tum") throw new UserError(SUBENIN_YONETICILERI.ZATEN_SINIRLI);
        return { tur: "secili", subeler: [subeId] };
      },
    }),
  );
}

/**
 * Şubeler › şube › Yönetici ekle: davetle açılan yeni yönetici, baştan yalnız bu şubeyle sınırlı (createUser: hesap ve şube
 * satırı tek işlemde; bir an bile bütün şubeleri görmez). Parolasını davet bağlantısıyla kendisi kurar. Kapalı şubeye
 * yönetici eklenmez
 */
export async function subeyeYoneticiDavetEt(subeId: string, kisi: { name: string; email: string; locale?: "tr" | "en" }, confirm?: StepUpConfirm) {
  return attempt(async () => {
    await requireAnaAdmin("yoneticiKapsami");
    // yönetici-kapsamı: tam-kutuk konsol: şubenin sayfası
    const sube = sayfaninSubesi(z.string().max(64).parse(subeId), await listBranchesTam());
    if (!sube.active) throw new UserError(SUBENIN_YONETICILERI.KAPALI);
    const r = await createUser({ mode: "invite", name: kisi.name, email: kisi.email, role: "admin", active: true, branchId: null, kapsam: { tur: "secili", subeler: [sube.id] }, ...(kisi.locale ? { locale: kisi.locale } : {}) }, confirm);
    if (!r.ok) throw new UserError(r.error);
    revalidatePath("/yonetim/yoneticiler");
    revalidatePath(`/yonetim/sube/${sube.id}`);
    return r.data;
  });
}
