# LifeTracker geliştirme durumu

İlk teslim, GitHub’daki backend’in mevcut hesap ve zaman takibi kapsamına göre oluşturuldu. [API sözleşmesi](https://github.com/emresates/time-tracker-backend#http-sözleşmesi)

| Alan | Durum |
| --- | --- |
| Expo temeli | Expo Router, strict TypeScript, TanStack Query, Zustand, SecureStore, SQLite, EAS profilleri ve sistem teması. |
| Hesap | Giriş, kayıt, e-posta doğrulama, parola sıfırlama, profil adı güncelleme, oturumları yönetme, parola değiştirme ve hesap silme. Token çifti SecureStore’da tek kayıt olarak tutulur. Eşzamanlı istekler token yenilemeyi paylaşır. |
| Ekranlar | Bugün, Planlayıcı, Takip, Analiz, Profil, Projeler, giriş ve e-posta işlemleri. Türkçe arayüz, açık ve koyu sistem teması. |
| İş yönetimi | Kategori oluşturma ve listeleme, proje oluşturma, yeniden adlandırma, arşivleme ve silme, proje özeti, görev ekleme ve tamamlama. API istemcisinde kaynakların CRUD uçları mevcut. |
| Zaman takibi | Kronometre başlatma, duraklatma, sürdürme, durdurma, iptal, aktivite tekrarı, manuel süre kaydetme, geçmiş ve silme. |
| Planlayıcı ve analiz | Günlük ajanda SQLite üzerinde hesap kimliğine göre saklanır. Analiz, API süre kayıtlarından 7/30 günlük grafik ve proje toplamları üretir. |
| Senkronizasyon | `sync_cursor` ve `sync_record` tabloları. Bootstrap ve pull sayfaları cursor ile aynı işlemde yazılır. Kategoriler, projeler, görevler ve zaman kayıtları bağlantı sorunu halinde oturuma ait kopyadan okunabilir. Push ve status istemci metotları mevcut. |

## Sonraki adımlar

1. SQLite mutation kuyruğu, kullanıcıya gösterilen çakışma çözümü, çevrimdışı kronometre ve yeniden bağlanma davranışını tamamla.
2. Proje, görev, kategori ve süre kayıtları için ayrıntılı düzenleme, tarih aralığı filtreleri, sıralama ve alt görev ekranlarını ekle.
3. İngilizce yerelleştirmeyi, tema tercihi ekranını ve onboarding’i tamamla. E-posta yönlendirmelerini gerçek HTTPS alan adı ve SMTP ile cihazda doğrula.
4. Backend sözleşmeleri geldikçe planları cihazlar arasında eşitle, takvim görünümlerini, tekrar kurallarını, zaman bütçesini, özel takipçileri, hedefleri ve özelleştirilebilir panoları ekle.
5. Bildirimler, native widget’lar, paylaşım ve dışa aktarma, premium, erişilebilirlik testleri ve native yayın derlemelerini tamamla.

## Doğrulama

- TypeScript ve ESLint temiz geçti.
- API taban adresi için iki birim testi ve geçici PostgreSQL kullanan gerçek ASP.NET Core entegrasyon testi geçti. Entegrasyon testi kayıt, giriş, token yenileme, profil, proje, görev, kronometre geçişleri ve idempotent stop, süre kaydı, sync bootstrap/pull/push ve hesap silmeyi doğruladı.
- Expo, iOS ve Android JavaScript paketlerini üretti. iPhone 17 Pro simülatöründe Expo Go ile giriş ekranı açıldı.
- Cihazda giriş sonrası ekranlar, SQLite çevrimdışı okuma, Android çalışma zamanı, SMTP teslimatı ve imzalı native derlemeler ayrıca doğrulanacak.

Yenilenen Bugün ve Analiz ekranları iOS simülatöründe gerçek test hesabının kayıtlarıyla açık ve koyu temada kontrol edildi. Gece yarısını aşan sürelerin paylaştırılmasına yönelik birim testi geçti.
