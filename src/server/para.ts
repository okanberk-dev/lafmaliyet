import "server-only";

import { eq, inArray } from "drizzle-orm";

import { zMetin } from "@/lib/dil/hata";
import { kasaHata } from "@/lib/kasa-hata-metin";
import { type BranchScope, tumuMu } from "@/lib/branches";
import { paraBicimi, type ParaBicimi } from "@/lib/format";
import { ANA_PARA_BICIMI, kapsamParaBirimiKodu, kapsamParasi, subeninParasi, type ParaDurumu } from "@/lib/para";
import { BASKA_PARA_KAYDI, YABANCI_ISLETME_GENELI, yabanciParada } from "@/lib/yabanci-rapor";

import { currentBranches, currentBranchScopeDurumu, withBranchScope, type KapsamDurumu } from "./branch-scope";
import { schema as s, type DB } from "./db";
import { hataOzeti } from "./db/retry";
import { onGetirmeBitti } from "./istek-ani";
import { UserError } from "./user-error";

export { ANA_PARA_BICIMI, kapsamParasi, subeParasi, subeninParasi } from "@/lib/para";

/**
 * Okumanın kapsamı: verilmezse isteğin seçimi (ya da çevreleyen `withBranchScope`), verilirse o kapsam OKUMAYLA AYNI
 * daraltmayla: müdürün kilidi `withBranchScope(k, …)` içindeki okumayı müdürün şubesine daraltır (`currentBranchScope`),
 * biçim de aynı şubenin olur. Verilen kapsamı olduğu gibi almak Kenya şubesinin müdürüne "Tümü" ile okunan KES verisini
 * "₺" ile yazdırırdı
 */
function okumaKapsami(kapsam: BranchScope | undefined): Promise<KapsamDurumu> {
  if (kapsam === undefined) return currentBranchScopeDurumu();
  return withBranchScope(kapsam, () => currentBranchScopeDurumu());
}

/**
 * Seçili şubenin para biçimi, sunucu bileşenleri, eylemler ve rotalar için (P5; docs/PARA-BICIMI.md): "Tümü"de ana para
 * birimi (Türk lirası), tek şubede şubenin para birimi (`branches.currency`). Sayfa verisini `withBranchScope(k, …)` ya da
 * `areaScope(alan)` ile okuyorsa `seciliPara(k)`: biçim okumanın kapsamıyla çözülür (müdürün kilidi dahil). Alanın firma
 * kipi ("Tümü") ana para birimini verir; yabancı para birimli şubede firma kipi yoktur.
 *
 * Fazladan veritabanı okuması yok: kapsam isteğin seçiminden, kütük ve oturum isteğin çerez kabındaki bellekten
 * (`currentBranches`, branch-scope.ts requestUser); sunucu eyleminde de (zil) ilk seçimden sonraki çağrılar okumaz.
 * "Tümü"de kütüğe bakılmaz. Kütük okunamadığı için seçimi "Tümü"ye düşen istekte her tutar "—". İstek dışında (betik, test)
 * kapsam "Tümü"dür
 */
export async function seciliPara(kapsam?: BranchScope): Promise<ParaBicimi> {
  const { scope, okunamadi } = await okumaKapsami(kapsam);
  if (okunamadi) return paraBicimi(null);
  if (tumuMu(scope)) return ANA_PARA_BICIMI;
  return kapsamParasi(scope, await currentBranches());
}

/**
 * Sayfanın istemci sağlayıcısına verdiği değer (src/components/panel/para-sayfasi.tsx → ParaKapsami). Reddedilmez (yalnız
 * Next'in ön getirme çizimi bittiğinde, src/server/istek-ani.ts › onGetirmeBitti, o ret geçer): kütük
 * okunamadıysa (seçim bu yüzden "Tümü"ye düştüyse de) `birim: null` (bilinmiyor; istemcide tutar "—", Türk lirası
 * varsayılmaz). `kapsam` `seciliPara(kapsam)` ile aynı anlamda
 */
export async function seciliParaDurumu(kapsam?: BranchScope): Promise<ParaDurumu> {
  try {
    const { scope, okunamadi, hata } = await okumaKapsami(kapsam);
    if (okunamadi) throw new Error("şube kütüğü okunamadı; seçim Tümü'ye düştü", { cause: hata });
    if (tumuMu(scope)) return { birim: kapsamParaBirimiKodu(scope, []) };
    return { birim: kapsamParaBirimiKodu(scope, await currentBranches()) };
  } catch (e) {
    // Ön getirme çiziminin bitişi okuma hatası değildir (src/server/istek-ani.ts): günlüğe yazılmaz, o çizim zaten atılır
    if (onGetirmeBitti(e)) throw e;
    console.error(`[para] seçili şubenin para birimi okunamadı; tutarlar gösterilmiyor (${hataOzeti(e)})`, e);
    return { birim: null };
  }
}

/**
 * Kaydın şubesinin biçimi, sunucuda (kasa raporu e-postası, işlem geçmişi, eylemin ret metni): seçimden değil kaydın
 * şubesinden. Kütük isteğin çerez kabındaki bellekten (`currentBranches`; istek dışında bir okuma). Şube kütükte yoksa hata
 * (`subeninParasi`): Türk lirası varsayılmaz.
 *
 * `tx`: işlemin içinden çağıran kendi işlemini verir, şube onun bağlantısında okunur. Verilmezse kütük havuzdan ikinci bir
 * bağlantı ister: kilit tutan işlem onu beklerken ötekiler de o kilidi beklerse havuz (5 bağlantı) kalıcı kilitlenir
 * (docs/ASILPOS.md › Kasa zinciri; tests/gun-sonu-havuz-db.test.ts)
 */
export async function kayitParasi(branchId: string, tx?: Pick<DB, "select">): Promise<ParaBicimi> {
  if (!tx) return subeninParasi(await currentBranches(), branchId);
  return subeninParasi(await tx.select({ id: s.branches.id, currency: s.branches.currency }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1), branchId);
}

/**
 * Tutar yazan eylemin para kapısı (P10b, 15 Aralık 2026; docs/PARA-BICIMI.md › P10b): ekran "hazir" olunca P3'ün para
 * kapısı (paraAcikOlmali) yabancı para birimli şubede reddetmez; kaydın para birimi burada denetlenir. Ekran tutarı seçili
 * kapsamın para biriminde gösterir ve yazdırır, kaydın şubesi (yeni kaydın şubesi, düzeltmede bugünkü ve yeni şubesi)
 * istemciden gelir: kaydın para birimi seçimin para birimiyle aynı olmalı. Tuzla ya da "Tümü" (Türk lirası) seçiliyken
 * yabancı para birimli şubenin kaydına lira, yabancı şube seçiliyken Türkiye şubesinin kaydına ya da işletme geneli
 * (şubesiz; Türk lirası) kayda şilin yazılmaz.
 *
 * `undefined` atlanır (değişmeyen şube), `null` işletme genelidir. Kütük okunamadıysa ya da şube kütükte yoksa reddeder
 * (Türk lirası varsayılmaz). Döner: seçimin (dolayısıyla kaydın) biçimi; işlem geçmişinin metni ve kuruş denetimi
 * (`kesirAsar`) bununla. Türkiye şubelerinde ve "Tümü"de Türk lirası kayıtlar için bugünkü gibi serbest
 */
export async function ayniParaKaydi(...subeler: (string | null | undefined)[]): Promise<ParaBicimi> {
  const secili = await seciliPara();
  if (!secili.bilinen) throw new UserError(BASKA_PARA_KAYDI);
  for (const b of new Set(subeler)) {
    if (b === undefined) continue;
    if (b === null) {
      if (yabanciParada(secili.birim)) throw new UserError(YABANCI_ISLETME_GENELI);
      continue;
    }
    if ((await kayitParasi(b)).birim !== secili.birim) throw new UserError(BASKA_PARA_KAYDI);
  }
  return secili;
}

type Islem = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Para kaydı kilidinin reddi: kaydın tutarları yazıldığı para biriminde değil, şube bu arada başka para birimine geçti */
export const PARA_BIRIMI_DEGISTI = zMetin(kasaHata, (m) => m.subeninParaBirimiBuArada);

/**
 * Para kaydı yazan işlemin şube kilidi (K-05): kaydın şubelerinin satırı işlem sonuna dek paylaşımlı kilitlenir ve para
 * birimi kilitli satırdan yeniden okunur. Şube düzenlemesi (src/server/actions/branches.ts updateBranch) para birimini
 * değiştirirken aynı satırı `for update` ile kilitleyip para kaydına (`paraKaydiVar`) yeniden bakar. Böylece şubenin ilk
 * para kaydı ile para birimi değişikliği yarışırsa ikisi sıralanır: kayıt önce kilitlerse düzenleme bekler, kaydı görür
 * ve reddedilir (`PARA_KAYDI_KILIDI`); düzenleme önce kilitlerse kayıt bekler, yeni para birimini görür ve tutarları eski
 * para biriminde yazılmışsa reddedilir (`PARA_BIRIMI_DEGISTI`). Şube hiçbir sırada eski para birimli kayıtla yeni para
 * birimine geçmez.
 *
 * Kilit `for key share`: yalnız `for update` ile çakışır. Şube satırının sıradan düzenlemesi (ad, POS oranı, e-posta,
 * açık / kapalı; `update` `for no key update` alır, şube tablosunda birincil anahtardan başka tekil sütun yok) ve
 * perakende yazıcılarının `for share`'i para kaydını beklemez, birbirini de bekletmez; dış anahtarlı tabloya satır yazan
 * işlem aynı kilidi zaten alır (Postgres'in dış anahtar denetimi). `for share` şube satırını güncelleyen her düzenlemeyi
 * para kaydının işlem sonuna dek bekletirdi ve aynı işlemde şube satırını da güncelleyen iki yazıcıyı ölü kilide
 * sokabilirdi (ikisi de paylaşımlı tutar, ikisi de günceller).
 *
 * Ölü kilit: işlemin İLK sorgusu olarak çağrılır. Para birimi değiştiren düzenleme işleminde önce yalnız bu satırı
 * kilitler, para kaydı tablolarında satır kilitlemez; yazıcı başka bir şey tutmadan beklerse çevrim kurulamaz. Birden çok
 * şube (şubeler arası taşıma) tek sorguda kimlik sırasıyla kilitlenir.
 *
 * `birim`: kaydın tutarlarının para birimi (eylemin para kapısının gördüğü: `ayniParaKaydi`'nin ya da `kayitParasi`'nın
 * birimi; yalnız Türk lirası şubede açık ekranlarda ana para birimi). Kilitli satırın para birimi farklıysa
 * `PARA_BIRIMI_DEGISTI`. `null`: tutarı şubenin para biriminden bağımsız yazan yol, yalnız kilit. Boş, `null` ve "Tümü"
 * şube atlanır (işletme geneli kayıt şube satırına bağlı değil)
 */
export async function paraKaydiKilidi(tx: Islem, birim: string | null, ...subeler: (string | null | undefined)[]): Promise<void> {
  const idler = [...new Set(subeler.filter((b): b is string => !!b && !tumuMu(b)))].sort();
  if (!idler.length) return;
  const satirlar = await tx
    .select({ id: s.branches.id, currency: s.branches.currency })
    .from(s.branches)
    .where(inArray(s.branches.id, idler))
    .orderBy(s.branches.id)
    .for("key share");
  if (birim !== null && satirlar.some((r) => r.currency !== birim)) throw new UserError(PARA_BIRIMI_DEGISTI);
}
