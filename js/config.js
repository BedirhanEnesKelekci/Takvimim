// Google Cloud Console'da oluşturduğun "OAuth istemci kimliği" (Client ID).
// Bu bir şifre değildir; herkese açık olabilir.
export const GOOGLE_CLIENT_ID = '425710110675-k3pnadsvh778telv1q217arv0v862r2s.apps.googleusercontent.com';

// Yayındaki sitede (Netlify) giriş sunucu fonksiyonu üzerinden yapılır ve oturum kalıcıdır.
// Kendi bilgisayarında (localhost) test ederken sunucu yoktur; o zaman açılır pencereyle
// giriş yapılır ve oturum saatte bir yenilenmek ister.
export const AUTH_SERVER = typeof location !== 'undefined' && !['localhost', '127.0.0.1'].includes(location.hostname);
