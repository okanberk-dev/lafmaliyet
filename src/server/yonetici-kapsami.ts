import "server-only";

import { and, eq, gt, gte, inArray, isNotNull, isNull, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";

import { ALL_BRANCHES, type BranchScope, tumuMu } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import type { Role } from "@/lib/constants";
import { addDays } from "@/lib/reminders";
import { realRoleOf } from "@/lib/roles";
import { kimlikZorunlu, VARSAYILAN_IS_TURU, VARSAYILAN_ULKE } from "@/lib/sube-tipi";
import { kapsamSecimiDogrula, KONSOL_METINLERI, type KapsamKisisi, type KapsamSecimi, type KutukSatiri } from "@/lib/yonetici-kapsami";
import { MAX_TOKEN_ATTEMPTS } from "@/server/auth/tokens";
import { schema as s, type DB } from "@/server/db";
import { kapsamliKisiOf, kiskac } from "@/server/kapsam-kosulu";
import { UserError } from "@/server/user-error";

/*
 * Yöneticinin şube kapsamının yazımı (docs/ROLLER.md › Şubelerle sınırlı yönetici): `users.branch_scoped` bayrağı ve
 * `user_branch_scopes` satırları her zaman aynı işlemde yazılır. Çağıranlar yalnız asıl yöneticinin eylemleri:
 * src/server/actions/settings.ts (yönetici açmak, yöneticilik vermek ve almak) ve src/server/actions/yonetici-kapsami.ts
 * (şubeleri değiştirmek). Bu dosya bilerek "use server" değil: buradaki işlevler istemciden çağrılamaz.
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Okur = Pick<DB, "select">;

/** Konsolun "Gördüğü şubeler" alanı; seçilmemişse "Yöneticinin göreceği şubeleri seçin" */
export const zKapsamSecimi = z.discriminatedUnion(
  "tur",
  [z.object({ tur: z.literal("tum") }), z.object({ tur: z.literal("secili"), subeler: z.array(z.string().max(64)).max(200).readonly() })],
  { message: KONSOL_METINLERI.SECIM_YOK },
);

/**
 * Seçimi denetler, şubeleri kütüğün sırasıyla verir. Seçim yoksa (eski sayfa, unutulan alan) ret: yönetici hesabı sessizce
 * bütün şubelere açılmaz
 */
export function gecerliKapsam(secim: KapsamSecimi | undefined, kutuk: readonly KutukSatiri[]): KapsamSecimi {
  if (!secim) throw new UserError(KONSOL_METINLERI.SECIM_YOK);
  const r = kapsamSecimiDogrula(secim, kutuk);
  if (!r.ok) throw new UserError(r.hata);
  return secim.tur === "tum" ? { tur: "tum" } : { tur: "secili", subeler: r.subeler };
}

/** Listelerin sütunu: hesabın kapsam satırlarının şubeleri; bayrağı kapalı hesapta null */
export function kapsamKimlikleri(): SQL<string[] | null> {
  return sql<string[] | null>`case when ${s.users}.branch_scoped then coalesce((select array_agg(k.branch_id) from ${s.userBranchScopes} k where k.user_id = ${s.users}.id), '{}'::text[]) end`;
}

/** Hesap şubelerle sınırlı yönetici mi */
const SINIRLI_YONETICI = sql`(${s.users.role} = 'admin' and ${s.users.branchScoped})`;

/** Hesabın kapsam satırlarında bu şubelerden biri var */
function kapsar(subeler: readonly string[]): SQL {
  if (!subeler.length) return sql`false`;
  return sql`exists (select 1 from ${s.userBranchScopes} k where k.user_id = ${s.users}.id and k.branch_id in (${sql.join(subeler.map((x) => sql`${x}`), sql`, `)}))`;
}

/** Şubelerinden biri bunlardan olan sınırlı yönetici */
const sinirliKapsar = (subeler: readonly string[]): SQL => sql`(${SINIRLI_YONETICI} and ${kapsar(subeler)})`;

/**
 * Kişi seçicilerinin ("Kasayı sayan", "Kime") hesap koşulu: başka şubelerle sınırlı yönetici bu şubenin listesinde çıkmaz.
 * `goren` şubelerle sınırlı yöneticiyse (docs/ROLLER.md) yalnız onun şubelerinin (`branchId` verilirse o şubenin) hesapları,
 * o şubeyle sınırlı yöneticiler ve işletme geneli onunsa şubesiz personel; bütün şubeleri gören yöneticinin adı ona gitmez.
 * Şubelerle sınırlı yönetici yokken koşul hiçbir satırı elemez (bugünkü liste)
 */
export function seciciHesapKosulu(branchId: string | undefined, goren: KapsamKisisi | null): SQL | undefined {
  const subeler = branchId ? [branchId] : goren?.subeKapsami;
  if (!subeler) return undefined;
  if (!goren) return sql`(not ${SINIRLI_YONETICI} or ${kapsar(subeler)})`;
  const kendi = subeler.length ? inArray(s.users.branchId, [...subeler]) : sql`false`;
  const subesiz = goren.anaIsletme ? sql`(${s.users.role} = 'staff' and ${s.users.branchId} is null)` : sql`false`;
  return sql`(${kendi} or ${subesiz} or ${sinirliKapsar(subeler)})`;
}

/** Kasanın kişilerini soran: raporun şubesi ve soranın bütün şubeleri gören yönetici olup olmadığı */
export interface KasaSorani {
  /** Kasası bilinmeyen kartta (Onaylar) yok */
  branchId?: string;
  genelYonetici: boolean;
}

/** Bütün şubeleri gören yönetici mi (müdür ve şubelerle sınırlı yönetici değil) */
export function genelYoneticiMi(me: { role: Role; realRole?: Role } | null): boolean {
  // yönetici-kapsamı: sube sınırlı yönetici kapsamliKisiOf ile ayrılır
  return me !== null && realRoleOf(me) === "admin" && !kapsamliKisiOf();
}

/** Kasa mağazanın ya da yurt dışı şubesinin mi (`kimlikZorunlu`); kütükte olmayan şube kapalı sayılır */
export async function magazaKasasi(db: Okur, branchId: string): Promise<boolean> {
  const [b] = await db.select({ country: s.branches.country, businessType: s.branches.businessType }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
  return !b || kimlikZorunlu(b);
}

/**
 * Kasa raporunun kişi seçicileri ("Kasayı sayan", "Kime", geç raporda "Teslim alan"): kafenin kasasında `seciciHesapKosulu`.
 * Mağazanın ve yurt dışı şubesinin kasasında yalnız o şubeye kilitli hesaplar ve şubelerinde o şube olan sınırlı yöneticiler
 * (vardiyanın ekip kuralı, `shiftCandidate`); bütün şubeleri gören yöneticiler yalnız kendi aralarında görünür. Kafelerin
 * kişisi mağazanın kasasında ne listede ne kayıtta (docs/ROLLER.md › Mağaza ile kafelerin ayrılığı)
 */
export async function kasaKisisiKosulu(db: Okur, { branchId, genelYonetici }: KasaSorani): Promise<SQL | undefined> {
  const goren = kapsamliKisiOf();
  if (!branchId || !(await magazaKasasi(db, branchId))) return seciciHesapKosulu(branchId, goren);
  const genel = genelYonetici ? sql`(${s.users.role} = 'admin' and not ${s.users.branchScoped})` : sql`false`;
  return sql`(${eq(s.users.branchId, branchId)} or ${sinirliKapsar([branchId])} or ${genel})`;
}

/** Bu kasayı son 60 günde saymış olanlar (başka şubeye geçmiş kişinin eski raporu formda boş görünmesin) */
export function sonSayanlar(db: Okur, branchId: string) {
  return db
    .select({ id: s.cashReports.countedBy })
    .from(s.cashReports)
    .where(and(eq(s.cashReports.branchId, branchId), isNotNull(s.cashReports.countedBy), gte(s.cashReports.date, addDays(businessDate(), -60))));
}

/**
 * Hesap bu kasanın raporuna kişi olarak yazılır mı (sayan, teslim alan): seçicinin göstermeyeceği hesap kimlikle de yazılmaz,
 * adı rapora geçmez. Mağazanın kasasında listenin kendisi; kafenin kasasında mağazaya ya da yurt dışı şubesine kilitli hesap
 * yazılmaz, şubelerle sınırlı yönetici yalnız kendi şubelerinin hesabını yazar. Kayıtlı kişinin kalması çağıranın işi
 */
export async function kasaKisisiYazilir(db: Okur, userId: number, o: KasaSorani & { branchId: string }): Promise<boolean> {
  const kosul = (await magazaKasasi(db, o.branchId)) ? await kasaKisisiKosulu(db, o) : and(seciciHesapKosulu(undefined, kapsamliKisiOf()), kafeninKisisi(o.branchId));
  const [izinli] = await db
    .select({ id: s.users.id })
    .from(s.users)
    .where(and(eq(s.users.id, userId), or(kosul, inArray(s.users.id, sonSayanlar(db, o.branchId)))))
    .limit(1);
  return Boolean(izinli);
}

/** Kafenin raporuna yazılabilir: mağazaya kilitli hesap ve yalnız başka şubelerle sınırlı yönetici değil */
function kafeninKisisi(branchId: string): SQL {
  const magazada = sql`exists (select 1 from ${s.branches} b where b.id = ${s.users}.branch_id and (b.country <> ${VARSAYILAN_ULKE} or b.business_type <> ${VARSAYILAN_IS_TURU}))`;
  return sql`(not ${magazada} and ${seciciHesapKosulu(branchId, null)})`;
}

/**
 * Seçime göre kişi listesi (hatırlatıcının "Kime"si, Maaşlar'ın hesap bağlantısı): "Tümü"de herkes, tek şube seçiliyken o
 * şubenin ve şubesiz hesaplar. İsteğin kişisi şubelerle sınırlı yöneticiyse `seciciHesapKosulu` (kıskaçtan geçmiş seçimle)
 */
export function hesapSeciciKosulu(scope: BranchScope): SQL | undefined {
  const goren = kapsamliKisiOf();
  if (goren) {
    const k = kiskac(scope);
    return seciciHesapKosulu(tumuMu(k) ? undefined : k, goren);
  }
  // yönetici-kapsamı: sube şubelerle sınırlı yönetici yukarıda
  return scope === ALL_BRANCHES ? undefined : or(isNull(s.users.branchId), eq(s.users.branchId, scope));
}

/** `hesapSeciciKosulu`'nun sütun hâli: hesap kişinin listesinde mi (şubelerle sınırlı yönetici değilse hep true) */
export function secilebilirHesap(): SQL<boolean> {
  return sql<boolean>`coalesce(${hesapSeciciKosulu(ALL_BRANCHES) ?? sql`true`}, false)`;
}

/** Hesabın kapsam satırlarını seçime eşitler (önce hepsi silinir). Bayrağı aynı işlemde çağıran yazar */
export async function kapsamSatirlariniYaz(tx: Tx, userId: number, secim: KapsamSecimi, yazan: number): Promise<void> {
  await tx.delete(s.userBranchScopes).where(eq(s.userBranchScopes.userId, userId));
  if (secim.tur === "secili" && secim.subeler.length) await tx.insert(s.userBranchScopes).values(secim.subeler.map((branchId) => ({ userId, branchId, createdBy: yazan })));
}

/**
 * Daraltma eski bağlantıları kapatır (K21): yeni kümenin dışındaki, yönetici olmayan hesapların kullanılmamış ve süresi
 * dolmamış davet ve parola bağlantılarının süresi hemen biter (bağlantıyı kimin oluşturduğu yazmaz, bu yüzden hepsi; yenisi
 * ucuz). Şubesiz hesaplarınki yalnız yeni küme bütün Türk lirası şubelerini kapsamıyorsa (`ortak` false). Dönen sayı onay
 * penceresininkiyle aynı kuralla: deneme sınırına takılmış (zaten çalışmayan) bağlantı sayılmaz
 */
export async function kapsamDisiBaglantilariKapat(tx: Tx, subeler: readonly string[], ortak: boolean): Promise<number> {
  const now = new Date();
  const disarida = subeler.length ? notInArray(s.users.branchId, [...subeler]) : sql`${s.users.branchId} is not null`;
  const kapanan = await tx
    .update(s.userTokens)
    .set({ expiresAt: now })
    .where(
      and(
        isNull(s.userTokens.usedAt),
        gt(s.userTokens.expiresAt, now),
        inArray(s.userTokens.userId, tx.select({ id: s.users.id }).from(s.users).where(and(ne(s.users.role, "admin"), ortak ? disarida : or(isNull(s.users.branchId), disarida)))),
      ),
    )
    .returning({ attempts: s.userTokens.attempts });
  return kapanan.filter((t) => t.attempts < MAX_TOKEN_ATTEMPTS).length;
}
