# L12: eski adları kaldıran daraltma göçü (kuru plan, 4 Aralık 2026)

KALANLAR §4.7 L12: "Eski adları kaldıran daraltma göçü: en erken 4 Aralık, bütün kasalar yeni sürümdeyken, önce `ASILPOS_*`
adları eklenir". Bu belge yalnız plandır: **göç yazılmadı, kod değişmedi.** Ön koşullar bugün tutmuyor (aşağıda).
Ad değişikliğinin genişletme yarısı migration 0098'dir ([ASILPOS.md › Ad değişikliği (teknik)](../ASILPOS.md#ad-değişikliği-teknik)).

## Ön koşullar (4 Aralık 17:5x)

| Koşul | Durum | Nasıl denetlenir |
| --- | --- | --- |
| Bütün kasalar yeni sürümde | **Tutmuyor.** AsilPOS Merkez'de iki kasa da 0.26.x; 0.33.0 bu gece gün kapanınca kurulur (ana oturumun okuması) | Konsol › Lisans ve güncelleme › Kasaların güncellemesi: her satırda 0.33.0 ve üstü |
| `ASILPOS_*` adları Vercel'de (panel ve Uzaktan) | **Doğrulanmadı** (bu oturumda Vercel bağlı değil; değer okunmaz, yalnız ad bakılır) | Ayarlar › AsilPOS kartı hangi adın tanımlı olduğunu söyler; Vercel › Settings › Environment Variables'ta ad listesi |
| Panel yeni değerleri yazıyor (aşama 1 yayında) | **Tutmuyor:** bugün yazılan değer eski ad (`ESKI_KASA_KAYNAGI`, eski sütunlar tetikleyiciyle). 5 Aralık: aşama 1'in kodu PR'da (`l12-asama-1`) | Ayarlar sayfasının altında görünen sürüm 0.50.2 ve üstü (aşama 1 bu sürümle yayına girer) |

Not: kasa deposunun main'i de telde hâlâ eski değerleri gönderiyor (`shared/eski-adlar.ts`: `TEL_KAYNAK = 'lafpos'`,
`lafposCard`, `TUKENDI_KASA`, `PAVO_TABAN_KASA`, `ACILIS_KASA`). Bu yüzden **tel daraltılmaz**: panel `source: "lafpos"` ve
`lafposCard`'ı kabul etmeyi sürdürür; L12 yalnız panelin veritabanındaki eski adları kaldırır. Telin daraltılması kasa
hattının ayrı işi (kasa yeni adı gönderir, bütün kasalar o sürüme geçer, sonra panel eskiyi reddeder).

## Aşama 1 (kod, göçsüz; sürüm artar): yazım yeni ada geçer, okuma ikisini de tanır

- `src/server/db/schema.ts` kasa kaynağı kodlayıcısı `toDriver`: `"asilpos"` artık `'asilpos'` yazılır (bugün
  `ESKI_KASA_KAYNAGI`); `fromDriver` ikisini de `"asilpos"` okur (değişmez).
- `src/server/asilpos/ingest.ts`: `pos_day_reports.source` `'asilpos'` yazılır.
- Şema `cash_outs.lafpos_id` ve `pos_daily_sales.lafpos_service`'i artık okumaz/yazmaz (yeni sütunlar asıl; tetikleyici
  aşama 2'ye dek eski sütunu doldurmayı sürdürür: geri dönen eski panel sürümü bozulmaz).
- Kalıcı olarak eski adla kalanlar (değişmez, göçe girmez): `notification_log` önekleri ve Resend yinelenme anahtarları
  (aynı e-posta ikinci kez gitmesin), danışma kilidi `lafpos-gun:`, kurulum kodunun şifreleme amacı (`lafpos-kurulum`),
  `branch_settings.grp` `pos.lafpos` ve `integration_state` `lafpos` anahtarı (kilit ve durum; taşımak ayrı, iki adı
  okuyan bir ara sürüm ister), `settings` `lafposGecisGunu` (migration 0079 okur), yazar adları ("LafPOS",
  `LafPOS (otomatik)`: geçmiş satırlar), eski uçlar (`/api/lafpos/kurulum`, `/lafpos/indir`), zil kimlikleri.
- Test: `tests/asilpos-adi.test.ts`, gün sonu ve devir testleri; `-db` testlerinde yeni değer yazılır, eski değerli satır
  okunur.

## Aşama 2 (göç, daraltma): aşama 1 yayında ve bütün kasalar yeni sürümdeyken

Tek işlem, production'da derleme sırasında çalışır (o an hizmet veren sürüm aşama 1'dir: eski adları okur, yazmaz).

```sql
UPDATE branches SET pos_source = 'asilpos' WHERE pos_source = 'lafpos';
UPDATE pos_day_reports SET source = 'asilpos' WHERE source = 'lafpos';
DROP TRIGGER IF EXISTS "cash_outs_asilpos_id_esle" ON "cash_outs";
DROP FUNCTION IF EXISTS "cash_outs_asilpos_id_esle"();
DROP TRIGGER IF EXISTS "pos_daily_sales_asilpos_service_esle" ON "pos_daily_sales";
DROP FUNCTION IF EXISTS "pos_daily_sales_asilpos_service_esle"();
ALTER TABLE "cash_outs" DROP COLUMN "lafpos_id";
ALTER TABLE "pos_daily_sales" DROP COLUMN "lafpos_service";
DROP VIEW IF EXISTS "lafpos_installs";
DROP VIEW IF EXISTS "lafpos_day_ends";
ALTER TABLE "branches" DROP CONSTRAINT "branches_pos_source_ck";
ALTER TABLE "branches" ADD CONSTRAINT "branches_pos_source_ck" CHECK ("branches"."pos_source" in ('modpos','asilpos','yok'));
```

Göçle birlikte kod: `ESKI_TABLOLAR`, `ESKI_SUTUNLAR` ve şemadaki eski sütunlar kalkar; `src/lib/backup/format.ts` eski tablo
adını tanımayı sürdürür (0098'den önceki yedekler geri yüklenebilsin), geri yükleme yeni sütunsuz eski yedeği yeni sütuna
taşır (ayrı test).

### Kuru deneme (4 Aralık, yerel `lm_yedek_prova`, `BEGIN … ROLLBACK`)

Yukarıdaki SQL hatasız koştu ve geri alındı. Kopyada: `branches.pos_source` `modpos` 1, `lafpos` 1, `yok` 1 (sonra
`asilpos` 1); `pos_day_reports.source` `lafpos` 6 satır; eski ve yeni sütunların farklı olduğu satır `cash_outs` 0,
`pos_daily_sales` 0 (tetikleyici eşit tutmuş); iki görünüm ve iki tetikleyici var. `pos_day_reports.source`'ta CHECK yok.
Kopya canlıdan eski; aşama 2'den önce taze yedekte aynı sayımlar yeniden alınır.

### Geri dönüş

Göçten önce taze tam yedek (Ayarlar › Yedek). Geri alma göçü: iki sütunu yeni sütundan doldurarak ekler, iki tetikleyiciyi
ve görünümü 0098'deki gibi yeniden kurar, CHECK'i genişletir; değerler `asilpos` kalır (aşama 1 ikisini de okur). Aşama 1
sürümüne geri dönmek göçsüz güvenlidir; aşama 1'den önceki sürüme dönmek geri alma göçünü ister (o sürüm eski sütunu
okur).
Aşama 1 yayına girdikten sonra 0098 göçünden eski bir yayına dönülmez: o kod yeni değeri tanımaz, şube AsilPOS kasası
sayılmaz ve gün sonu sayılmaz; bugünkü ve sonraki yayınlara dönmek güvenlidir.

## Sıra

1. Bu gece 0.33.0 kurulunca Konsol'da iki kasanın sürümü okunur; `ASILPOS_*` adları Vercel'de denetlenir.
2. Aşama 1 PR'ı (kod, düzeltme sürümü), birleşir, bir yayın geçer.
3. Aşama 2 PR'ı (göç + eski adların kodu), taze yedekte kuru deneme, birleştirme 03:00–22:00 arası.
