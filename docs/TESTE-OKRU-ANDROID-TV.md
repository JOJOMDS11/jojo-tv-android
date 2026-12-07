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

O cursor virtual agora é compacto: o desenho ocupa aproximadamente **26 × 29 dp** dentro de uma área de toque de **32 × 38 dp**. O tamanho é regulado pela constante `OKRU_CURSOR_SCALE` em `PlayerScreen.kt` (padrão `0.42f`); para aumentar ou diminuir, ajuste essa escala. A posição de clique continua ancorada na ponta da seta, não no centro da caixa.

Para mudar a qualidade, aperte **AZUL**, leve a ponta do cursor até a engrenagem **⚙** e pressione **OK**. Com o menu aberto, **↑ / ↓** percorrem as opções encontradas (por exemplo, Auto, Data saving · 360p e outras resoluções) e o item selecionado é trazido automaticamente para a área visível do menu. **OK** ativa a opção selecionada. Se o app não reconhecer a lista de qualidade naquele layout do site, as setas voltam a mover o cursor e OK envia o toque físico para a posição dele. A dica continua visível: **“MOUSE OK.RU ATIVO · SETAS ATÉ ⚙ QUALIDADE · OK CLICA · AZUL DESLIGA”**.

O ajuste de rolagem usa foco do elemento + `scrollIntoView({ block: 'nearest' })` e correção do `scrollTop` dos contêineres roláveis ancestrais. Não depende de arrastar a barra de rolagem do site. O app mantém a barra JOJO de reprodução e os atalhos de busca.

Valide em uma TV física: menus e seletores podem mudar de estrutura entre versões do OK.ru/WebView, e a WebView só consegue inspecionar o documento e os iframes de mesma origem.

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

