"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { useSaatDilimi } from "@/components/dil/dil-saglayici";
import { KodluSatir } from "@/components/panel/kapali-metni";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/form";
import { actionErrorText, eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { depoBolumuMetinleri, depoBolumuHatasi } from "@/lib/perakende/depo-bolumu-metin";
import { fisEylemHatasi, gecKalanOnayiGerekir, type FisEylemHatasi, type FisTuru, type TamamlamaEngeli } from "@/lib/perakende/mal-kabul";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import { kuyrukAnahtari, kuyrukOku } from "@/lib/perakende/sayim-kuyruk";
import { geridekiCihazlar, kasaUyarisiDurumu } from "@/lib/perakende/sayim-onay";
import type { KasadaYok } from "@/lib/perakende/kasada-yok";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import { KASA_STOK_METNI } from "@/lib/perakende/stok-kasa";
import type { SubeDili } from "@/lib/sube-tipi";
import { cevrimdisi } from "@/lib/uyari/siniflandir";
import { denemeHatasi, denemeOldu, yeniDeneme } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";
import { magazaOkutmaBolumuDegistir } from "@/server/actions/magaza-depo-bolumu";
import { stokBelgesiniTamamla, stokTamamlamaOnizlemesi } from "@/server/actions/stok-belgesi";

import { KasadaYokKarti } from "./kasada-yok";
import { cihazKimligi, depoAc } from "./sayim-depo";
import { genelMetin, OkutanCihazlar, Uyari, type CihazVerisi } from "./sayim-bitir";

/*
 * Tamamla (KP-49; docs/MAGAZA-STOK.md › Mal kabul ve stok çıkışı ekranları): mal kabulün ve stok çıkışının okutma ekranında ve
 * listesinde. Pencere belgeye girecek ürünü ve toplam adedi, Tamamla'yı durduranları (bilinmeyen barkod, arşivdeki ürün: varsa
 * onay düğmesi kapalı), okutan cihazları (Bitir'in kalıbı: başka telefonda bekleyen okutma varsa "hâlâ okutuyor olabilir"),
 * gönderilmemiş okutma varsa "tamamlarsanız yazılmaz" uyarısı ve ek onay (sayımdan farklı: kapanan belgeye geç okutma
 * yazılmaz, `belge_kapali` ile reddedilir; onay kutusu işaretlenmeden düğme kapalı, altbilgi nedenini yazar ve kutuya götürür), kasanın stok desteğini ve "kasaya gider; kasa uygulamadan önce yetkili geri çekebilir" notunu gösterir. Eylem belgenin
 * sürümüyle ve (mal kabulde) pencerenin gördüğü dosya olayı sayısıyla gider: belge değiştiyse, pencere açıkken dosya eklendiyse ya
 * da geri alındıysa "Belge değişti, yeniden yükleyin". Stok, beklenen ve kasa bakiyesi yok. Depo transferinde
 * yetkili (yalnız onun yanıtında gelir) kaynakta kasanın son bildirdiğinden fazlası aktarıldığını özetin altında, bütün ürünleri
 * uyarıyı açınca görür;
 * personel yalnız "kaynağı kontrol edin" uyarısını (ürün ve sayı yok). İkisi de uyarı, engel değil. Belge açıldıktan sonra aynı yerde
 * sayılıp onaylanan ürünler herkese söylenir: sayım malı içerdiyse belge onu ikinci kez işler; bu da engellemez.
 * Kasada görünmeyen ürün varsa adları ve belgenin onları bekleyeceği yazar (./kasada-yok.tsx); engel değildir.
 * Bölümü olan depodan alınan belgede, bölümü söylenmeden okutulup birden çok bölümde duran ürünler için "Hangi bölümden
 * aldınız?" (yalnız bölüm adları, stok yok): yanıt okutmaların bölümünü değiştirir, pencere açıkken düzeltilebilir. Her soru yanıtlanır:
 * bilmeyen "Bilmiyorum"a dokunur, yanıtsız soru varken düğme kapalıdır ve sunucu da reddeder (pencere soruları yeniden okur).
 * Yanıtın yazıldığı bilinmiyorsa (bağlantı koptu, başka telefon değiştirdi) sorular sunucudan yeniden okunur
 */

interface Veri extends CihazVerisi {
  ozet: { urun: number; adet: number };
  engeller: TamamlamaEngeli[];
  dosyaOlayi: number | null;
  kaynakUyarisi: { satirlar: { ad: string; aktarilan: number; bilinen: number }[]; toplam: number; an: string; bekleyen?: true } | null;
  kaynagaBak: boolean;
  sayildi: { yon: "giris" | "cikis"; yer: string | null; sayimlar: number[]; urunler: string[] }[];
  bolumSorulari: { urunId: number; ad: string; adet: number; bolumler: { id: number; ad: string }[] }[];
  kasadaYok: KasadaYok | null;
}

/**
 * Bölüm sorusunun yanıtı: seçilen bölüm ve yanıtın değiştirdiği okutmalar; "Bilmiyorum"da bölüm boş. `belirsiz`: son isteğin yanıtı
 * gelmedi, yazıldığı bilinmiyor; soru yanıtsız sayılır
 */
type BolumYaniti = { bolumId: number | null; okutmaIds: string[]; belirsiz?: true };
type BolumYanitlari = ReadonlyMap<number, BolumYaniti>;

const yanitliMi = (yanitlar: BolumYanitlari, urunId: number) => !!yanitlar.get(urunId) && !yanitlar.get(urunId)!.belirsiz;

/**
 * Sorular yeniden okununca kalan yanıtlar. Bölümü seçilen ürün yeniden soruluyorsa ona yeni okutma geldi: yanıtı düşer, "Bilmiyorum"
 * geçerli kalır. Belirsiz yanıt okumayla çözülür; düzeltmeninki çözülmez (okutmalar iki bölümden birinde), yeniden seçilir
 */
const kalanYanitlar = (yanitlar: BolumYanitlari, sorulur: (urunId: number) => boolean): BolumYanitlari =>
  new Map([...yanitlar].filter(([urunId, y]) => (y.belirsiz ? y.okutmaIds.length > 0 : y.bolumId === null || !sorulur(urunId))));

/** Kasanın bildiriminin anı (pencerede kısa biçim; şubenin dilinde) */
function anMetni(iso: string, dil: SubeDili, timeZone: string | undefined): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(dil === "en" ? "en-GB" : "tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone });
}

export function FisTamamla({
  tur,
  belgeId,
  surum,
  sube,
  kisiId,
  dil,
  yetkili,
  yer = "ekran",
  onAcilis,
  onBitti,
  onBolum,
}: {
  tur: FisTuru;
  belgeId: number;
  surum: number;
  sube: string;
  kisiId: number;
  dil: SubeDili;
  /** Ürünü panelde düzeltebilen (yönetici, müdür): kasaya gitmeyen ürünün yönergesi */
  yetkili: boolean;
  yer?: "ekran" | "liste";
  /** Pencere açılmadan önce (okutma ekranı: bu telefonun kuyruğunu göndermeyi dener) */
  onAcilis?: () => Promise<unknown>;
  onBitti?: () => void;
  /** Pencerede okutmaların bölümü değişti */
  onBolum?: () => void;
}) {
  const fm = fisMetinleri(dil);
  const tm = fm.tur[tur];
  const om = onayMetinleri(dil);
  const saatDilimi = useSaatDilimi();
  const router = useRouter();
  const [acik, setAcik] = useState(false);
  const [veri, setVeri] = useState<Veri | null>(null);
  const [yukHatasi, setYukHatasi] = useState<FisEylemHatasi | null>(null);
  const [hata, setHata] = useState<FisEylemHatasi | null>(null);
  const [kasaUyarisi, setKasaUyarisi] = useState<string | null>(null);
  const [gecKalanBiliniyor, setGecKalanBiliniyor] = useState(false);
  const [bolumYanitlari, setBolumYanitlari] = useState<BolumYanitlari>(() => new Map());
  /** Yeniden okununca artık sorulmayan ürünler */
  const [cevaplanan, setCevaplanan] = useState<{ urunId: number; ad: string }[]>([]);
  const [bekliyor, basla] = useActionTransition();
  const onayKutusu = useRef<HTMLInputElement>(null);
  const acilis = useRef(0);

  const oku = async () => {
    const [r, yerel] = await Promise.all([
      stokTamamlamaOnizlemesi(belgeId, sube),
      depoAc()
        .then(async (d) => kuyrukOku(await d.oku(kuyrukAnahtari(kisiId, belgeId)), kisiId, belgeId).bekleyen.length)
        .catch(() => 0),
    ]);
    if (!r.ok) return r;
    const d = r.data;
    const veri: Veri = { surum: d.belge.surum, durum: d.belge.durum, cihazlar: d.cihazlar, kasa: d.kasa, simdi: d.simdi, yerel, buCihaz: cihazKimligi(), ozet: d.ozet, engeller: d.engeller, dosyaOlayi: d.dosyaOlayi ?? null, kaynakUyarisi: d.kaynakUyarisi ?? null, kaynagaBak: d.kaynagaBak === true, sayildi: d.sayildi ?? [], bolumSorulari: d.bolumSorulari ?? [], kasadaYok: d.kasadaYok ?? null, ...(d.bilinmeyen ? { bilinmeyen: d.bilinmeyen } : {}) };
    return { ok: true as const, veri };
  };
  const belgeyeBak = (v: Veri) => {
    if (v.surum !== surum || v.durum !== "taslak") setHata({ kod: "belge_degisti" });
  };

  const yukle = async () => {
    setVeri(null);
    setYukHatasi(null);
    setKasaUyarisi(null);
    setGecKalanBiliniyor(false);
    try {
      await onAcilis?.().catch(() => undefined);
      const r = await oku();
      if (!r.ok) {
        setYukHatasi(fisEylemHatasi(r.error));
        return;
      }
      setVeri(r.veri);
      setBolumYanitlari((y) => kalanYanitlar(y, (id) => r.veri.bolumSorulari.some((x) => x.urunId === id)));
      belgeyeBak(r.veri);
    } catch {
      setYukHatasi({ kod: "genel", metin: "" });
    }
  };

  /**
   * Bölüm yanıtının yazıldığı bilinmiyorsa: pencere yerinde dururken sorular yeniden okunur. Yanıtlanmış ürünler düzeltilebilsin diye
   * listede kalır. Ürün hâlâ soruluyor mu; okunamadıysa null ve hiçbir şey değişmez
   */
  const sorulariYenile = async (urunId: number): Promise<boolean | null> => {
    const benim = acilis.current;
    const r = await oku().catch(() => null);
    if (!r?.ok || acilis.current !== benim) return null;
    const yeni = r.veri.bolumSorulari;
    const sorulur = (id: number) => yeni.some((x) => x.urunId === id);
    const eski = veri?.bolumSorulari ?? [];
    const kalan = kalanYanitlar(bolumYanitlari, sorulur);
    const duran = eski.flatMap((x) => yeni.find((y) => y.urunId === x.urunId) ?? (x.urunId !== urunId && kalan.has(x.urunId) ? x : []));
    setVeri({ ...r.veri, bolumSorulari: [...duran, ...yeni.filter((y) => !eski.some((x) => x.urunId === y.urunId))] });
    setBolumYanitlari((y) => kalanYanitlar(y, sorulur));
    belgeyeBak(r.veri);
    if (sorulur(urunId)) return true;
    const urun = eski.find((x) => x.urunId === urunId);
    if (urun) setCevaplanan((o) => [...o.filter((x) => x.urunId !== urunId), { urunId, ad: urun.ad }]);
    return false;
  };

  const ac = async () => {
    acilis.current++;
    setAcik(true);
    setHata(null);
    setCevaplanan([]);
    setBolumYanitlari(new Map());
    await yukle();
  };

  const tamamla = () => {
    setHata(yeniDeneme);
    basla(async () => {
      const bilinmeyen = [...bolumYanitlari].filter(([, y]) => y.bolumId === null && !y.belirsiz).map(([urunId]) => urunId);
      const r = await eylemSonucu(() => stokBelgesiniTamamla(belgeId, surum, veri?.dosyaOlayi, ...(bilinmeyen.length ? [bilinmeyen] : [])), "kayit");
      if (!r.ok) {
        const h = fisEylemHatasi(r.error);
        setHata(denemeHatasi(h));
        // Pencere açıkken yeni soru çıktı (başka telefon okuttu, depo değişti): sorular yeniden okunur, verilen yanıtlar durur
        if (h.kod === "bolum_yanitsiz") await yukle();
        return;
      }
      // Kasa stok belgesini desteklemiyorsa (ya da bilinmiyorsa) belge yine kaydedildi: pencere bunu söyleyip kapanır
      const k = kasaUyarisiDurumu(r.data.kasaUyarisi, KASA_STOK_METNI);
      if (k !== "destekliyor") {
        setHata(null);
        setKasaUyarisi(`${om.kasaStok[k]}. ${fm.kasaUyarisi}`);
        onBitti?.();
        router.refresh();
        return;
      }
      setAcik(false);
      onBitti?.();
      router.refresh();
    });
  };

  const hataMetni = (h: FisEylemHatasi) => (h.kod === "genel" && !h.metin ? genelMetin(dil) : fm.hata(h, tur));
  const engelli = !!veri?.engeller.length;
  const yanitsiz = veri?.bolumSorulari.filter((x) => !yanitliMi(bolumYanitlari, x.urunId)).length ?? 0;
  const sorulmayan = cevaplanan.filter((x) => !veri?.bolumSorulari.some((y) => y.urunId === x.urunId));
  const gecKalan = !!veri && gecKalanOnayiGerekir({ geride: geridekiCihazlar(veri.cihazlar, { cihaz: veri.buCihaz, kisiId, simdi: veri.simdi }).length, yerel: veri.yerel });

  const onayBekliyor = gecKalan && !engelli && !gecKalanBiliniyor;
  const onayaGit = () => {
    onayKutusu.current?.scrollIntoView({ block: "center" });
    onayKutusu.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <Button variant={yer === "ekran" ? "primary" : "secondary"} size={yer === "ekran" ? "lg" : "sm"} className={cn(yer === "ekran" && "w-full sm:w-auto")} onClick={() => void ac()} data-fis-tamamla="">
        <CheckCircle2 size={yer === "ekran" ? 18 : 16} aria-hidden="true" />
        {fm.tamamla}
      </Button>
      <Dialog
        open={acik}
        onClose={() => !bekliyor && setAcik(false)}
        title={tm.tamamlaBaslik}
        description={tm.tamamlaAciklama}
        closeLabel={om.kapat}
        footer={
          kasaUyarisi ? (
            <Button variant="primary" size="lg" onClick={() => setAcik(false)} data-kasa-uyarisi-kapat="">
              {om.kapat}
            </Button>
          ) : (
            <>
              {yanitsiz > 0 ? (
                <p role="status" className="basis-full text-sm font-medium text-ink" data-bolum-yanit-bekleyen={yanitsiz}>
                  {depoBolumuMetinleri(dil).belge.yanitBekleyen(yanitsiz)}
                </p>
              ) : onayBekliyor ? (
                <div role="status" className="basis-full">
                  <button type="button" onClick={onayaGit} className="flex min-h-11 w-full cursor-pointer items-center text-left text-sm font-medium text-ink underline underline-offset-2" data-gec-kalan-bekleyen="">
                    {fm.gecKalanOnayBekliyor}
                  </button>
                </div>
              ) : null}
              <Button variant="ghost" size="lg" onClick={() => setAcik(false)} disabled={bekliyor}>
                {om.vazgec}
              </Button>
              {hata?.kod === "belge_degisti" ? (
                <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
                  {om.yenidenYukle}
                </Button>
              ) : (
                <Button variant="primary" size="lg" onClick={tamamla} disabled={!veri || engelli || yanitsiz > 0 || bekliyor || (gecKalan && !gecKalanBiliniyor)} data-tamamla-onay="">
                  {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
                  {bekliyor ? fm.tamamlaniyor : tm.tamamlaOnay}
                </Button>
              )}
            </>
          )
        }
      >
        <div className="flex flex-col gap-3" lang={dil} data-tamamla-penceresi="">
          {kasaUyarisi ? (
            <Uyari ton="warn" alert>
              <span data-tamamla-kasa-uyarisi="">{kasaUyarisi}</span>
            </Uyari>
          ) : null}
          {yukHatasi ? <Uyari ton="bad">{hataMetni(yukHatasi)}</Uyari> : null}
          {!veri && !yukHatasi ? (
            <p className="flex items-center gap-2 text-sm text-ink-mute">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              {om.yukleniyor}
            </p>
          ) : null}
          {veri && !kasaUyarisi ? (
            <>
              <p className="text-base font-semibold text-ink tabular-nums" data-tamamla-ozeti="">
                {fm.ozet(veri.ozet.urun, veri.ozet.adet)}
              </p>
              {engelli ? (
                <div className="flex flex-col gap-1.5 rounded-card bg-bad-soft px-4 py-3 text-sm text-ink" role="alert" data-tamamla-engelleri="">
                  <p className="font-semibold">{fm.engelBaslik}</p>
                  <ul className="flex list-disc flex-col gap-1 ps-5">
                    {veri.engeller.map((e) => (
                      <li key={e.kod} data-engel={e.kod}>
                        {fm.engel(e)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {/* Cümle pencere açılınca görünür; uzun olabilen liste katlı, soruları ve onayı aşağı itmez */}
              {veri.kaynakUyarisi ? (
                <div className="rounded-card bg-warn-soft px-4 pt-3 pb-1 text-sm text-ink" role="status" data-kaynak-uyarisi="">
                  <p className="font-medium" data-kaynak-uyarisi-cumlesi="">
                    {fm.kaynakUyarisi(veri.kaynakUyarisi.toplam, anMetni(veri.kaynakUyarisi.an, dil, saatDilimi), veri.kaynakUyarisi.bekleyen)}
                  </p>
                  <details data-kaynak-urunleri="">
                    <summary className="flex min-h-11 cursor-pointer items-center font-medium underline underline-offset-2">{fm.kaynakUrunleri(veri.kaynakUyarisi.toplam)}</summary>
                    <ul className="flex flex-col gap-1 pb-2">
                      {veri.kaynakUyarisi.satirlar.map((x, i) => (
                        <li key={i} className="flex flex-wrap justify-between gap-x-3">
                          <span className="min-w-0 [overflow-wrap:anywhere]">{x.ad}</span>
                          <span className="shrink-0 text-ink-mute tabular-nums">{fm.kaynakUyarisiSatiri(x.aktarilan, x.bilinen)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                </div>
              ) : null}
              {veri.kasadaYok ? <KasadaYokKarti veri={veri.kasadaYok} dil={dil} yer="tamamla" yetkili={yetkili} an={veri.kasadaYok.an ? anMetni(veri.kasadaYok.an, dil, saatDilimi) : null} /> : null}
              {veri.kaynagaBak ? (
                <Uyari ton="warn">
                  <span data-kaynaga-bak="">{fm.kaynagaBak}</span>
                </Uyari>
              ) : null}
              {veri.sayildi.map((x) => (
                <div key={x.yon} className="flex flex-col gap-1 rounded-card bg-warn-soft px-4 pt-3 pb-1 text-sm text-ink [overflow-wrap:anywhere]" role="status" data-sayildi-uyarisi={x.yon}>
                  <p className="font-medium">{fm.sayildi.cumle(x.urunler.length, x.yer ?? fm.magaza, x.sayimlar.map((id) => sayimMetinleri(dil).belgeAdi(id)).join(", "), x.yon)}</p>
                  <p>{fm.sayildi.oneri}</p>
                  <details>
                    <summary className="flex min-h-11 cursor-pointer items-center font-medium underline underline-offset-2">{fm.sayildi.urunler(x.urunler.length)}</summary>
                    <ul className="flex flex-col gap-1 pb-2">
                      {x.urunler.map((ad, i) => (
                        <li key={i}>{ad}</li>
                      ))}
                    </ul>
                  </details>
                </div>
              ))}
              {veri.bolumSorulari.length ? <BolumSorulari belgeId={belgeId} dil={dil} sorular={veri.bolumSorulari} yanitlar={bolumYanitlari} onYanit={setBolumYanitlari} onYenile={sorulariYenile} disabled={bekliyor} onBolum={onBolum} /> : null}
              {sorulmayan.length ? (
                <p role="status" className="px-4 text-sm text-ink-mute [overflow-wrap:anywhere]" data-bolum-sorulmuyor="">
                  {depoBolumuMetinleri(dil).belge.sorulmuyor(sorulmayan.map((x) => x.ad).join(", "))}
                </p>
              ) : null}
              <OkutanCihazlar veri={veri} kisiId={kisiId} dil={dil} geriKalanNotu={null} />
              {gecKalan && !engelli ? (
                <div className="flex flex-col gap-1 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink" role="alert" data-gec-kalan="">
                  <p className="font-medium">{fm.gecKalanNotu}</p>
                  <Checkbox
                    ref={onayKutusu}
                    label={fm.gecKalanOnay}
                    checked={gecKalanBiliniyor}
                    onChange={(e) => setGecKalanBiliniyor(e.target.checked)}
                    className="min-h-11"
                    data-gec-kalan-onay=""
                  />
                </div>
              ) : null}
            </>
          ) : null}
          {hata ? (
            <Uyari ton="bad" alert>
              {hataMetni(hata)}
            </Uyari>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}

/**
 * "Hangi bölümden aldınız?": her üründe bölümler ve "Bilmiyorum" düğme. Bölüm yanıtı o ürünün bölümsüz okutmalarını seçilen
 * bölüme alır; başka düğme yanıtı düzeltir: yalnız yanıtın değiştirdiği okutmalar taşınır ("Bilmiyorum"da yeniden bölümsüz).
 * Yanıtı gelmeyen istek yazılmış olabilir: seçim gösterilmez, ilk yanıtta sorular yeniden okunur (`onYenile`)
 */
function BolumSorulari({
  belgeId,
  dil,
  sorular,
  yanitlar,
  onYanit,
  onYenile,
  disabled,
  onBolum,
}: {
  belgeId: number;
  dil: SubeDili;
  sorular: Veri["bolumSorulari"];
  yanitlar: BolumYanitlari;
  onYanit: (degistir: (y: BolumYanitlari) => BolumYanitlari) => void;
  onYenile: (urunId: number) => Promise<boolean | null>;
  disabled: boolean;
  onBolum?: () => void;
}) {
  const m = depoBolumuMetinleri(dil);
  const [hata, setHata] = useState<{ is: string; metin: string } | null>(null);
  const [bekliyor, basla] = useActionTransition();
  // Yanıtı belirsiz ürün toplu "Bilmiyorum"a girmez: okutmaları bir bölüme yazılmış olabilir, kendi düğmesi önce sunucuya bakar
  const yanitsiz = sorular.filter((x) => !yanitlar.has(x.urunId));
  const yaz = (urunId: number, y: BolumYaniti) => onYanit((o) => new Map(o).set(urunId, y));
  const sec = (urunId: number, bolumId: number | null) => {
    const onceki = yanitlar.get(urunId);
    if (onceki && !onceki.belirsiz && onceki.bolumId === bolumId) return;
    const is = String(urunId);
    /** Yazılıp yazılmadığı okunamadı: "yapılmış olabilir" satırı varsa o durur */
    const okunamadi = () => setHata(denemeHatasi({ is, metin: m.belge.genelHata }, true));
    setHata(yeniDeneme);
    // Hiç bölüm seçilmediyse okutmalar zaten bölümsüz: "Bilmiyorum" yalnız yanıttır
    if (bolumId === null && !onceki) {
      yaz(urunId, { bolumId: null, okutmaIds: [] });
      setHata(denemeOldu(is));
      return;
    }
    const ilkYanit = !onceki?.okutmaIds.length;
    basla(async () => {
      if (bolumId === null && ilkYanit) {
        const soruluyor = await onYenile(urunId);
        if (soruluyor === null) return okunamadi();
        if (soruluyor) yaz(urunId, { bolumId: null, okutmaIds: [] });
        setHata(denemeOldu(is));
        return;
      }
      const oncesinde = cevrimdisi();
      const r = await magazaOkutmaBolumuDegistir(belgeId, onceki?.okutmaIds.length ? { okutmaIds: onceki.okutmaIds } : { kaynakBolumId: null, urunId }, bolumId).catch((e: unknown) => ({
        yanitsiz: depoBolumuHatasi(dil, actionErrorText(e, "kayit", oncesinde && cevrimdisi())),
      }));
      const yanit = "yanitsiz" in r ? null : r;
      if (yanit && !yanit.ok) {
        setHata(denemeHatasi({ is, metin: yanit.error ? depoBolumuHatasi(dil, yanit.error) : m.belge.genelHata }));
        return;
      }
      // Düzeltmede ilk yanıtın okutmaları tutulur
      const okutmaIds = ilkYanit ? (yanit?.data.okutmaIds ?? []) : onceki!.okutmaIds;
      if (yanit && okutmaIds.length) {
        yaz(urunId, { bolumId, okutmaIds });
        setHata(denemeOldu(is));
      } else {
        // Yanıt gelmedi ya da bölümsüz okutma kalmamış (önceki istek yazılmış, başka telefon değiştirmiş)
        yaz(urunId, { bolumId: null, okutmaIds, belirsiz: true });
        const soruluyor = ilkYanit ? await onYenile(urunId) : null;
        // Hâlâ soruluyorsa yazılmadı, artık sorulmuyorsa yazıldı; sorular okunamadıysa ve düzeltmede yazılmış olabilir
        if (soruluyor) setHata({ is, metin: m.belge.genelHata });
        else if (soruluyor === false) setHata(denemeOldu(is));
        else if ("yanitsiz" in r) setHata(denemeHatasi({ is, metin: r.yanitsiz }));
        else okunamadi();
      }
      onBolum?.();
    });
  };
  const dugme = (urunId: number, bolumId: number | null, ad: string) => {
    const y = yanitlar.get(urunId);
    const secili = !!y && !y.belirsiz && y.bolumId === bolumId;
    return (
      <Button
        key={bolumId ?? "bilmiyorum"}
        type="button"
        variant={secili ? "primary" : "secondary"}
        size="lg"
        className="h-auto min-h-11 max-w-full rounded-card py-2 text-left whitespace-normal"
        aria-pressed={secili}
        disabled={bekliyor || disabled}
        onClick={() => sec(urunId, bolumId)}
        {...(bolumId === null ? { "data-bolum-bilmiyorum": urunId } : { "data-bolum-yanit-secenegi": bolumId })}
      >
        {secili ? <CheckCircle2 size={16} className="shrink-0" aria-hidden="true" /> : null}
        <span className="min-w-0 [overflow-wrap:anywhere]">{ad}</span>
      </Button>
    );
  };
  return (
    <section className="flex flex-col gap-2 rounded-card bg-sunken px-4 py-3 text-sm" data-bolum-sorulari={sorular.length}>
      <h3 className="font-semibold text-ink">{m.belge.soru}</h3>
      <p className="text-ink-mute">{m.belge.soruAciklama}</p>
      {yanitsiz.length > 1 ? (
        <Button
          type="button"
          variant="secondary"
          size="lg"
          className="h-auto min-h-11 max-w-full self-start rounded-card py-2 text-left whitespace-normal"
          disabled={bekliyor || disabled}
          onClick={() => yanitsiz.forEach((x) => yaz(x.urunId, { bolumId: null, okutmaIds: [] }))}
          data-bolum-kalanlar-bilmiyorum=""
        >
          {m.belge.kalanlariBilmiyorum(yanitsiz.length)}
        </Button>
      ) : null}
      <ul className="flex flex-col gap-3">
        {sorular.map((x) => (
          <li key={x.urunId} className="flex flex-col gap-1.5" data-bolum-sorusu={x.urunId}>
            <span className="flex flex-wrap justify-between gap-x-3 text-ink">
              <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{x.ad}</span>
              <span className="shrink-0 text-ink-mute tabular-nums">{m.belge.soruAdet(x.adet)}</span>
            </span>
            <span className="flex flex-wrap gap-2" {...(yanitliMi(yanitlar, x.urunId) ? { "data-bolum-yaniti": yanitlar.get(x.urunId)!.bolumId ?? "bilmiyorum" } : {})}>
              {x.bolumler.map((b) => dugme(x.urunId, b.id, b.ad))}
              {dugme(x.urunId, null, m.belge.bilmiyorum)}
            </span>
            {hata?.is === String(x.urunId) ? (
              <span role="alert" className="text-bad">
                <KodluSatir metin={hata.metin} />
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
