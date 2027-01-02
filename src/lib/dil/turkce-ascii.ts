// Üretilen dosya: npx tsx scripts/turkce-ascii.ts (elle değiştirilmez; İngilizcede de sözcük olanı src/lib/dil/terimler.ts › INGILIZCEDE_DE_VAR'a yazın)

/** Türkçe harf içermeyen Türkçe sözcükler (küçük harf): İngilizce metinde kalmışsa çevrilmemiş demektir */
export const TURKCE_ASCII: ReadonlySet<string> = new Set(
  `
abonelik acele acil ada aday adda adedi adedin adedine adedini adedinin adediyle adet adetiyle adetle adetler
adetleri adetlerin adetlerini adetleriyle adetten adisyon adisyona adisyonda adisyondaki adisyondan adisyonlar
adisyonlarda adisyonlardan adisyonu adisyonun adisyonunu adla adlar adlarla adres adrese adresi adresin
adresinde adresinden adresine adresini adresinizi adresle adresler adreslere adresleri adreslerin adreslerine
adreslerinin adresli adreste adresten afiyet aidat aileye ait aittir ajan aktar aktarma aktarmada aktarmadan
aktarmalar aktif al alabilirsiniz alacak alamaz alan alana alanlar alanlara alarak alerjen alerjenler alma
almada almak almaya almayacak almaz alt alta alternatif altta alttaki ama ambalaj ambalaja ana anahtar anahtara
anahtardan anahtarla anahtarlar analiz analizi ancak anda andaki andan anki anla anonim ara arada aradaki arama
aramada aramak aramaya aramayla aranacaklar aranan arayabilirsiniz arayla arda arka arkaya artacak artan
artanlar artar artarsa asgari asistan asistana asistanda asistandan asistanla asla ata atama atamalar atanacak
atanmaz atla atlanacak atlanacaklar atlananlar atlanmaz avans avanslar avanstan ay aya ayar ayara ayarla
ayarlama ayarlamak ayarlanabilir ayarlanacak ayarlanamayabilir ayarlar ayarlardaki ayarlarla ayda aydaki aydan
ayki ayla aylar aylara aylarda aylardaki aylardan az azalacak azalan azalt azaltmak azdan azsa bak bakabilir
bakabilirsiniz bakacak bakar bakarken bakiye bakiyeleri bakiyenin bakiyenizi bakiyesi bakiyeye bakiyeyi bana
banka bankada bankadaki bankadan bankalar bankaya banknot bara barda bardak bardan barkod barkoda barkodda
barkoddan barkodla barkodlar barkodlu barkodsuz barkodu barkodun barkoduna barkodunda barkodunu barkodunun bas
basan basana basar basarsa basit basma basmada basmadan basmaz bayram bedava beden bedeni bej bekleme beklemede
beklemeden beklemek beklemez beklemiyor beklenecek beklenen beklenenden beklenene beklenenle beklenenler
beklenir bekleniyor beklenmeyen bekler beklerken beklesin beklet bekletildi bekletilecek bekletilir bekletilmez
bekletiyor bekletme bekletmek bekletmez bekleyen bekleyene bekleyenler bekleyenlerde bekleyenlerden
bekleyenlere bekleyin bekleyip bekliyor bekliyorsa belge belgede belgedeki belgeden belgeler belgelere
belgeleri belgelerin belgelerini belgelerle belgeli belgenin belgesi belgesidir belgesinde belgesine belgesini
belgesinin belgesiyle belgesiz belgeye belgeyi belgeyle belirgin belirle belirledikten belirleme belirlemek
belirlemeniz belirlendi belirlenecek belirler belirlersiniz belirleyebilir belirleyene belirleyeyim belirleyin
belirleyince belirsiz belirtilmedi bellekten belli ben benim benzemiyor benzer benzeri benziyor beri betik
betikle bey beyan beyanname beyannamesi beyannamesini beygir bicim bildirdi bildirebilirsiniz bildirgesi
bildirildi bildirilecek bildirilemeyen bildirilen bildirilir bildirilmedi bildirim bildirimde bildirimdeki
bildirimden bildirimi bildiriminde bildirimine bildiriminin bildiriminiz bildirimiyle bildirimler bildirimlerde
bildirimlere bildirimleri bildirimlerim bildirin bildirir bildirme bildirmedi bildirmediniz bilen bilerek bilgi
bilgiler bilgileri bilgilerinden bilgilerine bilgilerini bilgileriniz bilgilerle bilgisayar bilgisayara
bilgisayarda bilgisayardaki bilgisayardan bilgisi bilgisinde bilgisinden bilgisini bilgisiyle bilgiyle bilinen
bilinenler bilinir biliniyor bilinmeyen bilinmez bilinmiyor bilinmiyorsa bilir biliyor biliyorum bilmece bilmek
bilmiyor bilmiyorum binlik bir biraz birazdan birbirinden birbirini birbirinin birden birebir birer biri
birikimli birim birimde birimdeki birimi biriminde biriminden birimine birimini birimiyle birimle birimli
birinden birine birini biriyle birlikte bitecek biten bitene bitenler biter bitime bitince bitip bitir bitirdi
bitirdikten bitirebilirsiniz bitirene bitirildi bitirilebilir bitirilecek bitirilemez bitirilen bitirilirken
bitiriliyor bitirilmedi bitirilmez bitirilsin bitirin bitirince bitirip bitirir bitirirseniz bitirme bitirmeden
bitirmek bitirmesini bitirmeyin bitiyor bitki bitmedi bitmek bitmeli bitmesini bitsin bitti bittikten bittiyse
borca borcu borcumuz borcun borcundan bordro bordrodaki bordrodan bordronun bordrosu bordrosuyla bordroya
bordroyla bordroyu boy boyda boylar boylarda boyluda boyu boyunca boyunu boyut boyutlu boyutu bozar bozuk
bozulan bozuldu bozulsa bozulursa bu budur bul buldu bulgu bulgular bulgularda bulgunun bulguyu bulma bulmak
bulun bulunamayan bulunamayanlar bulunan bulundu bulunmayan bulunmaz bulunsun bulunulan bulunur bulup bulur
bulut buluta bulutta buluttan buna bundan bunlar bunlara bunlardan bunlarla bunu bunun bununla burada buradaki
buradakiler buradakinden buradan buraya buysa buz cadde cift cihaz cihaza cihazda cihazdaki cihazdan cihazlar
cihazlara cihazlarda cihazlardaki cins ciro ciroda cirodaki cirodan cironun cirosu cirosudur cirosuna cirosunda
cirosundan cirosunu cirosunun cirosuyla ciroya ciroyla ciroyu cmt cum cuma cumartesi da daha dahil dahildir
dahilse daire dairesi daki dakika dakikada dakikaya damga dan davet daveti davetlisiniz dayanak dayanan de dedi
dediniz dedir defter defterde defterdeki defterdekinden deftere defteri defterin defterinde defterine defterini
defterinin defterler deger dek deki dekontundaki dekorasyon demek demektir demeli demeniz demet demiyorsa
demoda demosunun demoyu den dene deneme denemede denemeden denemedeydi denemeleri denemelerle denemeniz
denemesi denemeydi denemeyi denemeyse denemez denen denendi denene denenecek denenerek denenir deneniyor
denenler denenmeyecek dener denetim denetimidir denetimini denetle denetlenecek denetlenemedi denetlenemiyor
denetlenir denetleniyor denetlenmedi denetler denetleyin denetleyip deneyebilirsiniz deneyecek deneyin denince
denk denmez departman depo depoda depodaki depodakinden depodan depodaysa depolar deponun deposu deposuna
depoya depoyu der derbi derece derecesinde derin derleme derlenemedi derseniz dersiniz destek destekle
desteklemiyor desteklenmiyor deterjan devam devir devirden devirle devirler devirleri devirlerin devirlerinde
devralan devralma devredecek devreden devrederken devredildiyse devredilmez devret devretmeden devretmek
devretti devri devrindeki devrinden devrine devriyle deyin deyince dezenfekte dikkat dikkatinizi dil dilde dili
dilim dilimi dilimleri dilimlik dilinde dilini dinleme dinlemeyi dinliyor dinliyorum dir diske diski diye
diyebilir diyebilirsiniz diyene dizilir dk dokunan dokunarak dokundu dokunmatik dokunmaz dokunulan dokunulmaz
dokunun dokununca dokunup dokunur dokunuyor dolaba dolacaksa dolan dolanlar dolap dolar dolarsa doldu doldur
doldurabilecek doldurabilir doldurabilirsiniz dolduran doldurdu doldurma doldurulacak doldurulamaz doldurulan
dolduruldu doldurulmaya doldurulur doldurun doldurur dolmaz dolu doludur doluluk doluluktan dolunca donar dondu
dondurma dosya dosyada dosyadaki dosyadan dosyalar dosyaya dosyayla duraklat duran durdu durdur durdurabilecek
durdurabilir durdurana durdurmak durdurmaz durdurulacak durdurulan durduruldu durdurulsun durdurulup durdurulur
durdurun durdurup durdurur durmadan durmaz durum duruma durumda durumdaysa durumu durumuna durumunda durumunu
durumuyla durur dururken duruyor duruyorsa duvar duyurular duyurur ebat ebatlar edebilir edebilirsiniz edecek
edelim eden edenler eder ederseniz edersiniz edildi edildiniz edilebilecek edilebilir edilecek edilemedi
edilemez edilen edileni edilenleri edilince edilip edilir ediliyor edilmedi edilmeli edilmesi edilmez edilsin
edin edip ediyor ek eki ekibinize ekim ekin ekip ekipman ekle ekledi ekledikten eklediyseniz ekleme eklemeden
eklemediniz eklemek eklemeler eklemesini eklemeyin eklemezseniz eklendi eklendikten eklenebilir eklenecek
eklenemedi eklenemeyen eklenemez eklenemiyor eklenen eklenene eklenenler eklenince eklenir eklenirken ekleniyor
eklenmeden eklenmedi eklenmez eklensin ekler ekleri eklerken eklerseniz eklersiniz ekleyebilirsiniz
ekleyemezsiniz ekleyen ekleyin ekleyince ekleyip ekli ekran ekrana ekranda ekrandaki ekrandakinden ekrandan
ekranlar ekranlara ekranlarda eksi eksiden eksik eksikle eksikler eksikleri eksikse eksiksiz eksikti eksisi
eksiye ekstra ekstre ekstredeki ekstreler ekstresi ekte ekten el eldeki elden ele elektrik eline elinizde
elinizdeki elle emin eminim emniyet engel engeli engelleme engellendi engellenirdi engelleri entegrasyonu
envanter erdi erer erken ertele ertelediniz erteleme ertelemek ertelendi ertelenecek ertelenemez ertelenen
ertelenir erteleyeyim erteleyin ertesi esas eski eskiler eskileri eskilerini eskisi eskisinden eskisine
eskisini eskisinin eskiye et etiket etiketi etiketinde etiketini etiketiyle etiketle etiketler etiketleri
etikette etkiledi etkilemez etkilenen etkilenmedi etkilenmez etkiler etkileyebilir etkileyen etkiliyor
etkiliyorsa etkin etkinlik etkisi etkisine etkisini etkisizdir etkiyi etme etmedi etmek etmemek etmez etmezse
etmiyor etti ettir ettiriyor ev evdeki evet eyl eylem eylemi eylemler eylemleri ezmez fark farka farkla farklar
farkta fatura faturada faturadaki faturadan faturalar faturalara faturalarda faturalardaki faturalardan
faturalarla faturaya faturayla fazla fazlaysa feneri fi filtre fincan fireden firenin fireyi firma firmaya
fiyat fiyata fiyatla fiyatlar fiyatlara fiyatlarla fiyatta fiyattan fiziksel forma formda formdaki formlara
formu formun formuna formunda formundan formuyla foto fotokopisi galeriden garson garsona gece geceler gecenin
gecesi gecikebilir geciken gecikenler gecikince gecikti gel geldi geldiniz geldiyse gelebilir gelecek gelecekse
gelecekte gelemez gelen gelene geleni gelenler gelenleri gelince gelip gelir gelirdi gelire geliri gelirse
geliyor geliyorsa gelmeden gelmedi gelmediyse gelmeli gelmesi gelmeye gelmeyen gelmeyenler gelmez gelmezse
gelmiyor gelse gelsin genel genelde geneli genelidir genelinde genelinden geneline genelinin genellikle gerek
gereken gerekenden gerekenler gerekir gerekirse gerekiyor gerekiyordu gerekiyorsa gerekli gerekmez gerekmiyor
gerekmiyorsa gerektiren gerektirir gerektirmeyen geri geriye getirebilirsiniz getiren getirildi getirilecek
getirilen getirilir getirin getirip getirir getirmedi getirmez gezin gibi gibidir gidecek gidemedi gidemeyecek
gidemez giden gidenden gidenler gider giderde giderdeki giderden gidere gideri giderildi giderin giderinde
giderine giderini giderle giderler giderlerde giderlerdeki giderlerden giderlere giderleri giderlerin
giderlerinden giderlerini giderlerle giderse gidince gidip gidiyor gir girdi girdiklerini girdikten girdirin
girdiyse girdiyseniz girebilir girebilirsiniz girecek giremez giren girene girenler girer girerse girerseniz
girersiniz girildi girildiyse girilebilen girilebilenler girilebilir girilecek girilecekler girilemez
girilemiyor girilen girilene girilenler girilenlerin girilince girilip girilir girilirse giriliyor giriliyorsa
girilmeden girilmedi girilmediyse girilmeli girilmesine girilmeyen girilmeyenler girilmez girilmezse girilsin
girin girince girintili girip giriyor girme girmeden girmedi girmediyse girmek girmesi girmeye girmeyecek
girmeyecekse girmeyen girmeyenler girmeyi girmeyin girmez girmiyor girsin git gitmeden gitmedi gitmeli gitmesin
gitmeye gitmeyecek gitmez gitmezse gitmiyor gitti giyim gizle gizlemeyi gizlendi gizlenecek gizlenir
gizleyebilirsiniz gizli grafik grafikte gri gruba grubu grubun grubuna grubunda grubundaki grubundakiler
grubunu grubunun grup gruplamak gruplar gruplara grupta gruptaki gruptan gunluk haber hafta haftada haftadan
haftaki haftalar haftalara haftalarda haftam haftaya haftayla hak haldeyken halka halkayla ham hammadde
hammaddede hammaddeler hammaddelerde hammaddelere hammaddeleri hammaddelerin hammaddenin hammaddeye hammaddeyi
hane haneli hanelidir hanesi hangi hangileri hangilerinin hangisi hangisinde hangisine hangisinin harcama
harcamada harcamalar harcamalara harcamalarda harcamaya harcanan hareket hareketi hareketinden hareketler
hareketleri hareketlerinden hareketlerine hareketlerini harf harfe harfiyle harfle harfleri harfli harici
harita hasar hata hava havale havaleyle havuz havuzda haz hazine hedef hedefe hedefi hedefin hedefte
hedefteyken hediye hediyesi hem hemen hep hepsi hepsinde hepsine hepsini hepsinin herkes herkese herkesin
herkeste hesaba hesap hesapla hesaplanamaz hesaplanan hesaplanana hesaplanmaz hesaplar hesaplara hesaplarda
hesaplatmaz hesapta hesaptaki hesaptan hf hijyen hizmet hizmeti hizmetinde hizmetindeki hizmetinden hizmetine
hizmetinin hizmetler iade iadede iadeler iadeleri iadelerinin iadenin iadesi iadesinde iadesini iadesinin
idaresine idi idir ihlal ihlalden ihlalinden iki ikinci ikincisi ikiniz ikisi ikisinde ikisinden ikisini
ikisinin ikiye ikiz ikram ikramdan ikramla ile ileri ileride ilerisi ileriye ilerledi ilerlemesi ilerlemez
ilerlenir ilerler ilerletilmedi ilerletin ilerletme ileti iletiler iletilmedi iletin iletinizde iletir
iletirsiniz iletisi iletisiz iletiyi iletmeniz ilgileniyor ilgili ilk ilkesiyle imalat imi imza incelemede
inceleyip inde indeki inden indi indir indirebilir indirebilirsiniz indirildi indirilecek indirilemedi
indirilir indiriliyor indirilmedi indirilmesi indirim indirimden indirime indirimi indirimin indirimini
indirimler indirimleri indirimli indirimsiz indirin indirip indirme indirmek indirmesi ine inen inene iner ini
inilmez iniyor iniz inizi inizle inmeyen inse internete internetine internetini internetinizi internetteki
iptal iptalde iptali iptalin iptaline iptaller iptalleri iptallerin ipucu ipucuna iscilik ise isim iskonto
istasyon istasyonlar iste istedi istediniz istek istekle istekler istekleri isteklerini isteklerinin
isteklerinizin istekleriyle istekte istekten isteme istemedi istemediniz istemeyi istemez istemezseniz istemine
istendi istendikten istenen istenir istenirse istenmeyen istenmez istenmiyor istensin ister isterse istersen
isterseniz isteyen isteyenin isteyenler isteyin isteyince istiyor istiyorum ithalat itibaren itmedi iyi iyle iz
izi izin izinler izinleri izinli izlemek izlenen izlenir izlenmeyen izlenmeyenler izlenmiyor izler izleyen
izliyordu izne izni iznin izniniz izninizin izninizle izniyle kaba kabini kablolu kabloluda kablosunu kabul
kabulde kabuldeki kabule kabulle kabuller kacak kadar kadarki kafe kafede kafedeki kafeden kafeler kafelerde
kafelerdir kafelerin kafenin kafeniz kafeye kahve kahvesi kal kala kalabilir kalacak kalacaklar kalamaz kalan
kalandan kalanlar kaldi kalem kalemde kalemden kaleme kalemi kalemin kalemine kalemini kaleminin kalemiyle
kalemler kalemlerde kalemlerden kalemlere kalemleri kalemlerin kalemlerinde kalemlerini kalemleriyle kalemlik
kalemse kalemsiz kalitesini kalkacak kalkar kalmak kalmayan kamera kameraya kamerayla kampanya kanal kanala
kanalda kanaldaki kanallar kanalsa kapak kapama kapanacak kapanan kapananlar kapananlardan kapanmadan kapanmaz
kapat kapatabilirsiniz kapatacak kapatan kapatana kapatma kapatmadan kapatmak kapatmaya kapatmaz kapsam
kapsamaz kapsamda kapsar kar karakter karakterden karakterle karakterlik karamel karaokede karaokesi karaokeyi
karar karara karardan kararlar kararmaz karekod karekodda karekodu kargo karsilastirma kart karta kartla
kartlar kartta karttaki karttakinden karttan kas kasa kasada kasadaki kasadakinden kasadakini kasadan kasalar
kasalara kasaya kasiyer kat katalog katalogda katalogdaki kategori kategoride kategorideki kategoriden
kategoriler kategorilerde kategorilerden kategorilere kategorileri kategorilerin kategorilerinden kategorinin
kategorisi kategorisinde kategorisindeki kategorisinden kategorisini kategorisinin kategorisiz kategoriye
kategoriyi katma katman kayar kaybeden kaybeder kaybederseniz kaybetti kaybolan kayboldu kaybolduysa kaybolmaz
kaybolur kaybolursa kayboluyor kayda kaydedebilirsiniz kaydeden kaydedeni kaydeder kaydederken kaydederseniz
kaydedildi kaydedilebilir kaydedilecek kaydedilemedi kaydedilemez kaydedilen kaydedilene kaydedilince
kaydedilir kaydedilirse kaydediliyor kaydedilmeden kaydedilmedi kaydedilmeye kaydedilmez kaydedilsin kaydedin
kaydedince kaydedip kaydet kaydetme kaydetmeden kaydetmek kaydetmem kaydetmez kaydetti kaydettim kayip kaynak
kaynaklar kaynakta kelime kenara kenardan kenarlar kenarlardan kendi kendime kendini kendiniz kendinize kendisi
kendisinden kendisine kendisini kendisinin kendisiyle kesemiyorsa keser kesik kesildi kesilen kesilir kesilirse
kesiliyorsa kesilmez kesilse kesimindedir kesin kesindir kesinti kesintiler kesintileri kesintisi kesintisiz
kesintiyi kesirli kesirsiz kesiyorsa kesmez kez kezlik ki kilidi kilidini kilit kilitle kilitlendi
kilitlendikten kilitlenince kilitleniyor kilitlenmez kilitler kilitleyin kilitleyince kilitli kilitten kiloyla
kim kimde kimden kime kimin kimle kimlik kimlikle kimlikte kimse kimsede kimsenin kimseye kimseyle kipi kipinde
kipindeki kipindeydi kipine kipini kipinin kipte kira kirada kiradan klasik klavye klavyede klavyesi klavyeyle
kod kodda kodla kodlar kodlardan kodlarla kodlu kodsa kodsuz kodu kodum kodun koduna kodunda kodundaki kodundan
kodunu kodunun kodunuz kodunuzla kodunuzu koduyla kolay koli koliler kolileri kombi komisyon komisyonlar
komisyonu komisyonunu komut komutla konan kondu konduysa konsol konsolu konsolun konsoluna konsolunda
konsolundaki konsolundan konsolunu konsolunun kontrol kontrolde kontrole kontroller kontrollerde kontrolleri
konu konuda konunca konur kopar koparmaz koptu kopuk kopya kopyadan kopyala kopyalama kopyalanacak kopyalanan
kopyalanmayan kopyalanmaz koridor korundu korunur korunuyor korur koruyan koruyucu koruyun kota kotaya koy
koyar koyu koyun kozmetik kredi kredili kredinin kredisi kritik kruvasan kullan kullanabilecek kullanabilir
kullanabilirsiniz kullanamaz kullanan kullanma kullanmak kullanmaya kullanmaz kupon kuponu kuponuyla kur
kurabilir kurabilirsiniz kural kurala kuralla kurallara kurana kurar kurdu kurduktan kurmadan kurmak kurmaz
kurmuyorsa kurtarma kurucu kurucusu kurulacak kurulan kurulana kuruldu kurulduysa kurulmadan kurulmak kurulmaz
kurulsun kurulu kurulum kurulumda kurulumdan kurulumla kurulumluktur kurulumu kurulumun kurulumunda kurulumunuz
kurulunca kurulup kurulur kuruluyor kurumlar kurun kurunca kurye kuryeye kusurlu kusurluysa kutu kutuda kutular
kutulara kutularda kutunuza kutusu kutusuna kutusunun kutuya kuyrukta la lar le lekeli ler leri lerini lerinin
lerle li limitedle liraya lisans lisansa liste listede listedeki listeden listedir listelenemedi listelenen
listelenir listelenmez listeler listelerde listeleri listelerin listelerinde listelerinden listelerini
listelerinin listenin listesi listesinde listesindeki listesinden listesine listesini listesinin listesiyle
listeye listeyi listeyle litreyle madde maddede maddeler maddeleri maddelerini maddeleriyle maddenin maddesi
maddesinin maddesiz maddeye maddeyi mahalle mahsubu makbuzu makine makinenizin makinesi makinesini mal mali
maliyet maliyeti maliyetidir maliyetin maliyetine maliyetini maliyetinin maliyetiyle maliyetle maliyetler
maliyetlerde maliyetleri maliyetlerine maliyetlerle maliyetsiz maliyette mallar malsa malzeme malzemede
malzemeler malzemelerde malzemelere malzemelerin malzemelerinin malzemeleriniz malzemenin malzemesi
malzemesinin malzemesiyle malzemeye malzemeyi marj marja marjlar marketten mart masa masada masadaki masalar
masaya masraf matrah matrahla mavi mehmet merhaba merkez merkezde mesai mesaj mesajdaki mesajlar meslek metin
metinde metinler metni metnini metreyle mevcut meyveli mi mikrofon miktar miktara miktarfalse miktarlar
miktarnull miktarsa miktartrue mililitre misafir misafire misafiri misafirin misiniz miydi mn mobil mod moddan
modele modeli modelin modeline modelini modelinin modelle modeller modelleri modellerin modemde modemden modu
moduna modunda modunu montaj montlu mu muaf muafiyet muafiyeti muayene muayenesi muhasebe muhasebeci
muhasebecinin muhasebeciniz muhasebecinize muhasebecinizle muhtasarda muhtasardan muhtasarla mutabakat mutfak
na nakde nakdi nakdine nakdini nakit nakiti nakitse nakitten nda ndaki ndakiler ndan nde nden ne neden nedene
nedeni nedeninde nedenini nedeniyle nedenle nedenler negatif neler nerede nereden neredeyse nereye nevresim
neye neyi neyin ni nin nis nisan nitelik nitelikler nitelikte nokta noktayla normalde nosuyla nota notlar
notlardan notlu notsuz notu notunu notunuz numara numune numuneyi nun oca oda odada odadaki odaya okan oku
okuma okumak okumayla okunacak okunamayan okunamazsa okunan okunana okunanlar okundu okunmaz okunmuyorsa
okununca okunur okunurdur okunurken okunuyor okur okut okutabilir okutan okutanlara okutarak okutma okutmada
okutmadaki okutmak okutmalar okutmaya okuttu okutulacak okutulamayan okutulan okutulanlar okutulanlarla
okutuldu okutulduktan okutulduysa okutulmayan okutulmaz okutulunca okutulurken okutuluyor okutun okutup okutur
okuturken okutuyor okuyabilir okuyabiliyor okuyamaz okuyan okuyor okuyucu okuyucusu okuyucusuyla okuyucuyla
okuyun okuyup olabilecek olabilir olabilirsiniz olacak olamaz olan olanlar olanlara olarak olay olaylar oldu
olduysa olmadan olmaktan olmayabilir olmayacak olmayan olmayanlar olmaz olmazsa olsa olsun olun olunan olunca
olup olur olursa oluyorsa ona onay onaya onayda onaydan onayla onaylama onaylamadan onaylamak onaylanamaz
onaylanan onaylanana onaylanmaz onaylar onaylarken onaylarsa onaylayabilir onaylayabilirsiniz onaylayacak
onaylayamaz onaylayan onaylayarak oncesi ondan onlar onlara onlarda onleme onu onun onunkinin onunla operasyon
orada oradaki oradan oradaysa oralarda oran orana oranda orandaki orandan oranla oranlanmaz oranlar oranlara
oranlarla oraya orijinal ort orta ortada ortak ortalama ortalamalar ortalamaya ortalamayla ortam ortamda
ortamdaki ortamdakinin ortanca otomatik oturum oturuma oturumda oturumlar oturumlardan oturumluk oturumu
oturumun oturumunuz oysa ozeti paket paketi paketin paketinin pakette paleti panelde paneldeki panelden panele
paneli panelin panelinde panelindeki panelinden paneline panelini panelinin panelinize panelinizi panelinki
paneliyle panelle panellerde panoya para parametre parasut paraya parayla parlama parola parolada parolalar
parolayla parti partiden partiler partilerle partisinden pasif pasife pasta patron patrona patronun paya payla
paz pazar pazara pazartesi pazartesiden pencere pencerede penceredeki penceresi penceresinde penceresinden
penceresine penceresinin pencereyi pencereyle perakende personel personelde personelden personele personeli
personelin personeline personelini pik pingi pingiyle plana planda plandaki plandakiyle plandan planla
planlanan platformda platformdaki platformlar platformlara platformlardan platformu platformun politika pompa
porsiyon posta postada postadaki postalanacak postalar postaya postayla pota pottan pozitif prim prime primi
priminden primleri prizdeyken profil profilde profili profilinde profilini profiliyle programdan programlara
proje projede projedeki projenin projesi projesinde projesine projeye puan puandan pzt raf rafa raflar rafta
raftaki raftan raftaysa rakam rakama rakamdan rakamla rakamlar rakamlardan rakamlarla rapor rapora raporda
rapordaki rapordan raporla raporlar raporlarda raporlu raporsuz raporu raporudur raporun raporuna raporunda
raporundaki raporundakinden raporundan raporunkinden raporunu raporunun raporuyla reddeder reddedildi
reddedilecek reddedilen reddedilir reddedilsin reddedin reddedip reddediyor reddet reddetme reddetti reddi
rehberi reklam rengi renginizi renk renkler renkleri renkli resmi restoran ret retleri reyon rez rezerv
rezervasyon rezervasyona rezervasyonda rezervasyondan rezervasyonlar rezervasyonlu rezervasyonsuz rezervasyonu
rezervasyonun rezervasyonunu rezervasyonunun rezerve riskli risklide rol rolde roldeki rolden rolle roller
rollere rozet rozetiyle rulo sa saat saate saati saatin saatinde saatinden saatine saatini saatiyle saatle
saatler saatlerde saatlerden saatlere saatleri saatlerin saatlerindeki saatlerine saatlerini saatleriyle saatli
saatlik saatsiz saatte saattekidir saatten saattir sabah sabahki sabit sabitken sabitle sabitledi sabitleme
sabitlemek sabitlemesi sabitlemeyi sabitlemeyle sabitlendi sabitlenir sabitlensin sabitler sabitleyin sahibe
sahibi sahibin sahibine sahibinin sahibiyle sahip sahipken sahiplenir sahiplik sahiplikten sahipsiz sahiptir
sakin sakla saklama saklamaz saklanacak saklanan saklanandan saklanmadan saklanmaz saklar sal saniye saniyede
santilitre sapma sapmada sapmaya sarf satan satanlar satir satirlar satmak satmaz sayabilirsiniz sayan sayana
sayanlar sayanlara sayar sayarken sayfa sayfada sayfadaki sayfadakileri sayfadan sayfalama sayfalar sayfaya
sayi sayilan sayma saymak saymama saymamak saymaya saymaz sefer seferde seferinde seferlik seferlikti sekiz
sekme sekmede sekmeleri sekmesinde sekmesiyle sekmeyi senaryo senaryoda senaryodaki senet senkron sepet sepeti
sepetler serbest seri seriden serileri seriyi sertifika servis servise servisi servisin servisine servisinin
ses sesi sesin sesini sesinin sesle sesler sesleri seslerinin sesli sessiz sessizlik sessizlikte seti setleri
seviye seviyeler seviyeleri seviyeye si sicil sihirbazlar sil sildi silebilir silebilirsiniz silemez
silemezsiniz silene siler silerseniz silik silin silindi silindiyse silinebilir silinecek silinemedi silinemez
silinemiyor silinen silinene silinenler silinince silinir silinirdi silinirse silinmeden silinmedi silinmeli
silinmesi silinmesini silinmez silinse silinsin silip silme silmeden silmedir silmek silmeyi silmeyin silmez
simge simgesi simgesinden simgesine sinden sine sini sinin sistem sisteme sistemin sitede sitedeki sitedekiyle
siteden sitenin sitesinin siteye siteyi siteyle siyah siyle siz sizde sizi sizin sizinki sizinkiler sizinse
slibi slibindeki slipinde slipindeki slipleri sn sohbet sohbete sohbeti sohbetler sohbette sol sola soldaki
soldan solu soluk son sona sonda sondaki sonra sonradan sonraki sonrakiler sonrakilere sonrakilerin sonraya
sonu sonucu sonucun sonuna sonunda sonundaki sonundan sonunu sonunun sonuyla sor sorabilirsiniz soran sorar
sormadan sormak soru sorulan sorular sorulmadan sorulmaz sorulur soruluyor sorun sorunca sorunlar sorunlu
sorunlular sorunsuz sorunu sorunun sorunuz sorunuzu sorusu sorusunu sorusunun soruya soruyla soruyor soruyoruz
soruyu sos soyad sss standart stok stokla stoklu stokta stoktaki stoktan stokun stopaja su sube sunu sunucu
sunucuda sunucudaki sunucudakini sunucudakinin sunucudan sunucunun sunucunuzda sunucusu sunucusuna sunucusunda
sunucuya sunun susar susarsa susturuldu sut sutun sutunlar ta taban tabela tabletler tablette tablo tabloda
tablodaki tablodan tablolar tablosu tablosuna tablosunda tablosundaki tablosundan tablosunun tablosuyla tabloyu
tadilat tahakkuk tahmin tahminden tahmindir tahmine tahmini tahminidir tahminin tahmininden tahminine
tahmininin tahminle tahminler tahsil tahsilat tahsilata tahsilatlar tahsilattan taki takim takini takip takiyle
taksit takvim takvimde takvimdir takvimi talebi talep tam tamam tamamen tamamla tamamlama tamamlamadan
tamamlamak tamamlanabilir tamamlanamaz tamamlanan tamamlananlar tamamlanmaz tamamlanmazsa tamamlar
tamamlayabilirsiniz tamamlayan tamir tane tanesi tanesinin tansa tara taraf tarafta taramadan taranmaz tarar
tarif tarifesi tarifesiyle tarih tarihe tarihi tarihinde tarihinden tarihine tarihini tarihiyle tarihle
tarihler tarihleri tarihleriyle tarihli tarihsiz tarihte tarihten taslak taslakta taslaktan tatil tatile
tazelenir te tedarik tek teki teknik tekrar tekrarlar tekstili telefon telefona telefonda telefondaki
telefondan telefonla telefonlar telefonu telefonum telefonun telefonuna telefonunda telefonunu telefonunuz
telefonunuza telefonunuzda telefonunuzdaki telefonunuzu telefonuyla tem tema temaya temel temiz temizle
temizlendi temizlenince temizlenmesini temizlensin temizler temizleyin temizleyince temizlik temkinli temposu
tempoyla tepsi tercih tercihinizin terminaliyle termometreyi termostat ters teslim teslimat teslimde teslimden
teslime teslimi teslimleri tipi tipinde tipini tiple tire tireden topla toplam toplama toplamada toplamadaki
toplamadan toplamaya toplamda toplamdaki toplamdan toplamla toplamlar toplamlara toplamlarda toplanabilecek
toplanacak toplanamaz toplanan toplanmayanlar toplanmaz toplayabilirsiniz toplayan toplu topu transferde
transferden transfere transferi transferin transferine transferini transferiyle transferle transferler
transferleri tur turuncu tut tutacak tutar tutara tutarda tutardaki tutardan tutarla tutarlar tutarlarla
tutarsa tutma tutmayacak tutmaz tutmuyor tutmuyorsa tuttu tutturan tutulacak tutuldu tutulmadan tutulmaz
tutulsun tutulur tutuluyor tutun tutup tutuyor ucu ucuz ucuza un una unda undan unki unun unutma unuttum
unutulan unutulursa unvan urun uyan uyar uygula uygulama uygulamada uygulamadaki uygulamadan uygulamalar
uygulamaya uygulamayla uygulamaz uygulanabilir uygulanacak uygulanamayan uygulananlar uygulanmayacak
uygulanmayan uygulanmaz uygular uygulayacak uygulayana uygun uyku uykuya uymuyor uyumaz uyumlu uyumsuz uyumu
uyumunu uyuyor uzak uzakta uzaktaki uzaktan uzar uzat uzatma uzun uzunsa vade vadeden vadeli vadesi vadesinde
vadesinden vadesini vadesiz vadeyi vakti var vardiya vardiyadaki vardiyalar vardiyalardan vardiyaya varken
varsa ve ver verdi verdim verdiyseniz verebilir verecek veremeden veremedi veren verenin veresiye vergi vergide
vergilenir vergiler vergileri vergisi vergisinden vergisiyle veri verildi verildiyse verilebilir verilecek
verilecekse verilemez verilen veriler verileriniz verilerinizi verilir veriliyor verilmedi verilmeyi verilmez
verilmiyor verilsin verin verince verinin verip verir veririm verirken verirse verirseniz verisi verisine
verisini veriyi veriyle vermeden vermedi vermek vermesini vermez vermezseniz vermiyor veya vitrin vitrinde
vitrini webde webin wi ya yan yana yanda yandan yap yapabilecek yapabilir yapabilirsin yapabilirsiniz yapacak
yapamaz yapan yapana yapar yaparken yaparsam yapay yapma yapmak yapmam yapmaz yapsa yasal yatak yatay yaz
yazabilir yazabilirsiniz yazabiliyor yazamaz yazan yazanlar yazar yazarak yazarkasa yazarkasada yazarkasadan
yazarken yazma yazmadan yazmak yazmamak yazmaya yazmayla yazmaz ye yedek yedekle yedekler yedekleri yedeklerin
yedeksiz yedekte yedekten yedektir yedi yemek yeni yeniden yenile yenileme yenilemek yenilemeniz yenilemeyi
yenilendi yenilenecek yenilenemedi yenilenen yenilenene yenilenince yenilenir yenileniyor yenileniyorsa
yenilenmeli yeniler yenileri yenilerini yenilersiniz yenileyebilirsiniz yenileyerek yenileyin yenileyince
yenileyip yenisi yenisine yenisini yenisiyle yer yerde yerdeki yerden yerdeydi yere yerel yerelde yerelse yeri
yerin yerinde yerinden yerindeyse yerine yerini yerler yerlerde yerlere yeter yeterli yetiyor yetki yetkiler
yetkileri yetkilerini yetkilerinizi yetkili yetkilinin yetkiliye yetkiliyle yetkiniz yetkinizi yetkisi
yetkisinden yetkisiz yetkiye yetkiyi yetmedi yetmeyebilir yetmiyor yi yine yinelenen yinelenir yinelenmez
yineleyin yla yle yok yokken yoklar yoksa yoktu yoktur yol yola yolda yoldan yolla yolu yolunda yorum yorumu yu
yulaf yurt yuvarla yuvarlama yuvarlamada yuvarlamayla zam zaman zamana zamanda zamandan zamdan zamla zamlar
zarar zarara zararla zaten zayi zayide zayiden zayinin zayisi zayisine zayisini zayiyi zayiyse zeminli zeynep
zil zilde zili zilin zinciri zincirinin ziyaret ziyarette zorunlu zorunludur zorunluluk zorunluyken
`
    .split(/\s+/)
    .filter(Boolean),
);
