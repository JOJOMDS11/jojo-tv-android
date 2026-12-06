/**
 * Converte códigos Unicode e hex colors em emojis/texto legível
 */
function convertAvatar(avatar) {
    if (!avatar) return '⚽';
    
    // Se for hex color (#RRGGBB), retorna círculo colorido
    if (avatar.match(/^#[0-9A-Fa-f]{6}$/)) {
        return `🎨 ${avatar}`;
    }
    
    // Se for código Unicode (\u{...}), converte para emoji
    if (avatar.includes('\\u{')) {
        try {
            return avatar.replace(/\\u\{([0-9A-Fa-f]+)\}/g, (match, code) => {
                return String.fromCodePoint(parseInt(code, 16));
            });
        } catch (e) {
            return avatar;
        }
    }
    
    // Se for código Unicode \uXXXX
    if (avatar.includes('\\u')) {
        try {
            return JSON.parse(`"${avatar}"`);
        } catch (e) {
            return avatar;
        }
    }
    
    // Já é emoji ou texto normal
    return avatar;
}

/**
 * Converte emoji/código para string salvável no banco
 */
function encodeAvatar(avatar) {
    if (!avatar) return '⚽';
    
    // Se já é hex color, mantém
    if (avatar.match(/^#[0-9A-Fa-f]{6}$/)) {
        return avatar;
    }
    
    // Emoji ou texto: salva como está
    return avatar;
}

module.exports = {
    convertAvatar,
    encodeAvatar
};
