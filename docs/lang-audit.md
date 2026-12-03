# Dil yerleşim denetimi (masaüstü 1280x720)

Otomatik: `node tools/lang-audit.mjs`. Sayılar: İngilizcede olmayan, o dilin eklediği taşma/kırpılma sayısı (kutuya sığmayan metin, üst kutu tarafından kesilen öğe, ekran dışı). İngilizcenin kendi sayıları tasarım tabanı olarak ayrı satırdadır. Ekran görüntüleri `art/shots/langs/` (git dışı).

| Dil | home | lobby | match | forge-window | castle-soldiers | castle-hire | castle-growth | castle-defense | farm-window | kingdom-panel | oracle-deck | guide | settings | plural |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| en (taban) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| tr | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| zh-CN | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| zh-TW | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| ru | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| es-ES | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| es-419 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| pt-BR | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 7 | 1 | 0 | 0 | 0 |
| de | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| fr | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| ja | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| ko | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 |
| pl | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 1 | 0 | 0 | 0 |
| it | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 7 | 1 | 0 | 0 | 0 |
| uk | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

## Ayrıntı (dilin eklediği)

### ru · kingdom-panel
- clipped: `p.kd-card-line` "Камни говорят: ты знаешь королевство и набор каждо" kutu 198x35 içerik 198x70

### ru · oracle-deck
- clipped: `p.kd-card-line` "Камни говорят: ты знаешь королевство и набор каждо" kutu 198x35 içerik 198x70

### es-419 · kingdom-panel
- clipped: `p.kd-card-line` "Todo tiene un precio: la lealtad de un soldado, la" kutu 198x35 içerik 198x53

### es-419 · oracle-deck
- clipped: `p.kd-card-line` "Todo tiene un precio: la lealtad de un soldado, la" kutu 198x35 içerik 198x53

### pt-BR · kingdom-panel
- clipped: `p.kd-card-line` "As pedras falam: você conhece o reino e o baralho " kutu 183x35 içerik 183x70
- cut by div.kingdom-panel.paper: `div.kd-oracle` "Bot Roxo · Reino das SombrasBaralho: Arqueiro, Esp" konum 46,636,319,755
- offscreen: `div.kd-oracle` "Bot Roxo · Reino das SombrasBaralho: Arqueiro, Esp" konum 46,636,319,755
- cut by div.kingdom-panel.paper: `span` "Sua chance de vencer (com os soldados que estão em" konum 46,692,280,748
- offscreen: `span` "Sua chance de vencer (com os soldados que estão em" konum 46,692,280,748
- cut by div.kingdom-panel.paper: `b` "é preciso um relatório de batedor" konum 46,711,280,748
- offscreen: `b` "é preciso um relatório de batedor" konum 46,711,280,748

### pt-BR · oracle-deck
- clipped: `p.kd-card-line` "As pedras falam: você conhece o reino e o baralho " kutu 198x35 içerik 198x53

### de · kingdom-panel
- clipped: `p.kd-card-line` "Die Steine sprechen: Du kennst das Königreich und " kutu 183x35 içerik 183x70

### de · oracle-deck
- clipped: `p.kd-card-line` "Die Steine sprechen: Du kennst das Königreich und " kutu 198x35 içerik 198x70

### ja · kingdom-panel
- clipped: `p.kd-card-line` "誰が誰の名で語っているのか。知っているのはあなただけです。" kutu 198x35 içerik 198x53

### ja · oracle-deck
- clipped: `p.kd-card-line` "誰が誰の名で語っているのか。知っているのはあなただけです。" kutu 198x35 içerik 198x53

### ko · kingdom-panel
- clipped: `p.kd-card-line` "그림자는 행군하지만 실체가 없어요. 라이벌은 내가 실제보다 강하다고 생각해요." kutu 198x35 içerik 198x53

### ko · oracle-deck
- clipped: `p.kd-card-line` "그림자는 행군하지만 실체가 없어요. 라이벌은 내가 실제보다 강하다고 생각해요." kutu 198x35 içerik 198x53

### pl · kingdom-panel
- clipped: `p.kd-card-line` "Kamienie przemawiają: znasz królestwo i talię każd" kutu 183x35 içerik 183x53
- cut by div.kingdom-panel.paper: `div.kd-oracle` "Bot Fioletowy · Republika KupcówTalia: Łucznik, Ta" konum 46,620,319,721
- offscreen: `div.kd-oracle` "Bot Fioletowy · Republika KupcówTalia: Łucznik, Ta" konum 46,620,319,721

### pl · oracle-deck
- clipped: `p.kd-card-line` "Kamienie przemawiają: znasz królestwo i talię każd" kutu 198x35 içerik 198x53

### it · kingdom-panel
- clipped: `p.kd-card-line` "Le pietre parlano: conosci il regno e il mazzo di " kutu 183x35 içerik 183x53
- cut by div.kingdom-panel.paper: `div.kd-oracle` "Bot Viola · Regno delle OmbreMazzo: Arciere, Spada" konum 46,618,319,738
- offscreen: `div.kd-oracle` "Bot Viola · Regno delle OmbreMazzo: Arciere, Spada" konum 46,618,319,738
- cut by div.kingdom-panel.paper: `span` "La tua probabilità di vincere (con i soldati a cas" konum 46,675,315,730
- offscreen: `span` "La tua probabilità di vincere (con i soldati a cas" konum 46,675,315,730
- cut by div.kingdom-panel.paper: `b` "serve un rapporto di un esploratore" konum 46,693,315,730
- offscreen: `b` "serve un rapporto di un esploratore" konum 46,693,315,730

### it · oracle-deck
- clipped: `p.kd-card-line` "Le pietre parlano: conosci il regno e il mazzo di " kutu 198x35 içerik 198x53
