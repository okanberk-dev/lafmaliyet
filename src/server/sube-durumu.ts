import "server-only";

import { inArray, sql, type SQL } from "drizzle-orm";

import { DELETED_BILLS_KEY } from "@/app/panel/faturalar/rules";
import { ANAHTAR_UYUMU_KEY } from "@/lib/asilpos/anahtar-uyumu";
import { modposKasaKey } from "@/lib/asilpos/modpos-isaret";
import { stateKeysOf } from "@/lib/asilpos/status";
import { posYerelUrunlerKey } from "@/lib/asilpos/yerel-urunler";
import { azKalanKey } from "@/lib/az-kalan-haberi";
import { durumYedegeGirer } from "@/lib/backup/format";
import { posMenuRaporKey } from "@/lib/menu/gecis-raporu";
import { posMenuKasaKey, posMenuStateKey } from "@/lib/menu/pos-menu";
import { haftalikGecmisAnahtari } from "@/lib/ozet-para";
import { DEFAULT_PARASUT_ACCOUNT, parasutKey, qualifyBillKey } from "@/lib/parasut/accounts";
import { kasaStokAnlarKey, kasaStokKey, kasaStokKimlikKey } from "@/lib/perakende/stok-kasa";
import { pinRecordKey } from "@/lib/prices/pin";
import { SALES_COVERAGE_BRANCH_KEY } from "@/lib/sales-coverage";
import { WEEKLY_HISTORY_KEY } from "@/lib/weekly/core";
import { ILK_PERSONEL_PREFIX } from "@/server/asilpos/ilk-personel";
import { HAZIRLIK_PREFIX, KASA_KAYDI_PREFIX } from "@/server/asilpos/kasa-durumu";
import { kasaSurumKey } from "@/server/asilpos/kasa-surum";
import { schema as s, type DB } from "@/server/db";
import { beforeParasutLink } from "@/server/parasut/accounts";
import { TOKEN_KEY } from "@/server/parasut/client";
import { HELD_BASE } from "@/server/parasut/connect";
import { IGNORE_KEY, parasutAccountKeys } from "@/server/parasut/keys";

/*
 * Şubenin yabancı anahtarsız kayıtları (docs/SUBE.md › Kalıcı silme): integration_state'te adı ya da değeri şubenin
 * kimliğini taşıyan durum kayıtları ve şube kimliğini yabancı anahtarsız sütunda tutan tablolar. Veritabanı bunları şubeyle
 * silmez: kalsalardı aynı kimlikle yeniden açılan şube eskisinin Paraşüt oturumunu, kasa kaydını ve ilk personelin PIN'lerini
 * devralırdı. Kalıcı silme (src/server/sube-kalici-silme.ts) ve kaydı olmayan şubenin hemen silinmesi (deleteBranch) siler,
 * dışa aktarma sır olmayanları yazar. Yeni şube anahtarı buraya eklenir: tests/sube-kalici-silme-db.test.ts kaynağı tarar.
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Okuyucu = Pick<DB, "execute">;

/** Adı şubenin kimliğini taşıyan durum kayıtları */
export function subeDurumAnahtarlari(id: string): string[] {
  return [
    // Şubenin kendi Paraşüt hesabı: ayarları (sır), oturumu (sır), onay bekleyen bağlantısı (sır) ve eşitleme durumu
    ...parasutAccountKeys(id),
    parasutKey(TOKEN_KEY, id),
    parasutKey(HELD_BASE, id),
    // Kasa: bağlantının durumu, kasa kaydı, kuruluma hazırlık, ilk personelin PIN'leri (sır), sürüm
    ...stateKeysOf(id).read,
    `${KASA_KAYDI_PREFIX}${id}`,
    `${HAZIRLIK_PREFIX}${id}`,
    `${ILK_PERSONEL_PREFIX}${id}`,
    kasaSurumKey(id),
    modposKasaKey(id),
    // Kasanın menüsü, yerel ürünleri ve stoğu
    posMenuStateKey(id),
    posMenuKasaKey(id),
    posMenuRaporKey(id),
    posYerelUrunlerKey(id),
    kasaStokKey(id),
    kasaStokKimlikKey(id),
    kasaStokAnlarKey(id),
    // Azalan ürün haberinin söylenmiş kimlikleri
    azKalanKey(id),
    // Şube eklenirken sabitlenen fiyatların kaydı
    pinRecordKey(id),
    // Yabancı para birimli şubenin haftalık özetinin geçmişi
    haftalikGecmisAnahtari(WEEKLY_HISTORY_KEY, id),
  ];
}

/** Şube kimliği taşıyan ama silinmeyen durum kayıtları (önek → gerekçe) */
export const SUBE_DURUM_DISI: Readonly<Record<string, string>> = {
  "site_sales_sube:": "laffogato.net'in online cirosu, sitenin şube adıyla: işletmenin cirosudur, panelin şubesi silinince değişmez",
  "uzaktan_fiyat:": "Uzaktan'ın fiyat isteğinin izi, istek kimliğiyle: şubenin değil isteğin kaydı",
  "sube.toplu-atama:": "toplu şube atamasının geri alma kaydı, atama kimliğiyle",
};

/** Değerinin içinde şube taşıyan işletme geneli kayıt: yalnız şubenin parçası çıkar, kayıt kalır */
interface DegerIci {
  key: string;
  /** Şubenin parçası (dışa aktarma ve sayım); yoksa null */
  parca: (id: string) => SQL;
  /** Şubenin parçası çıkarılmış değer */
  kalan: (id: string) => SQL;
}

const dizi = sql`case when jsonb_typeof(value) = 'array' then value else '[]'::jsonb end`;
/** Şubenin Paraşüt hesabının fatura anahtarı öneki ("bodrum/") */
const hesapOneki = (id: string) => qualifyBillKey(id, "");

const DEGER_ICI: readonly DegerIci[] = [
  // Satış listelerinin son günü, şube şube
  { key: SALES_COVERAGE_BRANCH_KEY, parca: (id) => sql`value -> ${id}::text`, kalan: (id) => sql`value - ${id}::text` },
  // Anahtar değişimi: kasaların raporu
  { key: ANAHTAR_UYUMU_KEY, parca: (id) => sql`value -> 'kasalar' -> ${id}::text`, kalan: (id) => sql`value #- array['kasalar', ${id}::text]` },
  // Şubenin hesabından silinen Paraşüt faturaları: yok sayma listesi ve geri alma kopyaları
  {
    key: IGNORE_KEY,
    parca: (id) => sql`(select jsonb_agg(x order by i) from jsonb_array_elements(${dizi}) with ordinality e(x, i) where starts_with(x #>> '{}', ${hesapOneki(id)}))`,
    kalan: (id) => sql`coalesce((select jsonb_agg(x order by i) from jsonb_array_elements(${dizi}) with ordinality e(x, i) where not starts_with(x #>> '{}', ${hesapOneki(id)})), '[]'::jsonb)`,
  },
  {
    key: DELETED_BILLS_KEY,
    // Başka hesabın faturası bu şubeye yazılmışken silindiyse kopyası kalır, şubesi boşalır (geri alınca "Şubesi seçilmemiş")
    parca: (id) =>
      sql`(select jsonb_agg(x order by i) from jsonb_array_elements(${dizi}) with ordinality e(x, i) where starts_with(coalesce(x ->> 'externalId', ''), ${hesapOneki(id)}) or x -> 'row' ->> 'branchId' = ${id})`,
    kalan: (id) =>
      sql`coalesce((select jsonb_agg(case when x -> 'row' ->> 'branchId' = ${id} then jsonb_set(x, '{row,branchId}', 'null'::jsonb) else x end order by i) from jsonb_array_elements(${dizi}) with ordinality e(x, i) where not starts_with(coalesce(x ->> 'externalId', ''), ${hesapOneki(id)})), '[]'::jsonb)`,
  },
];

/** Şube kimliğini yabancı anahtarsız sütunda tutan tablolar (satırları şubeyle silinir) */
export const BAGSIZ_SUBE_TABLOLARI: readonly { tablo: string; sutun: string; neden: string }[] = [
  { tablo: "parasut_sync_runs", sutun: "account", neden: "şubenin Paraşüt hesabının eşitleme günlüğü" },
  { tablo: "fiyat_onerileri", sutun: "kapsam", neden: "şube seçiliyken istenen fiyat önerileri (ürün kalır)" },
];

/** Aynı adlı ama şube kimliği tutmayan sütunlar, gerekçesiyle (kapsam kilidi) */
export const SUBE_OLMAYAN_SUTUNLAR: Readonly<Record<string, string>> = {
  "recon_statements.account": "banka hesabının ya da tedarikçinin adı",
  "asistan_oturumlari.kapsam": "asistan görüşmesinin izi: hangi şubelerle açıldığı (virgüllü liste), işlem geçmişi gibi kalır",
  "magaza_stok_belgeleri.kapsam": "sayımın kapsamı (tam ya da kategori)",
};

/** Şubenin durum kayıtlarının sayısı (önizleme ve işlem geçmişi) */
export async function subeDurumuSayisi(db: Okuyucu, id: string): Promise<number> {
  const rows = (await db.execute(sql`
    select count(*)::int as n from integration_state where key in (${sql.join(subeDurumAnahtarlari(id).map((k) => sql`${k}`), sql`, `)})
      or ${sql.join(DEGER_ICI.map((d) => sql`(key = ${d.key} and ${d.parca(id)} is not null)`), sql` or `)}`)) as unknown as { n: number }[];
  return Number(rows[0]?.n ?? 0);
}

/**
 * Silmeden önce: şubenin Paraşüt eşitlemesi sürüyorsa ya da hesabından fatura geldiyse reddeder (bitince yazacağı imleç
 * geride kalırdı); hesabın oturumu, ayarları ve yarım bağlanma isteği düşer. Varsayılan şube silinmez: onun eski adlı
 * kayıtları işletmenindir
 */
export async function parasutHesabiniBirak(tx: Tx, id: string): Promise<void> {
  if (id === DEFAULT_PARASUT_ACCOUNT) throw new Error("varsayılan şubenin durum kayıtları silinmez");
  await beforeParasutLink(tx, id);
}

/** Şubenin durum kayıtlarını siler, işletme geneli kayıtlardan parçasını çıkarır (parasutHesabiniBirak'tan sonra) */
export async function subeDurumunuSil(tx: Tx, id: string): Promise<void> {
  if (id === DEFAULT_PARASUT_ACCOUNT) throw new Error("varsayılan şubenin durum kayıtları silinmez");
  await tx.delete(s.integrationState).where(inArray(s.integrationState.key, subeDurumAnahtarlari(id)));
  for (const d of DEGER_ICI) await tx.execute(sql`update integration_state set value = ${d.kalan(id)}, updated_at = now() where key = ${d.key} and ${d.parca(id)} is not null`);
}

/** Dışa aktarmanın `durum`u: anahtar → değer (işletme geneli kayıtta yalnız şubenin parçası). Yedeğe girmeyen sırlar hiç okunmaz */
export async function subeDurumuOku(db: Okuyucu, id: string): Promise<Record<string, unknown>> {
  const anahtarlar = subeDurumAnahtarlari(id).filter(durumYedegeGirer);
  const rows = (await db.execute(sql`
    select key, value from integration_state where key in (${sql.join(anahtarlar.map((k) => sql`${k}`), sql`, `)})
    ${sql.join(DEGER_ICI.map((d) => sql`union all select key, ${d.parca(id)} from integration_state where key = ${d.key} and ${d.parca(id)} is not null`), sql` `)}
    order by key`)) as unknown as { key: string; value: unknown }[];
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
