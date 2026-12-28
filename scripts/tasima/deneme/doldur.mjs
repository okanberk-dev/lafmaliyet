// Taşıma provası için uydurma satırlar: başlangıç verisinden sonra boş kalan her tabloya en az birkaç satır koyar. Değerler tablonun
// kendisinden çıkar: sütun türü, bağlı olduğu satırlar (yabancı anahtar) ve CHECK kısıtlarında geçen sabitler; rastgele birleşimler
// sunucunun kendisine denetletilir. Kişi, adres ya da gizli yoktur.

/** Tekrarlanabilir rastgelelik */
function zar(tohum) {
  let x = tohum;
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
}
const metin = (v) => (v === null ? "null" : `'${String(v).replaceAll("'", "''")}'`);

function turAdaylari(s, i) {
  if (s.etiketler) return s.etiketler;
  const t = s.tur;
  if (/\[\]$/.test(t)) return ["{}"];
  if (/^(integer|bigint|smallint)$/.test(t)) return [1, 0, 2, 3, i + 10, 100];
  if (/^(numeric|double|real)/.test(t)) return [1, 0, "0.5", "12.34", 100];
  if (t === "boolean") return ["true", "false"];
  if (t === "date") return ["2026-01-15", "2026-02-01", "2026-12-31"];
  if (/^timestamp/.test(t)) return ["2026-01-15 10:00:00.123456+00", "2026-03-01 00:00:00+00"];
  if (t === "jsonb" || t === "json") return ["{}", "[]", '{"a": [1, "ç", null]}'];
  if (t === "uuid") return [`00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`];
  if (t === "bytea") return ["\\x00ff10"];
  if (t === "interval") return ["1 day"];
  if (/^time/.test(t)) return ["10:30"];
  return [`uydurma-${i}`, "a", "Ğüş İı", "", "10:30", "2026-01", "2026-02-01", "2026-01-15", "TRY", "kg", `${i}`, "0".repeat(64), "abcdef0123456789".repeat(4)];
}

/**
 * Kuralı tetikte duran ya da koşulları birbirine bağlı tablolar elle: stok defterinin yeniden mührü ve açılış eklemesi yalnız dönemi
 * açan işlemin içinde yazılabilir (created_txid), yani kopyanın tetikleri de bu satırlarla sınanır.
 */
const ELLE = `
begin;
insert into stock_ledger_periods (branch_id, opening_count_month, starts_on, status) select b.id, m.a, m.b, m.s from (select id from branches order by id limit 1) b, (values ('2024-01', '2024-02-01', 'muhurlu'), ('2024-02', '2024-03-01', 'acik')) m(a, b, s);
insert into stock_ledger_reseals (period_id, next_period_id, branch_id, seal_no, previous_summary, previous_next_opening) select min(id), max(id), min(branch_id), 2, '{"value": 1.5}', '{}' from stock_ledger_periods where created_txid = txid_current();
insert into stock_ledger_opening_additions (period_id, branch_id, ingredient_ids, previous_opening, previous_value, new_value) select min(id), min(branch_id), '{1,2}', '{"value": 1}', 1, 0.1 + 0.2 from stock_ledger_periods where created_txid = txid_current();
commit;
insert into perakende_ice_aktarmalar (branch_id, durum, dosya_adi, bicim, dosya_ozeti, plan_ozeti, satir_sayisi, girdi, olusturan_adi) select id, 'taslak', 'uydurma ğ.csv', 'csv', repeat('0123456789abcdef', 4), repeat('fedcba9876543210', 4), 2, '{"a": [1, null]}', 'Uydurma' from branches order by id limit 1;`;

/** Boş tabloları doldurur; dolduramadıklarını döner. `sql`: postgres.js bağlantısı (tabloların sahibi) */
export async function doldur(sql, { semalar = ["public"], hedef = 3 } = {}) {
  const r = zar(20261227);
  const sec = (d) => d[Math.floor(r() * d.length)];
  const sutunlar = await sql`
    select n.nspname || '.' || quote_ident(c.relname) as tablo, a.attnum as no, quote_ident(a.attname) as ad, a.attname as ham, format_type(a.atttypid, a.atttypmod) as tur, a.attnotnull as dolu, a.atthasdef as varsayilan,
      a.attidentity <> '' or a.attgenerated <> '' as uretilen, (select array_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid = a.atttypid) as etiketler
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname = any(${semalar}) and a.attnum > 0 and not a.attisdropped order by 1, 2`;
  const kisitlar = await sql`
    select n.nspname || '.' || quote_ident(c.relname) as tablo, k.contype as tur, k.conkey as sutun, pg_get_constraintdef(k.oid) as tanim, fn.nspname || '.' || quote_ident(f.relname) as bagli,
      (select array_agg(quote_ident(a.attname) order by x.s) from unnest(k.confkey) with ordinality x(n, s) join pg_attribute a on a.attrelid = k.confrelid and a.attnum = x.n) as bagli_sutun
    from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace left join pg_class f on f.oid = k.confrelid left join pg_namespace fn on fn.oid = f.relnamespace
    where n.nspname = any(${semalar}) and k.contype in ('c', 'f')`;
  const tablolar = new Map();
  for (const s of sutunlar) (tablolar.get(s.tablo) ?? tablolar.set(s.tablo, []).get(s.tablo)).push(s);
  const dolular = async () => {
    const adlar = [...tablolar.keys()];
    const x = await sql.unsafe(adlar.map((t) => `select '${t.replaceAll("'", "''")}' as t, exists (select 1 from ${t}) as d`).join(" union all "));
    return new Set(x.filter((y) => y.d).map((y) => y.t));
  };
  if (semalar.includes("public")) await sql.unsafe(ELLE);
  let dolu = await dolular();
  let bos = [...tablolar.keys()].filter((t) => !dolu.has(t));
  let hata = new Map();
  for (let tur = 0; bos.length && tur < 25; tur += 1) {
    for (const t of bos) {
      const ss = tablolar.get(t).filter((s) => !s.uretilen);
      const baglar = kisitlar.filter((k) => k.tablo === t && k.tur === "f");
      const denetim = kisitlar.filter((k) => k.tablo === t && k.tur === "c");
      const adaylar = new Map(ss.map((s, i) => {
        const sabitler = denetim.filter((k) => k.sutun.includes(s.no)).flatMap((k) => [...k.tanim.matchAll(/'((?:[^']|'')*)'::/g)].map((m) => m[1].replaceAll("''", "'")).concat([...k.tanim.matchAll(/(?<![\w'.])(\d+(?:\.\d+)?)(?![\w'.])/g)].flatMap((m) => [m[1], String(Number(m[1]) + 1)])));
        // Türüne uyan sabitler: kısıttaki sayı metin sütununa, metin sayıya yazılmaz; JSON sütununun sabiti türünün adıdır
        const sayi = /^(integer|bigint|smallint|numeric|double|real)/.test(s.tur);
        const temiz = sabitler.filter((x) => (/^json/.test(s.tur) ? false : sayi ? /^\d+(\.\d+)?$/.test(x) : /^text|^char/.test(s.tur) && !/^[\^%]|[\\[$]/.test(x)));
        return [s.no, { s, liste: temiz, tur: turAdaylari(s, i) }];
      }));
      const baglanti = [];
      let eksik = false;
      for (const b of baglar) {
        const degerler = await sql.unsafe(`select ${b.bagli_sutun.map((x) => `${x}::text`).join(", ")} from ${b.bagli} limit 25`).values();
        if (!degerler.length && b.sutun.every((no) => ss.find((s) => s.no === no)?.dolu)) eksik = true;
        baglanti.push({ ...b, degerler });
      }
      if (eksik) {
        hata.set(t, "bağlı olduğu tablo boş");
        continue;
      }
      const cumleler = [];
      for (let i = 0; i < 400; i += 1) {
        const deger = new Map();
        const bosluk = r() < 0.5 ? 0.9 : 0.4;
        for (const [no, { s, liste, tur: tl }] of adaylar) {
          if (!s.dolu && r() < bosluk) deger.set(no, null);
          else if (s.varsayilan && r() < 0.5) deger.set(no, undefined);
          else deger.set(no, liste.length && r() < 0.75 ? sec(liste) : sec(tl));
        }
        // Kendine bağlanan tablo ilk satırında boş bağ ister
        for (const b of baglanti) {
          const satir = b.degerler.length && !(b.sutun.every((no) => !adaylar.get(no)?.s.dolu) && r() < 0.35) ? sec(b.degerler) : null;
          b.sutun.forEach((no, j) => {
            if (satir) deger.set(no, satir[j]);
            else if (!adaylar.get(no)?.s.dolu) deger.set(no, null);
          });
        }
        const yazilan = [...deger].filter(([, v]) => v !== undefined);
        cumleler.push(yazilan.length ? `insert into ${t} (${yazilan.map(([no]) => adaylar.get(no).s.ad).join(", ")}) values (${yazilan.map(([, v]) => metin(v)).join(", ")})` : `insert into ${t} default values`);
      }
      const sonuc = await sql.unsafe(`create or replace function pg_temp.doldur(cumleler text[], hedef int) returns text language plpgsql as $f$
        declare c text; n int := 0; h text := ''; begin foreach c in array cumleler loop begin execute c; n := n + 1; exit when n >= hedef; exception when others then h := sqlerrm; end; end loop; return n || ' ' || h; end $f$`)
        .then(() => sql`select pg_temp.doldur(${cumleler}::text[], ${hedef}) as x`);
      hata.set(t, sonuc[0].x);
    }
    dolu = await dolular();
    const kalan = bos.filter((t) => !dolu.has(t));
    bos = kalan;
  }
  return bos.map((t) => `${t}: ${hata.get(t)}`);
}
