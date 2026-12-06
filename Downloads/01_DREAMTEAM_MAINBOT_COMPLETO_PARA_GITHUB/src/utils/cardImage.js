const { AttachmentBuilder } = require('discord.js');
const { generateSimpleCardImage, generatePackImage } = require('./simpleImageGenerator');
const { convertAvatarCode } = require('./avatarConverter');
const { normalizeRarity } = require('./rarity');

const GOOD_RARITIES = new Set(['GOAT', 'PRIME', 'PRIME PURPLE']);

function buildCardImageData(card) {
    let customBackground = card.custom_background || null;
    if (card.fundo_cor1 && card.fundo_cor2) customBackground = `${card.fundo_cor1}|${card.fundo_cor2}`;
    else if (card.fundo_cor1) customBackground = card.fundo_cor1;

    return {
        player_name: card.player_name,
        avatar: convertAvatarCode(card.avatar || card.template_avatar),
        overall: card.overall_rating ?? card.overall,
        rarity: normalizeRarity(card.rarity),
        borda_cor1: card.borda_cor1,
        borda_cor2: card.borda_cor2,
        custom_background: customBackground
    };
}

function isGoodCard(card) {
    const rarity = String(normalizeRarity(card.rarity) || '').toUpperCase();
    return GOOD_RARITIES.has(rarity)
        || Boolean(card.especial || card.primeEspecial || card.fundo_cor1 || card.borda_cor1);
}

async function createCardsAttachment(cards, name) {
    try {
        const list = (Array.isArray(cards) ? cards : [cards]).filter(Boolean).map(buildCardImageData);
        if (list.length === 0) return null;
        const buffer = list.length === 1
            ? await generateSimpleCardImage(list[0])
            : await generatePackImage(list);
        if (!buffer) return null;
        return new AttachmentBuilder(buffer, { name });
    } catch (error) {
        console.warn('Erro ao gerar imagem da carta:', error && error.message ? error.message : error);
        return null;
    }
}

module.exports = {
    buildCardImageData,
    isGoodCard,
    createCardsAttachment
};
