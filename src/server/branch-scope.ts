import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";

import { cookies } from "next/headers";
import { and, eq, isNull, notInArray, or, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

import {
  ALL_BRANCHES,
  BRANCH_COOKIE,
  BRANCH_REQUIRED,
  branchScopeLabel,
  type BranchRow,
  type BranchScope,
  costBranchDefault,
  DEFAULT_BRANCH_ID,
  DEFAULT_BRANCHES,
  EXPENSE_SHARED,
  type FormBranchKind,
  isKume,
  kumeOrtak,
  otherBranchError,
  parseBranchScope,
  pickFormBranch,
  shownScopeError,
  tumuMu,
  yabanciParaKapsami,
  tumuDisindakiSubeIdleri,
} from "@/lib/branches";

import { type BranchViewPrefs, effectiveView, parseBranchView, sharedRecordsShown, type ViewArea, type ViewMode, viewScope } from "@/lib/branch-view";
import { gorunmeyenSubeler, gorunmeyenSubeninKaydiMetni, gorunmeyenSubeyeYazilmazMetni, seciciSubeleri } from "@/lib/perakende/magaza-yetkileri";
import { BRANCH_ROLES } from "@/lib/roles";
import { isSubeDili, type SubeDili, VARSAYILAN_DIL } from "@/lib/sube-tipi";
import {
  acikKapsamSubeleri,
  daralt,
  KAPSAM_METINLERI,
  kapsamliMi,
  kapsamliSubeSecimi,
  kapsamVarsayilani,
  kisiKumesi,
  yoneticiSubeyiGorur,
  type KapsamKisisi,
} from "@/lib/yonetici-kapsami";

import { istekKabi, requestUser } from "./auth/istek-kullanicisi";
import { istekTutucusu } from "./auth/istek-tutucusu";
import { listBranches, listBranchesTam } from "./branches";
import { getDb, schema as s, type DB } from "./db";
import { istekAni, onGetirmeBitti } from "./istek-ani";
import { kapsamKosulu, kiskac, kumeKosulu, ortakGorunur } from "./kapsam-kosulu";
import type { Dil } from "@/lib/dil";
import { hataKaydet, ikiDilde } from "@/lib/dil/hata";
import { UserError } from "./user-error";

/**
 * Panelin o anki şube seçimi (docs/SUBE.md › Seçici). Kurallar saf dosyada (src/lib/branches.ts); burada yalnız
 * Next'in isteği ve veritabanı var.
 *
 * Seçim veriyi süzer, YETKİ VERMEZ: her uç ayrıca `requireAdmin`/`requireUser` ile korunur. `branchScope(raw)`'a
 * verilen değer çerezden önce gelir; tanınmayan ya da pasif değer "hepsi"ye düşer (`parseBranchScope`). Panelin
 * sayfaları adresteki `?sube=`'yi okumaz: seçici onu her bağlantıda bir kez çereze benimsetir ve adresten düşürür
 * (src/components/panel/branch-picker.tsx › `branchLinkStep`).
 *
 * Şubelerle sınırlı yönetici (docs/ROLLER.md): kütük yalnız onun şubeleridir, "Tümü" şubelerinin toplamıdır (`kume:` belirteci,
 * src/lib/branches.ts), kümenin dışındaki seçim kümeye düşer; tek şubeli kapsam müdür gibi kilitlidir
 */
export interface BranchScopeState {
  /** Seçili şube kimliği, "hepsi" ya da kapsamlı yöneticinin kümesi (`tumuMu`) */
  scope: BranchScope;
  /** Kütükteki bütün şubeler (pasifler dahil; seçici yalnız etkinleri gösterir) */
  branches: BranchRow[];
  /** Ekrandaki ad: "Tümü", "Marina" */
  label: string;
  /**
   * Yeni kaydın ineceği tek şube. "Tümü" seçiliyken yazmanın hedefi belirsizdir; varsayılan şubeye
   * (Tuzla) iner ve form kullanıcıya hangi şubeye yazdığını gösterir.
   */
  writeId: string;
  /** Şubesi olan personel: seçim kişinin şubesinde kilitli, seçici değiştiremez */
  locked: boolean;
}

/**
 * Personel hesabının şubesi (docs/SUBE.md › Personel hesabının şubesi): şubesi seçilmiş personelin bütün okuma ve
 * yazmaları o şubededir; çerez ve `?sube=` yok sayılır. Şube pasife alındıysa ya da kişide şube yoksa null (serbest).
 */
async function lockedBranch(branches: readonly BranchRow[]): Promise<string | null> {
  // Tek şubeli kapsam müdür gibi kilitli; şubesi etkindir (değilse oturumu açılmaz: kapsamliYoneticiSubesiz)
  const kisi = await kapsamliKisi();
  if (kisi) return kisi.subeKapsami!.length === 1 ? kisi.subeKapsami![0] : null;
  const user = await requestUser();
  // yönetici-kapsamı: muaf müdür ve personelin kilidi; kapsamlı yönetici yukarıda
  if (!user || !(BRANCH_ROLES as readonly string[]).includes(user.role) || !user.branchId) return null;
  // Müdürün şubesi hep etkindir (değilse oturumu açılmaz: src/server/auth/dal.ts › managerWithoutBranch)
  return branches.some((b) => b.id === user.branchId && b.active) ? user.branchId : null;
}

/**
 * Müdürün kilidi (docs/ROLLER.md): müdür öteki şubeyi HİÇBİR yoldan okuyamaz. Personelin kilidi seçimi ve yazımı
 * belirler; müdürde ayrıca `withBranchScope("hepsi" ya da başka şube, …)` ile açılan okumalar da (işletme geneli
 * kartlar, şubeleri yan yana koyan yükleyiciler) şubesine daraltılır (`currentBranchScope`). İstek dışında null.
 */
const managerLock = cache(async (): Promise<string | null> => {
  const user = await requestUser();
  return user?.role === "manager" && user.branchId ? user.branchId : null;
});

/** Kapsamın okunduğu kişi: rolü, şubeleri ve seçtiyse dili */
type KapsamliKisi = KapsamKisisi & { locale?: SubeDili };

/**
 * İstekteki kapsamlı yönetici; başka hesapta ve istek dışında null (davranış bugünkü gibi). Önce isteğin tutucusu: çerezsiz
 * istekte (Claude bağlantısı, sesli asistan) kişi yalnız oradadır, çerezli istekte oturum onu oraya yazmıştır. Yalnız çereze
 * bakılsaydı çerezsiz istekte kapsam "hepsi" kalırdı
 */
export async function kapsamliKisi(): Promise<KapsamliKisi | null> {
  const kisi = istekTutucusu()?.kisi;
  if (kisi && kapsamliMi(kisi)) return kisi;
  const user = await requestUser();
  return user && kapsamliMi(user) ? user : null;
}

/** Ret metninin dili: kişinin seçimi; seçmemişse tek şubeli kapsamda o şubenin dili, çok şubelide (hepsi Türk lirası şubesi) Türkçe */
function kapsamDili(kisi: KapsamliKisi, kutuk: readonly BranchRow[]): SubeDili {
  return kisi.locale ?? subeDili(kisi.subeKapsami?.length === 1 ? kisi.subeKapsami[0] : null, kutuk);
}

/** Şubenin dili; şube yoksa ya da dili okunmadıysa Türkçe */
function subeDili(id: string | null, kutuk: readonly BranchRow[]): SubeDili {
  const dil = id ? kutuk.find((b) => b.id === id)?.locale : null;
  return isSubeDili(dil) ? dil : VARSAYILAN_DIL;
}

/** Şubesi seçilmiş personelin kilitli şubesi (seçim ucu bununla başka şubeye geçişi reddeder); yoksa null */
export async function staffBranchLock(): Promise<string | null> {
  return lockedBranch(await listBranches());
}

/**
 * Seçimin (çerez, `?sube=`, seçici) seçebildiği şubeler (KP-56 kural b; src/lib/perakende/magaza-yetkileri.ts ›
 * seciciSubeleri): şubesine kilitli olmayan personel mağaza ve yurt dışı şubesini seçemez; çerezde öyle bir şube kalmışsa
 * seçim "Tümü"ye düşer (tanınmayan şube gibi). Yönetici, müdür ve kilitli personelde kütüğün kendisi
 */
async function secilebilirSubeler(branches: readonly BranchRow[], locked: string | null): Promise<readonly BranchRow[]> {
  return seciciSubeleri(branches, await requestUser(), locked);
}

/** Kişinin şube kütüğü (`gorunurSubeler`) */
export interface GorunurSubeler {
  /** Kütüğün tamamı (`listBranches`) */
  kutuk: readonly BranchRow[];
  /**
   * Kişinin görebildiği ve yazabildiği şubeler: kilitsiz personelde mağaza ve yurt dışı şubesi çıkmış kütük, mağazaya ya da
   * yurt dışı şubesine kilitli hesapta yalnız o şube
   */
  subeler: readonly BranchRow[];
  /** Kişinin göremediği şubelerin kimlikleri (yöneticide ve kafeye kilitli hesapta boş) */
  gizli: readonly string[];
  /** Şubesine kilitli personelin ve müdürün şubesi (`staffBranchLock`); yoksa null */
  kilit: string | null;
  /**
   * Kapsamlı yönetici: kütük ve görünür şubeler yalnız onun şubeleri, `gizli` öbür şubelerin hepsi (izin listesinin
   * tümleyeni; yalnız sunucuda karşılaştırılır, istemciye verilmez). Ret metni şube adı ya da kimliği taşımaz
   */
  kapsamli?: { kisi: KapsamKisisi; dil: SubeDili };
}

/**
 * Kişinin görebildiği şubeler (KP-56 kural b; seciciSubeleri, gorunmeyenSubeler): şubesine kilitli olmayan personel (şubesiz
 * ya da kafe şubesi pasif) mağaza ve yurt dışı şubesini seçicide de "Tümü"de de görmez, o şubelere yazamaz, kayıtlarını
 * açamaz. "Tümü"nün şube satırları ve şube soruları (kontrol listeleri), formun şubesi (`formBranch`) ve kimlikle açılan kayıt
 * (`staffBranchRefusal`) bununla kurulur. Mağazaya ya da yurt dışı şubesine kilitli müdür ve personel yalnız kendi şubesini
 * görür. Yöneticide ve kafeye kilitli hesapta kütüğün kendisi
 */
export async function gorunurSubeler(): Promise<GorunurSubeler> {
  const kutuk = await listBranches();
  const kilit = await lockedBranch(kutuk);
  const sinirli = await kapsamliKisi();
  if (sinirli) {
    // yönetici-kapsamı: tam-kutuk izin listesinin tümleyeni: süzülmüş kütükten kurulsaydı ret listesi boş kalır, her şubeyi geçirirdi
    const tam = await listBranchesTam();
    const S = sinirli.subeKapsami!;
    return { kutuk, subeler: acikKapsamSubeleri(S, kutuk), gizli: tam.filter((b) => !S.includes(b.id)).map((b) => b.id), kilit, kapsamli: { kisi: sinirli, dil: kapsamDili(sinirli, kutuk) } };
  }
  const kisi = await requestUser();
  return { kutuk, subeler: seciciSubeleri(kutuk, kisi, kilit), gizli: gorunmeyenSubeler(kutuk, kisi, kilit), kilit };
}

/**
 * `gorunurSubeler`'in süzgeci, çağıranın okuduğu kütükte (yükleyici kütüğü kendi veritabanından okuyorsa: Tahmini stok'un
 * şubesi, `pickStockBranch`): kişinin görebildiği şubeler. Yönetici, müdür, kilitli personel ve istek dışı (betik, asistan
 * işi) kütüğün kendisini alır
 */
export async function gorunurKutuk(branches: readonly BranchRow[]): Promise<readonly BranchRow[]> {
  return seciciSubeleri(branches, (await kapsamliKisi()) ?? (await requestUser()), await lockedBranch(branches));
}

/**
 * Kural b'nin yazım ve kayıt kapısı: kimlik kişinin göremediği şubeninse kullanıcının göreceği metin (`tur` "yazim": formun
 * şubesi; "kayit": kimliğiyle açılan kaydın şubesi), değilse null
 */
export function gorunmeyenSubeRet(g: Pick<GorunurSubeler, "kutuk" | "gizli" | "kapsamli" | "kilit">, branchId: string | null | undefined, tur: "yazim" | "kayit", dil: Dil = "tr"): string | null {
  if (!branchId || !g.gizli.includes(branchId)) return null;
  // Kapsamlı yöneticiye kümesinin, mağazaya kilitli hesaba şubesinin dışındaki şubenin adı da kimliği de söylenmez
  const kapsamDili = g.kapsamli?.dil ?? (g.kilit ? subeDili(g.kilit, g.kutuk) : null);
  if (kapsamDili) return KAPSAM_METINLERI[kapsamDili][tur === "yazim" ? "YAZIM" : "KAYIT"];
  const ad = g.kutuk.find((b) => b.id === branchId)?.name ?? branchId;
  return tur === "yazim" ? gorunmeyenSubeyeYazilmazMetni(ad, dil) : gorunmeyenSubeninKaydiMetni(ad, dil);
}

/**
 * Kimliğiyle açılan kayıt şubesine kilitli personelin şubesinde mi (docs/SUBE.md › Personel hesabının şubesi; 21 Kasım
 * denetimi #14). Kilit yalnız seçimi ve yeni kaydın şubesini belirliyordu; kasadan çıkan satırı, zayi kaydı, kasa
 * raporu ve fotoğraf kimliğiyle açılınca kimse satırın şubesini kişinin şubesiyle karşılaştırmıyordu. Kaydı kimliğiyle
 * açan her personel yolu buna sorar: başka şubenin kaydında metin (eylem UserError atar, fotoğraf kuralı görmez der),
 * yoksa null. Yönetici serbest; şubesiz personel ve şubesi pasif personel kafe şubelerinde serbest, mağaza ve yurt dışı
 * şubesinin kaydını açamaz (KP-56 kural b, `gorunurSubeler`; `otherBranchError`). Şubelerle sınırlı yönetici yalnız kendi
 * şubelerinin kaydını açar (docs/ROLLER.md › Şubelerle sınırlı yönetici).
 */
export async function staffBranchRefusal(_me: { role: string }, branchId: string | null | undefined): Promise<string | null> {
  // Kilit eyleme gelen role değil OTURUMA bakar: müdür çekirdeğe "admin" düzeyinde girer (src/lib/roles.ts › opsLevel),
  // şubesi yine kilitlidir. Yöneticinin ve şubesiz personelin kilidi yok (null)
  const g = await gorunurSubeler();
  // Kapsamlı yönetici: önce kümesi (şubesiz kayıt yalnız işletme geneli de onunsa); metin şube adı ya da kimliği taşımaz
  if (g.kapsamli) return yoneticiSubeyiGorur(g.kapsamli.kisi, branchId) ? null : KAPSAM_METINLERI[g.kapsamli.dil].KAYIT;
  const ret = (dil: Dil) => gorunmeyenSubeRet(g, branchId, "kayit", dil) ?? otherBranchError(branchId, g.kutuk, g.kilit, dil);
  // İki dilin iletisi deftere yazılır: çağıran Türkçesini atar, eylem kişinin diline çevirir (src/lib/dil/hata.ts)
  return ret("tr") === null ? null : hataKaydet(ikiDilde((dil) => ret(dil)!));
}

/**
 * Sayfanın şube seçimi (seçici, kenar çubuğu, sayfa kapısı). Kütük isteğin çerez kabındaki bellekten (`currentBranches`:
 * seçim, para koşulu ve para biçimi aynı kütüğü kullanır); `db` verilirse o veritabanından okunur
 */
export async function branchScope(raw?: unknown, db?: DB): Promise<BranchScopeState> {
  const branches = db ? await listBranches(db) : await currentBranches();
  const locked = await lockedBranch(branches);
  const fromUrl = typeof raw === "string" && raw ? raw : null;
  const chosen = locked ?? fromUrl ?? (await cookies()).get(BRANCH_COOKIE)?.value ?? null;
  const kisi = await kapsamliKisi();
  const scope = kisi ? kapsamliSubeSecimi(chosen, kisi, branches) : parseBranchScope(chosen, await secilebilirSubeler(branches, locked));
  return {
    scope,
    branches,
    label: branchScopeLabel(scope, branches),
    writeId: tumuMu(scope) ? (kisi ? kapsamVarsayilani(kisi, branches) : DEFAULT_BRANCH_ID) : scope,
    locked: locked !== null,
  };
}

/**
 * İsteğin şube seçimi, imza değiştirmeden. Okuma işlevlerinin hepsine parametre eklemek yerine seçim tıpkı oturum
 * gibi (`requireUser`) buradan okunur; `cache` sayesinde bir istekte çerez bir kez okunur.
 *
 * Kütük isteğin çerez kabındaki bellekten (`currentBranches`): React `cache`'in tekilleştirmediği sunucu eylemlerinde
 * (zil) her çağrı kütüğü yeniden okumaz; para biçimi (src/server/para.ts seciliPara) ve para koşulu aynı kütüğü kullanır.
 *
 * İSTEK DIŞINDA (göç betiği, arka plan işi, test, `npm run build` sırasındaki ön üretim) `cookies()` fırlatır:
 * o zaman "hepsi"ye düşeriz, yani süzme yok — betik bütün şubeleri görür, ki doğrusu budur.
 *
 * Next'in ön getirme çiziminde okuma baştan durur (`istekAni`) ve çizim bitince reddedilir: o ret yutulmaz, yeniden
 * fırlatılır (`onGetirmeBitti`). Yutulsaydı ön getirme çizimi "Tümü" ile sürer, sayfanın okumaları süzmesiz yapılırdı
 */
const requestBranchScope = cache(async (): Promise<BranchScope> => {
  try {
    return await istekSecimiOkumasi();
  } catch (e) {
    if (onGetirmeBitti(e)) throw e;
    // Kapsamlı yönetici: kütük okunamasa da seçim "hepsi"ye düşmez, kümesinde kalır (K20)
    const kisi = istekTutucusu()?.kisi;
    return kisi ? kisiKumesi(kisi) : ALL_BRANCHES;
  }
});

/**
 * İsteğin seçiminin kendisi, yutmadan: istek dışında (`cookies()` fırlar) ya da şube kütüğü okunamazsa reddedilir. Sayfa
 * çiziminde tek `cache` girdisi: `requestBranchScope` ve `currentBranchScopeDurumu` aynı sonucu görür (okuma sonradan
 * başarılı olsa da bu çizim düşen seçimle kalır, veri ile para biçimi ayrışmaz).
 *
 * Next'in aynı istekteki ön getirme çiziminde çerezden ve şube kütüğünden önce durur (src/server/istek-ani.ts; oturum
 * okuması gibi): o çizim kütüğü veritabanından okumaz, bağlantısı yanıttan sonra yarıda kalmaz. İstek dışında ve istek
 * anındaki çizimde, eylemde, rota işleyicisinde hemen geçer
 */
const istekSecimiOkumasi = cache(async (): Promise<BranchScope> => {
  await istekAni();
  const jar = await cookies();
  const branches = await currentBranches();
  const locked = await lockedBranch(branches);
  const kisi = await kapsamliKisi();
  if (kisi) return kapsamliSubeSecimi(locked ?? jar.get(BRANCH_COOKIE)?.value ?? null, kisi, branches);
  return parseBranchScope(locked ?? jar.get(BRANCH_COOKIE)?.value ?? null, await secilebilirSubeler(branches, locked));
});

/** Seçimin kendisi ve gerçekten okunup okunmadığı (`currentBranchScopeDurumu`) */
export interface KapsamDurumu {
  scope: BranchScope;
  /**
   * İstekte şube kütüğü okunamadı ve seçim bu yüzden "Tümü"ye düştü (`requestBranchScope` hatayı yutar). Para biçimi
   * (src/server/para.ts seciliParaDurumu) bu durumda Türk lirası varsaymaz, tutar "—" olur
   */
  okunamadi: boolean;
  /** Okunamadıysa okumanın asıl hatası (günlüğe `cause` olarak yazılır: hangi sorgu, hangi bağlantı hatası) */
  hata?: unknown;
}

/**
 * Rota ucunun `?sube=` kapsamı (dosya indirmeleri): şube verilmediyse "Tümü", tanınmayan ya da pasif şube "Tümü"ne düşer
 * (`parseBranchScope`). Kapsamlı yöneticide "Tümü" şubelerinin toplamıdır (`kisiKumesi`), kümenin dışındaki şube de oraya düşer.
 * `branches` yalnız şube verildiğinde gerekir
 */
export async function adresKapsami(raw: string | null, branches: readonly BranchRow[]): Promise<BranchScope> {
  const kisi = await kapsamliKisi();
  if (kisi) return raw ? kapsamliSubeSecimi(raw, kisi, branches) : kisiKumesi(kisi);
  return raw ? parseBranchScope(raw, branches) : ALL_BRANCHES;
}

/** `withBranchScope` ile verilen kapsam (yoksa isteğin seçimi) */
const scopeOverride = new AsyncLocalStorage<BranchScope>();

export async function currentBranchScope(): Promise<BranchScope> {
  const override = scopeOverride.getStore();
  if (override !== undefined) {
    // Kapsamlı yönetici: "hepsi" kümesidir, kümenin dışındaki şube boş kümedir (hiçbir satır okunmaz)
    const kisi = await kapsamliKisi();
    if (kisi) return daralt(override, kisi);
    // Müdür: işletme geneli ya da başka şubenin okuması kendi şubesine daralır (öteki şube hiç okunmaz)
    const lock = await managerLock();
    return lock ?? override;
  }
  return requestBranchScope();
}

/**
 * `currentBranchScope` ve seçimin gerçekten okunup okunmadığı: kütük okunamadığı için "Tümü"ye düşen seçim
 * `okunamadi: true` verir. Aynı istekteki seçimle aynı okumadır (sayfa çiziminde ikisi de `istekSecimiOkumasi`'nın tek
 * `cache` girdisini paylaşır). `withBranchScope` içinde verilen
 * kapsam (müdürün kilidiyle) okunmuş sayılır. Ön getirme çiziminin bitişi (`onGetirmeBitti`) "okunamadı" sayılmaz,
 * yeniden fırlatılır
 */
export async function currentBranchScopeDurumu(): Promise<KapsamDurumu> {
  if (scopeOverride.getStore() !== undefined) return { scope: await currentBranchScope(), okunamadi: false };
  try {
    return { scope: await istekSecimiOkumasi(), okunamadi: false };
  } catch (hata) {
    if (onGetirmeBitti(hata)) throw hata;
    // İstek dışında (betik, test) seçim gerçekten "Tümü"dür; istekte reddedildiyse kütük okunamamıştır
    const okunamadi = (await istekKabi()) !== null;
    return { scope: await requestBranchScope(), okunamadi, ...(okunamadi ? { hata } : {}) };
  }
}

/**
 * Seçiciden bağımsız okuma: `fn` içindeki bütün okumalar (kasa raporu, ay, satış, ModPOS föyü, AsilPOS) verilen kapsamı
 * görür. İşletme geneli okumalar (firma geneli ödemeler ve nakit planı, muhasebe paketi) "Tümü" ile, şube başına
 * ekranlar (stok sayımı) yazdıkları şubeyle okur; okuma işlevlerinin imzası değişmez.
 */
export function withBranchScope<T>(scope: BranchScope, fn: () => Promise<T>): Promise<T> {
  return scopeOverride.run(scope, fn);
}

// ---------------------------------------------------------------- Şube görünümü (şube ayrımı D, 27 Kasım 2026)

/**
 * İsteğin kullanıcısının şube görünümü tercihi (`users.branch_view`; docs/SUBE.md › Şube ayrımı): istek başına tek küçük
 * okuma. Oturum (`readSessionUser`, `CurrentUser`) değişmedi; tercih yalnız onu soran ekranda okunur. İstek dışında,
 * oturumsuz ya da okunamazsa boş (rolün varsayılanı geçer)
 */
export const userBranchView = cache(async (): Promise<BranchViewPrefs> => {
  const user = await requestUser();
  if (!user) return {};
  try {
    const [row] = await getDb().select({ v: s.users.branchView }).from(s.users).where(eq(s.users.id, user.id)).limit(1);
    return parseBranchView(row?.v);
  } catch (e) {
    console.error("[şube görünümü] tercih okunamadı; varsayılan", e);
    return {};
  }
});

/** `withBranchView` ile verilen tercih (testler, bağlantı anahtarının sahibi); yoksa isteğin kullanıcısınınki */
const viewOverride = new AsyncLocalStorage<BranchViewPrefs>();

/**
 * Hesap şubesine kilitli mi (müdür; şubesi seçilmiş ve etkin personel; tek şubeli kapsamlı yönetici): kilitli hesapta her alan "sube", tercih okunmaz.
 * İstek başına bir kez
 */
const requestViewLock = cache(async (): Promise<boolean> => {
  if (await managerLock()) return true;
  return (await lockedBranch(await listBranches())) !== null;
});

/**
 * Alanın geçerli kipi ("sube" ya da "firma"; src/lib/branch-view.ts › effectiveView): kilitli hesapta hep "sube";
 * öteki hesapta `withBranchView`'ın tercihi, yoksa kişinin tercihi, yoksa rolün varsayılanı. Oturum yoksa (bağlantı
 * anahtarı, arka plan işi, test) yöneticinin varsayılanı
 */
export async function currentBranchView(area: ViewArea): Promise<ViewMode> {
  const [user, locked] = await Promise.all([requestUser(), requestViewLock()]);
  const prefs = viewOverride.getStore() ?? (await userBranchView());
  return effectiveView(area, user?.role ?? "admin", locked, prefs);
}

/**
 * Alanın okuma kapsamı: firma kipinde "Tümü", şube kipinde seçim (`currentBranchScope`). Alanın yükleyicisi bugünkü
 * `withBranchScope(ALL_BRANCHES, …)` yerine `withBranchScope(await areaScope("tutarlilik"), …)` ile okur; çağrının üstünde
 * kaydın işareti durur (`// şube-ayrımı: …`, tests/sube-ayrimi.test.ts). Müdürün kilidi okumanın kendisinde kalır:
 * "Tümü" dönse de `currentBranchScope` onu şubesine daraltır. Kapsamlı yöneticinin firma kipi kümesidir
 */
export async function areaScope(area: ViewArea): Promise<BranchScope> {
  const scope = await currentBranchScope();
  if (tumuMu(scope)) return scope;
  const branches = await listBranches();
  // Yabancı para birimli şube (P4): firma kipi yok, okuma hep o şubenin ("Tümü" ana para biriminin toplamıdır; şilin
  // görünümünden lira verisine geçilmez)
  if (yabanciParaKapsami(scope, branches)) return scope;
  const kisi = await kapsamliKisi();
  if (kisi) return daralt(viewScope(scope, await currentBranchView(area)), kisi);
  // Tek şube açıkken kip anlamsız (kart ve çip yok, seçici çizilmez): firmanın tamamı o şubedir. Yazdığı şubeyle açılan
  // ekran (stok sayımı: withBranchScope(şube)) şubesi seçilmemiş faturayı da görmeye devam eder (şube ayrımı parça 5)
  if (branches.filter((b) => b.active).length < 2) return ALL_BRANCHES;
  return viewScope(scope, await currentBranchView(area));
}

/**
 * İşletme geneli kayıtlar (şubesiz hatırlatıcı, "İşletme geneli" fatura, harcama, sabit gider, yatırım) bu okumada
 * görünür mü (şube ayrımı 2, 2 Aralık 2026; docs/SUBE.md › İşletme geneli kayıtlar). `scope` okumanın kapsamı: "Tümü"de
 * (alanın firma kipi dahil: okuma zaten "Tümü") evet; tek şubede yalnız İşletme geneli kayıtlar alanı "Tutarla göster"
 * kipindeyse (varsayılan "Yalnız not": kayıt listeye, toplama ve sayıya girmez, yerinde tek satır not). Tek şube açıkken
 * kip anlamsız (seçici yok): firmanın tamamı o şubedir, evet. Müdürün kilidinde alan hep "Yalnız not" (`effectiveView`);
 * oturumsuz okuma (arka plan işi, test) yöneticinin varsayılanıyla. Kip okuması `currentBranchView`'dan: `areaScope`
 * değil, çünkü okumanın kapsamını çağıran seçer (alanın kendi kipi `areaScope(alan)` ile ayrıca uygulanır)
 */
export async function sharedShownFor(scope: BranchScope): Promise<boolean> {
  // Kapsamlı yönetici: işletme geneli kayıt yalnız bütün Türk lirası şubeleri onunsa (kumeOrtak, anaIsletme) görünür
  const kisi = await kapsamliKisi();
  if (kisi && !kisi.anaIsletme) return false;
  if (kisi && tumuMu(scope)) return isKume(scope) ? kumeOrtak(scope) : true;
  // yönetici-kapsamı: isletme genel "Tümü"; kapsamlı yönetici yukarıda
  if (scope === ALL_BRANCHES) return true;
  const branches = await listBranches();
  // Yabancı para birimli şube (P4): işletme geneli kayıt Türk lirasıdır, o şubenin görünümüne hiçbir kipte girmez
  if (yabanciParaKapsami(scope, branches)) return false;
  if (branches.filter((b) => b.active).length < 2) return true;
  return sharedRecordsShown(false, await currentBranchView("ortak_gider"));
}

/**
 * Tercihi istekten bağımsız verir: `fn` içindeki `currentBranchView` / `areaScope` bu tercihi okur (testler; bağlantı
 * anahtarının sahibinin tercihi). Kilit yine geçerli: müdürde her alan "sube"
 */
export function withBranchView<T>(prefs: BranchViewPrefs, fn: () => Promise<T>): Promise<T> {
  return viewOverride.run(prefs, fn);
}

/**
 * Kimliği verilen hesabın şube görünümü tercihi (bağlantı anahtarının sahibi: istekte oturum yok, `userBranchView` boş
 * döner). Okunamazsa boş (rolün varsayılanı)
 */
export async function userBranchViewOf(userId: number): Promise<BranchViewPrefs> {
  try {
    const [row] = await getDb().select({ v: s.users.branchView }).from(s.users).where(eq(s.users.id, userId)).limit(1);
    return parseBranchView(row?.v);
  } catch (e) {
    console.error("[şube görünümü] hesabın tercihi okunamadı; varsayılan", e);
    return {};
  }
}

/**
 * Tek alanın kipini bu okuma için değiştirir (bağlantının ve panel asistanının `gorunum` girdisi): `mode` verilirse
 * `fn` içinde o alanın kipi odur, öteki alanlar kişinin tercihiyle; verilmezse `fn` olduğu gibi. Kilit yine geçerli:
 * kilitli hesapta `currentBranchView` her alanda "sube" döner (`effectiveView`)
 */
export async function withAreaView<T>(area: ViewArea, mode: ViewMode | undefined, fn: () => Promise<T>): Promise<T> {
  if (!mode) return fn();
  const base = viewOverride.getStore() ?? (await userBranchView());
  return viewOverride.run({ ...base, [area]: mode }, fn);
}

/**
 * Seçili tek şube (kütükteki satırıyla); "Tümü"de null. İndirme bağlantıları şube seçiliyken o şubenin dosyasını sunar
 * (dışa aktarım, muhasebe paketi; şube ayrımı parça 6)
 */
export async function selectedBranchRow(): Promise<BranchRow | null> {
  const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
  return tumuMu(scope) ? null : (branches.find((b) => b.id === scope) ?? null);
}

/**
 * "Tümü" seçiliyken yazımın indiği şube: Tuzla; kapsamlı yöneticide kümenin ilk açık şubesi (`kapsamVarsayilani`): kümenin
 * dışındaki şubeye hiçbir yazım inmez
 */
async function varsayilanYazimSubesi(): Promise<string> {
  const kisi = await kapsamliKisi();
  return kisi ? kapsamVarsayilani(kisi, await listBranches()) : DEFAULT_BRANCH_ID;
}

/**
 * Yeni kaydın ineceği tek şube. "Tümü" seçiliyken hedef belirsizdir ve varsayılan şubeye (Tuzla) iner; ekranlar
 * hangi şubeye yazdıklarını kullanıcıya gösterir. İstek dışında da varsayılan şube döner.
 */
export async function currentWriteBranch(): Promise<string> {
  const scope = await currentBranchScope();
  return tumuMu(scope) ? varsayilanYazimSubesi() : scope;
}

/**
 * Yeni giderin şubesi, form şubeyi göndermediyse (eski sekme, asistan; docs/SUBE.md › Yeni kaydın şubesi): seçili şube;
 * "Tümü" seçiliyken tek etkin fiziksel şube varsa o; birden çok etkin fiziksel şube varsa UserError ("Şubeyi seçin"):
 * şubesiz kayıt sessizce yazılmaz, "İşletme geneli" yalnız açıkça seçilince yazılır (şube ayrımı 1, 2 Aralık 2026; önceki
 * kural "Tümü"de işletme geneliydi ve Marina açılınca bütün geçmiş şubesiz kaldı). Hiç etkin fiziksel şube yoksa null.
 */
export async function currentExpenseBranch(): Promise<string | null> {
  const [scope, known] = await Promise.all([currentBranchScope(), listBranches()]);
  const d = costBranchDefault(scope, known);
  if ("ask" in d) throw new UserError(BRANCH_REQUIRED);
  const kisi = await kapsamliKisi();
  if (kisi && !yoneticiSubeyiGorur(kisi, d.id)) throw new UserError(KAPSAM_METINLERI[kapsamDili(kisi, known)].YAZIM);
  return d.id;
}

/**
 * Şube başına tutulan fiziksel işin (stok sayımı, zayi) şubesi: seçili fiziksel şube; "Tümü" ya da online kanal
 * seçiliyken varsayılan şube (Tuzla). Kanalın stoğu ve zayisi olmaz; ekranlar hangi şubeye yazdıklarını gösterir.
 */
export async function currentPhysicalBranch(): Promise<BranchRow> {
  const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
  const chosen = branches.find((b) => b.id === scope && b.kind === "fiziksel");
  // Kapsamlı yönetici: kümenin ilk açık fiziksel şubesi (yoksa ilk açık şubesi); kütüğünde olmayan Tuzla'ya düşülmez
  const kisi = await kapsamliKisi();
  if (kisi) {
    const acik = acikKapsamSubeleri(kisi.subeKapsami!, branches);
    const secilen = chosen ?? acik.find((b) => b.kind === "fiziksel") ?? acik[0];
    if (!secilen) throw new UserError(KAPSAM_METINLERI[kapsamDili(kisi, branches)].YAZIM);
    return secilen;
  }
  const fallback = DEFAULT_BRANCHES.find((b) => b.id === DEFAULT_BRANCH_ID)!;
  return chosen ?? branches.find((b) => b.id === DEFAULT_BRANCH_ID) ?? { ...fallback, active: true };
}

/**
 * Kasanın şubesi (kasa raporu, kasadan çıkan, geç rapor, ModPOS föyü): seçili fiziksel şube; "Tümü" ya da online kanal
 * seçiliyken varsayılan şube (Tuzla). Online kanalın kasası olmaz (docs/SUBE.md › Kurallar): kanal seçiliyken girilen
 * rapor "online" şubesine yazılmasın. Kasa sayfası okurken de bunu kullanır; form bu kasanın kimliğini gönderir ki
 * gösterdiği kasaya yazsın (`formTillBranch`).
 */
export async function currentTillBranch(): Promise<string> {
  return (await currentPhysicalBranch()).id;
}

/**
 * Formun gösterdiği şube (docs/SUBE.md › Yazarken hangi şube): kasa, sayım, zayi, satış ve ay bilgisi, gider. Sayfa formu
 * çizerken şubenin kimliğini forma koyar; yazım gönderim anındaki çereze değil bu kimliğe iner: çerez sekmeler arasında
 * ortaktır, başka sekmede seçici değişince eski sekmenin Tuzla formu Marina'ya yazıyordu (21 Kasım denetimi #12; 24 Kasım
 * şube kapsamı taraması). Kural saf dosyada (`pickFormBranch`, src/lib/branches.ts):
 * - kimlik türüne uymalı (kasa, sayım, zayi ve satışta etkin fiziksel şube; giderde etkin şube ya da "isletme"), şubesine
 *   kilitli personelde kendi şubesi, kilitsiz personelde görebildiği şube (mağaza ve yurt dışı şubesi değil: KP-56 kural b,
 *   `gorunurSubeler`); değilse UserError;
 * - kimliği göndermeyen eski sekme seçime göre yazar; online kanal seçiliyken satış reddedilir;
 * - `requireExplicit` (gider dışında her yazım): "Tümü"de birden çok kasa açıkken kimlik gelmediyse UserError ("Şubeyi
 *   seçin"), Tuzla'ya düşülmez.
 * Eylem yazımı `withBranchScope(şube, …)` içinde çalıştırır: kapı, kilit ve okumalar da aynı şubeye bakar. Giderde null
 * işletme genelidir.
 */
export async function formBranch(raw: string | null | undefined, kind: "expense", opts?: { requireExplicit?: boolean }): Promise<string | null>;
export async function formBranch(raw: string | null | undefined, kind: Exclude<FormBranchKind, "expense">, opts?: { requireExplicit?: boolean }): Promise<string>;
export async function formBranch(raw: string | null | undefined, kind: FormBranchKind, opts?: { requireExplicit?: boolean }): Promise<string | null> {
  const [scope, g] = await Promise.all([currentBranchScope(), gorunurSubeler()]);
  if (gorunmeyenSubeRet(g, raw, "yazim")) throw new UserError(ikiDilde((dil) => gorunmeyenSubeRet(g, raw, "yazim", dil)!));
  const { subeler: known, kilit: lock } = g;
  // Kapsamlı yönetici: gövdedeki şube kümenin açık şubesi olmalı; şubesiz (işletme geneli) gider yalnız bütün Türk lirası
  // şubeleri onunsa. Metin şube adı ya da kimliği taşımaz (kütükte olmayan kimlik de aynı metni alır)
  const kume = g.kapsamli;
  const yazimRet = () => new UserError(KAPSAM_METINLERI[kume!.dil].YAZIM);
  if (kume && raw && !(kind === "expense" && raw === EXPENSE_SHARED) && !known.some((b) => b.id === raw)) throw yazimRet();
  if (kume && raw === EXPENSE_SHARED && !kume.kisi.anaIsletme) throw yazimRet();
  const secim = { raw, kind, scope, known, lock, requireExplicit: opts?.requireExplicit, ...(kume ? { varsayilan: kapsamVarsayilani(kume.kisi, known) } : {}) };
  const picked = pickFormBranch(secim);
  if ("error" in picked) {
    // Formlar şubeyi gönderir: buraya düşen ya çok eski sekme ya da şubeyi unutan yeni bir çağırandır, izi kalsın
    if (!raw && kind !== "expense") console.warn("[şube] şube göndermeyen yazım reddedildi", { kind, scope: scope.replace(/[\r\n]/g, " ").slice(0, 40) });
    throw new UserError(
      ikiDilde((dil) => {
        const p = pickFormBranch(secim, dil);
        return "error" in p ? p.error : "";
      }),
    );
  }
  if (kume && !yoneticiSubeyiGorur(kume.kisi, picked.id)) throw yazimRet();
  return picked.id;
}

/**
 * Formun gösterdiği kasa (kasa raporu, geç rapor, düzeltme ve silme isteği, kasadan çıkan; docs/SUBE.md › Yazarken
 * hangi şube): `formBranch(raw, "till")`. Sayfa formu `currentTillBranch` ile çizer ve kasanın kimliğini forma koyar.
 * Kimliği göndermeyen eski sekme seçili kasaya yazar, "Tümü"de birden çok kasa açıkken reddedilir. `satirVar`: var olan
 * satırın düzeltmesi ya da silinmesi; satır kendi şubesinde kaldığı için kasa sorulmaz.
 */
export async function formTillBranch(raw: string | null | undefined, opts: { satirVar?: boolean } = {}): Promise<string> {
  return formBranch(raw, "till", { requireExplicit: !opts.satirVar });
}

/**
 * Formun gösterdiği sayımın şubesi (stok sayımı, "Listede olmayanlar", "Listeye ekle"): `formBranch(raw, "count")`.
 * Sayfa formu `currentPhysicalBranch` ile çizer ve şubenin kimliğini forma koyar. Öbür şubenin kalemi eşlenmez, ezilmez.
 * Kimliği göndermeyen eski sekme seçili fiziksel şubeye yazar, "Tümü"de birden çok kasa açıkken reddedilir.
 */
export async function formCountBranch(raw: string | null | undefined): Promise<string> {
  return formBranch(raw, "count", { requireExplicit: true });
}

/**
 * Formun gösterdiği kapsam ile eylem anındaki seçim tutmalı (kapsamla silen yazımlar; `shownScopeError`). Tutmazsa
 * UserError "Şube seçimi başka sekmede değişti; sayfayı yenileyin"
 */
export async function assertShownScope(shown: unknown): Promise<BranchScope> {
  const current = await currentBranchScope();
  const error = shownScopeError(shown, current);
  if (error) throw new UserError(error);
  return current;
}

/**
 * Anahtarı şubeyi içeren tabloların okunmasında kullanılır (kasa raporu, gün özeti, ModPOS föyü, ay, satış satırı):
 * aynı güne iki şube yazabildiği için süzmeden okuyan sorgu yanlış şubenin satırını döndürebilir.
 */
export async function currentBranchWhere(col: PgColumn): Promise<SQL | undefined> {
  return branchWhere(col, await currentBranchScope());
}

/**
 * Sorguya eklenecek şube koşulu. "Tümü" seçiliyken KOŞUL YOKTUR (`undefined`): pasife alınmış bir şubenin
 * geçmiş cirosu da toplama girsin diye kimlik listesiyle süzmüyoruz — pasif şube kapanmıştır, parası
 * işletmenin parasıdır. Kapsamlı yöneticide yalnız kümenin şubeleri; şubesiz satır girmez (onu okuyan yükleyici ayrıca sorar)
 */
export function branchWhere(col: PgColumn, scope: BranchScope): SQL | undefined {
  return kapsamKosulu(col, scope);
}

/**
 * Gider için şube koşulu: giderin şubesi boş olabilir ("işletme geneli", sahibin kararı 4 Kasım 2026). Tek şube
 * seçiliyken o şubenin giderleri İLE işletme geneli giderler birlikte görünür; yoksa kira, muhasebe ve abonelik
 * hiçbir şubede görünmez ve kâr olduğundan yüksek çıkar.
 */
export function branchWhereWithShared(col: PgColumn, scope: BranchScope): SQL | undefined {
  const k = kiskac(scope);
  if (isKume(k)) return kumeKosulu(col, k, true);
  // yönetici-kapsamı: sube kıskaçtan geçmiş kapsam
  if (k === ALL_BRANCHES) return undefined;
  return ortakGorunur() ? or(eq(col, k), isNull(col)) : eq(col, k);
}

// ---------------------------------------------------------------- Para tabloları: "Tümü" yalnız ana para birimi (P4)

/**
 * PARA tablolarının şube koşulu (P4; docs/SUBE.md › Tümü ve para birimi): kasa raporu, gün özeti ve satırları, günlük ve
 * aylık satış, ay satırı, gider, sabit gider, yatırım, zayi, kasadan çıkan, kasa sayımı, avans, fatura ve tutar taşıyan
 * öbür tablolar (tam liste: tests/para-kapsami.test.ts PARA_TABLOLARI). `branchWhere`'den tek farkı "Tümü"dür: "Tümü"
 * yalnız ana para birimindeki (Türk lirası) şubeleri ve şubesiz kayıtları toplar; para birimi başka olan şube (Nairobi,
 * KES) dışarıda kalır, şilin lira diye toplanmaz. Pasif Türk lirası şubesi içeride kalır (pasif şubenin parası
 * işletmenindir); Silinenler'deki şube dışarıda kalır (docs/SUBE.md › Şube işlemleri › Silme: tutarları "Tümü"den düşer).
 * Tek şube seçiliyken `branchWhere` ile aynı (yabancı şubede yalnız kendi verisi).
 *
 * Yabancı para birimli ve silinmiş şube yokken (bugün) koşul EKLENMEZ: üretilen SQL `branchWhere`'inkiyle bayt bayt aynı
 * (tests/para-kapsami.test.ts ve tests/para-kapsami-yok-db.test.ts denetler). Kimlikler istek başına okunan şube kütüğünden
 * (`branches`, listBranches); alt sorgu yok. Para DIŞI tablolar (denetim kaydı, bildirim günlüğü, personel listesi,
 * vardiya, özel ve kapalı günler) `branchWhere` ile okunmaya devam eder: "Tümü"de Kenya'yı da gösterirler
 */
export function paraBranchWhere(col: PgColumn, scope: BranchScope, branches: readonly BranchRow[]): SQL | undefined {
  const k = kiskac(scope);
  // Kapsamlı yöneticinin kümesi hep ana para birimindedir (K8): para birimi dışlaması gerekmez. Şubesiz kayıt "Tümü"deki
  // gibi toplama girer, ama yalnız ortak kümede
  if (isKume(k)) return kumeKosulu(col, k, true);
  // yönetici-kapsamı: sube kıskaçtan geçmiş kapsam
  if (k !== ALL_BRANCHES) return eq(col, k);
  // Yabancı para birimli şubeler ve Silinenler'deki şubeler (tumuDisindakiSubeIdleri); ikisi de yokken koşul yok
  const disarida = tumuDisindakiSubeIdleri(branches);
  if (!disarida.length) return undefined;
  // Şubesiz (işletme geneli) kayıt ana para birimindedir: boş bırakılabilen sütunda NOT IN boş satırı da atardı
  return col.notNull ? notInArray(col, disarida) : or(isNull(col), notInArray(col, disarida));
}

/**
 * `branchWhereWithShared`'in para karşılığı (gider, sabit gider, yatırım): tek ana para birimli şube seçiliyken o şubenin
 * ve işletme geneli (şubesiz) kayıtlar; yabancı para birimli şube seçiliyken YALNIZ o şubenin (işletme geneli kayıt Türk
 * lirasıdır, o şubeye girmez); "Tümü"de `paraBranchWhere`
 */
export function paraBranchWhereWithShared(col: PgColumn, scope: BranchScope, branches: readonly BranchRow[]): SQL | undefined {
  const k = kiskac(scope);
  if (tumuMu(k)) return paraBranchWhere(col, k, branches);
  return yabanciParaKapsami(k, branches) || !ortakGorunur() ? eq(col, k) : or(eq(col, k), isNull(col));
}

/** Çerez kabına bağlı kütük (çizim geçişi ya da eylem bitince kapla birlikte düşer) */
const kutukBellegi = new WeakMap<object, Map<DB, Promise<BranchRow[]>>>();

/**
 * İstekteki şube kütüğü: çizim geçişi (ya da eylem, rota işleyicisi) başına bir kez okunur, istek dışında her çağrıda.
 * Para yardımcılarına kütük gereken yerler bunu okur ki yabancı şube yokken (bugün) fazladan kütük okuması olmasın. React
 * `cache` yetmez: yalnız sayfa çiziminde tekilleştirir, zil gibi sunucu eylemlerinde ve rota işleyicilerinde her çağrıda
 * okurdu. Bellek `cookies()`'in verdiği çerez kabına bağlıdır; Next aynı istekte birden çok kap kurabilir, her kap kütüğü
 * bir kez okur (fazladan okuma olur, bayat okuma olmaz):
 * - belge isteğinde bazı sayfaları (Genel bakış, Nakit planı) çalışma anı ön getirmesi için ikinci kez çizer
 *   (`prerender-runtime`, `RequestCookiesAdapter.fresh` ile yeni kap);
 * - eylemin gövdesi `userspaceMutableCookies`'i görür; ardından gelen yeniden çizimden önce Next
 *   `synchronizeMutableCookies` ile yeni kap kurar, yeniden çizim kütüğü baştan okur;
 * - rota işleyicisinin gövdesi ile `after()` içi ayrı kaplardır.
 * Bağlantı başına ayrıdır: süreli okumanın (`ayriBaglantiyla`) bağlantısı kapanınca dışarıdaki okuma onunla düşmesin.
 * Şubeyi yazan eylem yazdıktan sonra `kutukDegisti()` der: eylemin kendi içinde yazımdan sonra okuyan yer yeni kütüğü görür
 */
export async function currentBranches(): Promise<BranchRow[]> {
  const kap = await istekKabi();
  if (!kap) return listBranches();
  const db = getDb();
  let okumalar = kutukBellegi.get(kap);
  if (!okumalar) kutukBellegi.set(kap, (okumalar = new Map()));
  let kutuk = okumalar.get(db);
  if (!kutuk) {
    const okuma = listBranches(db);
    kutuk = okuma;
    okumalar.set(db, okuma);
    // Okunamadıysa bellekte kalmaz: aynı kaptaki sonraki çağrı yeniden dener (arada yerine konan yeni okumaya dokunmaz)
    const ayni = okumalar;
    okuma.catch(() => {
      if (ayni.get(db) === okuma) ayni.delete(db);
    });
  }
  return kutuk;
}

/** Şube kütüğü yazıldı (açılış, düzenleme, silme): eylemin çerez kabındaki bellek boşalır (yeniden çizimin kabı zaten yeni) */
export async function kutukDegisti(): Promise<void> {
  const kap = await istekKabi();
  if (kap) kutukBellegi.delete(kap);
}

/**
 * `paraBranchWhere`'in kütüğü: çağıran verdiyse o; yoksa "Tümü"de istekteki kütük (`currentBranches`), tek şubede boş liste
 * (`paraBranchWhere` tek şubede kütüğe bakmaz, tek eşitliktir): tek şube seçili ekran para koşulu için kütük okumaz.
 * `paraBranchWhereWithShared` için kullanılmaz: o tek şubede de kütüğe bakar (yabancı şubede işletme geneli yok)
 */
export async function paraKutugu(scope: BranchScope, given?: readonly BranchRow[]): Promise<readonly BranchRow[]> {
  if (given) return given;
  return tumuMu(scope) ? currentBranches() : [];
}

/** `currentBranchWhere`'in para karşılığı: isteğin kapsamıyla `paraBranchWhere` (kütük yalnız "Tümü"de okunur) */
export async function currentParaBranchWhere(col: PgColumn): Promise<SQL | undefined> {
  const scope = await currentBranchScope();
  return paraBranchWhere(col, scope, await paraKutugu(scope));
}

/** Birden çok koşulu birleştirir; boş olanları atar (hepsi boşsa `undefined`) */
export function andWhere(...parts: (SQL | undefined)[]): SQL | undefined {
  const kept = parts.filter((p): p is SQL => Boolean(p));
  if (!kept.length) return undefined;
  return kept.length === 1 ? kept[0] : and(...kept);
}

/** Yazmadan önce: gövdeden gelen şube kimliği kütükte ve etkin mi */
export function knownBranchId(raw: unknown, branches: readonly BranchRow[]): string | null {
  if (typeof raw !== "string" || !raw) return null;
  return branches.some((b) => b.id === raw && b.active) ? raw : null;
}
