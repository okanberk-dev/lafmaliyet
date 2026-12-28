-- Provanın sıra dışı nesneleri: panelde bugün olmayan, ama eski veritabanında bulunabilecek her tür (scripts/tasima/deneme.mjs
-- yükler). Sahip rolle çalışır; süper kullanıcı istemez. Uydurma veri: kişi, adres ve gizli yoktur.
-- psql değişkeni `surum` (16, 17, 18): yalnız o sürümde bulunan özellikler için.

set client_min_messages = warning;

create extension citext;
create extension pg_trgm;
create extension hstore;

create schema "Ek Şema";
comment on schema "Ek Şema" is 'Adında boşluk ve Türkçe harf olan şema
ikinci satır, ''tırnak'' ve \ters bölü\';
set search_path = "Ek Şema", public;

-- Türler
create type hal as enum ('yeni', 'eski');
alter type hal add value 'orta' before 'eski';
alter type hal add value 'İlk' before 'yeni';
comment on type hal is 'Sırası sonradan eklenen değerlerle bozulmuş sayım türü';
create type adres as (sokak text, "no" integer);
create domain pozitif as integer not null default 1 constraint sifirdan_buyuk check (value > 0);
create type fiyat_araligi as range (subtype = numeric);

-- Birincil anahtarı olmayan tablo, birebir aynı satırlarla
create table "anahtarsız" (a integer, b text, "Büyük Harf ""tırnaklı""" text);
insert into "anahtarsız" values (1, 'aynı', null), (1, 'aynı', null), (1, 'aynı', null), (1, 'aynı', ''), (null, null, null), (null, null, null), (2, '', 'x');

-- Boş metin ile NULL, ayırıcı ve kaçış karakterleri, emoji, birleşen harfler, çok uzun metin
create table metinler (id integer primary key, m text, k char(5), v varchar(12), c "char", ad name, ci citext);
insert into metinler values
  (1, null, null, null, null, null, null),
  (2, '', '', '', '', '', ''),
  (3, E'sekme\tyeni satır\nters bölü \\ \\N \\. çift "tırnak" tek ''tırnak'', virgül; (parantez)', 'ab', 'İıŞşĞğÜüÖöÇç', 'x', 'ad', 'BüyükKüçük'),
  (4, '👩‍👩‍👧‍👦 ☕️ 🇹🇷 é é Ω 漢字 العربية', '👍', '🇹🇷', 'y', 'ç', 'ÇÇ'),
  (5, E'\\.', E'\\N', E'\\.', '\', E'\\N', E'\\N'),
  (6, E'\r\n\u0001\u0008\u001f\u007f\u0085\u2028\uFEFF', E'\t', E'\r', E'\n', 'n', E'\v'),
  (7, repeat('uzun metin İĞŞ ', 120000), 'zzzzz', 'bitti', 'z', 'z', 'z'),
  (8, '(1,"x",,"")', 'a  ', 'a  ', ' ', ' ', ' ');

-- Sayı, tarih ve aralıkların uçları
create table uclar (id integer primary key, d double precision, r real, n numeric, n2 numeric(12, 4), z timestamptz, y timestamp, g date, s time, sz timetz, a interval, p money);
insert into uclar values
  (1, 'NaN', 'NaN', 'NaN', 'NaN', 'infinity', 'infinity', 'infinity', '24:00', '23:59:59.999999+03', '-1 year 2 mons -3 days 04:05:06.789', '-1.23'),
  (2, 'Infinity', 'Infinity', 'Infinity', 1.5, '-infinity', '-infinity', '-infinity', '00:00', '00:00-15:59', '0', '0'),
  (3, '-Infinity', '-Infinity', '-Infinity', -99999999.9999, '0044-03-15 12:00:00+02 BC', '0044-03-15 12:00 BC', '4713-01-01 BC', '12:34:56.000001', '12:00+00', '178000000 years', '92233720368547758.07'),
  (4, '-0', '-0', 0.00000000000000000000000000000000000001, 0, '294276-12-31 23:59:59.999999+00', '1970-01-01', '5874897-12-31', '01:02', '01:02+03', '1 mon -1 day', '1'),
  (5, 0.1 + 0.2, 0.1, 1.10, 1.10, '2026-10-25 03:30:00.123456+03', '2026-03-29 02:30', '2026-02-28', '03:30', '03:30+02', '36:00:00', '2'),
  (6, 1e-323, 1e-45, 123456789012345678901234567890.123456789012345678901234567890, 7, 'epoch', 'epoch', 'epoch', '04:00', '04:00+01', '-00:00:00.000001', '3'),
  (7, 1.7976931348623157e308, 3.4028235e38, null, null, null, null, null, null, null, null, null);

-- Yapılı ve ikili türler
create table yapili (
  id uuid primary key, b bytea, j jsonb, js json, t text[], i integer[], hs hstore, e hal, es hal[], ad adres, ads adres[], po pozitif, fa fiyat_araligi,
  ara int4range, coklu int8multirange, ip inet, ag cidr, mac macaddr, bi bit(5), vb varbit, nokta point, kutu box, cok polygon, daire circle, yol path, dogru line,
  tv tsvector, tq tsquery, x xml, o oid, sinif regclass, l pg_lsn
);
insert into yapili values
  ('00000000-0000-0000-0000-000000000001', '\x', '{}', '{ "b":1, "a" : 1, "a":2 }', '{}', '{}', '', 'yeni', '{}', '(,)', '{}', 1, 'empty', 'empty', '{}', '::1', '10.0.0.0/8', '08:00:2b:01:02:03', '10101', '', '(0,0)', '((0,0),(1,1))', '((0,0),(1,1),(1,0))', '<(0,0),1>', '[(0,0),(1,1)]', '{1,-1,0}', '', '', '<a/>', 0, 'pg_catalog.pg_class', '0/0'),
  ('00000000-0000-0000-0000-000000000002', '\x00ff5c0a270d22', '{"ç": "ğ", "sayı": 1.10, "büyük": 123456789012345678901234567890, "boş": null, "iç": {"dizi": [1, "2", null, {"a": []}]}}', 'null',
   array['a', null, '', 'null', 'NULL', '{', '"', '\', 'x,y', 'İ'], array[[1, 2], [3, null]], '"a"=>"b", "ç"=>NULL, ""=>""', 'orta', '{İlk,eski,NULL}', '("Uzun, sokak ""1""",7)', array[row('a', 1)::adres, null], 7, '(1.5,2.5]', '[1,10)', '{[1,3),[5,7)}',
   '192.0.2.7/24', '2001:db8::/32', 'ff:ff:ff:ff:ff:ff', '00000', '1', '(1.5,-2.5)', '((3,4),(1,2))', '((0,0),(2,2),(2,0))', '<(1,1),2.5>', '((0,0),(1,1))', '{0,1,2}', $$'iki':2 'bir':1A$$, $$'bir' & !'iki':*$$, '<k n="1">ç</k>', 4294967295, null, 'FFFFFFFF/FFFFFFFF'),
  ('00000000-0000-0000-0000-000000000003', null, 'null', null, null, null, null, null, null, null, null, 3, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
-- Birkaç MB'lık ikili satırlar
insert into yapili (id, b, po) select ('00000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid, (select string_agg(sha256((i || ':' || n)::text::bytea), ''::bytea order by n) from generate_series(1, 60000) n), 1 from generate_series(1, 2) i;

-- Kimlik, üretilmiş ve silinmiş sütunlar, sütun sırası
create table sutunlar (
  silinecek integer, sira bigint generated always as identity (start with 100 increment by 5 minvalue 10 maxvalue 1000000 cache 7),
  sira2 integer generated by default as identity, ad text collate "C" default 'varsayılan ''değer''', ucret numeric(10, 2) default 0 not null,
  kdvli numeric generated always as (ucret * 1.2) stored, kucuk text generated always as (lower(ad)) stored, zaman timestamptz default now(), hal hal default 'orta', "select" boolean default true, "Sütun Adı" integer
);
insert into sutunlar (ad, ucret, zaman) select 'Ürün ' || i, i * 1.15, timestamptz '2026-01-01' + i * interval '1 hour' from generate_series(1, 500) i;
alter table sutunlar drop column silinecek;
alter table sutunlar add column sonradan integer default 42;
alter table sutunlar alter column ad set statistics 250;
alter table sutunlar alter column ad set storage external;
alter table sutunlar alter column zaman set not null;
alter table sutunlar set (fillfactor = 80, autovacuum_enabled = false);
alter table sutunlar add constraint sutunlar_pk primary key (sira);
alter table sutunlar rename to "sütunlar";
delete from "sütunlar" where sira2 > 490;

-- Sayaçlar: verinin çok ilerisinde, geri sayan, döngülü, hiç kullanılmamış, son değeri çağrılmamış, sahipli ve sahipsiz
create sequence sayac_ileri;
select setval('sayac_ileri', 987654321) \g /dev/null
create sequence sayac_geri as smallint increment by -3 minvalue -300 maxvalue 30 start with 30 cycle;
select nextval('sayac_geri'), nextval('sayac_geri') \g /dev/null
create sequence sayac_hic start with 77 cache 20;
create sequence sayac_cagrilmamis;
select setval('sayac_cagrilmamis', 500, false) \g /dev/null
create sequence sayac_sahipli owned by metinler.id;
select setval('sayac_sahipli', 9999) \g /dev/null
comment on sequence sayac_ileri is 'Verinin çok ilerisinde';

-- Bölümlü tablo ve kalıtım
create table hareketler (gun date not null, kod integer not null, tutar numeric, primary key (gun, kod)) partition by range (gun);
create table hareketler_2025 partition of hareketler for values from ('2025-01-01') to ('2026-01-01');
create table hareketler_2026 partition of hareketler for values from ('2026-01-01') to ('2027-01-01') partition by list (kod);
create table hareketler_2026_a partition of hareketler_2026 for values in (1, 2, 3);
create table hareketler_2026_b partition of hareketler_2026 default;
create table hareketler_kalan partition of hareketler default;
insert into hareketler select date '2024-06-01' + i * 7, i % 9, i from generate_series(0, 150) i;
create index hareketler_tutar on hareketler (tutar);
create table ust (id integer primary key, ortak text);
create table alt_tablo (ek text) inherits (ust);
insert into ust values (1, 'üst');
insert into alt_tablo values (1, 'alt', 'ek'), (2, 'alt', null);

-- Kısıtlar ve dizinler
create table kisitlar (
  id integer primary key, ust_id integer constraint ust_bagi references ust (id) on delete set null on update cascade deferrable initially deferred,
  e text, a integer check (a is null or a > 0), aralik int4range, "alan 1" text, "alan 2" text,
  constraint tekil_bosluk unique nulls not distinct ("alan 1", "alan 2"), constraint cakismasin exclude using gist (aralik with &&)
);
insert into kisitlar values (1, 1, 'A@X', 5, '[1,5)', 'a', null), (2, null, 'b@x', null, '[5,9)', 'b', null);
alter table kisitlar add constraint eski_kural check (length(e) < 50) not valid;
create unique index kisitlar_e on kisitlar (lower(e)) where e is not null;
create index kisitlar_e_benzer on kisitlar using gin (e gin_trgm_ops);
create index kisitlar_sirali on kisitlar (a desc nulls last, e collate "tr-x-icu") include ("alan 1") with (fillfactor = 70);
create index kisitlar_brin on kisitlar using brin (id);
create index kisitlar_ozet on kisitlar using hash (e);
create index yapili_j on yapili using gin (j jsonb_path_ops);
comment on index kisitlar_e is 'Küçük harfle tekil';
comment on constraint ust_bagi on kisitlar is 'Silinince boşalır';
cluster kisitlar using kisitlar_pkey;
alter table kisitlar replica identity full;
create statistics kisit_istatistik (dependencies) on a, id from kisitlar;

-- Sıralama kuralı, görünümler, özet görünümler
create collation turkce (provider = icu, locale = 'tr-TR');
create collation buyukkucuk (provider = icu, locale = 'und-u-ks-level2', deterministic = false);
create table sirali (ad text collate turkce, es text collate buyukkucuk unique);
insert into sirali values ('ırmak', 'a'), ('ilk', 'B'), ('çay', 'c'), ('cam', 'D');
create view gorunum with (security_barrier = true) as select s.ad, count(*) as adet from sirali s group by s.ad having count(*) > 0;
create view yazilir as select id, e from kisitlar where id > 0 with local check option;
create view gorunum_ustu as select * from gorunum where ad <> 'çay' order by ad collate turkce;
comment on view gorunum is 'Görünüm açıklaması';
comment on column gorunum.adet is 'Kaç tane';
create materialized view ozet_gorunum as select kod, sum(tutar) as toplam, count(*) as adet from hareketler group by kod;
create unique index ozet_gorunum_kod on ozet_gorunum (kod);
create materialized view ozet_bos as select 1 as bir with no data;
create materialized view ozet_ustu as select count(*) as adet, sum(toplam) as toplam from ozet_gorunum;

-- İşlevler, tetikler, kurallar, işleçler
create function katla(x integer, y integer default 2) returns integer language sql immutable strict parallel safe cost 5 return x * y;
create function katla(x text) returns text language plpgsql stable security definer set search_path = 'pg_catalog' set work_mem = '8MB' as $f$
begin
  -- Türkçe açıklama: 'tek', "çift", $etiket$ ve \ters
  return x || x;
end $f$;
comment on function katla(integer, integer) is 'İki sayıyı çarpar';
create function satirlar(n integer) returns table (i integer, kare bigint) language sql as 'select g, (g::bigint * g) from generate_series(1, n) g';
create procedure bos_yordam() language plpgsql as $$ begin null; end $$;
create function tetik_isi() returns trigger language plpgsql as $$ begin new.b := coalesce(new.b, '') || '!'; return new; end $$;
create trigger degisince before insert or update of b on "anahtarsız" for each row when (new.a > 10) execute function tetik_isi();
create trigger kapali_tetik after insert on metinler for each statement execute function tetik_isi();
alter table metinler disable trigger kapali_tetik;
create trigger her_zaman after insert on metinler for each statement execute function tetik_isi();
alter table metinler enable always trigger her_zaman;
comment on trigger degisince on "anahtarsız" is 'Ünlem ekler';
create aggregate carpim (integer) (sfunc = int4mul, stype = integer, initcond = '1');
create function esit_mi(adres, adres) returns boolean language sql immutable as 'select $1."no" is not distinct from $2."no"';
create operator === (leftarg = adres, rightarg = adres, function = esit_mi, commutator = ===);
create function adresten(adres) returns text language sql immutable as 'select $1.sokak';
create cast (adres as text) with function adresten(adres) as assignment;
create rule silme_yok as on delete to metinler do instead nothing;
create text search configuration turkce_arama (copy = turkish);
comment on text search configuration turkce_arama is 'Arama ayarı';

-- Satır güvenliği
create table gizli_satirlar (id integer primary key, sahip text);
insert into gizli_satirlar values (1, 'a'), (2, 'b');
alter table gizli_satirlar enable row level security;
alter table gizli_satirlar force row level security;
create policy yalniz_kendi on gizli_satirlar for select using (sahip = current_user);
create policy ekleme on gizli_satirlar as restrictive for insert with check (sahip <> '');
comment on policy yalniz_kendi on gizli_satirlar is 'Yalnız kendi satırı';

-- Kaydı tutulmayan (unlogged) ve boş tablolar, tek sütunsuz tablo, yayın
create unlogged table gunluksuz (a integer);
insert into gunluksuz select generate_series(1, 10);
create table bos_tablo (id integer primary key, a text);
create table sutunsuz ();
insert into sutunsuz default values;
insert into sutunsuz default values;
create publication yayin for table metinler, uclar (id, d) where (id > 0);

-- Büyük nesneler: metin, ikili ve boş
select lo_from_bytea(910001, convert_to(repeat('büyük nesne ', 50000), 'UTF8')), lo_from_bytea(910002, '\x00ff00ff'), lo_create(910003) \g /dev/null
comment on large object 910001 is 'Büyük nesne açıklaması';
update yapili set o = 910001 where id = '00000000-0000-0000-0000-000000000003';

-- public'te de sıra dışı bir şey bulunsun
create table public."Panel Dışı Tablo" (id serial primary key, "değer" text default gen_random_uuid()::text);
insert into public."Panel Dışı Tablo" ("değer") values ('bir'), ('iki');
select setval('public."Panel Dışı Tablo_id_seq"', 4000) \g /dev/null
comment on table public."Panel Dışı Tablo" is 'Elle açılmış tablo';
comment on column public."Panel Dışı Tablo"."değer" is '';

\if :{?surum}
select :surum >= 17 as on_yedi, :surum >= 18 as on_sekiz \gset
\if :on_sekiz
create extension btree_gist;
create table on_sekiz (a integer, b integer generated always as (a * 2) virtual, c text constraint c_dolu not null, sure int4range, primary key (a, sure without overlaps));
insert into on_sekiz (a, c, sure) values (1, 'x', '[1,3)'), (1, 'y', '[3,5)');
create table on_sekiz_kisit (a integer, constraint olculur check (a > 0) not enforced, constraint sonradan_dolu not null a not valid);
insert into on_sekiz_kisit values (-1);
\endif
\endif
