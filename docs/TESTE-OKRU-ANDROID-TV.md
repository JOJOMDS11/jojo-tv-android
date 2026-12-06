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

## Uso do autoplay e da qualidade

Ao abrir o vídeo, o app tenta iniciar a reprodução automaticamente. Se o embed não iniciar, o app ativa automaticamente o modo de navegação, sem mostrar cursor. Use as setas do controle para percorrer os controles do OK.ru e pressione **OK** para selecionar **Play**.

Para mudar a qualidade, aperte **AZUL** para entrar no modo de navegação (ou sair dele). Use **↑ / ↓ / ← / →** para chegar à engrenagem, pressione **OK** para abrir as configurações e navegue até a qualidade desejada. **VOLTAR** fecha o modo de navegação sem fechar o vídeo; **AZUL** também sai. Fora desse modo, **← / →** continuam fazendo busca de 10 segundos e **OK** pausa/continua.

Nesse modo, o app entrega os eventos originais do controle diretamente à WebView do OK.ru, em vez de desenhar cursor ou simular toques. O foco e as opções disponíveis dependem de como o próprio player expõe seus controles; um elemento que o OK.ru não torne focável pode não responder ao D-pad. Por isso, a navegação e a troca de qualidade ainda precisam ser confirmadas em uma TV física.

## Controles do Bilibili na Android TV

No player hospedado em `bilibili.tv`, a tecla **AZUL** alterna o modo de navegação por foco. Ele não desenha nem movimenta cursor virtual.

- Ao entrar, o app tenta revelar os controles e focar a barra de progresso.
- **↑ / ↓** percorrem os controles focáveis, como TAB e SHIFT+TAB.
- **← / →** buscam 10 segundos por toque; com um controle de progresso focado, ajustam a posição do vídeo. Segurar acelera o salto.
- **OK** ativa o controle focado; fora de um controle, pausa/continua.
- **CH+ / CH−** saltam cinco minutos.
- **AZUL** sai do modo de navegação; **VOLTAR** também fecha esse modo antes de sair do player.

Se o player não expuser controles acessíveis ao documento principal, o app tenta enviar TAB/SHIFT+TAB diretamente à WebView. A busca de tempo usa o elemento HTML5 `video` quando ele está acessível; um iframe de outra origem pode impedir o acesso programático aos controles internos.

Teste em uma TV física: abra um vídeo do Bilibili, confira se a barra de progresso recebe o foco ao apertar AZUL, navegue até qualidade/configurações com ↑/↓, confirme com OK e teste a posição do vídeo com ←/→. O build de CI confirma compilação, mas não substitui esse teste visual no player real.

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

