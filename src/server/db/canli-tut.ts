// Veritabanı işini isteğin ömrüne eklemek. Vercel işlevi, yanıt bittiğinde ve bekleyen bir waitUntil kalmadığında
// askıya alır; askıdayken zamanlayıcılar da soketler de durur. Canlıda 15–17 Aralık 2026: tıklamalar arasında ~10 sn'den
// uzun bir ara olunca isteğin ilk 50–120 ms'inde CONNECT_TIMEOUT, Neon'un "Authentication timed out"u ve ETIMEDOUT düştü
// (connect_timeout 10 sn iken). En olası sebep (kanıtlanmadı, canlıda doğrulanmayı bekliyor; KALANLAR.md) yanıttan uzun
// yaşayan veritabanı işi: Next'in aynı istekte yarıda bıraktığı runtime-prefetch çizimi, iptal edilen gezinmeler, Next'in
// `after` işlevi içindeki iş. Askıya alınırken açılmakta olan bağlantının zamanlayıcısı ve yarım kalan el sıkışması
// uyanınca hemen düşüyor; boştaki soket de askıda Neon tarafından kapatılmış olabiliyor.
//
// Bu yüzden her drizzle sorgusu ve işlemi başladığı anda isteğin waitUntil'ine eklenir: sorgu sonuçlanıp idle_timeout +
// pay geçene kadar işlev askıya alınmaz, o arada postgres.js boştaki bağlantıyı kapatır; bu sorguların bağlantısı askıya
// alınan işlevde ne açık ne yarım el sıkışmasında kalır. Bir istisna: bekleme işlevin son anına 1 sn kala kesilir; son
// sorgusu maxDuration'a ~6,5 sn'den yakın biten istekte (derin /api/asistan: 55 sn'ye karşı 60) boştaki bağlantı açık
// kalabilir, onu yeniden deneme örter. İstemcinin doğrudan ($client) kullanıldığı iş tutulmaz: yedeğin
// reserve()'ü (src/server/backup/core.ts; /api/yedek, otomatik yedek) izle'den geçmez. Başarıyla biten yedeği ardından
// gelen drizzle yazımları tutar, ama yarıda kesilen ya da hatayla düşen uzun bir indirmede ayrılan bağlantı boşta
// kalabilir; onu yeniden deneme örter. Vercel'in attachDatabasePool'u (@vercel/functions) da bunu yapar, ama postgres.js
// için v4 ister; burada aynı bağlam doğrudan okunur (Symbol.for("@vercel/request-context"): @vercel/functions, Sentry ve
// @vercel/oidc de bunu okur, son anı (deadline) da taşır; yoksa Next'inki, src/server/errors/store.ts › keepAlive gibi).
//
// Next'in `after` işlevi bilerek kullanılmaz: sayfa çiziminden çağrılınca yanıt kapanırken o çizimin workUnitStore evresini
// 'after' yapar; bu, yarıda bırakılan prefetch devamlarında connection()/cookies()'in (dolayısıyla istekAni'nin)
// davranışını değiştirir (next/dist/server/after/after-context.js ve request/utils.js ›
// isRequestApiAllowedInCurrentPhase'te doğrulandı). Bu dosya next'ten bir şey almaz.
//
// İstek bağlamı yoksa (betikler, testler, next build, next dev/start) hiçbir şey yapılmaz, zamanlayıcı da kurulmaz.
// Yalnız-sunucu işareti yok: retry.ts gibi komut satırı ve testler de yükler. Testler: tests/veritabani-canli-tut.test.ts.

/** index.ts'deki idle_timeout (5 sn) + soketin kapanış payı: bekleme bitmeden postgres.js boştaki bağlantıyı kapatmış olur */
export const BOSTA_KAPANIS_MS = 5_000 + 500;
/** Son an bilinmiyorsa bitmeyen sorgu işlevi en çok bu kadar tutar */
export const UST_SINIR_MS = 30_000;
/** Bekleme işlevin son anına bu kadar kala biter, en az 100 ms (attachDatabasePool gibi) */
export const SON_AN_PAYI_MS = 1_000;

interface IstekBaglami {
  waitUntil?: (p: Promise<unknown>) => void;
  deadline?: unknown;
}
type Kaynak = "vercel" | "next";

const KAYNAKLAR: readonly (readonly [Kaynak, symbol])[] = [
  ["vercel", Symbol.for("@vercel/request-context")],
  ["next", Symbol.for("@next/request-context")],
];

/** İsteğin bağlamı: önce Vercel'inki (son anı taşır), yoksa Next'inki; ikisi de yoksa null */
function istekBaglami(): { ctx: IstekBaglami; kaynak: Kaynak } | null {
  const g = globalThis as unknown as Record<symbol, { get?: () => IstekBaglami | undefined } | undefined>;
  for (const [kaynak, sembol] of KAYNAKLAR) {
    try {
      const ctx = g[sembol]?.get?.();
      if (ctx && typeof ctx.waitUntil === "function") return { ctx, kaynak };
    } catch {
      // sıradaki kaynak
    }
  }
  return null;
}

/**
 * Şimdiki an (epoch ms), Date okumadan. canliTut sayfa çiziminin içinde, sorgu gönderilirken eşzamanlı çalışır;
 * cacheComponents'ta Next, Date.now()'ı ve bağımsız değişkensiz new Date()'i eşzamanlı G/Ç sayar ve runtime-prefetch
 * çizimini yarıda keser (next/dist/server/node-environment-extensions/date.js; retry.ts'deki saat gibi). performance
 * yamalanmaz. Askıda geçen süre performance.now()'a da eklenir (canlıdaki 10 sn'lik bağlantı zamanlayıcıları uyanışın
 * ilk 50–120 ms'inde düştü), bu yüzden duvar saatinden ayrılmaz. new Date(x) bağımsız değişkenle yamalı değildir.
 */
const simdiMs = () => performance.timeOrigin + performance.now();

/** getDeadline gibi (ms); yoksa ya da akla yatmıyorsa (başka birim) undefined */
function sonAnOku(ctx: IstekBaglami): number | undefined {
  if (ctx.deadline === undefined || ctx.deadline === null) return undefined;
  const t = new Date(ctx.deadline as string | number).getTime();
  const simdi = simdiMs();
  return Number.isFinite(t) && t > simdi - 60_000 && t < simdi + 3_600_000 ? t : undefined;
}

/**
 * Sorgu sonuçlanıp bostaMs geçene kadar; sonuçlanmazsa son ana 1 sn kala (bilinmiyorsa ustMs). Hiç reddedilmez.
 * Zamanlayıcılar bilerek unref edilmez: yalnız bir isteğin waitUntil'i alındığında kurulurlar (betikte ve testte
 * canliTut hiç kurmaz), unref'li olsalar node:test onları beklemeden çıkardı.
 */
export function bekleyecek(p: PromiseLike<unknown>, o: { bostaMs: number; ustMs: number; sonAn?: number }): Promise<void> {
  const kalan = () => (o.sonAn === undefined ? Number.POSITIVE_INFINITY : Math.max(100, o.sonAn - simdiMs() - SON_AN_PAYI_MS));
  return new Promise<void>((resolve) => {
    let bitti = false;
    const bitir = () => {
      bitti = true;
      resolve();
    };
    let t = setTimeout(bitir, o.sonAn === undefined ? o.ustMs : kalan());
    // Sorgu sonuçlanınca üst sınır kaldırılır, boştaki bağlantının kapanışı beklenir (son ana sığdığı kadar)
    const sonuclandi = () => {
      if (bitti) return;
      clearTimeout(t);
      t = setTimeout(bitir, Math.min(o.bostaMs, kalan()));
    };
    p.then(sonuclandi, sonuclandi);
  });
}

const duyurulan = new Set<Kaynak>();

/**
 * Sorguyu (ya da işlemi) isteğin ömrüne ekler; eklendiyse true. İstek bağlamı yoksa false, hiçbir hata dışarı çıkmaz.
 * Örnek başına kaynak başına bir kez bilgi satırı yazılır: canlıda korumanın çalıştığının kanıtı (docs/DEPLOY.md § 3).
 */
export function canliTut(p: Promise<unknown>): boolean {
  try {
    const b = istekBaglami();
    if (!b) return false;
    const sonAn = sonAnOku(b.ctx);
    // Bekleyen, sorgunun kendisini değil sonucu taşımayan bir türevini tutar: zamanlayıcılar 5,5 sn boyunca sorgunun
    // satırlarını bellekte tutmasın (bütün tabloyu okuyan dışa aktarımda önemli)
    const sonuclanma = p.then(
      () => undefined,
      () => undefined,
    );
    // Bağlamın yöntemi olarak çağrılır (this): ayrı bir değişkene alınan waitUntil bağlamını yitirirdi
    b.ctx.waitUntil!(bekleyecek(sonuclanma, { bostaMs: BOSTA_KAPANIS_MS, ustMs: UST_SINIR_MS, sonAn }));
    if (!duyurulan.has(b.kaynak)) {
      duyurulan.add(b.kaynak);
      console.info(`[db] sorgular işlevin ömrüne ekleniyor (${b.kaynak}, son an ${sonAn === undefined ? "bilinmiyor" : "biliniyor"})`);
    }
    return true;
  } catch {
    return false;
  }
}
