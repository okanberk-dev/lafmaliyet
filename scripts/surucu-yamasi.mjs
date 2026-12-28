// Veritabanı sürücüsünün (postgres.js 3.4.9) küçük düzeltmesi. `npm ci` ve `npm install`'ın sonunda kendiliğinden çalışır
// (package.json › postinstall); elle: node scripts/surucu-yamasi.mjs. Yalnız Node'un kendi modüllerini kullanır: geliştirme
// bağımlılıkları kurulmamış (--omit=dev) kurulumda da çalışsın.
//
// Kusur sürücünün içindedir ve sürüm yükseltmek düzeltmez (3.4.12'de aynı; 4.x baştan yazılmış): bağlantı işin ortasında
// kopunca ya da sunucu açılışta sözsüz kapatınca iş hiç sonuçlanmaz, istemci durmadan yeniden bağlanır. Aşağıdaki her parça
// neyi neden değiştirdiğini söyler; belge: docs/DEPLOY.md § 3 › "İşin ortasında kapanan veritabanı", testler:
// tests/surucu-yamasi.test.ts, tests/surucu-kopma.test.ts, tests/veritabani-baglanti-db.test.ts.
//
// Sürücünün iki kopyası da düzeltilir: src (üretim derlemesi ve paketlenmeyen drizzle-orm) ve cjs/src (betikler ve testler).
// Asıl dosya yanına `.asil` adıyla saklanır ve düzeltme hep ondan üretilir: bu dosya değişince eski düzeltmeli bir kurulum
// (Vercel'in sakladığı node_modules dahil) yeniden indirmeden yenilenir. Dosya yerinde değiştirilmez, yenisi aynı klasöre
// yazılıp üzerine taşınır: sabit bağla paylaşılan başka bir node_modules bozulmaz.

import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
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
    // Sözsüz kapanan açılış (arkası kapalı geçit): iş gönderilmedi, kısa kesintide beklenir. Havuzun ilk sözsüz kapanışından
    // 5 sn sonra beklenmez, iş düşer (sonsuz döngü yok); denemeler arası 0,1 sn. Birden çok sunuculu adres eskisi gibi sıradaki
    // sunucuya geçer. Kopma anında ("error" ile "close" arası) yazılan iş de düşer; kapanışı bekleyen end() biter
    [
      `    if (initial)
      return reconnect()

    !hadError && (query || sent.length) && error(Errors.connection('CONNECTION_CLOSED', options, socket))
    closedTime = performance.now()
`,
      `    if (initial && options.host.length > 1)
      return reconnect()

    closedTime = performance.now()
    if (initial && closedTime - (options.shared.sessiz = options.shared.sessiz || closedTime) < 5000)
      return setTimeout(() => initial && connect(), 100)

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
