import { katalog } from "./dil/katalog";

/** Şube görünümü çipinin alana özgü sözleri ve işletme geneli kayıt notları (src/lib/branch-view.ts, src/lib/upcoming-scope.ts) */
export const gorunumCipEkMetin = katalog("şube görünümü çipi (alanlar)", {
  tr: {
    odemelerFirmanin: "Faturasız cari borç ve dağıtılmamış ödeme her görünümde firmanın (İşletme geneli bölümünde)",
    nakitFirmanin: "Açılış bakiyesi, vergi ve SGK ödemeleri her görünümde firmanın",
    tutarlilikFirmanin: "Bulgular firmanın (şube sütunu yok): şube görünümünde yalnız sayısı, liste Tümü'de",
    yanYanaGoster: "Şubeleri yan yana göster",
    yanYana: (sube: string) => `Şubeler yan yana · ${sube} seçili`,
    ortakYalnizNot: (sube: string) => `${sube} görünümü · işletme geneli kayıtlar yalnız not`,
    tutarlaGoster: "Tutarla göster",
    ortakTutarla: (sube: string) => `İşletme geneli kayıtlar tutarıyla · ${sube} seçili`,
    yalnizNot: "Yalnız not",
    subesiSecilmemis: (n: number) => `${n} faturanın şubesi seçilmemiş`,
  },
  en: {
    odemelerFirmanin: "Supplier debts without an invoice and unallocated payments belong to the company in every view (in the Whole business section)",
    nakitFirmanin: "The opening balance, tax and SGK payments belong to the company in every view",
    tutarlilikFirmanin: "Findings belong to the company (they have no branch): the branch view shows only their number, the list is under All branches",
    yanYanaGoster: "Show the branches side by side",
    yanYana: (sube) => `Branches side by side · ${sube} chosen`,
    ortakYalnizNot: (sube) => `${sube} view · whole-business records as a note only`,
    tutarlaGoster: "Show with amounts",
    ortakTutarla: (sube) => `Whole-business records with amounts · ${sube} chosen`,
    yalnizNot: "Note only",
    subesiSecilmemis: (n) => `${n} ${n === 1 ? "invoice has" : "invoices have"} no branch chosen`,
  },
});
