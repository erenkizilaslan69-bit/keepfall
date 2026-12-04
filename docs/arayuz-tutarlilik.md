# Arayüz tutarlılık turu (2026-12-04)

## 1. Düğme renk kuralı

Tek tanım: `client/src/ui/button-roles.css` (en son yüklenir). Rol, düğmenin işaretlemesinde bir sınıftır:

- **YEŞİL `.btn-go`**: başlat / onayla / formun kendi eylemi.
- **KIRMIZI `.btn-exit`**: çıkış / geri / ayrılma.
- **NÖTR (sınıf yok, ahşap)**: geri kalan her şey (vazgeç, kapat ×, sekmeler, adımlar, kopyala…).

Kuralın dışında kalanlar: rakiplerin kendi renkleri (sağdaki tabela tahtaları, `.kf-btn[data-color]`), çünkü oyuncuları ayırt ettirir. Seçili durumlar da kendi rengini korur (maç hızındaki altın, seçili sekme gibi).

Ekranın ana eylemi (Oyna, Maçı başlat, Aynı oyuncularla yeni maç) ayrıca altın çerçeve ve ışıma alır.

### Yeşil (`.btn-go`)

| Düğme | Yer |
|---|---|
| Oyna | ana ekran (`screens.ts` `#play`) |
| Oyun kur (ev sahibi / LAN) / Oda kur | ana ekran `#create` |
| Oyuna katıl / Odaya katıl | ana ekran `#join` (önce kırmızıydı) |
| Katıl (açık oyun listesi) | ana ekran `[data-lobby]` |
| Hazırım | lobi `#ready` (basılıyken `on`, rengi kalır; önce basılınca kırmızıya dönüyordu) |
| Maçı başlat | lobi `#start` |
| Aynı oyuncularla yeni maç, Tekrar dene, Sonraki meydan okuma | maç sonu |
| Yeni maç, Yeni oda | kalesi düşen oyuncunun kutusu (`game-ui.ts`) |
| Meydan okumanın oyna düğmesi | meydan okumalar (`challenges.ts`) |
| Yükselt | bina penceresi (`building-window.ts`, önce altın) |
| Büyüt, Kaydet (savunma) | kale penceresi (`castle-window.ts`) |
| Gözcü gönder, Ulak gönder, Saldır | rakip penceresi (`enemy-window.ts`; Saldır önce kırmızıydı) |
| Bu bölgeyi keşfet, Saldır / Yağmala, Gözcü gönder (sandık) | orman penceresi (`forest-window.ts`) |
| Yeni hedefe gönder | ordu penceresi (`mover-windows.ts`) |
| Hayalet gönder, Raporu ayarla, Sahte ulak gönder, Kılıkta gönder, Rüşvet, Kirala | krallık paneli (`kingdom.ts`) |
| Anladım (ferman) | krallık fermanı (önce kırmızıydı) |
| Anladım, Savaşa Başla! / Tamam | rehber (`guide.ts`), savaş raporu (`reports.ts`) |
| Düşük grafiğe geç | kare hızı önerisi (`fps-meter.ts`) |
| Yeniden dene, Sayfayı yenile | bağlantı / başka sekme (`main.ts`) |

### Kırmızı (`.btn-exit`)

| Düğme | Yer |
|---|---|
| Ayrıl | "Maçtan ayrılıyorsun" onayı (`settings.ts`) |
| Odadan çık / Ana menüye dön | lobi `#leave` |
| Ana menüye dön | ayarlar (maç içi); meydan okumalar ve ilerleme sayfası |
| Lobiye dön, Meydan okumalar (listeye geri) | maç sonu |
| Menü, Maçı bitir, Odadan çık | kalesi düşen oyuncunun kutusu |
| Oyundan çık | ana ekran (masaüstü) |
| Çıkar (bot) / Çıkar (oyuncuyu at) | lobi oyuncu satırları |
| Geri çağır | ordu penceresi |

### Nötr (ahşap)

| Düğme | Yer |
|---|---|
| Vazgeç | ayrılma onayı |
| Şimdi değil | kare hızı önerisi (önce kırmızıydı) |
| Atla | rehberli maç kartı |
| Pencerelerin kapat × düğmeleri | `windows.ts`, `game-ui.ts`, `guide.ts`, `reports.ts`, `settings.ts`, `kingdom.ts` (önce hepsi kırmızıydı) |
| Sipariş iptali × | demirci kuyruğu (önce kırmızı) |
| −1 (kuşanmayı bırak) | kale penceresi (önce kırmızı) |
| İşçi − / + | bina penceresi (önce kırmızı / yeşil) |
| +1 / +5, Tümü / Yarısı, − / + adımları | sipariş, kuşanma, kiralama, ordu sayısı |
| Arkadaşlarla oyna, Açık oyunları listele | ana ekran |
| Meydan Okuma, Başarımlar ve Ustalık | ana ekran |
| Oda kodunu / Bağlantıyı / Adresi kopyala, Steam'den davet et | lobi |
| Bot ekle: Kolay / Orta / Zor, ◀ ▶ zorluk adımları | lobi |
| Kartın Çevir (⟳) ve Seç düğmeleri | deste kartları |
| Ayarlardaki küçük düğmeler | Rehberi tekrar başlat, Nasıl oynanır?, Oyun hakkında, Gizlilik |
| Üst şeridin yuvarlak düğmeleri | ayarlar, dil, yardım, geliştirici hız düğmeleri |
| Kale penceresi (açma) | izleyici kutusu |
| Kuşatma odağı düğmeleri | `siege-focus.ts` |

## 2. Pencere ve diyalog oranları

Onay ve uyarı diyalogları artık tek bileşenden geliyor (`client/src/ui/dialog.ts` + `dialog.css`):

- içeriğe göre boyutlanır, ekranın ortasındadır;
- kurdele, metin ve düğmeler ortalıdır;
- düğmeler altta yan yana durur: olumsuz solda, olumlu sağda.

Bu bileşene geçenler:

- **"Maçtan ayrılıyorsun"**: önce 600×350 sabit kutuydu, içerik sol üstteydi; şimdi 520×178.
- **"Başka bir sekmede açık"**.

**Gizlilik ve Oyun hakkında penceresi** metni kadar uzun. Önce ayarların en az yüksekliğini alıyordu ve 1920'de kısa metin büyük boş kutudaydı.

### Taranan pencereler

| Pencere | Kutunun ne kadarını dolduruyor | Durum |
|---|---|---|
| Ana ekran | — | |
| Lobi | — | |
| Bina pencereleri (dördü) | %84 | |
| Kale ve sekmeleri | %84 | |
| Rakip | %85 | sağda kaydırma çubuğu payı var |
| Krallık paneli | %95 | |
| Krallık fermanı | — | mühür üstte, kasıtlı |
| Ayarlar ve sekmeleri | %96 | |
| Oyun hakkında | %90 | |
| Gizlilik | %46 | → düzeltildi |
| Ayrılma onayı | %50, içeriğin ortası 68 px kayık | → düzeltildi |
| Rehber | %95 | |
| Savaş raporu | — | |
| İzleyici bekleme kutusu, maç sonu | — | |
| Bildirimler | — | |

Ekran kenarına yapışan ya da taşan pencere yok; ui-audit'in `window-outside` denetimi temiz.

### ui-audit'e yeni denetim: `unbalanced-window`

- Bir pencere, içeriği kutunun iç alanının %55'inden azını kaplıyorsa işaretlenir.
- İçeriğin ortası kutunun ortasından %15'ten fazla kaymışsa da işaretlenir.
- İçerik, görünen her yaprak öğedir (yazı, düğme, alan, resim); kutunun içine kırpılır, çerçevedeki kapat × hesaba katılmaz.
- Eski ayrılma onayını yakalıyor: "content fills 50% of the box, its middle 0,-68 px off".
- Maç içi ayarlar ve ayrılma onayı ui-audit'e yeni durum olarak eklendi.

## 3. Uygulama simgesi

`tools/make-icon.mjs`, Tiny Swords'un Castle.png'sinden her derlemede çok boyutlu `keepfall.ico` üretir:

- **256 / 128 / 64 / 48 px**: kale, Steam simgesindeki gibi koyu yuvarlak kare üstünde.
- **32 / 24 / 16 px**: sade sürüm. Kalenin kendi pikselleri simgenin ızgarasına indirilir, kalenin birkaç rengine sadeleştirilir ve dış çizgi eklenir. Hiç germe yoktur.

`pack-steam.mjs` simgeyi rcedit ile `Keepfall.exe`'ye gömer ve exe'nin adını "Keepfall" yapar (Görev Yöneticisinde "Electron" yazmaz). Pencere de aynı simgeyi kullanır.

`steam-check` üç şeyi denetler:

- simgenin 7 boyutu var mı;
- exe'nin simgesi Electron'un atom simgesinden farklı mı;
- exe'nin adı "Keepfall" mı.

Simge Free Pack içerdiği için repoya girmez; yalnız `steam-build/` içinde durur.

Görüntüler:

- `art/shots/taskbar-icon.png`: görev çubuğu ve pencere köşesi.
- `art/shots/icon-sheet.png`: simgenin boyutları.
