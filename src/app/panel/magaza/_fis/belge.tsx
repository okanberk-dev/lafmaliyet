import "server-only";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { DenemeUyarisi, GercekOlduNotu } from "@/components/magaza/deneme-uyarisi";
import { DuzeltilenBarkodlar } from "@/components/magaza/duzeltilen-barkodlar";
import { EtiketDugmesi } from "@/components/magaza/etiket-penceresi";
import { FisEylemleri } from "@/components/magaza/fis-eylemleri";
import { KasaSuresi } from "@/components/magaza/kasa-suresi";
import { KasayiBekle } from "@/components/magaza/kasayi-bekle";
import { RafNotlariniTasi } from "@/components/magaza/raf-notu-listesi";
import { KasadaYokKarti } from "@/components/magaza/kasada-yok";
import { Uyari } from "@/components/magaza/sayim-bitir";
import { SayimEkrani } from "@/components/magaza/sayim-ekrani";
import { TelefondakiKuyruklar } from "@/components/magaza/telefondaki-kuyruklar";
import { UrunEkleBaglantisi } from "@/components/magaza/urun-ekle-baglantisi";
import { YazilmayanOkutmalar } from "@/components/magaza/yazilmayan-okutmalar";
import { Zaman } from "@/components/magaza/zaman";
import { PageHeader } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { hasFeature } from "@/lib/branch-features";
import type { DenemeNotu } from "@/lib/perakende/deneme-uyarisi";
import { yeniBolumAlirMi } from "@/lib/perakende/depo-bolumu";
import { fisDurumu, fisEylemleriOf, fisUygulandi, tamamlayamaz, type FisDurumu, type FisTuru } from "@/lib/perakende/mal-kabul";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import { fisYolu } from "@/lib/perakende/magaza-ekranlari";
import { yerAnahtari } from "@/lib/perakende/sayim-acma";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import { numuneSeviyede } from "@/lib/perakende/stok-kasa";
import { can } from "@/lib/roles";
import type { SubeDili } from "@/lib/sube-tipi";
import { duzeltmeleriOku } from "@/server/perakende/barkod-duzeltme";
import { denemeNotuOku } from "@/server/perakende/deneme-uyarisi";
import { tasinacakRafNotuSayisi } from "@/server/perakende/raf-notlari";
import { ayniBelgeNoluMalKabuller, beklenenGorur, belgeGetir, belgeninBolumleri, fisBasligi, kasaStokDestegi, yazilmayanOkutmalar, type BelgeBasligi, type BelgeDetayi } from "@/server/perakende/stok-belgesi";
import { bolumNumaralari } from "@/server/perakende/yer-bolumleri";
import { UserError } from "@/server/user-error";

import { depoKapisi, MagazaKapali, magazaKapisi, stokKisisiOf } from "../sayim/kapi";
import { DURUM_TONU, fisAltSatiri } from "./ortak";

/** Belgenin ekranında en çok bu kadar ürün satırı çizilir (kalanın sayısı yazılır; uygulanmayanlar ayrıca hepsi) */
const SATIR_EN_COK = 300;

/**
 * Mal kabul ya da stok çıkışı belgesi (KP-49). Taslakken sayımın okutma ekranı (okutma kutusu, son okutmalar, satırlar, elle
 * adet, son okutmayı geri alma, bekleyen kuyruk) ve Tamamla (mal kabulde sayan, çıkışta yalnız yetkili); bilinmeyen barkod ve
 * arşivdeki ürün Tamamla'yı neden durdurduğuyla işaretli. Sonra durum kartı (kasaya gidiyor ve kasanın bekleme nedeni,
 * uygulandı ve uygulanmayan satırlar, iptal, geri çekildi), okutulan ürünler (ürün, nitelik, adet) ve yetkiliye eylemler.
 * Stok, beklenen ve kasa bakiyesi yok. Başka şubenin ya da başka türün belgesi "bulunamadı". Depo transferi aynı ekranla
 * (başlıkta "Kaynak → Hedef"; kaynak uyarısı Tamamla penceresinde yalnız yetkiliye) ve yalnız İç depolar açıkken; mal kabulün ve
 * çıkışın yeri depoysa adı rozette. Uygulanmış transferde yetkili, sayımda yazılmış raf notlarını malla birlikte taşıyabilir
 */
export function FisBelgeSayfasi({ tur, params }: { tur: FisTuru; params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <Icerik tur={tur} params={params} />
    </Suspense>
  );
}

async function Icerik({ tur, params }: { tur: FisTuru; params: Promise<{ id: string }> }) {
  const [kapi, { id }] = await Promise.all([magazaKapisi(), params]);
  const k = tur === "transfer" ? depoKapisi(kapi) : kapi;
  const fm = fisMetinleri(k.dil);
  const tm = fm.tur[tur];
  const yol = fisYolu(tur);
  if (!k.acik)
    return (
      <>
        <PageHeader title={tm.baslik} path={yol} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} tur={tur} />
      </>
    );
  const kisi = stokKisisiOf(k.me);
  let belge: Awaited<ReturnType<typeof fisBasligi>>;
  try {
    belge = await fisBasligi(kisi, /^\d{1,10}$/.test(id) ? Number(id) : 0, k.sube.id, tur);
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    return (
      <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
        <div lang={k.dil}>
          <Geri href={yol} metin={tm.baslik} />
          <EmptyState title={tm.belgeYok} />
        </div>
      </DilKoku>
    );
  }
  const yetkili = beklenenGorur(k.me.role);
  const d = fisDurumu(tur, belge.durum, { yetkili, urun: belge.netUrun, egitim: belge.egitim });
  const ayni =
    tur === "mal_kabul" && belge.kaynakNo && belge.durum !== "iptal" && belge.durum !== "geri_cekildi" ? await ayniBelgeNoluMalKabuller(kisi, k.sube.id, belge.kaynakNo, undefined, belge.id) : [];
  const baslik = (
    <>
      <Geri href={yol} metin={tm.baslik} />
      <PageHeader
        title={tm.belgeAdi(belge.id)}
        path={yol}
        role={k.me.role}
        dil={k.dil}
        description={<span className="[overflow-wrap:anywhere]">{fisAltSatiri(belge, tur, k.dil)}</span>}
        meta={
          <span data-fis-durumu={d}>
            {fm.durum[d]} · {fm.acildi} <Zaman iso={belge.acildi} yerel={k.yerel} />
            {tur !== "transfer" && belge.depo ? (
              <>
                {" "}
                <span data-belge-yeri={belge.depo.id}>
                  <Badge tone="gray">{belge.depo.ad}</Badge>
                </span>
              </>
            ) : null}
          </span>
        }
      />
    </>
  );
  const ust = (
    <>
      {belge.not ? (
        <p className="text-sm break-words text-ink" data-fis-notu="">
          {fm.notSatiri(belge.not)}
        </p>
      ) : null}
      {ayni.length ? (
        <Uyari ton="warn">
          <span className="block font-medium" data-ayni-belge-no="">
            {fm.ayniBelgeNo(belge.kaynakNo ?? "", ayni.map((a) => `#${a.id}`).join(", "))}
          </span>
          <span className="block">{fm.ayniBelgeNoAciklama}</span>
        </Uyari>
      ) : null}
    </>
  );

  if (belge.durum === "taslak") {
    // Bölüm yalnız depoda: Mağaza'daki belgede sorgu yok
    const bolumler = belge.depo || belge.hedefDepo ? await belgeninBolumleri(kisi, belge.id, k.sube.id, [tur]) : null;
    // Depoya mal kabulde sayımdaki bölüm seçici: bölümü olmayan depoda da hazır bölümler
    const numaralar = belge.depo && belge.okutmayaAcik && yeniBolumAlirMi({ tur, depoId: belge.depo.id }) ? (await bolumNumaralari(kisi, k.sube.id, [belge.depo.id]))[yerAnahtari(belge.depo.id)] : undefined;
    return (
      <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
        <div lang={k.dil} className="flex flex-col gap-3">
          <div>{baslik}</div>
          {ust}
          {d === "onay_bekliyor" ? <p className="text-sm text-ink-mute">{fm.onayBekliyorNotu}</p> : null}
          <SayimEkrani
            sube={k.sube.id}
            kisiId={k.me.id}
            dil={k.dil}
            okuyucu={k.okuyucu}
            yetkili={yetkili}
            urunEkle={can(k.me.role, "katalog.yonet")}
            tur={tur}
            tamamlayabilir={!tamamlayamaz(tur, k.me.role)}
            belge={{ id: belge.id, durum: belge.durum, surum: belge.surum, kapsam: "tam", kategoriler: [], acilis: false, okutmayaAcik: belge.okutmayaAcik }}
            {...(bolumler ? { bolumler } : {})}
            {...(belge.dosyaVar ? { dosyaVar: true } : {})}
            {...(numaralar ? { yer: { depoId: belge.depo!.id, numaralar } } : {})}
          />
        </div>
      </DilKoku>
    );
  }

  // Tamamlanmış, iptal ya da geri çekilmiş fiş: durum, okutulan ürünler, yetkiliye eylemler
  const [detay, kasa, denemeUyari, yazilmayan, rafNotu, duzeltmeler] = await Promise.all([
    belgeGetir(kisi, belge.id),
    belge.durum === "onaylandi" ? kasaStokDestegi(k.sube.id) : null,
    d === "uygulandi_egitim" ? denemeNotuOku(k.sube, belge.id) : null,
    yetkili ? yazilmayanOkutmalar(kisi, belge.id, k.sube.id) : null,
    yetkili && tur === "transfer" && belge.durum === "uygulandi" ? tasinacakRafNotuSayisi(kisi, belge.id) : null,
    duzeltmeleriOku(kisi, belge.id),
  ]);
  const eylemler = fisEylemleriOf(tur, belge.durum, k.me.role).filter((e) => e !== "tamamla");
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil} className="flex flex-col gap-4" data-fis-belgesi={tur} data-durum={belge.durum}>
        <div>{baslik}</div>
        <TelefondakiKuyruklar kisiId={k.me.id} sube={k.sube.id} dil={k.dil} bu={belge.id} />
        {belge.durum === "onaylandi" ? <KasayiBekle sube={k.sube.id} belge={belge.id} durum={belge.durum} surum={belge.surum} kasaAn={belge.kasaDurumu?.an ?? null} /> : null}
        <DurumKarti
          b={belge}
          tur={tur}
          d={d}
          dil={k.dil}
          yerel={k.yerel}
          yetkili={yetkili}
          kasa={kasa?.durum ?? "destekliyor"}
          numuneKasaEski={!!kasa && kasa.durum === "destekliyor" && belge.neden === "numune" && !numuneSeviyede(kasa.seviye)}
          denemeUyari={denemeUyari}
        />
        {ust}
        {tur === "mal_kabul" && belge.durum !== "iptal" && belge.durum !== "geri_cekildi" && detay.satirlar.length > 0 && can(k.me.role, "katalog.yonet") && hasFeature(k.sube, "etiket") ? (
          <div>
            <EtiketDugmesi subeId={k.sube.id} dil={k.dil} yerel={k.yerel} hedef={{ belge: belge.id }} />
          </div>
        ) : null}
        {rafNotu === null ? null : <RafNotlariniTasi belgeId={belge.id} n={rafNotu} dil={k.dil} />}
        {eylemler.length ? <FisEylemleri tur={tur} belgeId={belge.id} surum={belge.surum} durum={belge.durum} dil={k.dil} /> : null}
        {yazilmayan ? <YazilmayanOkutmalar cihazlar={yazilmayan} tur={tur} durum={belge.durum} dil={k.dil} yerel={k.yerel} /> : null}
        <Urunler detay={detay} dil={k.dil} uygulandi={belge.durum === "uygulandi"} iptal={belge.durum === "iptal"} urunEkle={belge.durum !== "iptal" && can(k.me.role, "katalog.yonet")} />
        <DuzeltilenBarkodlar duzeltmeler={duzeltmeler} dil={k.dil} />
      </div>
    </DilKoku>
  );
}

/**
 * `numuneKasaEski`: tamamlanmış numune çıkışı ve kasa numuneyi bilmiyor (S-14): liste ona vermez, kasa güncellenince alır.
 * `denemeUyari`: belge denemede uygulandı ve kasa hâlâ denemede ya da belgeyi devrediyor; yeniden girilmeyeceğini söyler
 */
function DurumKarti({ b, tur, d, dil, yerel, yetkili, kasa, numuneKasaEski, denemeUyari }: { b: BelgeBasligi; tur: FisTuru; d: FisDurumu; dil: SubeDili; yerel: string; yetkili: boolean; kasa: string; numuneKasaEski: boolean; denemeUyari: DenemeNotu | null }) {
  const fm = fisMetinleri(dil);
  const om = onayMetinleri(dil);
  const uygulandi = fisUygulandi(d);
  const an = uygulandi ? b.uygulandi : d === "kasaya_gidiyor" ? b.onaylandi : d === "iptal" ? b.iptal?.an : d === "geri_cekildi" ? b.geriCekme?.an : null;
  const neden = d === "iptal" ? b.iptal?.neden : d === "geri_cekildi" ? b.geriCekme?.neden : null;
  const bekleme = b.durum === "onaylandi" && b.kasaDurumu ? (om.kasaBekliyor[b.kasaDurumu.neden] ?? null) : null;
  const kasaStok = b.durum === "onaylandi" && kasa !== "destekliyor" ? (om.kasaStok as Record<string, string>)[kasa] : null;
  return (
    <section className="flex flex-col gap-2 rounded-card bg-surface p-4 ring-1 ring-line" aria-label={fm.durumBaslik} data-durum-karti="" role="status">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={DURUM_TONU[d]}>{fm.durum[d]}</Badge>
        <p className="text-base font-semibold text-ink" data-durum-metni="">
          {fm.durumMetni[d]}
        </p>
      </div>
      <p className="text-sm text-ink-mute">
        {an ? <Zaman iso={an} yerel={yerel} /> : null}
        {d !== "iptal" && d !== "geri_cekildi" && b.onaylayan ? ` · ${fm.tamamlayan(b.onaylayan)}` : null}
      </p>
      {neden ? <p className="text-sm break-words text-ink">{om.nedenSatiri(neden)}</p> : null}
      {b.kasadaYok ? (
        <KasadaYokKarti veri={b.kasadaYok} dil={dil} yer="belge" yetkili={yetkili} an={b.kasadaYok.an ? <Zaman iso={b.kasadaYok.an} yerel={yerel} /> : null} />
      ) : bekleme ? (
        <Uyari ton="warn">
          <span data-kasa-bekliyor="">{bekleme}</span>
        </Uyari>
      ) : null}
      {kasaStok ? <Uyari ton="warn">{kasaStok}</Uyari> : null}
      {d === "kasaya_gidiyor" && !bekleme && !kasaStok && !numuneKasaEski ? <KasaSuresi an={an} dil={dil} /> : null}
      {numuneKasaEski ? (
        <Uyari ton="warn">
          <span data-numune-kasa-eski="">{fm.numuneKasaEski}</span>
        </Uyari>
      ) : null}
      {d === "uygulandi_egitim" ? (
        denemeUyari ? (
          <DenemeUyarisi tur={denemeUyari} dil={dil} belge />
        ) : (
          <Uyari ton="warn">
            <span data-egitim-notu="">{fm.egitimNotu}</span>
          </Uyari>
        )
      ) : null}
      {b.gercekOldu ? (
        <p className="text-sm text-ink">
          <GercekOlduNotu iso={b.gercekOldu} yerel={yerel} dil={dil} />
        </p>
      ) : null}
      {uygulandi ? <p className="text-sm text-ink-mute">{tur === "transfer" ? fm.transferUygulandi : om.geriCekilemez}</p> : null}
    </section>
  );
}

/**
 * Okutulan ürünler (ürün, nitelik, adet); uygulandıysa kasanın uygulamadığı satırlar nedeniyle üstte. İptal edilen fişte
 * okutmalar salt okunur: bilinmeyen barkodun yanında ne yapılacağı ve ürün ekleme bağlantısı yok
 */
function Urunler({ detay, dil, uygulandi, iptal, urunEkle }: { detay: BelgeDetayi; dil: SubeDili; uygulandi: boolean; iptal: boolean; urunEkle: boolean }) {
  const fm = fisMetinleri(dil);
  const sayi = (n: number) => n.toLocaleString(dil === "en" ? "en-GB" : "tr-TR");
  const satirlar = detay.satirlar.filter((x) => x.sayilan !== 0).sort((a, b) => a.ad.localeCompare(b.ad, dil));
  const uygulanmayan = uygulandi ? satirlar.filter((x) => x.uygulanmadi) : [];
  const gorunen = satirlar.slice(0, SATIR_EN_COK);
  const neden = (x: string) => fm.uygulanmadi[x] ?? x;
  return (
    <>
      {uygulanmayan.length ? (
        <section className="flex flex-col gap-2" data-uygulanmayanlar="">
          <h2 className="text-base font-semibold text-ink">{fm.uygulanmayanlar}</h2>
          <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line">
            {uygulanmayan.map((x) => (
              <li key={x.urunId} className="flex items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-ink">{x.ad}</span>
                  <span className="block text-xs text-warn">{neden(x.uygulanmadi!)}</span>
                </span>
                <span className="shrink-0 font-semibold text-ink tabular-nums">{sayi(x.sayilan)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="flex flex-col gap-2" data-fis-urunleri="">
        <h2 className="text-base font-semibold text-ink">
          {fm.urunler} <span className="text-sm font-normal text-ink-mute">· {satirlar.length ? fm.urunAdet(satirlar.length, satirlar.reduce((t, x) => t + x.sayilan, 0)) : fm.okutmaYok}</span>
        </h2>
        {gorunen.length ? (
          <div className="overflow-hidden rounded-card bg-surface ring-1 ring-line">
            <table className="w-full table-fixed text-sm">
              <thead className="text-left text-xs text-ink-mute">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">
                    {fm.urun}
                  </th>
                  <th scope="col" className="w-20 px-4 py-2 text-right font-medium">
                    {fm.adet}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {gorunen.map((x) => (
                  <tr key={x.urunId} data-urun-satiri={x.urunId}>
                    <td className="px-4 py-2">
                      <span className="block truncate text-ink">{x.ad}</span>
                      {x.nitelik ? <span className="block truncate text-xs text-ink-mute">{x.nitelik}</span> : null}
                      {uygulandi && x.uygulanmadi ? <span className="block text-xs text-warn">{neden(x.uygulanmadi)}</span> : null}
                    </td>
                    <td className="px-4 py-2 text-right align-top font-semibold text-ink tabular-nums">{sayi(x.sayilan)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {satirlar.length > gorunen.length ? <p className="border-t border-line px-4 py-2 text-xs text-ink-mute">{fm.dahaFazla(satirlar.length - gorunen.length)}</p> : null}
          </div>
        ) : null}
      </section>
      {detay.bilinmeyenler.length ? (
        <section className="flex flex-col gap-2" data-bilinmeyenler="">
          <h2 className="text-base font-semibold text-ink">{fm.bilinmeyenler}</h2>
          {iptal ? null : <p className="text-sm text-ink-mute">{fm.bilinmeyenAciklama}</p>}
          <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface ring-1 ring-line">
            {detay.bilinmeyenler.map((x) => (
              <li key={x.barkod} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
                <span className="min-w-0 flex-1 truncate font-mono text-sm text-ink">{x.barkod}</span>
                <span className="shrink-0 font-semibold text-ink tabular-nums">{sayi(x.adet)}</span>
                {urunEkle ? <UrunEkleBaglantisi barkod={x.barkod} dil={dil} /> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Geri({ href, metin }: { href: string; metin: string }) {
  return (
    <Link href={href} className="-ml-2 mb-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-sm text-ink-mute hover:text-ink">
      <ChevronLeft size={16} aria-hidden="true" />
      {metin}
    </Link>
  );
}
