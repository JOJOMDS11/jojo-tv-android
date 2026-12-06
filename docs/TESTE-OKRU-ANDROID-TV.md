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

Ao abrir o vídeo, o app tenta iniciar a reprodução automaticamente. Se o embed não iniciar após as tentativas, o cursor virtual aparece sozinho sobre o player; use as setas até **Play** e pressione **OK**. A mensagem na tela também explica esse fallback.

Quando o autoplay funcionar, o cursor não aparece e a tela continua limpa. Para abrir o cursor manualmente, aperte **AZUL**; mova até o ícone de engrenagem do player OK.ru e pressione **OK** para abrir as opções de qualidade. A lista é fornecida pelo próprio OK.ru e pode variar por vídeo; o app não tem uma API confirmada para escolher a qualidade diretamente.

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

