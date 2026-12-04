# Prompt — revisar e ampliar a aba Conta do JOJO TV

Atue como arquiteto Android TV, UX designer para controle remoto e engenheiro de integração backend. Analise o projeto JOJO TV Android anexado, especialmente `JojoTvApp.kt`, `LibraryRepository.kt`, `NetworkApi.kt`, `TokenVault.kt`, `PairingRepository.kt` e `docs/BACKEND_TV_API_CONTRACT.md`.

## Contexto confirmado

- O aplicativo é Android TV / Google TV, feito em Kotlin + Jetpack Compose for TV, navegação por controle remoto e interface em português.
- A conta é vinculada por QR Code usando um token exclusivo do aparelho, guardado com AES/GCM no Android Keystore. O APK não recebe nem guarda o código pessoal de login do membro.
- O backend JOJOVendas previsto no contrato oferece pareamento, consulta de acessos, checkout, autorização de playback e revogação do dispositivo em rotas `/api/tv/*`. A implantação em produção deve ser verificada; documentação de uma rota não prova que ela esteja ativa.
- O endpoint de acessos retorna autorizações/PPVs, mas o contrato atual não expõe nome, e-mail, avatar ou dados completos de perfil do membro. Não invente um endpoint nem mostre dados que o servidor não fornece.
- Preferências identificadas como “Preferências da TV” devem permanecer locais neste aparelho e não sincronizar com a conta.
- O usuário quer compras confirmadas bem visíveis, data/hora do evento, contagem regressiva, opção de ver o card de lutas e opção de ir direto ao player quando o acesso estiver ativo.

## Tarefa

1. Faça uma auditoria do que a aba **Conta** já oferece e do que realmente pode ser acrescentado com os endpoints e modelos existentes.
2. Proponha uma organização simples e visual para a tela: estado da conta, aparelho vinculado, compras/PPVs ativos, atualizar acessos, histórico somente se houver endpoint confiável, gerenciamento de dispositivos somente se houver endpoint confiável, suporte/ajuda, privacidade e desvincular esta TV.
3. Separe cada sugestão em: **já suportado**, **precisa de novo endpoint/campo no backend**, ou **não recomendado por segurança/UX**.
4. Faça uma lista precisa dos dados que precisam ser solicitados ao operador/desenvolvedor para concluir cada item. Não peça senhas, tokens, `.env`, códigos privados ou credenciais no chat.
5. Para qualquer alteração necessária no backend, descreva o contrato de request/response, validações de autorização e erros esperados. Nunca permita que o APK decida se uma compra foi paga ou se um membro tem acesso.
6. Avalie também acessibilidade de TV: foco D-pad, textos curtos, confirmação antes de desvincular, mensagens para falha de rede e navegação pelo botão Voltar.
7. Ao final, entregue uma proposta priorizada (essencial, útil, opcional), mas não modifique o código até identificar claramente quais dados e endpoints faltam.

## Perguntas que preciso que você responda

- Quais informações da conta podem ser exibidas com segurança hoje?
- Que dados do perfil valeria a pena expor por um endpoint mínimo e protegido?
- Deve existir histórico de compras, status de pagamentos pendentes, comprovantes ou apenas compras ativas? Quais desses dados já existem no backend?
- Como mostrar e atualizar os aparelhos vinculados sem permitir que um usuário revogue o dispositivo de outra pessoa?
- Quais ações devem ficar na aba Conta e quais devem ficar em Preferências da TV?
- Que informações de suporte são úteis sem expor dados privados?
- Quais campos faltam para a tela de compras mostrar pôster, data, horário local, fuso horário, card de lutas e disponibilidade do player?
- Quais testes em Android TV são necessários antes de declarar a aba pronta?

Baseie a resposta no código e nos documentos anexados. Marque explicitamente qualquer lacuna. Não presuma que o backend foi implantado só porque existe um contrato ou patch preparado.
