// Üretilen dosya: npx tsx scripts/turkce-ascii.ts (elle değiştirilmez; İngilizcede de sözcük olanı src/lib/dil/terimler.ts › INGILIZCEDE_DE_VAR'a yazın)

/** Türkçe harf içermeyen Türkçe sözcükler (küçük harf): İngilizce metinde kalmışsa çevrilmemiş demektir */
export const TURKCE_ASCII: ReadonlySet<string> = new Set(
  `
abonelik acil ada adedi adedin adedini adediyle adet adetle adetler adetleri adetleriyle adetten adisyon
adisyona adisyonda adisyondaki adisyondan adisyonlar adisyonlarda adisyonlardan adisyonu adisyonun adisyonunu
adla adlar adlarla adres adrese adresi adresin adresinden adresine adresini adresinizi adresle adresler
adreslere adresleri adreslerinin adresli adreste adresten afiyet aidat aileye ait aktar aktarma aktarmalar
aktif al alabilirsiniz alacak alan alana alanlar alanlara alma almak almaya almayacak almaz alt alta alternatif
altta ama ambalaj ana anahtar anahtarla anahtarlar analiz ancak anda andaki andan anki anla ara arada arama
aramada aramak aramayla aranacaklar aranan arayabilirsiniz arayla arda arka arkaya artan artar asgari asistan
asistana asistanla ata atla atlanacak atlanacaklar atlananlar avans avanslar ay aya ayar ayarlama ayarlanabilir
ayarlanamayabilir ayarlar ayarlarla ayda aydaki aydan aylar az azalan azalt bakabilirsiniz bakacak bakar
bakarken bakiye bakiyeleri bakiyesi bakiyeye banka bankada bankalar bankaya banknot bara barda bardan barkod
barkodla barkodlar barkodu barkodun barkodunda barkodunu barkodunun bas basan basar basmada basmaz bayram beden
bedeni bej bekleme beklemede beklemeden beklemek beklemiyor beklenecek beklenen beklenenden beklenene beklenir
bekleniyor beklenmeyen bekler beklerken beklet bekletildi bekletilecek bekletilir bekletilmez bekletiyor
bekletme bekletmek bekletmez bekleyen bekleyenler bekleyin bekleyip bekliyor belge belgede belgedeki belgeler
belgeleri belgelerin belgenin belgesi belgesidir belgesinde belgesine belgesini belgesiyle belgesiz belgeye
belgeyi belgeyle belirle belirleme belirlendi belirler belirleyin belirsiz belli ben benzemiyor benzer beri bey
beyan beyanname beyannamesi bicim bildirdi bildirebilirsiniz bildirgesi bildirilecek bildirilemeyen bildirilir
bildirim bildirimdeki bildirimi bildiriminde bildirimine bildiriminin bildiriminiz bildirimler bildirimlere
bildirimleri bildirimlerim bildirin bildirir bildirmedi bildirmediniz bilgi bilgiler bilgileri bilgileriniz
bilgilerle bilgisayar bilgisayara bilgisayarda bilgisayardaki bilgisayardan bilgisi bilgisinde bilinen
biliniyor bilinmeyen bilinmez bilinmiyor bilinmiyorsa biliyor biliyorum bilmiyor binlik bir biraz birazdan
birbirini birbirinin birden birebir biri birikimli birim birimdeki birimi biriminde birimine birimini birinden
birini biriyle birlikte biten bitenler biter bitime bitince bitir bitirdikten bitirebilirsiniz bitirildi
bitiriliyor bitirin bitirince bitirmeden bitirmesini bitiyor bitki bitsin bitti bittikten bittiyse borca borcu
bordro boy boylar boyluda boyu boyunca bozar bozuk bozulan bozuldu bozulsa bu bul bulgu bulgular bulmak bulun
bulunamayan bulunan bulundu bulunmayan bulunur bulut buluta bulutta buluttan buna bundan bunlar bunu bunun
bununla burada buradaki buradan buraya buz cadde cift cihaz cihaza cihazda cihazdaki cihazdan cihazlar
cihazlara cihazlarda cihazlardaki cins ciro ciroda cirodan cirosu cirosuna cirosundan cirosunun ciroya ciroyla
ciroyu cmt cum cuma cumartesi da daha dahil dahildir dahilse daire dairesi daki dakika dakikada damga dan davet
dayanak de dedi dediniz defter defterde defterdeki defterdekinden deftere defteri defterin defterine defterini
deger dek deki demektir demeniz demoda demosunun demoyu den dene deneme denemeniz denemesi denemeydi denemeyi
denendi denene denenecek denenir deneniyor denenmeyecek dener denetim denetimidir denetimini denetlenecek
denetlenemedi denetlenemiyor denetlenir denetleniyor denetlenmedi denetler denetleyin denetleyip
deneyebilirsiniz deneyecek deneyin denince departman depo depoda depolar deposu depoya depoyu der derece
derleme derlenemedi destek destekle desteklemiyor desteklenmiyor deterjan devam devir devirden devirle
devirleri devirlerin devirlerinde devralan devralma devredecek devreden devrederken devredildiyse devredilmez
devret devri devrindeki devrinden devrine devriyle deyin deyince dikkat dil dilde dili dilim dilimi dilimleri
dilimlik dilinde dilini dinliyor dir diske diye diyebilir diyebilirsiniz diyene dk dokunarak dokundu dokunmatik
dokunmaz dokunulan dokunulmaz dokunun dokununca dokunup dokunur dolan dolar dolarsa doldu doldur doldurulacak
doldurulan dolduruldu doldurur dolu doluluk dolunca dosya dosyada dosyadaki dosyadan dosyalar dosyaya dosyayla
duraklat duran durdu durdur durdurana durduruldu durdurulsun durdurulup durdurun durdurur durum duruma
durumdaysa durumu durumuyla durur dururken duruyor duvar duyurular ebat ebatlar edebilir edecek edelim eden
eder edersiniz edildi edilebilecek edilecek edilemez edilen edileni edilince edilip edilir edilmedi edilmeli
edilmez edilsin edin edip ek eki ekibinize ekin ekip ekle eklediyseniz ekleme eklemek eklemeler eklemesini
eklemeyin eklemezseniz eklendi eklenebilir eklenecek eklenemedi eklenemez eklenemiyor eklenen eklenene
eklenenler eklenince eklenir ekleniyor eklenmeden eklenmedi eklenmez eklensin ekler eklersiniz ekleyemezsiniz
ekleyin ekleyince ekleyip ekran ekrana ekranda ekrandaki ekrandakinden ekrandan ekranlar eksi eksik eksikle
eksikleri eksiye ekstra ekstre el eldeki elden elektrik eline elle emin eminim emniyet engel engeli engelleri
entegrasyonu envanter erdi erer erken ertele erteleme ertelendi ertelenemez ertesi eski eskileri eskisi
eskisinden et etiketiyle etiketle etkilenmez etkiliyor etkiliyorsa etkin etkinlik etkisi etkisini etkisizdir
etme etmedi etmek etmez etti ev evdeki evet eyl eylemler eylemleri ezmez fark farklar farkta fatura faturada
faturadaki faturadan faturalar faturalara faturalarda faturalardaki faturalardan faturalarla faturaya faturayla
fazla feneri fi firma firmaya fiyat fiyata fiyatla fiyatlar fiziksel forma formda formun formunda formuyla
galeriden garson garsona gece geceler gecenin gecikenler gecikti gel geldi geldiniz geldiyse gelebilir gelecek
gelecekse gelecekte gelen gelene geleni gelenler gelince gelir gelirse geliyor gelmedi gelmesi gelmeye gelmeyen
gelmez gelmezse gelmiyor gelse gelsin genel genelde geneli geneline genelinin genellikle gerek gereken
gerekenden gerekir gerekirse gerekiyordu gerekiyorsa gerekli gerekmez gerektirir gerektirmeyen geri geriye
getirildi getirilecek getirip getirir gezin gibi gidecek gidemedi gidemez giden gider giderde gidere gideri
giderine giderler giderleri giderlerle gidiyor gir girdi girdiklerini girdikten girdirin girdiyse girebilir
girecek giremez giren girenler girer girerse girerseniz girersiniz girildi girildiyse girilebilir girilecek
girilecekler girilemez girilen girilene girilince girilir giriliyor girilmeden girilmedi girilmeyen girilmez
girilmezse girin girince girintili girip girme girmedi girmesi girmeyen girmeyin girmez girsin git gitmeden
gitmedi gitmesin gitmeyecek gitmez gitmezse gitmiyor gitti giyim gizle gizlemeyi gizlendi gizlenecek gizlenir
gizli gr gram gri gruba grubu grubun grubuna grubunu grup gruplar gruplara grupta gruptaki haber hafta haftada
halka hammadde hammaddeler hammaddelerde hammaddelere hammaddenin hammaddeye hane haneli hanesi hangi
hangilerinin hangisi harcama harcamada harcamalar harcamalara harcamaya hareket hareketi hareketinden
hareketler hareketleri hareketlerinden hareketlerine hareketlerini harf harfiyle harfle harfleri hasar hata
havale havuz havuzda haz hedefin hediye hediyesi hemen hep hepsi hepsine hepsini hepsinin herkes herkese
herkesin hesaba hesap hesapla hesaplanan hesaplanmaz hesaplar hesaplarda hesapta hesaptaki hesaptan hf hijyen
hizmet hizmetler iade iadede iadeler iadeleri iadenin iadesi iadesinde iadesini iadesinin iki ikinci ikisi
ikisini ikiz ikram ikramla ile ileri ileriye ilerledi ilerlemesi iletin iletir iletiyi ilgileniyor ilgili ilk
ilkesiyle imi imza inceleyip inde indir indirildi indirilecek indirilemedi indiriliyor indirilmedi indirilmesi
indirim indirime indirimi indirimini indirimleri indirimli indirimsiz indirin indirip indirmek indirmesi inen
iner ini iniz inizi inizle inmeyen internete internetine internetinizi internetteki iptal iptalde iptali
iptaline iptaller iptalleri ise isim istasyon istasyonlar iste istedi istek istekle istekleri isteklerini
isteklerinizin istekte istekten istemez istemezseniz istemine istendi istenir istenirse istenmeyen istenmez
istensin ister isterse isteyen isteyenler isteyin istiyor ithalat itibaren itmedi iyle iz izi izin izlemek
izlenen izlenir izlenmeyen izlenmeyenler izlenmiyor izni kablolu kabloluda kablosunu kabul kabulde kabuldeki
kabule kadar kadarki kafe kafede kafedeki kafeden kafenin kafeniz kafeye kahve kal kala kalabilir kalacak
kalacaklar kalamaz kalan kalandan kalanlar kalem kalemde kalemden kaleme kalemi kalemin kalemine kalemini
kalemler kalemlerde kalemlere kalemleri kalemlerin kalemlerinde kalemlerini kalemleriyle kalemlik kalemse
kalkar kalmak kalmayan kamera kameraya kamerayla kanal kanalda kapak kapanacak kapanan kapananlar kapananlardan
kapanmaz kapat kapatacak kapatan kapatana kapatma kapatmak kapatmaya kapsamda kapsar kar karakter karakterden
karakterle karamel karaokede karaokesi karar karara kararmaz karekod karekodda karekodu kargo kart kartla
kartta karttan kas kasa kasada kasadaki kasadan kasalar kasaya kasiyer kat katalog katalogda kategori
kategoride kategoriden kategoriler kategorilerde kategorileri kategorinin kategorisi kategorisindeki
kategorisini kategorisiz kategoriye kategoriyi katman kayar kaybederseniz kaybolan kayboldu kaybolmaz kaybolur
kayboluyor kayda kaydedebilirsiniz kaydeden kaydederseniz kaydedildi kaydedilecek kaydedilemedi kaydedilir
kaydedilirse kaydediliyor kaydedilmedi kaydedilmez kaydedilsin kaydedin kaydedince kaydet kaydetme kaydetmeden
kaydetmek kaydetti kaydettim kaynak kaynaklar kaynakta kelime kenara kenardan kenarlar kenarlardan kendi
kendime kendini kendinize kendisi kendisinin kesemiyorsa keser kesik kesildi kesilen kesilir kesiliyorsa
kesilmez kesilse kesimindedir kesin kesindir kesinti kesintisi kesirli kez kilidi kilit kilitle kilitlendi
kilitlendikten kilitlenince kilitleniyor kilitlenmez kilitleyin kilitleyince kilitli kiloyla kim kime kimin
kimle kimlik kimse kimsenin kipi kipinde kipindeki kipindeydi kipinin kipte kira klasik klavye klavyesi
klavyeyle kod kodda kodla kodlar kodlardan kodlu kodsuz kodu kodum kodunda kodundaki kodundan kodunu kodunun
kodunuz kodunuzla kodunuzu koduyla kolay koli kolileri komisyon komisyonlar komisyonu komut komutla kondu
konsol konsolu konsolun konsoluna konsolunda konsolundaki konsolundan konsolunun kontrol kontroller konu konuda
konur koparmaz koptu kopuk kopyala korundu korunur korunuyor koruyucu kota koy koyu koyun kozmetik kredi
kredisi kritik kullan kullanabilirsiniz kullanan kullanma kullanmak kullanmaz kupon kur kurabilir
kurabilirsiniz kural kurala kurana kurdu kurduktan kurmaz kurtarma kurucu kurucusu kurulacak kurulan kuruldu
kurulduysa kurulmaz kurulsun kurulu kurulum kurulumda kurulumluktur kurulumu kurulumun kurulumunda kurulumunuz
kurulunca kurulup kurulur kuruluyor kurumlar kurun kurunca kurye kusurlu kusurluysa kutu kutuda kutunuza kutusu
kutusunun kutuya kuyrukta la lar le lekeli ler leri lerini li lisans liste listede listedeki listeden
listelenemedi listelenen listelenir listeleri listenin listesi listesinde listesindeki listesinden listesine
listesini listesinin listesiyle listeye listeyi listeyle litreyle madde mahalle mahsubu makinesini mal mali
maliyet maliyeti maliyetini maliyetiyle maliyetle maliyetler maliyetlerde malzeme malzemeler malzemelerde
malzemenin malzemesi malzemeye malzemeyi marj masa masada masadaki masalar masaya masraf matrah mavi merkez
merkezde mesai mesajdaki metin metni mevcut meyveli mi mikrofon miktar miktarlar misiniz miydi mn mobil mod
moddan modelle modemde modemden modu modunda modunu montaj montlu mu muaf muayene muhasebe muhasebeci mutfak na
nakde nakdi nakdine nakdini nakit nakiti nakitse nakitten nda ndaki ndan nde nden ne neden nedene nedeni
nedeninde nedenini nedeniyle nedenler negatif neler nerede nereden neredeyse nereye nevresim neye neyi neyin ni
nin nis nitelik nitelikler nitelikte nokta normalde nota notlar notsuz notu numune numuneyi nun oca oda ok okan
oku okuma okunan okundu okunmuyorsa okununca okunur okunurken okunuyor okur okut okutabilir okutan okutanlara
okutarak okutma okutmada okutmadaki okutmak okutmalar okutmaya okuttu okutulacak okutulan okutulanlar
okutulanlarla okutulduysa okutulmayan okutulmaz okutulunca okutuluyor okutun okutuyor okuyabilir okuyamaz
okuyan okuyucu okuyucusu okuyucusuyla okuyucuyla okuyun olabilir olabilirsiniz olacak olamaz olan olanlar
olanlara olarak olay olaylar oldu olduysa olmadan olmayan olmayanlar olmaz olsun olun olunca olup olur olursa
ona onay onaya onayda onaydan onayla onaylama onaylamadan onaylamak onaylanamaz onaylanan onaylanana onaylanmaz
onaylar onaylarsa onaylayabilir onaylayacak onaylayamaz onaylayan oncesi ondan onlar onlara onlarda onu onun
onunkinin orada oradaki oradan oralarda oran orandaki oranla oranlar oranlara oraya orijinal ort orta ortada
ortak ortalama ortamda ortanca otomatik oturum oturumda oturumlar oturumu oturumunuz ozeti paket paketinin
pakette paleti panelde paneldeki panelden panele paneli panelin panelinde panelindeki panelinden paneline
panelinin panelinize panelinizi panelinki paneliyle panelle panoya para parametre parasut parlama parola
parolada parolalar parolayla parti partiden partiler partilerle partisinden pasif pasta patron patrona patronun
paya paz pazar pazartesi pencere pencerede penceresi penceresinde penceresinden penceresine penceresinin
pencereyi pencereyle perakende personel personele personeli personelin pik plana platformda platformdaki
platformlara platformu platformun porsiyon posta postadaki postalar postayla prim prizdeyken profil profilde
profili profilinde profilini programdan programlara pzt raf rafa rafta raftaki rakam rakama rakamdan rakamla
rakamlar rakamlardan rakamlarla rapor rapora raporda rapordaki rapordan raporla raporlar raporlarda raporsuz
raporu raporudur raporun raporuna raporunda raporundakinden raporundan raporunkinden raporunu raporunun
raporuyla reddeder reddedildi reddedilen reddedin reddet reddetti reddi reklam rengi renginizi renk renkleri
renkli restoran ret reyon rezerv rezervasyon rezervasyonda rezervasyonlar rezervasyonsuz rezervasyonu rol rolde
roldeki rolden rolle roller rollere rulo sa saat saate saati saatinde saatinden saatine saatini saatiyle
saatler saatlere saatleri saatlerin saatli saatlik saatsiz saatte saattekidir saattir sabah sabahki sabit
sabitle sabitleme sabitlemesi sabitlemeyi sabitlendi sabitlenir sabitlensin sabitler sahibe sahibi sahibin
sahibine sahibiyle sahip sahipken sahiplikten sahipsiz sahiptir sakin saklama saklamaz saklanan saklanandan
saklanmadan sal saniye saniyede sapma satan satanlar satir satirlar satmaz sayabilirsiniz sayan sayanlar sayar
sayfa sayfada sayfadakileri sayfadan sayfalama sayfalar sayfaya sayi sayilan sayma saymak saymaya saymaz
seferde seferlik seferlikti sekme sekmede sekmeleri sekmesinde sekmesiyle sekmeyi senaryo senet senkron sepet
sepeti sepetler serbest seri seriden serileri servis servise servisi servisin servisine servisinin ses sesi
sesini sesinin sesler sesleri seslerinin sesli sessiz seti setleri seviye seviyeler seviyeye si sil sildi
silebilir silemez silene siler silerseniz silik silin silindi silinecek silinemez silinen silinene silinenler
silinince silinir silinmeden silinmedi silinmesini silinmez silinse silinsin silip silme silmek silmeyi simgesi
simgesinden sinden sine sini sinin sistem sisteme sistemin sitede sitedeki sitedekiyle siteden sitenin siteye
siteyle siyah siyle siz sizin sizinki sizinkiler slibi slibindeki slipinde slipindeki slipleri sn sohbeti sol
soldan solu soluk son sona sonda sonra sonradan sonraki sonraya sonu sonucu sonucun sonuna sonunda sonundan
sonunu sonunun sonuyla sor sorar sormak soru sorulan sorular sorulmaz sorulur soruluyor sorun sorunca sorunlar
sorunlu sorunlular sorunu sorusunu soyad sss stok stokla stoklu stokta stoktan stokun su sube sunucu sunucuda
sunucudakini sunucunun sunucusuna sunucusunda sunucuya susar susturuldu sut sutun sutunlar ta tabletler
tablette tablo tabloda tablodan tablolar tablosunda tadilat tahmin tahmindir tahmine tahmini tahminidir
tahminin tahsil tahsilat tahsilata tahsilatlar tahsilattan taki takim takini takiyle takvimde takvimi talebi
tam tamam tamamen tamamla tamamlanabilir tamamlanamaz tamamlanan tamamlananlar tamamlanmaz tamamlar tamamlayan
tamir tane tanesi tanesinin tara taramadan taranmaz tarif tarih tarihe tarihi tarihinde tarihinden tarihine
tarihiyle tarihli tarihten taslak taslakta taslaktan tatil tazelenir te tedarik tek teknik tekrar tekstili
telefon telefona telefonda telefondaki telefondan telefonla telefonlar telefonu telefonum telefonun telefonuna
telefonunda telefonunuz telefonunuza telefonunuzdaki telefonunuzu tem tema temaya temizle temizlendi
temizlenince temizlenmesini temizlensin temizler temizleyin temizlik tercih terminaliyle ters teslim teslimat
teslimde teslimden teslime teslimi teslimleri tipi tire tireden toplam toplama toplamdan toplamlara toplu
transferde transfere transferi transferin transferine transferiyle transferle turuncu tutar tutarda tutardaki
tutardan tutarla tutarlar tutarlarla tutmaz tutmuyor tutmuyorsa tuttu tutulmadan tutulmaz tutulur tutuluyor
tutun tutup tutuyor un unda undan unki unun unuttum unutulan unvan urun uyan uyar uygula uygulama uygulamada
uygulamadaki uygulamadan uygulamalar uygulamaya uygulamayla uygulamaz uygulanacak uygulananlar uygulanmayacak
uygulanmayan uygulanmaz uygular uygun uyku uykuya uymuyor uyumaz uyumlu uyumu uyumunu uyuyor uzakta uzaktaki
uzaktan uzat uzatma uzun uzunsa vade var vardiya varken varsa ve ver verdi verdim veresiye vergi vergisi veri
verildi verildiyse verilecek verilemez verilen veriler verilerinizi verilir verilmedi verilmeyi verilmez
verilmiyor verin verip verir verisi verisini veriyle vermeden vermedi vermek vermesini vermezseniz vermiyor
veya vitrinde webde webin wi ya yan yana yanda yandan yap yapabilir yapamaz yapan yapana yapar yaparken yapay
yapma yapsa yatak yaz yazabilir yazamaz yazan yazar yazarak yazarkasa yazarkasada yazarkasadan yazarken yazma
yazmadan yazmak yazmamak yazmaya ye yedek yedekle yedekler yedekleri yedekte yedekten yemek yeni yeniden yenile
yenileme yenilemeniz yenilendi yenilenecek yenilenemedi yenilenince yenilenir yenileniyor yenilenmeli yeniler
yenilerini yenileyebilirsiniz yenileyin yenileyince yenileyip yenisi yenisini yenisiyle yer yerde yerden yere
yerel yeri yerin yerinde yerine yerini yerler yerlerde yerlere yeter yetki yetkiler yetkileri yetkilerini
yetkilerinizi yetkili yetkilinin yetkiliye yetkiliyle yetkiniz yetkisi yetkisinden yetkisiz yetkiye yetkiyi
yetmedi yetmiyor yi yine yinelenen yinelenir yle yok yokken yoklar yoksa yoktu yoktur yol yola yolda yoldan
yolla yolu yolunda yu yulaf yurt yuvarla yuvarlama yuvarlamada yuvarlamayla zam zaman zamana zamlar zarar
zarara zaten zayi zayide zayisi zayisine zayiyi zil zilde zili zinciri ziyaret ziyarette zorunlu zorunludur
zorunluyken
`
    .split(/\s+/)
    .filter(Boolean),
);
