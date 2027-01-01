"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, NumberInput, Select } from "@/components/ui/form";
import { ToggleRow } from "@/components/ui/toggle-row";
import { belirsizMi, sayiYa } from "@/lib/dil/ortak-bicim";
import { belirsizSozu } from "@/lib/dil/sayi-metin";
import { updateAsistanSes } from "@/server/actions/asistan-ses";

import { asistanKartMetin } from "./asistan-metin";
import { yazimiCevir } from "./fields";

/** Ayardaki roller (personel seçenekte yok: asistan personele hiçbir koşulda açılmaz) */
const ROLLER = ["admin", "manager"] as const;

type Rol = (typeof ROLLER)[number];

export interface AsistanAyarFormu {
  enabled: boolean;
  deneme: boolean;
  denemeSubesi: string | null;
  roller: Rol[];
  gunlukSinir: number;
  mikrofon: boolean;
  binKrediUsd: number | null;
  aylikTavanUsd: number;
  isletmeAdi: string;
}

/**
 * Ayarlar › Asistan: aç / kapat (dokununca kaydedilir) ve öteki alanlar (Kaydet ile). Yalnız yönetici. Deneme modunda
 * asistanı yalnız yönetici ve yalnız deneme şubesinin kapsamında kullanır; deneme kapalıyken seçilen roller.
 */
export function AsistanSettingsForm({
  initial,
  subeler,
  tavan,
}: {
  initial: AsistanAyarFormu;
  subeler: { id: string; name: string }[];
  /** Sesin aylık harcama sınırının aralığı; sınırı ve kredinin fiyatını yalnız asıl yönetici değiştirir (`degisir`) */
  tavan: { enAz: number; enCok: number; degisir: boolean };
}) {
  const m = useMetin(asistanKartMetin).form;
  const dil = useDil();
  const b = useBicim();
  const [saved, setSaved] = useState(initial);
  const [deneme, setDeneme] = useState(initial.deneme);
  const [sube, setSube] = useState(initial.denemeSubesi ?? "");
  const [roller, setRoller] = useState<Rol[]>(initial.roller);
  const [sinir, setSinir] = useState(String(initial.gunlukSinir));
  const [mikrofon, setMikrofon] = useState(initial.mikrofon);
  const fiyatYazimi = (v: number | null) => (v === null ? "" : dil === "en" ? b.miktarGirdisi(v, "", 4) : b.num(v, 4));
  const [kur, setKur] = useState(() => fiyatYazimi(initial.binKrediUsd));
  // İki türlü okunan yazım kayıtlı fiyata döner: burada boş kutu "fiyat yok" diye kaydedilirdi
  useYazimDili(dil, (yazildigi) => setKur((t) => (t.trim() ? yazimiCevir(t, "num", yazildigi, dil) || fiyatYazimi(saved.binKrediUsd) : t)));
  const [aylik, setAylik] = useState(String(initial.aylikTavanUsd));
  const [ad, setAd] = useState(initial.isletmeAdi);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [pending, start] = useActionTransition();

  function gonder(next: AsistanAyarFormu, geriAl?: () => void) {
    start(async () => {
      const res = await updateAsistanSes(tavan.degisir ? next : { ...next, aylikTavanUsd: undefined, binKrediUsd: undefined });
      if (!res.ok) {
        geriAl?.();
        return void toast.error(res.error);
      }
      const d = res.data;
      setSaved({ ...d, roller: d.roller as Rol[] });
      setEnabled(d.enabled);
      toast.success(d.enabled ? m.acildi : m.kapandi, { description: d.deneme ? m.denemede : m.gunde(d.gunlukSinir) });
    });
  }

  function formDegeri(): AsistanAyarFormu | null {
    const gunlukSinir = Number(sinir.trim());
    // Yalnız rakam: "1.000" Number'la bir okunurdu
    if (!/^\d+$/.test(sinir.trim()) || gunlukSinir < 1 || gunlukSinir > 100) {
      toast.error(m.sinir.hata); // uyari-kodsuz: form
      return null;
    }
    const okunan = tavan.degisir && kur.trim() ? b.tutarOku(kur) : null;
    if (belirsizMi(okunan)) {
      toast.error(m.kur.belirsiz(belirsizSozu(kur, dil))); // uyari-kodsuz: form
      return null;
    }
    const binKrediUsd = tavan.degisir ? sayiYa(okunan) : saved.binKrediUsd;
    if (tavan.degisir && kur.trim() && (binKrediUsd === null || binKrediUsd <= 0)) {
      toast.error(m.kur.hata); // uyari-kodsuz: form
      return null;
    }
    const aylikTavanUsd = tavan.degisir ? Number(aylik.trim()) : saved.aylikTavanUsd;
    if (tavan.degisir && (!/^\d+$/.test(aylik.trim()) || aylikTavanUsd < tavan.enAz || aylikTavanUsd > tavan.enCok)) {
      toast.error(m.tavan.hata(tavan.enAz, tavan.enCok)); // uyari-kodsuz: form
      return null;
    }
    if (!deneme && roller.length === 0) {
      toast.error(m.roller.hata); // uyari-kodsuz: form
      return null;
    }
    return { enabled, deneme, denemeSubesi: sube || null, roller: roller.length ? roller : ["admin"], gunlukSinir, mikrofon, binKrediUsd, aylikTavanUsd, isletmeAdi: ad.trim() };
  }

  function acKapa(v: boolean) {
    setEnabled(v);
    gonder({ ...saved, enabled: v }, () => setEnabled(!v));
  }

  function kaydet() {
    const v = formDegeri();
    if (v) gonder({ ...v, enabled: saved.enabled });
  }

  const rolDegistir = (rol: Rol, on: boolean) => setRoller((r) => (on ? [...new Set([...r, rol])] : r.filter((x) => x !== rol)));

  return (
    <div className="space-y-4">
      <ToggleRow
        title={m.asistan.baslik}
        description={m.asistan.aciklama}
        label={m.asistan.baslik}
        checked={enabled}
        onChange={acKapa}
        disabled={pending}
      />
      <ToggleRow
        title={m.deneme.baslik}
        description={m.deneme.aciklama}
        label={m.deneme.baslik}
        checked={deneme}
        onChange={setDeneme}
        disabled={pending}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={m.denemeSubesi.etiket} htmlFor="asistan-deneme-sube" hint={deneme && !sube ? m.denemeSubesi.ipucu : undefined}>
          <Select id="asistan-deneme-sube" value={sube} onChange={(e) => setSube(e.target.value)} disabled={pending}>
            <option value="">{m.denemeSubesi.secilmedi}</option>
            {subeler.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={m.sinir.etiket} htmlFor="asistan-sinir" hint={m.sinir.ipucu}>
          <NumberInput id="asistan-sinir" inputMode="numeric" value={sinir} onChange={(e) => setSinir(e.target.value)} />
        </Field>
      </div>
      <fieldset className="space-y-1" disabled={pending}>
        <legend className="text-[13px] font-medium text-ink-soft">{m.roller.etiket}</legend>
        <div className="flex flex-wrap gap-x-5">
          {ROLLER.map((r) => (
            <Checkbox key={r} label={m.roller[r]} checked={roller.includes(r)} onChange={(e) => rolDegistir(r, e.target.checked)} />
          ))}
        </div>
        <p className="text-xs text-ink-mute">
          {m.roller.personel}
          {deneme ? m.roller.denemede : ""}
        </p>
      </fieldset>
      <ToggleRow
        title={m.mikrofon.baslik}
        description={m.mikrofon.aciklama}
        label={m.mikrofon.baslik}
        checked={mikrofon}
        onChange={setMikrofon}
        disabled={pending}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={m.isletme.etiket} htmlFor="asistan-isletme" hint={m.isletme.ipucu}>
          <Input id="asistan-isletme" value={ad} maxLength={80} onChange={(e) => setAd(e.target.value)} />
        </Field>
        <Field label={m.kur.etiket} htmlFor="asistan-kur" hint={tavan.degisir ? m.kur.ipucu : `${m.kur.ipucu} ${m.kur.yetki}`}>
          <NumberInput id="asistan-kur" inputMode="decimal" value={kur} disabled={!tavan.degisir} placeholder={m.kur.ornek} onChange={(e) => setKur(e.target.value)} />
        </Field>
        <Field label={m.tavan.etiket} htmlFor="asistan-tavan" hint={tavan.degisir ? m.tavan.ipucu : `${m.tavan.ipucu} ${m.tavan.yetki}`}>
          <NumberInput id="asistan-tavan" inputMode="numeric" value={aylik} disabled={!tavan.degisir} onChange={(e) => setAylik(e.target.value)} />
        </Field>
      </div>
      <p className="text-[13px] leading-5 text-ink-mute">{m.sure}</p>
      <div>
        <Button onClick={kaydet} disabled={pending}>
          {pending ? m.kaydediliyor : m.kaydet}
        </Button>
      </div>
    </div>
  );
}
