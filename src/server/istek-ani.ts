import { connection } from "next/server";

/**
 * Oturumdan ve veritabanından okumadan önce (src/server/auth/dal.ts): sayfa istek anında çiziliyorsa hemen geçer.
 * Next her sayfa isteğinde, sayfayı çizdikten sonra aynı istekte bir de "çalışma anı ön getirmesi" çizer
 * (next.config.ts › partialPrefetching; ön belleğe alınabilen içerik için). Panelin hiçbir okuması önbellekli değil, o
 * çizim veriyi zaten dışarıda bırakır; ama bu bekleme olmadan sayfanın bütün okumalarını ve hesabını ikinci kez yapıp
 * atıyordu (Genel bakış'ta modelin bir kopyası daha). O çizimde burada durulur; ekranın gördüğü çizim aynı kalır.
 * İstek dışında (betik, test, `after()` içinde) hiçbir şey beklenmez. Oturum `"use cache: private"` içinden okunmaz:
 * orada çerez serbesttir ama `connection()` hata verir.
 */
export function istekAni(): Promise<void> {
  let p: Promise<void>;
  try {
    p = connection();
  } catch {
    // İstek yok ya da istekten sonra (after): beklenecek bir çizim de yok
    return Promise.resolve();
  }
  return p;
}

/**
 * Next'in ön getirme çizimi bittiğinde (yarıda bırakıldığında) `istekAni`'nin reddi: `connection()`'ın askıda tuttuğu söz
 * `HANGING_PROMISE_REJECTION` özetiyle (digest) reddedilir. Hata değildir, o çizim zaten atılır; okumayı yutan yerler
 * (src/server/branch-scope.ts › requestBranchScope, src/server/para.ts) bunu yeniden fırlatır, yoksa ön getirme çizimi
 * "Tümü"ye düşmüş ya da "kütük okunamadı" sayılırdı. Sarmalanmışsa nedenine de bakılır (en çok üç halka)
 */
export function onGetirmeBitti(e: unknown): boolean {
  for (let cur: unknown = e, derinlik = 0; cur && typeof cur === "object" && derinlik < 3; cur = (cur as { cause?: unknown }).cause, derinlik++) {
    if ((cur as { digest?: unknown }).digest === "HANGING_PROMISE_REJECTION") return true;
  }
  return false;
}
