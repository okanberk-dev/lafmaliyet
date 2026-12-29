// Düşen sorgunun hatası sorgunun değerlerini taşımasın. drizzle'ın hatası iletisine ve `params` alanına bütün değerleri
// (e-posta, parola özeti, tutar), Postgres'inki çakışan satırın değerlerini yazar (`detail`); hata yakalanmadan çıkınca Next,
// yakalanınca kendi kodumuz onu olduğu gibi çalışma günlüğüne basar. Kayıt tek tek yazan yerlerde değil, hatanın doğduğu
// yerde temizlenir: panelin ve migration'ın istemcisi (db/index.ts, scripts/migrate.ts) hatayı buradan geçirir.
//
// Arızayı bulmaya yarayan kalır: sorgunun metni ($1, $2 ile), hata kodu, tablo, sütun ve kısıt adı, çakışan alanların adı,
// yığın. Aynı nesne atılır, türü ve kodları değişmez: bağlantı sınıfı (kapali.ts), yeniden deneme (retry.ts) ve kısıt adına
// bakan yerler etkilenmez. Hata kaydının kendi temizliği (src/lib/error-log.ts) yedek olarak durur.
// docs/HATA-KAYDI.md § 3; tests/sorgu-hatasi-degersiz*.test.ts

import { DrizzleQueryError } from "drizzle-orm";

const GIZLI = "[gizli]";

/** Postgres'in "Key (alanlar)=(değerler) already exists." ayrıntısı: alanlar ve sonrası kalır */
const ANAHTAR = /^(Key \([^=]*\)=\()[^]*(\) (?:already exists|is duplicated|is not present in table "[^"]*"|is still referenced from table "[^"]*")\.?)$/;

/** Hatanın iletisini ve yığınının başındaki iletiyi değiştirir (postgres.js yığını salt okunur yazar: defineProperty) */
function iletiyiYaz(e: Error, yeni: string): void {
  const eski = e.message;
  if (eski === yeni) return;
  const yigin = String(e.stack ?? "");
  const yer = yigin.indexOf(eski);
  e.message = yeni;
  // İleti yığında bulunamazsa çerçeveler de değer taşıyor olabilir: yalnız ileti kalır
  Object.defineProperty(e, "stack", { value: yer < 0 ? `${e.name}: ${yeni}` : yigin.slice(0, yer) + yeni + yigin.slice(yer + eski.length), configurable: true, writable: true, enumerable: false });
}

/**
 * Postgres'in kendi hatası mı: sunucunun her hatasında olan önem alanından (S) anlaşılır. Sınıfın adına bakılmaz: canlı
 * derleme kodu küçültür, orada adı "PostgresError" değil "l" gibi bir harftir
 */
const postgrestenMi = (e: object): boolean => typeof (e as { severity_local?: unknown }).severity_local === "string";

/** Veritabanının ya da drizzle'ın sorgu hatası mı (sebep zinciriyle) */
export function sorguHatasiMi(e: unknown): boolean {
  for (let cur: unknown = e, derinlik = 0; cur && typeof cur === "object" && derinlik < 5; cur = (cur as { cause?: unknown }).cause, derinlik++) {
    if (typeof (cur as { query?: unknown }).query === "string" || postgrestenMi(cur)) return true;
  }
  return false;
}

/** Postgres'in hatası (postgres.js): satırın dökümü, bağlamı ve veri hatasının iletisindeki değer */
function postgresHatasi(e: Error & { code?: unknown; detail?: unknown; where?: unknown }): void {
  if (typeof e.detail === "string") {
    const m = ANAHTAR.exec(e.detail);
    if (m) e.detail = `${m[1]}${GIZLI}${m[2]}`;
    else delete e.detail;
  }
  delete e.where;
  // Veri hatası (22xxx): 'invalid input syntax for type integer: "…"'. Öteki sınıflarda tırnak içindekiler ad (tablo, kısıt)
  if (typeof e.code === "string" && e.code.startsWith("22")) iletiyiYaz(e, e.message.replace(/"[^]*"/, () => `"${GIZLI}"`));
}

/** Sorgu hatasını değerlerinden arındırır; başka hataya dokunmaz, hiçbir zaman hata atmaz */
export function sorguHatasiniTemizle(e: unknown): void {
  try {
    for (let cur: unknown = e, derinlik = 0; cur instanceof Error && derinlik < 5; cur = cur.cause, derinlik++) {
      if (cur instanceof DrizzleQueryError) {
        if (cur.params?.length) {
          cur.params = [];
          iletiyiYaz(cur, `Failed query: ${cur.query}\nparams: ${GIZLI}`);
        }
      } else if (postgrestenMi(cur)) postgresHatasi(cur);
    }
  } catch {
    // Donmuş nesne: hatanın kendisi yine atılır
  }
}

/** drizzle'ın oturumu ve işlemi (drizzle-orm/postgres-js/session.js; aynı yapı kapali.ts'te) */
interface Oturum {
  prepareQuery(...a: unknown[]): { execute(...a: unknown[]): Promise<unknown> };
  transaction(govde: (tx: unknown) => Promise<unknown>, ayar?: unknown): Promise<unknown>;
}
interface Islem {
  _: { session: Oturum };
  transaction(govde: (tx: unknown) => Promise<unknown>): Promise<unknown>;
}

async function temizAt<T>(is: () => Promise<T>): Promise<T> {
  try {
    return await is();
  } catch (e) {
    sorguHatasiniTemizle(e);
    throw e;
  }
}

function sorgulari(oturum: Oturum): void {
  const hazirla = oturum.prepareQuery.bind(oturum);
  oturum.prepareQuery = (...a) => {
    const sorgu = hazirla(...a);
    const calistir = sorgu.execute.bind(sorgu);
    sorgu.execute = (...x) => temizAt(() => calistir(...x));
    return sorgu;
  };
}

/** İşlemin kendi oturumu var: içindeki sorgular ve iç içe işlem (savepoint) de temizlenir; gövde hatayı yakalayıp yazabilir */
function islemi(tx: unknown): unknown {
  const t = tx as Islem;
  sorgulari(t._.session);
  const icIce = t.transaction.bind(t);
  t.transaction = (govde) => temizAt(() => icIce((ic) => govde(islemi(ic))));
  return tx;
}

/** İstemcinin attığı sorgu hatalarını değersizleştirir: sorgular, işlemler ve işlemin sonunda (COMMIT) çıkan kısıt hatası */
export function degersizHatalar<T extends { _: unknown }>(db: T): T {
  const oturum = (db._ as { session: Oturum }).session;
  sorgulari(oturum);
  const islem = oturum.transaction.bind(oturum);
  oturum.transaction = (govde, ayar) => temizAt(() => islem((tx) => govde(islemi(tx)), ayar));
  return db;
}
