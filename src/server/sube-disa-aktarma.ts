import "server-only";

import { sql, type SQL } from "drizzle-orm";

import {
  DISA_AKTARMA_SAYFA,
  DISA_AKTARMA_SURUMU,
  DISA_AKTARMA_TABLOLARI,
  disaAktarmaSatiri,
  KISISEL_KART_ONEKI,
  sutunDosyayaGirer,
  type DisaAktarmaTablosu,
} from "@/lib/sube-disa-aktarma";
import { accountNs } from "@/lib/parasut/accounts";

import type { DB } from "./db";
import { subeninIstekleri } from "./staff-requests/branch";
import { subeDurumuOku } from "./sube-durumu";
import { subeninElleHucreleri } from "./sube-kapali-ay";

/**
 * Şubenin kayıtlarının dışa aktarması (docs/SUBE.md › Şube işlemleri › Dışa aktarma; tablo listesi ve çıkarılan sütunlar
 * src/lib/sube-disa-aktarma.ts). Dosya parça parça üretilir: tek anlık görüntüden tablo tablo, her tablo birincil anahtar sırasıyla sayfalı
 * (`DISA_AKTARMA_SAYFA`) okunur ve her sayfa hemen yazılır; yanıt bellekte toplanmaz (Vercel'in yanıt sınırı akışta yok).
 * Yalnız okur. Yetki denetimi burada değil: çağıran uç konsol oturumunu ve asıl yöneticiyi ister
 */

type Reader = DB | Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Tablonun şubeye ait satırlarının koşulu (çocukta ebeveynin koşulu alt sorgu olarak) */
export function disaAktarmaKosulu(t: DisaAktarmaTablosu, id: string): SQL {
  const k = t.kosul;
  if (k.tur === "sutun") return sql`(${sql.join(k.sutunlar.map((c) => sql`${sql.identifier(c)} = ${id}`), sql` or `)})`;
  if (k.tur === "asistan-isi") {
    // Planın kendi satırı bütün adımlarının metnini taşır: kişisel adımı olan plan da çıkar, öteki adımları kalır
    const kisisel = sql`starts_with(tool, ${KISISEL_KART_ONEKI})`;
    return sql`(${sql.identifier(k.sutun)} = ${id} and not ${kisisel} and id not in (select plan_id from assistant_ops where plan_id is not null and ${kisisel}))`;
  }
  if (k.tur === "dizi") return sql`${id} = any(${sql.identifier(k.sutun)})`;
  if (k.tur === "elle-hucre") return subeninElleHucreleri(id);
  if (k.tur === "urun-esleme") return sql`starts_with(${sql.identifier(k.sutun)}, ${`p:${accountNs(id)}`})`;
  const ebeveyn = DISA_AKTARMA_TABLOLARI.find((x) => x.tablo === k.ebeveyn);
  if (!ebeveyn) throw new Error(`dışa aktarma: ${t.tablo} tablosunun ebeveyni (${k.ebeveyn}) listede yok`);
  return sql`${sql.identifier(k.sutun)} in (select ${sql.identifier(k.ebeveynSutun)} from ${sql.identifier(k.ebeveyn)} where ${disaAktarmaKosulu(ebeveyn, id)})`;
}

interface TabloBicimi {
  /** Okunacak sütunların ifadesi: sırlar hiç okunmaz, ikili sütunun (bytea) yerine bayt boyutu (`<sütun>_boyut`) */
  secim: SQL;
  /** Sayfalı okumanın değişmeyen sırası: birincil anahtar; anahtarsız tabloda satırın kendi metni */
  sira: SQL;
}

/** Tabloların okunacak sütunları ve sırası, veritabanının kendi tanımından */
async function tabloBicimleri(db: Reader, tablolar: readonly string[]): Promise<Map<string, TabloBicimi>> {
  const rows = await db.execute<{ tablo: string; sutun: string; tur: string; anahtar: number | null }>(sql`
    select c.relname as tablo, a.attname as sutun, format_type(a.atttypid, null) as tur, array_position(i.indkey::int2[], a.attnum) as anahtar
    from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    left join pg_index i on i.indrelid = c.oid and i.indisprimary
    where c.relnamespace = 'public'::regnamespace and c.relname in (${sql.join(tablolar.map((t) => sql`${t}`), sql`, `)})
    order by c.relname, a.attnum`);
  const out = new Map<string, TabloBicimi>();
  for (const tablo of tablolar) {
    const sutunlar = [...rows].filter((r) => r.tablo === tablo);
    const secim = sutunlar.flatMap((r) =>
      r.tur === "bytea"
        ? [sql`octet_length(x.${sql.identifier(r.sutun)}) as ${sql.identifier(`${r.sutun}_boyut`)}`]
        : sutunDosyayaGirer(tablo, r.sutun)
          ? [sql`x.${sql.identifier(r.sutun)}`]
          : [],
    );
    const anahtar = sutunlar.filter((r) => r.anahtar !== null).sort((a, b) => Number(a.anahtar) - Number(b.anahtar));
    out.set(tablo, { secim: sql.join(secim, sql`, `), sira: anahtar.length ? sql.join(anahtar.map((r) => sql`x.${sql.identifier(r.sutun)}`), sql`, `) : sql`x::text` });
  }
  return out;
}

const json = (v: unknown) => JSON.stringify(v);

/**
 * Dosyanın parçaları: `{ "surum": 1, "olusturuldu": …, "sube": {…}, "tablolar": { "<tablo>": [ … ], … }, "satirSayilari":
 * { "<tablo>": n, … }, "durum": { "<anahtar>": … }, "tamam": true }`. `durum`: şubenin durum kayıtları (kasa kaydı, Paraşüt
 * eşitlemesi …; src/server/sube-durumu.ts), sırlar hariç. Şube yoksa `sube` null, tablolar ve `durum` boş. Sırlar okunmaz, satırlar bir de
 * disaAktarmaSatiri'ndan geçer. `tamam` en sonda: yarıda kesilen dosya geçerli JSON değildir. Tek anlık görüntü için
 * çağıran işlemin içinde verir (subeKayitlariAkisi)
 */
export async function* subeKayitlariParcalari(db: Reader, id: string, now: Date = new Date()): AsyncGenerator<string> {
  const [subeSatiri] = await db.execute<Record<string, unknown>>(sql`select * from "branches" where "id" = ${id}`);
  yield `{"surum":${DISA_AKTARMA_SURUMU},"olusturuldu":${json(now.toISOString())},"sube":${json(subeSatiri ? disaAktarmaSatiri("branches", subeSatiri) : null)},"tablolar":{`;
  const sayilar: Record<string, number> = {};
  if (subeSatiri) {
    const istekler = (await subeninIstekleri(db, id)).map((x) => sql`${x.id}`);
    const tablolar = [
      ...DISA_AKTARMA_TABLOLARI.filter((t) => t.tablo !== "branches").map((t) => ({ tablo: t.tablo, kosul: disaAktarmaKosulu(t, id) })),
      // Personel isteklerinin şubesi sütunda değil, konuda ve yükte durur (src/server/staff-requests/branch.ts)
      { tablo: "staff_requests", kosul: istekler.length ? sql`id in (${sql.join(istekler, sql`, `)})` : sql`false` },
    ];
    const bicimler = await tabloBicimleri(db, tablolar.map((t) => t.tablo));
    let ilkTablo = true;
    for (const { tablo, kosul } of tablolar) {
      yield `${ilkTablo ? "" : ","}${json(tablo)}:[`;
      ilkTablo = false;
      const { secim, sira } = bicimler.get(tablo)!;
      let sayi = 0;
      for (let offset = 0; ; offset += DISA_AKTARMA_SAYFA) {
        const rows = await db.execute<Record<string, unknown>>(
          sql`select ${secim} from ${sql.identifier(tablo)} x where ${kosul} order by ${sira} limit ${DISA_AKTARMA_SAYFA} offset ${offset}`,
        );
        if (rows.length) yield (sayi ? "," : "") + rows.map((r) => json(disaAktarmaSatiri(tablo, r))).join(",");
        sayi += rows.length;
        if (rows.length < DISA_AKTARMA_SAYFA) break;
      }
      sayilar[tablo] = sayi;
      yield "]";
    }
  }
  yield `},"satirSayilari":${json(sayilar)},"durum":${json(subeSatiri ? await subeDurumuOku(db, id) : {})},"tamam":true}`;
}

/**
 * Dosyanın akışı (Web ReadableStream; okuyan yavaşsa üretim bekler). Bütün tablolar tek bir salt okur işlemde, işlemin
 * başındaki anlık görüntüden okunur (REPEATABLE READ): kapalı şubenin hâlâ gün gönderen kasası indirme sırasında yazsa da
 * satır atlanmaz ve çiftlenmez. `bitince` yalnız bütün parçalar yazıldıktan sonra, akış kapanmadan çağrılır; okuyan yarıda
 * bırakırsa ya da okuma düşerse işlem geri alınır, akış hatayla biter ve `bitince` çağrılmaz
 */
export function subeKayitlariAkisi(db: Pick<DB, "transaction">, id: string, now: Date, bitince: () => Promise<void>): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const yazici = writable.getWriter();
  const uret = async () => {
    let basladi = false;
    await db.transaction(
      async (tx) => {
        // Bağlantı düşünce işlem yeniden denenirse dosyanın başı ikinci kez yazılmasın
        if (basladi) throw new Error("dışa aktarma yarıda kaldı");
        for await (const parca of subeKayitlariParcalari(tx, id, now)) {
          basladi = true;
          await yazici.write(enc.encode(parca));
        }
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
    await bitince();
    await yazici.close();
  };
  uret().catch((e) => {
    console.error("[sube-disa-aktarma] dosya yarıda kaldı", e);
    yazici.abort(e).catch(() => {});
  });
  return readable;
}
