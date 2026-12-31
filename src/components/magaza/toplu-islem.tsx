"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { eylemSonucu } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { etiketMetinleri } from "@/lib/perakende/etiket-metin";
import { AZ_ESIGI_HATASI, azEsigiOku, URUN_AZ_ESIGI_EN_COK } from "@/lib/perakende/az-kalan";
import { niteliklerOzeti } from "@/lib/perakende/katalog";
import { ATLAMA_NEDENLERI, topluTurleri, type TopluDeger, type TopluTuru } from "@/lib/perakende/urun-ekrani";
import { fiyatMetni, fiyatOku, kdvBosSecenegi, urunMetinleri } from "@/lib/perakende/urun-metin";
import { kdvKoduGosterimi, type KdvGorunumu } from "@/lib/perakende/vergi";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, yeniDeneme } from "@/lib/uyari/cumle";
import { magazaTopluOnizle, magazaTopluUygula } from "@/server/actions/magaza-urun";
import type { TopluOnizleme, TopluUygulama } from "@/server/perakende/katalog";

import { EtiketDugmesi } from "./etiket-penceresi";
import { useHataMetni } from "./hata-metni";
import { genelMetin, Uyari } from "./sayim-bitir";

/*
 * Toplu işlem penceresi (KP-23; docs/PERAKENDE-KATALOG.md §9): fiyat ata, yüzdeyle artır ya da azalt, indirim, indirimi
 * kaldır, vergi kodu (Türkiye'de "KDV oranı ata", değer alanı "KDV oranı"; boş: mağazanın oranı, mağaza oran seçmediyse
 * boş kalan ürünün kasaya gitmediği uyarısıyla), sınıflandırma kodu (KRA alanı: yalnız Kenya'da sunulur). Önce ÖNİZLEME (kaç ürün, ilk 50 ürün eski → yeni, atlanacaklar ve nedenleri), sonra
 * Uygula (tek işlem; önizlemeden sonra değişen ürün atlanır ve bildirilir). Hesap sunucuda, önizleme ile uygulama aynı saf
 * işlevle (src/lib/perakende/urun-ekrani.ts topluSonucu). Metinler şubenin dilinde, fiyat şubenin para biriminde
 */

export type TopluHedef = { tur: "secim"; ids: number[] } | { tur: "suzgec"; suzgec: { arama?: string; kategori?: string; durum?: string }; toplam: number; kategori?: string };

/** Pencere açıkken bağlanır (kapanınca söküldüğünden her açılış temiz durumla başlar) */
export interface TopluIslemProps {
  open: boolean;
  onClose: () => void;
  subeId: string;
  dil: SubeDili;
  yerel: string;
  currency: string;
  kesir: number;
  hedef: TopluHedef;
  /** Ülkenin KDV tablosu ve mağazanın oranı (src/lib/perakende/vergi.ts kdvGorunumu) */
  vergi: KdvGorunumu;
  /** Mağazanın varsayılan az kalan eşiği (ürünün kendi eşiği boşken geçen) */
  azVarsayilan: number;
  /** Açılışta seçili tür (kategori düğmesi: sınıflandırma; KRA alanı olmayan ülkede indirime düşer) */
  ilkTur?: TopluTuru;
  /** Şubede etiket açık mı (`etiket` özelliği): fiyat değişince etiketin iki yolu yazar */
  etiket?: boolean;
  /** Uygulandıktan sonra (seçimi temizlemek için) */
  onUygulandi?: () => void;
}

/** Fiyatı değiştiren işlemler: sonucunda kasaya ne zaman gideceği de yazar */
const FIYAT_ISLEMLERI: ReadonlySet<TopluTuru> = new Set(["fiyat", "yuzde", "indirim", "indirim_kaldir"]);

export function TopluIslem({ open, onClose, subeId, dil, yerel, currency, kesir, hedef, vergi, azVarsayilan, ilkTur = "indirim", etiket = false, onUygulandi }: TopluIslemProps) {
  const hataMetni = useHataMetni();
  const m = urunMetinleri(dil);
  const router = useRouter();
  // Sınıflandırma kodu yalnız KRA alanı olan ülkede (vergi.kra; Türkiye'de tür listede yok, açılış türü de olamaz)
  const turler = topluTurleri(vergi.kra);
  const [tur, setTur] = useState<TopluTuru>(turler.includes(ilkTur) ? ilkTur : "indirim");
  const [deger, setDeger] = useState("");
  const [onizleme, setOnizleme] = useState<TopluOnizleme | null>(null);
  const [sonuc, setSonuc] = useState<TopluUygulama | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  /** Hiçbir şey yazmayan denemenin nedeni (değer, önizleme): yanıtı gelmeyen uygulamanın satırından ayrı durur */
  const [eksik, setEksik] = useState<string | null>(null);
  const [bekliyor, setBekliyor] = useState<"onizle" | "uygula" | null>(null);

  /** Türün adı: Türkiye'de vergi kodu KDV oranıdır */
  const turAdi = (t: TopluTuru) => (t === "vergi" && !vergi.kodlu ? m.kdv.topluTur : m.topluTur[t]);
  const kodMetni = (kod: string) => kdvKoduGosterimi(kod, vergi.kodlu, dil);
  const fiyatTuru = tur === "fiyat" || tur === "yuzde" || tur === "indirim" || tur === "indirim_kaldir";

  /** Formdaki değerden işlem (istemcide yalnız biçim; kurallar sunucuda) */
  const islemKur = (): { islem: unknown } | { hata: string } => {
    const t = deger.trim();
    switch (tur) {
      case "fiyat": {
        const f = fiyatOku(t, kesir);
        if (f == null || Number.isNaN(f)) return { hata: m.tutarHatasi(m.yeniFiyat, currency, kesir) };
        return { islem: { tur, fiyat: f } };
      }
      case "yuzde":
      case "indirim": {
        const y = Number(t.replace(",", "."));
        if (!t || !Number.isFinite(y)) return { hata: m.yuzdeYok };
        return { islem: { tur, yuzde: y } };
      }
      case "indirim_kaldir":
        return { islem: { tur } };
      case "vergi":
      case "siniflandirma":
        return { islem: { tur, kod: t || null } };
      case "az_esigi": {
        const e = azEsigiOku(t);
        if (e !== null && !(e <= URUN_AZ_ESIGI_EN_COK)) return { hata: hataMetni(AZ_ESIGI_HATASI, dil) };
        return { islem: { tur, esik: e } };
      }
    }
  };

  const secim = hedef.tur === "secim" ? { ids: hedef.ids } : { suzgec: hedef.suzgec };

  const onizle = async () => {
    const k = islemKur();
    setSonuc(null);
    if ("hata" in k) {
      setHata(yeniDeneme);
      setEksik(k.hata);
      return;
    }
    setEksik(null);
    // Yanıtı gelmeyen uygulamanın satırı yeni önizlemede de durur: yüzde ikinci kez uygulanmasın
    setHata(yeniDeneme);
    setBekliyor("onizle");
    try {
      const r = await magazaTopluOnizle(subeId, secim, k.islem);
      if (!r.ok) setEksik(hataMetni(r.metin, dil));
      else setOnizleme(r.onizleme);
    } catch {
      setEksik(genelMetin(dil));
    } finally {
      setBekliyor(null);
    }
  };

  const uygula = async () => {
    const k = islemKur();
    if (!onizleme || "hata" in k) return;
    setBekliyor("uygula");
    setHata(yeniDeneme);
    setEksik(null);
    try {
      const r = await eylemSonucu(() => magazaTopluUygula(subeId, k.islem, onizleme.hedef), "kayit");
      if (!r.ok) setHata(denemeHatasi(hataMetni("metin" in r ? r.metin : r.error, dil)));
      else {
        // Ürünler önizlemeden sonra değiştiyse değiştiren, yanıtı gelmeyen ilk uygulama olabilir: satırı durur
        setHata(r.sonuc.degisenler.length ? yeniDeneme : null);
        setSonuc(r.sonuc);
        setOnizleme(null);
        onUygulandi?.();
        router.refresh();
      }
    } finally {
      setBekliyor(null);
    }
  };

  const hedefMetni =
    hedef.tur === "secim" ? m.hedefSecilen(hedef.ids.length) : hedef.kategori ? `${m.hedefKategori(hedef.kategori)} (${m.urunSayisi(hedef.toplam)})` : m.hedefSuzgec(hedef.toplam);
  const para = (v: number | null) => (v == null ? "–" : fiyatMetni(v, currency, yerel));
  const degerMetni = (d: TopluDeger) => (fiyatTuru ? para(d.fiyat) : tur === "az_esigi" ? (d.azEsigi != null ? String(d.azEsigi) : `(${azVarsayilan})`) : tur === "vergi" ? (d.vergiKodu ? kodMetni(d.vergiKodu) : vergi.varsayilan ? `(${kodMetni(vergi.varsayilan)})` : "–") : (d.siniflandirmaKodu ?? "–"));

  return (
    <Dialog
      open={open}
      onClose={() => !bekliyor && onClose()}
      title={m.topluBaslik}
      description={hedefMetni}
      closeLabel={m.kapat}
      size="lg"
      footer={
        <>
          <Button variant="ghost" size="lg" onClick={onClose} disabled={!!bekliyor}>
            {sonuc ? m.kapat : m.vazgec}
          </Button>
          {onizleme && onizleme.degisecek > 0 ? (
            <Button variant="primary" size="lg" onClick={uygula} disabled={!!bekliyor} data-toplu-uygula="">
              {bekliyor === "uygula" ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
              {bekliyor === "uygula" ? m.uygulaniyor : m.uygula(onizleme.degisecek)}
            </Button>
          ) : (
            <Button variant="dark" size="lg" onClick={onizle} disabled={!!bekliyor} data-toplu-onizle="">
              {bekliyor === "onizle" ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
              {bekliyor === "onizle" ? m.onizleniyor : m.onizle}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4" lang={dil} data-toplu-islem="">
        <Field label={m.topluIslem} htmlFor="toplu-tur">
          <Select
            id="toplu-tur"
            value={tur}
            onChange={(e) => {
              setTur(e.target.value as TopluTuru);
              setDeger("");
              setOnizleme(null);
              setSonuc(null);
              setHata(yeniDeneme);
              setEksik(null);
            }}
            data-toplu-tur=""
          >
            {turler.map((t) => (
              <option key={t} value={t}>
                {turAdi(t)}
              </option>
            ))}
          </Select>
        </Field>
        {tur === "indirim_kaldir" ? (
          <p className="text-sm text-ink-soft">{m.indirimKaldirIpucu}</p>
        ) : (
          <Field
            label={tur === "fiyat" ? `${m.yeniFiyat} (${currency})` : tur === "yuzde" ? m.yuzde : tur === "indirim" ? m.indirimYuzdesi : tur === "vergi" && !vergi.kodlu ? m.kdv.alan : tur === "az_esigi" ? m.azEsigi : m.kod}
            htmlFor="toplu-deger"
            hint={
              tur === "yuzde"
                ? `${m.yuzdeIpucu}. ${m.yuvarlama(kesir, currency)}`
                : tur === "indirim"
                  ? `${m.indirimIpucu}. ${m.yuvarlama(kesir, currency)}`
                  : tur === "vergi"
                    ? vergi.kodlu
                      ? m.vergiIpucu(vergi.aciklama)
                      : vergi.varsayilan === null
                        ? (
                            <div className="flex flex-col gap-2">
                              <span>{m.kdv.topluIpucu(vergi.aciklama)}</span>
                              <Uyari ton="warn">
                                <span data-kdv-alan-secilmedi="">{m.kdv.secilmediAlan}</span>
                              </Uyari>
                            </div>
                          )
                        : m.kdv.topluIpucu(vergi.aciklama)
                    : tur === "siniflandirma"
                      ? m.siniflandirmaIpucu
                      : tur === "az_esigi"
                        ? m.azEsigiTopluIpucu(String(azVarsayilan))
                        : undefined
            }
          >
            {tur === "vergi" ? (
              <Select
                id="toplu-deger"
                value={deger}
                onChange={(e) => {
                  setDeger(e.target.value);
                  setOnizleme(null);
                }}
                data-toplu-deger=""
              >
                <option value="">{kdvBosSecenegi(vergi, dil)}</option>
                {vergi.oranlar.map((o) => (
                  <option key={o.kod} value={o.kod}>
                    {o.ad}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                id="toplu-deger"
                value={deger}
                inputMode={tur === "siniflandirma" ? "text" : tur === "az_esigi" ? "numeric" : "decimal"}
                placeholder={tur === "az_esigi" ? String(azVarsayilan) : undefined}
                autoComplete="off"
                data-barkod-yok=""
                data-toplu-deger=""
                onChange={(e) => {
                  setDeger(e.target.value);
                  setOnizleme(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void onizle();
                  }
                }}
              />
            )}
          </Field>
        )}
        {hata ? (
          <Uyari ton="bad" alert>
            {hata}
          </Uyari>
        ) : null}
        {eksik ? (
          <Uyari ton="bad" alert>
            {eksik}
          </Uyari>
        ) : null}
        {sonuc ? (
          <div className="flex flex-col gap-2" role="status" data-toplu-sonuc={sonuc.uygulanan}>
            <p className="text-base font-semibold text-ink">{sonuc.uygulanan > 0 ? m.uygulandi(sonuc.uygulanan) : m.degisenYok}</p>
            {sonuc.uygulanan > 0 && FIYAT_ISLEMLERI.has(tur) ? <p className="text-sm text-ink-mute">{m.kasayaSuresi}</p> : null}
            {etiket && sonuc.kimlikler?.length ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-toplu-etiket="">
                <p className="min-w-0 text-sm text-ink-mute">{etiketMetinleri(dil).yazici}</p>
                <EtiketDugmesi subeId={subeId} dil={dil} yerel={yerel} hedef={{ ids: sonuc.kimlikler }} ad={etiketMetinleri(dil).pdf} />
              </div>
            ) : null}
            <AtlananListesi atlanan={sonuc.atlanan} dil={dil} />
            {sonuc.degisenler.length ? <Uyari ton="warn">{m.degisenler(sonuc.degisenler.join(", "))}</Uyari> : null}
          </div>
        ) : null}
        {onizleme ? (
          <div className="flex flex-col gap-3" data-toplu-onizleme={onizleme.degisecek}>
            <p className="text-base font-semibold text-ink" role="status">
              {m.onizlemeOzeti(onizleme.degisecek, onizleme.toplam)}
            </p>
            {onizleme.sozcukIci ? (
              <Uyari ton="warn">
                <span data-toplu-sozcuk-ici={onizleme.sozcukIci}>{m.sozcukIci(onizleme.sozcukIci)}</span>
              </Uyari>
            ) : null}
            <AtlananListesi atlanan={onizleme.atlanan} dil={dil} kural={onizleme.kuralHatasi ? hataMetni(onizleme.kuralHatasi, dil) : null} />
            {onizleme.satirlar.length ? (
              <div className="flex flex-col gap-1">
                <p className="text-xs font-medium text-ink-mute">
                  {m.ilkSatirlar(onizleme.satirlar.length)} · {m.eskiYeni}
                </p>
                <ul className="divide-y divide-line overflow-hidden rounded-2xl ring-1 ring-line">
                  {onizleme.satirlar.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2 text-sm" data-onizleme-satiri={r.id}>
                      <span className="min-w-0 break-words text-ink">
                        {r.ad}
                        {r.nitelikler.length ? <span className="text-ink-mute"> · {niteliklerOzeti(r.nitelikler)}</span> : null}
                      </span>
                      <span className="shrink-0 tabular text-ink-soft">
                        {degerMetni(r.eski)} → <span className="font-semibold text-ink">{degerMetni(r.yeni)}</span>
                        {fiyatTuru && r.yeni.listeFiyati !== r.eski.listeFiyati ? (
                          <span className="ml-1 text-xs text-ink-mute">
                            ({m.liste} {para(r.eski.listeFiyati)} → {para(r.yeni.listeFiyati)})
                          </span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

function AtlananListesi({ atlanan, dil, kural }: { atlanan: Record<string, number>; dil: SubeDili; kural?: string | null }) {
  const m = urunMetinleri(dil);
  const satirlar = ATLAMA_NEDENLERI.filter((n) => (atlanan[n] ?? 0) > 0);
  if (!satirlar.length) return null;
  return (
    <div className="rounded-card bg-sunken px-3 py-2 text-sm" data-atlananlar="">
      <p className="text-xs font-medium text-ink-mute">{m.atlanan}</p>
      <ul className="mt-1 flex flex-col gap-0.5">
        {satirlar.map((n) => (
          <li key={n} className="flex justify-between gap-3" data-atlanan={n}>
            <span className="text-ink-soft">
              {m.atlamaNedeni[n]}
              {n === "kural" && kural ? <span className="block text-xs text-ink-mute">{kural}</span> : null}
            </span>
            <span className="shrink-0 font-medium text-ink tabular">{atlanan[n].toLocaleString(dil === "en" ? "en-GB" : "tr-TR")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
