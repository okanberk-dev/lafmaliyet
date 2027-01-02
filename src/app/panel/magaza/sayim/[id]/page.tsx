import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { AcilisUyarisi } from "@/components/magaza/acilis-uyarisi";
import { BolumAdetleri } from "@/components/magaza/bolum-adetleri";
import { BolumOnayPaneli } from "@/components/magaza/bolum-onay-paneli";
import { DenemeUyarisi, GercekOlduNotu } from "@/components/magaza/deneme-uyarisi";
import { DuzeltilenBarkodlar } from "@/components/magaza/duzeltilen-barkodlar";
import { FarkListesi } from "@/components/magaza/fark-listesi";
import { KasaSuresi } from "@/components/magaza/kasa-suresi";
import { KasayiBekle } from "@/components/magaza/kasayi-bekle";
import { Uyari } from "@/components/magaza/sayim-bitir";
import { SayimEkrani } from "@/components/magaza/sayim-ekrani";
import { SayimEylemleri } from "@/components/magaza/sayim-eylemleri";
import { SayimOnayPaneli } from "@/components/magaza/sayim-onay-paneli";
import { SayimRafNotu } from "@/components/magaza/sayim-raf-notu";
import { TelefondakiKuyruklar } from "@/components/magaza/telefondaki-kuyruklar";
import { ToplamaBelgesi } from "@/components/magaza/toplama-belgesi";
import { UnutulanOkutmalar } from "@/components/magaza/unutulan-okutmalar";
import { YazilmayanOkutmalar } from "@/components/magaza/yazilmayan-okutmalar";
import { Zaman } from "@/components/magaza/zaman";
import { PageHeader } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { NUMARA_YOK } from "@/lib/perakende/bolum-numarasi";
import type { BolumAdedi } from "@/lib/perakende/bolum-sayimi";
import { bolumSayimiMetinleri } from "@/lib/perakende/bolum-sayimi-metin";
import type { DenemeNotu } from "@/lib/perakende/deneme-uyarisi";
import { MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { kasadaYokMetinleri } from "@/lib/perakende/kasada-yok-metin";
import { belgeYolu } from "@/lib/perakende/magaza-ekranlari";
import { fisMetinleri, sayimDurumSozu } from "@/lib/perakende/mal-kabul-metin";
import { yerAnahtari } from "@/lib/perakende/sayim-acma";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { aramaOku, FARK_SAYFA_BOYU, farkSuzgeciOku, sayfaOku } from "@/lib/perakende/sayim-onay";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import { sayimSilmeMetinleri } from "@/lib/perakende/sayim-silme-metin";
import { sayimToplaMetinleri } from "@/lib/perakende/sayim-topla-metin";
import { KASAYI_BEKLEYEN_DURUMLAR } from "@/lib/perakende/kasa-bekleme";
import { ACIK_SAYIM_DURUMLARI } from "@/lib/perakende/stok-belgesi";
import { can } from "@/lib/roles";
import { ulkeOf, type SubeDili } from "@/lib/sube-tipi";
import { acilisIsaretlenebilir, acilisUyarisi, beklenenGorur, belgeninBolumleri, farkListesi, sayimBasligi, sayimSonrasi, yazilmayanOkutmalar, type SayimBasligi, type SayimSonrasi } from "@/server/perakende/stok-belgesi";
import { duzeltmeleriOku } from "@/server/perakende/barkod-duzeltme";
import { bolumOnayiOku } from "@/server/perakende/bolum-sayimi";
import { denemeNotuOku, denemeUyarisiOku } from "@/server/perakende/deneme-uyarisi";
import { sayimYeri } from "@/server/perakende/ic-depo";
import { rafNotuOnerileri, sayimRafNotuVar } from "@/server/perakende/raf-notlari";
import { sayilmayanNotlari, unutulanOkutmalar } from "@/server/perakende/sayilmayan-satir";
import { bolumNumaralari } from "@/server/perakende/yer-bolumleri";
import { UserError } from "@/server/user-error";
import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { sayimSayfaBasligi } from "@/server/magaza-basligi";

import { MagazaKapali, magazaKapisi, stokKisisiOf } from "../kapi";

/** Sekme başlığı şubenin dilinde ("Count #7" / "Sayım #7") */
export async function generateMetadata({ params }: PageProps<"/panel/magaza/sayim/[id]">): Promise<Metadata> {
  const [{ id }, sube] = await Promise.all([params, selectedBranchRow().catch(() => null)]);
  return hazirBaslik(await sayimSayfaBasligi(sube, id));
}

/**
 * Sayım ekranı (KP-48a, KP-48b). Sayılırken: okutma kutusu, son okutmalar, ürün başına sayılan, elle adet, son okutmayı geri
 * alma, raf notu (altında son raflar düğme), ilerleme, bekleyen kuyruk ve Bitir. Bitince okutma kutusu kapanır, durum görünür: sayan "Sayım bitti,
 * yetkili onaylayacak" görür, sayılan dışında rakam görmez (kör sayım: sayfa ve RSC yükünde beklenen, fark ve stok yok).
 * Yeniden açılan sayımda yetkili, belge kapalıyken gelip yazılmayan okutmaları okutma ekranının üstünde de görür.
 * Yetkili (`stok.onay`) kasanın bekleme nedenini, fark listesini (süzgeç, arama, sayfa: adreste), onayı ve eylemleri görür.
 * Mağazada uygulanmış sayım yokken açılış sayımı olmayan sayımda yetkiliye uyarı ve "Açılış sayımına çevir" (sayılırken ve
 * onaya gelince); açılış sayımı olmayan mağazanın uygulanmış ilk tam sayımında yöneticiye "Açılış sayımı olarak işaretle". Açılış sayımı sürerken yetkiliye "Load counts from a file" (KP-48c; ekrana yalnız bir bayrak gider). Başka
 * şubenin belgesi "bulunamadı". Farkın para değeri (KP-24b) yalnız yöneticide: veri katmanı değeri yalnız ona koyar, şubenin para birimi
 * (`para`) yalnız değer varken bileşenlere verilir (müdürün sayfası ve RSC yükü değersiz haliyle aynı). Uygulanmış sayımda yetkili
 * yanlış yazılmış raf notunu toplu değiştirir. Bölüm sayımının onayı kendi panelinde (bolum-onay-paneli.tsx), fark listesi onaydan
 * sonra. Önceki sayımların toplamasında (toplama-belgesi.tsx) onay önizlemede verilmiştir. `?yeni=1`: açık sayım varken yenisi istendi, sayımın hangi adımda beklediği yazar
 */
export default function SayimPage({ params, searchParams }: PageProps<"/panel/magaza/sayim/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <Icerik params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const ilk = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Icerik({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [k, { id }, q] = await Promise.all([magazaKapisi(), params, searchParams]);
  const m = sayimMetinleri(k.dil);
  if (!k.acik)
    return (
      <>
        <PageHeader title={m.baslik} path={MAGAZA_SAYIM_YOLU} role={k.me.role} dil={k.dil} />
        <MagazaKapali dil={k.dil} neden={k.neden} />
      </>
    );
  const kisi = stokKisisiOf(k.me);
  let belge: SayimBasligi;
  try {
    belge = await sayimBasligi(kisi, /^\d{1,10}$/.test(id) ? Number(id) : 0, k.sube.id);
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    return (
      <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
        <div lang={k.dil}>
          <Geri href={MAGAZA_SAYIM_YOLU} metin={m.sayimlar} />
          <EmptyState title={m.belgeYok} />
        </div>
      </DilKoku>
    );
  }
  // Sayılan yer (iç depo; yoksa Mağaza ve rozet yok); açılış sayımı olmayan ilk sayımın uyarısı yalnız yetkilide
  const [yer, acilisUyar, isaret] = await Promise.all([
    sayimYeri(kisi, k.sube.id, belge.id),
    beklenenGorur(k.me.role) ? acilisUyarisi(kisi, belge.id, k.sube.id) : null,
    belge.durum === "uygulandi" && acilisIsaretlenebilir(kisi, belge.id, k.sube.id),
  ]);
  const uyari = isaret ? (
    <AcilisUyarisi belgeId={belge.id} surum={belge.surum} dil={k.dil} cevrilebilir isaret />
  ) : acilisUyar ? <AcilisUyarisi belgeId={belge.id} surum={belge.surum} dil={k.dil} cevrilebilir={acilisUyar.cevrilebilir} /> : null;
  const sm = bolumSayimiMetinleri(k.dil);
  const alt = [belge.toplanan ? sayimToplaMetinleri(k.dil).belge.tur : belge.bolumSayimi ? sm.adli(belge.bolumSayimi.bolumler.map((b) => b.ad).join(", ")) : belge.kapsam === "bolum" ? `${m.bolum}: ${belge.kategoriler.join(", ")}` : m.tam, belge.acilis ? m.acilis : null, belge.acan ? m.acan(belge.acan) : null].filter(Boolean).join(" · ");
  const acikDurum = ilk(q.yeni) === "1" ? ACIK_SAYIM_DURUMLARI.find((d) => d === belge.durum) : undefined;
  const acikVar = acikDurum ? (
    <div className="mb-4" data-acik-sayim={acikDurum}>
      <Uyari ton="warn">{`${sm.acikVar[acikDurum](sm.buSayim)}. ${acikDurum === "sayiliyor" ? sm.birlikte : sm.bolumAcarken}`}</Uyari>
    </div>
  ) : null;
  const baslikOf = (egitim: boolean | null | undefined) => (
    <>
      <Geri href={MAGAZA_SAYIM_YOLU} metin={m.sayimlar} />
      <PageHeader
        title={m.belgeAdi(belge.id)}
        path={MAGAZA_SAYIM_YOLU}
        role={k.me.role}
        dil={k.dil}
        description={alt}
        meta={
          <>
            {sayimDurumSozu(k.dil, belge.durum, { yetkili: beklenenGorur(k.me.role), egitim }).metin} · {m.acildi} <Zaman iso={belge.acildi} yerel={k.yerel} />
            {yer ? (
              <>
                {" "}
                <span data-belge-yeri={yer.id}>
                  <Badge tone="gray">{yer.ad}</Badge>
                </span>
              </>
            ) : null}
          </>
        }
      />
    </>
  );
  if (belge.durum === "sayiliyor" || belge.durum === "taslak") {
    const depoId = yer?.id ?? null;
    const [bolumler, yazilmayan, numaralar] = await Promise.all([
      belgeninBolumleri(kisi, belge.id, k.sube.id, ["sayim"]),
      beklenenGorur(k.me.role) ? yazilmayanOkutmalar(kisi, belge.id, k.sube.id) : null,
      bolumNumaralari(kisi, k.sube.id, depoId === null ? [] : [depoId]),
    ]);
    // Raf düğmeleri yalnız kolaylık: okunamazsa ekran düğmesiz açılır
    const raflar = bolumler ? [] : await rafNotuOnerileri(kisi, belge.id).catch(() => []);
    return (
      <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
        <div lang={k.dil}>
          {baslikOf(null)}
          {acikVar}
          {uyari ? <div className="mb-4">{uyari}</div> : null}
          {yazilmayan?.length ? (
            <div className="mb-4">
              <YazilmayanOkutmalar cihazlar={yazilmayan} tur="sayim" durum={belge.durum} dil={k.dil} yerel={k.yerel} />
            </div>
          ) : null}
          <SayimEkrani
            sube={k.sube.id}
            kisiId={k.me.id}
            dil={k.dil}
            okuyucu={k.okuyucu}
            yetkili={beklenenGorur(k.me.role)}
            urunEkle={can(k.me.role, "katalog.yonet")}
            belge={{ id: belge.id, durum: belge.durum, surum: belge.surum, kapsam: belge.kapsam, kategoriler: belge.kategoriler, acilis: belge.acilis, okutmayaAcik: belge.okutmayaAcik, ...(belge.bolumSayimi ? { bolumSayimi: belge.bolumSayimi } : {}) }}
            dosyadan={belge.acilis && belge.durum === "sayiliyor" && beklenenGorur(k.me.role)}
            {...(bolumler ? { bolumler } : {})}
            {...(raflar.length ? { raflar } : {})}
            yer={{ depoId, numaralar: numaralar[yerAnahtari(depoId)] ?? NUMARA_YOK }}
          />
        </div>
      </DilKoku>
    );
  }

  // Bitmiş sayım: durum; yetkiliye fark listesi, onay ve eylemler
  const [sonra, duzeltmeler] = await Promise.all([sayimSonrasi(kisi, belge.id, k.sube.id), duzeltmeleriOku(kisi, belge.id)]);
  const om = onayMetinleri(k.dil);
  const yol = `${MAGAZA_SAYIM_YOLU}/${belge.id}`;
  const y = sonra.yetkili;
  const yazilmayan = y ? await yazilmayanOkutmalar(kisi, belge.id, k.sube.id) : [];
  // Bölüm sayımının farkı onaylayanın yanıtına bağlı: onaydan önce kendi panelinde, sonra öbür sayımların listesinde
  const bolumOnayi = y && belge.bolumSayimi && sonra.durum === "incelemede" ? await bolumOnayiOku(kisi, belge.id, k.sube.id) : null;
  const liste =
    y && !bolumOnayi && sonra.durum !== "kasada" ? await farkListesi(kisi, belge.id, k.sube.id, { suzgec: farkSuzgeciOku(ilk(q.suzgec)), ara: aramaOku(ilk(q.ara)), sayfa: sayfaOku(ilk(q.sayfa)), boy: FARK_SAYFA_BOYU }) : null;
  // Onay adımında: kasa denemedeyse uyarı (onayı durdurmaz). Denemede hesaplanmış ya da uygulanmış sayımın durumunda da
  const denemeUyari = y && sonra.durum === "incelemede" ? await denemeUyarisiOku(k.sube) : null;
  const denemeNotu = !y?.egitim ? null : sonra.durum === "incelemede" ? denemeUyari : await denemeNotuOku(k.sube, belge.id);
  const notlar = liste ? await sayilmayanNotlari(kisi, belge.id, k.sube.id, liste.satirlar) : undefined;
  const unutulan = y ? await unutulanOkutmalar(kisi, belge.id, k.sube.id) : null;
  const rafNotu = y && sonra.durum === "uygulandi" ? await sayimRafNotuVar(kisi, belge.id) : false;
  // Şubenin para birimi (yalnız yöneticinin değeri için; Stok özeti'nin kuralı: paraBicimi)
  const para = liste?.ozet.deger ? { currency: k.sube.currency ?? ulkeOf(k.sube.country).paraBirimi, yerel: k.yerel } : undefined;
  return (
    <DilKoku dil={k.dil} saatDilimi={k.saatDilimi}>
      <div lang={k.dil} className="flex flex-col gap-4" data-sayim-durumu={sonra.durum}>
        <div>
          {baslikOf(y?.egitim)}
          {acikVar}
          {sonra.silindi ? (
            <div data-silindi="">
              <Uyari ton="warn">
                {sayimSilmeMetinleri(k.dil).sayfada} · <Zaman iso={sonra.silindi.an} yerel={k.yerel} />
                {sonra.silindi.kim ? ` · ${sayimSilmeMetinleri(k.dil).kim(sonra.silindi.kim)}` : null}
              </Uyari>
            </div>
          ) : null}
        </div>
        <TelefondakiKuyruklar kisiId={k.me.id} sube={k.sube.id} dil={k.dil} bu={belge.id} />
        {KASAYI_BEKLEYEN_DURUMLAR.includes(sonra.durum) ? <KasayiBekle sube={k.sube.id} belge={belge.id} durum={sonra.durum} surum={sonra.surum} {...(y ? { kasaAn: y.kasaBekliyor?.an ?? null } : {})} /> : null}
        <SayimDurumKarti sonra={sonra} dil={k.dil} yerel={k.yerel} yol={yol} denemeNotu={denemeNotu === "bekle" ? null : denemeNotu} {...(y?.bolumAdetleri && !bolumOnayi ? { bolumAdetleri: y.bolumAdetleri } : {})} />
        {uyari}
        {y?.toplama ? <ToplamaBelgesi belgeId={belge.id} surum={sonra.surum} durum={sonra.durum} dil={k.dil} toplama={y.toplama} yer={yer?.id ?? null} /> : null}
        {y ? <SayimEylemleri belgeId={belge.id} surum={sonra.surum} durum={sonra.durum} dil={k.dil} toplama={!!y.toplama} /> : null}
        {rafNotu ? <SayimRafNotu belgeId={belge.id} dil={k.dil} okuyucu={k.okuyucu} /> : null}
        {unutulan && sonra.durum !== "incelemede" ? <UnutulanOkutmalar veri={unutulan} dil={k.dil} burada /> : null}
        {y && bolumOnayi ? (
          <BolumOnayPaneli belgeId={belge.id} surum={sonra.surum} dil={k.dil} yerel={k.yerel} onay={bolumOnayi} egitim={y.egitim === true && denemeUyari !== "kalir"} kasa={y.kasa} {...(denemeUyari ? { denemeUyari } : {})} urunEkle={can(k.me.role, "katalog.yonet")} bilgi={unutulan ? <UnutulanOkutmalar veri={unutulan} dil={k.dil} /> : null} />
        ) : null}
        {y && liste && sonra.durum === "incelemede" && !y.toplama ? (
          <SayimOnayPaneli belgeId={belge.id} surum={sonra.surum} dil={k.dil} ozet={liste.ozet} egitim={y.egitim === true && denemeUyari !== "kalir"} kasa={y.kasa} acilisDegil={acilisUyar !== null} {...(liste.bosalacakBolumler ? { bosalacakBolumler: liste.bosalacakBolumler } : {})} {...(para ? { para } : {})} {...(denemeUyari ? { denemeUyari } : {})} {...(liste.noktalar ? { noktalar: liste.noktalar } : {})} {...(liste.telefonlaSayildi ? { telefonlaSayildi: true } : {})} yerel={k.yerel} bilgi={unutulan ? <UnutulanOkutmalar veri={unutulan} dil={k.dil} /> : null} />
        ) : null}
        <YazilmayanOkutmalar cihazlar={yazilmayan} tur="sayim" durum={sonra.durum} dil={k.dil} yerel={k.yerel} />
        {y && sonra.durum === "kasada" && !y.toplama ? <p className="text-sm text-ink-mute">{om.farkHazirDegil}</p> : null}
        {liste && liste.belge.sonucVar ? <FarkListesi liste={liste} dil={k.dil} yol={yol} para={para} urunEkle={can(k.me.role, "katalog.yonet")} notlar={notlar} yerel={k.yerel} /> : null}
        <DuzeltilenBarkodlar duzeltmeler={duzeltmeler} dil={k.dil} />
      </div>
    </DilKoku>
  );
}

/**
 * Bitmiş sayımın durumu (sayan ve yetkili; kasanın bekleme nedeni ve eğitim yalnız yetkilide). `denemeNotu`: denemede hesaplanan
 * ya da uygulanan sayım deneme bitince kalıyorsa eğitim uyarısının yerine geçer. `bolumAdetleri` onay panelinin altında
 * görünmüyorsa: bölümlerin adedini orada panel yazar
 */
function SayimDurumKarti({ sonra, dil, yerel, yol, denemeNotu, bolumAdetleri }: { sonra: SayimSonrasi; dil: SubeDili; yerel: string; yol: string; denemeNotu: DenemeNotu | null; bolumAdetleri?: BolumAdedi[] }) {
  const om = onayMetinleri(dil);
  const y = sonra.yetkili;
  const d = sonra.durum;
  const metin =
    y?.toplama && d === "incelemede"
      ? sayimToplaMetinleri(dil).belge.engelBaslik
      : d === "kasada" || d === "incelemede"
      ? y
        ? om.durumMetni[d]
        : om.durumMetni.sayanBitti
      : d === "uygulandi"
        ? y?.egitim
          ? om.durumMetni.uygulandiEgitim
          : om.durumMetni.uygulandi
        : d === "onaylandi" || d === "iptal" || d === "geri_cekildi"
          ? om.durumMetni[d]
          : om.sayimBitti;
  const an = d === "uygulandi" ? sonra.uygulandi : d === "onaylandi" ? sonra.onaylandi : d === "iptal" ? sonra.iptal?.an : d === "geri_cekildi" ? sonra.geriCekme?.an : sonra.bitti;
  const neden = d === "iptal" ? sonra.iptal?.neden : d === "geri_cekildi" ? sonra.geriCekme?.neden : null;
  const bekleme = y?.kasaBekliyor && (d === "kasada" || d === "onaylandi") ? (om.kasaBekliyor[y.kasaBekliyor.neden] ?? null) : null;
  return (
    <section className="flex flex-col gap-2 rounded-card bg-surface p-4 ring-1 ring-line" aria-label={om.durumBaslik} data-durum-karti="" role="status">
      <p className="text-base font-semibold text-ink" data-durum-metni="">
        {metin}
      </p>
      <p className="text-sm text-ink-mute">
        {an ? <Zaman iso={an} yerel={yerel} /> : null}
        {d !== "iptal" && d !== "geri_cekildi" && sonra.onaylayan ? ` · ${om.onaylayan(sonra.onaylayan)}` : null}
      </p>
      {neden ? <p className="text-sm text-ink">{om.nedenSatiri(neden)}</p> : null}
      {bolumAdetleri ? <BolumAdetleri dil={dil} bolumler={bolumAdetleri} /> : null}
      {(d === "kasada" || d === "incelemede") && !y?.toplama ? <p className="text-sm text-ink-mute">{om.sayimBitti}</p> : null}
      {bekleme ? <Uyari ton="warn">{bekleme}</Uyari> : null}
      {bekleme && y?.oncekiler ? (
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-ink" data-beklenen-belgeler="">
          {kasadaYokMetinleri(dil).oncekiler}
          {y.oncekiler.map((o) => (
            <Link key={o.id} href={belgeYolu(o.tur, o.id)} className="inline-flex min-h-11 items-center font-medium text-accent-ink underline underline-offset-2">
              {fisMetinleri(dil).tur[o.tur].belgeAdi(o.id)}
            </Link>
          ))}
        </p>
      ) : null}
      {!bekleme && !y?.toplama && (y?.kasa ?? "destekliyor") === "destekliyor" && (d === "onaylandi" || (y && d === "kasada")) ? <KasaSuresi an={an} dil={dil} /> : null}
      {y && y.kasa !== "destekliyor" && (d === "kasada" || d === "onaylandi") ? <Uyari ton="warn">{om.kasaStok[y.kasa]}</Uyari> : null}
      {denemeNotu ? <DenemeUyarisi tur={denemeNotu} dil={dil} /> : y?.egitim && d !== "uygulandi" ? <Uyari ton="warn">{om.egitimUyarisi}</Uyari> : null}
      {y?.gercekOldu ? (
        <p className="text-sm text-ink">
          <GercekOlduNotu iso={y.gercekOldu} yerel={yerel} dil={dil} />
        </p>
      ) : null}
      {d === "uygulandi" ? <p className="text-sm text-ink-mute">{om.geriCekilemez}</p> : null}
      {y && d === "uygulandi" && y.uygulanmayan > 0 ? (
        <p className="text-sm text-ink">
          {om.uygulanmayan(y.uygulanmayan)} ·{" "}
          <Link href={`${yol}?suzgec=uygulanmadi#fark`} className="inline-flex min-h-11 items-center font-medium text-accent-ink underline underline-offset-2">
            {om.uygulanmayaniGor}
          </Link>
        </p>
      ) : null}
    </section>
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
