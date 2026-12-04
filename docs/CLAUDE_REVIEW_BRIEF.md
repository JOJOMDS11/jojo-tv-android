# Brief para revisão externa (Claude)

Revise o starter JOJO TV como um aplicativo nativo Android TV / Google TV distribuído por APK.

Contexto do produto:
- Pareamento da TV pelo celular via QR Code temporário.
- Biblioteca existente: JOJO Library (GitHub Pages / Cloudflare Workers).
- Loja existente: JOJOVendas (`https://jojovendas.vercel.app`).
- Reprodução protegida: JOJO WATCH, com verificação server-side de entitlement.

Tarefas de revisão:
1. Auditar foco D-pad, navegação remota, tamanhos, legibilidade a 3 metros e orientação paisagem.
2. Revisar o uso de Compose for TV, Media3 e WebView em TV.
3. Auditar o armazenamento AES/GCM no Android Keystore e o ciclo de vida do token de dispositivo.
4. Verificar tratamento de QR, expiração, poll, revogação e erros de rede.
5. Comparar o app com `docs/BACKEND_TV_API_CONTRACT.md` e sugerir mudanças sem enfraquecer o entitlement do JOJO WATCH.
6. Identificar erros de compilação ou incompatibilidades reais de dependências.

Restrições obrigatórias:
- Não criar bypass administrativo ou de compra.
- Link/QR nunca é autorização por si só.
- Nunca colocar token `jm1_`, service key, credencial do Oracle ou segredo no APK, log, Git ou URL.
- O backend deve resolver o membro e verificar entitlement em cada evento protegido.
- Não substituir os endpoints existentes de PPV/Watch sem plano de migração.

Não alegue que o backend está implementado: as rotas `/api/tv/*` deste pacote são apenas contratos propostos.
