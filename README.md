# Odakoda

**Arkadaşlarınla saniyeler içinde bir çalışma odası kur.** Ortak Pomodoro ile aynı ritimde çalışın, takıldığınız soruyu
ekranda gösterin, beyaz tahtada birlikte çözün. Üyelik yok; oda 30 dakika sonra tüm içeriğiyle silinir.

![Ana sayfa](docs/ekran/ana-sayfa.jpg)

## Özellikler

### Çalışma odası
- **Üyeliksiz oda:** Oda adı ve takma adla kurulur, link veya QR kodla davet edilir. En fazla 10 kişi.
- **Ortak Pomodoro:** Sayaç herkes için aynıdır; odak ve mola herkese aynı anda gelir.
- **Kendiliğinden silinme:** Oda 30 dakika yaşar, sonra mesajlar, dosyalar ve çizimler dahil her şey silinir.
- **Herkese açık odalar:** İstenirse oda kategoriyle (YKS, LGS, KPSS, kodlama…) "Açık odalar" listesinde görünür.
- **Roller ve moderasyon:** Oda sahibi, moderatör ve üye. Susturma, atma, yasaklama, oda kilidi ve içerik bildirme.

![Oda](docs/ekran/oda.jpg)

### Metin ve sesli kanallar
- **Metin kanalları:** Markdown ve matematik (KaTeX) desteği, dosya ve resim paylaşımı, hızlı anket.
- **Sesli kanallar (LiveKit):** Ses, kamera ve ekran paylaşımı. Ekran paylaşımında **Netlik** (1080p · 15 fps) ve
  **Akıcılık** (1080p · 30 fps) modları, ayrı ekran sesi, kişi başına ses ayarı.
- Ses ve görüntü **hiçbir zaman kaydedilmez**.

![Sesli kanal](docs/ekran/sesli-kanal.jpg)

### Araçlar
- **Beyaz tahta:** Kalem, fosforlu kalem, çizgi, ok, şekiller, yazı ve silgi. Herkes aynı tahtaya canlı çizer,
  20 sayfaya kadar. Sahip ve moderatörler tahtayı kilitleyebilir.
- **Ortak belge:** Kanaldaki bir PDF sahneye alınır, sunan kişi sayfa çevirdikçe herkes takip eder; sayfaların üstüne çizilir.
- **Not defteri:** Metin, resim ve çizim bloklarından oluşan ortak defter; PDF olarak dışa aktarılır ve link/QR ile paylaşılır.
- **Kod editörü:** Python, JavaScript, TypeScript ve HTML/CSS/JS için ortak (aynı anda düzenlenen) editör.
  Kod herkesin kendi tarayıcısında, yalıtılmış bir çerçevede çalışır (Python için Pyodide, numpy/pandas/matplotlib dahil).
- **Yapay zekâ asistanı (Google Gemini):** Yalnızca ders, sınav ve kodlama sorularını cevaplar. Oda ve IP başına
  soru kotası vardır; soru ve cevap içerikleri veritabanına yazılmaz.

![Beyaz tahta](docs/ekran/beyaz-tahta.jpg)

![Kod editörü](docs/ekran/kod-editoru.jpg)

### Deneme sınavı
- Moderatör test (A–D / A–E) ve klasik sorulardan deneme kurar; yanlış cezası (LGS / YKS) seçilebilir.
- Öğrenciler optik formdan işaretler, klasik sorulara yazıyla ya da fotoğrafla cevap verir.
- Test kısmı otomatik puanlanır; klasik cevaplara asistan puan önerir, moderatör onaylar. Sonuçta net, puan ve sıralama.

![Deneme sınavı](docs/ekran/deneme.jpg)

### Oda Pass
- Odanın süresini herkes için 2 saat uzatan, paylaşılabilir kodlar (ODA-XXXX-XXXX-XXXX). Üyelik gerekmez.
- Bu depoda ödeme entegrasyonu yoktur: `PASS_TEST_MODE=true` iken kodlar ödeme alınmadan üretilir.

![Oda Pass](docs/ekran/oda-pass.jpg)

### Yönetim paneli
- `/admin` adresinde: odalar, kayıt arama, bildirilen içerikler, geri bildirimler, IP engelleri, bakım modu, kullanım istatistikleri,
  sunucu sağlığı ve aylık trafik uyarıları, Oda Pass kayıtları.
- Şifre scrypt ile özetlenir; iki adımlı doğrulama (TOTP) ve yedek kodlar desteklenir.

### Mobil
- PWA olarak telefona kurulabilir. Ekran paylaşımı mobil tarayıcılarda desteklenmez; ses, kamera ve izleme çalışır.

## Teknolojiler

Next.js 15 · React 19 · Tailwind CSS 4 · Express · Socket.IO · MySQL 8 · LiveKit · Yjs + CodeMirror · pdf.js ·
Pyodide · Google Gemini · Cloudflare Workers (kod çalıştırıcı)

## Kurulum

1. **Node.js 22+** ve **MySQL 8** kurulu olmalı.
2. Bağımlılıkları kur: `npm install`
3. `.env.example` dosyasını `.env` adıyla kopyala, `DB_USER` ve `DB_PASSWORD` değerlerini doldur.
   Veritabanı (`odakoda`) ve tablolar ilk açılışta otomatik oluşturulur. Boş bırakılan özellikler (ör. `GEMINI_API_KEY`) kapalı kalır.
4. Geliştirme sunucusunu başlat:

```powershell
npm run dev
```

Site: http://localhost:3000

`npm run dev`, `tools/livekit/livekit-server.exe` varsa LiveKit medya sunucusunu da geliştirme modunda başlatır
(port 7880, anahtar `devkey` / `secret`). LiveKit yoksa site çalışır, yalnızca sesli kanallara bağlanılamaz.
LiveKit'i [github.com/livekit/livekit/releases](https://github.com/livekit/livekit/releases) adresinden indirip
`tools/livekit/` içine açabilirsin.

Yönetici paneli için kullanıcı adı/şifre ve isteğe bağlı 2FA şu komutlarla `.env` dosyasına yazılır:

```powershell
npm run admin:sifre
```

```powershell
npm run admin:2fa
```

> Mikrofon, kamera ve ekran paylaşımı tarayıcıda yalnızca **https** veya **localhost** üzerinde çalışır.

Üretimde: `npm run build`, ardından `npm start`.

## Teknik notlar

### Kod editörü (Python paketleri)

Kod herkesin kendi tarayıcısında, sitenin oturumuna erişemeyen yalıtılmış bir çerçevede çalışır; sunucuya yük binmez.
Python (Pyodide) dosyaları `node_modules/pyodide` içinden, numpy / pandas / matplotlib ise `vendor/pyodide/<sürüm>/`
klasöründen kendi sunucumuzdan verilir (kullanıcının tarayıcısı dış bir siteye bağlanmaz).

Bu paketler `npm install` sonrasında resmi Pyodide dağıtımından kendiliğinden indirilir ve Pyodide'in kilit dosyasındaki
sha256 ile doğrulanır (~17 MB). İndirme başarısız olursa editör yine çalışır, yalnızca bu paketler olmaz; elle denemek için:

```powershell
npm run pyodide:paketler
```

Paket listesini değiştirmek için hem `scripts/pyodide-packages.mjs` hem `lib/shared/code.ts` (`PY_PACKAGES`) güncellenmeli.

### Mimari

| Klasör | İçerik |
|---|---|
| `app/`, `components/` | Next.js arayüzü (ana sayfa, oda ekranı, hukuk sayfaları) |
| `server/` | Express API + Socket.IO + MySQL. Next.js ile aynı süreçte çalışır |
| `server/voice.ts` | LiveKit katılım anahtarları, kim hangi sesli kanalda, moderatör ses işlemleri |
| `lib/client/useVoice.ts` | Tarayıcıdaki ses/kamera/ekran bağlantısı |
| `server/board.ts`, `components/room/DrawCanvas.tsx` | Ortak çizim yüzeyi (tahta ve belge üstü) |
| `components/room/Whiteboard.tsx`, `components/room/DocStage.tsx` | Beyaz tahta ve ortak PDF görüntüleyici |
| `lib/shared/` | Sunucu ve istemcinin ortak tipleri |
| `storage/uploads/<oda>/` | Yüklenen dosyalar. Oda silinince klasör de silinir |
| `storage/reports/` | Bildirilen dosyaların kopyaları (silinmez) |

### Veri saklama kuralları

- **Oda silinince silinenler:** `rooms`, `members`, `channels`, `messages`, `attachments`, `room_bans` tabloları ve yüklenen dosyalar.
  Süresi dolan odalar her 5 saniyede bir kontrol edilip silinir.
- **Kalıcı olanlar:**
  - `activity_logs`: IP, port, zaman, oda, takma ad ve olay türü. Mesaj **içeriği yoktur**; dosyalar için yalnızca SHA-256 parmak izi tutulur.
  - `reports`: Bildirilen mesajın içeriği ve dosya kopyası.
- Ses ve ekran paylaşımı hiçbir zaman kaydedilmez.

### Sesli kanallar

- Her sesli kanal LiveKit'te `<odaId>_<kanalId>` adlı ayrı bir medya odasıdır (SFU: herkes görüntüsünü bir kez gönderir).
- Katılım anahtarı 2 dakika geçerlidir ve yalnızca o kanal için verilir. Veri kanalı kapalıdır.
- Ekran paylaşımı iki modda: **Netlik** (1080p · 15 fps, yazı ve slayt için) ve **Akıcılık** (1080p · 30 fps, video için).
  Ekran sesi ayrı bir parça olarak gönderilir. Her izleyici ekran sesini ve her kişinin sesini %0–200 arası kendisi ayarlar.
- Moderatörler bir üyenin mikrofonunu kapatabilir veya onu sesli kanaldan çıkarabilir (atma kurallarıyla aynı hiyerarşi).
- Kanal veya oda silinince ilgili LiveKit odaları da kapatılır. `voice_join`, `voice_leave`, `screen_share`, `voice_mod`
  olayları yalnızca künye olarak loglanır; ses ve görüntü kaydedilmez.

### Beyaz tahta

- Odadaki herkes aynı tahtaya canlı çizer: kalem, fosforlu kalem, çizgi, ok, dikdörtgen, elips, yazı ve silgi.
  Çizim sürerken diğerleri çizgiyi ve imleci anlık görür. Geri al / yinele kişiye özeldir.
- Tahta 1600×1000 mantıksal boyuttadır, her ekranda aynı oranla ölçeklenir. En fazla 20 sayfa, sayfa başına 2500 öğe.
- Sahip ve moderatörler tahtayı kilitleyebilir (yalnızca onlar çizer), sayfa temizleyebilir ve herkesi bir sayfaya getirebilir.
- Öğeler `board_items` tablosunda tutulur ve oda silinince CASCADE ile silinir. Tahta içeriği loglanmaz;
  yalnızca kilit ve temizleme olayları künye olarak `activity_logs`'a yazılır.

### Ortak belge (PDF)

- Metin kanalındaki bir PDF'te "Sahnede aç" denince belge herkesin ortak gördüğü sahneye alınır (Araçlar → Ortak belge).
- Sunan kişi (ve sahip/moderatörler) sayfa çevirdikçe herkes takip eder. İsteyen kendi başına gezip "Sunuma dön" ile geri gelir.
  Moderatörler sunumu devralabilir; sunan kişi ya da moderatör belgeyi sahneden kaldırabilir.
- Sayfaların üstüne tahtadaki araçlarla birlikte çizilir. Çizimler `board_items` tablosunda belge kimliğiyle (`doc`) tutulur.
- PDF tarayıcıda pdf.js ile çizilir; sunucu dosyayı işlemez. Belge mesajı silinirse belge sahneden kalkar.
- Sayfa çizimlerle birlikte PNG, belgenin aslı PDF olarak indirilebilir.

### Mobil uygulama (PWA)

- `app/manifest.ts` uygulama tanımını, `public/sw.js` service worker'ı, `public/offline.html` bağlantı yokken
  gösterilen (dış dosyaya ihtiyaç duymayan) sayfayı sağlar. Simgeler `node scripts/make-icons.mjs` ile logodan üretilir.
- Service worker yalnızca sitenin kabuğunu önbelleğe alır (simgeler, çevrimdışı sayfası, üretimde sürüm adı değişmeyen
  `/_next/static` dosyaları). Oda sayfaları, `/api`, `/socket.io`, dosyalar ve asistan cevapları **asla** önbelleğe alınmaz.
- Telefona kurulum HTTPS ister (localhost hariç); gerçek cihazda deneme VPS + alan adına geçince yapılır.
- Ekran paylaşımı mobil tarayıcılarda desteklenmez (tarayıcı kısıtı); ses, kamera ve ekran izleme çalışır.
- `next.config.ts` içindeki `htmlLimitedBots: /.*/`, manifest ve iPhone etiketlerinin her tarayıcıda `<head>` içinde
  olmasını sağlar; aksi halde tarayıcılar uygulamayı kurulabilir bulmaz.

### Deneme sınavı

- Moderatör denemeyi kurar: test soruları (A–D ya da A–E, isteğe bağlı cevap anahtarı) ve klasik sorular (metin, puan,
  isteğe bağlı puanlama ölçütü). Yanlış cezası seçilebilir: yok / 3 yanlış 1 doğru (LGS) / 4 yanlış 1 doğru (YKS).
- Deneme odanın kalan süresinden uzun olamaz (oda kapanınca her şey silinir). Deneme sürerken asistan herkes için kapalıdır.
- Öğrenci optik formdan işaretler; klasik soruları yazarak ya da çözümün fotoğrafını ekleyerek cevaplar. Cevaplar anında kaydedilir.
  Moderatör süre bitene kadar cevapları göremez, yalnızca ilerlemeyi görür.
- Puanlama: test kısmı anahtara göre otomatik. Klasik kısımda asistan (Gemini) her cevaba puan ve gerekçe ÖNERİR
  (yapılandırılmış JSON, öğrenci metnindeki talimatlar yok sayılır); öğrenciler yalnızca moderatörün ONAYLADIĞI puanı görür.
- Sonuç: her soru eşit ağırlıkta 100 üzerinden puan, doğru/yanlış/boş/net, klasik puanlar ve sıralama (isimler gizlenebilir).
- Tablolar: `exams`, `exam_answers`, `exam_submissions` (oda silinince CASCADE). Loglara yalnızca künye yazılır.

## Lisans

[GNU AGPL-3.0](LICENSE)
