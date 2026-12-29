// Karşılaştırma her bozukluğu görüyor mu: bitmiş bir kopyanın şablonundan veritabanları açılır, her birinde tek bir şey bozulur ve görevin
// kendi karşılaştırması (gorev.mjs) çalıştırılır. deneme.mjs görev kapsayıcısında başlatır; her bozukluk için bir JSON satırı yazar.

import { readFileSync } from "node:fs";

import { farkBul, oturumAc, resimAl } from "/gorev/gorev.mjs";

const D = `public."Panel Dışı Tablo"`;
/** [ad, bozan cümleler, farkta geçmesi beklenen] */
export const BOZMALAR = [
  ["hiçbir şey", "select 1", null],
  // Veri
  ["değişen metin: tek harf", `update "Ek Şema".metinler set v = 'İıŞşĞğÜüÖöÇC' where id = 3`, /metinler/],
  ["sona eklenen boşluk", `update public.branches set name = name || ' ' where id = (select min(id) from public.branches)`, /public\.branches/],
  ["boş metin yerine NULL", `update "Ek Şema".metinler set m = null where id = 2`, /metinler/],
  ["NULL yerine boş metin", `update "Ek Şema"."anahtarsız" set b = '' where a is null and ctid = (select min(ctid) from "Ek Şema"."anahtarsız" where a is null)`, /anahtarsız/],
  ["sayının sondaki sıfırı", `update "Ek Şema".uclar set n = 1.1 where id = 5`, /uclar/],
  ["kesirli sayıda son bit", `update "Ek Şema".uclar set d = 0.1::float8 + 0.2::float8 where id = 5`, /uclar/],
  ["eksi sıfır", `update "Ek Şema".uclar set d = 0 where id = 4`, /uclar/],
  ["zamanda bir mikrosaniye", `update "Ek Şema".uclar set z = z + interval '1 microsecond' where id = 5`, /uclar/],
  ["saat dilimi kayması", `update "Ek Şema".uclar set sz = '12:00+01' where id = 3`, /uclar/],
  ["json'da anahtar sırası", `update "Ek Şema".yapili set js = '{ "a" : 1, "b":1, "a":2 }' where id::text like '%1' and js is not null`, /yapili/],
  ["ikili veride tek bayt", `update "Ek Şema".yapili set b = set_byte(b, 1234567, get_byte(b, 1234567) # 1) where id::text like '%0102'`, /yapili/],
  ["eksik satır", `set session_replication_role = replica; delete from public.recipe_items where ctid = (select max(ctid) from public.recipe_items)`, /recipe_items: eskisinde \d+ satır/],
  ["fazla satır", `insert into ${D} ("değer") values ('fazla')`, /Panel Dışı Tablo/],
  ["anahtarsız tabloda yinelenen satır", `insert into "Ek Şema"."anahtarsız" values (1, 'aynı', null)`, /anahtarsız/],
  ["satır sayısı aynı, biri silinip öteki yinelenmiş", `delete from "Ek Şema"."anahtarsız" where a = 2; insert into "Ek Şema"."anahtarsız" values (1, 'aynı', null)`, /anahtarsız/],
  ["iki satırın değerleri yer değiştirmiş", `update "Ek Şema".gizli_satirlar set sahip = case sahip when 'a' then 'b' else 'a' end`, /gizli_satirlar/],
  ["iki sütunun değerleri yer değiştirmiş", `update "Ek Şema".kisitlar set "alan 1" = "alan 2", "alan 2" = "alan 1" where id = 1`, /kisitlar/],
  ["boşalan tablo", `truncate "Ek Şema".gunluksuz`, /gunluksuz/],
  ["sütunsuz tabloda eksik satır", `delete from "Ek Şema".sutunsuz where ctid = '(0,1)'`, /sutunsuz/],
  ["üst tabloda değişen satır", `update only "Ek Şema".ust set ortak = 'x'`, /\.ust/],
  ["büyük nesnede tek bayt", `select lo_put(910002, 1, '\\x01')`, /büyük nesne/i],
  ["eksik büyük nesne", `select lo_unlink(910003)`, /büyük nesne/i],
  ["yenilenmemiş özet görünüm", `refresh materialized view "Ek Şema".ozet_ustu with no data`, /ozet_ustu/],
  ["eksik göç kaydı", `delete from drizzle.__drizzle_migrations where id = (select max(id) from drizzle.__drizzle_migrations)`, /__drizzle_migrations/],
  // Sayaçlar
  ["geride kalan sayaç", `select setval('public."Panel Dışı Tablo_id_seq"', 3999)`, /Panel Dışı Tablo_id_seq/],
  ["ileride kalan sayaç", `select setval('"Ek Şema".sayac_hic', 78)`, /sayac_hic/],
  ["sayacın çağrıldı işareti", `select setval('"Ek Şema".sayac_cagrilmamis', 500, true)`, /sayac_cagrilmamis/],
  ["sayacın adımı", `alter sequence "Ek Şema".sayac_geri increment by -1`, /sayac_geri/],
  ["sayacın sahibi", `alter sequence "Ek Şema".sayac_sahipli owned by none`, /sayac_sahipli/],
  // Yapı
  ["eksik dizin", `drop index "Ek Şema".kisitlar_e_benzer`, /kisitlar_e_benzer/],
  ["panelin eksik dizini", `do $$ declare x text; begin select i.indexrelid::regclass::text into x from pg_index i join pg_class c on c.oid = i.indrelid where c.relnamespace = 'public'::regnamespace and not i.indisunique and not i.indisprimary order by 1 limit 1; execute 'drop index ' || x; end $$`, /dizin/],
  ["dizinin sırası", `drop index "Ek Şema".kisitlar_sirali; create index kisitlar_sirali on "Ek Şema".kisitlar (a desc, e collate "tr-x-icu") include ("alan 1") with (fillfactor = 70)`, /kisitlar_sirali/],
  ["dizinin koşulu", `drop index "Ek Şema".kisitlar_e; create unique index kisitlar_e on "Ek Şema".kisitlar (lower(e))`, /kisitlar_e/],
  ["değişen varsayılan", `alter table ${D} alter "değer" set default 'x'`, /değer/],
  ["eksik varsayılan", `alter table "Ek Şema"."sütunlar" alter sonradan drop default`, /sonradan/],
  ["düşen zorunluluk", `alter table "Ek Şema"."sütunlar" alter ucret drop not null`, /ucret/],
  ["sütunun uzunluğu", `alter table "Ek Şema".metinler alter v type varchar(13)`, /metinler\.v/],
  ["sütunun türü", `alter table "Ek Şema".gunluksuz alter a type bigint`, /gunluksuz\.a/],
  ["sütunun saklama biçimi", `alter table "Ek Şema"."sütunlar" alter ad set storage extended`, /\.ad/],
  ["fazla sütun", `alter table public.branches add fazla integer`, /branches/],
  ["eksik kısıt", `alter table "Ek Şema".kisitlar drop constraint cakismasin`, /cakismasin/],
  ["denetlenmiş sayılan kısıt", `alter table "Ek Şema".kisitlar validate constraint eski_kural`, /eski_kural/],
  ["bağın silme kuralı", `alter table "Ek Şema".kisitlar drop constraint ust_bagi, add constraint ust_bagi foreign key (ust_id) references "Ek Şema".ust (id) on update cascade deferrable initially deferred; comment on constraint ust_bagi on "Ek Şema".kisitlar is 'Silinince boşalır'`, /ust_bagi/],
  ["alan türünün kısıtı", `alter domain "Ek Şema".pozitif drop constraint sifirdan_buyuk`, /sifirdan_buyuk/],
  ["sayım türünün sırası", `alter type "Ek Şema".hal add value 'fazla' before 'eski'`, /hal/],
  ["eksik açıklama", `comment on column "Ek Şema".gorunum.adet is null`, /adet/],
  ["değişen açıklama", `comment on table ${D} is 'Elle açılmış  tablo'`, /Panel Dışı Tablo/],
  ["işlevin gövdesi: tek boşluk", `create or replace function "Ek Şema".tetik_isi() returns trigger language plpgsql as $$ begin new.b := coalesce(new.b, '') || '! '; return new; end $$`, /tetik_isi/],
  ["işlevin yetkisi", `alter function "Ek Şema".katla(text) security invoker`, /katla/],
  ["işlevin ayarı", `alter function "Ek Şema".katla(text) reset work_mem`, /katla/],
  ["eksik işlev", `drop procedure "Ek Şema".bos_yordam()`, /bos_yordam/],
  ["açılmış tetik", `alter table "Ek Şema".metinler enable trigger kapali_tetik`, /kapali_tetik/],
  ["eksik tetik", `drop trigger her_zaman on "Ek Şema".metinler`, /her_zaman/],
  ["eksik kural", `drop rule silme_yok on "Ek Şema".metinler`, /silme_yok/],
  ["değişen görünüm", `create or replace view "Ek Şema".yazilir as select id, e from "Ek Şema".kisitlar where id > 1 with local check option`, /yazilir/],
  ["görünümün güvenliği", `alter view "Ek Şema".gorunum reset (security_barrier)`, /gorunum/],
  ["eksik özet görünüm dizini", `drop index "Ek Şema".ozet_gorunum_kod`, /ozet_gorunum_kod/],
  ["kapanan satır güvenliği", `alter table "Ek Şema".gizli_satirlar disable row level security`, /gizli_satirlar/],
  ["değişen satır kuralı", `alter policy yalniz_kendi on "Ek Şema".gizli_satirlar using (true)`, /yalniz_kendi/],
  ["eksik yayın tablosu", `alter publication yayin drop table "Ek Şema".metinler`, /yayin|metinler/],
  ["ayrılmış bölüm", `alter table "Ek Şema".hareketler detach partition "Ek Şema".hareketler_kalan`, /hareketler_kalan/],
  ["tablonun ayarı", `alter table "Ek Şema"."sütunlar" reset (fillfactor)`, /sütunlar/],
  ["sütunun istatistik ayarı", `alter table "Ek Şema"."sütunlar" alter ad set statistics 100`, /\.ad/],
  ["kimlik sütunu", `alter table "Ek Şema"."sütunlar" alter sira2 drop identity`, /sira2/],
  ["üretilmiş sütun", `alter table "Ek Şema"."sütunlar" alter kucuk drop expression`, /kucuk/],
  ["çoğaltma kimliği", `alter table "Ek Şema".kisitlar replica identity default`, /kisitlar/],
  ["günlüksüz tablo", `alter table "Ek Şema".gunluksuz set logged`, /gunluksuz/],
  ["eksik istatistik nesnesi", `drop statistics "Ek Şema".kisit_istatistik`, /kisit_istatistik/],
  ["eksik işleç", `drop operator "Ek Şema".=== ("Ek Şema".adres, "Ek Şema".adres)`, /===/],
  ["eksik tür dönüşümü", `drop cast ("Ek Şema".adres as text)`, /adres/],
  ["arama ayarı", `alter text search configuration "Ek Şema".turkce_arama drop mapping for asciiword`, /turkce_arama/],
  ["eksik uzantı nesnesi", `drop extension pg_stat_statements`, /pg_stat_statements/],
  ["fazla şema", `create schema fazla_sema`, /fazla_sema/],
];

const { gizli } = JSON.parse(readFileSync("/durum/anahtar.json", "utf8"));
const enDusuk = Number(process.env.SURUM);
const bag = (vt) => ({ ad: "yeni", ortam: { PGHOST: process.env.YENI, PGPORT: "5432", PGUSER: "tasima", PGPASSWORD: gizli, PGDATABASE: vt, PGSSLMODE: "disable" } });
const resim = async (vt) => {
  const o = await oturumAc(bag(vt));
  const r = await resimAl([o], enDusuk);
  o.kapat();
  return r;
};
const esas = await resim("panel");
const yonet = await oturumAc(bag("postgres"));
for (const [i, [ad, cumle, beklenen]] of BOZMALAR.entries()) {
  const vt = `lm_tasima_bozma_${i}`;
  let sonuc;
  try {
    await yonet.yap(`create database ${vt} template panel`);
    const o = await oturumAc(bag(vt));
    // Cümleler tek işlemde: sayım türüne değer eklemek dışında hepsi bunu kaldırır
    await o.yap(cumle);
    o.kapat();
    const { farklar, notlar } = farkBul(esas, await resim(vt));
    sonuc = { ad, farklar, tamam: beklenen ? farklar.some((x) => beklenen.test(x)) : farklar.length === 0 && notlar.length === 0 };
  } catch (e) {
    sonuc = { ad, farklar: [`HATA: ${e.message}`], tamam: false };
  }
  console.log(JSON.stringify(sonuc));
}
process.exit(0);
