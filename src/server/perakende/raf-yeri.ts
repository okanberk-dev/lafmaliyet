import "server-only";

import { eq, sql } from "drizzle-orm";
import { after } from "next/server";

import { hasFeature } from "@/lib/branch-features";
import { rafYeriSec, type RafKaydi, type RafYeri } from "@/lib/perakende/raf-yeri";
import { isTuruOf } from "@/lib/sube-tipi";
import { schema as s, type DB } from "@/server/db";
import { touchBranchMenu } from "@/server/menu/sale-items";

/**
 * Ürünün son bilinen yeri, okuma (docs/PERAKENDE-KATALOG.md §9 › Son bilinen yer; kural src/lib/perakende/raf-yeri.ts): uygulanmış
 * sayımların geri alınmamış okutmalarındaki raf notu ve bölüm. Sayım, okutma ve stok yalnız okunur, hiçbir şey yazılmaz; miktar
 * okunmaz. Süren, bekleyen, onaylı, iptal ve geri çekilmiş sayım sayılmaz: açık sayımda sayan kişi başkasının ne okuttuğunu
 * göremez. Sayımın deneme işareti okunmaz: mal gerçekten o raftadır.
 *
 * Yer kasaya menü kalemiyle gider (`raf`; src/server/perakende/kasa-menu.ts). Onu değiştiren olay şubenin menü işaretini
 * oynatır: sayım uygulanınca, deponun ve bölümün adı ya da arşivi değişince yazımın işleminden sonra (`rafIsaretiniOynat`);
 * stok ya da iç depolar açılıp kapanınca yazımla aynı işlemde (`rafOzelligiIsareti`)
 */

type Okuyan = Pick<DB, "select" | "execute">;
type Yazan = Parameters<typeof touchBranchMenu>[0];
type Sube = Parameters<typeof hasFeature>[0];

const pgDizi = (ids: readonly number[]) => `{${ids.join(",")}}`;

/** Okutma canlı (geri alınmamış, geri alma değil), üründe ve raf notlu ya da bölümlü; `o` okutmaların takma adı */
const notluOkutma = sql.raw(
  "o.urun_id is not null and (o.bolum_id is not null or btrim(o.bolum) <> '') and o.geri_alinan is null and not exists (select 1 from magaza_stok_okutmalari g where g.geri_alinan = o.id)",
);

/**
 * Ürünlerin son bilinen yerleri (`urunIds` null: şubenin bütün ürünleri); yeri bilinmeyen ürün sonuçta yoktur. Stok özelliği
 * kapalı şubede okutmalara gidilmez, iç depolar kapalıyken deponun yeri okunmaz, arşivdeki depo atlanır. Kapısız, sunucu içi:
 * çağıranın kapısı geçilmiştir
 */
export async function rafYerleri(db: Okuyan, subeId: string, urunIds: readonly number[] | null): Promise<Map<number, RafYeri[]>> {
  if (urunIds && !urunIds.length) return new Map();
  const b = s.branches;
  const [sube] = await db.select({ id: b.id, kind: b.kind, active: b.active, features: b.features, locale: b.locale }).from(b).where(eq(b.id, subeId));
  if (!sube || !hasFeature(sube, "stok")) return new Map();
  // Her yerde son notlu okutması en yeni sayım (sira = 1); yazım farkları ve arşivdeki bölüm saf kuralda
  const rows = (await db.execute(sql`
    with n as (
      select b.depo_id, o.belge_id, o.urun_id, o.bolum_id, case when o.bolum_id is null then o.bolum end raf, max(o.zaman) an
      from magaza_stok_okutmalari o join magaza_stok_belgeleri b on b.id = o.belge_id
      where b.branch_id = ${subeId} and b.tur = 'sayim' and b.durum = 'uygulandi' and ${notluOkutma}
        ${urunIds ? sql`and o.urun_id = any(${pgDizi(urunIds)}::int[])` : sql``}
        ${hasFeature(sube, "icdepo") ? sql`` : sql`and b.depo_id is null`}
      group by 1, 2, 3, 4, 5
    ), k as (
      select n.*, max(an) over (partition by depo_id, urun_id, belge_id) belge_an from n
    ), r as (
      select k.*, dense_rank() over (partition by depo_id, urun_id order by belge_an desc, belge_id desc) sira from k
    )
    select r.urun_id, r.depo_id, d.ad depo_adi, r.belge_id, coalesce(t.ad, r.raf) raf, t.arsivlendi_at is not null arsiv, (extract(epoch from r.an) * 1000)::float8 an
    from r left join magaza_depolari d on d.id = r.depo_id left join magaza_depo_bolumleri t on t.id = r.bolum_id
    where r.sira = 1 and d.arsivlendi_at is null
  `)) as unknown as { urun_id: number; depo_id: number | null; depo_adi: string | null; belge_id: number; raf: string | null; arsiv: boolean; an: number }[];
  return rafYeriSec(
    rows.map((r): RafKaydi => ({ urunId: r.urun_id, depoId: r.depo_id, depoAdi: r.depo_adi, belgeId: r.belge_id, raf: r.raf, arsiv: r.arsiv, an: Number(r.an) })),
    sube.locale,
  );
}

/** Verilen sayımlardan birinde yeri değiştiren okutma var mı */
async function notluSayimVar(db: Pick<DB, "execute">, sayimlar: readonly number[]): Promise<boolean> {
  const rows = (await db.execute(sql`select 1 from magaza_stok_okutmalari o where o.belge_id = any(${pgDizi(sayimlar)}::int[]) and ${notluOkutma} limit 1`)) as unknown as unknown[];
  return rows.length > 0;
}

/**
 * Yer değişmiş olabilir: şubenin menü işaretini bir kez oynatır ki kasa menüyü yeniden sorsun. `sayimlar` verilirse yalnız
 * birinde raf notu ya da bölüm varken. Çağıranın işlemi bittikten sonra çağrılır ve yanıttan sonra çalışır (`after`): kasanın
 * bildirimi bunu beklemez, buradaki hata bildirime ve belgeye ulaşmaz. İşaret kaçarsa metin bir sonraki menü değişikliğiyle iner. Kasa
 * tam bu arada sorarsa yeni metni alır; menü bir kez daha iner ve günlükteki "touchBranchMenu çağırmıyor" uyarısı boşunadır.
 * İstek dışında (betik, test) bir şey yapmaz
 */
export function rafIsaretiniOynat(db: DB, subeId: string, sayimlar?: readonly number[]): void {
  if (sayimlar && !sayimlar.length) return;
  try {
    after(async () => {
      try {
        if (!sayimlar || (await notluSayimVar(db, sayimlar))) await touchBranchMenu(db, [subeId]);
      } catch (e) {
        console.error(`[asilpos menu] sube=${subeId} raf işareti oynatılamadı`, e instanceof Error ? e.name : "bilinmiyor");
      }
    });
  } catch {
    // İstek dışında kasaya haber gitmez
  }
}

/** Mağazada stok ya da iç depolar açılıp kapanıyorsa kasadaki yerler de değişir: işaret yazımla aynı işlemde oynar */
export async function rafOzelligiIsareti(tx: Yazan, eski: Sube, yeni: Sube): Promise<void> {
  if (isTuruOf(yeni.businessType) !== "perakende") return;
  if ((["stok", "icdepo"] as const).some((f) => hasFeature(eski, f) !== hasFeature(yeni, f))) await touchBranchMenu(tx, [yeni.id]);
}
