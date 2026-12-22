// Yöneticinin şube kapsamının bekleyen işaretleri (tests/yonetici-kapsami-kaynak.test.ts; docs/ROLLER.md › Şubelerle sınırlı
// yönetici). Kapsamlı yöneticiye açılan her dilim kendi dosyalarını buradan siler ya da sayısını azaltır; sayı yalnız
// azalabilir. Bütün işler bitince listeler boştur. Yeni kod işaretsiz deyim ekleyemez.
// Üretim: dilim başında bir kez (S2), sonra elle azaltılır.

/** T2: dosya başına işaretsiz serbest deyim sayısı (isAdmin, role === "admin", şubesiz okuma…) */
export const BEKLEYEN_ISARETLER: Readonly<Record<string, number>> = {
  "src/server/actions/assistant-ops.ts": 1,
  "src/server/actions/auth.ts": 2,
  "src/server/actions/mcp.ts": 1,
  "src/server/actions/notifications.ts": 5,
  "src/server/asilpos/acilis-route.ts": 1,
  "src/server/asilpos/categories.ts": 1,
  "src/server/asilpos/devir.ts": 1,
  "src/server/asilpos/gun-fotografi.ts": 2,
  "src/server/asilpos/kurulum.ts": 1,
  "src/server/asilpos/menu-rapor.ts": 1,
  "src/server/asilpos/menu.ts": 1,
  "src/server/asilpos/products.ts": 1,
  "src/server/asilpos/status.ts": 2,
  "src/server/asilpos/stok-belgesi.ts": 1,
  "src/server/asilpos/stok-girisi.ts": 2,
  "src/server/auth/dal.ts": 3,
  "src/server/backup/restore.ts": 1,
  "src/server/bell/kasa.ts": 3,
  "src/server/bell/ops.ts": 8,
  "src/server/mcp/store.ts": 2,
  "src/server/notify/digest.ts": 1,
  "src/server/yonetici-hesaplari.ts": 2,
  "src/lib/asilpos/card-expenses.ts": 1,
  "src/lib/asilpos/kurulum.ts": 2,
  "src/lib/backup/format.ts": 1,
  "src/lib/bell-failed.ts": 1,
  "src/lib/branch-features.ts": 2,
  "src/lib/branch-view.ts": 4,
  "src/lib/karaoke/staff-mail.ts": 3,
  "src/lib/menu/branches.ts": 1,
  "src/lib/notify-recipients.ts": 1,
  "src/lib/perakende/magaza-bildirim.ts": 1,
  "src/lib/roles.ts": 12,
  "src/lib/staff-errors.ts": 2,
  "src/lib/yabanci-rapor.ts": 1,
  "src/lib/yonetici-kapsami.ts": 3,
  "src/components/panel/live/alert-center.tsx": 3,
  "src/components/panel/live/device-alerts.tsx": 2,
  "src/components/panel/live/prefs.ts": 1,
  "src/components/panel/nav.ts": 3,
  "src/components/panel/notifications.tsx": 1,
  "src/components/panel/profile-menu.tsx": 1,
  "src/components/panel/sidebar.tsx": 1,
  "src/components/panel/top-actions.tsx": 1,
  "src/app/api/panel/pos/baglanti/route.ts": 1,
  "src/app/api/yedek/kayitli/route.ts": 1,
  "src/app/api/yedek/route.ts": 1,
  "src/app/menu/page.tsx": 1,
  "src/app/panel/hesap/page.tsx": 3,
  "src/app/panel/layout.tsx": 2
};

/** T3: dosya başına işaretsiz "Tümü" karşılaştırması (=== ALL_BRANCHES, !== ALL_BRANCHES) */
export const BEKLEYEN_KISKAC: Readonly<Record<string, number>> = {};

/** T4: DEFAULT_BRANCH_ID geçen dosyalar (kapsamlı yöneticide yazımın varsayılanı kapsamVarsayilani olmalı) */
export const BEKLEYEN_VARSAYILAN_SUBE: readonly string[] = [
  "src/app/panel/ayarlar/impact.ts",
  "src/app/panel/komisyonlar/page.tsx",
  "src/app/panel/personel/avans/page.tsx",
  "src/app/panel/personel/belgeler/page.tsx",
  "src/app/panel/personel/page.tsx",
  "src/app/panel/satislar/page.tsx",
  "src/app/panel/sayim/logic.ts",
  "src/app/panel/zayi/page.tsx",
  "src/lib/asilpos/personel.ts",
  "src/lib/asilpos/sales.ts",
  "src/lib/audio-output.ts",
  "src/lib/branch-features.ts",
  "src/lib/branch-settings/groups.ts",
  "src/lib/branch-settings/rules.ts",
  "src/lib/branches.ts",
  "src/lib/calc/ay-sonu.ts",
  "src/lib/calc/engine/model.ts",
  "src/lib/calc/icgoruler.ts",
  "src/lib/calc/legal-lock.ts",
  "src/lib/cash-month.ts",
  "src/lib/cash-report.ts",
  "src/lib/cash-requests.ts",
  "src/lib/closed-days.ts",
  "src/lib/commission/report.ts",
  "src/lib/kiyas.ts",
  "src/lib/menu/site-aynasi.ts",
  "src/lib/parasut/accounts.ts",
  "src/lib/pos/tills.ts",
  "src/lib/prices/branch.ts",
  "src/lib/same-branches.ts",
  "src/lib/yonetici-kapsami.ts",
  "src/server/actions/cash-report.ts",
  "src/server/actions/commission.ts",
  "src/server/bell/kasa.ts",
  "src/server/branch-scope.ts",
  "src/server/cash/late-chain.ts",
  "src/server/data/asilpos-sales.ts",
  "src/server/data/cash-out-requests.ts",
  "src/server/data/cash-reports.ts",
  "src/server/data/commission.ts",
  "src/server/data/dataset.ts",
  "src/server/data/modpos-day.ts",
  "src/server/data/waste-requests.ts",
  "src/server/db/schema/entegrasyon-bildirim.ts",
  "src/server/db/schema/temel.ts",
  "src/server/modpos/fallback.ts",
  "src/server/pos/tills.ts",
  "src/server/staff-requests/branch.ts",
  "src/server/waste/core.ts"
];

/** T9: SUBESIZ_SINIF'te sınıfı yazılmamış şubesi boş olabilen sütunlar (kayıtsız G sayılır) */
export const BEKLEYEN_SUBESIZ: readonly string[] = [];

/** T10: G tablolarına yazan, genelYazimRet çağırmayan eylem dosyaları */
export const BEKLEYEN_GENEL: readonly string[] = [
  "src/server/actions/reminders.ts"
];

/** T11: isteğin tutucusunu kurmayan (attempt ya da tutucuyla ile sarılmamış) dışa açık sunucu eylemleri */
export const BEKLEYEN_TUTUCU: readonly string[] = [
  "src/server/actions/assistant-ops.ts#cancelAssistantOp",
  "src/server/actions/assistant-ops.ts#confirmAssistantOp",
  "src/server/actions/assistant-ops.ts#readAssistantOp",
  "src/server/actions/assistant-ops.ts#undoAssistantOp",
  "src/server/actions/parasut.ts#suggestProductLinksAi",
  "src/server/actions/site-links.ts#testSiteLinks",
  "src/server/actions/site-menu.ts#loadSiteMenuChoices",
  "src/server/actions/site-orders.ts#advanceSiteOrder",
  "src/server/actions/table-calls.ts#ackTableCall",
  "src/server/actions/yonetim-hesap.ts#konsolParolaDegistir"
];
