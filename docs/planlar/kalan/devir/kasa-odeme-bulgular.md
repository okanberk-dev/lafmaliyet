# Kasa ödeme uyarıları: birleşmeden önce kapanacak bulgular (T38, PR 478)

Dal `uyarilar-acik-anlatsin` (AsilPOS, `521c942e`). 28 Aralık 2026 akşamı yazmayan bir inceleyici `259036d2..521c942e` farkını okudu. **1 numara kapanmadan bu dal
birleşmez.** Hiçbiri yayındaki sürümde yok: K-301 ("cihaz parayı aldı, yanıtı kayboldu") kodu ana dalda değil. Tutarlar uydurma örnektir. "Koştu" denenmiş, "okundu"
yalnız koddan görülmüş demektir. Sıra: önce düşen test, sonra düzeltme.

1. **Kritik, koştu (sunucu ve ekran). "Başka yoldan aldım" cihazın aldığından fazlasını kabul ediyor, hesap eksik parayla kapanıyor.**
   `server/services/orders.ts` `assertElleBekliyor` yalnız bekleyen tutar var mı diye bakar; `src/pages/order/PaymentModal.tsx` `kalanaDon` kalanın tamamını yazar.
   Örnek: 245 + 180 + 80 = ₺505. Cihaz 245 aldı, "Anladım"; ikinci müşteri 180'ini "Kalem seç"le ödedi; kasiyer "Tutar"ı açtı. Düğme "Başka yoldan aldım: ₺325" der,
   basınca hesap 505'ten kapanır; toplanan 425, ₺80 hiç istenmez. "Tamamı", elle 100 girdikten sonra "Kalanı al" ve cihazın kalemiyle başka kalemi birlikte seçmek de
   aynı sonuca götürür.
   Düzeltme: sunucu `elle: true` tutarı `elleToplami`'nı geçerse ya da seçilen kalem fişin dışındaysa 409 verir; pencere `elle > 0` iken kalan yerine `elle`'yi yazar
   ("Tamamı" ve "Yarısı" dahil). "iki kalemi birden ödeyen" testi bugünkü davranışı bekliyor, bilerek değişir.
2. **Orta, koştu, bu turun hatası. K-303'ten sonra pencere kapanıp açılırsa para üstü kayboluyor.** `src/lib/cihaz-gonderimi.ts` `uyan`, nakit yazılmamış son denemeyi
   alıyor. ₺245 hesap, 300 yazıldı, gönderim düştü, pencere yeniden açıldı: ₺55 yerine hiçbir şey yazmaz. Düzeltme: yalnız `given` dolu denemeler; o tutar için yazılmamış
   ama başka tutar için yazılmışsa para üstü boş kalır.
3. **Orta, koştu. İki müşterinin malı aynı satırdaysa (adet 2) öbürünün ödemesi hâlâ elle giriş sayılıyor.** `server/okc/para-uyarisi.ts` `fiseDusen` kalemi
   karşılaştırır, adedi değil. Düzeltme: `elle.kalemler` fişteki adedi taşır; açık `elle` yoksa satırın fişte olmayan adedini aşan sayılır.
4. **Orta, koştu, önceki turda da vardı. Elle girişten sonra fiş cihazda iptal edilirse hesap ödenmiş kalıyor.** `server/okc/service.ts` iptali yalnız `r.paymentIds`'i geri
   alır, K-301'de o boştur; denetim satırı da yanlış ("işlenmiş ödemesi yoktu"). Düzeltme: `result.uyariElle` ödemeleri de geri alınır ya da en azından uyarılır.
5. **Orta, koştu, önceki turda da vardı. Yazılamayan fiş iptali yalnız "ödendi" de bellekteyse hatırlanıyor.** `para-uyarisi.ts` `bellekteIptalEt`. Kayıt yoksa da bellekte
   tutulup yeniden denenmeli; kablolu Token yolu hatayı yalnız günlüğe yazıyor (okundu).
6. **Düşük, koştu (sunucu). Hesap bölününce pay da elle giriş sayılıyor.** Düzeltme: tutar beklerken pay `okc_elle` ile reddedilir (fiş bütün hesabı kapsıyorsa hariç).

Kabul edilmiş açık: iptal edilmiş sepetin geç ödemesi bellekteyken kasa yeniden başlarsa ödeme, ancak Token yeniden gönderirse görülür (Token'a sorulacak;
AsilPOS `docs/04-YAZARKASA.md` §6). Gerçek cihazla hiçbir şey denenmedi: gönderdikten sonra kablosuz ağı kes, öde, ağı aç, bir kez dokun.

Panel uyarıları dalında (PR 672) kalan tek küçük şey: `src/components/panel/live/alert-center.tsx` karaoke uzatma uyarısının kimliği yok, ikinci uzatmanın uyarısı birincininkini
kapatır; her uzatmaya kendi kimliği (`karaoke-uzat-<id>-<sayaç>`) verilir.
