import { z } from "zod";

import { WITHHOLDINGS } from "@/lib/bordro/stopaj";

/*
 * Sabit giderin tamamı (satır ve "şu aydan itibaren" değişiklikleri), karşılaştırmak ve Geri al'da eski hâlini yazmak için:
 * asistanın kartı gördüğü kaydı bununla taşır, actions/costs.ts yazımdan hemen önce kilit altında aynı işlevle okuyup
 * karşılaştırır. Alanların ve sürümlerin sırası sabittir, karşılaştırma metinle yapılır
 */

const ay = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const bolum = z.enum(["personel", "faturalar", "kira", "genel"]);
const donem = z.enum(["aylik", "gunluk", "haftalik", "yillik"]);

export const zGiderKaydi = z.object({
  name: z.string(),
  section: bolum,
  period: donem,
  amount: z.number(),
  note: z.string().nullable(),
  vatRate: z.number().nullable(),
  startMonth: ay.nullable(),
  endMonth: ay.nullable(),
  taxDoc: z.enum(["fatura", "belgeli", "yok", "bordro"]).nullable(),
  taxWithholding: z.enum(WITHHOLDINGS).nullable(),
  officialAmount: z.number().nullable(),
  officialBasis: z.enum(["brut", "net"]).nullable(),
  landlordType: z.enum(["sahis", "sirket"]).nullable(),
  prorate: z.boolean(),
  branchId: z.string().nullable(),
  panelGroup: z.enum(["kira", "personel", "reklam", "diger"]).nullable(),
  rentStopajItem: z.boolean().nullable(),
  surumler: z.array(z.object({ fromMonth: ay, period: donem, amount: z.number() })).max(240),
});
export type GiderKaydi = z.output<typeof zGiderKaydi>;

export function giderKaydi(row: Omit<GiderKaydi, "surumler">, surumler: readonly GiderKaydi["surumler"][number][]): GiderKaydi {
  return zGiderKaydi.parse({ ...row, surumler: [...surumler].sort((a, b) => a.fromMonth.localeCompare(b.fromMonth)) });
}

export const ayniGiderKaydi = (a: GiderKaydi, b: GiderKaydi): boolean => JSON.stringify(zGiderKaydi.parse(a)) === JSON.stringify(zGiderKaydi.parse(b));

/** Kalemin verilen ayda geçerli tutarı ve dönemi */
export function giderTutari(k: Pick<GiderKaydi, "period" | "amount" | "surumler">, month: string): { period: GiderKaydi["period"]; amount: number } {
  const v = [...k.surumler].reverse().find((x) => x.fromMonth <= month);
  return v ? { period: v.period, amount: v.amount } : { period: k.period, amount: k.amount };
}
