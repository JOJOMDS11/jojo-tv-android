# JOJO TV 0.2.1 — imagens e brands

## O que foi corrigido nesta revisão

1. O `MainActivity` configura o `SingletonImageLoader` do Coil 3 com `OkHttpNetworkFetcherFactory` antes de abrir as telas.
2. As capas usam uma sequência de fallback: miniatura do catálogo, capa do item no Internet Archive quando a URL é do Archive.org e arte da companhia para os feeds sem miniaturas.
3. A tela inicial mostra faixas de companhias com fotografia de um evento do catálogo, em vez de botões só de texto.
4. Ao abrir uma companhia, a faixa `BRANDS / PROGRAMAS` mostra cartões com imagens representativas dos shows. O nome do show vem de `show`, pois os arquivos de catálogo reais não têm a propriedade `brand`.
5. Produtos PPV sem `poster_url` tentam reaproveitar a miniatura do evento correspondente e, depois, uma miniatura da mesma companhia.
6. A prévia de eventos do índice rápido é mostrada enquanto o arquivo completo da companhia carrega.

## Cobertura de imagens conferida nos catálogos

Na leitura dos arquivos completos do repositório JOJO Library em 04/12/2026, foram encontrados:

| Catálogo | Eventos | Com miniatura/capa |
|---|---:|---:|
| WWE | 8.571 | 8.491 |
| WCW | 2.124 | 2.097 |
| ECW | 434 | 434 |
| TNA | 1.857 | 1.857 |
| ROH | 486 | 485 |
| NJPW | 823 | 794 |
| NXT | 934 | 902 |
| AEW | 1.059 | 1.058 |
| Lucha Underground | 127 | 0 |
| STARDOM | 249 | 0 |

Assim, para Lucha Underground e STARDOM o app usa uma arte substituta da série/companhia; os registros do catálogo ainda não oferecem miniaturas individuais. Os restantes usam as miniaturas publicadas nos respectivos JSONs.

## Ainda depende da JOJOVendas

O card real de lutas e o horário exato do PPV só aparecem quando a API da JOJOVendas retorna `fight_card` e `event_time` (ou `event_starts_at`). A revisão Android não inventa esses dados nem altera o backend.

## Build

Versão de código: `0.2.1`, `versionCode=3` para build local de teste. O workflow de release mantém seu esquema de `versionCode` crescente e assinatura persistente. Este ambiente não tem Android SDK/Build Tools e não conseguiu baixar a distribuição Gradle; portanto o APK ainda precisa ser construído pelo Android Studio ou GitHub Actions.
