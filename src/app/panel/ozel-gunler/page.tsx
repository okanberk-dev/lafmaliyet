import { redirect } from "next/navigation";

/**
 * Özel günler bölümü 4 Aralık 2026'da kaldırıldı (L5; docs/OZEL-GUNLER.md). Eski adres (yer imi, eski zil bağlantısı,
 * eski sekme) kırılmasın: Kasa raporu'nun kapalı günler bölümüne gider. Yönetici ve müdür orada "İleri tarihli kapalı
 * günler"i, personel "Kapalı gün bildirimlerim"i bulur (ikisinin de çapası #kapali-gunler). Maç, AVM ve kampanya
 * notlarının ekranı yok; satırlar veritabanında kalır. Kapı proxy'de (STAFF_PATHS; personel ve müdür de buraya girer).
 */
export default function OzelGunlerRedirect() {
  redirect("/panel/kasa#kapali-gunler");
}
