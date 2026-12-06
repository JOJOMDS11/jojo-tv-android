// Conversão de códigos de emoji para emojis reais
const avatarMap = {
    // Emojis de pessoa/cara
    '1F600': '😀',
    '1F426': '🐦',
    '1F40B': '🐋',
    '1F601': '😁',
    '1F602': '😂',
    '1F633': '😳',
    '1F603': '😃',
    '1F604': '😄',
    '1F605': '😅',
    '1F606': '😆',
    '1F607': '😇',
    '1F608': '😈',
    '1F609': '😉',
    '1F60A': '😊',
    '1F60B': '😋',
    '1F60C': '😌',
    '1F60D': '😍',
    '1F60E': '😎',
    '1F60F': '😏',
    '1F610': '😐',
    '1F611': '😑',
    '1F612': '😒',
    '1F613': '😓',
    '1F614': '😔',
    '1F615': '😕',
    '1F616': '😖',
    '1F617': '😗',
    '1F618': '😘',
    '1F619': '😙',
    '1F61A': '😚',
    '1F61B': '😛',
    '1F61C': '😜',
    '1F61D': '😝',
    '1F61E': '😞',
    '1F61F': '😟',
    '1F620': '😠',
    '1F621': '😡',
    '1F622': '😢',
    '1F623': '😣',
    '1F624': '😤',
    '1F625': '😥',
    '1F626': '😦',
    '1F627': '😧',
    '1F628': '😨',
    '1F629': '😩',
    '1F62A': '😪',
    '1F62B': '😫',
    '1F62C': '😬',
    '1F62D': '😭',
    '1F62E': '😮',
    '1F62F': '😯',
    '1F630': '😰',
    '1F631': '😱',
    '1F632': '😲',
    '1F633': '😳',
    '1F634': '😴',
    '1F635': '😵',
    '1F636': '😶',
    '1F637': '😷',

    // Gatos
    '1F638': '😸',
    '1F639': '😹',
    '1F63A': '😺',
    '1F63B': '😻',
    '1F63C': '😼',
    '1F63D': '😽',
    '1F63E': '😾',
    '1F63F': '😿',
    '1F640': '🙀',

    // Futebol e esportes
    '26BD': '⚽',
    '1F3C6': '🏆',
    '1F945': '🥅',
    '1F451': '👑',
    '2B50': '⭐',
    '1F525': '🔥',
    '1F4A5': '💥',
    '26A1': '⚡',
    '1F4AF': '💯',

    // Botões especiais (INCLUINDO O 🅿️)
    '1F17F': '🅿️',
    '1F170': '🅰️',
    '1F171': '🅱️',
    '1F17E': '🅾️',
    '1F18E': '🆎',

    // Animais
    '1F981': '🦁',
    '1F42F': '🐯',
    '1F43A': '🐺',
    '1F98A': '🦊',
    '1F436': '🐶',
    '1F431': '🐱',
    '1F98C': '🦌',
    '1F985': '🦅',
    '1F54A': '🕊️',

    // Objetos
    '1F4B0': '💰',
    '1F48E': '💎',
    '1F3C5': '🏅',
    '1F396': '🎖️',
    '1F3C0': '🏀',
    '1F3C8': '🏈',
    '1F3BE': '🎾',
    '1F3D0': '🏐',
    '1F3D1': '🏑',
    '1F3D2': '🏒',
    '1F3D3': '🏓',
    '1F3CF': '🏏',
    '1F3F8': '🏸',
    '1F94A': '🥊',
    '1F94B': '🥋',

    // Símbolos
    '1F680': '🚀',
    '1F389': '🎉',
    '1F388': '🎈',
    '1F387': '🎇',
    '1F386': '🎆',
    '1F31F': '🌟',
    '2728': '✨',
    '1F4AB': '💫',
    '1F4A8': '💨',
    '1F4A6': '💦',
    '1F4A7': '💧',
    '1F90F': '🤏',

    // Padrão
    'DEFAULT': '⚽'
};

// Variation Selectors corrigidos
const variationSelectorMap = {
    '1F17FFE0F': '🅿️',
    '1F170FE0F': '🅰️',
    '1F171FE0F': '🅱️',
    '1F17EFE0F': '🅾️',
    '1F396FE0F': '🎖️',
    '1F54AFE0F': '🕊️',
};

/**
 * Converte código de emoji para emoji real
 */
function convertAvatarCode(avatarCode) {
    if (!avatarCode) return avatarMap.DEFAULT;

    const raw = String(avatarCode).trim();
    if (!raw) return avatarMap.DEFAULT;

    if (/[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F170}-\u{1F251}\u20E3]/u.test(raw)) {
        return raw;
    }

    let code = raw.toUpperCase().replace(/^(U\+|0X)/i, '').replace(/\s+/g, '');

    if (variationSelectorMap[code]) return variationSelectorMap[code];

    let clean = code.replace(/^0+/, '');

    if (clean.endsWith('FE0F') || clean.endsWith('FE0E')) {
        if (variationSelectorMap[clean]) return variationSelectorMap[clean];
        clean = clean.slice(0, -4);
    }

    if (avatarMap[clean]) return avatarMap[clean];

    if (/^[0-9A-F]{4,6}$/.test(clean)) {
        const cp = parseInt(clean, 16);
        if (cp <= 0x10FFFF) {
            try { return String.fromCodePoint(cp); } catch (e) {}
        }
    }

    return Array.from(raw)[0].toUpperCase();
}

module.exports = {
    convertAvatarCode,
    avatarMap,
    variationSelectorMap
};
