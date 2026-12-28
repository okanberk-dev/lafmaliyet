// Veritabanı sürücüsünün (postgres.js 3.4.9) küçük düzeltmesi. `npm ci` ve `npm install`'ın sonunda kendiliğinden çalışır
// (package.json › postinstall); elle: node scripts/surucu-yamasi.mjs. Yalnız Node'un kendi modüllerini kullanır: geliştirme
// bağımlılıkları kurulmamış (--omit=dev) kurulumda da çalışsın.
//
// Kusur sürücünün içindedir ve sürüm yükseltmek düzeltmez (3.4.12'de aynı; 4.x baştan yazılmış): bağlantı işin ortasında
// kopunca ya da sunucu açılışta sözsüz kapatınca iş hiç sonuçlanmaz, istemci durmadan yeniden bağlanır. Aşağıdaki her parça
// neyi neden değiştirdiğini söyler; belge: docs/DEPLOY.md § 3 › "İşin ortasında kapanan veritabanı", testler:
// tests/surucu-yamasi.test.ts, tests/surucu-kopma.test.ts, tests/veritabani-baglanti-db.test.ts.
//
// Sürücünün iki biçimi de düzeltilir: src (üretim derlemesi ve paketlenmeyen drizzle-orm) ve cjs/src (betikler ve testler).
// Asıl dosya yanına `.asil` adıyla saklanır ve düzeltme hep ondan üretilir: bu dosya değişince eski düzeltmeli bir kurulum
// (Vercel'in sakladığı node_modules dahil) yeniden indirmeden yenilenir. Dosya yerinde değiştirilmez, yenisi aynı klasöre
// yazılıp üzerine taşınır: sabit bağla paylaşılan başka bir node_modules bozulmaz, klasörler arası taşıma da gerekmez.
//
// Kurulum betikleri kapalıysa (--ignore-scripts) düzeltme uygulanmaz: canlı derleme (scripts/predeploy.ts) ve testler bunu
// söyleyip durur. `--derleme`: `next build`in çıktısındaki sürücünün düzeltilmiş olduğuna bakar (package.json › build);
// derlemenin saklanan önbelleği eski sürücüyle doldurulmuş olabilir.
//
// Düzeltilmeyen iki kusur daha bilinir, panel ikisini de kullanmaz: bağlantı koparken süren COPY FROM STDIN (`final` yeni
// bağlantıya kalır, sıradaki iş onu bitmiş gösterir) ve cursor (`PortalSuspended` yeni bağlantıya yazar, başka işlerin yanıtını
// kaydırabilir). Biri kullanılacaksa önce burada düzeltilir.

import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** Düzeltmenin yazıldığı sürüm; package.json ve kilit dosyası da tam bunu ister */
export const SURUM = "3.4.9";

/** Dosya başına [asıl metin, yeni metin]; her asıl metin dosyada tam bir kez geçmelidir */
export const PARCALAR = {
  "connection.js": [
    // Yeni bağlantı temiz başlar: koparılan bağlantının ölü sorgusu, yarım sonucu ve gönderilmemiş yazımı ona taşınmaz.
    // Taşınınca sunucunun reddi ölü sorguya yazılıyor (bekleyen iş hiç düşmüyor), yarım kalan yazım da yuvayı bozuyordu
    [
      `    terminated = false
    backendParameters = {}
`,
      `    terminated = false
    backendParameters = {}
    query = results = errorResponse = chunk = nextWriteTimer = null
    result = new Result()
    rows = 0
`,
    ],
    // reserve()'ün açtığı bağlantı tür okuması sürerken koparsa reserve() bunu duyar (bağlantıyı isteyen önceden unutuluyor,
    // söz hiç sonuçlanmıyordu); tür okumasının kendi hatası yakalanmamış ret olmaz: açılışı isteyen iş zaten düşer
    [
      `      if (needsTypes) {
        initial.reserve && (initial = null)
        return fetchArrayTypes()
      }

      initial && !initial.reserve && execute(initial)
      options.shared.retries = retries = 0
      initial = null
      return
    }
`,
      `      if (needsTypes)
        return fetchArrayTypes().catch(noop)

      const reserve = initial.reserve
      !reserve && execute(initial)
      options.shared.retries = options.shared.sessiz = retries = 0
      initial = null
      if (!reserve)
        return
    }
`,
    ],
    // Birden çok sunuculu adres: sıradaki sunucu yalnız bağlantı açılamadığında denenir. İşi gönderilmiş bağlantının kopması
    // sayılmaz (iş düşmüyor, aşağıdaki `query = null` ile hiç sonuçlanmadan unutuluyordu)
    [
      `    if (connection.queue === queues.connecting && options.host[retries + 1])
      return
`,
      `    if (initial && connection.queue === queues.connecting && options.host[retries + 1])
      return
`,
    ],
    // Sözsüz kapanan açılış (arkası kapalı geçit): iş gönderilmedi, kısa kesintide beklenir. Havuzun ilk sözsüz kapanışından
    // 5 sn sonra beklenmez, iş düşer (sonsuz döngü yok); denemeler arası 0,1 sn. Saymayı açılan bağlantı sıfırlar; arada iş
    // olmadığı için bağlantı açılmadan biten kesintinin sayması da yarım dakika sözsüz kapanış olmayınca biter: sonraki kısa
    // kesinti yeniden beklenir. Birden çok sunuculu adres eskisi gibi sıradaki sunucuya geçer. Kopma anında ("error" ile "close" arası) yazılan iş de düşer; kapanışı bekleyen end() biter
    [
      `    if (initial)
      return reconnect()

    !hadError && (query || sent.length) && error(Errors.connection('CONNECTION_CLOSED', options, socket))
    closedTime = performance.now()
`,
      `    if (initial && options.host.length > 1)
      return reconnect()

    closedTime = performance.now()
    if (initial) {
      if (!options.shared.sessiz || closedTime - options.shared.sonSessiz > 30000)
        options.shared.sessiz = closedTime
      options.shared.sonSessiz = closedTime
      if (closedTime - options.shared.sessiz < 5000)
        return setTimeout(() => initial && connect(), 100)
    }

    ;(query || sent.length || initial) && error(Errors.connection('CONNECTION_CLOSED', options, socket))
    query = null
    ended && (ended(), ending = ended = null)
`,
    ],
  ],
  "index.js": [
    // reserve(): bekleyen istek karşılanana ya da düşene kadar sırada kalır (onclose'a bakın)
    [
      `        const query = { reserve: resolve, reject }
`,
      `        const query = { reserve: resolve, reject: x => (queries.remove(query), reject(x)) }
`,
    ],
    // reserve(): bağlantısı kopan sahibin sorgusu gönderilmez (bağlantı o sırada başkasının işleminde olabilir), sıradaki
    // sorguları düşer, release() ölü bağlantıyı havuza açık diye koymaz
    [
      `    c.reserved.release = true

    const sql = Sql(handler)
    sql.release = () => {
      c.reserved = null
      onopen(c)
    }

    return sql

    function handler(q) {
      c.queue === full
`,
      `    c.reserved.release = true
    let koptu = null
    c.reserved.koptu = e => {
      koptu = e
      while (queue.length)
        queue.shift().reject(e)
    }

    const sql = Sql(handler)
    sql.release = () => {
      if (koptu)
        return
      c.reserved = null
      onopen(c)
    }

    return sql

    function handler(q) {
      if (koptu)
        return q.reject(koptu)
      c.queue === full
`,
    ],
    // İşlem (begin): aynı kural. Kopan işlemin ROLLBACK'i, COMMIT'i ve gövdesinin sonraki sorguları gönderilmez
    [
      `    let savepoints = 0
      , connection
      , prepare = null
`,
      `    let savepoints = 0
      , connection
      , prepare = null
      , koptu = null
`,
    ],
    [
      `        q.catch(e => uncaughtError || (uncaughtError = e))
        c.queue === full
`,
      `        q.catch(e => uncaughtError || (uncaughtError = e))
        if (koptu)
          return q.reject(koptu)
        c.queue === full
`,
    ],
    [
      `      c.reserved = () => queries.length
        ? c.execute(queries.shift())
        : move(c, reserved)
    }
  }
`,
      `      c.reserved = () => queries.length
        ? c.execute(queries.shift())
        : move(c, reserved)
      c.reserved.koptu = e => {
        koptu = e
        while (queries.length)
          queries.shift().reject(e)
      }
    }
  }
`,
    ],
    // Kapanan bağlantı sahibine söylenir; reserve() isteği yeni bir bağlantı açtırırken de sırada kalır (sıradan düşünce
    // açılan bağlantı ona verilmiyor, reserve() hiç dönmüyordu)
    [
      `    move(c, closed)
    c.reserved = null
    c.onclose && (c.onclose(e), c.onclose = null)
    options.onclose && options.onclose(c.id)
    queries.length && connect(c, queries.shift())
`,
      `    move(c, closed)
    c.reserved && c.reserved.koptu(e)
    c.reserved = null
    c.onclose && (c.onclose(e), c.onclose = null)
    options.onclose && options.onclose(c.id)
    if (queries.length) {
      const query = queries.shift()
      connect(c, query)
      query.reserve && queries.push(query)
    }
`,
    ],
  ],
};

const BICIMLER = ["src", "cjs/src"];
const BELGE = "docs/DEPLOY.md § 3 › Sürücü düzeltmesi";
const KOK = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Metne parçaları sırayla uygular; asıl metinlerden biri tam bir kez geçmiyorsa null
 * @param {string} metin @param {readonly (readonly string[])[]} parcalar @returns {string | null}
 */
export function yamala(metin, parcalar) {
  let yeni = metin;
  for (const [eski, yerine] of parcalar) {
    if (yeni.split(eski).length !== 2) return null;
    yeni = yeni.replace(eski, () => yerine);
  }
  return yeni;
}

/** Ağaçtaki her postgres paketi: köktekinin yanında başka bir paketin altına kurulmuş olanlar da @param {string} kok @returns {string[]} */
export function surucuKlasorleri(kok) {
  /** @type {string[]} */
  const bulunan = [];
  /** @param {string} nm */
  const gez = (nm) => {
    if (!existsSync(nm)) return;
    for (const e of readdirSync(nm, { withFileTypes: true })) {
      const yol = join(nm, e.name);
      if (e.name === "postgres" && basename(nm) === "node_modules" && existsSync(join(yol, "package.json"))) bulunan.push(yol);
      // Bağlantı izlenmez: başka bir klasörü (belki bu klasörün kendisini) gösterir
      if (!e.isDirectory() || e.name.startsWith(".")) continue;
      if (e.name.startsWith("@")) gez(yol);
      else gez(join(yol, "node_modules"));
    }
  };
  gez(join(kok, "node_modules"));
  return bulunan;
}

/**
 * Kurulu sürücünün durumu. `sorun`: düzeltilemez (sürüm ya da metin başka, paket yok), tek satır; `eksik`: düzeltilmesi
 * gereken dosyalar ve yeni metinleri (boşsa sürücü düzeltilmiş)
 * @param {string} kok
 */
export function surucuDurumu(kok = KOK) {
  /** @type {{ yol: string; asil: string; yeni: string }[]} */
  const eksik = [];
  /** @param {string} sorun */
  const olmaz = (sorun) => ({ sorun: `${sorun} (${BELGE})`, eksik, dosya: 0 });
  const klasorler = surucuKlasorleri(kok);
  if (!existsSync(join(kok, "node_modules", "postgres", "package.json"))) return olmaz("Veritabanı sürücüsü (postgres) kurulu değil: npm ci çalıştırın");
  let dosya = 0;
  for (const klasor of klasorler) {
    const { version } = /** @type {{ version: string }} */ (JSON.parse(readFileSync(join(klasor, "package.json"), "utf8")));
    const yeri = relative(kok, klasor).replaceAll("\\", "/");
    if (version !== SURUM) return olmaz(`Veritabanı sürücüsünün düzeltmesi postgres ${SURUM} için yazıldı, kurulu olan ${version} (${yeri}): package.json'da sürümü "${SURUM}" yapın ya da düzeltmeyi yeni sürüme göre gözden geçirin`);
    for (const bicim of BICIMLER) {
      for (const [ad, parcalar] of Object.entries(PARCALAR)) {
        const yol = join(klasor, bicim, ad);
        const simdi = existsSync(yol) ? readFileSync(yol, "utf8") : "";
        const asil = [simdi, existsSync(`${yol}.asil`) ? readFileSync(`${yol}.asil`, "utf8") : ""].find((metin) => yamala(metin, parcalar) !== null);
        if (asil === undefined) return olmaz(`Veritabanı sürücüsü postgres ${SURUM} ama metni beklenenden başka (${yeri}/${bicim}/${ad}): ${yeri} klasörünü silip npm install çalıştırın; sürerse düzeltmeyi gözden geçirin`);
        const yeni = /** @type {string} */ (yamala(asil, parcalar));
        dosya++;
        if (simdi !== yeni) eksik.push({ yol, asil, yeni });
      }
    }
  }
  return { sorun: null, eksik, dosya };
}

/** Aynı klasöre yeni dosya yazıp üzerine taşır: dosyanın sabit bağlı kopyaları eski hâliyle kalır @param {string} yol @param {string} metin */
function yerineYaz(yol, metin) {
  const gecici = `${yol}.${process.pid}.yeni`;
  try {
    writeFileSync(gecici, metin);
    renameSync(gecici, yol);
  } finally {
    rmSync(gecici, { force: true });
  }
}

/** Düzeltmeyi uygular; bir sorun varsa hiçbir dosyaya dokunmadan sorunu döner @param {string} kok */
export function surucuyuYamala(kok = KOK) {
  const d = surucuDurumu(kok);
  if (d.sorun === null) {
    for (const { yol, asil, yeni } of d.eksik) {
      yerineYaz(`${yol}.asil`, asil);
      yerineYaz(yol, yeni);
    }
  }
  return { sorun: d.sorun, yazilan: d.sorun === null ? d.eksik.length : 0, dosya: d.dosya };
}

/** Canlı derlemenin ve testlerin denetimi: sürücü düzeltilmişse null, değilse tek satır @param {string} kok @returns {string | null} */
export function surucuHatasi(kok = KOK) {
  const { sorun, eksik } = surucuDurumu(kok);
  if (sorun !== null) return sorun;
  if (eksik.length === 0) return null;
  return `Veritabanı sürücüsü düzeltilmemiş (${relative(kok, eksik[0].yol).replaceAll("\\", "/")}): kurulum betikleri çalışmamış olabilir (--ignore-scripts); node scripts/surucu-yamasi.mjs çalıştırın (${BELGE})`;
}

/**
 * Derlenmiş sunucu dosyalarındaki sürücü: her kopyası düzeltilmiş mi. Küçültme değişken adlarını kısaltır, alan adları kalır:
 * `shared.retries` sürücünün her kopyasında, `shared.sessiz` ve `reserved.koptu` yalnız düzeltilmişinde vardır
 * @param {string} dist
 */
export function derlemedekiSurucu(dist) {
  /** @type {string[]} */
  const duzgun = [];
  /** @type {string[]} */
  const bozuk = [];
  /** @param {string} klasor */
  const gez = (klasor) => {
    if (!existsSync(klasor)) return;
    for (const e of readdirSync(klasor, { withFileTypes: true })) {
      const yol = join(klasor, e.name);
      if (e.isDirectory()) gez(yol);
      else if (e.name.endsWith(".js")) {
        const metin = readFileSync(yol, "utf8");
        if (!metin.includes("shared.retries")) continue;
        (metin.includes("shared.sessiz") && metin.includes("reserved.koptu") ? duzgun : bozuk).push(relative(dist, yol).replaceAll("\\", "/"));
      }
    }
  };
  gez(join(dist, "server"));
  return { duzgun, bozuk };
}

/** @param {string} dist @returns {string | null} */
export function derlemeHatasi(dist = join(KOK, ".next")) {
  const { duzgun, bozuk } = derlemedekiSurucu(dist);
  if (bozuk.length) return `Derlemede düzeltilmemiş veritabanı sürücüsü var (${bozuk[0]}${bozuk.length > 1 ? `, +${bozuk.length - 1}` : ""}): derleme önbelleğini silip yeniden derleyin (${BELGE})`;
  return duzgun.length ? null : `Derlemede veritabanı sürücüsü bulunamadı: denetimin aradığı ad değişmiş olabilir (${BELGE})`;
}

if (process.argv[1]?.endsWith("surucu-yamasi.mjs")) {
  // Yalnız kilit dosyasını yazan ya da deneme olan kurulumda paketler diske inmez
  const kurulumYok = process.env.npm_config_package_lock_only === "true" || process.env.npm_config_dry_run === "true";
  const derleme = process.argv.includes("--derleme");
  if (derleme || !kurulumYok) {
    const sonuc = derleme ? { sorun: derlemeHatasi(), yazilan: 0, dosya: 0 } : surucuyuYamala();
    if (sonuc.sorun !== null) {
      console.error(`✗ ${sonuc.sorun}`);
      process.exit(1);
    }
    console.log(`✓ ${derleme ? "Derlemedeki veritabanı sürücüsü düzeltilmiş" : `Veritabanı sürücüsü ${sonuc.yazilan ? "düzeltildi" : "zaten düzeltilmiş"} (postgres ${SURUM}, ${sonuc.dosya} dosya)`}`);
  }
}
