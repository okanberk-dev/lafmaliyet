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
asistan asistana asistanla ata atla atlanacak atlanacaklar atlananlar avans avanslar ay ayar ayarlama
ayarlanabilir ayarlanamayabilir ayarlar ayda aydaki aydan aylar az azalan azalt bakabilir bakabilirsiniz bakar
bakiye bakiyeleri bakiyesi bakiyeye banka bankaya banknot bara barda bardan barkod barkodla barkodlar barkodu
barkodun barkodunda barkodunu barkodunun bas basan basar basmada basmaz bayram beden bedeni bej bekleme
beklemeden beklemek beklemiyor beklenecek beklenen beklenenden beklenene bekleniyor beklenmeyen bekler
beklerken beklet bekletildi bekletilecek bekletilir bekletilmez bekletiyor bekletme bekletmek bekletmez
bekleyen bekleyenler bekleyin bekleyip bekliyor belge belgede belgedeki belgeler belgeleri belgelerin belgenin
belgesi belgesidir belgesinde belgesine belgesini belgesiz belgeye belgeyi belgeyle belirle belirleme
belirlendi belirler belirleyin belirsiz belli ben benzemiyor benzer beri beyan beyanname beyannamesi bicim
bildirdi bildirgesi bildirilecek bildirilemeyen bildirilir bildirim bildirimi bildiriminde bildirimine
bildirimiyle bildirimler bildirimlere bildirimleri bildirin bildirir bildirmedi bilgi bilgiler bilgileri
bilgileriniz bilgilerle bilgisayar bilgisayara bilgisayarda bilgisayardaki bilgisayardan bilgisi bilgisinde
bilinen biliniyor bilinmeyen bilinmez bilinmiyor bilinmiyorsa biliyor biliyorum bilmiyor binlik bir biraz
birazdan birbirinin birden birebir biri birikimli birim birimi biriminde birini biriyle birlikte biten bitenler
biter bitime bitince bitir bitirdikten bitirebilirsiniz bitirildi bitiriliyor bitirin bitirince bitirmeden
bitirmesini bitiyor bitki bitsin bitti bittikten bittiyse borca borcu bordro boy boylar boyluda boyu boyunca
bozuk bozulan bozuldu bozulsa bu bul buldu bulgu bulgular bulmak bulun bulunamayan bulunan bulundu bulunmayan
bulunur bulut buluta bulutta buluttan buna bundan bunu bunun bununla burada buradan buraya cadde cift cihaz
cihaza cihazda cihazdaki cihazdan cihazlar cihazlara cihazlardaki cins ciro ciroda cirodan cirosu cirosuna
cirosunun ciroya ciroyu cmt cum cuma cumartesi da daha dahil dahildir daire dairesi dakika dakikada damga dan
davet de defter defterdekinden defteri defterinde deger dek deki demeniz demoda demosunun demoyu den dene
deneme denemeniz denemesi denemeydi denemeyi denendi denene denenecek denenir deneniyor denenmeyecek denetim
denetimidir denetimini denetlenecek denetlenemedi denetlenemiyor denetlenir denetleniyor denetlenmedi denetler
denetleyin denetleyip deneyecek deneyin denince departman depo depoda depolar deposu depoya depoyu der derece
derleme derlenemedi destek destekle desteklemiyor desteklenmiyor devam devir devirle devirleri devirlerin
devirlerinde devralan devralma devredecek devreden devrederken devredildiyse devredilmez devret devri
devrindeki devrinden devriyle deyin deyince dikkat dil dilde dili dilimi dilimleri dilinde dilini dinliyor
diske diye diyene dk dokunarak dokundu dokunmatik dokunmaz dokunulan dokunulmaz dokunun dokununca dokunup
dokunur dolan dolar dolarsa doldu dolu doluluk dolunca dosya dosyada dosyadaki dosyadan dosyalar dosyaya
dosyayla duraklat duran durdu durdurana durduruldu durdurun durdurur durum duruma durumda durumdaysa durumu
durumuna durumuyla durur dururken duvar duyurular ebat ebatlar edebilir edelim eden eder edersiniz edildi
edilebilecek edilecek edilemez edilen edilip edilir edilmedi edilmeli edilmez edilsin edin edip ek eki
ekibinize ekin ekip ekle ekleme eklemek eklemesini eklendi eklenecek eklenemez eklenen eklenene eklenenler
eklenince eklenir eklenmeden eklenmedi eklenmez ekler ekleyin ekleyince ekleyip ekran ekrana ekranda ekrandaki
ekrandan ekranlar eksi eksik eksikle eksikleri eksiye ekstra ekstre el eldeki elektrik eline elle emin eminim
engel engeli engelleri entegrasyonu envanter erdi erer erken ertele erteleme ertelendi ertelenemez ertesi eski
eskileri eskisi eskisinden et etiketiyle etiketle etkilenmez etkiliyor etkiliyorsa etkin etkinlik etkisi
etkisizdir etme etmedi etmek etmez etti ev evdeki evet eyl eylemler eylemleri ezmez fark farkta fatura faturada
faturadan faturalar faturalardaki faturalardan faturaya fazla feneri fi firma firmaya fiyat fiyata fiyatla
fiyatlar fiziksel forma formunda formuyla galeriden garson garsona gece geceler gecenin gecikenler gecikti gel
geldi geldiniz geldiyse gelebilir gelecek gelecekte gelen gelene gelenleri gelince gelir gelirse geliyor
gelmedi gelmesi gelmez gelmiyor gelsin genel genelde geneli genellikle gereken gerekir gerekirse gerekiyorsa
gerekli gerekmez gerektirir gerektirmeyen geri getirilecek getirir gezin gibi gidecek gidemedi gidemez giden
gider gidere giderler giderleri giderlerle gidince gidiyor gir girdikten girebilirsiniz girecek giremez giren
girenler girer girerse girersiniz girildi girildiyse girilebilir girilecek girilecekler girilemez girilen
girilene girilenler girilince girilir girilirse giriliyor girilmeden girilmedi girilmez girin girintili girip
girmedi girmesi girmeyi girmeyin girmez girsin git gitmeden gitmedi gitmesin gitmeyecek gitmez gitmezse
gitmiyor gitti giyim gizle gizlemeyi gizlendi gizlenecek gizlenir gizli gri gruba grubu grubuna grup grupta
gruptaki haber hafta haftada hammadde hammaddeler hammaddeye hane haneli hanesi hangi hangilerinin hangisi
harcama harcamada harcamalar harcamaya hareket hareketi hareketler hareketleri hareketlerini harf harfiyle
harfle harfleri hasar hata havale haz hediye hediyesi hemen hep hepsi hepsini herkes herkese herkesin hesaba
hesap hesapla hesaplanmaz hesaplar hesaplarda hesapta hesaptan hf hijyen hizmet hizmetler iade iadede iadeleri
iadesi iadesinde iadesini iadesinin iki ikinci ikisi ikisini ikiz ikram ile ileri ilerledi ilerlemez
ilerletilmedi ilerletin ilerletme iletin iletir ilk ilkesiyle imi imza inceleyip inde indir indirildi
indirilecek indirilemedi indiriliyor indirilmesi indirim indirime indirimi indirimini indirimleri indirimli
indirimsiz indirin indirip indirmek indirmesi inen iner ini iniz inizi inizle inmeyen internete internetine
internetinizi internetteki iptal iptalde iptali iptaline iptaller iptalleri isim istasyon istasyonlar iste
istedi istek istekleri isteklerinizin istemez istemezseniz istemine istendi istenir istenirse istenmeyen
istensin ister isterse isteyen isteyenler isteyin istiyor ithalat itibaren itmedi iyle iz izi izin izlemek
izlenen izni kablolu kabloluda kablosunu kabul kabulde kabuldeki kabule kadar kadarki kafe kafede kafedeki
kafeden kafenin kafeniz kafeye kahve kal kala kalabilir kalacak kalacaklar kalamaz kalan kalandan kalem kalemde
kalemden kaleme kalemi kalemin kalemine kalemini kalemler kalemlerde kalemleri kalemlerin kalkar kamera
kameraya kamerayla kanal kanalda kapak kapanacak kapanan kapananlar kapananlardan kapanmaz kapat kapatana
kapatma kapatmak kapatmaya kapsamda kar karakter karakterden karamel karaokede karaokesi karar karara kararmaz
karekod karekodda karekodu kart kartla kartta karttan kas kasa kasada kasadaki kasadan kasalar kasaya kasiyer
kat katalog katalogda kategori kategoride kategoriden kategoriler kategorilerde kategorileri kategorinin
kategorisi kategorisini kategorisiz kategoriye kategoriyi kayar kaybederseniz kaybolan kayboldu kaybolmaz
kaybolur kayboluyor kayda kaydederseniz kaydedildi kaydedilemedi kaydedilir kaydediliyor kaydedilmedi
kaydedilmez kaydedin kaydedince kaydet kaydetme kaydetmeden kaydetmek kaydetti kaydettim kaynak kaynaklar
kaynakta kelime kenara kenardan kendi kendime kendini kendiniz kendinize kendisi kesemiyorsa keser kesilen
kesilir kesiliyorsa kesilmez kesilse kesimindedir kesinti kesintisi kesirli kez kilidi kilit kilitle
kilitlenmez kilitli kiloyla kim kime kimin kimle kimlik kimse kimsenin kipi kipinde kipindeki kipindeydi
kipinin kipte kira klasik klavye klavyesi klavyeyle kod kodda kodla kodlar kodlardan kodlu kodsuz kodu kodum
kodunda kodundaki kodundan kodunu kodunun kodunuz kodunuzla kodunuzu koduyla kolay koli kolileri komisyon
komisyonlar komisyonu komut komutla kondu konsol konsolu konsolun konsoluna konsolunda konsolundaki konsolundan
konsolunun kontrol konur koparmaz koptu kopuk kopyala korundu korunur korunuyor koruyucu koy koyu kozmetik
kredi kruvasan kullan kullanabilirsiniz kullanan kullanma kullanmak kuponu kur kurabilir kurabilirsiniz kural
kurala kurana kurdu kurduktan kurmaz kurtarma kurucu kurucusu kurulacak kurulan kuruldu kurulduysa kurulmaz
kurulsun kurulu kurulum kurulumda kurulumluktur kurulumu kurulumun kurulumunda kurulumunuz kurulunca kurulup
kurulur kuruluyor kurumlar kurun kurunca kurye kuryeye kusurlu kusurluysa kutu kutunuza kutusunun kutuya
kuyrukta le lekeli ler leri lerini li lisans liste listede listeden listelenemedi listelenen listelenir
listeleri listenin listesi listesinde listesinden listesine listesini listeye listeyi listeyle madde mahalle
makinesini mal mali maliyet maliyeti maliyetini maliyetiyle maliyetler malzeme malzemenin malzemesi marj masa
masada masadaki masalar masaya masraf matrah mavi merkez merkezde mesai mesajdaki metin metni mevcut meyveli mi
mikrofon miktar miktarfalse miktarlar miktarnull miktartrue misiniz mn mobil mod moddan modemde modemden modu
modunda modunu montaj montlu mu muaf muayene muhasebe muhasebeci mutfak na nakde nakdi nakdine nakdini nakit
nakiti nakitse nakitten nda ndaki ndan nde nden ne neden nedene nedeni nedeninde nedenini nedeniyle nedenler
negatif neler nerede nereden neredeyse nereye nevresim neyi neyin ni nin nis nitelik nitelikler nitelikte nokta
nota notlar notu numune numuneyi nun oca oda ok okuma okunan okundu okunmuyorsa okunur okunuyor okur okut
okutabilir okutan okutanlara okutarak okutma okutmada okutmadaki okutmak okutmalar okutmaya okuttu okutulacak
okutulan okutulanlar okutulanlarla okutulduysa okutulmayan okutulmaz okutulunca okutuluyor okutun okutuyor
okuyabilir okuyamaz okuyucu okuyucusu okuyucusuyla okuyucuyla okuyun olabilir olacak olamaz olan olanlar olarak
olaylar oldu olduysa olmadan olmayabilir olmayan olmayanlar olmaz olsun olun olunca olup olur olursa ona onay
onaya onayda onaydan onayla onaylama onaylamadan onaylamak onaylanan onaylanmaz onaylar onaylarsa onaylayabilir
onaylayacak onaylayamaz onaylayan oncesi ondan onlara onu onun orada oradan oralarda oran orandaki oranla
oranlara oraya orijinal ort orta ortada ortak ortalama ortanca otomatik oturum oturumda oturumlar oturumu
oturumunuz ozeti paket paketinin paleti panelde paneldeki panelden panele paneli panelin panelinde panelindeki
panelinden paneline panelini panelinin panelinize panelinizi panelinki paneliyle panelle panoya para parametre
parasut parola parolada parolalar parolayla partilerle pasif patron patrona patronun paya paz pazar pazartesi
pencere pencerede penceresi penceresinde penceresinden penceresine penceresinin pencereyi pencereyle perakende
personel personele personeli personelin pik platformda platformdaki platformlara platformu platformun porsiyon
posta postadaki postalar postayla prim prizdeyken profil profilde profili profilinde profilini programdan
programlara projedeki projeye pzt raf rafta raftaki rakam rakama rakamdan rakamlar rapor raporda raporlar
raporlarda raporu raporudur raporun raporuna raporunda raporundan raporunu raporuyla reddeder reddedildi
reddedilen reddedin reddet reddetti reddi reklam rengi renginizi renk renkleri restoran ret reyon rezerv
rezervasyon rezervasyonda rezervasyonlar rezervasyonsuz rezervasyonu rol rolde roldeki rolden rolle roller
rollere rulo sa saat saate saati saatinde saatinden saatine saatini saatiyle saatler saatlere saatleri
saatlerin saatli saatlik saatsiz saatte saattekidir saattir sabah sabahki sabit sabitle sabitleme sabitlemesi
sabitlemeyi sabitlendi sabitlenir sabitlensin sabitler sahibe sahibi sahibin sahibine sahibiyle sahip sahipken
sahiplikten sahiptir sakin saklama saklamaz saklanan sal saniye saniyede sapma satan satanlar satir satirlar
satmaz sayar sayfa sayfada sayfadakileri sayfadan sayfalama sayfalar sayfaya sayi sayilan saymak saymaya saymaz
seferde seferlik sekme sekmede sekmeleri sekmesinde sekmesiyle sekmeyi senaryo senkron sepet sepeti sepetler
serbest seri seriden serileri servis servisi servisine ses sesi sesini sesinin sesler sesleri seslerinin sesli
sessiz seti setleri seviyeler si sil silebilirsiniz silemez siler silin silindi silinecek silinemez silinen
silinir silinmeden silinmedi silinmeli silinmesini silinmez silinsin silme silmek simgesi simgesinden sini
sistem sisteme sistemin sitede sitedeki sitedekiyle siteden sitenin siteye siteyle siyah siz sizin sizinki
sizinkiler slibi slibindeki slipinde slipindeki sn sol soldan son sona sonda sonra sonradan sonraki sonraya
sonu sonucu sonuna sonunda sonundan sonunu sonuyla sor sormak soru sorulan sorular sorulmaz sorulur soruluyor
sorun sorunca sorunlar sorunlu sorunlular sorunu sorusunu soyad sss stok stokla stoklu stokta stoktan su sube
sunucu sunucuda sunucudakini sunucunun sunucusuna sunucusunda sunucuya susar susturuldu sut sutun sutunlar ta
tabletler tablette tablo tabloda tablodan tablolar tadilat tahmin tahmindir tahmini tahminidir tahsil tahsilat
tahsilata tahsilattan taki takim takvimde takvimi talebi tam tamam tamamen tamamla tamamlanabilir tamamlanamaz
tamamlanan tamamlananlar tamamlanmaz tamamlar tamamlayan tane tanesi tarif tarih tarihe tarihi tarihinde
tarihine tarihli tarihten taslak taslakta tatil tazelenir te tek teknik tekrar tekstili telefon telefona
telefonda telefondaki telefondan telefonla telefonlar telefonu telefonum telefonun telefonuna telefonunda
telefonunuz telefonunuza telefonunuzdaki telefonunuzu tem tema temaya temizle temizleyin temizlik tercih
terminaliyle ters teslim teslimat teslimde teslimden teslime teslimi tipi tire tireden toplam toplama toplamdan
toplu transferi transferine transferiyle transferle tut tutar tutardaki tutardan tutarla tutarlar tutarlarla
tutmuyor tutmuyorsa tuttu tutulmadan tutulmaz tutulur tutuluyor tutun tutuyor ucu un unda undan unuttum
unutulan unvan urun uyan uyar uygula uygulama uygulamada uygulamadaki uygulamadan uygulamalar uygulamaya
uygulamayla uygulamaz uygulananlar uygulanmayacak uygulanmayan uygulanmaz uygular uygun uyku uykuya uymuyor
uyumaz uyumu uyumunu uyuyor uzakta uzaktaki uzaktan uzat uzatma uzun vade vakti var vardiya varken varsa ve ver
verdi verdim veresiye vergi vergisi veri verildi verildiyse verilecek verilemez verilen veriler verilerinizi
verilir verilmedi verilmeyi verilmez verilmiyor verin verip verir verisi verisini vermeden vermedi vermezseniz
vermiyor vitrinde webde webin wi ya yan yana yap yapabilir yapamaz yapan yapana yapar yaparken yapma yapsa
yatak yaz yazan yazar yazarak yazarkasa yazarkasada yazarkasadan yazma yazmadan ye yedek yedekle yedekler
yedekleri yedekte yedekten yemek yeni yeniden yenile yenileme yenilemeniz yenilendi yenilenecek yenilenemedi
yenilenir yenileniyor yenilenmeli yeniler yenilerini yenileyebilirsiniz yenileyin yenileyince yenileyip yenisi
yenisini yenisiyle yer yerde yerden yere yerel yeri yerin yerinde yerine yerler yerlerde yerlere yeter yetki
yetkiler yetkileri yetkilerini yetkilerinizi yetkili yetkilinin yetkiliye yetkiliyle yetkiniz yetkisi
yetkisinden yetkiye yetkiyi yetmiyor yi yine yinelenen yinelenir yok yokken yoklar yoksa yoktu yoktur yol yola
yolda yoldan yolla yolu yolunda yu yulaf yurt yuvarla yuvarlama yuvarlamada yuvarlamayla zam zaman zamana zarar
zarara zaten zayi zayisi zayiyi zayiyse zil zili ziyaret ziyarette zorunlu zorunludur zorunluyken
`
    .split(/\s+/)
    .filter(Boolean),
);
