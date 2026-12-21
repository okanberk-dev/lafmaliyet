import { ShieldCheck } from "lucide-react";

import { CardContent } from "@/components/ui/card";
import { OP_META } from "@/lib/assistant/op-contract";
import { isOpName } from "@/lib/assistant/op-specs";
import { HAFIZA_MAX } from "@/lib/assistant/hafiza";
import { STANDING_MAX_ACTIVE, STANDING_MAX_DAYS, STANDING_RUN_LABEL, STANDING_TEMPLATES, STANDING_TOOLS, standingEnd } from "@/lib/assistant/kalici-izin";
import { tillBranches } from "@/lib/branches";
import { dateTimeTR, dateTR } from "@/lib/format";
import { ANA_PARA_BICIMI, subeParasi } from "@/lib/para";
import { todayTR } from "@/lib/reminders";
import { requireAdmin } from "@/server/auth/dal";
import { listMemory } from "@/server/asistan-hafiza";
import { listBranches } from "@/server/branches";
import { listStanding, standingViews } from "@/server/kalici-izin-kayit";

import { AsistanIzinleri, type IzinSatiri } from "./asistan-izinleri";
import { SectionCard } from "./section-card";

const paraEtkili = (tool: string) => isOpName(tool) && OP_META[tool].money;

/**
 * Ayarlar › Asistan: izinler ve hafıza (Asistan 2, AS1-8; docs/ASISTAN-ISLEMLER.md § 1.21). Kalıcı izin varsayılan olarak
 * hiç yoktur: yönetici burada bir işi, günleri ve sınırları seçerek verir; sabah işi o işi izni verenin adına ve onun
 * yetkisiyle önce kuru çalıştırır, sınır içindeyse uygular (Geri al 24 saat), aşarsa yalnız kart bırakır. Her yönetici
 * her izni tek dokunuşla kapatır; izin en çok 90 gün geçerlidir. Hafıza: asistana "hatırla" diye söylenen kısa tercihler
 * (yalnız kişinin kendisi görür ve siler). Yalnız yönetici (Ayarlar sayfası yöneticinin).
 */
export async function AsistanIzinleriCard() {
  const me = await requireAdmin();
  const [rows, memory, branches] = await Promise.all([listStanding(), listMemory(me.id), listBranches()]);
  const views = await standingViews(rows, paraEtkili);
  const izinler: IzinSatiri[] = views.map((v) => {
    const row = rows.find((r) => r.id === v.id)!;
    const para = v.currency ? subeParasi({ currency: v.currency }) : ANA_PARA_BICIMI;
    const end = standingEnd(row);
    return {
      id: v.id,
      mine: v.userId === me.id,
      owner: v.owner,
      label: v.label,
      text: v.text,
      branch: v.branch,
      days: v.days,
      limits: `En çok ${v.maxRecords} kayıt${v.money ? ` · para etkisi en çok ${para.money(v.maxMoney)}` : ""}`,
      until: v.active ? `${dateTR(todayTR(end))} tarihine kadar` : null,
      closed: v.active ? null : `${v.closeReason ?? "Kapandı"} · ${v.closedAt ? dateTimeTR(v.closedAt) : "–"}`,
      active: v.active,
      lastRun: v.lastRun ? { label: STANDING_RUN_LABEL[v.lastRun.status], status: v.lastRun.status, message: v.lastRun.message, when: dateTimeTR(v.lastRun.at) } : null,
      // Kartın bugünkü durumu (bekliyor, yapıldı, süresi doldu, geri alındı) sohbette okunur; yalnız izni verenin
      card: v.userId === me.id && !!v.lastRun?.opId,
    };
  });
  const open = izinler.filter((r) => r.active);
  const mineOpen = open.filter((r) => r.mine).length;
  const summary = open.length ? `${open.length} açık izin${memory.length ? ` · hafızada ${memory.length} kayıt` : ""}` : memory.length ? `İzin yok · hafızada ${memory.length} kayıt` : "İzin yok";
  return (
    <SectionCard
      id="asistan-izinleri"
      icon={<ShieldCheck />}
      title="Asistan: izinler ve hafıza"
      summary={summary}
      description={`Asistan varsayılan olarak hiçbir işi kendiliğinden yapmaz. Burada verdiğiniz izinle seçtiğiniz işi her sabah sizin adınıza ve sizin yetkinizle yapar: önce dener, sınırı aşarsa yazmaz, onayınıza kart bırakır. İzin en çok ${STANDING_MAX_DAYS} gün geçerlidir ve tek dokunuşla kapanır.`}
    >
      <CardContent className="space-y-5">
        <AsistanIzinleri
          izinler={izinler}
          hafiza={memory.map((m) => ({ id: m.id, key: m.key, value: m.value }))}
          hafizaSiniri={HAFIZA_MAX}
          kalanIzin={Math.max(0, STANDING_MAX_ACTIVE - mineOpen)}
          araclar={STANDING_TOOLS.map((tool) => ({ tool, label: STANDING_TEMPLATES[tool].label, branch: STANDING_TEMPLATES[tool].branch, money: paraEtkili(tool) }))}
          subeler={tillBranches(branches).map((b) => ({ id: b.id, name: b.name, simge: subeParasi(b).simge }))}
          anaSimge={ANA_PARA_BICIMI.simge}
        />
      </CardContent>
    </SectionCard>
  );
}
