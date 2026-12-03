# Dil yerleşim denetimi (masaüstü 1920x1080)

Otomatik: `node tools/lang-audit.mjs`. Sayılar: İngilizcede olmayan, o dilin eklediği taşma/kırpılma sayısı (kutuya sığmayan metin, üst kutu tarafından kesilen öğe, ekran dışı). İngilizcenin kendi sayıları tasarım tabanı olarak ayrı satırdadır. Ekran görüntüleri `art/shots/langs/` (git dışı).

| Dil | home | lobby | match | forge-window | castle-soldiers | castle-hire | castle-growth | castle-defense | farm-window | kingdom-panel | oracle-deck | guide | settings | plural |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| en (taban) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| tr | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| zh-CN | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| zh-TW | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| ru | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| es-ES | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| es-419 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| pt-BR | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| de | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| fr | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| ja | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| ko | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| pl | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| it | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| uk | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |

## Ayrıntı (dilin eklediği)

### tr · kingdom-panel
- clipped: `p.kd-card-line` "Gölgeler yürür, ama gerçek değildir. Rakipler seni" kutu 288x48 içerik 288x70

### tr · oracle-deck
- clipped: `p.kd-card-line` "Gölgeler yürür, ama gerçek değildir. Rakipler seni" kutu 288x48 içerik 288x70

### es-ES · kingdom-panel
- clipped: `p.kd-card-line` "Las sombras marchan, pero no son reales. Los rival" kutu 288x46 içerik 288x70

### es-ES · oracle-deck
- clipped: `p.kd-card-line` "Las sombras marchan, pero no son reales. Los rival" kutu 288x46 içerik 288x70

### es-419 · kingdom-panel
- clipped: `p.kd-card-line` "Todo tiene un precio: la lealtad de un soldado, la" kutu 288x46 içerik 288x70

### es-419 · oracle-deck
- clipped: `p.kd-card-line` "Todo tiene un precio: la lealtad de un soldado, la" kutu 288x46 içerik 288x70

### de · kingdom-panel
- clipped: `p.kd-card-line` "Alles hat seinen Preis: die Treue eines Soldaten, " kutu 288x48 içerik 288x70

### de · oracle-deck
- clipped: `p.kd-card-line` "Alles hat seinen Preis: die Treue eines Soldaten, " kutu 288x48 içerik 288x70

### fr · kingdom-panel
- clipped: `p.kd-card-line` "Les ombres marchent, mais elles ne sont pas réelle" kutu 288x46 içerik 288x70

### fr · oracle-deck
- clipped: `p.kd-card-line` "Les ombres marchent, mais elles ne sont pas réelle" kutu 288x46 içerik 288x70

### ja · kingdom-panel
- clipped: `p.kd-card-line` "石が語ります。全員の王国とデッキがわかり、からくりも見抜けます。" kutu 288x48 içerik 288x70

### ja · oracle-deck
- clipped: `p.kd-card-line` "石が語ります。全員の王国とデッキがわかり、からくりも見抜けます。" kutu 288x48 içerik 288x70

### uk · kingdom-panel
- clipped: `p.kd-card-line` "Каміння говорить: ти знаєш королівство й набір кож" kutu 288x48 içerik 288x70

### uk · oracle-deck
- clipped: `p.kd-card-line` "Каміння говорить: ти знаєш королівство й набір кож" kutu 288x48 içerik 288x70
