'use strict';
// 64 = flag Ephemeral do Discord. Mantido sem dependência de discord.js para testes.
// Responde erros de componentes sem gerar outra exceção caso a interação expire.
async function safeComponentError(interaction, message) {
    try {
        const payload = { content: message, flags: 64 };
        if (interaction.replied || interaction.deferred) {
            await interaction.followUp(payload);
        } else {
            await interaction.reply(payload);
        }
    } catch (error) {
        // 10062 = interação desconhecida/expirada; 40060 = já reconhecida.
        // Não transforme uma falha de resposta do Discord em rejeição não tratada.
        if (![10062, 40060, 10015].includes(Number(error?.code))) {
            console.warn('[component] Não foi possível responder ao jogador:', error?.message || error);
        }
    }
}

module.exports = { safeComponentError };
