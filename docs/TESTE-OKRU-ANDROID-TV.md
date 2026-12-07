# Diagnóstico do player OK.ru na Android TV

Este roteiro valida se a WebView alcança o vídeo certo, se o OK.ru recusa `play()` e se as teclas devem ser entregues ao player. Ainda é necessário executar em uma TV física; o código não presume que o embed passou nesse teste.

## Build de diagnóstico

Compile e instale a variante debug. Ela ativa a inspeção remota da WebView; a build release não ativa esse recurso.

```powershell
.\gradlew.bat assembleDebug
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

Com depuração USB/rede habilitada, conecte a TV ao computador. No Chrome do computador, abra `chrome://inspect/#devices` e selecione **inspect** na WebView da JOJO TV.

## Diagnóstico pelo controle

- Abra um vídeo público conhecido do OK.ru e aperte VERMELHO. A mensagem lista os vídeos visíveis encontrados, duração, posição, dimensões do elemento e da mídia, estado, iframes e shadow roots abertos.
- Para testar o controle do app, o modo inicial usa JavaScript no melhor candidato visível.
- Aperte VERDE para alternar entre quatro modos: controle JS, OK como toque no player, User-Agent móvel e passagem de setas/OK à WebView. Os modos que mudam User-Agent recarregam o vídeo.
- Anote qual modo inicia o vídeo e se a barra de estado acompanha a pausa/retomada real.

## Mouse do controle remoto · OK.ru e Bilibili

O botão **AZUL** liga ou desliga o mouse virtual grande nos dois provedores. O cursor deve aparecer sobre o vídeo e continuar visível mesmo quando o site abre um pop-out/tela cheia.

- **↑ / ↓ / ← / →** movem o ponteiro.
- **OK** envia um clique no ponto indicado pelo ponteiro.
- **AZUL** liga/desliga o mouse.
- **VOLTAR** fecha primeiro a tela cheia/pop-out do player; se não houver tela cheia, desliga o mouse ou sai do vídeo.
- Se o OK.ru exigir uma interação para iniciar, o app também ativa o mouse automaticamente após tentar o autoplay.

### OK.ru: trocar qualidade ou fechar avisos

O cursor virtual agora é compacto: o desenho ocupa aproximadamente **24 × 28 dp** dentro de uma área de toque de **32 × 38 dp**. O tamanho é regulado pela constante `OKRU_CURSOR_SCALE` em `PlayerScreen.kt` (padrão `0.40f`); para aumentar ou diminuir, ajuste essa escala. A posição de clique continua ancorada na ponta da seta, não no centro da caixa.

O menu pode ter **dois níveis**, não uma lista única:

1. **Predefinições:** `Auto` (às vezes aparece como `Auto · 480p`, mostrando a resolução escolhida naquele momento), `Data saving`, `High quality` e `Other`.
2. **Outras qualidades:** ao selecionar `Other` com **OK**, o player abre a lista de resoluções que aquele vídeo realmente oferece. A navegação passa a percorrer essa segunda lista, sem misturar novamente as predefinições do primeiro nível.

No menu de predefinições, **↑ / ↓** percorrem Auto, Data saving, High quality e Other. Pressione **OK** em Other; depois use **↑ / ↓** para navegar pelas resoluções e **OK** para escolher uma. O app reconhece alturas numéricas como 144p, 240p, 360p, 480p, 540p, 576p, 720p, 1080p, 1440p e 2160p/4K, além de rótulos que o player pode usar como Mobile, Lowest, Low, SD, HD, Full, Quad e Ultra. A lista não é inventada nem forçada: só são navegáveis as opções que o próprio player renderizar para aquele vídeo. Se houver um item Voltar/Back dentro do submenu, ele também é reconhecido.

Se o app não encontrar itens de qualidade no layout atual, as setas voltam a mover o cursor e OK envia o toque físico para a posição dele. Ao fechar o menu e abrir a engrenagem novamente, o estado retorna ao primeiro nível. A dica continua visível: **“MOUSE OK.RU ATIVO · SETAS ATÉ ⚙ QUALIDADE · OK CLICA · AZUL DESLIGA”**.

A rolagem usa foco do elemento + `scrollIntoView({ block: 'nearest' })` e correção do `scrollTop` dos contêineres roláveis ancestrais. Não depende de arrastar a barra de rolagem do site. O app mantém a barra JOJO de reprodução e os atalhos de busca.

Os nomes numéricos variam conforme a fonte: formatos comuns vão de 144p até 1080p, com 1440p/2160p (4K) em alguns vídeos; a documentação pública do OK também descreve seleção de qualquer qualidade disponível até Ultra HD. Valide em uma TV física porque o DOM e o menu podem mudar entre versões do OK.ru/WebView, e iframes de outra origem não podem ser inspecionados pela página externa.

### Bilibili: fechar o pop-out

Quando o Bilibili abre um vídeo em pop-out/tela cheia, aperte **AZUL**. O ponteiro fica acima dessa camada; use as setas para posicioná-lo sobre o **X** e pressione **OK**. Também é possível usar **VOLTAR** para sair da tela cheia sem encerrar imediatamente a sessão do vídeo. Quando os controles estão visíveis, a engrenagem **⚙** pode ser acionada do mesmo modo.

Os controles e menus continuam pertencendo aos sites. O mouse virtual envia cliques à camada visível; a posição e a disponibilidade dos botões variam conforme o player e precisam ser confirmadas em uma TV física. O teste de compilação do GitHub não substitui esse teste visual.



## Chrome DevTools

Na Console do contexto principal, execute:

```js
({
  url: location.href,
  active: document.activeElement?.tagName,
  frames: [...document.querySelectorAll('iframe')].map((f, i) => ({
    i, src: f.src, rect: f.getBoundingClientRect().toJSON()
  })),
  videos: [...document.querySelectorAll('video')].map((v, i) => ({
    i, duration: v.duration, time: v.currentTime, paused: v.paused,
    readyState: v.readyState, size: [v.videoWidth, v.videoHeight],
    rect: v.getBoundingClientRect().toJSON()
  })),
  openShadowRoots: [...document.querySelectorAll('*')].filter(e => e.shadowRoot).length
})
```

Se houver iframe, selecione também o contexto desse frame no DevTools e rode o mesmo diagnóstico. Para distinguir uma recusa do player de um clique que não chegou nele, selecione o vídeo correto e teste:

```js
Promise.resolve($0.play())
  .then(() => console.log('play resolveu', $0.paused, $0.duration))
  .catch(e => console.error('play rejeitado', e.name, e.message))
```

Não envie URLs completas de mídia ou tokens; o diagnóstico do app omite query strings dos iframes.

### Diagnóstico de players na Conta

Em **CONTA → TESTAR PLAYERS**, a TV abre uma tela de diagnóstico local com uma amostra para cada engine/provedor atualmente suportado:

- Media3: MP4, arquivo genérico, HLS e DASH.
- Embeds: YouTube, OK.ru, Bilibili TV, Dailymotion, VK Video, Youku e Archive.org.

Abra cada amostra, confira imagem e áudio e volte para marcar **FUNCIONOU** ou **FALHOU**. O app também mostra estados automáticos de carregamento, página aberta, player pronto, reprodução, erro HTTP ou falha de carregamento. A página aberta, por si só, não confirma que o vídeo começou a tocar: faça a conferência visual e de áudio.

O campo **TESTAR UM LINK DO SEU ACERVO** permite colar uma URL HTTPS dos provedores listados ou um arquivo direto MP4/M3U8/MPD. O link é usado somente na sessão local de teste e não é cadastrado no Acervo nem enviado ao Oracle. A tela não grava posição de teste em Continuar Assistindo.

As amostras são públicas, mas podem sofrer bloqueio regional, remoção, restrição de incorporação ou indisponibilidade temporária. Um teste que falha em uma amostra não significa automaticamente que todos os vídeos daquele provedor falham.

**YouTube:** o parser aceita `youtube.com`, `youtu.be` e as variantes `youtube-nocookie.com` com e sem `www`, além do host móvel. O teste usa o mesmo embed privacy-enhanced usado na normalização do Acervo. A API oficial do YouTube não oferece mais comandos para forçar/consultar a qualidade do stream; ela ajusta automaticamente conforme a conexão e o dispositivo.

