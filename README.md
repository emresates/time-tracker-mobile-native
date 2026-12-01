# LifeTracker Mobile

Expo ve React Native ile geliştirilmiş mobil LifeTracker. Proje, görev ve zaman takibi verileri ASP.NET Core API’sinde tutulur.

## Başlatma

1. Node.js 24 ve npm ile mobil bağımlılıkları kur.
2. Backend deposunun yerel kurulum adımlarını tamamla. API hazır olduğunda `/health/ready` 200 döner. [Backend kurulum rehberi](https://github.com/emresates/time-tracker-backend#yerel-geliştirme)
3. `.env` içindeki `EXPO_PUBLIC_API_BASE_URL` değerini cihazın erişebildiği çalışan API adresine ayarla.

```sh
npm ci
cp .env.example .env
npm run start
```

| Ortam | Örnek adres |
| --- | --- |
| iOS simülatör | `http://localhost:8080` |
| Android emülatör | `http://10.0.2.2:8080` |
| Fiziksel cihaz | Bilgisayarın yerel ağ IP’si ve API portu veya dağıtılmış HTTPS adresi |

Yerel ağ kullanımında API’nin cihazdan ulaşılabilir bir arayüzü dinlemesi gerekir. Cihaz veya native build HTTP bağlantısını engellerse HTTPS geliştirme adresi kullan. Dağıtım derlemeleri HTTPS gerektirir. İstemci sürüm önekini `/api/v1` olarak ekler ve açıkça yazılmış öneki korur. Expo public değişkenlerine sır ekleme.

Backend e-posta doğrulama ve parola sıfırlama için SMTP ve `Email__PublicBaseUrl` ayarlarını kullanır. Mobil uygulama `lifetracker://verify-email#token=…` ve `lifetracker://reset-password#token=…` rotalarını ve kodun elle girilmesini destekler. HTTPS bağlantılarını doğrudan uygulamaya yönlendirmek için dağıtım alanı belirlendikten sonra Universal Links ve Android App Links ya da bir köprü sayfası yapılandırılmalıdır.

## Kontroller

```sh
npm run typecheck
npm run lint
npm test
LIFETRACKER_SMOKE_URL=http://localhost:8080 npm test
EXPO_PUBLIC_API_BASE_URL=https://api.example.com npx expo export --platform ios --platform android
```

Entegrasyon testi bir geliştirme veritabanında çalıştırılmalıdır. Test kendi hesabını oluşturur, API davranışını doğrular ve sonunda hesabı siler.
