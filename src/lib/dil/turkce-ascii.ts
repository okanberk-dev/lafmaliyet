// Üretilen dosya: npx tsx scripts/turkce-ascii.ts (elle değiştirilmez; İngilizcede de sözcük olanı src/lib/dil/terimler.ts › INGILIZCEDE_DE_VAR'a yazın)

/** Türkçe harf içermeyen Türkçe sözcükler (küçük harf): İngilizce metinde kalmışsa çevrilmemiş demektir */
export const TURKCE_ASCII: ReadonlySet<string> = new Set(
  `
abonelik acil ada adedi adedin adedini adediyle adet adetle adetler adetleri adetleriyle adetten adisyon
adisyona adisyonda adisyondaki adisyonlar adisyonlarda adisyonlardan adisyonu adisyonun adisyonunu adla adlar
adlarla adres adrese adresi adresin adresinden adresini adresinizi adresle adresler adresleri adresli adreste
afiyet aidat ait aktar aktarma aktarmalar aktif al alabilirsiniz alacak alan alana alanlar alma almak almayacak
almaz alt alta alternatif altta ama ambalaj ana anahtar anahtarla anahtarlar analiz ancak anda andaki andan
anki anla ara arada arama aramada aramak aramayla aranacaklar aranan arayabilirsiniz arda arka artan artar
asgari asistan asistana asistanla ata atla atlanacak atlanacaklar atlananlar avans avanslar avanstan ay ayar
ayarlama ayarlanabilir ayarlanamayabilir ayarlar ayda aydaki aydan aylar az azalan azalt bak bakabilirsiniz
bakar bakarken bakiye bakiyeleri bakiyesi bakiyeye banka bankaya banknot bara barda bardan barkod barkodla
barkodlar barkodu barkodun barkodunda barkodunu barkodunun bas basan basana basar basmada basmaz bayram beden
bedeni bej bekleme beklemeden beklemek beklemiyor beklenecek beklenen beklenenden beklenene beklenir bekleniyor
beklenmeyen bekler beklerken beklet bekletildi bekletilecek bekletilir bekletilmez bekletiyor bekletme
bekletmek bekletmez bekleyen bekleyenler bekleyin bekleyip bekliyor belge belgede belgedeki belgeler belgeleri
belgelerin belgenin belgesi belgesidir belgesinde belgesine belgesini belgesiz belgeye belgeyi belgeyle belirle
belirleme belirlendi belirler belirleyin belirsiz belli ben benim benzemiyor benzer beri beyan beyanname
beyannamesi bicim bildirdi bildirgesi bildirilecek bildirilemeyen bildirilir bildirim bildirimi bildiriminde
bildirimine bildirimler bildirimlere bildirimleri bildirin bildirir bildirmedi bilgi bilgiler bilgileri
bilgileriniz bilgilerle bilgisayar bilgisayara bilgisayarda bilgisayardaki bilgisayardan bilgisi bilgisinde
bilinen biliniyor bilinmeyen bilinmez bilinmiyor bilinmiyorsa biliyor biliyorum bilmiyor binlik bir biraz
birazdan birbirinin birden birebir biri birikimli birim birimi biriminde birini biriyle birlikte biten bitenler
biter bitime bitince bitir bitirdikten bitirebilirsiniz bitirildi bitirilebilir bitiriliyor bitirin bitirince
bitirmeden bitirmesini bitiyor bitki bitsin bitti bittikten bittiyse borca borcu bordro boy boylar boyluda boyu
boyunca bozuk bozulan bozulsa bu bul bulgu bulgular bulmak bulun bulunamayan bulunan bulundu bulunmayan bulunur
bulut buluta bulutta buluttan buna bundan bunu bunun bununla burada buradan buraya buz cadde cift cihaz cihaza
cihazda cihazdaki cihazdan cihazlar cihazlara cihazlardaki cins ciro ciroda cirodan cirosu cirosuna cirosunun
ciroya ciroyu cmt cum cuma cumartesi da daha dahil dahildir daire dairesi daki dakika dakikada damga dan davet
de defter defterdekinden defteri deger dek deki demeniz demoda demosunun demoyu den dene deneme denemeniz
denemesi denemeydi denemeyi denendi denene denenecek denenir deneniyor denenmeyecek denetim denetimidir
denetimini denetlenecek denetlenemedi denetlenemiyor denetlenir denetleniyor denetlenmedi denetler denetleyin
denetleyip deneyecek deneyin denince departman depo depoda depolar deposu depoya depoyu der derece derin
derleme derlenemedi destek destekle desteklemiyor desteklenmiyor devam devir devirle devirleri devirlerin
devirlerinde devralan devralma devredecek devreden devrederken devredildiyse devredilmez devret devri
devrindeki devrinden devriyle deyin deyince dezenfekte dikkat dil dilde dili dilimi dilimleri dilinde dilini
dinliyor diske diye diyene dk dokunarak dokundu dokunmatik dokunmaz dokunulan dokunulmaz dokunun dokununca
dokunup dokunur dolaba dolan dolar dolarsa doldu doldur doldurabilir doldurdu doldurma doldurulamaz doldurulan
dolduruldu doldurulmaya doldurulur doldurun doldurur dolu doluluk dolunca dosya dosyada dosyadaki dosyadan
dosyalar dosyaya dosyayla duraklat duran durdu durdurana durduruldu durdurun durdurur durum duruma durumdaysa
durumu durumunu durumuyla durur dururken duvar duyurular ebat ebatlar edebilir edelim eden eder edersiniz
edildi edilebilecek edilecek edilemez edilen edilip edilir edilmedi edilmeli edilmez edilsin edin edip ek eki
ekibinize ekin ekip ekle ekleme eklemek eklemesini eklendi eklenebilir eklenecek eklenemedi eklenemez eklenen
eklenene eklenenler eklenince eklenir eklenmeden eklenmedi eklenmez ekler ekleyin ekleyince ekleyip ekran
ekrana ekranda ekrandaki ekrandan ekranlar eksi eksik eksikle eksikler eksikleri eksiye ekstra ekstre el eldeki
elden ele elektrik eline elle emin eminim engel engeli engelleri entegrasyonu envanter erdi erer erken ertele
erteleme ertelemek ertelendi ertelenemez erteleyin ertesi eski eskileri eskisi eskisinden et etiketiyle
etiketle etkilenmez etkiliyor etkiliyorsa etkin etkinlik etkisi etkisizdir etme etmek etmez etti ev evdeki evet
eyl eylemler eylemleri ezmez fark farkta fatura faturada faturadan faturalar faturalara faturalardaki
faturalardan faturaya fazla feneri fi firma firmaya fiyat fiyata fiyatla fiyatlar fiziksel forma formun
formunda formuyla galeriden garson garsona gece geceler gecenin gecikenler gecikti gel geldi geldiniz geldiyse
gelebilir gelecek gelecekte gelen gelene gelince gelir geliyor gelmedi gelmesi gelmez gelmiyor gelsin genel
genelde geneli geneline genellikle gereken gerekir gerekirse gerekiyorsa gerekli gerekmez gerektirir
gerektirmeyen geri getirilecek getirir gezin gibi gidecek gidemedi gidemez giden gider giderine giderler
giderleri giderlerle gidiyor gir girdikten girecek giremez giren girenler girer girerse girersiniz girildi
girilecek girilecekler girilen girilene girilince girilir giriliyor girilmeden girilmedi girin girintili girip
girmedi girmesi girmez girsin git gitmeden gitmedi gitmesin gitmeyecek gitmez gitmezse gitmiyor gitti giyim
gizle gizlemeyi gizlendi gizlenecek gizlenir gizli gri gruba grubu grubuna grup grupta gruptaki haber hafta
haftada haftadan haftam haftaya hammadde hammaddeler hammaddeye hane haneli hanesi hangi hangilerinin hangisi
harcama harcamada harcamalar harcamaya hareket hareketi hareketler hareketleri hareketlerine hareketlerini harf
harfe harfiyle harfle harfleri hasar hata havale haz hedef hedefi hediye hediyesi hemen hep hepsi hepsini
herkes herkese herkesin hesaba hesap hesapla hesaplanmaz hesaplar hesaplarda hesapta hesaptaki hesaptan hf
hijyen hizmet hizmetler iade iadede iadeleri iadesi iadesinde iadesini iadesinin iki ikinci ikisi ikisini ikiz
ikram ile ileri ilerledi iletin iletir ilk ilkesiyle imi imza inceleyip inde indir indirildi indirilecek
indirilemedi indiriliyor indirilmesi indirim indirime indirimi indirimini indirimleri indirimli indirimsiz
indirin indirip indirmek indirmesi inen iner ini iniz inizi inizle inmeyen internete internetine internetinizi
internetteki iptal iptalde iptali iptaline iptaller iptalleri ipucu isim istasyon istasyonlar istedi istek
istekleri isteklerinizin istemez istemezseniz istemine istendi istenir istenirse istenmeyen istensin ister
isterse isteyen isteyenler isteyin istiyor ithalat itibaren itmedi iyle iz izi izin izinli izlemek izlenen
izler izni kablolu kabloluda kablosunu kabul kabulde kabuldeki kabule kadar kadarki kafe kafede kafedeki
kafeden kafelerdir kafenin kafeniz kafeye kahve kal kala kalabilir kalacak kalacaklar kalamaz kalan kalandan
kalem kalemde kalemden kaleme kalemi kalemin kalemine kalemini kalemler kalemlerde kalemleri kalemlerin kalkar
kalmak kamera kameraya kamerayla kanal kanalda kapak kapanacak kapanan kapananlar kapananlardan kapanmaz kapat
kapatana kapatma kapatmak kapatmaya kapsamda kar karakter karakterden karamel karaokede karaokesi karar karara
kararmaz karekod karekodda karekodu kart kartla kartta karttan kas kasa kasada kasadaki kasadan kasalar kasaya
kasiyer kat katalog katalogda kategori kategoride kategoriden kategoriler kategorilerde kategorileri
kategorinin kategorisi kategorisini kategorisiz kategoriye kategoriyi kayar kaybederseniz kaybolan kayboldu
kaybolmaz kaybolur kayboluyor kayda kaydedebilirsiniz kaydederseniz kaydedildi kaydedilemedi kaydedilen
kaydedilene kaydedilir kaydediliyor kaydedilmedi kaydedilmez kaydedin kaydedince kaydet kaydetme kaydetmeden
kaydetmek kaydetti kaydettim kaynak kaynaklar kaynakta kelime kenara kenardan kendi kendime kendini kendinize
kendisi kesemiyorsa keser kesilen kesilir kesiliyorsa kesilmez kesilse kesimindedir kesinti kesintisi kesirli
kez kilidi kilit kilitle kilitlenmez kilitli kiloyla kim kime kimin kimle kimlik kimse kimsede kimsenin kipi
kipinde kipindeki kipindeydi kipinin kipte kira klasik klavye klavyesi klavyeyle kod kodda kodla kodlar
kodlardan kodlu kodsuz kodu kodum kodunda kodundaki kodundan kodunu kodunun kodunuz kodunuzla kodunuzu koduyla
kolay koli kolileri komisyon komisyonlar komisyonu komut komutla kondu konsol konsolu konsolun konsoluna
konsolunda konsolundaki konsolundan konsolunun kontrol konur koparmaz koptu kopuk kopyala kopyalanacak korundu
korunur korunuyor koruyucu koy koyu kozmetik kredi kritik kullan kullanabilirsiniz kullanan kullanma kullanmak
kur kurabilir kurabilirsiniz kural kurala kurana kurdu kurduktan kurmaz kurtarma kurucu kurucusu kurulacak
kurulan kuruldu kurulduysa kurulmaz kurulsun kurulu kurulum kurulumda kurulumluktur kurulumu kurulumun
kurulumunda kurulumunuz kurulunca kurulup kurulur kuruluyor kurumlar kurun kurunca kurye kusurlu kusurluysa
kutu kutular kutulara kutularda kutunuza kutusuna kutusunun kutuya kuyrukta le lekeli ler leri lerini li lisans
liste listede listedeki listeden listelenemedi listelenen listelenir listeler listelerde listeleri listelerin
listelerini listenin listesi listesinde listesindeki listesinden listesine listesini listeye listeyi listeyle
madde maddeler maddeleri maddelerini maddeleriyle maddeyi mahalle makinesi makinesini mal mali maliyet maliyeti
maliyetini maliyetiyle maliyetler malzeme marj masa masada masadaki masalar masaya masraf matrah mavi mehmet
merkez merkezde mesai mesajdaki metin metni mevcut meyveli mi mikrofon miktar miktarlar misiniz mn mobil mod
moddan modemde modemden modu modunda modunu montaj montlu mu muaf muayene muayenesi muhasebe muhasebeci mutfak
na nakde nakdi nakdine nakdini nakit nakiti nakitse nakitten nda ndaki ndan nde nden ne neden nedene nedeni
nedeninde nedenini nedeniyle nedenler negatif neler nerede nereden neredeyse nereye nevresim neye neyi neyin ni
nin nis nitelik nitelikler nitelikte nokta nota notlar notu numune numuneyi nun oca oda ok okuma okumayla
okunan okundu okunmuyorsa okunur okunuyor okur okut okutabilir okutan okutanlara okutarak okutma okutmada
okutmadaki okutmak okutmalar okutmaya okuttu okutulacak okutulan okutulanlar okutulanlarla okutulduysa
okutulmayan okutulmaz okutulunca okutuluyor okutun okutuyor okuyabilir okuyamaz okuyucu okuyucusu okuyucusuyla
okuyucuyla okuyun olabilir olacak olamaz olan olanlar olarak olaylar oldu olmadan olmayan olmayanlar olmaz olsa
olsun olun olunca olup olur olursa ona onay onaya onayda onaydan onayla onaylama onaylamadan onaylamak
onaylanan onaylanmaz onaylar onaylayabilir onaylayacak onaylayamaz onaylayan oncesi ondan onlara onu onun orada
oradan oralarda oran orandaki oranla oranlara oraya orijinal ort orta ortada ortak ortalama ortamda ortanca
otomatik oturum oturumda oturumlar oturumu oturumunuz ozeti paket paketinin paleti panelde paneldeki panelden
panele paneli panelin panelinde panelindeki panelinden paneline panelinin panelinize panelinizi panelinki
paneliyle panelle panoya para parametre parasut parola parolada parolalar parolayla partilerle pasif pasife
patron patrona patronun paya paz pazar pazartesi pencere pencerede penceresi penceresinde penceresinden
penceresine penceresinin pencereyi pencereyle perakende personel personele personeli personelin pik plana
planda plandan planla platformda platformdaki platformlara platformu platformun porsiyon posta postada
postadaki postalar postayla prim prizdeyken profil profilde profili profilinde profilini programdan programlara
pzt raf rafta raftaki rakam rakama rakamdan rakamlar rapor raporda raporlar raporlarda raporu raporudur raporun
raporuna raporunda raporundan raporunu raporuyla reddeder reddedildi reddedilen reddedin reddet reddetti reddi
reklam rengi renginizi renk renkleri restoran ret reyon rezerv rezervasyon rezervasyonda rezervasyonlar
rezervasyonsuz rezervasyonu rol rolde roldeki rolden rolle roller rollere rulo sa saat saate saati saatin
saatinde saatinden saatine saatini saatiyle saatler saatlere saatleri saatlerin saatli saatlik saatsiz saatte
saattekidir saatten saattir sabah sabahki sabit sabitle sabitleme sabitlemesi sabitlemeyi sabitlendi sabitlenir
sabitlensin sabitler sahibe sahibi sahibin sahibine sahibiyle sahip sahipken sahiplikten sahiptir sakin saklama
saklamaz saklanan sal saniye saniyede sapma satan satanlar satir satirlar satmaz sayar sayfa sayfada
sayfadakileri sayfadan sayfalama sayfalar sayfaya sayi sayilan saymak saymaya saymaz seferde seferlik
seferlikti sekme sekmede sekmeleri sekmesinde sekmesiyle sekmeyi senaryo senet senkron sepet sepeti sepetler
serbest seri seriden serileri servis servisi servisine ses sesi sesini sesinin sesler sesleri seslerinin sesli
sessiz seti setleri seviyeler seviyeye si sil silemez silin silindi silinecek silinemez silinen silinir
silinmeden silinmedi silinmez silinsin silme silmek simgesi simgesinden sini sistem sisteme sistemin sitede
sitedeki sitedekiyle siteden sitenin siteye siteyle siyah siz sizin sizinki sizinkiler slibi slibindeki
slipinde slipindeki sn sol soldan son sona sonda sonra sonradan sonraki sonrakilere sonraya sonu sonucu sonuna
sonunda sonundan sonunu sor sormak soru sorulan sorular sorulmaz sorulur soruluyor sorun sorunca sorunlar
sorunlu sorunlular sorunu sorusunu soyad sss stok stokla stoklu stokta stoktan su sube sunucu sunucuda
sunucudakini sunucunun sunucusuna sunucusunda sunucuya susar susturuldu sut sutun sutunlar ta tabletler
tablette tablo tabloda tablodan tablolar tadilat tahmin tahmindir tahmini tahminidir tahsil tahsilat tahsilata
tahsilattan taki takim takvimde takvimi talebi tam tamam tamamen tamamla tamamlanabilir tamamlanamaz tamamlanan
tamamlananlar tamamlanmaz tamamlar tamamlayan tane tanesi tarif tarih tarihe tarihi tarihinde tarihine tarihini
tarihiyle tarihler tarihleriyle tarihli tarihten taslak taslakta tatil tazelenir te tek teknik tekrar tekstili
telefon telefona telefonda telefondaki telefondan telefonla telefonlar telefonu telefonum telefonun telefonuna
telefonunda telefonunuz telefonunuza telefonunuzdaki telefonunuzu tem tema temaya temizle temizleyin temizlik
tercih terminaliyle termometreyi termostat ters teslim teslimat teslimde teslimden teslime teslimi tipi tire
tireden toplam toplama toplamdan toplu transferi transferine transferiyle transferle tutar tutardaki tutardan
tutarla tutarlar tutarlarla tutmuyor tutmuyorsa tuttu tutulmadan tutulmaz tutulur tutun tutuyor un unda undan
unuttum unutulan unvan urun uyan uyar uygula uygulama uygulamada uygulamadaki uygulamadan uygulamalar
uygulamaya uygulamayla uygulamaz uygulananlar uygulanmayacak uygulanmayan uygulanmaz uygular uygun uyku uykuya
uymuyor uyumaz uyumu uyumunu uyuyor uzakta uzaktaki uzaktan uzat uzatma uzun vade var vardiya varken varsa ve
ver verdim verdiyseniz veresiye vergi vergisi veri verildi verildiyse verilecek verilemez verilen veriler
verilerinizi verilir verilmedi verilmeyi verilmez verilmiyor verin verince verip verir verisi verisini vermeden
vermedi vermezseniz vermiyor vitrinde webde webin wi ya yan yana yap yapabilir yapamaz yapan yapana yapar
yaparken yapma yapmak yapsa yatak yaz yazabilirsiniz yazan yazar yazarak yazarkasa yazarkasada yazarkasadan
yazma yazmadan ye yedek yedekle yedekler yedekleri yedekte yedekten yemek yeni yeniden yenile yenileme
yenilemeniz yenilendi yenilenecek yenilenemedi yenilenen yenilenir yenileniyor yenilenmeli yeniler yenilerini
yenileyebilirsiniz yenileyin yenileyince yenileyip yenisi yenisini yenisiyle yer yerde yerden yere yerel yeri
yerin yerinde yerine yerler yerlerde yerlere yeter yetki yetkiler yetkileri yetkilerini yetkilerinizi yetkili
yetkilinin yetkiliye yetkiliyle yetkiniz yetkisi yetkisinden yetkiye yetkiyi yetmiyor yi yine yinelenen
yinelenir yok yokken yoklar yoksa yoktu yoktur yol yola yolda yoldan yolla yolu yolunda yu yulaf yurt yuvarla
yuvarlama yuvarlamada yuvarlamayla zam zaman zamana zarar zarara zaten zayi zayisi zayisine zayiyi zeynep zil
zilde zili ziyaret ziyarette zorunlu zorunludur zorunluyken
`
    .split(/\s+/)
    .filter(Boolean),
);
