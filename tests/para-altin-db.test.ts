// Para altın testleri, gerçek Postgres'te (plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1 P1): para birimi
// ayrımından (P2–P12) ÖNCE canlı Türkiye şubelerinin (Tuzla, Marina) ve "Tümü"nün bugünkü çıktısı bayt bayt donar.
// Sonraki PR'lar bu dosyayı ve tests/fixtures/para-altin/db/ altındaki beklenenleri DEĞİŞTİRMEDEN geçmek zorundadır.
//
// Kurulum ve katalog: tests/helpers/para-altin-db.ts (her çıktı üretim fonksiyonunun kendisi; saat sabit, damgalar sabit,
// kimlikler sırayla). Çıktılar: motorun Gelir-gider rakamları, Genel bakış içgörüleri, Bugün, Şubelerde gün, şube
// karşılaştırma, kıyas, nakit planı, günlük ciro, İşçilik/ciro, kayıp önleme, personel avansları, sayım ilerlemesi, silme
// engelleri, zil (yönetici sabah ve akşam, personel akşam, kasa farkı ve eksik rapor), MCP yanıtları, asistanın araçları,
// stok araçları ve işlem önizlemeleri, muhasebe paketi, dışa aktarım, haftalık özet, sabah özetinin önizlemesi ve alıcı
// başına gönderimi, gün sonu e-postaları (elle girilmiş gün ve AsilPOS günü).
//
// PARA_ALTIN_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). İlk üretim ya da
// bilinçli yenileme: PARA_ALTIN_YAZ=1.
// Çalıştırma: PARA_ALTIN_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/para-altin-db.test.ts

import { after, before, describe, test } from "node:test";

import { altin } from "./helpers/para-altin";
import { hepsiniOku, KATALOG, kur, type Ortam } from "./helpers/para-altin-db";

const SERVER_URL = process.env.PARA_ALTIN_TEST_DATABASE_URL;
const DB_NAME = `laffogato_para_altin_${process.pid}`;

describe("para altın: Tuzla, Marina ve Tümü'nün bugünkü çıktısı", { skip: !SERVER_URL && "PARA_ALTIN_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let cikti: Map<string, unknown>;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "yok");
    cikti = await hepsiniOku(o);
  });

  after(async () => {
    await o?.kapat();
  });

  for (const c of KATALOG) {
    test(`${c.ad}: ${c.ne}`, () => {
      altin(`db/${c.ad}`, cikti.get(c.ad));
    });
  }
});
