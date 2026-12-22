import "server-only";

import { and, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";

import { aramaParcalari, fold, hepsiTabloda, kokArama } from "@/lib/perakende/magaza-arama";

/**
 * Mağaza ürün aramasının veritabanı karşılığı (docs/PERAKENDE-KATALOG.md §9.2): harf katlaması ("cift kisilik" → "Çift
 * Kişilik") ve İngilizce → Türkçe eşanlamlılar src/lib/perakende/magaza-arama.ts'in kuralıyla, satırlar istemciye ya da
 * sunucuya çekilmeden sorgunun içinde. İki yolun aynı sonucu verdiği tests/magaza-urun-db.test.ts'te sabittir.
 *
 * Aranan sütunlar çağırandan gelir (ürünün adı ve nitelikleri); tabloya bağlı değildir. Katlanmış metin satır başına bir kez
 * hesaplanır (alt sorgu, `offset 0`: düzleştirilmez).
 */

/** Aranan metnin en uzun hali (ürün adının sınırı): uzunu kesilir */
export const ARAMA_EN_COK = 200;

/** Türkçe harmanlama (docs: DIL-SPEC D16): "ı" "h" ile "i" arasında, "ç" "c"den sonra; iki dilde de aynı */
export function turkceSira(sutun: SQLWrapper): SQL {
  return sql`${sutun} collate "tr-x-icu"`;
}

/** Stok kodunun ekrandaki yazımının (`skuGosterimi`) SQL'i: sondaki nokta ve boşluk sayılmaz */
export function noktasizSku(sutun: SQLWrapper): SQL {
  return sql`rtrim(${sutun}, ' .')`;
}

/** `fold`'un SQL'i: aksan atılır, küçülür, ı → i (İ ayrışınca I + nokta olur) */
function katla(metin: SQLWrapper): SQL {
  return sql`replace(lower(regexp_replace(normalize(${metin}, NFD), '[\\u0300-\\u036f]', '', 'g')), 'ı', 'i')`;
}

const AD = sql`k.ad`;
const HEPSI = sql`k.hepsi`;
/** Sözcük sınırı: katlanmış metinde harf ya da rakam olmayan yer (`similarTokens`) */
const BAS = "(^|[^a-z0-9])";
const SON = "([^a-z0-9]|$)";

/** Sözcükler yalnız [a-z0-9] (`similarTokens`, tablonun kökleri): düzenli ifadede kaçış gerekmez */
const basinda = (w: string): SQL => sql`${HEPSI} ~ ${w.length <= 2 ? `${BAS}${w}${SON}` : `${BAS}${w}`}`;

function kokte(kok: string, metin: SQL): SQL {
  const { tam, yumusak } = kokArama(kok);
  return sql`${metin} ~ ${tam ? `${BAS}${kok}${SON}` : `${BAS}${yumusak ? `(${kok}|${yumusak})` : kok}`}`;
}

const YANLIS = sql`false`;

/**
 * `yakinlik`'ın son basamağı: aranan yalnız bir sözcüğün ortasında geçiyor ("bag" → "Tabağı"; sorgunun bütün sözcükleri
 * tablodaysa)
 */
export const SOZCUK_ICI = 3;

export interface AdAramasi {
  /** Satır aramaya uyuyor mu: sorgunun her sözcüğü adda ya da nitelik değerlerinde geçiyor ya da eşanlamlısı tutuyor */
  kosul: SQL;
  /** Sonucun sırası (küçük önce): adın başı, içinde, eşanlamlı, sözcüğün ortası (`SOZCUK_ICI`) */
  yakinlik: SQL;
}

/** Aramanın koşulu ve sırası; `esanlamli`: dili Türkçe olmayan mağaza (`magazaEsanlamlari`). Boş aramada null */
export function adAramasi(sutun: { ad: SQLWrapper; nitelikler: SQLWrapper }, arama: string, esanlamli: boolean): AdAramasi | null {
  const q = fold(arama.slice(0, ARAMA_EN_COK)).trim().replace(/\s+/g, " ");
  if (!q) return null;
  const degerler = sql`array_to_string(array(select x #>> '{}' from jsonb_path_query(${sutun.nitelikler}, '$[*].value') x), ' ')`;
  const satirda = (ifade: SQL): SQL =>
    sql`(select ${ifade} from (select ${katla(sutun.ad)} as ad, ${katla(sql`${sutun.ad} || ' ' || ${degerler}`)} as hepsi offset 0) k)`;

  const icinde = and(...q.split(" ").map((w) => sql`strpos(${HEPSI}, ${w}) > 0`))!;
  const parcalar = esanlamli ? aramaParcalari(q) : [];
  // magazaEslesir'in SQL'i: her parça yazıldığı gibi, tekiliyle ya da eşanlamlısıyla
  const eslesir = parcalar.length
    ? and(
        ...parcalar.map((p) =>
          or(
            and(...p.yazilan.map((w) => (w.length > 2 && /\d/.test(w) ? or(basinda(w), sql`strpos(${HEPSI}, ${w}) > 0`)! : basinda(w)))),
            and(...p.tekil.map(basinda)),
            ...p.urun.map((kokler) => and(...kokler.map((k) => kokte(k, AD)))),
            ...p.nitelik.map((kokler) => and(...kokler.map((k) => kokte(k, HEPSI)))),
          ),
        ),
      )!
    : YANLIS;
  const kesin = hepsiTabloda(parcalar) ? and(icinde, eslesir)! : icinde;
  return {
    kosul: satirda(or(icinde, eslesir)!),
    yakinlik: satirda(sql`case when ${and(sql`strpos(${AD}, ${q}) = 1`, kesin)} then 0 when ${kesin} then 1 when ${eslesir} then 2 else ${sql.raw(String(SOZCUK_ICI))} end`),
  };
}
