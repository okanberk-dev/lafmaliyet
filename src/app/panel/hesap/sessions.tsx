"use client";

import { LogOut, MonitorSmartphone } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { hesapMetin } from "@/app/panel/hesap/hesap-metin";
import { useMetin } from "@/components/dil/dil-saglayici";
import { ConfirmPasswordDialog } from "@/components/panel/confirm-password-dialog";
import { Button } from "@/components/ui/button";
import { CardContent, CardHeader } from "@/components/ui/card";
import { signOutOtherSessions } from "@/server/actions/auth";

/**
 * Oturumlar: başka cihazda (kasa bilgisayarı, tablet, kaybolan telefon) açık kalmış oturumları parolayı değiştirmeden
 * kapatır. Bu cihaz açık kalır; o cihazların "bilinen cihaz" kaydı da geçersiz olur. `claude`: etkin bir Claude
 * bağlantısı var (o da kapanır).
 */
export function SessionsCard({ claude = false }: { claude?: boolean }) {
  const m = useMetin(hesapMetin);
  const CLAUDE_NOTE = m.oturumNotu.claude;
  const [asking, setAsking] = useState(false);
  return (
    <>
      <CardHeader
        icon={<MonitorSmartphone />}
        title={m.oturum.baslik}
        description={m.oturum.aciklama}
      />
      <CardContent>
        <Button variant="secondary" onClick={() => setAsking(true)} className="w-full sm:w-auto">
          <LogOut size={16} /> {m.oturum.kapat}
        </Button>
      </CardContent>
      {asking ? (
        <ConfirmPasswordDialog
          title={m.oturum.soru}
          description={`${m.oturum.butunCihazlar}${claude ? ` ${CLAUDE_NOTE}` : ""}`}
          confirmLabel={m.oturum.oturumlariKapat}
          onClose={() => setAsking(false)}
          onConfirm={async (password) => {
            const res = await signOutOtherSessions(password);
            if (!res.ok) return res.error;
            toast.success(m.oturum.kapatildi);
            setAsking(false);
            return null;
          }}
        />
      ) : null}
    </>
  );
}
