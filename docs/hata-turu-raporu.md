# Hata düzeltme turu (2026-12-04, dev)

main, Render, `balance.json`, gizli bilgi kuralları ve müziğe dokunulmadı. Her madde ayrı commit, hepsi `dev`'e push'landı. Önce/sonra görüntüleri `art/shots/` altında (Free Pack içerdiği için repoda değil).

| # | Madde | Commit | Yeniden üreten kalıcı denetim |
|---|---|---|---|
| 1 | Savaş oynatması: boşta duran süvari, sırtı dönük vuran kral, uzaktan vuruş, kamp tabelası | `06432c4`, rapor `4e12423` | `BattleIdleTests` (sunucu), `BattleSim kayit` + `tools/battle-check.mjs` (istemci) |
| 2 | FPS düşüşleri | `ad877a6` (ölçüm), `2b60561`, `2289430` | `tools/window-frame-check.mjs`, `tools/first-open-check.mjs` (GPU=1), `tools/perf-run.mjs` |
| 3 | Deste kartı görselleri (Kılıçlı/Mızrakçı boş, çevirince kayboluyor) | `37c0daf` | `tools/check-pixel-scale.mjs` (7 birim, çevir-geri, 1280/1920/2560) |
| 4 | Lobi kayması (mod açıklaması) | `a9e85fc` | lang-audit lobi sütunu |
| 5 | Demirci kuyruğu yazısı | `c4507e5` | — (görsel) |
| 6 | Pencere ×'i zamanlayıcı panosuna biniyordu | `2400886` | — (görsel, 1280/1920, üç konumda ölçüldü) |

## 1. Savaş
- Sunucu simülasyonu temizdi: 800 rastgele 2/3 taraflı savaşta boşta kalan da, ölüye vuran da yok. Hatalar istemcinin oynatmasındaydı.
- Düzeltmeler: her birim her vuruşta hedefine döner; yakın dövüşçü menzil dışındaki hedefe (süvarinin arka sıraya dalışı) önce koşar ve boş bir yerde durur; vuruştan sonra donuk kare yerine bekleme pozu; kral kuşatmada en yakın saldırana döner; kamp tabelası en öndeki grubun başında (d maddesi: eskiden ateşin üstündeki boşluktaydı).
- battle-check son koşu (26 senaryo + canlı maç), `docs/savas-denetimi.md`:

| Birim | Vuruş | Boşta >6 sn | Sırtı dönük | Menzil dışı | Ölü hedefe | Çizilmeyen |
|---|---|---|---|---|---|---|
| kalkanli | 1016 | 0 | 0 | 0 | 0 | 0 |
| kilicli | 777 | 0 | 0 | 0 | 0 | 0 |
| mancinik | 394 | 0 | 0 | 0 | 0 | 0 |
| mizrakci | 375 | 0 | 0 | 0 | 0 | 0 |
| okcu | 1632 | 0 | 0 | 0 | 0 | 0 |
| suvari | 747 | 0 | 0 | 0 | 0 | 0 |

Üst üste binme 0 (339 537 çift örneği), kral sırtı dönük 0/2556, sayfa hatası 0.

## 2. FPS
Ölçüm: başsız Chrome, gerçek ekran kartı (RTX 4060 Laptop), 1920x1080, ×1, 3 bot. `INTERACT=1` oyuncu gibi kamerayı fareyle sürükler, tekerlekle yakınlaştırır, pencere açıp kapar. `PLAYPROF=1` yavaş karelerin CPU profilini çıkarır.

En büyük üç neden ve düzeltmeleri:
1. **Açık pencere her karede sayfayı yeniden ölçtürüyordu.** Pencere her karede kendi boyunu, üst şeridi, × konumunu ve kaçınılacak alanları okuyordu. Harita etiketleri aynı karede taşındığı için her okuma bütün arayüzün yeniden yerleşimini zorluyordu (pencere açıkken kare başına 17 okuma). Bu, "kamera kayarken 2 sn 40 FPS"e en çok uyan neden. Artık ölçüm açılışta, boyut değişince ve yarım saniyede bir yapılıyor. Eski kodda 240 karenin 240'ı ölçüyordu, yenide yarım saniyede biri.
2. **İlk uzaklaştırma:** uzaktaki süsler ve diğer köşeler ilk kez çizilirken 22–31 ms'lik bir kare oluyordu (sonrakiler 6 ms). Artık harita, bulutlar açılmadan önce bir kare en uzaktan çiziliyor; ilk uzaklaştırma 7–10 ms.
3. **Elenince izleyici dosyaları:** hepsi birden yükleniyordu ve ~100 ms'lik kareler oluyordu. Artık maçın 20. saniyesinden itibaren arka planda tek tek yükleniyor.

Sonuçlar:

| Ölçüm | >25 ms kare | 1% low (fps) | Ort. fps |
|---|---|---|---|
| 10 dk, önce | 94 | 63,9 | 194 |
| 10 dk, sonra | 32 | 52,1 | 155 |
| 200 sn arka arkaya, eski kod | 51 | 35,8 | 150 |
| 200 sn arka arkaya, yeni kod | 28 | 36,3 | 145 |

- İki 10 dakikalık koşunun arasında makine yavaşladı (eski kod da medyan 5 → 6,3 ms). Bu yüzden adil karşılaştırma, arka arkaya koşulan 200 saniyelik çifttir.
- 25 ms üstü kareler yarıya indi; savaş evresinde 17'den 1'e düştü.
- 1% low'u maç başındaki sahne kurulumu kareleri (0,5–0,9 sn) belirliyor. Bunlar bulut perdesinin arkasında oluyor ve değişmedi.

**Bilinen:** orman penceresinin ilk açılışında ~35 ms'lik tek bir kare var. İçinde hiç kod çalışmıyor (tarayıcının ilk çizimi); ikinci açılış 7 ms. CSS resimlerini önceden çözmek denendi, fark yapmadı ve kaldırıldı.

## 7. Testler (son commit'lerle)
| Denetim | Sonuç |
|---|---|
| `dotnet test -c Release` | 462 / 462 |
| Duman testi (`run-smoke`) | geçti (281 denetim, 0 düşen) |
| battle-check | hepsi 0 (yukarıda) |
| FPS (perf-run + window-frame-check + first-open-check) | yukarıda; iki denetim de geçti |
| check-pixel-scale | geçti (1280/1920/2560, 7 kart, çevir-geri) |
| lang-audit (15 dil) | lobi sütunu 15 dilde 0. Başka ekranlarda eski bulgular sürüyor: es/pt/de/fr/pl "castle-soldiers" 1; pt-BR/fr krallık paneli 6 |
| İstemci | `tsc --noEmit` ve geçici klasöre `vite build` temiz (`client/dist`'e dokunulmadı: Production'ın) |
| Paket (oyun kapalıyken) `pack-steam` | 457 MB |
| `host-check` | 48 / 48 |
| `steam-check` | 21 / 21 |
