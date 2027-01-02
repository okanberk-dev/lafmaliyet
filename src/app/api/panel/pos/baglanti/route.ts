import { after, connection, type NextRequest } from "next/server";

import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/lib/karaoke/signature";
import { baglantiRaporu, dagitilanBaglantilar } from "@/lib/asilpos/baglanti-dagitim";
import { kasaProfili } from "@/lib/asilpos/profil";
import { kendiUzaktanAnahtari } from "@/lib/asilpos/uzaktan-anahtari";
import { baglantiOzellikler } from "@/lib/asilpos/baglanti-ozellikler";
import { kbuildCoz, ksurumCoz } from "@/lib/asilpos/kasa-surum";
import { pdurumCoz, pdurumYaz, psurumCoz } from "@/lib/asilpos/paket-servis";
import { stokSeviyesiCoz } from "@/lib/perakende/stok-kasa";
import { checkAsilposRequest } from "@/lib/asilpos/request";
import { siteBagli } from "@/lib/branch-features";
import { noteBaglantiRaporu } from "@/server/asilpos/anahtar-uyumu";
import { posRequestCaller, type PosCaller } from "@/server/asilpos/ingest";
import { baglantiMenu } from "@/server/asilpos/menu";
import { baglantiModpos } from "@/server/asilpos/modpos-isaret";
import { noteKasaSurum } from "@/server/asilpos/kasa-surum";
import { baglantiKisiDilleri } from "@/server/asilpos/kisi-dilleri";
import { kasaKimligi } from "@/server/asilpos/kimlik";
import { notePaketServisRaporu, paketServisDagitimi, paketServisRaporuVar } from "@/server/asilpos/paket-servis";
import { getBranch } from "@/server/branches";
import { getDb } from "@/server/db";
import { baglantiSinifi } from "@/server/db/kapali";
import { tasiniyorYaniti } from "@/server/db/tasiniyor";
import { claimAsistanGuncelleme, asistanGuncellemesiniTetikle } from "@/server/jobs/asistan-guncelleme";
import { claimGunlukTelafi, gunlukTelafi } from "@/server/jobs/telafi";
import { kesintiHaberi } from "@/server/notify/kesinti-haberi";
import { baglantiStok, noteKasaStok, stokSubesi } from "@/server/perakende/stok-kasa";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Kasaların bağlantı bilgileri (docs/ASILPOS.md › Şube kurulumu › Anahtar değişimi): AsilPOS Uzaktan ve site adresi ile
 * anahtarı, panelin ortamından (`ASILPOS_CLOUD_URL` + `ASILPOS_CLOUD_SECRET`, `ASILPOS_SITE_URL` + `ASILPOS_SITE_SECRET`).
 * Kasa 10 dakikada bir sorar; değer değiştiyse saklar ve gün kapanınca ayarlar dosyasına yazar. Yanıt
 * `{ ok: true, surum, baglanti }`. Yalnız AsilPOS'un imzasıyla (ASILPOS_SYNC_SECRET; sorgu imzaya girer): anahtar yoksa
 * 503, imza tutmazsa 401. Günlüğe anahtarın şubesi (çok şube: kasa imzasının tuttuğu anahtardan), sorgudaki `sube` ve
 * `uygulanan` (kasanın yazdığı sürüm) düşer: anahtar değişiminden önce kasanın yenisini aldığı buradan görülür. Site
 * adresi ve anahtarı yalnız site bağı olan şubeye (`site` özelliği, yalnız göçle; Tuzla ve Marina): öbür şubenin yanıtında
 * yalnız Uzaktan çifti ve onun özeti var. Mağaza ve yurt dışı şubesi Uzaktan'a kendi
 * anahtarıyla bağlanır (`ASILPOS_CLOUD_SECRET_<ŞUBE>` → `ASILPOS_CLOUD_SUBE_SECRET`), o yoksa `surum` "" ve `baglanti` boş
 * (src/lib/asilpos/uzaktan-anahtari.ts). Bu kasa ortak değerlerin uyum raporuna girmez. Yanıttan sonra (`after`) kasanın uyguladığı ve güncel sürüm şubenin satırına
 * yazılır (güncel: anahtar sınamasının sürümü, Uzaktan ve site birlikte; site bağı olmayan kasa kendi özetini uyguladıysa
 * güncel değerleri uygulamış sayılır); bu değerler
 * son bir saatte sınanmadıysa (kasanın raporu değişmese de) Uzaktan ve site panelin anahtarıyla sınanır
 * (src/server/asilpos/anahtar-uyumu.ts noteBaglantiRaporu): reddeden uç Ayarlar › AsilPOS'ta ve zilde uyarı olur.
 *
 * Paket servis bağlantıları (docs/ASILPOS.md › Paket servis bağlantıları): şubenin panelde kayıtlı Trendyol ve
 * Yemeksepeti değerleri `platform: { sube, surum, anahtarlar, otomatik }` olarak eklenir; yalnız imzadaki kasa anahtarının
 * şubesinin (sorgudaki `sube` değil). `otomatik` şubenin "Anahtar gelince platformu kendiliğinden aç" işaretidir (varsayılan
 * açık; özete girmez). Şubede hiç değer yoksa `platform` gitmez (kasa AsilPOS Uzaktan'dan çekmeyi sürdürür). Eski kasa
 * bilinmeyen alanı okumaz. Kasanın raporu sorguda gelir: `psurum` (uyguladığı `platform.surum`) ve `pdurum`
 * (`<platform>:<mod>:<sonuc>` öğeleri; yalnız sabit kodlar). Katı desenle çözülür (src/lib/asilpos/paket-servis.ts), bozuk
 * ya da bilinmeyen öğe yok sayılır, istek yine 200 döner; rapor yanıttan sonra (`after`) şubenin satırına yazılır. Eski
 * kasa bu alanları göndermez (rapor yazılmaz). Değerler ve özetleri günlüğe yazılmaz: yalnız "güncel / eski" ve sabit kodlar
 *
 * Menü (docs/ASILPOS.md › Kasanın menü ucu): yanıta `menu: { isaret, kaynak }` eklenir; yalnız imzadaki kasa anahtarının
 * şubesinin menü işareti ve kipi (`site` varsayılan). Kasa menünün ya da kipin değiştiğini en geç bu sorudan öğrenir ve
 * menüyü ayrı uçtan çeker (`GET /api/panel/pos/menu`). Yalnız eklemedir: bağlantı özetine (`surum`) ve `platform`'a girmez,
 * eski kasa bilinmeyen alanı okumaz. Okunamazsa alan gitmez (kasa kipini değiştirmez), yanıtın gerisi aynen döner
 *
 * Şube özellikleri (docs/ASILPOS.md › Şube özellikleri; Ş-E6): yanıta `ozellikler: { garson }` eklenir; imzadaki kasa anahtarının
 * şubesinin (sorgudaki `sube` değil) `garson` özelliği. `garson: false` iken kasa masa çağrısı zilini, şeridini, masa rozetini
 * ve Uzaktan özetindeki çağrıları gizler. Yalnız eklemedir: özete (`surum`), `baglanti`ya ve günlük satırına girmez, yeni sorgu
 * yok (yukarıda okunan şube kullanılır); şube bulunamazsa alan gitmez, alan hiç gelmezse (eski panel) kasa bugünkü gibi davranır
 *
 * ModPOS dönemi (docs/ASILPOS.md › ModPOS dönemi › Kasanın son çekimi: işaret ve günlük): yanıta `modpos: { isaret }`
 * eklenir; yalnız imzadaki kasa anahtarının şubesinin ve yalnız geçiş günü olan şubede. İşaret dönemin içeriği değişince
 * (yeni içe aktarma, Geri al, penceredeki kasa raporu ya da föy, dönemin listesi) değişir; kasa son çektiğinden farklıysa
 * ModPOS dönemini çeker. Yalnız eklemedir: özete (`surum`) girmez; okunamazsa alan gitmez, yanıtın gerisi aynen döner
 *
 * Kimlik (docs/ASILPOS.md › Kimlik; TUT-1 PR-4): yanıta `kimlik: { isletme, adres, telefon, fisUst, fisAlt }` eklenir; imzadaki
 * kasa anahtarının şubesinin Şube ayarları › İşletme adı ve fiş kaydından, yalnız dolu alanlar (AsilPOS 0.14.0 bunları yerel
 * ayarının üstüne bindirir). Hiçbiri dolu değilse alan gitmez (kasa kendi ayarını kullanır). Yalnız eklemedir: özete
 * (`surum`), `baglanti`ya ve günlük satırına girmez; eski kasa bilinmeyen alanı okumaz
 *
 * Şube profili (KP-3; kasa deposu docs/03-ENTEGRASYON.md §4i): `profil: { v, ulke, isTuru, sektor?, paraBirimi, yerel,
 * kesir, dil, vergi?, ozellikler }` şube varsayılan profilin (TR, TRY, kafe, tr) dışındaysa ya da profili bir kez
 * değişip varsayılana döndüyse (açık varsayılan değerlerle) eklenir (src/lib/asilpos/profil.ts): Tuzla'nın ve Marina'nın
 * yanıtı bayt bayt aynı. Yukarıda okunan şubeden, yeni sorgu yok;
 * özete ve günlük satırına girmez
 *
 * Mağaza stoğu (KP-46b; sözleşme docs/MAGAZA-STOK-SOZLESME.md › Bağlantı sorusu): `stok: { isaret, v }` yalnız şube perakende ve
 * `stok` özelliği açıkken eklenir (yukarıda okunan şubeden karar verilir; işaret şubenin belgelerindeki en büyük sürüm, tek
 * sorgu). Kafe şubesinde (Tuzla, Marina) mağaza stok tablosu OKUNMAZ, yanıt bayt bayt aynı (tests/stok-kasa-sabit-db.test.ts);
 * okunamazsa alan gitmez. Sorgudaki `stok` (kasanın seviyesi; eski kasa göndermez) yanıttan sonra (`after`) yalnız o şubede
 * yazılır: panel "Kasanın sürümü stok belgesini desteklemiyor" der. Özete ve günlük satırına girmez
 *
 * Kişi dilleri (docs/ASILPOS.md › Personel bağlantısı › Kişi dilleri): `kisiDilleri: { "s:<staff.id>": "tr" | "en" }` yalnız
 * imzadaki anahtarın şubesinde panel hesabında dil seçmiş personel varken ya da kasa sorguda `kdil` ile elinde dil tuttuğunu
 * bildirirken (o zaman boş `{}` da olabilir) eklenir. Kimse dil seçmediyse alan yok: yanıt bayt bayt aynı. Ad gitmez; özete ve
 * günlük satırına girmez, okunamazsa alan gitmez (kasa elindekini korur)
 */
export async function GET(request: NextRequest) {
  await connection();
  const url = new URL(request.url);
  let caller: PosCaller;
  try {
    caller = await posRequestCaller(request);
  } catch (e) {
    // Veritabanı okunamadı (nedenini posRequestCaller günlüğe yazdı): "anahtar yok" denmez, kasa elindekiyle sürer
    // Kasa 10 dakikada bir sorar: veritabanı kapalıysa sahibe haber buradan başlar (günde en çok bir e-posta; docs/BILDIRIMLER.md)
    if (baglantiSinifi(e) !== null) after(() => kesintiHaberi());
    return tasiniyorYaniti(e) ?? Response.json({ error: "server_error" }, { status: 500, headers: NO_STORE });
  }
  const check = checkAsilposRequest({
    secret: caller.secret,
    method: "GET",
    url,
    body: "",
    timestamp: request.headers.get(TIMESTAMP_HEADER),
    signature: request.headers.get(SIGNATURE_HEADER),
    maxBytes: 0,
  });
  // yönetici-kapsamı: muaf makine ucu, imzasız istek
  if (!check.ok || caller.branchId === null) return Response.json({ error: check.ok ? "unauthorized" : check.error }, { status: check.ok ? 401 : check.status, headers: NO_STORE });
  const branchId = caller.branchId;
  const db = getDb();
  const branch = await getBranch(db, branchId);
  const site = branch !== null && siteBagli(branch);
  // Uzaktan'ın hangi anahtarı: şube kütükten (ülkesi ve iş türüyle); kütükte yoksa Uzaktan çifti gitmez
  const uzaktanSubesi = branch && { id: branch.id, country: branch.country, businessType: branch.businessType };
  const ortakAnahtarli = uzaktanSubesi !== null && !kendiUzaktanAnahtari(uzaktanSubesi);
  const out = dagitilanBaglantilar(process.env, { site, sube: uzaktanSubesi });
  const sube = (url.searchParams.get("sube") ?? "?").slice(0, 24);
  const uygulanan = (url.searchParams.get("uygulanan") ?? "").slice(0, 16);
  const dagitim = await paketServisDagitimi(db, branchId);
  // Kasanın paket servis raporu: yalnız sabit kodlar; günlüğe özet değil, güncel mi eski mi yazılır
  const kasaRaporu = { psurum: psurumCoz(url.searchParams.get("psurum")), durum: pdurumCoz(url.searchParams.get("pdurum")) };
  const psurum = kasaRaporu.psurum === null ? "-" : kasaRaporu.psurum === dagitim?.surum ? "guncel" : "eski";
  // Kasanın kendi sürümü (TUT-1 PR-6; yalnız ekleme: eski kasa göndermez): geride kalan kasa zilde uyarılır
  const ksurum = ksurumCoz(url.searchParams.get("ksurum"));
  const kbuild = kbuildCoz(url.searchParams.get("kbuild"));
  // Günlükte yalnız kasa gönderdiyse (eski kasanın satırı bayt bayt aynı); sürüm gizli değil
  const ksurumLog = ksurum ? ` ksurum=${ksurum}` : "";
  console.info(
    `[asilpos baglanti] anahtar=${branchId} sube=${sube} site=${site ? "1" : "0"} uygulanan=${uygulanan || "-"} guncel=${out.surum || "-"} psurum=${psurum} pdurum=${pdurumYaz(kasaRaporu.durum) || "-"}${ksurumLog}`,
  );
  const rapor = baglantiRaporu({ uygulanan, sube: out.surum, guncel: site ? out.surum : dagitilanBaglantilar(process.env).surum });
  // Kendi anahtarını alan (ya da bekleyen) kasa kafelerin ortak değerlerini uygulamaz: uyum raporunda "bekliyor" görünmesin
  if (rapor.guncel && ortakAnahtarli) after(() => noteBaglantiRaporu(db, branchId, rapor));
  if (paketServisRaporuVar(kasaRaporu)) after(() => notePaketServisRaporu(db, branchId, kasaRaporu));
  if (ksurum) after(() => noteKasaSurum(db, branchId, ksurum, kbuild));
  // Bugünkü sabah işi veritabanı kapalıyken çalışamadıysa yeniden çağrılır (docs/BILDIRIMLER.md › Sabah işi yarım kaldıysa):
  // panel açık olmasa da kasanın bu sorusu 10 dakikada bir gelir; yanıtı değiştirmez, bekletmez
  if (claimGunlukTelafi()) after(() => gunlukTelafi());
  // Panelin yeni sürümünden sonra sesli asistan kendiliğinden güncellenir (docs/ASISTAN-SES.md › Kendiliğinden güncelleme)
  if (claimAsistanGuncelleme()) after(() => asistanGuncellemesiniTetikle());
  // Menü işareti ve kip: yardımcı alan; okunamazsa null (alan gitmez, kasa kipini değiştirmez), bağlantı yanıtı yine döner
  const menu = await baglantiMenu(db, branchId);
  // ModPOS dönemi işareti: yardımcı alan; geçiş günü yoksa ya da okunamazsa null (alan gitmez)
  const modpos = await baglantiModpos(db, branchId);
  // Şube özellikleri: yukarıda okunan şubeden (yeni sorgu yok); şube yoksa null (alan gitmez)
  const ozellikler = baglantiOzellikler(branch);
  // Kasanın fişindeki ad, adres, telefon ve fiş yazıları: şube ayarından, yalnız dolu alanlar; boş ya da okunamazsa null (alan gitmez)
  const kimlik = branch === null ? null : await kasaKimligi(db, branchId);
  // Şube profili (KP-3; src/lib/asilpos/profil.ts): yukarıda okunan şubeden; varsayılan profilde ve damgasızsa (Tuzla, Marina) null, alan gitmez
  const profil = kasaProfili(branch);
  // Mağaza stoğu (KP-46b): yalnız perakende ve stoğu açık şubede (şubenin satırından karar; kafe şubesinde sorgu yok), okunamazsa null
  const stok = await baglantiStok(db, branch);
  if (stokSubesi(branch)) after(() => noteKasaStok(db, branchId, stokSeviyesiCoz(url.searchParams.get("stok"))));
  // Personelin panel hesabındaki dili: yalnız anahtarın şubesi; kimse seçmediyse null (alan gitmez)
  const kisiler = branch === null ? null : await baglantiKisiDilleri(branchId, url.searchParams.get("kdil"), db);
  return Response.json({ ok: true, ...out, ...(dagitim ? { platform: dagitim } : {}), ...(menu ? { menu } : {}), ...(modpos ? { modpos } : {}), ...(ozellikler ? { ozellikler } : {}), ...(kimlik ? { kimlik } : {}), ...(profil ? { profil } : {}), ...(stok ? { stok } : {}), ...(kisiler ? { kisiDilleri: kisiler } : {}) }, { headers: NO_STORE });
}
