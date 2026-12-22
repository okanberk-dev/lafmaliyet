// Üretilen dosya: npx tsx scripts/turkce-ascii.ts (elle değiştirilmez; İngilizcede de sözcük olanı src/lib/dil/terimler.ts › INGILIZCEDE_DE_VAR'a yazın)

/** Türkçe harf içermeyen Türkçe sözcükler (küçük harf): İngilizce metinde kalmışsa çevrilmemiş demektir */
export const TURKCE_ASCII: ReadonlySet<string> = new Set(
  `
ada adedi adedin adedini adediyle adet adetle adetler adetleri adetleriyle adetten adisyon adisyona adisyonda
adisyondaki adisyonlar adisyonlarda adisyonlardan adisyonu adisyonun adisyonunu adla adlar adlarla adres adresi
adresin adresinden adresini adresle adresler adresleri adresli adreste afiyet aidat ait aktar aktarma
aktarmalar aktif al alabilirsiniz alacak alan alana alanlar alma almak almayacak almaz alt alta alternatif
altta ama ambalaj ana anahtar anahtarla anahtarlar analiz ancak anda andaki andan anki anla ara arada arama
aramada aramak aramayla aranan arayabilirsiniz arda arka artar asistan asistana asistanla ata atla atlanacak
atlanacaklar atlananlar avans avanslar ay ayar ayarlama ayarlanamayabilir ayarlar ayda aydaki aydan aylar az
azalt bakabilirsiniz bakar bakiye bakiyesi bakiyeye banka bankaya banknot bara barda bardan barkod barkodla
barkodlar barkodu barkodunda barkodunu barkodunun bas basan basar basmada basmaz bayram beden bedeni bej
bekleme beklemeden beklemek beklemiyor beklenecek beklenen beklenenden beklenene bekleniyor beklenmeyen bekler
beklerken beklet bekletildi bekletilecek bekletilir bekletilmez bekletiyor bekletme bekletmek bekletmez
bekleyen bekleyenler bekleyin bekleyip bekliyor belge belgede belgedeki belgeler belgeleri belgelerin belgenin
belgesi belgesidir belgesinde belgesine belgesini belgesiz belgeye belgeyi belgeyle belirler belirleyin
belirsiz belli ben benzemiyor benzer beri beyan beyanname beyannamesi bicim bildirdi bildirgesi bildirilecek
bildirilemeyen bildirilir bildirim bildirimi bildiriminde bildirimine bildirimler bildirimleri bildirin
bildirir bildirmedi bilgi bilgiler bilgileri bilgilerle bilgisayar bilgisayara bilgisayarda bilgisi bilgisinde
bilinen biliniyor bilinmeyen bilinmez bilinmiyor bilinmiyorsa biliyor biliyorum bilmiyor binlik bir biraz
birazdan birbirinin birden birebir biri birikimli birim birimi biriminde birini birlikte biten bitenler biter
bitince bitir bitirdikten bitirebilirsiniz bitirildi bitiriliyor bitirin bitirince bitirmeden bitirmesini
bitiyor bitki bitsin bitti bittikten borcu bordro boy boylar boyluda boyu boyunca bozuk bozulan bozulsa bu bul
bulmak bulun bulunamayan bulunan bulundu bulunmayan bulunur bulut buluta bulutta buluttan buna bundan bunu
bunun bununla burada buradan buraya cadde cift cihaz cihaza cihazda cihazdaki cihazdan cihazlar cihazlara cins
ciro ciroda cirodan cirosu cirosuna cirosunun ciroya ciroyu cmt cum cuma cumartesi da daha dahil dahildir daire
dairesi dakika dakikada damga dan davet de defter defterdekinden defteri deger dek deki demoda demosunun demoyu
den dene deneme denemeniz denemesi denemeydi denemeyi denendi denenecek denenir deneniyor denenmeyecek denetim
denetimini denetlenecek denetlenemedi denetlenemiyor denetlenir denetleniyor denetlenmedi denetler denetleyin
denetleyip deneyin denince departman depo depoda depolar deposu depoya depoyu der derece derleme derlenemedi
destek destekle desteklemiyor devam devir devirle devirleri devirlerin devirlerinde devralan devralma
devredecek devreden devrederken devredildiyse devredilmez devret devri devrindeki devrinden devriyle dikkat dil
dilde dili dilimi dilimleri dilinde dilini dinliyor diske diye diyene dk dokunarak dokundu dokunmatik dokunmaz
dokunulan dokunulmaz dokunun dokununca dokunup dokunur dolan dolar dolarsa doldu dolu doluluk dolunca dosya
dosyada dosyadaki dosyadan dosyalar dosyayla duraklat duran durdu durdurun durdurur durum duruma durumdaysa
durumu durumuyla durur dururken duvar duyurular ebat ebatlar edebilir edelim eden eder edersiniz edildi
edilebilecek edilecek edilemez edilen edilip edilir edilmedi edilmeli edilmez edilsin edin edip ek eki ekin
ekip ekle ekleme eklemek eklemesini eklendi eklenecek eklenemez eklenen eklenene eklenenler eklenince eklenir
eklenmedi eklenmez ekler ekleyin ekran ekrana ekranda ekrandaki ekrandan ekranlar eksi eksik eksikle eksikleri
eksiye ekstra ekstre el eldeki elektrik eline elle emin eminim engel entegrasyonu envanter erken ertesi eski
eskisi eskisinden et etiketiyle etiketle etkilenmez etkiliyor etkiliyorsa etkin etkinlik etkisi etkisizdir etme
etmek etmez etti ev evdeki evet eyl eylemler eylemleri ezmez fark farkta fatura faturada faturadan faturalar
faturaya fazla feneri fi firma fiyat fiyata fiyatla fiyatlar fiziksel forma formunda formuyla garson garsona
gece geceler gecenin gel geldi geldiniz gelecekte gelen gelene gelince gelir geliyor gelmedi gelmesi gelmez
gelmiyor genel genelde geneli genellikle gereken gerekir gerekirse gerekiyorsa gerekli gerekmez gerektirir
gerektirmeyen geri getirilecek getirir gezin gibi gidecek gidemedi gidemez giden gider giderler giderlerle
gidiyor gir girdikten girecek giremez giren girenler girer girerse girersiniz girildi girilecek girilecekler
girilen girilene girilince girilir giriliyor girilmeden girilmedi girin girintili girip girmedi girmesi girmez
girsin git gitmeden gitmedi gitmeyecek gitmez gitmezse gitmiyor gitti giyim gizle gizlemeyi gizlendi gizlenecek
gizlenir gizli gri gruba grubu grubuna grup grupta gruptaki haber hafta haftada hammadde hammaddeler hammaddeye
hane haneli hanesi hangi hangilerinin hangisi harcama harcamada harcamalar harcamaya hareket hareketi
hareketler hareketleri hareketlerini harf harfle harfleri hasar hata havale haz hediye hediyesi hemen hep hepsi
hepsini herkes herkese herkesin hesaba hesap hesapla hesaplanmaz hesaplar hesapta hesaptan hf hijyen hizmet
hizmetler iade iadede iadeleri iadesi iadesinde iadesini iadesinin iki ikinci ikisi ikisini ikiz ikram ile
ileri ilerledi iletin ilk ilkesiyle imi imza inceleyip indir indirildi indirilecek indirilemedi indiriliyor
indirilmesi indirim indirime indirimi indirimini indirimleri indirimli indirimsiz indirip indirmek inen iner
ini iniz inizi inizle inmeyen internet internete internetine internetteki iptal iptalde iptali iptaline
iptaller iptalleri isim istasyon istasyonlar istek istemez istemezseniz istemine istendi istenir istenirse
istensin ister isterse isteyenler isteyin istiyor ithalat itibaren itmedi iyle iz izi izin izlemek izlenen
kablolu kabloluda kablosunu kabul kabule kadar kadarki kafe kafede kafedeki kafeden kafenin kafeniz kafeye kal
kala kalabilir kalacak kalacaklar kalamaz kalan kalandan kalem kalemde kalemden kaleme kalemi kalemin kalemine
kalemini kalemler kalemlerde kalemleri kalemlerin kalkar kamera kameraya kamerayla kanal kanalda kapak
kapanacak kapanan kapananlar kapananlardan kapanmaz kapat kapatma kapatmak kapatmaya kapsamda kar karakter
karakterden karamel karaokesi karar karekod karekodda karekodu kart kartla kartta karttan kas kasa kasada
kasadaki kasadan kasalar kasaya kasiyer kat katalog katalogda kategori kategoride kategoriden kategoriler
kategorilerde kategorileri kategorinin kategorisi kategorisini kategorisiz kategoriye kategoriyi kayar
kaybederseniz kayboldu kaybolmaz kaybolur kayboluyor kayda kaydederseniz kaydedildi kaydedilemedi kaydedilir
kaydediliyor kaydedilmez kaydedin kaydedince kaydet kaydetmeden kaydetti kaynak kaynaklar kaynakta kelime
kenara kenardan kendi kendini kendinize kendisi kesemiyorsa keser kesilen kesilir kesiliyorsa kesilmez kesilse
kesimindedir kesinti kesintisi kesirli kez kilidi kilit kilitle kilitlenmez kilitli kim kime kimin kimle kimlik
kimse kipi kipinde kipindeki kipindeydi kipinin kipte kira klasik klavye klavyesi klavyeyle kod kodda kodla
kodlar kodlu kodsuz kodu kodum kodunda kodundaki kodunu kodunun kodunuzu koduyla koli kolileri komisyon
komisyonlar komisyonu komut komutla kondu konsol konsolu konsoluna konsolunda konsolundaki konsolundan
konsolunun kontrol konur koparmaz koptu kopuk kopyala korundu korunur koruyucu koy koyu kozmetik kredi kullan
kullanan kullanma kullanmak kur kurabilirsiniz kural kurala kurduktan kurmaz kurtarma kurulacak kurulan kuruldu
kurulduysa kurulmaz kurulsun kurulu kurulum kurulumda kurulumu kurulumun kurulumunda kurulumunuz kurulunca
kurulup kurulur kuruluyor kurumlar kurun kurunca kurye kusurlu kusurluysa kutu kutusunun kutuya kuyrukta le
lekeli ler leri lerini li lisans liste listede listeden listelenen listelenir listeleri listesi listesinde
listesinden listesini listeye listeyi madde mahalle mal mali maliyet maliyeti maliyetini maliyetiyle maliyetler
marj masa masada masadaki masalar masaya masraf matrah mavi merkez merkezde mesai metin metni meyveli mi
mikrofon miktar miktarlar misiniz mobil mod moddan modemde modemden modu modunda modunu montaj montlu mu muaf
muayene muhasebe muhasebeci mutfak na nakde nakdi nakdine nakdini nakit nakiti nakitse nakitten ndaki ndan nde
nden ne neden nedene nedeni nedeninde nedenini nedeniyle nedenler negatif nerede nereden neredeyse nereye
nevresim neyi neyin ni nin nis nitelik nitelikler nitelikte nota notu numune numuneyi nun oca oda ok okuma
okunan okundu okunmuyorsa okunur okunuyor okur okut okutabilir okutan okutanlara okutarak okutma okutmada
okutmak okutmalar okutmaya okuttu okutulacak okutulan okutulanlar okutulanlarla okutulduysa okutulmayan
okutulmaz okutulunca okutuluyor okutun okutuyor okuyabilir okuyucu okuyucusu okuyucusuyla okuyucuyla okuyun
olabilir olamaz olan olanlar olarak olaylar oldu olmadan olmayan olmayanlar olmaz olsun olun olunca olup olur
olursa ona onay onaya onayda onaydan onayla onaylama onaylamadan onaylanan onaylanmaz onaylar onaylayabilir
onaylayacak onaylayamaz onaylayan oncesi ondan onu orada oradan oran orandaki oranla oranlara oraya ort orta
ortak ortalama ortanca otomatik oturum oturumda oturumu oturumunuz ozeti paket paleti panelde paneldeki
panelden panele paneli panelin panelinde panelindeki panelinden paneline panelinin panelinki paneliyle panelle
panoya para parametre parasut parola parolayla pasif patron patrona patronun paya paz pazar pazartesi pencere
pencerede penceresi penceresinde penceresinden penceresine penceresinin pencereyi pencereyle perakende personel
personele personeli pik platformda platformdaki platformlara platformu platformun porsiyon posta postalar prim
prizdeyken profilde profili profilinde profilini programlara pzt raf rafta raftaki rakam rakama rakamdan
rakamlar rapor raporda raporlar raporlarda raporu raporudur raporun raporuna raporunda raporundan raporunu
raporuyla reddeder reddedildi reddedilen reddedin reddetti reddi reklam rengi renginizi renk renkleri restoran
ret reyon rezerv rezervasyon rezervasyonlar rezervasyonu rol rolde roldeki rolden rolle roller rollere rulo sa
saat saate saati saatinden saatine saatini saatiyle saatler saatlere saatleri saatlerin saatlik saatte
saattekidir saattir sabah sabahki sabit sabitle sabitleme sabitlemesi sabitlemeyi sabitlendi sabitlenir
sabitlensin sabitler sahibe sahibi sahibin sahibine sahibiyle sahip sahipken sahiplikten sahiptir sakin
saklamaz saklanan sal saniye saniyede sapma satan satanlar satir satirlar satmaz sayar sayfa sayfada
sayfadakileri sayfadan sayfalar sayi sayilan saymak saymaya saymaz seferde seferlik sekme sekmede sekmeleri
sekmesinde sekmesiyle senaryo senkron sepet sepeti sepetler serbest seri servis ses sesi sesini sesleri sesli
seti setleri seviyeler si sil silin silindi silinecek silinemez silinen silinir silinmeden silinmedi silinmez
silinsin silmek simgesi sini sistem sisteme sitede sitedeki sitedekiyle siteden sitenin siteye siteyle siyah
siz sizin sizinki sizinkiler slibi slibindeki slipinde slipindeki sn sol son sonda sonra sonradan sonraki
sonraya sonu sonucu sonuna sonunda sonundan sonunu sor soru sorulan sorular sorulmaz sorulur soruluyor sorun
sorunlar sorunlu sorunlular sorunu sorusunu soyad sss stok stokla stoklu stokta stoktan su sube sunucu sunucuda
sunucudakini sunucunun sunucusuna sunucusunda sunucuya sut sutun sutunlar ta tabletler tablette tablo tabloda
tablodan tadilat tahmin tahmini tahminidir tahsil tahsilat tahsilata tahsilattan taki takim takvimde takvimi
talebi tam tamam tamamen tamamla tamamlanabilir tamamlanamaz tamamlanan tamamlar tamamlayan tane tanesi tarif
tarih tarihe tarihi tarihinde tarihine tarihli tarihten taslak taslakta tatil tazelenir te tek tekrar tekstili
telefon telefonda telefondaki telefondan telefonla telefonlar telefonu telefonun telefonuna telefonunda
telefonunuza telefonunuzdaki telefonunuzu tem tema temaya temizle temizleyin temizlik terminaliyle teslim
teslimat teslimde teslimden teslime teslimi tipi tire tireden toplam toplama toplamdan toplu transferi
transferine transferiyle transferle tutar tutardaki tutardan tutarla tutarlar tutarlarla tutmuyor tuttu
tutulmadan tutulmaz tutulur tutun tutuyor un undan unutulan unvan urun uyan uygula uygulama uygulamada
uygulamadaki uygulamadan uygulamaya uygulamaz uygulananlar uygulanmayacak uygulanmayan uygulanmaz uygular uygun
uyku uykuya uymuyor uyumaz uyumu uyumunu uyuyor uzakta uzaktaki uzaktan uzatma uzun vade var vardiya varken
varsa ve ver veresiye vergi vergisi veri verildi verildiyse verilecek verilemez verilen veriler verilir
verilmedi verilmeyi verilmez verin verip verir verisi verisini vermedi vermiyor vitrinde webde webin wi ya yan
yana yap yapamaz yapan yapana yapar yapsa yatak yaz yazar yazarak yazarkasa yazarkasada yazarkasadan yazma
yazmadan ye yedek yedekle yedekler yedekleri yedekte yedekten yemek yeni yeniden yenile yenileme yenilendi
yenilenecek yenilenemedi yenilenir yenileniyor yeniler yenileyin yenileyince yenileyip yer yerde yerden yere
yerel yeri yerin yerinde yerine yerler yerlerde yerlere yeter yetki yetkiler yetkileri yetkilerini
yetkilerinizi yetkili yetkilinin yetkiliye yetkiliyle yetkiniz yetkisi yetkisinden yetkiye yetkiyi yetmiyor yi
yine yinelenen yinelenir yok yokken yoklar yoksa yoktu yoktur yol yola yolda yoldan yolla yolu yolunda yu yulaf
yuvarla yuvarlama yuvarlamada yuvarlamayla zam zaman zamana zarar zarara zaten zayi zayiyi zil ziyaret
ziyarette zorunlu zorunluyken
`
    .split(/\s+/)
    .filter(Boolean),
);
