/** Hesabım › Şube görünümü kartının metinleri kişinin dilinde (Türkçesi src/lib/branch-view.ts) */

import { ALWAYS_COMPANY_WIDE, BRANCH_VIEW_DESCRIPTION, BRANCH_VIEW_TITLE, lockedViewLine, VIEW_AREAS, type ViewArea, type ViewMode } from "./branch-view";
import { katalog } from "./dil/katalog";

interface AlanMetni {
  label: string;
  help: string;
  modes: Record<ViewMode, string>;
  firmOnly: string | null;
}
export interface GorunumMetinleri {
  baslik: string;
  aciklama: string;
  kilitli: (sube: string) => string;
  alan: Record<ViewArea, AlanMetni>;
  herZaman: readonly { title: string; reason: string }[];
}

const EN_KIP = { sube: "Branch only", firma: "Whole company" } as const;

export const gorunumMetin = katalog<GorunumMetinleri>("şube görünümü", {
  tr: {
    baslik: BRANCH_VIEW_TITLE,
    aciklama: BRANCH_VIEW_DESCRIPTION,
    kilitli: lockedViewLine,
    alan: Object.fromEntries(Object.entries(VIEW_AREAS).map(([k, { label, help, modes, firmOnly }]) => [k, { label, help, modes, firmOnly }])) as Record<ViewArea, AlanMetni>,
    herZaman: ALWAYS_COMPANY_WIDE,
  },
  en: {
    baslik: "Branch view",
    aciklama: "When you choose a branch on the left, should these screens show only that branch or the whole company? The choice is kept only in your account.",
    kilitli: (sube) => `Your account is tied to the ${sube} branch: every screen shows only ${sube}.`,
    alan: {
      odemeler: {
        label: "Payments and invoices",
        help: "Branch only: the branch’s payments and the invoices assigned to it; also in Today, the bell, Overview and email. Company-wide payments and invoices follow the Company-wide records setting (default: note only).",
        modes: EN_KIP,
        firmOnly: "Supplier debts without an invoice and unallocated payments belong to the company in every view (in the Whole business section)",
      },
      nakit: {
        label: "Cash plan",
        help: "Branch only: the branch’s cash flow (sales forecast, cash carried over, payments, invoices, salaries, fixed costs); company-wide payments follow the Company-wide records setting (default: a one-line note without amount or name). Tax and social security (SGK) payments are for the whole company: they appear in All branches.",
        modes: EN_KIP,
        firmOnly: "The opening balance, tax and SGK payments belong to the company in every view",
      },
      tutarlilik: {
        label: "Consistency",
        help: "Branch only: the branch’s sales and Z report, recipe usage, stock count and waste; purchases only from invoices assigned to the branch.",
        modes: EN_KIP,
        firmOnly: "Findings belong to the company (they have no branch): the branch view shows only their number, the list is in All branches",
      },
      tedarikciler: {
        label: "Supplier balances",
        help: "Branch only: the branch’s invoices, the payments made for them and payments from the branch’s till; company-wide invoices and debt without an invoice follow the Company-wide records setting (default: number only).",
        modes: EN_KIP,
        firmOnly: null,
      },
      stok_degeri: {
        label: "Stock value (FIFO)",
        help: "Branch only: with the batches from invoices assigned to the branch (company-wide invoices follow the Company-wide records setting); the stock count amount, the Settings preview and the Stock sheet of the export.",
        modes: EN_KIP,
        firmOnly: null,
      },
      komisyon: {
        label: "Commission and payouts",
        help: "Branch only: the branch’s share is the main view; the company’s report follows the Company-wide records setting (default: note only); also the Payouts row in Today.",
        modes: EN_KIP,
        firmOnly: null,
      },
      karsilastirma: {
        label: "Branches side by side",
        help: "Branch comparison, Labour / revenue and Today’s Day by branch card: only the chosen branch, or all branches side by side.",
        modes: { sube: "Chosen branch only", firma: "Side by side" },
        firmOnly: null,
      },
      ortak_gider: {
        label: "Company-wide records",
        help: "Note only: company-wide records (payments, invoices, expenses, fixed costs and investments without a branch) aren’t part of this branch’s list, total or count; they become a one-line note in Payments, Invoices, Suppliers, Cash plan, Income & expenses and Overview (they appear in All branches; no amount or name). Show with amounts: company-wide records have their own row on the branch’s screen, with a Company-wide share (information) row and their amounts. The branch’s profit is the same in both modes.",
        modes: { sube: "Note only", firma: "Show with amounts" },
        firmOnly: null,
      },
    },
    herZaman: [
      { title: "Full backup", reason: "A backup that can be restored needs the whole database (shared tables and the links between them)." },
      {
        title: "Tax and SGK: the Tax screen, the tax reminders and SGK in Payments, in the cash plan",
        reason: "The tax return is filed with the company’s single tax number; it isn’t split by branch (the Tax screen is an estimate, your accountant files the return).",
      },
      { title: "Opening cash balance", reason: "It is the company’s account and money." },
      { title: "Paraşüt sync", reason: "It works per account; a shared account says “whole account”." },
      { title: "Ingredient prices, menu, recipes, supplier records", reason: "Data shared by the branches." },
      { title: "Checks before deleting", reason: "They protect the records; they don’t appear as data on any screen." },
      { title: "Sold out, app orders, table calls", reason: "The website doesn’t send the branch; until it does, it says “All branches”." },
      {
        title: "Morning and weekly emails to the company",
        reason: "The recipient is the company itself; a recipient tied to a branch gets the email of that branch. The accounting package download is for the chosen branch.",
      },
      { title: "Consistency findings and purchase quantities entered by hand", reason: "They have no branch yet; with a branch chosen only their number is shown (“N findings · in All branches”), the list is in All branches." },
    ],
  },
});
