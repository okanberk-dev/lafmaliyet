// Derleme günlüğünün süzgeci: veritabanının adresi, kullanıcısı ve parolası hiçbir satırda görünmez. Bağlanamayan kütüphane
// sunucunun adını ("getaddrinfo ENOTFOUND …"), Postgres kullanıcının adını ("… for user …"), bozuk adresin hatası adresin
// tamamını taşır; Node hatanın alanlarını da döker. Bu yüzden tek tek iletiler değil, sürecin bütün çıktısı süzülür: betiğin
// yazdığı hata, uyarı ve kütüphanenin kendi yazdığı satır aynı yerden geçer. Test: tests/predeploy-tasima.test.ts.

const GIZLI = "[gizli]";

/** Değeri bilinmeden de gizlenenler: adresin, kullanıcının ve sunucunun hata metnindeki ve dökülen nesnedeki yerleri */
const KALIPLAR: readonly [RegExp, string][] = [
  [/\b(postgres(?:ql)?):\/\/[^\s'"`]+/gi, `$1://${GIZLI}`],
  // "password authentication failed for user "x"", "database "x" does not exist", "no pg_hba.conf entry for host "x""
  [/\b(user|role|database|host)(\s+)"[^"]*"/gi, `$1$2"${GIZLI}"`],
  // Dökülen hata nesnesi: hostname: 'x', address: 'x', input: 'postgres…'
  [/\b(hostname|address|servername|host|user|username|pass|password|database|input)(["']?:\s*)(\[\s*)?("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)/g, `$1$2$3'${GIZLI}'`],
  // "connect ECONNREFUSED 10.0.0.5:5432", "write CONNECT_TIMEOUT sunucu:5432"
  [/\b(ENOTFOUND|EAI_\w+|ECONN\w+|ETIMEDOUT|EHOST\w+|ENET\w+|CONNECT_TIMEOUT|CONNECTION_\w+)(\s+)[^\s,;)]*[.:][^\s,;)]*/g, `$1$2${GIZLI}`],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, GIZLI],
  // Başka bir sunucunun sertifikası: "altnames: DNS:x, IP Address:y"
  [/\b(DNS|IP Address):[^\s,'"]+/g, `$1:${GIZLI}`],
];

/** Metni süzer. `degerler`: bilinen gizliler (src/server/db/adres.ts › gizliDegerler); uzun olan önce, kısası onu bölmesin */
export function gunlukSuzgeci(degerler: string[]): (metin: string) => string {
  const sirali = [...new Set(degerler)].sort((a, b) => b.length - a.length);
  return (metin) => {
    const bilinensiz = sirali.reduce((m, d) => m.replaceAll(d, GIZLI), metin);
    return KALIPLAR.reduce((m, [kalip, yerine]) => m.replace(kalip, yerine), bilinensiz);
  };
}

/** Bu süreçten sonra yazılan her şey (console, uyarılar) süzgeçten geçer; yakalanmayan hata da oradan yazılır */
export function gunluguSuz(degerler: string[]): void {
  const suz = gunlukSuzgeci(degerler);
  for (const akis of [process.stdout, process.stderr]) {
    const yaz = akis.write.bind(akis) as (parca: string | Uint8Array, ...gerisi: unknown[]) => boolean;
    akis.write = ((parca: string | Uint8Array, ...gerisi: unknown[]) =>
      yaz(suz(typeof parca === "string" ? parca : Buffer.from(parca).toString("utf8")), ...gerisi)) as typeof akis.write;
  }
  // Node yakalanmayan hatayı süzgeci atlayıp kendisi yazar (adresi taşıyan kaynak satırıyla birlikte)
  process.on("uncaughtException", (e) => {
    console.error("Beklenmeyen hata:", e);
    process.exit(1);
  });
}
