"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useActionTransition } from "@/components/ui/action-error";
import { Checkbox } from "@/components/ui/form";
import type { DenemeUyarisi as DenemeUyariTuru } from "@/lib/perakende/deneme-uyarisi";
import { gerekenIsaretler, isaretlerTamam, kasaBekleniyor, noktaIsareti, type OnayNoktalari } from "@/lib/perakende/onay-noktalari";
import { onayNoktalariMetni } from "@/lib/perakende/onay-noktalari-metin";
import { depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { yanitBekleyen } from "@/lib/perakende/sayim-belgeleri";
import { gonderilecekKarar, kararGerekli, kararlaDegisen, onayDugmesiEtkin, penceredeMaliyetsiz, penceredeMaliyetsizAdet, sayimEylemHatasi, sifirlamaDahilNet, type FarkDegeri, type SayimEylemHatasi } from "@/lib/perakende/sayim-onay";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { farkDegeriniYaz, onayMetinleri, type DegerMetni, type DegerParasi } from "@/lib/perakende/sayim-onay-metin";
import type { SayilmayanlarKarari } from "@/lib/perakende/stok-belgesi";
import type { KasaStokDurumu } from "@/lib/perakende/stok-kasa";
import type { SubeDili } from "@/lib/sube-tipi";
import { stokSayimBelgesiniYanitla, stokSayiminiOnayla } from "@/server/actions/stok-belgesi";

import { DenemeUyarisi } from "./deneme-uyarisi";
import { OnayNoktalariBlogu } from "./onay-noktalari";
import { SayimEylemleri } from "./sayim-eylemleri";
import { genelMetin, Uyari } from "./sayim-bitir";

/*
 * Onay (KP-48b; yalnız `stok.onay`, incelemede): kasa sayılmayan ürün bildirdiyse Değiştirme ya da Sıfırla seçimi zorunlu
 * (varsayılan YOK; seçilmeden düğme kapalı, sunucu da reddeder). Pencere "Onay geri alınmaz; kasa uygulamadan önce geri
 * çekebilirsiniz" der ve özeti gösterir: stoğu değişecek ürün, sıfırlanacak ürün, eksik ve fazla adet. Kasa eğitim kipindeyse
 * uyarır; kasa denemedeyse (`denemeUyari`) denemeyi bitirmeden beklemeyi de söyler (onayı durdurmaz). Farkın para değeri (KP-24b) yalnız yöneticide: özet `deger` taşıyorsa (veri katmanı yalnız yöneticiye koyar) ve
 * `para` verildiyse pencere eksiğin, fazlanın ve net değeri (yalnız fark), Sıfırla seçiliyse sıfırlanacakların değerini ve
 * sıfırlama dahil net değeri (işlem geçmişinin "net"iyle aynı anlam), maliyeti girilmemiş ürün sayısını gösterir (ikisi de
 * önceden hesaplı; seçim istemcide). Müdürün penceresi değersiz haliyle aynı. Mağazada uygulanmış sayım yokken açılış sayımı
 * olmayan sayımda (`acilisDegil`) pencere "Bu açılış sayımı değil…" der; çevirme sayfadaki uyarıda (acilis-uyarisi.tsx).
 * Bölümlü depo sayımında onayın sıfırlayacağı bölümler (`bosalacakBolumler`) ürün ve adediyle sayılır; "Bu bölümler gerçekten
 * boş" işaretlenmeden Onayla kapalı. Onaylamadan önce bakılacaklar (`noktalar`, onay-noktalari.tsx) işaretlenmeden de kapalı;
 * işaret belgenin sürümüne aittir, sürüm değişince silinir. Sayımdan sonra tamamlanan belgenin sorusu (`noktalar.sonraki`)
 * seçilince hemen yazılır: fark listesi ve özet yeni rakamla gelir; yanıtsız soru varken ve yanıtın belgesi kasayı beklerken Onayla kapalı. Nokta yoksa ekran da onay da onlarsız haliyle aynı
 */

export interface OnayOzeti {
  farkOlan: number;
  eksik: number;
  fazla: number;
  sayilmayan: number;
  sayilmayanBeklenen: number;
  sifirlaDegisen: number;
  /** Sayılanların hiçbiri kasada yok: onay kapalı, sayım yeniden açılır */
  hicbiriKasadaYok?: boolean;
  /** Yalnız yöneticinin özetinde */
  deger?: FarkDegeri;
}

export function SayimOnayPaneli({
  belgeId,
  surum,
  dil,
  ozet,
  egitim,
  kasa,
  para,
  acilisDegil = false,
  bosalacakBolumler = [],
  denemeUyari,
  bilgi,
  noktalar,
  telefonlaSayildi = false,
  yerel = dil === "en" ? "en-GB" : "tr-TR",
}: {
  belgeId: number;
  surum: number;
  dil: SubeDili;
  ozet: OnayOzeti;
  egitim: boolean;
  kasa: KasaStokDurumu;
  para?: DegerParasi;
  acilisDegil?: boolean;
  /** Onayla sıfırlanacak depo bölümleri */
  bosalacakBolumler?: readonly { ad: string; urun: number; adet: number }[];
  /** Kasa denemedeyken kartta ve pencerede yazılan uyarı */
  denemeUyari?: DenemeUyariTuru;
  /** Kararın üstünde yazılan bilgi (iptal edilen sayımda kalan okutmalar); onayı durdurmaz */
  bilgi?: ReactNode;
  /** Onaylamadan önce bakılacaklar; yoksa blok çizilmez, işaret istenmez */
  noktalar?: OnayNoktalari;
  /** Çevrimdışı telefonda kalan okutmanın görünmeyeceği tek satırla yazılır; işaret istemez */
  telefonlaSayildi?: boolean;
  /** Tarihlerin biçimi */
  yerel?: string;
}) {
  const om = onayMetinleri(dil);
  const router = useRouter();
  const [karar, setKarar] = useState<SayilmayanlarKarari | null>(null);
  const [acik, setAcik] = useState(false);
  const [hata, setHata] = useState<SayimEylemHatasi | null>(null);
  const [bekliyor, basla] = useActionTransition();
  // Kasada hiçbir karşılığı olmayan sayımda sorulacak karar da yok: yol sayımı yeniden açmak
  const sor = !ozet.hicbiriKasadaYok && kararGerekli(ozet.sayilmayan);
  /** Belgenin sorusu yanıtlanınca bölümlerin listesi değişir: işaret, noktalarınki gibi görülen sürüme aittir */
  const [bosSurum, setBosSurum] = useState<number | null>(null);
  const bolumlerBos = bosSurum === surum;
  const bolumOnayi = bosalacakBolumler.length === 0 || bolumlerBos;
  const bm = depoBolumuMetinleri(dil);
  const [isaretler, setIsaretler] = useState<{ surum: number; liste: string[] }>({ surum, liste: [] });
  const isaretli = isaretler.surum === surum ? isaretler.liste : [];
  const isaretle = (isaret: string, secili: boolean) => setIsaretler({ surum, liste: [...isaretli.filter((x) => x !== isaret), ...(secili ? [isaret] : [])] });
  // Karar değişince Sıfırla'nın işareti kalmaz: her seçimde yeniden sorulur
  const kararVer = (k: SayilmayanlarKarari) => {
    setKarar(k);
    setIsaretler({ surum, liste: isaretli.filter((x) => x !== noktaIsareti(noktalar, "sifirla")) });
  };
  const yanitsiz = yanitBekleyen(noktalar?.sonraki);
  const kasada = kasaBekleniyor(noktalar, karar);
  const bakildi = !yanitsiz && !kasada && isaretlerTamam(gerekenIsaretler(noktalar, karar), isaretli);
  const etkin = bolumOnayi && bakildi && onayDugmesiEtkin({ durum: "incelemede", sayilmayan: ozet.sayilmayan, karar, bekliyor, hicbiriKasadaYok: ozet.hicbiriKasadaYok });
  const gidecek = gonderilecekKarar(ozet.sayilmayan, karar);
  const { degisecek, sifirlanacak } = kararlaDegisen(ozet, gidecek);
  const deger = ozet.deger && para ? ozet.deger : null;
  const maliyetsiz = deger ? penceredeMaliyetsiz(deger, gidecek) : 0;
  const degerMetni = deger && para ? farkDegeriniYaz(deger, para, om.deger) : null;
  /** Tutar, hesaplanamadıysa null (cümleyi metin kurar) */
  const tutarYa = (x: DegerMetni) => (x.bilinmez ? null : x.metin);

  const onayla = () => {
    if (!gidecek) {
      setHata({ kod: "karar_yok" });
      return;
    }
    setHata(null);
    basla(async () => {
      try {
        const r = await stokSayiminiOnayla(belgeId, { sayilmayanlar: gidecek, surum, ...(noktalar ? { bakilan: isaretli } : {}) });
        if (!r.ok) {
          setHata(sayimEylemHatasi(r.error));
          return;
        }
        setAcik(false);
        router.refresh();
      } catch {
        setHata({ kod: "genel", metin: "" });
      }
    });
  };

  /** Yazılan yanıt, sayfa yeni sürümle gelene dek seçili görünür */
  const [yazilan, setYazilan] = useState<{ surum: number; belge: number; icinde: boolean } | null>(null);
  const [soruHatasi, setSoruHatasi] = useState<{ belge: number; hata: SayimEylemHatasi } | null>(null);
  const belgeyiYanitla = (belge: number, icinde: boolean) => {
    setSoruHatasi(null);
    setYazilan({ surum, belge, icinde });
    basla(async () => {
      try {
        const r = await stokSayimBelgesiniYanitla(belgeId, { belge, icinde, surum });
        if (r.ok) {
          router.refresh();
          return;
        }
        setSoruHatasi({ belge, hata: sayimEylemHatasi(r.error) });
      } catch {
        setSoruHatasi({ belge, hata: { kod: "genel", metin: "" } });
      }
      setYazilan(null);
    });
  };
  const hataMetni = (h: SayimEylemHatasi) => (h.kod === "genel" && !h.metin ? genelMetin(dil) : om.hata(h));

  const yenidenYukle = (
    <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
      {om.yenidenYukle}
    </Button>
  );
  const soruUyarisi = soruHatasi
    ? {
        belge: soruHatasi.belge,
        uyari: (
          <div className="flex flex-col items-start gap-2" data-soru-hatasi={soruHatasi.belge}>
            <Uyari ton="bad" alert>
              {hataMetni(soruHatasi.hata)}
            </Uyari>
            {yenidenYukle}
          </div>
        ),
      }
    : null;

  const secenek = (deger: SayilmayanlarKarari, ad: string, aciklama: string) => (
    <label className="flex min-h-14 cursor-pointer items-start gap-3 rounded-card px-4 py-3 ring-1 ring-line has-[:checked]:bg-accent-soft has-[:checked]:ring-accent has-[:focus-visible]:ring-2">
      <input type="radio" name={`sayilmayanlar-${belgeId}`} value={deger} checked={karar === deger} onChange={() => kararVer(deger)} className="mt-1 size-5 accent-[var(--color-accent)]" data-karar={deger} />
      <span className="min-w-0">
        <span className="block font-medium text-ink">{ad}</span>
        <span className="block text-sm text-ink-mute">{aciklama}</span>
      </span>
    </label>
  );

  return (
    <section className="flex flex-col gap-3 rounded-card bg-surface p-4 ring-1 ring-line" aria-labelledby={`onay-${belgeId}`} data-onay-paneli="">
      <h2 id={`onay-${belgeId}`} className="text-base font-semibold text-ink">
        {om.onayBaslik}
      </h2>
      {egitim ? <Uyari ton="warn">{om.egitimUyarisi}</Uyari> : null}
      {denemeUyari ? <DenemeUyarisi tur={denemeUyari} dil={dil} /> : null}
      {kasa !== "destekliyor" ? <Uyari ton="warn">{om.kasaStok[kasa]}</Uyari> : null}
      {ozet.hicbiriKasadaYok ? (
        <div className="flex flex-col gap-2" data-hicbiri-kasada-yok="">
          <Uyari ton="warn">{magazaHata[dil].belge.onay.hicbiriKasadaYok}</Uyari>
          <SayimEylemleri belgeId={belgeId} surum={surum} durum="incelemede" dil={dil} yalniz="devam" />
        </div>
      ) : null}
      {bilgi}
      {sor ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-ink">{om.karar}</legend>
          <p className="mb-1 text-sm text-ink-mute">{om.kararAciklama(ozet.sayilmayan)}</p>
          {secenek("degistirme", om.degistirme, om.degistirmeAciklama)}
          {secenek("sifirla", om.sifirla, om.sifirlaAciklama(ozet.sayilmayanBeklenen))}
        </fieldset>
      ) : null}
      {bosalacakBolumler.length ? (
        <div className="flex flex-col gap-1.5 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink" data-bosalacak-bolumler={bosalacakBolumler.length}>
          <ul className="flex flex-col gap-1">
            {bosalacakBolumler.map((b) => (
              <li key={b.ad} className="[overflow-wrap:anywhere] tabular-nums">
                {bm.sayim.bosalacak(b.ad, b.urun, b.adet)}
              </li>
            ))}
          </ul>
          <Checkbox label={bm.sayim.onayKutusu} checked={bolumlerBos} onChange={(e) => setBosSurum(e.target.checked ? surum : null)} className="min-h-11" data-bolumler-bos="" />
        </div>
      ) : null}
      {noktalar ? <OnayNoktalariBlogu noktalar={noktalar} karar={karar} isaretli={isaretli} isaretle={isaretle} dil={dil} yerel={yerel} yol={`${MAGAZA_SAYIM_YOLU}/${belgeId}`} sorular={{ yanitla: belgeyiYanitla, yazilan: yazilan?.surum === surum ? yazilan : null, kapali: bekliyor, hata: soruUyarisi }} /> : null}
      {telefonlaSayildi ? (
        <p className="text-sm text-ink-mute" data-telefon-notu="">
          {onayNoktalariMetni[dil].cevrimdisiNotu}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button variant="primary" size="lg" disabled={!etkin} onClick={() => setAcik(true)} data-onayla="">
          <CheckCircle2 size={18} aria-hidden="true" />
          {om.onayla}
        </Button>
        {sor && !karar ? <p className="text-sm text-ink-mute">{om.kararSecin}</p> : bakildi ? null : <p className="text-sm text-ink-mute">{onayNoktalariMetni[dil][yanitsiz ? "yanitlayin" : kasada ? "kasayiBekleyin" : "isaretleyin"]}</p>}
      </div>
      <Dialog
        open={acik}
        onClose={() => !bekliyor && setAcik(false)}
        title={om.onayPencereBaslik}
        description={om.onayGeriAlinmaz}
        closeLabel={om.kapat}
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="lg" onClick={() => setAcik(false)} disabled={bekliyor}>
              {om.vazgec}
            </Button>
            {hata && ["belge_degisti", "acilis_duze_dondu", "bakilmadi", "belge_yaniti", "belge_kasada", "hareket_degisti"].includes(hata.kod) ? (
              yenidenYukle
            ) : (
              <Button variant="primary" size="lg" onClick={onayla} disabled={!etkin} data-onay-onay="">
                {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
                {bekliyor ? om.onaylaniyor : om.onayla}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-3" lang={dil} data-onay-penceresi="">
          {acilisDegil ? <Uyari ton="warn">{sayimMetinleri(dil).acilisDegil.uyari}</Uyari> : null}
          <ul className="flex flex-col gap-1.5 text-sm text-ink">
            <li data-degisecek={degisecek}>{om.degisecek(degisecek)}</li>
            {sor ? <li data-sifirlanacak={sifirlanacak}>{gidecek === "sifirla" ? om.sifirlanacak(sifirlanacak) : om.sayilmayanDegismez(ozet.sayilmayan)}</li> : null}
            <li className="text-ink-mute">{om.eksikFazla(ozet.eksik, ozet.fazla)}</li>
          </ul>
          {deger && degerMetni ? (
            <ul className="flex flex-col gap-1.5 rounded-card bg-sunken px-3 py-2.5 text-sm text-ink [overflow-wrap:anywhere]" data-onay-degeri={deger.net}>
              <li>{om.deger.pencereEksikFazla(tutarYa(degerMetni.eksik), tutarYa(degerMetni.fazla))}</li>
              <li className="font-medium" data-net-deger={deger.net}>
                {om.deger.pencereNet(tutarYa(degerMetni.net))}
              </li>
              {gidecek === "sifirla" ? (
                <>
                  <li data-sifirlanacak-deger={deger.sifirlanacak}>{om.deger.pencereSifirlanacak(tutarYa(degerMetni.sifirlanacak))}</li>
                  <li className="font-medium" data-sifirlama-dahil-net={sifirlamaDahilNet(deger)}>
                    {om.deger.pencereSifirlamaDahilNet(tutarYa(degerMetni.sifirlamaDahilNet))}
                  </li>
                </>
              ) : null}
              {maliyetsiz > 0 ? (
                <li className="text-ink-soft" data-pencere-maliyetsiz={maliyetsiz}>
                  {om.deger.maliyetsiz(maliyetsiz, penceredeMaliyetsizAdet(deger, gidecek))}
                </li>
              ) : null}
            </ul>
          ) : null}
          {egitim ? <Uyari ton="warn">{om.egitimUyarisi}</Uyari> : null}
          {denemeUyari ? <DenemeUyarisi tur={denemeUyari} dil={dil} /> : null}
          {hata ? (
            <Uyari ton="bad" alert>
              {hataMetni(hata)}
            </Uyari>
          ) : null}
        </div>
      </Dialog>
    </section>
  );
}
