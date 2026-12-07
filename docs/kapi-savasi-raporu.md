# Kapı savaşı turu (2026-12-05/07, dev)

## Sunucu
Kuşatma sunucuda `Region.Gate` noktasında (avludaki kale kapısı) modelleniyor; yol kapıdan sur açıklığına, oradan bölge kenarı boyunca kavşağa gider. Sonuç ve zamanlama doğruydu; sorun yalnız istemci çizimindeydi. Kurala, sayılara (balance.json) dokunulmadı.

## İstemci
- `Walls.gate()`: surdaki kapının yeri, içe yönü, yarı genişliği; `inside()`, `isFallen`.
- `BattlePlayer`: kuşatma surdaki kapıda çizilir. Savunan yakın dövüşçüler kapıdan çıkıp kapının hemen önünde dizilir (ön sıra 1,3, ikinci sıra 0,5 karo dışarıda); okçu, mancınık, keşiş ve yedekler surun içinde sıra sıra bekler. Saldıranlar surun dışında tutulur (`keepOut`), surun ardındakine sur boyunca açılan vuruş yerlerinden (en çok 3 sıra) vurur. Savunanlar sura kapıdan girip çıkar.
- `Movers.hold`: kale düşmediyse yürüyen düşman sütunu kapının 0,55 karo dışında durur, avluya girmez; kale düşünce içeri girer.
- `Soldiers.muster`: düşman ordusu 7 karo yaklaşınca ya da kapı kuşatılınca kendi askerlerimiz kamp ateşinden kapının arkasına koşar.
- Üçlü kuşatmada iki saldıran ordunun asker yerleri ayrı ayrı alınır; yan yana ya da arka arkaya dizilir, üst üste binmez.

## Denetimler
- `tools/battle-check.mjs` (tam koşu): çakışma 0 (332 561 çift örneği), kuşatma kapı bölgesinde değil 0 / 2949, saldıran savaş bitmeden avluda 0 / 5574, menzil dışı/boşta/sırtı dönük 0, sayfa hatası 0.
- corner-check temiz; army-check yalnız bilinen maç sonu "0 drawn" uyarısı (test aracının kendi zamanlayıcısı).
- `dotnet test -c Release` 462/462; `node tools/run-smoke.mjs` geçti; `node tools/steam-check.mjs` geçti.

## Keepfall.exe sürüm bilgisi
`tools/pack-steam.mjs` her derlemede yazar: şirket Red Lion Games, ürün Keepfall, dosya sürümü 0.1.0, ürün sürümü `0.1.0+<commit>` (build.json ile aynı; sayısal 0.1.0.0), telif © 2026 Red Lion Games. `tools/steam-check.mjs` üçünü denetler.

## Görüntüler (git'e girmez)
- `art/shots/kapi-once-*.png`, `art/shots/kapi-sonra-*.png`
- `art/shots/gate/{once,sonra}-{defence,gate,three}.mp4` (`GPU=1 node tools/gate-clips.mjs <önek>`)
