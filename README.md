# Takvimim

Kişisel takvim, görevler ve hatırlatıcılar. Mac, iPad, iPhone ve tarayıcıda çalışır.
Veriler Google Takvim ve Google Görevler'de durur, böylece tüm cihazlarında aynıdır.

## Dosyalar ne işe yarıyor?

| Dosya | Görevi |
|---|---|
| `index.html` | Sayfanın iskeleti |
| `css/style.css` | Görünüm: renkler, açık/koyu tema, telefon düzeni |
| `js/app.js` | Ekranları çizer, tıklamaları yönetir |
| `js/nlp.js` | "yarın 15'te dişçi" gibi cümleleri anlar |
| `js/data.js` | Verinin Google'dan mı yoksa cihazdan mı geleceğine karar verir |
| `js/google.js` | Google Takvim ve Görevler ile konuşur |
| `js/store.js` | Google'a bağlı değilken verileri cihazda tutar |
| `js/config.js` | Google istemci kimliği (Client ID) |
| `netlify/functions/auth.mjs` | Küçük sunucu fonksiyonu: Google oturumunu kalıcı yapar |
| `sw.js`, `manifest.webmanifest`, `icons/` | Uygulamanın ana ekrana eklenip çevrimdışı açılabilmesi için |

## Kendi bilgisayarında çalıştırma

Klasörün içinde Terminal'de:

```bash
python3 -m http.server 5173
```

Sonra tarayıcıda `http://localhost:5173` adresini aç. Burada Google girişi açılır pencereyle yapılır
ve oturum saatte bir yenilenmek ister (bu sadece yerelde böyle; yayındaki sitede kalıcıdır).

---

## Online'a alma (bir kerelik kurulum)

### 1. Kodu GitHub'a koy

GitHub hesabın zaten var. Takvimim için mevcut depona dokunmadan **ayrı, yeni bir depo** açılır.

1. [desktop.github.com](https://desktop.github.com) adresinden **GitHub Desktop** uygulamasını indir, kur.
   Açılışta **Sign in to GitHub.com** de ve mevcut hesabınla giriş yap. (Zaten kuruluysa bu adımı geç.)
2. GitHub Desktop'ta **File → Add Local Repository…** seç ve ana klasöründeki **Takvimim** klasörünü göster.
3. "This directory does not appear to be a Git repository" derse **create a repository** bağlantısına tıkla → **Create Repository**.
4. Üstteki **Publish repository** butonuna bas. Ad `Takvimim` kalsın, **"Keep this code private"** işaretli kalsın → **Publish**.
5. [github.com](https://github.com) adresinde profilinde artık iki depo görürsün: eskisi ve `Takvimim`.

### 2. Netlify'da yayınla

1. [app.netlify.com](https://app.netlify.com) adresinde **GitHub ile kaydol**.
2. **Add new project → Import an existing project → GitHub** seç, izin ver ve `takvimim` deposunu seç.
3. Ayarlara dokunma (her şey `netlify.toml` dosyasında hazır) → **Deploy** de.
4. **Project configuration → General → Change project name** ile adı `gentlemanengineer` yap.
   Siten artık `https://gentlemanengineer.netlify.app` adresinde.
5. **Project configuration → Environment variables → Add a variable**:
   - Key: `GOOGLE_CLIENT_SECRET`
   - Value: Google Cloud'daki istemcinin **Client secret** değeri
   - "Contains secret values" kutusunu işaretle → **Create variable**
6. **Deploys → Trigger deploy → Deploy project** ile bir kez yeniden yayınla (yeni değişken devreye girsin).

### 3. Google Cloud'a yeni adresi tanıt

[console.cloud.google.com](https://console.cloud.google.com) → **Google Auth Platform → Clients** → istemcine tıkla:

1. **Authorized JavaScript origins** → **Add URI** → `https://gentlemanengineer.netlify.app`
2. **Authorized redirect URIs** → **Add URI** → `https://gentlemanengineer.netlify.app/api/auth/callback`
3. **Save**. (Değişikliğin etkinleşmesi birkaç dakika sürebilir.)

Sonra **Audience** sekmesinde **Publishing status → Publish app** de ve onayla.
Bu olmazsa Google "test" modundaki uygulamaların oturumunu **7 günde bir** sıfırlar.
Uygulama yayında olsa da Google onayından geçmediği için girişte "doğrulanmamış uygulama" uyarısı
çıkmaya devam eder; bu sadece senin kullandığın bir uygulama için normal. **Devam** demen yeterli.

### 4. Cihazlarına yükle

Önce sitede **Google'a bağlan** de ve izin ver. Her cihazda bir kez bağlanman yeterli.

- **iPhone / iPad:** Safari'de siteyi aç → **Paylaş** → **Ana Ekrana Ekle**.
  Sonra uygulamayı ana ekrandaki simgeden aç ve orada bir kez Google'a bağlan
  (ana ekran uygulaması Safari'den ayrı oturum tutar).
- **Mac (Safari):** Siteyi aç → **Dosya → Dock'a Ekle**.
- **Mac / PC (Chrome):** Adres çubuğunun sağındaki **yükle** simgesine tıkla.

## Güncelleme nasıl yapılır?

Dosyalarda değişiklik yaptıktan sonra GitHub Desktop'ta:

1. Sol altta kısa bir açıklama yaz (ör. "Mor tema eklendi") → **Commit to main**
2. Üstte **Push origin**

Netlify yaklaşık 30 saniyede yeni sürümü yayınlar. Uygulama bir sonraki açılışta güncellenir.

## Güvenlik notları

- **Client ID** gizli değildir, kodda durabilir.
- **Client secret** gizlidir: sadece Netlify'daki ortam değişkeninde durur, koda ya da sohbete yazılmaz.
  Bir yere sızdığını düşünürsen Google Cloud'da istemciye girip **Reset secret** de ve Netlify'daki değeri güncelle.
- Google'ın uzun ömürlü anahtarı şifrelenmiş olarak sadece senin cihazındaki, JavaScript'in okuyamadığı bir çerezde durur.
  Sunucuda hiçbir veri saklanmaz.
- Erişimi tamamen kesmek için: Ayarlar → **Bağlantıyı kes**, ya da [myaccount.google.com/permissions](https://myaccount.google.com/permissions) üzerinden Takvimim'in iznini kaldır.
