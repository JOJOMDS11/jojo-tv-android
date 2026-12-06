const RARITY_THRESHOLDS = {
    BAGRE: { min: 22, max: 75 },
    MEDIO: { min: 74, max: 83 },
    GOAT: { min: 82, max: 91 },
    PRIME: { min: 90, max: 99 },
    PRIME_PURPLE: { min: 90, max: 99 } // Stats 90+ garantidos (versão shiny)
};

// Cores das raridades (Prime = Roxo - cor primária do servidor)
const RARITY_COLORS = {
    'Prime Purple': 0x9333EA,  // Roxo mais escuro/vibrante - ultra raro
    Prime: 0x8B5CF6,           // Roxo - cor primária
    GOAT: 0xF59E0B,            // Dourado/Laranja
    Médio: 0x3B82F6,           // Azul
    Bagre: 0x6B7280            // Cinza
};

const getRarity = (overall) => {
    if (overall >= RARITY_THRESHOLDS.PRIME.min) {
        return 'Prime';
    } else if (overall >= RARITY_THRESHOLDS.GOAT.min) {
        return 'GOAT';
    } else if (overall >= RARITY_THRESHOLDS.MEDIO.min) {
        return 'Médio';
    } else {
        return 'Bagre';
    }
};

// Versão especial que pode retornar Prime Purple
const getRandomRarity = (packType = 'free') => {
    const randomValue = Math.random() * 100;
    
    // Prime Purple chances baseadas no tipo de pacote:
    // - 'free': 0.1% (pacote grátis)
    // - 'super_purple': 0.5% (pacote Super Purple pago)
    // - 'supremo': 1.5% (pacote Supremo pago)
    let primePurpleChance = 0.1; // padrão grátis
    
    if (packType === 'supremo') {
        primePurpleChance = 1.5;
    } else if (packType === 'super_purple' || packType === 'paid') {
        primePurpleChance = 0.5;
    }
    
    if (randomValue < primePurpleChance) {
        return 'Prime Purple'; // Ultra raro - stats 90+
    } else if (randomValue < primePurpleChance + 2) {
        return 'Prime';        // 2% chance
    } else if (randomValue < primePurpleChance + 10) {
        return 'GOAT';         // 8% chance
    } else if (randomValue < primePurpleChance + 35) {
        return 'Médio';        // 25% chance
    } else {
        return 'Bagre';        // ~65% chance
    }
};

const normalizeRarity = (value) => {
    if (value && typeof value === 'object') return normalizeRarity(value.rarity);
    if (typeof value !== 'string') return value;
    const text = value.trim();
    if (text.startsWith('{')) {
        try {
            return normalizeRarity(JSON.parse(text));
        } catch (e) {
            return value;
        }
    }
    return text;
};

module.exports = {
    RARITY_THRESHOLDS,
    RARITY_COLORS,
    getRarity,
    getRandomRarity,
    normalizeRarity,
    getRarityEmoji: rarity => ({'Prime Purple':'💎',Prime:'⭐',GOAT:'🐐','Médio':'🥈',Bagre:'🐟'})[normalizeRarity(rarity)] || '🎴'
};
