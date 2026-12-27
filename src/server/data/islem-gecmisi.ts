import "server-only";

import { and, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";

import { KASA_YAZARI, OTOMATIK_YAZAR } from "@/lib/asilpos/eski-adlar";
import type { BranchScope } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { IMPORT_ACTIVITY_LABEL, OLD_IMPORT_ACTIVITY } from "@/lib/import-labels";
import {
  ACTIVITY_KINDS,
  ESKI_SAYFA,
  eskiImlecYaz,
  ISLEM_SAAT_DILIMI,
  KATLA_HEDEF,
  KATLA_KAYNAK,
  kayittakiSozler,
  likeDeseni,
  OTHER_ACTIVITY_KIND,
  TR_BUYUK,
  TR_KUCUK,
  type ActivityKindId,
  type ActivityRow,
} from "@/lib/islem-gecmisi";
import { kapsamliMi, kisiKumesi, type KapsamKisisi } from "@/lib/yonetici-kapsami";
import { branchWhere } from "@/server/branch-scope";
import { type DB, schema as s } from "@/server/db";
import { kiskac } from "@/server/kapsam-kosulu";

/**
 * Ayarlar › İşlem geçmişi › Daha eski kayıtlar (docs/AYARLAR.md § 11): tarih aralığı, tür, kişi ve metin araması
 * veritabanında; sıra (an, kimlik) azalan, sayfa 50, imleçle "Daha fazla". Yalnız okur. Şube kapsamı kartın son 60
 * kaydıyla aynı kural (`islemKosulu`): şube seçiliyken yalnız o şubenin kayıtları, şubesiz kayıt yalnız "Tümü"de.
 */
export interface EskiSorgu {
  /** Aralığın iki ucu (YYYY-MM-DD, kartın saat diliminde; ikisi de dahil) */
  bas: string;
  bit: string;
  tur: ActivityKindId | null;
  kisi: { hesap: number } | "hesapsiz" | null;
  /** Katlanmış sözcükler (aramaSozcukleri): her biri kayıtta geçmeli */
  sozcukler: readonly string[];
  /** Okuyanın dili: İngilizcede "assistant" ve "System" kayıttaki karşılığını da arar (kayittakiSozler) */
  dil?: Dil;
  imlec: { at: string; id: number } | null;
}

const a = s.activityLog;
const u = s.users;

/** İşlem geçmişine bakan kişi */
export type IslemBakan = KapsamKisisi & { id: number };

/**
 * İşlem geçmişinin şube koşulu (kart ve daha eski kayıtlar): `branchWhere`. Şubelerle sınırlı yönetici (docs/ROLLER.md) kendi
 * şubelerinin kayıtlarını görür; şubesiz kayıt giriş ve hesap işidir, yalnız kendi yaptığını görür (şubelerinin hepsi
 * seçiliyken; tek şubeli yöneticide hep)
 */
export function islemKosulu(scope: BranchScope, me: IslemBakan): SQL | undefined {
  const sube = branchWhere(s.activityLog.branchId, scope);
  if (!kapsamliMi(me) || kiskac(scope) !== kisiKumesi(me)) return sube;
  return or(sube, and(isNull(s.activityLog.branchId), eq(s.activityLog.userId, me.id)));
}

/**
 * Kayıtların hesapları (ad ve e-posta; kişi seçicisi): bütün hesaplar. Şubelerle sınırlı yöneticide yalnız gördüğü kayıtları
 * yazan hesaplar: başka işletmenin kişisinin adı ve e-postası ona gitmez
 */
export async function islemHesaplari(db: DB, scope: BranchScope, me: IslemBakan): Promise<{ id: number; name: string; email: string }[]> {
  const kosul = kapsamliMi(me) ? inArray(s.users.id, db.selectDistinct({ id: s.activityLog.userId }).from(s.activityLog).where(islemKosulu(scope, me))) : undefined;
  return db.select({ id: s.users.id, name: s.users.name, email: s.users.email }).from(s.users).where(kosul);
}

/** Kartın gösterdiği işlem adı (ilk aktarım "İlk veri aktarımı"; activityActionLabel'ın veritabanındaki karşılığı) */
const etiket = sql`(case when ${a.action} = ${OLD_IMPORT_ACTIVITY} then ${IMPORT_ACTIVITY_LABEL} else ${a.action} end)`;

/** Türkçe küçük harf (toLocaleLowerCase("tr-TR")'nin karşılığı; yerel ayardan bağımsız) */
const trKucuk = (x: SQL) => sql`lower(translate(${x}, ${TR_BUYUK}, ${TR_KUCUK}))`;
/** Aramanın katlaması (aramaKatla'nın karşılığı) */
const katla = (x: SQL) => sql`lower(translate(${x}, ${KATLA_KAYNAK}, ${KATLA_HEDEF}))`;
const icinde = (x: SQL, parca: string) => sql`${x} ilike ${likeDeseni(parca)} escape '\\'`;

/**
 * İşlemin türü, kartın kuralıyla (activityKindOf): türler sırayla denenir, ilk eşleşen kazanır, hiçbiri değilse "diger"
 */
function turIfadesi(): SQL {
  const ad = trKucuk(etiket);
  const kollar = ACTIVITY_KINDS.map((k) => sql`when ${sql.join(k.keys.map((key) => icinde(ad, key)), sql` or `)} then ${k.kind}`);
  return sql`(case ${sql.join(kollar, sql` `)} else ${OTHER_ACTIVITY_KIND.kind} end)`;
}

/**
 * Kayıttaki ad, kartın gösterdiği gibi: kasanın eski adla yazılan satırları bugünkü adıyla (sütunun kendi çevirisi,
 * src/server/db/schema/temel.ts authorText), boş ad "Sistem"
 */
const kayittakiAd = sql`(case ${sql.join(
  [OTOMATIK_YAZAR, KASA_YAZARI].map((eski) => sql`when ${a.userName} = ${eski} then ${a.userName.mapFromDriverValue(eski)}`),
  sql` `,
)} else coalesce(nullif(trim(${a.userName}), ''), 'Sistem') end)`;

/**
 * Aramanın baktığı metin: işlem adı, ayrıntı, kayıttaki ad ("Sistem" dahil), aracı ve hesabın bugünkü adı ve e-postası
 * (adını sonradan değiştiren hesabın eski kayıtları bugünkü adıyla da bulunur)
 */
const samanlik = sql`concat_ws(' ', ${katla(etiket)}, ${katla(sql`coalesce(${a.detail}, '')`)}, ${katla(kayittakiAd)}, coalesce(${a.via}, ''), ${katla(sql`coalesce(${u.name}, '')`)}, lower(coalesce(${u.email}, '')))`;

/** Bir sayfa kayıt ve sonraki sayfanın imleci (yoksa null) */
export async function eskiIslemSatirlari(db: DB, scope: BranchScope, q: EskiSorgu, me: IslemBakan): Promise<{ satirlar: ActivityRow[]; sonraki: string | null }> {
  const kosullar: (SQL | undefined)[] = [
    sql`${a.at} >= (${q.bas}::date::timestamp at time zone ${ISLEM_SAAT_DILIMI})`,
    sql`${a.at} < ((${q.bit}::date + 1)::timestamp at time zone ${ISLEM_SAAT_DILIMI})`,
    q.tur ? sql`${turIfadesi()} = ${q.tur}` : undefined,
    q.kisi === "hesapsiz" ? isNull(a.userId) : q.kisi ? eq(a.userId, q.kisi.hesap) : undefined,
    ...q.sozcukler.map((w) => or(...[w, ...(q.dil === "en" ? kayittakiSozler(w) : [])].map((x) => icinde(samanlik, x)))),
    q.imlec ? sql`(${a.at}, ${a.id}) < (${q.imlec.at}::timestamptz, ${q.imlec.id})` : undefined,
  ];
  const rows = await db
    .select({
      id: a.id,
      at: a.at,
      userName: a.userName,
      userId: a.userId,
      via: a.via,
      action: a.action,
      detail: a.detail,
      branchId: a.branchId,
      // İmleç için anın tamamı (mikrosaniye): Date milisaniyeye yuvarlar
      tam: sql<string>`to_char(${a.at} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
    })
    .from(s.activityLog)
    .leftJoin(u, eq(u.id, a.userId))
    .where(and(islemKosulu(scope, me), ...kosullar))
    .orderBy(desc(a.at), desc(a.id))
    .limit(ESKI_SAYFA + 1);
  const sayfa = rows.slice(0, ESKI_SAYFA);
  const son = sayfa.at(-1);
  return {
    satirlar: sayfa.map((r) => ({ id: r.id, at: r.at, userName: r.userName, userId: r.userId, via: r.via, action: r.action, detail: r.detail, branchId: r.branchId })),
    sonraki: rows.length > ESKI_SAYFA && son ? eskiImlecYaz(son.tam, son.id) : null,
  };
}
