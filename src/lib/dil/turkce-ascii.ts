// Üretilen dosya: npx tsx scripts/turkce-ascii.ts (elle değiştirilmez; İngilizcede de sözcük olanı src/lib/dil/terimler.ts › INGILIZCEDE_DE_VAR'a yazın)

/** Türkçe harf içermeyen Türkçe sözcükler (küçük harf): İngilizce metinde kalmışsa çevrilmemiş demektir */
export const TURKCE_ASCII: ReadonlySet<string> = new Set(
  `
abonelik acil ada adedi adedin adedini adediyle adet adetle adetler adetleri adetleriyle adetten adisyon
adisyona adisyonda adisyondaki adisyondan adisyonlar adisyonlarda adisyonlardan adisyonu adisyonun adisyonunu
adla adlar adlarla adres adrese adresi adresin adresinden adresini adresinizi adresle adresler adreslere
adresleri adresli adreste afiyet aidat ait aktar aktarma aktarmalar aktif al alabilirsiniz alacak alan alana
alanlar alanlara alma almak almaya almayacak almaz alt alta alternatif altta ama ambalaj ana anahtar anahtarla
anahtarlar analiz ancak anda andaki andan anki anla ara arada arama aramada aramak aramayla aranacaklar aranan
arayabilirsiniz arda arka artan artar asistan asistana asistanla ata atla atlanacak atlanacaklar atlananlar
avans avanslar ay ayar ayarlama ayarlanabilir ayarlanamayabilir ayarlar ayarlarla ayda aydaki aydan aylar az
azalan azalt bakabilirsiniz bakacak bakar bakarken bakiye bakiyeleri bakiyesi bakiyeye banka bankada bankalar
bankaya banknot bara barda bardan barkod barkodla barkodlar barkodu barkodun barkodunda barkodunu barkodunun
bas basan basar basmada basmaz bayram beden bedeni bej bekleme beklemede beklemeden beklemek beklemiyor
beklenecek beklenen beklenenden beklenene beklenir bekleniyor beklenmeyen bekler beklerken beklet bekletildi
bekletilecek bekletilir bekletilmez bekletiyor bekletme bekletmek bekletmez bekleyen bekleyenler bekleyin
bekleyip bekliyor belge belgede belgedeki belgeler belgeleri belgelerin belgenin belgesi belgesidir belgesinde
belgesine belgesini belgesiyle belgesiz belgeye belgeyi belgeyle belirle belirleme belirlendi belirler
belirleyin belirsiz belli ben benzemiyor benzer beri bey beyan beyanname beyannamesi bicim bildirdi
bildirebilirsiniz bildirgesi bildirilecek bildirilemeyen bildirilir bildirim bildirimdeki bildirimi
bildiriminde bildirimine bildiriminin bildiriminiz bildirimler bildirimlere bildirimleri bildirimlerim bildirin
bildirir bildirmedi bildirmediniz bilgi bilgiler bilgileri bilgileriniz bilgilerle bilgisayar bilgisayara
bilgisayarda bilgisayardaki bilgisayardan bilgisi bilgisinde bilinen biliniyor bilinmeyen bilinmez bilinmiyor
bilinmiyorsa biliyor biliyorum bilmiyor binlik bir biraz birazdan birbirini birbirinin birden birebir biri
birikimli birim birimi biriminde birini biriyle birlikte biten bitenler biter bitime bitince bitir bitirdikten
bitirebilirsiniz bitirildi bitiriliyor bitirin bitirince bitirmeden bitirmesini bitiyor bitki bitsin bitti
bittikten bittiyse borca borcu bordro boy boylar boyluda boyu boyunca bozar bozuk bozulan bozulsa bu bul bulgu
bulgular bulmak bulun bulunamayan bulunan bulundu bulunmayan bulunur bulut buluta bulutta buluttan buna bundan
bunu bunun bununla burada buradaki buradan buraya buz cadde cift cihaz cihaza cihazda cihazdaki cihazdan
cihazlar cihazlara cihazlarda cihazlardaki cins ciro ciroda cirodan cirosu cirosuna cirosundan cirosunun ciroya
ciroyla ciroyu cmt cum cuma cumartesi da daha dahil dahildir dahilse daire dairesi daki dakika dakikada damga
dan davet dayanak de dedi dediniz defter defterdeki defterdekinden defteri defterini deger dek deki demeniz
demoda demosunun demoyu den dene deneme denemeniz denemesi denemeydi denemeyi denendi denene denenecek denenir
deneniyor denenmeyecek denetim denetimidir denetimini denetlenecek denetlenemedi denetlenemiyor denetlenir
denetleniyor denetlenmedi denetler denetleyin denetleyip deneyecek deneyin denince departman depo depoda
depolar deposu depoya depoyu der derece derleme derlenemedi destek destekle desteklemiyor desteklenmiyor devam
devir devirden devirle devirleri devirlerin devirlerinde devralan devralma devredecek devreden devrederken
devredildiyse devredilmez devret devri devrindeki devrinden devrine devriyle deyin deyince dikkat dil dilde
dili dilimi dilimleri dilinde dilini dinliyor dir diske diye diyebilirsiniz diyene dk dokunarak dokundu
dokunmatik dokunmaz dokunulan dokunulmaz dokunun dokununca dokunup dokunur dolan dolar dolarsa doldu doldur
dolduruldu doldurur dolu doluluk dolunca dosya dosyada dosyadaki dosyadan dosyalar dosyaya dosyayla duraklat
duran durdu durdurana durduruldu durdurun durdurur durum duruma durumdaysa durumu durumuyla durur dururken
duruyor duvar duyurular ebat ebatlar edebilir edelim eden eder edersiniz edildi edilebilecek edilecek edilemez
edilen edileni edilip edilir edilmedi edilmeli edilmez edilsin edin edip ek eki ekibinize ekin ekip ekle ekleme
eklemek eklemeler eklemesini eklemeyin eklendi eklenebilir eklenecek eklenemez eklenemiyor eklenen eklenene
eklenenler eklenince eklenir ekleniyor eklenmeden eklenmedi eklenmez ekler eklersiniz ekleyemezsiniz ekleyin
ekleyince ekleyip ekran ekrana ekranda ekrandaki ekrandan ekranlar eksi eksik eksikle eksikleri eksiye ekstra
ekstre el eldeki elektrik eline elle emin eminim engel engeli engelleri entegrasyonu envanter erdi erer erken
ertele erteleme ertelendi ertelenemez ertesi eski eskileri eskisi eskisinden et etiketiyle etiketle etkilenmez
etkiliyor etkiliyorsa etkin etkinlik etkisi etkisini etkisizdir etme etmedi etmek etmez etti ev evdeki evet eyl
eylemler eylemleri ezmez fark farklar farkta fatura faturada faturadan faturalar faturalardaki faturalardan
faturaya fazla feneri fi firma firmaya fiyat fiyata fiyatla fiyatlar fiziksel forma formda formun formunda
formuyla galeriden garson garsona gece geceler gecenin gecikenler gecikti gel geldi geldiniz geldiyse gelebilir
gelecek gelecekse gelecekte gelen gelene gelenler gelince gelir geliyor gelmedi gelmesi gelmeyen gelmez
gelmezse gelmiyor gelsin genel genelde geneli geneline genellikle gerek gereken gerekenden gerekir gerekirse
gerekiyorsa gerekli gerekmez gerektirir gerektirmeyen geri geriye getirilecek getirir gezin gibi gidecek
gidemedi gidemez giden gider gidere gideri giderine giderler giderleri giderlerle gidiyor gir girdi
girdiklerini girdikten girdirin girebilir girecek giremez giren girenler girer girerse girerseniz girersiniz
girildi girildiyse girilebilir girilecek girilecekler girilemez girilen girilene girilince girilir giriliyor
girilmeden girilmedi girilmez girin girintili girip girme girmedi girmesi girmez girsin git gitmeden gitmedi
gitmesin gitmeyecek gitmez gitmezse gitmiyor gitti giyim gizle gizlemeyi gizlendi gizlenecek gizlenir gizli gri
gruba grubu grubuna grup grupta gruptaki haber hafta haftada hammadde hammaddeler hammaddeye hane haneli hanesi
hangi hangilerinin hangisi harcama harcamada harcamalar harcamalara harcamaya hareket hareketi hareketinden
hareketler hareketleri hareketlerinden hareketlerini harf harfiyle harfle harfleri hasar hata havale haz hediye
hediyesi hemen hep hepsi hepsini herkes herkese herkesin hesaba hesap hesapla hesaplanmaz hesaplar hesaplarda
hesapta hesaptan hf hijyen hizmet hizmetler iade iadede iadeler iadeleri iadenin iadesi iadesinde iadesini
iadesinin iki ikinci ikisi ikisini ikiz ikram ile ileri ileriye ilerledi iletin iletir ilk ilkesiyle imi imza
inceleyip inde indir indirildi indirilecek indirilemedi indiriliyor indirilmesi indirim indirime indirimi
indirimini indirimleri indirimli indirimsiz indirin indirip indirmek indirmesi inen iner ini iniz inizi inizle
inmeyen internete internetine internetinizi internetteki iptal iptalde iptali iptaline iptaller iptalleri isim
istasyon istasyonlar iste istedi istek istekleri isteklerini isteklerinizin istekte istekten istemez
istemezseniz istemine istendi istenir istenirse istenmeyen istenmez istensin ister isterse isteyen isteyenler
isteyin istiyor ithalat itibaren itmedi iyle iz izi izin izlemek izlenen izni kablolu kabloluda kablosunu kabul
kabulde kabuldeki kabule kadar kadarki kafe kafede kafedeki kafeden kafenin kafeniz kafeye kahve kal kala
kalabilir kalacak kalacaklar kalamaz kalan kalandan kalem kalemde kalemden kaleme kalemi kalemin kalemine
kalemini kalemler kalemlerde kalemlere kalemleri kalemlerin kalkar kamera kameraya kamerayla kanal kanalda
kapak kapanacak kapanan kapananlar kapananlardan kapanmaz kapat kapatan kapatana kapatma kapatmak kapatmaya
kapsamda kapsar kar karakter karakterden karakterle karamel karaokede karaokesi karar karara kararmaz karekod
karekodda karekodu kargo kart kartla kartta karttan kas kasa kasada kasadaki kasadan kasalar kasaya kasiyer kat
katalog katalogda kategori kategoride kategoriden kategoriler kategorilerde kategorileri kategorinin kategorisi
kategorisindeki kategorisini kategorisiz kategoriye kategoriyi kayar kaybederseniz kaybolan kayboldu kaybolmaz
kaybolur kayboluyor kayda kaydedebilirsiniz kaydeden kaydederseniz kaydedildi kaydedilecek kaydedilemedi
kaydedilir kaydediliyor kaydedilmedi kaydedilmez kaydedin kaydedince kaydet kaydetme kaydetmeden kaydetmek
kaydetti kaydettim kaynak kaynaklar kaynakta kelime kenara kenardan kenarlar kenarlardan kendi kendime kendini
kendinize kendisi kendisinin kesemiyorsa keser kesik kesilen kesilir kesiliyorsa kesilmez kesilse kesimindedir
kesin kesinti kesintisi kesirli kez kilidi kilit kilitle kilitlendi kilitlendikten kilitlenince kilitleniyor
kilitlenmez kilitleyin kilitleyince kilitli kiloyla kim kime kimin kimle kimlik kimse kimsenin kipi kipinde
kipindeki kipindeydi kipinin kipte kira klasik klavye klavyesi klavyeyle kod kodda kodla kodlar kodlardan kodlu
kodsuz kodu kodum kodunda kodundaki kodundan kodunu kodunun kodunuz kodunuzla kodunuzu koduyla kolay koli
kolileri komisyon komisyonlar komisyonu komut komutla kondu konsol konsolu konsolun konsoluna konsolunda
konsolundaki konsolundan konsolunun kontrol kontroller konu konuda konur koparmaz koptu kopuk kopyala korundu
korunur korunuyor koruyucu koy koyu koyun kozmetik kredi kredisi kullan kullanabilirsiniz kullanan kullanma
kullanmak kupon kur kurabilir kurabilirsiniz kural kurala kurana kurdu kurduktan kurmaz kurtarma kurucu
kurucusu kurulacak kurulan kuruldu kurulduysa kurulmaz kurulsun kurulu kurulum kurulumda kurulumluktur kurulumu
kurulumun kurulumunda kurulumunuz kurulunca kurulup kurulur kuruluyor kurumlar kurun kurunca kurye kusurlu
kusurluysa kutu kutunuza kutusunun kutuya kuyrukta la le lekeli ler leri lerini li lisans liste listede
listeden listelenemedi listelenen listelenir listeleri listenin listesi listesinde listesinden listesine
listesini listesinin listeye listeyi listeyle madde mahalle mahsubu makinesini mal mali maliyet maliyeti
maliyetini maliyetiyle maliyetler malzemeyi marj masa masada masadaki masalar masaya masraf matrah mavi merkez
merkezde mesai mesajdaki metin metni mevcut meyveli mi mikrofon miktar miktarlar misiniz miydi mn mobil mod
moddan modemde modemden modu modunda modunu montaj montlu mu muaf muayene muhasebe muhasebeci mutfak na nakde
nakdi nakdine nakdini nakit nakiti nakitse nakitten nda ndaki ndan nde nden ne neden nedene nedeni nedeninde
nedenini nedeniyle nedenler negatif neler nerede nereden neredeyse nereye nevresim neye neyi neyin ni nin nis
nitelik nitelikler nitelikte nokta nota notlar notsuz notu numune numuneyi nun oca oda ok okan okuma okunan
okundu okunmuyorsa okununca okunur okunuyor okur okut okutabilir okutan okutanlara okutarak okutma okutmada
okutmadaki okutmak okutmalar okutmaya okuttu okutulacak okutulan okutulanlar okutulanlarla okutulduysa
okutulmayan okutulmaz okutulunca okutuluyor okutun okutuyor okuyabilir okuyamaz okuyan okuyucu okuyucusu
okuyucusuyla okuyucuyla okuyun olabilir olabilirsiniz olacak olamaz olan olanlar olanlara olarak olay olaylar
oldu olduysa olmadan olmayan olmayanlar olmaz olsun olun olunca olup olur olursa ona onay onaya onayda onaydan
onayla onaylama onaylamadan onaylamak onaylanamaz onaylanan onaylanmaz onaylar onaylarsa onaylayabilir
onaylayacak onaylayamaz onaylayan oncesi ondan onlara onu onun orada oradan oralarda oran orandaki oranla
oranlara oraya orijinal ort orta ortada ortak ortalama ortamda ortanca otomatik oturum oturumda oturumlar
oturumu oturumunuz ozeti paket paketinin paleti panelde paneldeki panelden panele paneli panelin panelinde
panelindeki panelinden paneline panelinin panelinize panelinizi panelinki paneliyle panelle panoya para
parametre parasut parlama parola parolada parolalar parolayla partilerle pasif patron patrona patronun paya paz
pazar pazartesi pencere pencerede penceresi penceresinde penceresinden penceresine penceresinin pencereyi
pencereyle perakende personel personele personeli personelin pik platformda platformdaki platformlara platformu
platformun porsiyon posta postadaki postalar postayla prim prizdeyken profil profilde profili profilinde
profilini programdan programlara pzt raf rafta raftaki rakam rakama rakamdan rakamla rakamlar rakamlardan
rakamlarla rapor rapora raporda rapordaki rapordan raporla raporlar raporlarda raporsuz raporu raporudur
raporun raporuna raporunda raporundakinden raporundan raporunkinden raporunu raporunun raporuyla reddeder
reddedildi reddedilen reddedin reddet reddetti reddi reklam rengi renginizi renk renkleri renkli restoran ret
reyon rezerv rezervasyon rezervasyonda rezervasyonlar rezervasyonsuz rezervasyonu rol rolde roldeki rolden
rolle roller rollere rulo sa saat saate saati saatinde saatinden saatine saatini saatiyle saatler saatlere
saatleri saatlerin saatli saatlik saatsiz saatte saattekidir saattir sabah sabahki sabit sabitle sabitleme
sabitlemesi sabitlemeyi sabitlendi sabitlenir sabitlensin sabitler sahibe sahibi sahibin sahibine sahibiyle
sahip sahipken sahiplikten sahipsiz sahiptir sakin saklama saklamaz saklanan saklanandan sal saniye saniyede
sapma satan satanlar satir satirlar satmaz sayan sayar sayfa sayfada sayfadakileri sayfadan sayfalama sayfalar
sayfaya sayi sayilan saymak saymaya saymaz seferde seferlik sekme sekmede sekmeleri sekmesinde sekmesiyle
sekmeyi senaryo senkron sepet sepeti sepetler serbest seri seriden serileri servis servisi servisine servisinin
ses sesi sesini sesinin sesler sesleri seslerinin sesli sessiz seti setleri seviyeler si sil silemez silene
siler silerseniz silik silin silindi silinecek silinemez silinen silinene silinenler silinince silinir
silinmeden silinmedi silinmesini silinmez silinsin silip silme silmek silmeyi simgesi simgesinden sinden sine
sini sinin sistem sisteme sistemin sitede sitedeki sitedekiyle siteden sitenin siteye siteyle siyah siyle siz
sizin sizinki sizinkiler slibi slibindeki slipinde slipindeki slipleri sn sohbeti sol soldan solu soluk son
sona sonda sonra sonradan sonraki sonraya sonu sonucu sonucun sonuna sonunda sonundan sonunu sonunun sonuyla
sor sormak soru sorulan sorular sorulmaz sorulur soruluyor sorun sorunca sorunlar sorunlu sorunlular sorunu
sorusunu soyad sss stok stokla stoklu stokta stoktan su sube sunucu sunucuda sunucudakini sunucunun sunucusuna
sunucusunda sunucuya susar susturuldu sut sutun sutunlar ta tabletler tablette tablo tabloda tablodan tablolar
tadilat tahmin tahmindir tahmini tahminidir tahsil tahsilat tahsilata tahsilatlar tahsilattan taki takim takini
takiyle takvimde takvimi talebi tam tamam tamamen tamamla tamamlanabilir tamamlanamaz tamamlanan tamamlananlar
tamamlanmaz tamamlar tamamlayan tamir tane tanesi tara taramadan taranmaz tarif tarih tarihe tarihi tarihinde
tarihine tarihli tarihten taslak taslakta tatil tazelenir te tek teknik tekrar tekstili telefon telefona
telefonda telefondaki telefondan telefonla telefonlar telefonu telefonum telefonun telefonuna telefonunda
telefonunuz telefonunuza telefonunuzdaki telefonunuzu tem tema temaya temizle temizlendi temizlenince
temizlensin temizler temizleyin temizlik tercih terminaliyle ters teslim teslimat teslimde teslimden teslime
teslimi teslimleri tipi tire tireden toplam toplama toplamdan toplamlara toplu transferi transferine
transferiyle transferle turuncu tutar tutarda tutardaki tutardan tutarla tutarlar tutarlarla tutmuyor
tutmuyorsa tuttu tutulmadan tutulmaz tutulur tutun tutup tutuyor un unda undan unki unun unuttum unutulan unvan
urun uyan uyar uygula uygulama uygulamada uygulamadaki uygulamadan uygulamalar uygulamaya uygulamayla uygulamaz
uygulananlar uygulanmayacak uygulanmayan uygulanmaz uygular uygun uyku uykuya uymuyor uyumaz uyumlu uyumu
uyumunu uyuyor uzakta uzaktaki uzaktan uzat uzatma uzun uzunsa vade var vardiya varken varsa ve ver verdim
veresiye vergi vergisi veri verildi verildiyse verilecek verilemez verilen veriler verilerinizi verilir
verilmedi verilmeyi verilmez verilmiyor verin verip verir verisi verisini veriyle vermeden vermedi vermek
vermesini vermezseniz vermiyor vitrinde webde webin wi ya yan yana yanda yandan yap yapabilir yapamaz yapan
yapana yapar yaparken yapay yapma yapsa yatak yaz yazabilir yazan yazar yazarak yazarkasa yazarkasada
yazarkasadan yazma yazmadan yazmaya ye yedek yedekle yedekler yedekleri yedekte yedekten yemek yeni yeniden
yenile yenileme yenilemeniz yenilendi yenilenecek yenilenemedi yenilenir yenileniyor yenilenmeli yeniler
yenilerini yenileyebilirsiniz yenileyin yenileyince yenileyip yenisi yenisini yenisiyle yer yerde yerden yere
yerel yeri yerin yerinde yerine yerler yerlerde yerlere yeter yetki yetkiler yetkileri yetkilerini
yetkilerinizi yetkili yetkilinin yetkiliye yetkiliyle yetkiniz yetkisi yetkisinden yetkiye yetkiyi yetmiyor yi
yine yinelenen yinelenir yle yok yokken yoklar yoksa yoktu yoktur yol yola yolda yoldan yolla yolu yolunda yu
yulaf yurt yuvarla yuvarlama yuvarlamada yuvarlamayla zam zaman zamana zarar zarara zaten zayi zayisi zayisine
zayiyi zil zilde zili zinciri ziyaret ziyarette zorunlu zorunludur zorunluyken
`
    .split(/\s+/)
    .filter(Boolean),
);
