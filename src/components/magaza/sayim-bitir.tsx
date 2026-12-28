"use client";

import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { useSaatDilimi } from "@/components/dil/dil-saglayici";
import { KodluSatir } from "@/components/panel/kapali-metni";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import type { SayilanBolumler } from "@/lib/perakende/bolum-sayimi";
import { bolumSayimiMetinleri } from "@/lib/perakende/bolum-sayimi-metin";
import type { BitirNoktalari } from "@/lib/perakende/onay-noktalari";
import { kuyrukAnahtari, kuyrukOku } from "@/lib/perakende/sayim-kuyruk";
import { cihazEtiketi, geridekiCihazlar, sayimEylemHatasi, type BilinmeyenKodlar, type SayimCihazi, type SayimEylemHatasi } from "@/lib/perakende/sayim-onay";
import { kuyrukMetni, onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import type { KasaStokDurumu } from "@/lib/perakende/stok-kasa";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, denemeOldu, uyariOku, yeniDeneme } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";
import { bolumSayimiBolumleri, bolumSayimiHicbirindeYok } from "@/server/actions/bolum-sayimi";
import { stokSayimCihazlari, stokSayiminiBitir } from "@/server/actions/stok-belgesi";

import { BosBolumSorusu, YenidenSayilacaklar, yanitlanacakBolumler, type BosYaniti } from "./bolum-sayimi-okut";
import { BitirNoktalariKarti } from "./onay-noktalari";
import { cihazKimligi, depoAc } from "./sayim-depo";

/*
 * Bitir (KP-48b; docs/MAGAZA-STOK.md › Bitiş ve onay ekranı): sayım ekranında ve Sayımlar listesinde. Pencere okutan cihazları
 * kişi ve cihaz adıyla, son gönderimi ve telefonun bildirdiği bekleyeni gösterir; başka telefonda bekleyen ya da son birkaç
 * dakikada okutma varsa "<kişi> (<cihaz>) hâlâ okutuyor olabilir" der. Uyarır, engellemez. Kasanın stok desteği eksikse onu da
 * söyler. Eylem belgenin sürümüyle gider: belge değiştiyse "Belge değişti, yeniden yükleyin". Sayanda beklenen ve fark yok (kör sayım);
 * yalnız onaylayana, onayda stoğu azalacak ürünler ve yoldaki belgeler (`onayda`). Bölümlü depo sayımında hiç okutulmayan bölümler
 * yalnız adıyla. Bölüm sayımında okutma olmayan her bölüm "Boş mu, sayılmadı mı?" ile yanıtlanmadan ve baştan sayılacak ürünler
 * tamamlanmadan bitmez; yanıtlar bitirmeden hemen önce yazılır
 */

/** Pencerenin cihaz verisi (Bitir ve Tamamla) */
export interface CihazVerisi {
  surum: number;
  durum: string;
  cihazlar: SayimCihazi[];
  kasa: KasaStokDurumu;
  simdi: string;
  yerel: number;
  buCihaz: string;
  bilinmeyen?: BilinmeyenKodlar;
}

export function SayimBitir({
  belgeId,
  surum,
  sube,
  kisiId,
  dil,
  yer = "ekran",
  onAcilis,
  onBitti,
}: {
  belgeId: number;
  surum: number;
  sube: string;
  kisiId: number;
  dil: SubeDili;
  yer?: "ekran" | "liste";
  /** Pencere açılmadan önce (sayım ekranı: bu telefonun kuyruğunu göndermeyi dener) */
  onAcilis?: () => Promise<unknown>;
  onBitti?: () => void;
}) {
  const om = onayMetinleri(dil);
  const router = useRouter();
  const [acik, setAcik] = useState(false);
  const [veri, setVeri] = useState<(CihazVerisi & { okutulmayanBolumler?: string[]; onayda?: BitirNoktalari; bolumSayimi?: SayilanBolumler }) | null>(null);
  const [yanitlar, setYanitlar] = useState<ReadonlyMap<number, BosYaniti>>(() => new Map());
  const [yukHatasi, setYukHatasi] = useState<SayimEylemHatasi | null>(null);
  /** `once`: bu hatadan önce yazılan adım, hatanın önüne yazılır; `yanit`: bitirmenin ilk adımı (bölüm yanıtları) düştü */
  const [hata, setHata] = useState<(SayimEylemHatasi & { is?: string; once?: string; yanit?: boolean }) | null>(null);
  const [bekliyor, basla] = useActionTransition();

  const ac = async () => {
    setAcik(true);
    setVeri(null);
    setHata(null);
    setYukHatasi(null);
    try {
      await onAcilis?.().catch(() => undefined);
      const [r, yerelBekleyen] = await Promise.all([
        stokSayimCihazlari(belgeId, sube),
        depoAc()
          .then(async (d) => kuyrukOku(await d.oku(kuyrukAnahtari(kisiId, belgeId)), kisiId, belgeId).bekleyen.length)
          .catch(() => 0),
      ]);
      if (!r.ok) {
        setYukHatasi(sayimEylemHatasi(r.error));
        return;
      }
      const d = r.data;
      setVeri({ surum: d.belge.surum, durum: d.belge.durum, cihazlar: d.cihazlar, kasa: d.kasa, simdi: d.simdi, yerel: yerelBekleyen, buCihaz: cihazKimligi(), ...(d.bilinmeyen ? { bilinmeyen: d.bilinmeyen } : {}), ...(d.okutulmayanBolumler ? { okutulmayanBolumler: d.okutulmayanBolumler } : {}), ...(d.onayda ? { onayda: d.onayda } : {}), ...(d.bolumSayimi ? { bolumSayimi: d.bolumSayimi } : {}) });
      setYanitlar(new Map(d.bolumSayimi ? yanitlanacakBolumler(d.bolumSayimi).flatMap((b) => (b.yanit ? [[b.id, b.yanit] as const] : [])) : []));
      if (d.belge.surum !== surum || d.belge.durum !== "sayiliyor") setHata({ kod: "belge_degisti" });
    } catch {
      setYukHatasi({ kod: "genel", metin: "" });
    }
  };

  const bos = veri?.bolumSayimi ? yanitlanacakBolumler(veri.bolumSayimi) : [];
  const yeniden = veri?.bolumSayimi?.yeniden.filter((x) => !x.tamam || x.yok) ?? [];
  const sm = bolumSayimiMetinleri(dil).bitir;
  /** Bitirmeyi bekleten yanıt; sunucu da aynı kuralla reddeder */
  const eksikYanit = yeniden.some((x) => !x.tamam) ? sm.yenidenBekliyor : bos.some((b) => !yanitlar.has(b.id)) ? sm.yanitlayin : null;

  const yokYaz = (urunId: number, yok: boolean) => {
    const is = `yok-${urunId}`;
    setHata(yeniDeneme);
    basla(async () => {
      const r = await eylemSonucu(() => bolumSayimiHicbirindeYok(belgeId, urunId, yok), "kayit");
      if (!r.ok) {
        setHata(denemeHatasi({ ...sayimEylemHatasi(r.error), is }));
        return;
      }
      setHata(denemeOldu(is));
      setVeri((v) => (v?.bolumSayimi ? { ...v, bolumSayimi: { ...v.bolumSayimi, yeniden: v.bolumSayimi.yeniden.map((x) => (x.urunId === urunId ? { ...x, yok, tamam: yok } : x)) } } : v));
    });
  };

  const bitir = () => {
    setHata(yeniDeneme);
    basla(async () => {
      const durumlar = bos.flatMap((b) => (yanitlar.get(b.id) !== b.yanit ? [{ id: b.id, durum: yanitlar.get(b.id)! }] : []));
      if (durumlar.length) {
        const y = await eylemSonucu(() => bolumSayimiBolumleri(belgeId, { durumlar }), "kayit");
        if (!y.ok) {
          setHata(denemeHatasi({ ...sayimEylemHatasi(y.error), is: "bitir", yanit: true }));
          return;
        }
        setHata((h) => (h?.yanit ? null : h));
      }
      const r = await eylemSonucu(() => stokSayiminiBitir(belgeId, surum), "kayit");
      if (!r.ok) {
        setHata(denemeHatasi({ ...sayimEylemHatasi(r.error), is: "bitir", ...(durumlar.length ? { once: sm.yanitlarYazildi } : {}) }));
        return;
      }
      setAcik(false);
      onBitti?.();
      router.refresh();
    });
  };

  const hataMetni = (h: SayimEylemHatasi & { once?: string }) => `${h.once ? `${h.once}. ` : ""}${h.kod === "genel" && !h.metin ? genelMetin(dil) : om.hata(h)}`;

  return (
    <>
      <Button variant={yer === "ekran" ? "primary" : "secondary"} size={yer === "ekran" ? "lg" : "sm"} className={cn(yer === "ekran" && "w-full sm:w-auto")} onClick={() => void ac()} data-sayim-bitir="">
        <CheckCircle2 size={yer === "ekran" ? 18 : 16} aria-hidden="true" />
        {om.bitir}
      </Button>
      <Dialog
        open={acik}
        onClose={() => !bekliyor && setAcik(false)}
        title={om.bitirBaslik}
        description={om.bitirAciklama}
        closeLabel={om.kapat}
        footer={
          <>
            <Button variant="ghost" size="lg" onClick={() => setAcik(false)} disabled={bekliyor}>
              {om.vazgec}
            </Button>
            {hata?.kod === "belge_degisti" ? (
              <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
                {om.yenidenYukle}
              </Button>
            ) : (
              <Button variant="primary" size="lg" onClick={bitir} disabled={!veri || bekliyor || eksikYanit !== null} data-bitir-onay="">
                {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
                {bekliyor ? om.bitiriliyor : om.bitirOnay}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-3" lang={dil} data-bitir-penceresi="">
          {yukHatasi ? <Uyari ton="bad">{hataMetni(yukHatasi)}</Uyari> : null}
          {!veri && !yukHatasi ? (
            <p className="flex items-center gap-2 text-sm text-ink-mute">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              {om.yukleniyor}
            </p>
          ) : null}
          {veri?.okutulmayanBolumler ? (
            <Uyari ton="warn">
              <span data-okutulmayan-bolumler={veri.okutulmayanBolumler.length}>{depoBolumuMetinleri(dil).sayim.okutulmayan(veri.okutulmayanBolumler.join(", "))}</span>
            </Uyari>
          ) : null}
          <YenidenSayilacaklar dil={dil} liste={yeniden} acik bekliyor={bekliyor} onYok={yokYaz} />
          <BosBolumSorusu dil={dil} bolumler={bos} yanitlar={yanitlar} onYanit={(id, y) => setYanitlar((l) => new Map(l).set(id, y))} />
          {veri && eksikYanit ? (
            <p className="text-sm text-ink-mute" data-bitir-yanit-bekliyor="">
              {eksikYanit}
            </p>
          ) : null}
          {veri?.onayda ? <BitirNoktalariKarti n={veri.onayda} dil={dil} yerel={dil === "en" ? "en-GB" : "tr-TR"} /> : null}
          {veri ? <OkutanCihazlar veri={veri} kisiId={kisiId} dil={dil} /> : null}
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
 * Okutan cihazlar (Bitir'in ve Tamamla'nın penceresi; KP-48b, KP-49): başka telefonda bekleyen ya da son birkaç dakikada okutma
 * varsa "<kişi> (<cihaz>) hâlâ okutuyor olabilir", bu telefonda gönderilmemiş okutma, kasanın stok desteği ve cihaz listesi
 * (kişi, cihaz adı, okutma sayısı, son gönderim, kuyruk). Beklenen ve fark yok (kör sayım)
 *
 * `geriKalanNotu`: geride kalanın altındaki not. Sayımda "yine de bitirebilirsiniz: geç gelen yazılır" (varsayılan); mal kabul
 * ve çıkışta `null` (Tamamla ile kapanan belgeye geç okutma yazılmaz; pencere kendi uyarısını ve ek onayını gösterir)
 */
export function OkutanCihazlar({ veri, kisiId, dil, geriKalanNotu }: { veri: CihazVerisi; kisiId: number; dil: SubeDili; geriKalanNotu?: string | null }) {
  const om = onayMetinleri(dil);
  const yerel = dil === "en" ? "en-GB" : "tr-TR";
  const timeZone = useSaatDilimi();
  const geride = geridekiCihazlar(veri.cihazlar, { cihaz: veri.buCihaz, kisiId, simdi: veri.simdi });
  const etiket = (c: Pick<SayimCihazi, "cihaz" | "cihazAdi">) => cihazEtiketi(c, om.kasa, om.telefon, om.dosya);
  return (
    <>
        {geride.length ? (
          <div className="flex flex-col gap-1.5 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink" role="status" data-geride-kalan="">
            {geride.map((g) => (
              <p key={`${g.kisiId ?? 0}:${g.cihaz}`} className="flex items-start gap-2">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  <span className="font-medium">{g.kisi ? om.hala(g.kisi, etiket(g)) : om.halaCihaz(etiket(g))}</span>: {om.halaNeden[g.neden]}
                </span>
              </p>
            ))}
            {geriKalanNotu === null ? null : <p className="text-ink-mute">{geriKalanNotu ?? om.geriKalanNotu}</p>}
          </div>
        ) : null}
        <BilinmeyenKodUyarisi bilinmeyen={veri.bilinmeyen} dil={dil} />
        {veri.yerel > 0 ? <Uyari ton="warn">{om.yerelBekleyen(veri.yerel)}</Uyari> : null}
        {veri.kasa !== "destekliyor" ? <Uyari ton="warn">{om.kasaStok[veri.kasa]}</Uyari> : null}
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-ink">{om.cihazlarBaslik}</h3>
          {veri.cihazlar.length === 0 ? (
            <p className="text-sm text-ink-mute">{om.cihazYok}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card ring-1 ring-line" data-bitir-cihazlar="">
              {veri.cihazlar.map((c) => {
                const bu = c.cihaz === veri.buCihaz && c.kisiId === kisiId;
                const kuyruk = bu ? veri.yerel : c.kuyrukta;
                const saat = c.sonTemas ? new Date(c.sonTemas).toLocaleTimeString(yerel, { hour: "2-digit", minute: "2-digit", timeZone }) : null;
                return (
                  <li key={`${c.kisiId ?? 0}:${c.cihaz}`} className="flex flex-col gap-0.5 px-4 py-2.5 text-sm" data-cihaz-satiri={c.cihaz}>
                    <span className="font-medium break-words text-ink">
                      {c.kisi ? `${c.kisi} · ` : ""}
                      {etiket(c)}
                      {bu ? <span className="font-normal text-ink-mute"> ({om.bu})</span> : null}
                    </span>
                    <span className="text-ink-mute">
                      {om.okutmaSayisi(c.okutma)}
                      {c.sonTemas ? (
                        <>
                          {" · "}
                          {om.sonTemas}{" "}
                          <time dateTime={c.sonTemas} suppressHydrationWarning>
                            {saat}
                          </time>
                        </>
                      ) : null}
                      {" · "}
                      <span data-kuyruk-metni="">{kuyrukMetni(om, { kuyruk, bu, saat })}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-sm text-ink-mute" data-cevrimdisi-notu="">
            {om.cevrimdisiNotu}
          </p>
        </section>
    </>
  );
}

/** Katalogda karşılığı olmayan kodlar: Bitir ve Tamamla pencerelerinde aynı satır */
export function BilinmeyenKodUyarisi({ bilinmeyen, dil }: { bilinmeyen?: BilinmeyenKodlar | null; dil: SubeDili }) {
  if (!bilinmeyen?.sayi) return null;
  return (
    <Uyari ton="warn">
      <span data-bilinmeyen-kodlar={bilinmeyen.sayi}>{onayMetinleri(dil).bilinmeyenKodlar(bilinmeyen.kodlar.join(", "), bilinmeyen.sayi - bilinmeyen.kodlar.length)}</span>
    </Uyari>
  );
}

/** Bağlantı kopunca ya da bilinmeyen hatada (şubenin dilinde; genel bildirim Türkçe olurdu) */
export function genelMetin(dil: SubeDili): string {
  return onayMetinleri(dil).baglantiHatasi;
}

/** Pencerelerin ve durum kartının uyarı satırı; metnin sonunda uyarı kodu varsa altında Kopyala (docs/UYARILAR.md) */
export function Uyari({ ton, alert, children: icerik }: { ton: "warn" | "bad"; alert?: boolean; children: ReactNode }) {
  const children = typeof icerik === "string" && uyariOku(icerik) ? <KodluSatir metin={icerik} /> : icerik;
  return (
    <p role={alert ? "alert" : "status"} className={cn("flex items-start gap-2 rounded-card px-4 py-3 text-sm text-ink", ton === "warn" ? "bg-warn-soft" : "bg-bad-soft")}>
      <AlertTriangle size={16} className={cn("mt-0.5 shrink-0", ton === "bad" && "text-bad")} aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </p>
  );
}
