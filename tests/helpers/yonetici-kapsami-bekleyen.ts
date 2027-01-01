// Yöneticinin şube kapsamının bekleyen işaretleri (tests/yonetici-kapsami-kaynak.test.ts; docs/ROLLER.md › Şubelerle sınırlı
// yönetici). Kapsamlı yöneticiye açılan her dilim kendi dosyalarını buradan siler ya da sayısını azaltır; sayı yalnız
// azalabilir. Bütün işler bitince listeler boştur. Yeni kod işaretsiz deyim ekleyemez.
// Üretim: dilim başında bir kez (S2), sonra elle azaltılır.

/** T2: dosya başına işaretsiz serbest deyim sayısı (isAdmin, role === "admin", şubesiz okuma…) */
export const BEKLEYEN_ISARETLER: Readonly<Record<string, number>> = {};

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
  "src/lib/calc/engine/model-gelir-gider.ts",
  "src/lib/calc/engine/model-personel-sabit.ts",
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
export const BEKLEYEN_GENEL: readonly string[] = [];

/** T11: isteğin tutucusunu kurmayan (attempt ya da tutucuyla ile sarılmamış) dışa açık sunucu eylemleri */
export const BEKLEYEN_TUTUCU: readonly string[] = [];
