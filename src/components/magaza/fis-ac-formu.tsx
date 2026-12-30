"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";

import { KodluSatir } from "@/components/panel/kapali-metni";
import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { acmaIslemi, bekleyenAcma, type AcmaIslemi } from "@/lib/perakende/acma-islemi";
import { bolumAdiMetinleri } from "@/lib/perakende/bolum-adi-metin";
import { HAZIR_BOLUM, numaraliBolum, siradakiNumaralar, type BolumNumaralari } from "@/lib/perakende/bolum-numarasi";
import { okutmaDeposu, yeniBolumAlirMi } from "@/lib/perakende/depo-bolumu";
import { depoBolumuHatasi, depoBolumuMetinleri, depoBolumuHataKodu } from "@/lib/perakende/depo-bolumu-metin";
import { depoHataKodu, icDepoMetinleri, type DepoHataKodu } from "@/lib/perakende/ic-depo-metin";
import { fisAcmaHatasi, fisFormEksigi, nedenNotuZorunlu, type FisAcmaHatasi, type FisTuru } from "@/lib/perakende/mal-kabul";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import { belgeYolu, fisYolu } from "@/lib/perakende/magaza-ekranlari";
import { yerAnahtari } from "@/lib/perakende/sayim-acma";
import { CIKIS_NEDENLERI, KAYNAK_TURLERI, type CikisNedeni, type KaynakTuru } from "@/lib/perakende/stok-belgesi";
import type { SubeDili, Ulke } from "@/lib/sube-tipi";
import { denemeHatasi, uyariOku, yeniDeneme } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";
import { magazaBolumuEkle } from "@/server/actions/magaza-depo-bolumu";
import { stokAyniBelgeNo, stokBelgesiAc } from "@/server/actions/stok-belgesi";

import { Uyari } from "./sayim-bitir";

/*
 * Mal kabul ya da stok çıkışı aç formu (KP-49). Mal kabul: kaynak (ithalat, tedarikçi, düzeltme), belge numarası (ithalat ve
 * tedarikçide zorunlu), tedarikçinin adı (serbest metin: tedarikçide zorunlu, ithalatta isteğe bağlı; kafenin tedarikçi
 * tablosuna bağlanmaz), not (düzeltmede zorunlu). Aynı numarayla açılmış mal kabul varsa uyarır, engellemez: "Yine de aç".
 * Çıkış: neden (kayıp ve diğerde not zorunlu; numune yalnız kasa onu tanıyorsa, `numune`: sözleşme seviyesi 2). Belge numarası ve tedarikçi kutuları `data-barkod-yok`: el terminalinin tek
 * seferde yazdığı numara okutma sayılmaz. Belge numarasının örneği (yer tutucu) şubenin ülkesine göre (`ulke`, branches.country;
 * Türkiye'de Türk gümrük ve e-Fatura numarası, Kenya'da Kenya'nınki). Kural istemcide de denetlenir (fisFormEksigi), son söz
 * sunucunun.
 *
 * İç depolar (`depolar`: sunucunun depoSecenekleri'si; boşsa seçim HİÇ çizilmez, form bugünkü gibi): mal kabulde "Giriş yeri",
 * çıkışta "Çıkış yeri"; ilk seçenek Mağaza (varsayılan). Depo transferi: "Nereden" ve "Nereye" (Mağaza ve etkin depolar; ikisi
 * aynı olamaz; bölümler arası taşımadan gelince hedef depo ve bölüm dolu: `ilkHedef`, `ilkBolum`) ve isteğe bağlı not. Okutmaların anlattığı deponun bölümü varsa (`bolumler`) isteğe bağlı "Bölüm": okutmalar onunla başlar.
 * Depoya mal kabulde yeni bölüm de seçilir (`numaralar`: sunucunun bolumNumaralari'sı): deponun bölümü yokken ilk üçü, varken sıradaki numara;
 * adı sistem verir, seçilen belge açılırken kaydedilir. Depo cümleleri (arşivde, kasa eski, iç depolar kapalı) şubenin dilinde
 *
 * Yanıtı gelmeyen açma aynı bilgilerle yinelenince aynı numarayla gider (acma-islemi.ts), formdan çıkılmış ya da sayfa yenilenmiş
 * olsa da: ikinci belge açılmaz. Çıkıp dönenin ilk belgesi bu arada kullanılmışsa (`kullanildi`) istek yeni numarayla baştan başlar
 */
type Eksik = FisAcmaHatasi | "kaynak_sec" | "neden_sec";

/** Daha kaydedilmemiş bölümün seçim değeri: önek ve numarası */
const YENI = "yeni-";
/** Yer seçiminin değeri: "" Mağaza, öbürü depo kimliği */
const yerOf = (v: string): number | null => (v === "" ? null : Number(v));

export function FisAcFormu({ tur, sube, kisiId, dil, ulke, numune, depolar = [], bolumler = {}, numaralar = {}, ilkHedef, ilkBolum }: { tur: FisTuru; sube: string; kisiId: number; dil: SubeDili; ulke: Ulke; numune: boolean; depolar?: readonly { id: number; ad: string }[]; bolumler?: Readonly<Record<number, readonly { id: number; ad: string }[]>>; numaralar?: Readonly<Record<string, BolumNumaralari>>; ilkHedef?: number; ilkBolum?: number }) {
  const fm = fisMetinleri(dil);
  const tm = fm.tur[tur];
  const router = useRouter();
  const [kaynak, setKaynak] = useState<KaynakTuru | null>(null);
  const [neden, setNeden] = useState<CikisNedeni | null>(null);
  const [no, setNo] = useState("");
  const [tedarikci, setTedarikci] = useState("");
  const [not, setNot] = useState("");
  const [hata, setHata] = useState<Eksik | null>(null);
  /** Eylemin kodlu uyarısı ("… (P-202)"): belge açılmış olabilir, neden kendi cümlesinde */
  const [kodluHata, setKodluHata] = useState<string | null>(null);
  const [ayni, setAyni] = useState<{ no: string; belgeler: string } | null>(null);
  const [yer, setYer] = useState("");
  const [hedef, setHedef] = useState(ilkHedef !== undefined ? String(ilkHedef) : depolar[0] ? String(depolar[0].id) : "");
  const [depoHata, setDepoHata] = useState<DepoHataKodu | null>(null);
  const [bolum, setBolum] = useState(ilkBolum === undefined ? "" : String(ilkBolum));
  const [bolumHata, setBolumHata] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();
  /** Açık formda yinelenen istek. Next gizlenen sayfanın durumunu saklar: dönen kişinin isteği telefonda saklanandan gelir (`saklanan`) */
  const islem = useRef<AcmaIslemi | null>(null);
  useLayoutEffect(() => () => void (islem.current = null), []);
  /** Telefonda saklanandan gelen numara: kişi formdan çıkıp dönmüştür, istek yine koparsa da öyle kalır */
  const donen = useRef<string | null>(null);
  const saklanan = bekleyenAcma(`acma:${sube}:${kisiId}:${tur}`);
  const dm = icDepoMetinleri(dil);
  const am = bolumAdiMetinleri(dil);
  const bm = depoBolumuMetinleri(dil);
  /** Okutmaların anlattığı deponun bölümleri; seçim başka deponunsa geçersizdir */
  const bolumDeposu = depolar.length ? okutmaDeposu({ tur, depoId: yerOf(yer), hedefDepoId: tur === "transfer" ? yerOf(hedef) : null }) : null;
  const yerBolumleri = (bolumDeposu === null ? null : bolumler[bolumDeposu]) ?? [];
  const seciliBolum = yerBolumleri.find((b) => String(b.id) === bolum) ?? null;
  /** Yeni bölüm yalnız iç depoya mal kabulde seçilir */
  const numara = yeniBolumAlirMi({ tur, depoId: bolumDeposu }) ? numaralar[yerAnahtari(bolumDeposu)] : undefined;
  const yeniler = numara ? siradakiNumaralar(yerBolumleri.length ? 1 : HAZIR_BOLUM, numara.dolu, numara.ayrilan) : [];
  const seciliYeni = yeniler.find((n) => bolum === YENI + n) ?? null;
  /** Seçilen bölümün adı: yanıtı kaybolan istek "1. bölüm"ü kaydettiyse yenilenen listede kimliğiyle de aynı bölümdür */
  const bolumAdi = bolum.startsWith(YENI) ? numaraliBolum(dil, Number(bolum.slice(YENI.length))) : (seciliBolum?.ad ?? bolum);

  /** Yer alanı yalnız seçilmiş bir depoyken gider (deposuz belge bugünküyle aynı) */
  const yerAlani = () => (depolar.length && yerOf(yer) != null ? { depo: yerOf(yer) } : {});
  const girdi = (bolumId: number | null) => {
    const bolumAlani = bolumId === null ? {} : { bolum: bolumId };
    switch (tur) {
      case "mal_kabul":
        return { tur, kaynakTur: kaynak, kaynakNo: kaynak === "duzeltme" ? null : no.trim() || null, tedarikciAdi: kaynak === "duzeltme" ? null : tedarikci.trim() || null, not: not.trim() || null, ...yerAlani(), ...bolumAlani };
      case "cikis":
        return { tur, neden, not: not.trim() || null, ...yerAlani(), ...bolumAlani };
      case "transfer":
        return { tur, depo: yerOf(yer), hedefDepo: yerOf(hedef), not: not.trim() || null, ...bolumAlani };
      default: {
        const yok: never = tur;
        return yok;
      }
    }
  };

  /** Önceki denemede belge açılmış olabilir. Form değişince de durur: silinseydi ikinci belge habersiz açılırdı */
  const belirsiz = yeniDeneme(kodluHata);

  const ac = async (uyariGecildi: boolean, duranUyari = belirsiz !== null): Promise<void> => {
    const eksik =
      tur === "mal_kabul" ? fisFormEksigi({ tur, kaynakTur: kaynak, kaynakNo: no, tedarikciAdi: tedarikci, not }) : tur === "cikis" ? fisFormEksigi({ tur, neden, not }) : null;
    if (eksik) {
      setHata(eksik);
      return;
    }
    if (tur === "transfer" && yer === hedef) {
      setDepoHata("ayni_yer");
      return;
    }
    const bekleyen = islem.current ?? saklanan.oku();
    const istek = acmaIslemi(bekleyen, [girdi(null), bolumAdi]);
    if (!islem.current && istek === bekleyen) donen.current = istek.no;
    try {
      // Aynı belge numarası: uyarı, engel değil (bir faturanın kolileri ayrı günlerde gelebilir). Açık formda yinelenen
      // istekte bir daha sorulmaz; isteğin kendi açtığı belge hiç sayılmaz
      if (tur === "mal_kabul" && kaynak !== "duzeltme" && !uyariGecildi && istek !== islem.current) {
        const r = await stokAyniBelgeNo(sube, no.trim(), null, istek.no);
        if (r.ok && r.data.length) {
          setAyni({ no: no.trim(), belgeler: r.data.map((b) => `#${b.id}`).join(", ") });
          return;
        }
      }
      let bolumId = seciliBolum?.id ?? null;
      if (seciliYeni !== null) {
        const b = await eylemSonucu(() => magazaBolumuEkle(sube, bolumDeposu, numaraliBolum(dil, seciliYeni)), "kayit");
        if (!b.ok) {
          setBolumHata(denemeHatasi(depoBolumuHatasi(dil, b.error)));
          return;
        }
        setBolumHata(null);
        bolumId = b.data.id;
      }
      const yinelenen = istek === islem.current && istek.no !== donen.current;
      islem.current = istek;
      saklanan.yaz(istek);
      const r = await eylemSonucu(() => stokBelgesiAc(sube, girdi(bolumId), istek.no), "kayit");
      // Kesin olmayan hatada belge açılmış olabilir: numara saklı kalır
      if (r.ok || ("kesin" in r && r.kesin)) saklanan.sil(istek.no);
      if (r.ok) {
        islem.current = null;
        // Next formu saklar: dönen kişi açılmış belgenin uyarısını görmesin
        setKodluHata(null);
      }
      // Açık formda yineleyen o belgeyi hiç görmedi: bu arada başkası okuttuysa da ona gider
      if (r.ok && r.data.kullanildi && !yinelenen) return ac(false, false);
      if (r.ok) router.push(belgeYolu(tur, r.data.id));
      else {
        const dk = depoHataKodu(r.error);
        const bk = depoBolumuHataKodu(r.error);
        if (dk) setDepoHata(dk);
        else if (bk) setBolumHata(bm.hata[bk]);
        else if (uyariOku(r.error)) setKodluHata(denemeHatasi(depoBolumuHatasi(dil, r.error)));
        else setHata(fisAcmaHatasi(r.error));
      }
    } catch {
      if (!duranUyari) setHata("genel");
    }
  };

  const gonder = (uyariGecildi = false) => {
    setHata(null);
    setKodluHata(belirsiz);
    setDepoHata(null);
    setBolumHata(yeniDeneme);
    if (!uyariGecildi) setAyni(null);
    basla(() => ac(uyariGecildi));
  };

  const secenek = <T extends string>(ad: string, deger: T, secili: T | null, sec: (d: T) => void, baslik: string, aciklama: string) => (
    <label
      key={deger}
      className="flex min-h-14 cursor-pointer items-start gap-3 rounded-card px-4 py-3 ring-1 ring-line has-[:checked]:bg-accent-soft has-[:checked]:ring-accent has-[:focus-visible]:ring-2"
    >
      <input
        type="radio"
        name={ad}
        value={deger}
        checked={secili === deger}
        onChange={() => {
          sec(deger);
          setHata(null);
          setAyni(null);
        }}
        className="mt-1 size-5 shrink-0 accent-[var(--color-accent)]"
      />
      <span className="min-w-0">
        <span className="block font-medium text-ink">{baslik}</span>
        <span className="block text-sm text-ink-mute">{aciklama}</span>
      </span>
    </label>
  );

  const notZorunlu: "duzeltme" | "kayip" | "diger" | null =
    tur === "mal_kabul" ? (kaynak === "duzeltme" ? "duzeltme" : null) : neden && nedenNotuZorunlu(neden) ? (neden === "kayip" ? "kayip" : "diger") : null;
  const alanHatasi = (alan: Eksik[]) => (hata && alan.includes(hata) ? fm.formHatasi(hata) : null);
  const noHatasi = alanHatasi(["ithalat_no", "fatura_no"]);
  const tedarikciHatasi = alanHatasi(["tedarikci"]);
  const notHatasi = alanHatasi(["duzeltme_notu", "kayip_notu", "diger_notu"]);
  const genelHata = depoHata ? dm.hata[depoHata] : bolumHata ? bolumHata : hata && !noHatasi && !tedarikciHatasi && !notHatasi ? fm.formHatasi(hata) : null;

  /** Yer seçimi (Mağaza ve etkin depolar) */
  const yerSecimi = (id: string, etiket: string, deger: string, sec: (v: string) => void) => (
    <Alan etiket={etiket} hata={null} id={id}>
      <select
        id={id}
        value={deger}
        onChange={(e) => {
          sec(e.target.value);
          if (bolum.startsWith(YENI)) setBolum("");
          setDepoHata(null);
          setBolumHata(null);
        }}
        className={cn(fieldControl, "h-11")}
        data-yer-secimi={id}
      >
        <option value="">{fm.magaza}</option>
        {depolar.map((d) => (
          <option key={d.id} value={String(d.id)}>
            {d.ad}
          </option>
        ))}
      </select>
    </Alan>
  );

  /** Varsayılan bölüm: yalnız okutmaların anlattığı deponun seçilecek bölümü varken */
  const bolumSecimi = yerBolumleri.length || yeniler.length ? (
    <Alan etiket={bm.secici.varsayilan} hata={null} id="fis-bolum">
      <select id="fis-bolum" value={seciliBolum || seciliYeni !== null ? bolum : ""} onChange={(e) => setBolum(e.target.value)} aria-describedby="fis-bolum-ipucu" className={cn(fieldControl, "h-11")} data-bolum-secimi="">
        <option value="">{bm.bolumsuz}</option>
        {yerBolumleri.map((b) => (
          <option key={b.id} value={String(b.id)}>
            {b.ad}
          </option>
        ))}
        {yeniler.map((n) => (
          <option key={YENI + n} value={YENI + n}>
            {yerBolumleri.length ? am.yeniEkle(numaraliBolum(dil, n)) : numaraliBolum(dil, n)}
          </option>
        ))}
      </select>
      <p id="fis-bolum-ipucu" className="text-xs text-ink-mute">
        {bm.secici.varsayilanIpucu}
      </p>
      {numara?.ayrilan.length ? (
        <p className="text-xs text-ink-mute" data-ayrilan-numaralar="">
          {am.ayrilan(...numara.ayrilan)}
        </p>
      ) : null}
    </Alan>
  ) : null;

  return (
    <form
      className="flex max-w-xl flex-col gap-5"
      data-fis-ac-formu={tur}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        gonder();
      }}
    >
      {tur === "transfer" ? (
        <div className="flex flex-col gap-4" data-barkod-yok="">
          {yerSecimi("fis-nereden", fm.yerSoru.nereden, yer, setYer)}
          {yerSecimi("fis-nereye", fm.yerSoru.nereye, hedef, setHedef)}
          {bolumSecimi}
        </div>
      ) : tur === "mal_kabul" ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium text-ink">{fm.kaynakSoru}</legend>
          {KAYNAK_TURLERI.map((k) => secenek("kaynak", k, kaynak, setKaynak, fm.kaynak[k], fm.kaynakAciklama[k]))}
        </fieldset>
      ) : (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium text-ink">{fm.nedenSoru}</legend>
          {CIKIS_NEDENLERI.filter((n) => numune || n !== "numune").map((n) => secenek("neden", n, neden, setNeden, fm.neden[n], fm.nedenAciklama[n]))}
          {numune ? null : (
            <p className="text-sm text-ink-mute" data-numune-yok="">
              {fm.numuneFormNotu}
            </p>
          )}
        </fieldset>
      )}

      {tur === "mal_kabul" && (kaynak === "ithalat" || kaynak === "tedarikci") ? (
        <div className="flex flex-col gap-4" data-barkod-yok="">
          <Alan etiket={fm.belgeNo[kaynak]} hata={noHatasi} id="fis-belge-no">
            <input
              id="fis-belge-no"
              value={no}
              onChange={(e) => {
                setNo(e.target.value);
                setAyni(null);
              }}
              maxLength={60}
              autoComplete="off"
              enterKeyHint="next"
              placeholder={fm.belgeNoYerTutucu[ulke][kaynak]}
              aria-invalid={noHatasi ? true : undefined}
              aria-describedby={noHatasi ? "fis-belge-no-hata" : undefined}
              className={cn(fieldControl, "h-11")}
              data-belge-no=""
            />
          </Alan>
          <Alan etiket={kaynak === "tedarikci" ? fm.tedarikci : fm.tedarikciIstegeBagli} hata={tedarikciHatasi} id="fis-tedarikci">
            <input
              id="fis-tedarikci"
              value={tedarikci}
              onChange={(e) => setTedarikci(e.target.value)}
              maxLength={120}
              autoComplete="off"
              enterKeyHint="next"
              placeholder={fm.tedarikciYerTutucu}
              aria-invalid={tedarikciHatasi ? true : undefined}
              aria-describedby={tedarikciHatasi ? "fis-tedarikci-hata" : undefined}
              className={cn(fieldControl, "h-11")}
              data-tedarikci=""
            />
          </Alan>
        </div>
      ) : null}

      {tur !== "transfer" && depolar.length ? (
        <div className="flex flex-col gap-4" data-barkod-yok="">
          {yerSecimi("fis-yer", fm.yerSoru[tur], yer, setYer)}
          {bolumSecimi}
        </div>
      ) : null}

      {(tur === "mal_kabul" && kaynak) || (tur === "cikis" && neden) || tur === "transfer" ? (
        <div data-barkod-yok="">
          <Alan etiket={notZorunlu ? fm.notZorunlu[notZorunlu] : fm.notIstegeBagli} hata={notHatasi} id="fis-not">
            <textarea
              id="fis-not"
              value={not}
              onChange={(e) => setNot(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder={fm.notYerTutucu[notZorunlu ?? "genel"]}
              aria-invalid={notHatasi ? true : undefined}
              aria-describedby={notHatasi ? "fis-not-hata" : undefined}
              className={cn(fieldControl, "min-h-20 rounded-[18px] py-2.5")}
              data-not=""
            />
          </Alan>
        </div>
      ) : null}

      {ayni ? (
        <div className="flex flex-col gap-3" data-ayni-belge-no="">
          <Uyari ton="warn" alert>
            <span className="block font-medium">{fm.ayniBelgeNo(ayni.no, ayni.belgeler)}</span>
            <span className="block">{fm.ayniBelgeNoAciklama}</span>
          </Uyari>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="lg" onClick={() => gonder(true)} disabled={bekliyor} data-yine-de-ac="">
              {bekliyor ? tm.aciliyor : fm.yineDeAc}
            </Button>
            <Button type="button" variant="secondary" size="lg" onClick={() => setAyni(null)} disabled={bekliyor}>
              {fm.vazgec}
            </Button>
          </div>
        </div>
      ) : null}

      {genelHata ? (
        <p role="alert" className="text-sm text-bad" data-form-hatasi="">
          <KodluSatir metin={genelHata} />
        </p>
      ) : null}
      {kodluHata ? (
        <div className="flex flex-col items-start gap-1">
          <p role="alert" className="text-sm text-bad" data-form-hatasi="">
            <KodluSatir metin={kodluHata} />
          </p>
          {belirsiz ? (
            <Link href={fisYolu(tur)} className="inline-flex min-h-11 items-center text-sm font-medium text-accent-ink underline underline-offset-2" data-listeye-bakin="">
              {fm.listeyeBakin}
            </Link>
          ) : null}
        </div>
      ) : null}
      {ayni ? null : (
        <div>
          <Button type="submit" size="lg" disabled={bekliyor} data-fis-ac="">
            {bekliyor ? tm.aciliyor : tm.ac}
          </Button>
        </div>
      )}
    </form>
  );
}

function Alan({ etiket, hata, id, children }: { etiket: string; hata: string | null; id: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-medium text-ink-soft">
        {etiket}
      </label>
      {children}
      {hata ? (
        <p id={`${id}-hata`} role="alert" className="text-sm text-bad">
          {hata}
        </p>
      ) : null}
    </div>
  );
}
