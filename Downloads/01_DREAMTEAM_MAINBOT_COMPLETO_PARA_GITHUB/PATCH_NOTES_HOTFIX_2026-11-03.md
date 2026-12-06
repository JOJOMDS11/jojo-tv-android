# JOJOSTEAMLEGENDS — HOTFIX • 03/11/2026

Somente correções e ajustes aprovados. Este arquivo não é anúncio de novas temporadas, drops ou poderes.

## 🔮 Mercador e Torre
- Corrigido o erro **“Oferta inválida para este mercador”** ao selecionar opções `merchant:*`.
- Preços: Preparação Ofensiva, Blindagem e Sorte Grande **500 PC**; Investimento **350 PC**; Recuperação **1.200 PC**; Leitura do Adversário **800 PC**. Preços das Orbs preservados (**10.000 / 25.000 / 50.000 PC**).
- Investimento: **20% a mais de PC por até 5 vitórias comuns**, limitado a **700 PC extras**; chefes não consomem as cargas.
- Mercador: **5 fragmentos por 5.000 PC**, quando essa oferta for sorteada. Um evento permite escolher só uma oferta.
- O menu **Rerrolar evento** só aparece com Bússola do Explorador equipada, utilizável e não desgastada. O sistema recusa tentativas sem esses requisitos.

## 🧪 Orbs
- Débito de Orb transacional: exige atualização de exatamente uma unidade de inventário; lê o saldo remanescente na mesma transação. O resultado privado de confirmação mostra o saldo final (ex.: **10 → 9**).
- Após o uso, **resultado público** no canal, com imagem e atributos atuais, inclusive quando nada muda. Confirmação antes de gastar continua privada.
- Opções do `/orb usar` com texto menor.
- Refino para raridade **Purple Prime**: estatísticas recebem um incremento moderado, por posição, sem reduzir atributos anteriores. O mínimo de **95 OVR** permanece.
- Probabilidades das três Orbs, drops e restrições de uso permanecem inalterados.

## 🎨 Purple Prime e cartas
- Cartas **Purple Prime** novas, de pacotes, Torre ou evolução por Orb, passam a ganhar aparência especial salva: **40% só fundo, 40% só borda, 20% ambos**. Cada elemento tem **50% uma cor / 50% duas cores**.
- Fundo sólido de uma cor evita as cores reservadas às raridades; cores de borda e fundos com gradiente não têm restrição de paleta.
- Removida a borda roxa falsa de aparência padrão, que confundia cosméticos salvos com cosméticos inexistentes. Imagens com estatísticas também renderizam a borda personalizada.
- **Não há atualização em massa de Purple Prime antigas.** Incluído reparo manual apenas para **KNK #965**, que verifica nome, raridade e ausência de cosméticos antes de agir.
- Listas e leilões exibem o estado das três Orbs, reroll e histórico de troca de posição; histórico antigo desconhecido fica indicado como `❔`, sem inventar dados.
- Raridades padronizadas: **⭐ Prime** e **💎 Purple Prime**.
- Corrigidas listagens extensas e a função de emoji ausente no `/vercartas`.

## 🔄 Atributos e valores de venda
- Troca de posição mantém o OVR e o direito único compartilhado com reroll, mas agora usa RNG proporcional ao OVR e registra `position_changed` para futuras alterações.
- O valor de venda considera os quatro atributos efetivos de **GK, VL ou PV**, mais OVR, com faixas aprovadas: **Bagre 30–50**, **Médio 55–150**, **GOAT 100–220**, **Prime 160–350** e **Purple Prime 250–500 PC**.

## 🎁 Login, missões e conquistas
- Login diário: imagens e informações para todas as cartas recebidas, inclusive pacotes de três.
- Missão concluída: aviso por **DM** com botão para resgatar recompensa e ativar outra missão. Sem ativação automática; botão expirado/DM fechada: usar `/missao`.
- Resgate e nova missão protegidos por transação, evitando pagamento duplicado.
- Conquista desbloqueada: aviso privado por DM em verificações assíncronas. Interações do comando de conquistas continuam privadas; Discord não suporta envio proativo de mensagens ephemeral.

## 🧪 Verificação
- `npm test`: bateria completa passou no ambiente de teste local (regressões da Torre, Ascensão, patrocínios, Orbs, leilão de Orbs e hotfix).
- Regressão de inventário simulou **Purple Orbe 10 → 9**, com bloqueio de segunda tentativa.
- Testes adicionais cobrem o sorteio de cosméticos, a conversão por raridade/posição e o resgate de missão sem duplicação.
- Teste integrado em Discord/Render/Supabase **não foi executado**, pois não há acesso às credenciais do servidor ao empacotar.

> Execute a migração `supabase/migrations/20261103_hotfix_cards_and_purpleprime.sql` antes de ligar o código novo. As instruções estão em `HOTFIX_INSTALACAO_2026-11-03.md`.
