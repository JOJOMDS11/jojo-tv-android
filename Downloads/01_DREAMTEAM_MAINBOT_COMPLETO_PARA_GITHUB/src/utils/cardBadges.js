'use strict';

// Dois comandos compartilham um único uso; poder Purple Prime trava posição.
// O detalhamento de /mostrarcarta continua por extenso.
function cardUsageDetails(card) {
  if (!card) return '';
  const spent = Boolean(card.stats_rerolled);
  const abilityEquipped = Boolean(String(card.habilidade_equipada || '').trim());
  const stats = spent ? 'indisponível (uso consumido)' : 'disponível';
  let position = 'disponível';
  if (spent || card.position_changed === true) position = 'indisponível (uso consumido)';
  else if (card.purple_power) position = 'indisponível (poder despertado)';
  else if (abilityEquipped) position = 'indisponível (habilidade equipada)';
  return `🎲 **Rolar stats:** ${stats}\n🔄 **Trocar posição:** ${position}`;
}

// Listas compactas: ✅ = já usado, ◯ = disponível, 🔒 = bloqueado.
// Nomes curtos aprovados: Refinho, Wock, Purple; Stats e Posicao.
// /orb mantém o histórico completo de cada Orb.
function cardUsageBadges(card) {
  if (!card) return '';
  const rarity = String(card.rarity || '').trim().toLowerCase();
  const purple = rarity === 'prime purple' || rarity === 'purple prime';
  const prime = rarity === 'prime';
  const canRefine = ['bagre', 'médio', 'medio', 'goat', 'prime'].includes(rarity);
  const orbMark = (used, eligible) => used ? '✅' : eligible ? '◯' : '🔒';

  const refino = orbMark(Boolean(card.orb_chance_used), canRefine);
  const wock = orbMark(Boolean(card.orb_corruption_used), prime);
  const purpleOrbe = orbMark(Boolean(card.orb_exalted_used || card.purple_power), purple);

  // Trocar posição também consome stats_rerolled: mostrar qual ajuste
  // foi usado e qual ficou bloqueado, sem exibir os dois como utilizados.
  const changedPosition = card.position_changed === true;
  const spent = Boolean(card.stats_rerolled);
  const abilityEquipped = Boolean(String(card.habilidade_equipada || '').trim());
  const stats = changedPosition ? '🔒' : spent ? '✅' : '◯';
  const position = changedPosition ? '✅'
    : (spent || card.purple_power || abilityEquipped) ? '🔒' : '◯';

  return `\n   Orbs: Refinho ${refino} Wock ${wock} Purple ${purpleOrbe}\n   Ajustes: Stats${stats} Posicao${position}`;
}

const LIST_LEGEND = '✅ usado · ◯ disponível · 🔒 bloqueado';
module.exports = { cardUsageBadges, cardUsageDetails, LIST_LEGEND };
