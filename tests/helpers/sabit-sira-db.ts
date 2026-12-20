// Metin sıralaması sunucunun varsayılanından bağımsız test veritabanı (sabit / altın çıktılı testler için).
//
// Sabit dosyalar bayt sırasıyla (C.UTF-8) yazıldı. Sunucu en_US ya da ICU varsayılanlı kurulduysa "ÇAY" C'nin yanına düşer
// ve çıktı değişir. Yalnız `LOCALE 'C.UTF-8'` vermek yetmez: ICU varsayılanlı sunucuda (initdb --locale-provider=icu, bazı
// bulut kapları) veritabanı ICU kalır ve dil duyarlı sıralar; sağlayıcı açıkça libc verilmeli. `LOCALE_PROVIDER` seçeneği
// ise Postgres 15'te geldi: 14'te sözdizimi hatası verir (orada libc tek sağlayıcıdır, seçenek gerekmez). Sürüm numarasına
// göre dallanır.

import type postgres from "postgres";

/** `LOCALE_PROVIDER` seçeneğinin geldiği sürüm (server_version_num) */
const SAGLAYICI_SURUMU = 150000;

/** Sürüme göre CREATE DATABASE cümlesi (saf: sunucuya sormadan sınanabilir) */
export function sabitSiraliCumle(dbName: string, serverVersionNum: number): string {
  const saglayici = serverVersionNum >= SAGLAYICI_SURUMU ? " LOCALE_PROVIDER libc" : "";
  return `CREATE DATABASE ${dbName} TEMPLATE template0 ENCODING 'UTF8'${saglayici} LOCALE 'C.UTF-8'`;
}

/** Veritabanını libc C.UTF-8 sıralamasıyla açar (var olanı silmez; çağıran önce DROP eder) */
export async function sabitSiraliVeritabani(admin: postgres.Sql, dbName: string): Promise<void> {
  const [{ server_version_num }] = await admin.unsafe<{ server_version_num: string }[]>("SHOW server_version_num");
  await admin.unsafe(sabitSiraliCumle(dbName, Number(server_version_num)));
}
