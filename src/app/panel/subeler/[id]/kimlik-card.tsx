"use client";

import { ReceiptText } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form";
import { KIMLIK_KASA_SURUMU, kasaKimlikAlir } from "@/lib/asilpos/baglanti-kimlik";
import { BRANCH_IDENTITY_FIELDS, BRANCH_IDENTITY_MAX, type BranchIdentitySetting } from "@/lib/branch-settings/groups";
import { saveBranchIdentity } from "@/server/actions/branch-settings";

import { ayarMetin } from "./ayar-metin";

type Form = Record<keyof BranchIdentitySetting, string>;

const toForm = (v: BranchIdentitySetting): Form => ({ isletme: v.isletme ?? "", adres: v.adres ?? "", telefon: v.telefon ?? "", fisUst: v.fisUst ?? "", fisAlt: v.fisAlt ?? "" });

/**
 * Şube ayarları › İşletme adı ve fiş (şube ayarı sube.kimlik; TUT-1 PR-4, docs/ASILPOS.md › Kimlik): AsilPOS kasasının
 * fişinde ve başlığında görünen ad, adres, telefon, fiş üstü ve fiş altı tek yerden. AsilPOS 0.14.0 ve üstü kasa en geç 10
 * dakikada alır; dolu alan kasada kilitli görünür, boş alan kasanın kendi ayarında kalır. Kasanın bildirdiği sürüm
 * (`kasaSurum`) 0.14.0'dan eskiyse kart "bu kasa sürümü almaz" der. Tuzla ve Marina aynı kart, ayrı değer
 */
export function BranchIdentityCard({ branchId, branchName, value, asilpos, kasaSurum = null }: { branchId: string; branchName: string; value: BranchIdentitySetting; asilpos: boolean; kasaSurum?: string | null }) {
  const metin = useMetin(ayarMetin);
  const m = metin.kimlik;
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
      if (!res.data.changed) return void toast.success(metin.ortak.degisiklikYok);
      toast.success(alir === false ? m.kaydedildiEski(branchName) : m.kaydedildi(branchName));
    });
  }

  const id = (k: string) => `kimlik-${k}`;
  return (
    <Card id="kimlik" className="scroll-mt-20">
      <CardHeader
        icon={<ReceiptText />}
        title={m.baslik}
        description={m.aciklama(branchName)}
      />
      <div className="space-y-3 px-5 pb-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={m.isletme} htmlFor={id("isletme")} hint={m.isletmeIpucu}>
            <Input id={id("isletme")} value={form.isletme} onChange={set("isletme")} maxLength={BRANCH_IDENTITY_MAX.isletme} autoComplete="off" placeholder={m.isletmeOrnek} className="pointer-coarse:h-12" />
          </Field>
          <Field label={m.telefon} htmlFor={id("telefon")} hint={m.telefonIpucu}>
            <Input id={id("telefon")} value={form.telefon} onChange={set("telefon")} maxLength={BRANCH_IDENTITY_MAX.telefon} inputMode="tel" autoComplete="off" className="pointer-coarse:h-12" />
          </Field>
          <Field label={m.adres} htmlFor={id("adres")} className="sm:col-span-2">
            <Input id={id("adres")} value={form.adres} onChange={set("adres")} maxLength={BRANCH_IDENTITY_MAX.adres} autoComplete="off" className="pointer-coarse:h-12" />
          </Field>
          <Field label={m.fisUst} htmlFor={id("fisUst")} hint={m.fisUstIpucu}>
            <Textarea id={id("fisUst")} value={form.fisUst} onChange={set("fisUst")} maxLength={BRANCH_IDENTITY_MAX.fisUst} rows={3} />
          </Field>
          <Field label={m.fisAlt} htmlFor={id("fisAlt")} hint={m.fisAltIpucu}>
            <Textarea id={id("fisAlt")} value={form.fisAlt} onChange={set("fisAlt")} maxLength={BRANCH_IDENTITY_MAX.fisAlt} rows={3} />
          </Field>
        </div>
        {asilpos ? null : <p className="text-sm text-ink-mute">{m.kasaYok}</p>}
        {alir === false ? (
          <p className="text-sm text-ink-mute">{m.eskiKasa(kasaSurum, KIMLIK_KASA_SURUMU)}</p>
        ) : null}
        <Button onClick={save} disabled={pending || !dirty} className="max-sm:w-full">
          {pending ? metin.ortak.kaydediliyor : metin.ortak.kaydet}
        </Button>
      </div>
    </Card>
  );
}
