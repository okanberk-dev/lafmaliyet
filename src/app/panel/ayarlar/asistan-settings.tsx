"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, NumberInput, Select } from "@/components/ui/form";
import { ToggleRow } from "@/components/ui/toggle-row";
import { parseNumberTR } from "@/lib/calc/expr";
import { num } from "@/lib/format";
import { updateAsistanSes } from "@/server/actions/asistan-ses";

/** Ayardaki roller (personel seçenekte yok: asistan personele hiçbir koşulda açılmaz) */
const ROLLER = [
  { id: "admin", ad: "Yönetici" },
  { id: "manager", ad: "Müdür (yalnız kendi şubesi)" },
  { id: "accountant", ad: "Muhasebeci" },
] as const;

type Rol = (typeof ROLLER)[number]["id"];

export interface AsistanAyarFormu {
  enabled: boolean;
  deneme: boolean;
  denemeSubesi: string | null;
  roller: Rol[];
  gunlukSinir: number;
  mikrofon: boolean;
  binKrediUsd: number | null;
  isletmeAdi: string;
}

/**
 * Ayarlar › Asistan: aç / kapat (dokununca kaydedilir) ve öteki alanlar (Kaydet ile). Yalnız yönetici. Deneme modunda
 * asistanı yalnız yönetici ve yalnız deneme şubesinin kapsamında kullanır; deneme kapalıyken seçilen roller.
 */
export function AsistanSettingsForm({ initial, subeler }: { initial: AsistanAyarFormu; subeler: { id: string; name: string }[] }) {
  const [saved, setSaved] = useState(initial);
  const [deneme, setDeneme] = useState(initial.deneme);
  const [sube, setSube] = useState(initial.denemeSubesi ?? "");
  const [roller, setRoller] = useState<Rol[]>(initial.roller);
  const [sinir, setSinir] = useState(String(initial.gunlukSinir));
  const [mikrofon, setMikrofon] = useState(initial.mikrofon);
  const [kur, setKur] = useState(initial.binKrediUsd === null ? "" : num(initial.binKrediUsd, 4));
  const [ad, setAd] = useState(initial.isletmeAdi);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [pending, start] = useActionTransition();

  function gonder(next: AsistanAyarFormu, geriAl?: () => void) {
    start(async () => {
      const res = await updateAsistanSes(next);
      if (!res.ok) {
        geriAl?.();
        return void toast.error(res.error);
      }
      const d = res.data;
      setSaved({ ...d, roller: d.roller as Rol[] });
      setEnabled(d.enabled);
      toast.success(`Asistan ${d.enabled ? "açık" : "kapalı"}`, { description: d.deneme ? "Deneme modu: yalnız yönetici" : `Günde en çok ${d.gunlukSinir} görüşme` });
    });
  }

  function formDegeri(): AsistanAyarFormu | null {
    const gunlukSinir = Number(sinir.trim());
    if (!sinir.trim() || !Number.isInteger(gunlukSinir) || gunlukSinir < 1 || gunlukSinir > 100) {
      toast.error("Günlük görüşme sınırı: 1 ile 100 arası bir tam sayı yazın");
      return null;
    }
    const binKrediUsd = kur.trim() ? parseNumberTR(kur) : null;
    if (kur.trim() && (binKrediUsd === null || binKrediUsd <= 0)) {
      toast.error("Kredi oranı: sıfırdan büyük bir sayı yazın ya da boş bırakın");
      return null;
    }
    if (!deneme && roller.length === 0) {
      toast.error("En az bir rol seçin");
      return null;
    }
    return { enabled, deneme, denemeSubesi: sube || null, roller: roller.length ? roller : ["admin"], gunlukSinir, mikrofon, binKrediUsd, isletmeAdi: ad.trim() };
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
        title="Asistan"
        description="Panelde sesli ve yazılı asistan. Kapalıyken uçlar yoktur, hiçbir istek ses hizmetine gitmez."
        label="Asistan"
        checked={enabled}
        onChange={acKapa}
        disabled={pending}
      />
      <ToggleRow
        title="Deneme modu"
        description="Açıkken asistanı yalnız yönetici kullanır ve yalnız seçilen deneme şubesinin rakamlarını okur."
        label="Deneme modu"
        checked={deneme}
        onChange={setDeneme}
        disabled={pending}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Deneme şubesi" htmlFor="asistan-deneme-sube" hint={deneme && !sube ? "Deneme modunda asistan bu seçilmeden açılmaz." : undefined}>
          <Select id="asistan-deneme-sube" value={sube} onChange={(e) => setSube(e.target.value)} disabled={pending}>
            <option value="">Seçilmedi</option>
            {subeler.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Kişi başı günlük görüşme" htmlFor="asistan-sinir" hint="Sınır dolunca o gün yeni görüşme başlamaz.">
          <NumberInput id="asistan-sinir" inputMode="numeric" value={sinir} onChange={(e) => setSinir(e.target.value)} />
        </Field>
      </div>
      <fieldset className="space-y-1" disabled={pending}>
        <legend className="text-[13px] font-medium text-ink-soft">Deneme kapalıyken kullanabilecek roller</legend>
        <div className="flex flex-wrap gap-x-5">
          {ROLLER.map((r) => (
            <Checkbox key={r.id} label={r.ad} checked={roller.includes(r.id)} onChange={(e) => rolDegistir(r.id, e.target.checked)} />
          ))}
        </div>
        <p className="text-xs text-ink-mute">Personel asistanı hiçbir koşulda kullanamaz.{deneme ? " Deneme modu açıkken bu seçim uygulanmaz." : ""}</p>
      </fieldset>
      <ToggleRow
        title="Mikrofon"
        description="Kapalıyken yalnız yazılı sohbet. Açıkken kişi sesli de konuşabilir (ses kaydı saklanmaz)."
        label="Mikrofon"
        checked={mikrofon}
        onChange={setMikrofon}
        disabled={pending}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="İşletmenin adı (asistan söyler)" htmlFor="asistan-isletme" hint='Boşsa asistan "işletmeniz" der.'>
          <Input id="asistan-isletme" value={ad} maxLength={80} onChange={(e) => setAd(e.target.value)} />
        </Field>
        <Field label="1.000 kredinin USD karşılığı" htmlFor="asistan-kur" hint="Aylık maliyetin dolar tahmini için (ElevenLabs planınızdan).">
          <NumberInput id="asistan-kur" inputMode="decimal" value={kur} placeholder="ör. 0,22" onChange={(e) => setKur(e.target.value)} />
        </Field>
      </div>
      <p className="text-[13px] leading-5 text-ink-mute">Görüşme başına en çok süre 10 dakika (ajanın ayarı; değiştirilemez).</p>
      <div>
        <Button onClick={kaydet} disabled={pending}>
          {pending ? "Kaydediliyor…" : "Kaydet"}
        </Button>
      </div>
    </div>
  );
}
