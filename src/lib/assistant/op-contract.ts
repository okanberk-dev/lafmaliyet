/*
 * Asistan 2'nin işlem sözleşmesi, saf yarısı (docs/planlar/asistan-2.md §4.1, AS1-1). Her işlemin üst bilgisi TEK yerde:
 * risk sınıfı, şube kapsamı, kimin açabileceği, hangi sunucu eylemini çağırdığı (iş kuralı orada; asistan yalnız onu
 * çağırır), geri almanın kartta mı ekranda mı olduğu ve kartın para etkisi gösterip göstermediği. Girdi şeması ve
 * açıklama op-specs.ts'te kalır (modelin gördüğü tek yer); önizleme ve uygulama yarıları src/server/assistant-ops/'ta.
 *
 * Katalog testi (tests/asistan-sozlesme.test.ts) bu tabloyu üç yerle eşler: docs/ASISTAN-ISLEMLER.md § 2'deki "var"
 * satırları ve Eylem sütunu, uygulayıcının geri alması (APPLIERS) ve src/server/actions taraması (yeni eylem ya bir
 * sözleşmeye, ya rehbere ya da harice yazılır; yazılmazsa test düşer).
 */

import { paraBicimi, PARA_BILINMIYOR } from "@/lib/format";
import { kurus } from "@/lib/money";

import type { OpName } from "./op-specs";

/**
 * Risk (tasarım § 4.7): `yuksek` para hareketi ya da ücret değişikliği (ileride çift onay ister), `orta` maliyet, fiyat ve
 * plan gibi hesabı değiştiren yazım, `dusuk` işaret ve hatırlatma. Silme, şifre isteyen iş, anahtar ve kişi hesabı
 * sözleşmeye hiç girmez (hariç).
 */
export type OpRisk = "dusuk" | "orta" | "yuksek";

/** Yazımın kapsamı: `sube` şubeye özgü (panelde "Tümü" seçiliyken asistan şubeyi sorar), `isletme` işletme geneli, `menu` bütün şubelerin ortak menüsü */
export type OpScope = "sube" | "isletme" | "menu";

export interface OpMeta {
  risk: OpRisk;
  scope: OpScope;
  /** Kartı kimler açıp onaylayabilir; bugün yalnız yönetici (müdür kendi şubesinde sonraki dalgada) */
  roles: readonly "admin"[];
  /** Çağrılan sunucu eylemi, docs/ASISTAN-ISLEMLER.md § 2'deki gibi `dosya.ts:işlev` (src/server/actions altında) */
  action: `${string}.ts:${string}`;
  /** Geri alma: `kart` sonuç kartının Geri al'ı (1 saat), `ekran` yalnız ilgili ekrandan */
  undo: "kart" | "ekran";
  /** Kart para etkisini gösterir mi (tutar ya da fiyat değişikliği; vardiyada part-time ücretinin farkı, AS1-2) */
  money: boolean;
  /**
   * Para etkisi kişiye bağlı (vardiyada part-time ücreti; docs/CLAUDE-BAGLANTISI.md: kişi başına maaş modele gitmez): tutar
   * yalnız kartta, modele giden kart özetinde tutarsız tek satır
   */
  moneyPersonal?: true;
}

const ADMIN = ["admin"] as const;

export const OP_META: { readonly [N in OpName]: OpMeta } = {
  urun_tukendi_yap: { risk: "dusuk", scope: "menu", roles: ADMIN, action: "menu-status.ts:setSoldOut", undo: "kart", money: false },
  urun_satisa_ac: { risk: "dusuk", scope: "menu", roles: ADMIN, action: "menu-status.ts:setSoldOut", undo: "kart", money: false },
  parasut_urun_bagla: { risk: "orta", scope: "isletme", roles: ADMIN, action: "parasut.ts:saveProductLink", undo: "kart", money: false },
  hatirlatici_ekle: { risk: "dusuk", scope: "sube", roles: ADMIN, action: "reminders.ts:saveReminder", undo: "kart", money: false },
  hatirlatici_odendi: { risk: "orta", scope: "isletme", roles: ADMIN, action: "reminders.ts:markReminderDone", undo: "kart", money: true },
  fatura_odendi: { risk: "yuksek", scope: "isletme", roles: ADMIN, action: "invoices.ts:setInvoicePayment", undo: "kart", money: true },
  tedarikci_odemesi_ekle: { risk: "yuksek", scope: "isletme", roles: ADMIN, action: "cari.ts:saveSupplierPayment", undo: "ekran", money: true },
  hammadde_fiyati_degistir: { risk: "orta", scope: "isletme", roles: ADMIN, action: "ingredients.ts:updateIngredientPrice", undo: "kart", money: true },
  urun_fiyati_degistir: { risk: "orta", scope: "menu", roles: ADMIN, action: "products.ts:updateProductPrice", undo: "kart", money: true },
  kasadan_cikan_ekle: { risk: "orta", scope: "sube", roles: ADMIN, action: "cash-outs.ts:saveCashOut", undo: "ekran", money: true },
  harcama_ekle: { risk: "orta", scope: "sube", roles: ADMIN, action: "expenses.ts:saveExpenseEntry", undo: "ekran", money: true },
  zayi_ikram_ekle: { risk: "dusuk", scope: "sube", roles: ADMIN, action: "waste.ts:addWasteEntry", undo: "ekran", money: false },
  // Sürekli stok (ST1-7): faturasız malın girişi; tutarsız (son alış fiyatıyla), tek malzeme; iptal yalnız ekrandan
  mal_girisi_ekle: { risk: "orta", scope: "sube", roles: ADMIN, action: "stok-girisi.ts:addStockEntries", undo: "ekran", money: false },
  vardiya_hucre_yaz: { risk: "orta", scope: "sube", roles: ADMIN, action: "vardiya.ts:saveShiftWeekAction", undo: "kart", money: true, moneyPersonal: true },
  // Toplu vardiya (AS1-2): tek kart, tam fark, tek Geri al; part-time ücretinin farkı kartta
  vardiya_hafta_yaz: { risk: "orta", scope: "sube", roles: ADMIN, action: "vardiya.ts:saveShiftWeekAction", undo: "kart", money: true, moneyPersonal: true },
  vardiya_hafta_kopyala: { risk: "orta", scope: "sube", roles: ADMIN, action: "vardiya.ts:saveShiftWeekAction", undo: "kart", money: true, moneyPersonal: true },
  vardiya_gun_bosalt: { risk: "orta", scope: "sube", roles: ADMIN, action: "vardiya.ts:saveShiftWeekAction", undo: "kart", money: true, moneyPersonal: true },
};

/** Para etkisinin bir satırı: ne, ne kadar (₺; artı artış, eksi azalış), hangi ay (YYYY-AA, varsa) */
export interface OpMoney {
  label: string;
  delta: number;
  month?: string | null;
  /**
   * Tutarın para birimi (ISO kodu; PN10): yalnız ana para birimi olmayan şubenin kartında yazılır (Nairobi'nin kasadan
   * çıkanı "KES"). Yoksa Türk lirası: Türkiye kartının satırı ve yazısı değişmez
   */
  birim?: string;
}

/** "+1.250,00 ₺" / "−80,00 ₺": işaret her zaman yazılır (sıfır işaretsiz) */
export function signedTL(delta: number): string {
  const r = kurus(delta);
  const abs = Math.abs(r).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return r > 0 ? `+${abs} ₺` : r < 0 ? `−${abs} ₺` : `${abs} ₺`;
}

/**
 * Para etkisi satırının tutarı, satırın para biriminde (PN10). Birim yoksa `signedTL`'in kendisi (Türkiye kartı bayt
 * bayt aynı); varsa işaret ve şubenin biçimi: "−2.500 KES" (kesirsiz para biriminde ondalık yok). Tanınmayan birimde
 * tutar yazılmaz ("—")
 */
export function signedPara(delta: number, birim?: string): string {
  if (birim === undefined) return signedTL(delta);
  const p = paraBicimi(birim);
  if (!p.bilinen) return PARA_BILINMIYOR;
  const r = kurus(delta);
  const abs = p.tl(Math.abs(r), p.kesir);
  if (abs === p.tl(0, p.kesir)) return abs;
  return r > 0 ? `+${abs}` : `−${abs}`;
}

/** Kartın Para etkisi bölümünün geçerli satırları (tarayıcıdan geri yüklenen bozuk kartta boş; birimi metin değilse satır düşer) */
export function moneyLines(v: unknown): OpMoney[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (m): m is OpMoney =>
        !!m &&
        typeof m === "object" &&
        typeof (m as OpMoney).label === "string" &&
        Number.isFinite((m as OpMoney).delta) &&
        ((m as OpMoney).birim === undefined || typeof (m as OpMoney).birim === "string"),
    )
    .slice(0, 8);
}
