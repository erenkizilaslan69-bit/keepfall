# Dil yerleşim denetimi (masaüstü 1280x720)

Otomatik: `node tools/lang-audit.mjs`. Sayılar: İngilizcede olmayan, o dilin eklediği taşma/kırpılma sayısı (kutuya sığmayan metin, üst kutu tarafından kesilen öğe, ekran dışı). İngilizcenin kendi sayıları tasarım tabanı olarak ayrı satırdadır. Ekran görüntüleri `art/shots/langs/` (git dışı).

| Dil | home | lobby | match | forge-window | castle-soldiers | castle-hire | castle-growth | castle-defense | farm-window | kingdom-panel | oracle-deck | guide | settings | plural |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| en (taban) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| tr | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| zh-CN | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| zh-TW | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| ru | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| es-ES | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| es-419 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| pt-BR | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| de | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| fr | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| ja | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| ko | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| pl | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| it | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| uk | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |

## Ayrıntı (dilin eklediği)

### tr · kingdom-panel
- clipped: `p.kd-card-line` "Gölgeler yürür, ama gerçek değildir. Rakipler seni" kutu 198x35 içerik 198x53

### tr · oracle-deck
- clipped: `p.kd-card-line` "Gölgeler yürür, ama gerçek değildir. Rakipler seni" kutu 198x35 içerik 198x53

### es-419 · kingdom-panel
- clipped: `p.kd-card-line` "Todo tiene un precio: la lealtad de un soldado, la" kutu 198x35 içerik 198x53

### es-419 · oracle-deck
- clipped: `p.kd-card-line` "Todo tiene un precio: la lealtad de un soldado, la" kutu 198x35 içerik 198x53

### pt-BR · kingdom-panel
- clipped: `p.kd-card-line` "As sombras marcham, mas não são reais. Os rivais a" kutu 198x35 içerik 198x53

### pt-BR · oracle-deck
- clipped: `p.kd-card-line` "As sombras marcham, mas não são reais. Os rivais a" kutu 198x35 içerik 198x53

### ja · kingdom-panel
- clipped: `p.kd-card-line` "石が語ります。全員の王国とデッキがわかり、からくりも見抜けます。" kutu 198x35 içerik 198x53

### ja · oracle-deck
- clipped: `p.kd-card-line` "石が語ります。全員の王国とデッキがわかり、からくりも見抜けます。" kutu 198x35 içerik 198x53

### ko · kingdom-panel
- clipped: `p.kd-card-line` "그림자는 행군하지만 실체가 없어요. 라이벌은 내가 실제보다 강하다고 생각해요." kutu 198x35 içerik 198x53

### ko · oracle-deck
- clipped: `p.kd-card-line` "그림자는 행군하지만 실체가 없어요. 라이벌은 내가 실제보다 강하다고 생각해요." kutu 198x35 içerik 198x53

### pl · kingdom-panel
- clipped: `p.kd-card-line` "Wszystko ma swoją cenę: lojalność żołnierza, miecz" kutu 198x35 içerik 198x53

### pl · oracle-deck
- clipped: `p.kd-card-line` "Wszystko ma swoją cenę: lojalność żołnierza, miecz" kutu 198x35 içerik 198x53

### uk · kingdom-panel
- clipped: `p.kd-card-line` "Каміння говорить: ти знаєш королівство й набір кож" kutu 198x35 içerik 198x53

### uk · oracle-deck
- clipped: `p.kd-card-line` "Каміння говорить: ти знаєш королівство й набір кож" kutu 198x35 içerik 198x53
