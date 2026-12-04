# Proses Kontrol — Yerel Web Uygulaması

Uygulamayı bilgisayarınızda yerel bir web sitesi olarak çalıştırabilirsiniz.

## Başlatma

**Gereksinim:** Node.js 22.13 veya üzeri.

1. Proje klasörünü VS Code'da açın.
2. VS Code terminalinde ilk kullanımda `npm install` komutunu çalıştırın.
3. `npm start` komutunu çalıştırın.
4. Sunucu bilgisayarında `http://127.0.0.1:4173` adresini açın.

İlk açılışta `admin` / `adminadmin` ile yönetici hesabını başlatın. Bu varsayılan şifreyle yalnızca PC’den giriş yapılabilir; tabletten erişmeden önce **Yönetim → Yönetici giriş bilgileri** bölümünden kullanıcı adı ve şifreyi değiştirin. Yeni şifre en az 8 karakter olmalıdır. Yönetimden eklenen hesapların görünen adı kullanıcı adından alınır. Eski uygulamanın bu tarayıcıdaki verileri varsa, kurulumdan sonra referanslar, kayıtlar ve teknik resimler SQLite veritabanına aktarılır; aktarım başarılı olmadan eski kopya temizlenmez. Yeni kurulum demo kayıtları oluşturmaz.

Tüm uygulama verileri sunucu bilgisayarındaki `data\proses-kontrol.sqlite` dosyasında; teknik resimler `data\drawings\` klasöründe tutulur. Tarayıcıya referans veya kontrol verisi kaydedilmez. Yönetici **Yönetim** bölümünden prosesçi hesabı açabilir. Prosesçi referansları yalnızca görüntüler ve yeni kontrol kaydı oluşturabilir; referans/ölçü planı, kullanıcılar, yedekleme ve raporlama yönetici yetkisindedir.

Tabletten erişmek için PC ve tablet aynı yerel ağa bağlı olmalıdır. PC’de `ipconfig` ile yerel IPv4 adresini bulun ve tablette `http://PC-IP:4173` adresini açın; örneğin `http://192.168.1.25:4173`. Gerekirse **Yönetici olarak açılmış PowerShell**'de şu komutla yalnızca özel yerel ağa izin verin:

```powershell
New-NetFirewallRule -DisplayName "Proses Kontrol Web (Private LAN)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 4173 -Profile Private -RemoteAddress LocalSubnet
```

Sunucu yerel ağa bağlanır; uygulamayı internete yönlendirmeyin. Varsayılan HTTP bağlantısı şifreli değildir; yalnızca güvendiğiniz özel ağda kullanın. HTTPS için `PROCESS_CONTROL_TLS_KEY` ve `PROCESS_CONTROL_TLS_CERT` ortam değişkenleriyle sertifika dosyalarını sunucuya tanıtabilirsiniz.

Yedekleme ve geri yükleme **Yönetim** bölümündedir. **Raporlama** ekranında CSV veri tablosunun yanında, proje kökündeki `763- T1N D0CW1046 Erkek Kama.xlsx` dosyasını şablon olarak kullanan bir `.xlsx` çıktısı da alabilirsiniz. Bu Excel şablonu müşteri verisi içerebildiğinden herkese açık GitHub deposuna eklenmez; dışa aktarma için yetkili bir kopyayı proje köküne yerel olarak koyun (`.gitignore` Excel dosyalarını dışarıda tutar). Seçilen web kayıtları şablonun **SERİ BAŞI** sayfasındaki eski satırların yerine yazılır; hücre biçimleri, sayfa görünümü, logolar, çizimler ve diğer sayfalar korunur; kaynak dosya değiştirilmez. Ölçü adları şablondaki gruplarla eşleştirilir (ör. `Ø5 ±0,2` ikinci gruba gider); kaydı olmayan ölçüler boş kalır. İlk ölçünün limitleri dışa aktarılan dosyada -0,3/+0,3 olur. Şablon D0CW1046 ve en fazla iki ölçümle sınırlıdır; uygulamada tutulmayan Kırma/Granül alanı boş kalır.

Yeni referans oluştururken isteğe bağlı **Kalıp No** ekleyebilirsiniz; bu numara referans ekranlarında `Kalıp No - Parça numarası` biçiminde gösterilir (ör. `516 - R0CVP016`). **Excel'den içe aktar** ile `.xlsx` dosyasındaki tanınan parça alanlarını ve ölçü planını forma alabilirsiniz; `Kalıp No` başlıklı sütun da aktarılır. Gömülü teknik resim görseli bulunursa önizlemeye eklenir. Aktarım en iyi çaba yöntemiyle çalışır; alanları gözden geçirip eksikleri tamamladıktan sonra referansı siz kaydedersiniz. Yüklenen dosya yerel uygulama tarafından geçici olarak okunur, saklanmaz ve internet üzerinden gönderilmez.

Bir parça referansını düzenlerken **Parçayı kalıcı olarak sil** seçeneğiyle referansı ve ona bağlı tüm kontrol kayıtlarını silebilirsiniz. Onaydan önce parça adı, numarası ve kayıt sayısı gösterilir; işlem geri alınamaz. Başka referansların kullandığı teknik resimler korunur, silinen parçaya ait artık kullanılmayan çizimler ve parça bilgisi içeren işlem geçmişi kaldırılır. Uygulama dışına önceden indirilmiş yedek dosyaları etkilenmez.

Kontrol kaydındaki saat `HH:mm` biçiminde, 24 saat esasına göre (`00:00`–`23:59`) girilir.

Parça referansını **Düzenle** bölümünden orijinal PNG/JPG veya PDF teknik resmini ekleyin. Gereksiz bölümleri çıkarmak için **Alanı kırp** düğmesine basıp çizim üzerinde kırpılacak dikdörtgeni sürükleyin ve **Kırpmayı uygula** seçeneğini kullanın. PDF'de kırpma yalnızca seçili sayfaya uygulanır; diğer sayfalar değişmeden kalır. Yüklenen orijinal dosya korunur ve **Orijinale dön** ile tekrar kullanılabilir. Kırpma, koordinatları değişen sayfadaki ölçü ve kaşe işaretlerini sıfırladığı için işaret varsa işlem öncesinde onay istenir; diğer sayfalardaki işaretler korunur. Ölçü planında bir ölçüyü seçip teknik resim üzerinde ölçüm bölgesi boyunca sürükleyerek renkli işaret koyun. Çizimi fare tekerleğiyle veya dokunmatik ekranda iki parmakla yakınlaştırıp uzaklaştırabilir; ekrandaki `+`/`-` kontrollerini de kullanabilirsiniz. Yakınlaştırılmış çizimi taşımak için **Gezin** düğmesini açın; işaretleme moduna dönmek için düğmeyi kapatın. Yakınlaştırma, işaretin çizimdeki doğru konumunu değiştirmez. Aynı çizim ve ölçü işaretleri kontrol başlatma ve kayıt inceleme ekranlarında görünür. Teknik resimler sunucu bilgisayarındaki `data\drawings\` klasöründe tutulur ve JSON yedeklerine dahil edilir.

Referansı düzenlerken **KAŞE MODU** düğmesini açıp çizime tıklayarak kontrollü kopya kaşesi ekleyin. Birden fazla kaşe yerleştirilebilir; seçili kaşe sürüklenebilir, boyutu ve açısı ayarlanabilir veya silinebilir. `ESC` yerleştirme modunu kapatır. **Kaşeli resmi indir**, kaşeleri kopya PDF/PNG/JPG dosyasının içine işler; yüklenen orijinal teknik resim değiştirilmez.

PDF teknik resimlerde sayfalar arasında gezilebilir. Bir teknik resim dosyasının boyutu en fazla 40 MB olabilir.

## Testler

```powershell
npm test
```

Excel içe/dışa aktarma testleri de aynı yerel şablon dosyasını kullandığından, dosya bulunmuyorsa bu testler çalışmaz. Müşteri dosyası GitHub'a eklenmemelidir.
