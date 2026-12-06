# DreamTeam — ajuste visual de cartas e RNG cosmético

## O que mudou

- `/minhascartas` e `/mostrarcartas`: duas linhas por carta (identificação, stats e ID; abaixo Orbs, Stats e Posição), incluindo botões de paginação.
- Legenda exibida só no rodapé: ✅ disponível, ☑️ usada, 🔒 indisponível, 💜 poder Purple Prime despertado. As descrições completas permanecem em `/mostrarcarta`.
- Purple Prime novas: **40% somente fundo, 40% somente borda, 20% ambos**. Sempre que existe fundo cosmético sorteado ele tem **duas cores**; cada borda tem 50% uma cor e 50% duas cores. Degradês com duas cores distintas, inclusive tons de raridades. Nenhuma Purple Prime antiga é alterada automaticamente.
- Prime comum recém-obtida: **6% de chance de fundo alternativo**. Dentro dessa chance, **65% de uma cor, 35% de duas cores**. Fundo sólido não utiliza cores reservadas às raridades. O sorteio raríssimo de Prime Especial preexistente continua preservado, sem sobrescrita de cosméticos.
- `/mostrarcarta` preserva a seção detalhada de uso das Orbs e dos comandos de alteração de carta.

## Como instalar

Substituir apenas os arquivos deste patch nas mesmas pastas do bot e reiniciar no Render. **Não há migração de banco obrigatória nem redeploy de slash commands.**

## KNK #965 — correção opcional

Se a KNK #965 **já tem um fundo de uma cor salvo**, a mudança de RNG **não converte automaticamente** seu fundo antigo. Para transformar **somente ela** em degradê, executar opcionalmente `supabase/optional/knk_965_fundo_solido_para_duas_cores.sql` no Supabase SQL Editor. Ele preserva a primeira cor e não altera cartas de outros IDs, nem uma KNK que já possua duas cores.

## Testes locais

- `npm test` (suíte completa)
- `node scripts/test-prime-visual-compact.js`: 120.000 sorteios Prime comum, 30.000 sorteios Purple Prime, cores, persistência e listas.
- `node scripts/test-card-display-clean.js`: verificação de IDs, estados, limites de 1.024 caracteres do Discord e não fragmentação entre as duas linhas da carta.

Testes de integração no Discord e banco real ainda precisam ocorrer após deploy.
