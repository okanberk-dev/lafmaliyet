"use client";

import { ReceiptText } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form";
import { KIMLIK_KASA_SURUMU, kasaKimlikAlir } from "@/lib/asilpos/baglanti-kimlik";
import { BRANCH_IDENTITY_FIELDS, BRANCH_IDENTITY_MAX, type BranchIdentitySetting } from "@/lib/branch-settings/groups";
import { saveBranchIdentity } from "@/server/actions/branch-settings";

type Form = Record<keyof BranchIdentitySetting, string>;

const toForm = (v: BranchIdentitySetting): Form => ({ isletme: v.isletme ?? "", adres: v.adres ?? "", telefon: v.telefon ?? "", fisUst: v.fisUst ?? "", fisAlt: v.fisAlt ?? "" });

/**
 * Şube ayarları › İşletme adı ve fiş (şube ayarı sube.kimlik; TUT-1 PR-4, docs/ASILPOS.md › Kimlik): AsilPOS kasasının
 * fişinde ve başlığında görünen ad, adres, telefon, fiş üstü ve fiş altı tek yerden. AsilPOS 0.14.0 ve üstü kasa en geç 10
 * dakikada alır; dolu alan kasada kilitli görünür, boş alan kasanın kendi ayarında kalır. Kasanın bildirdiği sürüm
 * (`kasaSurum`) 0.14.0'dan eskiyse kart "bu kasa sürümü almaz" der. Tuzla ve Marina aynı kart, ayrı değer
 */
export function BranchIdentityCard({ branchId, branchName, value, asilpos, kasaSurum = null }: { branchId: string; branchName: string; value: BranchIdentitySetting; asilpos: boolean; kasaSurum?: string | null }) {
  const alir = asilpos ? kasaKimlikAlir(kasaSurum) : null;
  const [saved, setSaved] = useState<Form>(toForm(value));
  const [form, setForm] = useState<Form>(saved);
  const [pending, start] = useActionTransition();
  const dirty = BRANCH_IDENTITY_FIELDS.some((k) => form[k].trim() !== saved[k].trim());
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function save() {
    start(async () => {
      const or = (v: string) => (v.trim() ? v : null);
      const res = await saveBranchIdentity({ branchId, isletme: or(form.isletme), adres: or(form.adres), telefon: or(form.telefon), fisUst: or(form.fisUst), fisAlt: or(form.fisAlt) });
      if (!res.ok) return void toast.error(res.error);
      const next = toForm(res.data.value);
      setSaved(next);
      setForm(next);
      if (!res.data.changed) return void toast.success("Değişiklik yok");
      toast.success(alir === false ? `${branchName}: işletme adı ve fiş kaydedildi; kasa güncellenince alır` : `${branchName}: işletme adı ve fiş kaydedildi; kasa en geç 10 dakikada alır`);
    });
  }

  const id = (k: string) => `kimlik-${k}`;
  return (
    <Card id="kimlik" className="scroll-mt-20">
      <CardHeader
        icon={<ReceiptText />}
        title="İşletme adı ve fiş"
        description={`${branchName} kasasının fişinde ve başlığında görünen ad, adres, telefon ve fiş yazıları. Doldurulan alan kasada değiştirilemez, buradan değişir; boş bırakılan alan kasanın kendi ayarında kalır.`}
      />
      <div className="space-y-3 px-5 pb-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="İşletme adı" htmlFor={id("isletme")} hint="Fişin ve kasanın başlığında">
            <Input id={id("isletme")} value={form.isletme} onChange={set("isletme")} maxLength={BRANCH_IDENTITY_MAX.isletme} autoComplete="off" placeholder="ör. L'Affogato" className="pointer-coarse:h-12" />
          </Field>
          <Field label="Telefon" htmlFor={id("telefon")} hint="Fişte adresin altında">
            <Input id={id("telefon")} value={form.telefon} onChange={set("telefon")} maxLength={BRANCH_IDENTITY_MAX.telefon} inputMode="tel" autoComplete="off" className="pointer-coarse:h-12" />
          </Field>
          <Field label="Adres" htmlFor={id("adres")} className="sm:col-span-2">
            <Input id={id("adres")} value={form.adres} onChange={set("adres")} maxLength={BRANCH_IDENTITY_MAX.adres} autoComplete="off" className="pointer-coarse:h-12" />
          </Field>
          <Field label="Fiş üstü" htmlFor={id("fisUst")} hint="Adın altında; birkaç satır olabilir">
            <Textarea id={id("fisUst")} value={form.fisUst} onChange={set("fisUst")} maxLength={BRANCH_IDENTITY_MAX.fisUst} rows={3} />
          </Field>
          <Field label="Fiş altı" htmlFor={id("fisAlt")} hint="Fişin sonunda; birkaç satır olabilir">
            <Textarea id={id("fisAlt")} value={form.fisAlt} onChange={set("fisAlt")} maxLength={BRANCH_IDENTITY_MAX.fisAlt} rows={3} />
          </Field>
        </div>
        {asilpos ? null : <p className="text-sm text-ink-mute">Bu şubede AsilPOS kasası yok: değerler kasa kurulunca gider.</p>}
        {alir === false ? (
          <p className="text-sm text-ink-mute">
            Bu kasa sürümü ({kasaSurum}) bu alanları almaz, fişi değişmez: AsilPOS {KIMLIK_KASA_SURUMU} ve üstü gerekir. Kasa güncellenince kaydedilen değerler kendiliğinden gider.
          </p>
        ) : null}
        <Button onClick={save} disabled={pending || !dirty} className="max-sm:w-full">
          {pending ? "Kaydediliyor…" : "Kaydet"}
        </Button>
      </div>
    </Card>
  );
}
