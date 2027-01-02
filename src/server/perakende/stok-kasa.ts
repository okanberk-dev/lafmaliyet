import "server-only";

import { and, asc, eq, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import { depoBakiyeleriOku } from "@/lib/perakende/ic-depo";
import { ozettenYeniler } from "@/lib/perakende/stok-ani";
import {
  baglantiStokAlani,
  depoSeviyede,
  gunlukHatasi,
  isaretAraligi,
  imlecYaz,
  kasaStokKey,
  kasaStokKimlikKey,
  LISTE_DEPO_EN_COK,
  LISTE_EN_COK_BAYT,
  numuneSeviyede,
  siraKarsilastir,
  type BaglantiStok,
  type OzetGovdesi,
  type SiraAnahtari,
} from "@/lib/perakende/stok-kasa";
import { isTuruOf } from "@/lib/sube-tipi";
import { currentVia } from "@/server/activity-via";
import { getDb, schema as s, type DB } from "@/server/db";

import { magazaAzHaberiIsle } from "./az-kalan-haberi";
import { KasaBelgeHatasi, ozetAnlariniOku, ozetAnlariniYaz, subeninDepoBakiyeleri, subeninUrunleri, type Tx } from "./stok-belgesi";
import { belgeCikti, siraAnahtari } from "./stok-kasa-cikti";

/**
 * Mağaza stok belgesinin kasaya dönük okumaları ve özet (KP-46b; sözleşme docs/MAGAZA-STOK-SOZLESME.md, notu
 * docs/MAGAZA-STOK.md › Kasa uçları): bağlantı yanıtının `stok` alanı, kasanın bildirdiği seviyenin kaydı, belge listesi
 * (sayfalı), stok özeti. Belgeye yazan bildirimler (sonuç, durum, uygulandı, okutma olayları) veri katmanının kendisindedir
 * (src/server/perakende/stok-belgesi.ts). Uçların imza ve gövde denetimi src/server/asilpos/stok-belgesi.ts'te.
 *
 * Şube her çağrıda İMZANIN şubesidir (uç verir); belge yalnız o şubede aranır. Kafe şubesinde (Tuzla, Marina) mağaza stok
 * tablolarına gidilmez: bağlantı alanı şubenin zaten okunan satırından karar verir (tests/stok-kasa-sabit-db.test.ts sorgu
 * günlüğüyle sınar).
 */

/** Bağlantı ucunun okuduğu şube satırının gereken alanları */
export interface StokSubeSatiri {
  id: string;
  kind: "fiziksel" | "online";
  active: boolean;
  businessType?: string | null;
  features?: readonly string[] | null;
}

/** Şube mağaza stoğunu kasada tutuyor mu: iş türü perakende ve `stok` özelliği açık (yalnız şubenin satırından) */
export function stokSubesi(b: StokSubeSatiri | null): boolean {
  return b !== null && isTuruOf(b.businessType) === "perakende" && hasFeature(b, "stok");
}

// ---------------------------------------------------------------- Bağlantı sorusu

/**
 * Bağlantı yanıtının `stok: { isaret, v }` alanı (sözleşme › Bağlantı sorusu): yalnız şube perakende ve stok açıkken, şubenin
 * belgelerindeki en büyük sürüm (belge yokken "0"). Kafe şubesinde ve şube yokken null, SORGU YOK. Okunamazsa null (alan gitmez,
 * yanıtın gerisi döner)
 */
export async function baglantiStok(db: DB, branch: StokSubeSatiri | null): Promise<BaglantiStok | null> {
  if (!branch || !stokSubesi(branch)) return null;
  try {
    const [r] = await db
      .select({ n: sql<number | null>`max(${s.magazaStokBelgeleri.surum})` })
      .from(s.magazaStokBelgeleri)
      .where(eq(s.magazaStokBelgeleri.branchId, branch.id));
    return baglantiStokAlani(r?.n == null ? 0 : Number(r.n));
  } catch (e) {
    console.error("[asilpos baglanti] stok işareti okunamadı:", gunlukHatasi(e));
    return null;
  }
}

/**
 * Kasanın kısa stok sorusu (sözleşme › Kısa stok sorusu): bağlantı yanıtının `stok` alanının aynısı ve sıradaki sorunun aralığı.
 * Kasayı belge listesine "Bitir"den birkaç saniye sonra gönderir; kendisi belge vermez ve hiçbir şey yazmaz
 */
export async function stokIsareti(subeId: string, db: DB = getDb(), simdi: number = Date.now()): Promise<{ stok: BaglantiStok; sonra: number; suren: boolean }> {
  const [sube] = await db
    .select({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, businessType: s.branches.businessType, features: s.branches.features })
    .from(s.branches)
    .where(eq(s.branches.id, subeId));
  if (!sube || !stokSubesi(sube)) throw new KasaBelgeHatasi("perakende_degil");
  const t = s.magazaStokBelgeleri;
  const c = s.magazaStokCihazlari;
  const ms = (x: SQL) => sql<string | null>`extract(epoch from ${x}) * 1000`;
  const acik = sql`${t.durum} in ('sayiliyor', 'taslak', 'kasada', 'incelemede', 'onaylandi')`;
  const [[b], [k]] = await Promise.all([
    db
      .select({ surum: sql<number | null>`max(${t.surum})`, hareket: ms(sql`max(${t.updatedAt})`), acikHareket: ms(sql`max(${t.updatedAt}) filter (where ${acik})`) })
      .from(t)
      .where(eq(t.branchId, subeId)),
    // Okutma belgenin satırına dokunmaz: çalışan telefon cihaz kaydından görünür
    db
      .select({ temas: ms(sql`max(${c.sonTemas})`) })
      .from(c)
      .innerJoin(t, eq(t.id, c.belgeId))
      .where(and(eq(t.branchId, subeId), acik)),
  ]);
  const sayi = (x: string | null | undefined) => (x == null ? null : Number(x));
  const enSon = (...x: (number | null)[]) => x.reduce((a, y) => (y === null ? a : a === null ? y : Math.max(a, y)), null);
  const temas = sayi(k?.temas);
  return {
    stok: baglantiStokAlani(b?.surum == null ? 0 : Number(b.surum)),
    ...isaretAraligi(enSon(sayi(b?.hareket), temas), enSon(sayi(b?.acikHareket), temas), simdi),
  };
}

const YENIDEN_YAZ_MS = 6 * 3_600_000;

/**
 * Kasanın son bildirdiği stok seviyesi (sorgudaki `stok`; yoksa null: eski kasa), yanıttan sonra; yalnız perakende ve stoğu
 * açık şubede çağrılır (bağlantı ucu `stokSubesi` ile). Aynı değer en çok 6 saatte bir yeniden yazılır. Hata yanıtı bozmaz
 */
export async function noteKasaStok(db: Pick<DB, "execute">, branchId: string, seviye: number | null, now: Date = new Date()): Promise<void> {
  try {
    const value = JSON.stringify({ seviye, at: now.toISOString() });
    const eski = new Date(now.getTime() - YENIDEN_YAZ_MS).toISOString();
    await db.execute(sql`
      insert into integration_state (key, value) values (${kasaStokKey(branchId)}, ${value}::jsonb)
      on conflict (key) do update set value = excluded.value, updated_at = now()
        where integration_state.value ->> 'seviye' is distinct from ${seviye === null ? null : String(seviye)}
          or (integration_state.value ->> 'at') < ${eski}`);
  } catch (e) {
    console.error("[asilpos baglanti] kasanın stok seviyesi yazılamadı:", gunlukHatasi(e));
  }
}

/**
 * Kasanın stok kimliğinin kaydı (`kasaStokKimlikKey`): `cekim` belge listesini çektiği, `bitti` denemesini stoğu sıfırlayarak
 * bitirdiği an. Kimlik başına en yeni an kalır; öteki kasanın kaydına dokunulmaz
 */
async function noteStokKimligi(db: Pick<DB, "execute">, branchId: string, kasa: string, alan: "cekim" | "bitti", an: Date): Promise<void> {
  const iso = an.toISOString();
  await db.execute(sql`
    insert into integration_state (key, value) values (${kasaStokKimlikKey(branchId)}, jsonb_build_object(${kasa}::text, jsonb_build_object(${alan}::text, ${iso}::text)))
    on conflict (key) do update set updated_at = now(),
      value = integration_state.value || jsonb_build_object(${kasa}::text,
        coalesce(integration_state.value -> ${kasa}::text, '{}'::jsonb) || jsonb_build_object(${alan}::text, greatest(integration_state.value -> ${kasa}::text ->> ${alan}::text, ${iso}::text)))`);
}

// ---------------------------------------------------------------- Belge listesi

/** Liste yanıtındaki depo (seviye 3): `aktif: false` arşivdeki depo */
export interface KasaDeposu {
  id: number;
  ad: string;
  kod: string | null;
  aktif: boolean;
}

export interface BelgeListesi {
  isaret: string;
  /** Şubenin bütün depoları, kimliğe göre (yalnız konuşulan seviye 3 ve üstünde; altında null: yanıta alan girmez) */
  depolar: KasaDeposu[] | null;
  belgeler: Record<string, unknown>[];
  /** Açık belgelerin başlığı; `yer` belgenin iç deposunun adı (Mağaza'daki belgede yok) */
  acik: { id: number; tur: string; kapsam?: string; yer?: string; acildi: string }[];
  devam: string | null;
}

/** Zarfın payı: `v`, `sube`, `simdi`, `isaret`, `devam` ve açık belgelerin başlıkları dışında kalan yer belgelere */
const ZARF_PAYI = 2048;

/**
 * Kasanın belge listesi (sözleşme › Belge listesi): `kasada` sayımlar ve `onaylandi` belgeler, önce mal kabul ve çıkış (onay
 * anına göre), sonra sayım; başka kasa kimliğinin çektiği belge görünmez. Yanıt 1 MB'ı aşacaksa kalan belgeler sonraki sayfaya
 * (`devam`: son verilen belgenin sıra anahtarı); her sayfada en az bir belge. Verilen belgeye kasa kimliği (ilk çeken) ve
 * çekildiği an yazılır; sürüm ve işaret değişmez. Adaylar `for update` ile kilitlenir (kilit sırası şube → belge): aynı anda
 * çeken iki kasadan ikincisi birincinin işlemini bekler, satır yeniden denetlenir ve birincinin aldığı belge ikinciye
 * verilmez ("ilk çeken alır"). Açık sayım, mal kabul ve taslak stok çıkışlarının yalnız başlığı (kör sayım: adet ve beklenen
 * yok), depodaki belgede deponun adıyla; kasa bilmediği türü ve alanı atlar, bu yüzden başlık konuşulan seviyeye bağlı değil.
 * Depo transferi kasadan okutulmaz, listeye girmez. Tek işlem; şube perakende ve stok açık değilse `perakende_degil`. `v`
 * konuşulan seviye: 2'den küçükse `numune` nedenli çıkış, 3'ten küçükse depo transferi ve depolu belge verilmez
 * (kilitlenmez, kasa kimliği yazılmaz; sözleşme › Sürüm uyumu): kasa seviyesini yükseltince listeyi yeniden çeker ve alır.
 * Seviye 3 ve üstünde her sayfada şubenin bütün depoları (`depolar`, arşivdekiler dahil; baytı sayfanın bütçesinden
 * düşülür), adaylardan SONRA aynı işlemde okunur: verilen her belgenin deposu listededir. Çeken kasanın kimliği ve anı ayrıca
 * saklanır (`noteStokKimligi`; hatası listeyi bozmaz): denemede değişen kasa ilk çekiminde tanınır
 */
export async function belgeListesi(subeId: string, kasa: string, devam: SiraAnahtari | null, db: DB = getDb(), v = 1): Promise<BelgeListesi> {
  const liste = await db.transaction(async (tx) => {
    const [sube] = await tx
      .select({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, businessType: s.branches.businessType, features: s.branches.features })
      .from(s.branches)
      .where(eq(s.branches.id, subeId))
      .for("share");
    if (!sube || !stokSubesi(sube)) throw new KasaBelgeHatasi("perakende_degil");
    const t = s.magazaStokBelgeleri;
    const [m] = await tx.select({ n: sql<number | null>`max(${t.surum})` }).from(t).where(eq(t.branchId, subeId));
    const isaret = baglantiStokAlani(m?.n == null ? 0 : Number(m.n)).isaret;
    const adaylar = await tx
      .select()
      .from(t)
      .where(
        and(
          eq(t.branchId, subeId),
          or(and(eq(t.tur, "sayim"), eq(t.durum, "kasada")), eq(t.durum, "onaylandi")),
          or(isNull(t.kasaKimligi), eq(t.kasaKimligi, kasa)),
          numuneSeviyede(v) ? undefined : or(isNull(t.neden), ne(t.neden, "numune")),
          depoSeviyede(v) ? undefined : and(ne(t.tur, "transfer"), isNull(t.depoId), isNull(t.hedefDepoId)),
        ),
      )
      .orderBy(asc(t.id))
      .for("update");
    const sirali = adaylar
      .map((b) => ({ b, k: siraAnahtari(b) }))
      .filter((x) => !devam || siraKarsilastir(x.k, devam) > 0)
      .sort((x, y) => siraKarsilastir(x.k, y.k));
    const dp = s.magazaDepolari;
    const acik = (
      await tx
        // Bölüm sayımının kapsamı söylenmez: kasa `bolum`'u kategori sayımı diye yazar
        .select({ id: t.id, tur: t.tur, kapsam: sql<string | null>`case when ${t.sayimBolumleri} is null then ${t.kapsam} end`, yer: dp.ad, acildi: t.acildiAt })
        .from(t)
        .leftJoin(dp, eq(dp.id, t.depoId))
        .where(and(eq(t.branchId, subeId), or(and(eq(t.tur, "sayim"), eq(t.durum, "sayiliyor")), and(inArray(t.tur, ["mal_kabul", "cikis"]), eq(t.durum, "taslak")))))
        .orderBy(asc(t.id))
    ).map((r) => ({ id: r.id, tur: r.tur, ...(r.tur === "sayim" && r.kapsam ? { kapsam: r.kapsam } : {}), ...(r.yer ? { yer: r.yer } : {}), acildi: r.acildi.toISOString() }));
    const depolar = depoSeviyede(v)
      ? (
          await tx
            .select({ id: dp.id, ad: dp.ad, kod: dp.kod, arsivlendiAt: dp.arsivlendiAt })
            .from(dp)
            .where(eq(dp.branchId, subeId))
            .orderBy(asc(dp.id))
            .limit(LISTE_DEPO_EN_COK)
        ).map((r): KasaDeposu => ({ id: r.id, ad: r.ad, kod: r.kod ?? null, aktif: r.arsivlendiAt === null }))
      : null;
    let butce = LISTE_EN_COK_BAYT - ZARF_PAYI - Buffer.byteLength(JSON.stringify(acik), "utf8") - (depolar ? Buffer.byteLength(JSON.stringify(depolar), "utf8") : 0);
    const belgeler: Record<string, unknown>[] = [];
    const verilen: number[] = [];
    let son: SiraAnahtari | null = null;
    let sonraki: string | null = null;
    for (const { b, k } of sirali) {
      const c = await belgeCikti(tx, b, v);
      const boy = Buffer.byteLength(JSON.stringify(c), "utf8") + 1;
      if (son && boy > butce) {
        sonraki = imlecYaz(son);
        break;
      }
      butce -= boy;
      belgeler.push(c);
      verilen.push(b.id);
      son = k;
    }
    if (verilen.length) {
      const an = new Date();
      await tx.update(t).set({ cekildiAt: an }).where(inArray(t.id, verilen));
      await tx.update(t).set({ kasaKimligi: kasa }).where(and(inArray(t.id, verilen), isNull(t.kasaKimligi)));
    }
    return { isaret, depolar, belgeler, acik, devam: sonraki };
  });
  if (!devam) {
    try {
      await noteStokKimligi(db, subeId, kasa, "cekim", new Date());
    } catch (e) {
      console.error("[stok belgesi] kasanın stok kimliği yazılamadı:", gunlukHatasi(e));
    }
  }
  return liste;
}

// ---------------------------------------------------------------- Stok özeti

const KASA_ADI = "AsilPOS";

/**
 * Yolda beklemiş özet, ondan sonra "uygulandı" bildirimiyle işlenmiş bakiyeyi geri döndürmez (docs/MAGAZA-STOK.md › Eski bakiye
 * yenisini ezmez): aynı kasanın özetten yeni bildirdiği ürün ve depo çifti saklanan miktarında kalır, anı yeni özete taşınır.
 * Özetin anı panelin saatinden ileriyse geldiği an da saklanır
 */
async function yeniBildirimleriKoru(
  tx: Tx,
  subeId: string,
  eski: typeof s.magazaStokOzetleri.$inferSelect | null,
  g: Pick<OzetGovdesi, "kasa" | "anahtar" | "egitim" | "an">,
  bakiyeler: [number, number][],
  depoBakiyeleri: [number, number, number][] | null,
  simdi: Date,
): Promise<{ bakiyeler: [number, number][]; depoBakiyeleri: [number, number, number][] | null }> {
  const eskiAnlar = eski?.bakiyeler && eski.kasaKimligi === g.kasa ? await ozetAnlariniOku(tx, subeId, g.egitim, eski.anahtar) : null;
  const urun = ozettenYeniler(eskiAnlar?.urun ?? {}, g.an, simdi.getTime());
  const depo = depoBakiyeleri ? ozettenYeniler(eskiAnlar?.depo ?? {}, g.an, simdi.getTime()) : {};
  const ileri = g.an > simdi;
  const urunVar = Object.keys(urun).length > 0;
  const depoVar = Object.keys(depo).length > 0;
  if (urunVar || depoVar || ileri) await ozetAnlariniYaz(tx, subeId, g.egitim, { ozet: g.anahtar, urun, depo, ...(ileri ? { varis: simdi.getTime() } : {}) });
  const cift = (x: readonly [number, number, number]) => `${x[0]}:${x[1]}`;
  return {
    bakiyeler: urunVar ? [...bakiyeler.filter(([id]) => !(id in urun)), ...eski!.bakiyeler!.filter(([id]) => id in urun)].sort((a, b) => a[0] - b[0]) : bakiyeler,
    // Depoda sıfıra inen çift saklanan dağılımda yoktur: özettekiyle geri gelmez
    depoBakiyeleri: depoVar
      ? [...depoBakiyeleri!.filter((x) => !(cift(x) in depo)), ...(depoBakiyeleriOku(eski!.depoBakiyeleri) ?? []).filter((x) => cift(x) in depo)].sort((a, b) => a[0] - b[0] || a[1] - b[1])
      : depoBakiyeleri,
  };
}

/**
 * Kasanın stok özeti (sözleşme › Bildirimler `ozet`): şube başına son gerçek ve son deneme özeti. Kafe şubesinde özet tablosu
 * okunmadan `perakende_degil`; sonra aynı tekrar anahtarı her öbür denetimden önce `tekrar` (şube başına kilitle: eşzamanlı
 * yeniden deneme de). Bakiyelere yalnız şubenin kataloğundaki ürünler girer. Anı saklanandan yeni değilse yok sayılır (`tekrar`); `egitim: true` özet gerçek özetin yerine
 * geçmez; `deneme_bitti` ve her `egitim: false` özet deneme özetinin bakiyelerini siler. Depo dağılımı (seviye 3, `depoBakiyeleri`)
 * tam listedir: yalnız şubenin deposu ve ürünü, sıfırsız; alan yokken (seviye 2 özetinde de) "bilinmiyor" (NULL); deneme özeti
 * silinirken dağılımı da silinir. Tek işlem, işlem geçmişine "AsilPOS" adıyla (bakiyeler değil, sayısı)
 */
export async function kasaOzetiYaz(
  subeId: string,
  g: Pick<OzetGovdesi, "kasa" | "anahtar" | "egitim" | "an" | "neden" | "gun" | "bakiyeler" | "depoBakiyeleri" | "disarida">,
  db: DB = getDb(),
): Promise<{ tekrar: boolean }> {
  return db.transaction(async (tx) => {
    const [sube] = await tx
      .select({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, businessType: s.branches.businessType, features: s.branches.features })
      .from(s.branches)
      .where(eq(s.branches.id, subeId))
      .for("share");
    // Kafe şubesinde özet tablosuna hiç gidilmez (sözleşme › Yokken)
    if (!sube || isTuruOf(sube.businessType) !== "perakende") throw new KasaBelgeHatasi("perakende_degil");
    // Şube başına özet kilidi: ilk özette kilitlenecek satır yoktur; aynı anahtarla eşzamanlı yeniden deneme bunu bekler ve
    // birincinin yazdığını görüp `tekrar` alır (ikinci kayıt, ikinci işlem geçmişi satırı yok)
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`magaza_stok_ozeti:${subeId}`}))`);
    const o = s.magazaStokOzetleri;
    const satirlar = await tx.select().from(o).where(eq(o.branchId, subeId)).for("update");
    if (satirlar.some((r) => r.anahtar === g.anahtar)) return { tekrar: true };
    if (!stokSubesi(sube)) throw new KasaBelgeHatasi("perakende_degil");
    const gercek = satirlar.find((r) => !r.egitim) ?? null;
    const deneme = satirlar.find((r) => r.egitim) ?? null;
    const simdi = new Date();
    const yaz = async (egitim: boolean, deger: { an: Date; neden: string; gun: string | null; bakiyeler: [number, number][] | null; depoBakiyeleri: [number, number, number][] | null; disarida: number }) => {
      const satir = { ...deger, kasaKimligi: g.kasa, anahtar: g.anahtar, updatedAt: simdi };
      await tx
        .insert(o)
        .values({ branchId: subeId, egitim, ...satir })
        .onConflictDoUpdate({ target: [o.branchId, o.egitim], set: satir });
    };
    const gecmis = async (action: string, detail: string) =>
      void (await tx.insert(s.activityLog).values({ userName: KASA_ADI, userId: null, action, detail: detail.slice(0, 500), via: currentVia(), branchId: subeId }));
    if (g.neden === "deneme_bitti") {
      const an = deneme && deneme.an > g.an ? deneme.an : g.an;
      await yaz(true, { an, neden: "deneme_bitti", gun: null, bakiyeler: null, depoBakiyeleri: null, disarida: 0 });
      // Özetin tek satırını sonraki deneme özeti ezer, şubenin öteki kasası da yazar; bitiş kimlik başına ayrıca durur
      await noteStokKimligi(tx, subeId, g.kasa, "bitti", deneme?.kasaKimligi === g.kasa ? an : g.an);
      await gecmis("Kasa denemeyi bitirdi", "Deneme kipinin stok özeti silindi");
      return { tekrar: false };
    }
    const hedef = g.egitim ? deneme : gercek;
    if (hedef && hedef.an.getTime() >= g.an.getTime()) return { tekrar: true };
    // Yalnız şubenin kataloğundaki ürünler (başka şubenin ya da var olmayan kimlik atılır)
    const subeninki = await subeninUrunleri(tx, subeId, g.bakiyeler.map(([id]) => id));
    const bakiyeler = [...new Map(g.bakiyeler.filter(([id]) => subeninki.has(id)).map(([id, q]) => [id, q] as const))].sort((a, b) => a[0] - b[0]);
    // Depo dağılımı: alan yokken bilinmiyor (NULL); varsa tam liste (öncekinin yerine geçer)
    const depoBakiyeleri = g.depoBakiyeleri ? (await subeninDepoBakiyeleri(tx, subeId, g.depoBakiyeleri)).filter(([, , q]) => q !== 0) : null;
    const korunan = await yeniBildirimleriKoru(tx, subeId, hedef, g, bakiyeler, depoBakiyeleri, simdi);
    await yaz(g.egitim, { an: g.an, neden: g.neden, gun: g.gun ?? null, bakiyeler: korunan.bakiyeler, depoBakiyeleri: korunan.depoBakiyeleri, disarida: g.disarida ?? 0 });
    // Azalan ürün haberi yalnız yeni az kalanda yenilenir (docs/MAGAZA-STOK.md › Az kalan haberi), saklanan bakiyelerle; deneme
    // özeti haber olmaz
    if (!g.egitim) await magazaAzHaberiIsle(tx, subeId, gercek?.bakiyeler, korunan.bakiyeler);
    if (!g.egitim && deneme?.bakiyeler) {
      // Kimlik, özeti silen kasanınki olur (`deneme_bitti` satırındaki gibi): biten, gerçek özeti gönderen kasanın denemesidir
      await tx.update(o).set({ bakiyeler: null, depoBakiyeleri: null, kasaKimligi: g.kasa, updatedAt: simdi }).where(and(eq(o.branchId, subeId), eq(o.egitim, true)));
    }
    const ne = g.neden === "gun_sonu" ? `gün sonu${g.gun ? ` ${g.gun}` : ""}` : "belge uygulaması";
    await gecmis(g.egitim ? "Kasa deneme stok özetini gönderdi" : "Kasa stok özetini gönderdi", `${ne}: ${bakiyeler.length} ürün${g.disarida ? `, ${g.disarida} ürün perakende kimliksiz` : ""}${!g.egitim && deneme?.bakiyeler ? "; deneme özeti silindi" : ""}`);
    return { tekrar: false };
  });
}

/** Şubenin stok özeti (KP-24'ün ekranı okuyacak): gerçek ve (silinmediyse) deneme; okunamazsa hata */
export async function stokOzeti(subeId: string, db: DB = getDb()): Promise<{ gercek: typeof s.magazaStokOzetleri.$inferSelect | null; deneme: typeof s.magazaStokOzetleri.$inferSelect | null }> {
  const rows = await db.select().from(s.magazaStokOzetleri).where(eq(s.magazaStokOzetleri.branchId, subeId));
  return { gercek: rows.find((r) => !r.egitim) ?? null, deneme: rows.find((r) => r.egitim && r.bakiyeler !== null) ?? null };
}
