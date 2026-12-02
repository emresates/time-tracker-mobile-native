import type { HelpContent } from '../helpModel';

export const helpTr: HelpContent = {
  groups: {
    start: 'Başlarken',
    track: 'Süre takibi',
    plan: 'Planlama',
    organize: 'Düzen',
    insights: 'Analiz',
    alerts: 'Bildirimler ve widget',
    account: 'Hesap ve veri',
  },
  articles: [
    {
      id: 'overview', group: 'start', title: 'LifeTracker’a hızlı bakış',
      summary: 'Sekmeler ne işe yarar, nereden başlamalı?',
      sections: [
        {
          body: 'LifeTracker üç şey yapar: gününü planlarsın, zamanını takip edersin ve nereye gittiğini görürsün. Her şey önce bu cihaza kaydedilir, internet gelince hesabınla eşitlenir.',
        },
        {
          title: 'Sekmeler',
          tips: [
            'Bugün: günün özeti, kronometre, zaman çizelgesi ve görevlerin.',
            'Planlayıcı: gün, hafta, ay ve ajanda görünümünde planladığın bloklar.',
            'Takip: projeler, son kayıtlar, tüm kayıt geçmişi ve kategoriler.',
            'Analiz: grafikler, dağılımlar ve dönemler arası karşılaştırma.',
            'Profil: ayarlar, bildirimler, hesap ve bu yardım merkezi.',
          ],
        },
        {
          title: 'İlk 5 dakika',
          steps: [
            'Bugün ekranında “Kronometre başlat”a dokun, bir kategori seç ve başlat.',
            'İşin bitince kronometreyi durdur; süre zaman kaydı olarak kaydedilir.',
            'Planlayıcı’da yarın için bir blok planla.',
            'Bildirimler’den hatırlatmaları aç.',
          ],
        },
      ],
      action: { label: 'Başlangıç turunu aç', href: '/help/tour' },
      related: ['today', 'timer', 'planner'],
    },
    {
      id: 'today', group: 'start', title: 'Bugün ekranı',
      summary: 'Özet satırı, hafta şeridi, “+” menüsü ve ekranı özelleştirme.',
      sections: [
        {
          title: 'Ekranda neler var',
          tips: [
            'Hafta şeridi: başka bir güne dokunarak o günü görürsün; noktalar kaydı ya da planı olan günleri gösterir.',
            'Özet satırı: bugün takip edilen süre, tamamlanan plan ve biten görev sayısı.',
            'Kronometre kartı: tek dokunuşla başlat; sağdaki saat simgesi Pomodoro’yu açar.',
            'Zaman çizelgesi: en yeni kayıt en üstte. Fazlası “Tümünü göster” ile açılır.',
            'Görevler: süresi gelen ve devam eden görevlerin.',
          ],
        },
        {
          title: 'Hızlıca bir şey eklemek',
          steps: [
            'Sağ üstteki “+” simgesine dokun.',
            'Yeni görev, blok planla ya da manuel süre ekle seçeneklerinden birini seç.',
          ],
        },
        {
          title: 'Ekranı özelleştirmek',
          steps: [
            'Bugün ekranının en altına kaydır ve “Özelleştir”e dokun.',
            'Bölümleri göster ya da gizle; okları kullanarak sırala.',
            '“Varsayılana dön” ile ilk düzene dönebilirsin.',
          ],
          tips: ['Proje dağılımı varsayılan olarak gizlidir; aynı bilgi Analiz sekmesinde de var.'],
        },
      ],
      related: ['timer', 'manual'],
    },
    {
      id: 'timer', group: 'track', title: 'Kronometreyle süre takibi',
      summary: 'Başlatma, duraklatma, durdurma ve son aktivitelerle tek dokunuşla devam etme.',
      sections: [
        {
          title: 'Kronometre başlatmak',
          steps: [
            'Bugün ekranında “Kronometre başlat”a dokun.',
            'İstersen ne üzerinde çalıştığını yaz.',
            'Bir kategori seç. Son kullandığın kategori önceden seçili gelir.',
            'İstersen “Proje ekle” ile bir proje ve görev seç, “Etiket ekle” ile etiket ekle.',
            '“Kronometreyi başlat”a dokun.',
          ],
          tips: ['“Son aktiviteler” listesindeki bir satıra dokunmak aynı aktiviteyi hemen başlatır.'],
        },
        {
          title: 'Çalışırken',
          tips: [
            'Duraklat ve Sürdür: duraklatılan süre sayılmaz.',
            'Durdur: süre zaman kaydı olarak kaydedilir. Tam ekran kronometrede bu buton “Durdur ve kaydet”tir.',
            'Başka bir işe geçerken ⇄ (Aktivite değiştir) simgesine dokun: şu anki kayıt kaydedilir ve yeni aktivite aynı anda başlar, arada durdurup yeniden başlatman gerekmez.',
            'Kartın sağındaki büyütme simgesi kronometreyi tam ekran açar; oradan Odak moduna da geçebilirsin.',
            'iPhone’da kronometre kilit ekranında ve Dynamic Island’da görünür.',
          ],
        },
        {
          title: 'Bilmen gerekenler',
          tips: [
            'Aynı anda tek kronometre çalışır. Yenisini başlatırken mevcut olanı durdurmak isteyip istemediğin sorulur.',
            'Pomodoro çalışırken kronometre başlatmak Pomodoro’yu bitirir; o ana kadarki odak süresi kaydedilir.',
            'İnternet yokken de başlatıp durdurabilirsin; kayıtlar bağlantı gelince eşitlenir.',
            'Kronometreyle oluşan kaydın saatleri sabittir; proje, kategori, not ve etiketleri sonradan değiştirebilirsin.',
          ],
        },
      ],
      action: { label: 'Kronometre başlat', href: '/timer/start' },
      related: ['manual', 'pomodoro', 'categories'],
    },
    {
      id: 'manual', group: 'track', title: 'Elle süre ekleme ve kayıtları düzenleme',
      summary: 'Unuttuğun bir süreyi sonradan eklemek, kayıtları düzenlemek ve silmek.',
      sections: [
        {
          title: 'Süre eklemek',
          steps: [
            'Bugün ekranında “+” simgesine, ardından “Manuel süre ekle”ye dokun. Takip sekmesindeki “+” da aynı yere gider.',
            'Tarihi, başlangıç ve bitiş saatini seç.',
            'Kategori, proje ve notu ekleyip kaydet.',
          ],
          tips: [
            'Bir kayıt en fazla 31 gün sürebilir ve gelecekte bitemez.',
            'Başka bir kayıtla çakışıyorsa uyarı görürsün; yine de kaydedebilirsin.',
          ],
        },
        {
          title: 'Kayıtlarla çalışmak',
          tips: [
            'Bir kayda dokunarak düzenlersin.',
            'Kaydı sağa kaydırmak aynı aktiviteyle kronometreyi yeniden başlatır.',
            'Kaydı sola kaydırınca düzenle ve sil seçenekleri çıkar.',
            'Takip sekmesindeki geçmişte arama yapabilir, proje, kategori ve kaynağa göre filtreleyebilirsin.',
          ],
        },
        {
          title: 'Kaydı bölmek ve birleştirmek',
          steps: [
            'Kayda dokunup düzenleme ekranını aç ve “Kaydı böl”e dokun.',
            'Bölme zamanını seç (ör. 3 saatlik kaydı 2 saat + 1 saat yap) ve ikinci kısmın aktivitesini seç.',
            '“Böl”e dokun: ilk kısım eski aktivitede kalır, ikinci kısım yeni kayıt olur.',
          ],
          tips: [
            'Aynı aktiviteye ait, çakışmayan ve en fazla 4 saat arayla yapılmış kayıtlar düzenleme ekranında “Birleştirilebilir kayıtlar” altında görünür; “Birleştir” ile tek kayıt olurlar.',
            'Birleştirilen kayıtta aradaki boşluk sayılmaz; bölünen kayıtta duraklamalar iki kısma orantılı dağıtılır. Toplam süre değişmez.',
            'Kronometre kayıtları da bölünebilir; saatleri yalnızca daraltılabilir, uzatılamaz.',
          ],
        },
      ],
      action: { label: 'Süre ekle', href: '/entries/edit' },
      related: ['timer'],
    },
    {
      id: 'pomodoro', group: 'track', title: 'Pomodoro ve odak modu',
      summary: 'Molalı turlarla odaklanmak; molalar istatistiklere sayılmaz.',
      sections: [
        {
          title: 'Pomodoro başlatmak',
          steps: [
            'Bugün ekranında kronometre kartının sağındaki saat simgesine dokun.',
            'Neye odaklanacağını seç: kategori, istersen proje.',
            'Ritmi seç: 25/5, 50/10, 90/20 ya da kendi sürelerin.',
            '“Pomodoro başlat”a dokun; odak modu açılır.',
          ],
        },
        {
          title: 'Nasıl çalışır',
          tips: [
            'Her odak turu, “pomodoro” etiketiyle normal bir zaman kaydı olarak kaydedilir. Molalar kaydedilmez.',
            'Belirli sayıda turdan sonra uzun mola gelir.',
            'Molaları ve odağı otomatik başlatabilirsin; kapalıysa sonraki aşama seni bekler.',
            'Her aşama sonunda alarm çalar; uygulama kapalıyken de.',
            'Uygulamayı kapatsan da oturum kaybolmaz.',
          ],
        },
        {
          title: 'Odak modu',
          tips: [
            'Ekran açık kalır ve büyük bir geri sayım gösterir.',
            'Çıkmak için sağ üstteki çarpıya ya da alttaki “Odak modundan çık”a dokun. Pomodoro arka planda devam eder.',
            'Bildirim almamak için iPhone’un Odak (Rahatsız Etme) modunu Denetim Merkezi’nden aç.',
          ],
        },
      ],
      action: { label: 'Pomodoro başlat', href: '/pomodoro' },
      related: ['timer', 'widgets'],
    },
    {
      id: 'planner', group: 'plan', title: 'Planlayıcıda gününü planlamak',
      summary: 'Blok oluşturma, taşıma, süre değiştirme ve plandan kronometre başlatma.',
      sections: [
        {
          title: 'Blok oluşturmak',
          steps: [
            'Planlayıcı sekmesini aç ve Gün görünümünü seç.',
            'Boş bir saate dokun ya da sağ üstteki “+” simgesini kullan.',
            'Başlık, saat, süre ve renk seç; istersen proje ve kategori bağla.',
            'Kaydet.',
          ],
        },
        {
          title: 'Bloklarla çalışmak',
          tips: [
            'Taşımak için bloğa basılı tut ve sürükle.',
            'Süreyi değiştirmek için bloğun alt kenarını sürükle.',
            'Bloğu tamamlandı olarak işaretleyebilir ya da oynat simgesiyle o iş için kronometre başlatabilirsin.',
            'Hafta, Ay ve Ajanda görünümleri planladığını ve takip ettiğini yan yana gösterir.',
          ],
        },
      ],
      action: { label: 'Planlayıcıyı aç', href: '/planner' },
      related: ['recurring', 'dayTemplates', 'notifications'],
    },
    {
      id: 'recurring', group: 'plan', title: 'Tekrarlanan aktiviteler',
      summary: 'Her gün, hafta içi, haftalık ya da özel tekrarlar ve tek bir günü değiştirmek.',
      sections: [
        {
          title: 'Tekrarlayan blok oluşturmak',
          steps: [
            'Bir blok oluştururken ya da düzenlerken “Tekrar” alanına dokun.',
            'Hazır seçeneklerden birini seç ya da “Özel…” ile sıklığı, günleri ve bitişi belirle.',
            'Kaydet.',
          ],
        },
        {
          title: 'Tek bir günü değiştirmek',
          body: 'Tekrarlanan bir bloğu düzenlediğinde ya da sildiğinde değişikliğin nereye uygulanacağı sorulur:',
          tips: ['Yalnızca bu: sadece o gün değişir.', 'Bu ve sonrakiler: o günden itibaren değişir.', 'Serinin tümü: bütün tekrarlar değişir.'],
        },
        {
          tips: ['Tekrarlanan bloklar hesabınla eşitlenir ve diğer cihazlarında da görünür.', 'Bildirimlerde tekrarlanan aktiviteler için hatırlatmayı ayrıca açıp kapatabilirsin.'],
        },
      ],
      action: { label: 'Blok planla', href: '/planner/edit' },
      related: ['planner', 'dayTemplates'],
    },
    {
      id: 'dayTemplates', group: 'plan', title: 'Günü kopyalamak ve gün şablonları',
      summary: 'Bir günün planını başka bir güne yapıştırmak ya da şablon olarak kaydedip tek dokunuşla uygulamak.',
      sections: [
        {
          body: 'Planlayıcının Gün görünümünde sağ üstteki takvim simgesine dokununca “Gün işlemleri” açılır. Kopyalama, yapıştırma ve şablonlar buradadır.',
        },
        {
          title: 'Bir günü başka bir güne kopyalamak',
          steps: [
            'Kopyalamak istediğin günü aç ve “Gün işlemleri”nden “Günü kopyala”yı seç.',
            'Üstteki gün şeridinden planı yapıştıracağın güne geç.',
            '“Gün işlemleri”ni yeniden aç ve “Buraya yapıştır”a dokun.',
          ],
          tips: ['Kopyaladığın planı istediğin kadar güne yapıştırabilirsin. Kopya, uygulama kapanana ya da başka bir günü kopyalayana kadar durur.'],
        },
        {
          title: 'Günü şablon olarak kaydetmek',
          steps: [
            'Planını hazırladığın günde “Gün işlemleri” > “Günü şablon olarak kaydet”i seç.',
            'Şablona bir ad ver (örneğin “Hafta içi” ya da “Spor günü”) ve kaydet.',
            'Başka bir günde “Gün işlemleri”ni aç ve “Şablonlar” altından şablona dokun. Blokları o güne eklenir.',
          ],
        },
        {
          title: 'Bilmen gerekenler',
          tips: [
            'Eklenen bloklar normal, tek seferlik bloklardır. Sonra tek tek taşıyabilir, düzenleyebilir ya da silebilirsin.',
            'O günde aynı başlık, saat ve süreyle zaten olan bloklar tekrar eklenmez.',
            'Yapıştırdıktan ya da şablon uyguladıktan sonra çıkan bildirimdeki “Geri al” ile eklenen blokları kaldırabilirsin.',
            'Tamamlandı işaretleri kopyalanmaz. Tekrarlanan bloklar tek seferlik blok olarak kopyalanır.',
            'Şablonlar hesabınla eşitlenir ve diğer cihazlarında da görünür. En fazla 50 şablon tutabilirsin, her şablonda en fazla 50 blok olabilir.',
            'Bir şablonu silmek, ondan daha önce eklenen blokları silmez.',
          ],
        },
        {
          title: 'Tekrar mı, şablon mu?',
          body: 'Her hafta aynı saatte yaptığın işler için tekrarlanan aktivite kullan; takvime kendiliğinden düşer. Düzensiz günlerde uyguladığın planlar (örneğin “ofis günü” ya da “ev günü”) için şablon daha uygundur.',
        },
      ],
      action: { label: 'Planlayıcıyı aç', href: '/planner' },
      related: ['planner', 'recurring'],
    },
    {
      id: 'projects', group: 'organize', title: 'Projeler ve görevler',
      summary: 'Projeleri, görevleri, alt görevleri ve tahmin ile gerçekleşen süreyi yönetmek.',
      sections: [
        {
          title: 'Proje oluşturmak',
          steps: [
            'Takip sekmesinde “Projeler”e ya da Bugün ekranındaki “Tüm projeler”e dokun.',
            'Sağ üstten yeni proje ekle; ad, renk ve simge seç.',
          ],
        },
        {
          title: 'Görevler',
          tips: [
            'Projenin içinde görev ekle; görevlere bitiş tarihi, öncelik ve tahmini süre verebilirsin.',
            'Görevi sağa kaydırarak tamamlayabilirsin.',
            'Görevlerin alt görevleri olabilir.',
            'Bitiş tarihi gelen ve devam eden görevler Bugün ekranında görünür.',
          ],
        },
        {
          title: 'Takip ve ilerleme',
          tips: [
            'Kronometre başlatırken “Proje ekle” ile projeyi ve görevi seçersen süre o göreve yazılır.',
            'Proje ekranında takip edilen süreyi, ilerlemeyi ve tahmin ile gerçekleşeni görürsün.',
            'Bitmiş projeleri arşivleyerek listeden kaldırabilirsin; kayıtları kalır.',
          ],
        },
      ],
      action: { label: 'Projeleri aç', href: '/projects' },
      related: ['categories', 'timer'],
    },
    {
      id: 'categories', group: 'organize', title: 'Kategoriler',
      summary: 'Zamanını İş, Ders, Spor gibi gruplara ayırmak.',
      sections: [
        {
          body: 'Kategoriler, süreni projelerden bağımsız olarak gruplar. Kronometre başlatırken çip olarak görünürler ve Analiz’de dağılımı gösterirler.',
        },
        {
          title: 'Kategori eklemek',
          steps: [
            'Kronometre başlatma ekranında “Kategori ekle” çipine dokun. Takip sekmesindeki “Kategoriler” ekranından da ekleyebilirsin.',
            'Ad, renk ve simge seçip kaydet. Kronometre ekranından eklediysen yeni kategori otomatik seçilir.',
          ],
        },
        {
          tips: [
            'En çok kullandığın kategoriler önde görünür.',
            'Artık kullanmadığın kategoriyi arşivlersen yeni kayıtlarda gösterilmez, eski kayıtlarda kalır.',
          ],
        },
      ],
      action: { label: 'Kategorileri aç', href: '/categories' },
      related: ['projects', 'insights'],
    },
    {
      id: 'insights', group: 'insights', title: 'Analiz ekranı',
      summary: 'Grafikler, dönem karşılaştırmaları, Pomodoro istatistikleri, rekorlar ve saatler.',
      sections: [
        {
          tips: [
            'Üstten dönemi seç: hafta, ay ya da yıl. Oklarla önceki ve sonraki döneme geçersin.',
            'Toplam ve günlük ortalama, önceki dönemin aynı aralığıyla karşılaştırılır.',
            'Günlük ya da aylık süre grafiğinde bir değeri incelemek için parmağını grafik üzerinde kaydır.',
            'Dağılım, süreni projelere ve kategorilere göre gösterir.',
            '“Ne zaman çalışıyorsun” ısı haritası haftanın günü ve saatine göre yoğunluğu gösterir.',
            '“Planlanan ve gerçekleşen”, planladığın bloklarla takip ettiğin süreyi karşılaştırır.',
          ],
        },
        {
          title: 'Gelişmiş analiz',
          body: 'Analiz ekranının üstündeki “Gelişmiş analiz”e dokun. Üstten tarih aralığını (son 4 hafta, 3, 6 ya da 12 ay, bu yıl ya da özel aralık) ve filtreleri (kategori, proje, etiket) seçersin; bütün bölümler bu seçime göre hesaplanır.',
          tips: [
            'Uzun vadeli trend: süren gün, hafta ya da aya göre; zamanın artıyor mu azalıyor mu, tek cümleyle.',
            'Dönem karşılaştırması: her kategori ya da proje için bu aralık ile hemen önceki aynı uzunluktaki dönem.',
            'Pomodoro: odak süresi, oturumlar, tamamlanan ve yarıda kalan turlar, mola süresi, seriler ve saatlere göre odak.',
            'Kişisel rekorlar: en iyi gün, hafta ve ay, en uzun kayıt, en uzun ve şu anki seri (tüm zamanlar).',
            'Ortalamalar: günlük ve kayıt başına ortalama, güne ortalama başlama ve bitirme saatin, haftanın günlerine göre ortalama.',
            'Saat bazlı aktivite: ısı haritası, saatlere göre süre ve gün içi (gece, sabah, öğleden sonra, akşam) dağılım.',
            'İnternet varsa rapor sunucuda hesabının tüm verilerinden, yoksa bu cihazdaki verilerden hesaplanır; ekranın altında hangisi olduğu yazar.',
          ],
        },
      ],
      action: { label: 'Gelişmiş analizi aç', href: '/analytics' },
      related: ['categories'],
    },
    {
      id: 'notifications', group: 'alerts', title: 'Bildirimler ve sessiz saatler',
      summary: 'Hatırlatmalar, özetler, sessiz saatler ve saat dilimi.',
      sections: [
        {
          title: 'Açmak',
          steps: [
            'Profil > Bildirimler’e git.',
            'İzin istenirse “İzin ver”e dokun.',
            'İstediğin bildirim türlerini aç.',
          ],
        },
        {
          title: 'Bildirim türleri',
          tips: [
            'Aktiviteden önce hatırlatma: süreyi sen seçersin (ör. 10 dk önce).',
            'Aktivite başladığında: bildirimden doğrudan kronometre başlatabilirsin.',
            'Uzun süre açık kalan kronometre: unutulan kronometreler için uyarı.',
            'Pomodoro aşama alarmları.',
            'Sabah planı, günlük özet ve haftalık rapor: saatini ve gününü sen seçersin.',
          ],
        },
        {
          title: 'Sessiz saatler ve saat dilimi',
          tips: [
            'Sessiz saatlerdeki bildirimler ses çıkarmadan gelir ve Bildirim Merkezi’nde görünür.',
            'Saatler bu cihazın ya da hesabının saat dilimine göre hesaplanır.',
            'Tüm bildirimler bu cihazda kurulur; internet yokken de gelir.',
            '“Deneme bildirimi gönder” ile ayarlarını test edebilirsin.',
          ],
        },
      ],
      action: { label: 'Bildirim ayarlarını aç', href: '/settings/notifications' },
      related: ['planner', 'pomodoro'],
    },
    {
      id: 'widgets', group: 'alerts', title: 'Ana ekran widget’ı ve Live Activity',
      summary: 'Günü ana ekranda görmek ve kronometreyi uygulamayı açmadan yönetmek (iPhone).',
      sections: [
        {
          title: 'Widget eklemek',
          steps: [
            'Ana ekranda boş bir yere basılı tut.',
            'Sol üstteki “Düzenle”ye, ardından “Widget ekle”ye dokun.',
            '“LifeTracker”ı ara ve küçük, orta ya da büyük boyutu seç.',
            '“Widget ekle”ye dokun ve yerleştir.',
          ],
        },
        {
          title: 'Widget’ta neler var',
          tips: [
            'Bugün takip edilen süre, sıradaki plan ve çalışan kronometre ya da Pomodoro.',
            'Widget üzerinden duraklatabilir, sürdürebilir, durdurabilir ve Pomodoro aşamasını atlayabilirsin.',
            'Pomodoro aşamaları uygulama kapalıyken de widget’ta ilerler.',
          ],
        },
        {
          title: 'Live Activity ve Dynamic Island',
          body: 'Kronometre ya da Pomodoro çalışırken kilit ekranında ve Dynamic Island’da canlı olarak görünür. Uygulamayı açtığında güncellenir.',
        },
      ],
      related: ['timer', 'pomodoro'],
    },
    {
      id: 'sync', group: 'account', title: 'Eşitleme ve çevrimdışı kullanım',
      summary: 'Verilerin nerede tutulur, internet yokken ne olur, çakışmalar nasıl çözülür?',
      sections: [
        {
          tips: [
            'Her değişiklik önce bu cihaza kaydedilir, sonra otomatik eşitlenir.',
            'İnternet yokken uygulamanın tamamı çalışır; değişiklikler bağlantı gelince gönderilir.',
            'Bugün ekranının sol üstündeki durum işareti eşitleme durumunu gösterir; dokununca ayrıntılar açılır.',
            'Ekranı aşağı çekerek hemen eşitleyebilirsin.',
          ],
        },
        {
          title: 'Çakışmalar',
          body: 'Aynı öğe iki cihazda farklı değiştirildiyse hiçbir şeyin üzerine otomatik yazılmaz. Profil > Veri ve eşitleme > İlgi gerekenler bölümünde hangi sürümün kalacağını sen seçersin.',
        },
        {
          title: 'Çıkış yapmadan önce',
          body: 'Eşitlenmemiş değişiklik varsa çıkış yaparken uyarılırsın; çıkış yaparsan bu değişiklikler kaybolur. Önce internete bağlanıp eşitlemeyi bekle.',
        },
        {
          title: 'Dışa ve içeri aktarma',
          steps: [
            'Profil > Veri ve eşitleme > Dışa aktar bölümünde “Tüm veriler” ve JSON’u seçip dosyayı kaydet ya da paylaş.',
            'Geri yüklemek için aynı ekranda İçeri aktar > “Dosya seç”e dokun ve JSON dosyasını ya da CSV dosyalarını seç.',
            'Dosyada neler olduğunu gör ve “İçeri aktar”a dokun.',
          ],
          tips: [
            'İçeri aktarma mevcut verilerini değiştirmez ya da silmez; yedekteki kayıtları ekler.',
            'Bu hesapta zaten olanlar atlanır; aynı dosyayı tekrar aktarmak kopya oluşturmaz.',
            'Başka bir hesabın yedeğini de aktarabilirsin. Projeler, görevler, zaman kayıtları ve planlayıcı arasındaki bağlantılar korunur.',
            'CSV’den aktarırken ilgili dosyaları (örneğin projeler, görevler ve zaman kayıtları) birlikte seç ki bağlantılar korunsun. Tablo programında düzenlenmiş, noktalı virgülle ayrılmış dosyalar da okunur.',
            'En eksiksiz yedek JSON’dur; gün şablonları yalnızca JSON’da bulunur.',
          ],
        },
      ],
      action: { label: 'Veri ve eşitlemeyi aç', href: '/settings/sync' },
      related: ['account'],
    },
    {
      id: 'account', group: 'account', title: 'Hesap, cihazlar ve ayarlar',
      summary: 'E-posta doğrulama, parola, oturumlar, görünüm ve dil.',
      sections: [
        {
          title: 'Hesap ve güvenlik',
          tips: [
            'E-postanı doğrularsan hesabını e-postayla kurtarabilirsin.',
            'Parolanı değiştirince tüm cihazlarda oturum kapanır.',
            'Cihazlar ekranında oturum açık cihazlarını görür, istediğinin oturumunu kapatırsın.',
            'Hesabını silmek sunucudaki tüm verilerini kalıcı olarak siler.',
          ],
        },
        {
          title: 'Kişiselleştirme',
          tips: [
            'Görünüm: açık, koyu ya da sisteme uyan tema; hareketi azaltma ve titreşim.',
            'Tercihler: dil, saat biçimi, haftanın ilk günü ve saat dilimi.',
          ],
        },
      ],
      action: { label: 'Hesap ve güvenliği aç', href: '/settings/account' },
      related: ['sync'],
    },
    {
      id: 'faq', group: 'account', title: 'Sık sorulan sorular',
      summary: 'Kısa cevaplar.',
      sections: [
        { title: 'Kronometreyi kapatmayı unuttum, ne yapmalıyım?', body: 'Kronometreyi durdurup kaydı silebilir ve doğru saatlerle manuel kayıt ekleyebilirsin. Bildirimlerden “Uzun süre açık kalan kronometre” uyarısını açarsan bir daha unutmazsın.' },
        { title: 'Molalar neden istatistiklerimde yok?', body: 'Pomodoro molaları bilerek kaydedilmez; yalnızca odak süreleri sayılır.' },
        { title: 'İki cihazda aynı anda kronometre çalıştırabilir miyim?', body: 'Hayır, hesap başına tek kronometre çalışır. Başka cihazda çalışan kronometreyi bu cihazdan durdurabilirsin.' },
        { title: 'Bildirimler gelmiyor.', body: 'Profil > Bildirimler’de izin uyarısı var mı bak; izin kapalıysa “Ayarları aç” ile iPhone ayarlarından aç. Ardından “Deneme bildirimi gönder” ile kontrol et.' },
        { title: 'Widget güncel görünmüyor.', body: 'Widget çoğu değişikliği kendisi gösterir; bazı değişiklikler uygulamayı bir kez açınca yansır.' },
        { title: 'Başlangıç turunu tekrar görmek istiyorum.', body: 'Yardım merkezinin en üstündeki “Başlangıç turu”na dokun; orada turu yeniden başlatabilirsin.' },
      ],
      related: ['timer', 'notifications', 'sync'],
    },
  ],
};
