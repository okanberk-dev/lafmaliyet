"use client";

import { CreditCard } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { TILL_DEVICES, type TillDevice, type TillDeviceSetting, TURKIYE_TILL_DEVICES } from "@/lib/branch-settings/groups";
import { saveTillDevice } from "@/server/actions/branch-settings";
import type { BranchSettingView } from "@/server/branch-settings-view";

/**
 * Şube ayarları › Banka POS ve yazarkasa (şube ayarı kasa.cihaz; docs/SUBE.md › Şube başına ayarlar): cihaz şubenin
 * kendisinin, "Diğer şubeyle aynı" yok. Kasa raporu e-postasının yazarkasa başlığı ("Pavo · sicil AB123"), akşam
 * hatırlatmasının "gün sonu fişi" metni ve AsilPOS cihazı henüz göndermediyse fotoğraf okuması bunu kullanır. Boşken her
 * şey bugünkü gibi.
 *
 * `yazarkasa` (KP-10; src/lib/sube-tipi.ts TIPLI_AYAR_KARTLARI.kasaCihazi, Türkiye): Türkiye şubesinde kart bugünkü gibi.
 * Ülkesi TR olmayan şubede kart "Banka POS" adıyla durur: Türkiye'nin yazarkasaları (Pavo, TokenX, Beko) seçenekte yok
 * (kayıtlıysa görünür kalır), "Başka bir cihaz" ve "Belirtilmedi" kalır; metinler yazarkasa demez, banka alanının örneği
 * (Türk bankası) yok
 */
export function TillDeviceCard({ view, asilpos, yazarkasa }: { view: BranchSettingView<TillDeviceSetting>; asilpos: boolean; yazarkasa: boolean }) {
  const [device, setDevice] = useState<TillDevice | "">(view.value.device ?? "");
  const [registerNo, setRegisterNo] = useState(view.value.registerNo ?? "");
  const [bank, setBank] = useState(view.value.bank ?? "");
  const [pending, start] = useActionTransition();
  const dirty = device !== (view.value.device ?? "") || registerNo.trim() !== (view.value.registerNo ?? "") || bank.trim() !== (view.value.bank ?? "");
  const devices = yazarkasa ? TILL_DEVICES : TILL_DEVICES.filter((d) => !TURKIYE_TILL_DEVICES.includes(d.id) || d.id === view.value.device);
  const title = yazarkasa ? "Banka POS ve yazarkasa" : "Banka POS";

  function save() {
    start(async () => {
      const res = await saveTillDevice({ branchId: view.branchId, device: device || null, registerNo: registerNo.trim() || null, bank: bank.trim() || null });
      if (!res.ok) return void toast.error(res.error);
      setRegisterNo(res.data.registerNo ?? "");
      setBank(res.data.bank ?? "");
      toast.success(`${title} kaydedildi`);
    });
  }

  return (
    <Card id="cihaz" className="scroll-mt-20">
      <CardHeader
        icon={<CreditCard />}
        title={title}
        description={
          yazarkasa
            ? "Şubenin banka POS'u, yazarkasanın sicil numarası ve bankası. Kasa raporu e-postasında yazarkasa bölümünün başlığında görünür."
            : "Şubenin banka POS'u, cihazın seri numarası ve bankası. Kasa raporu e-postasında görünür."
        }
      />
      <div className="space-y-3 px-5 pb-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Cihaz"
            htmlFor="cihaz-tur"
            hint={
              yazarkasa
                ? asilpos
                  ? "Boşsa AsilPOS'un gönderdiği cihaz (gelmediyse Pavo)"
                  : "Kasa raporu e-postasının yazarkasa başlığında görünür"
                : asilpos
                  ? "Boşsa AsilPOS'un gönderdiği cihaz"
                  : "Kasa raporu e-postasında görünür"
            }
          >
            <Select id="cihaz-tur" value={device} onChange={(e) => setDevice(e.target.value as TillDevice | "")} className="pointer-coarse:h-12">
              <option value="">Belirtilmedi</option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={yazarkasa ? "Yazarkasa sicil no" : "Cihazın seri no"} htmlFor="cihaz-sicil" hint={yazarkasa ? "Cihazın arkasında ya da Z fişinin başında" : "Cihazın arkasında ya da gün sonu fişinin başında"}>
            <Input id="cihaz-sicil" value={registerNo} onChange={(e) => setRegisterNo(e.target.value)} maxLength={40} autoComplete="off" spellCheck={false} className="pointer-coarse:h-12" />
          </Field>
          <Field label="Bankası" htmlFor="cihaz-banka" hint="İsteğe bağlı" className="sm:col-span-2">
            <Input id="cihaz-banka" value={bank} onChange={(e) => setBank(e.target.value)} maxLength={60} autoComplete="off" placeholder={yazarkasa ? "ör. Garanti BBVA" : undefined} className="pointer-coarse:h-12" />
          </Field>
        </div>
        <Button onClick={save} disabled={pending || !dirty} className="max-sm:w-full">
          {pending ? "Kaydediliyor…" : "Kaydet"}
        </Button>
      </div>
    </Card>
  );
}
