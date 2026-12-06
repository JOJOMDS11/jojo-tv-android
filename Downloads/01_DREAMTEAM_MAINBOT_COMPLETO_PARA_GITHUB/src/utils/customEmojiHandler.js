/**
 * Utilitário para converter e formatar emojis personalizados do Discord
 * 
 * PROBLEMA: Emojis personalizados aparecem como código (ex: "jojo", "100", ":VL:") em embeds
 * SOLUÇÃO: Converter para formato correto <:nome:ID> ou usar URL da imagem
 */

/**
 * Mapa de emojis personalizados do servidor
 * ATENÇÃO: Você precisa adicionar os IDs dos seus emojis personalizados aqui!
 * 
 * Para encontrar o ID de um emoji:
 * 1. No Discord, digite \:nome_do_emoji:
 * 2. Envie a mensagem
 * 3. Copie o resultado (formato <:nome:ID> ou <a:nome:ID>)
 */
const CUSTOM_EMOJIS = {
    // POSIÇÕES
    'VL': { name: 'VL', id: 'COLE_O_ID_AQUI', animated: false },
    'LA': { name: 'LA', id: 'COLE_O_ID_AQUI', animated: false },
    'ZG': { name: 'ZG', id: 'COLE_O_ID_AQUI', animated: false },
    'MC': { name: 'MC', id: 'COLE_O_ID_AQUI', animated: false },
    'ATA': { name: 'ATA', id: 'COLE_O_ID_AQUI', animated: false },
    
    // JOGADORES ESPECIAIS
    'jojo': { name: 'jojo', id: 'COLE_O_ID_AQUI', animated: false },
    'bentivi': { name: 'bentivi', id: 'COLE_O_ID_AQUI', animated: false },
    
    // NÚMEROS/LETRAS
    'P': { name: 'P', id: 'COLE_O_ID_AQUI', animated: false },
    'GK': { name: 'GK', id: 'COLE_O_ID_AQUI', animated: false },
    
    // RARIDADES (se usar emojis personalizados para raridades)
    'prime': { name: 'prime', id: 'COLE_O_ID_AQUI', animated: false },
    'goat': { name: 'goat', id: 'COLE_O_ID_AQUI', animated: false },
    'bagre': { name: 'bagre', id: 'COLE_O_ID_AQUI', animated: false }
};

/**
 * Detecta se o valor é um código que representa um emoji personalizado
 * @param {string} value - Valor a verificar (ex: "jojo", "VL", "P")
 * @returns {boolean} - true se parece ser um emoji personalizado
 */
function isCustomEmojiCode(value) {
    if (!value || typeof value !== 'string') return false;
    
    // Já está em formato Discord correto
    if (value.match(/^<a?:\w+:\d+>$/)) return false;
    
    // É um código curto que pode ser emoji personalizado
    const cleanValue = value.replace(/:/g, '').trim();
    return CUSTOM_EMOJIS.hasOwnProperty(cleanValue);
}

/**
 * Converte código de emoji personalizado para formato Discord
 * @param {string} code - Código do emoji (ex: "jojo", "VL", ":P:")
 * @returns {string} - Formato Discord <:nome:ID> ou código original se não encontrar
 * 
 * EXEMPLOS:
 * - "jojo" → "<:jojo:1234567890>"
 * - "VL" → "<:VL:9876543210>"
 * - ":P:" → "<:P:1111111111>"
 */
function convertToDiscordFormat(code) {
    if (!code) return '';
    
    // Já está formatado corretamente
    if (code.match(/^<a?:\w+:\d+>$/)) return code;
    
    // Limpar possíveis : ao redor
    const cleanCode = code.replace(/:/g, '').trim();
    
    // Verificar se existe no mapa
    if (CUSTOM_EMOJIS[cleanCode]) {
        const emoji = CUSTOM_EMOJIS[cleanCode];
        const prefix = emoji.animated ? 'a' : '';
        return `<${prefix}:${emoji.name}:${emoji.id}>`;
    }
    
    // Não encontrou, retornar original
    return code;
}

/**
 * Converte emoji personalizado para URL da imagem
 * Útil para usar em .setThumbnail() ou .setImage()
 * 
 * @param {string} code - Código ou formato Discord do emoji
 * @returns {string|null} - URL da imagem ou null se não for emoji personalizado
 * 
 * EXEMPLOS:
 * - "jojo" → "https://cdn.discordapp.com/emojis/1234567890.png"
 * - "<:VL:9876543210>" → "https://cdn.discordapp.com/emojis/9876543210.png"
 * - "<a:fire:1111111111>" → "https://cdn.discordapp.com/emojis/1111111111.gif"
 */
function convertToImageURL(code) {
    if (!code) return null;
    
    let emojiId = null;
    let isAnimated = false;
    
    // Se já está em formato Discord, extrair ID
    const discordMatch = code.match(/^<(a)?:\w+:(\d+)>$/);
    if (discordMatch) {
        isAnimated = !!discordMatch[1];
        emojiId = discordMatch[2];
    } else {
        // Tentar encontrar no mapa
        const cleanCode = code.replace(/:/g, '').trim();
        if (CUSTOM_EMOJIS[cleanCode]) {
            const emoji = CUSTOM_EMOJIS[cleanCode];
            emojiId = emoji.id;
            isAnimated = emoji.animated;
        }
    }
    
    if (!emojiId || emojiId === 'COLE_O_ID_AQUI') return null;
    
    const extension = isAnimated ? 'gif' : 'png';
    return `https://cdn.discordapp.com/emojis/${emojiId}.${extension}`;
}

/**
 * Processa avatar para uso em embeds
 * Tenta detectar se é emoji personalizado e converte adequadamente
 * 
 * @param {string} avatar - Avatar do jogador (pode ser código hex, emoji, ou nome)
 * @param {boolean} returnAsURL - Se true, retorna URL para thumbnail/image. Se false, retorna formato texto
 * @returns {string} - Avatar processado
 * 
 * EXEMPLOS (returnAsURL=false):
 * - "jojo" → "<:jojo:1234567890>"
 * - "1F17F" → "🅿️"
 * - "⚽" → "⚽"
 * 
 * EXEMPLOS (returnAsURL=true):
 * - "jojo" → "https://cdn.discordapp.com/emojis/1234567890.png"
 * - "1F17F" → null (não é emoji personalizado)
 */
function processAvatarForEmbed(avatar, returnAsURL = false) {
    if (!avatar) return returnAsURL ? null : '⚽';
    
    // Se for código de emoji personalizado
    if (isCustomEmojiCode(avatar)) {
        return returnAsURL 
            ? convertToImageURL(avatar)
            : convertToDiscordFormat(avatar);
    }
    
    // Se já está em formato Discord
    if (avatar.match(/^<a?:\w+:\d+>$/)) {
        return returnAsURL 
            ? convertToImageURL(avatar)
            : avatar;
    }
    
    // É emoji Unicode normal ou texto
    // Usar avatarConverter.js para processar
    if (returnAsURL) {
        return null; // Emojis Unicode não têm URL
    }
    
    // Importar avatarConverter para emojis normais
    try {
        const { convertAvatarCode } = require('./avatarConverter');
        return convertAvatarCode(avatar);
    } catch (err) {
        return avatar;
    }
}

/**
 * Busca emoji do servidor automaticamente (útil para bots)
 * @param {Client} client - Cliente do Discord.js
 * @param {string} emojiName - Nome do emoji
 * @returns {string|null} - Formato Discord ou null
 */
function getEmojiFromGuild(client, emojiName) {
    if (!client || !emojiName) return null;
    
    try {
        const emoji = client.emojis.cache.find(e => e.name === emojiName);
        if (emoji) {
            return emoji.toString(); // Retorna formato <:nome:ID>
        }
    } catch (err) {
        console.warn(`Erro ao buscar emoji ${emojiName}:`, err.message);
    }
    
    return null;
}

/**
 * Atualiza o mapa de emojis automaticamente baseado no servidor
 * Execute isso uma vez quando o bot iniciar!
 * 
 * @param {Client} client - Cliente do Discord.js
 * @returns {Object} - Mapa atualizado de emojis
 */
function autoPopulateEmojis(client) {
    if (!client || !client.emojis) return CUSTOM_EMOJIS;
    
    console.log('🎨 Auto-populando emojis personalizados...');
    
    const updated = {};
    
    client.emojis.cache.forEach(emoji => {
        updated[emoji.name] = {
            name: emoji.name,
            id: emoji.id,
            animated: emoji.animated || false
        };
    });
    
    console.log(`✅ ${Object.keys(updated).length} emojis personalizados carregados!`);
    
    return updated;
}

module.exports = {
    CUSTOM_EMOJIS,
    isCustomEmojiCode,
    convertToDiscordFormat,
    convertToImageURL,
    processAvatarForEmbed,
    getEmojiFromGuild,
    autoPopulateEmojis
};
