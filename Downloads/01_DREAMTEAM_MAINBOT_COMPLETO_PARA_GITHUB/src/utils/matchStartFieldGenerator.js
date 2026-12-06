const { createCanvas, loadImage } = require('@napi-rs/canvas');
const Logger = require('./logger');
const path = require('path');

/**
 * 🏟️ GERADOR DE CAMPO DE INÍCIO COM CARTINHAS PEQUENAS
 * Mostra as 6 cartas (3 de cada time) lado a lado no campo
 */

const MINI_CARD_WIDTH = 80;
const MINI_CARD_HEIGHT = 112;
const FIELD_WIDTH = 900;
const FIELD_HEIGHT = 300;

/**
 * Função para converter emoji para URL Twemoji
 */
function getEmojiImageUrl(emoji) {
    const cleanEmoji = String(emoji).replace(/[\uFE0E\uFE0F]/g, '');
    const codepoints = [];
    for (let i = 0; i < cleanEmoji.length; i++) {
        const code = cleanEmoji.codePointAt(i);
        if (code) {
            codepoints.push(code.toString(16));
            if (code > 0xFFFF) i++;
        }
    }
    const codepointStr = codepoints.join('-');
    return `https://cdn.jsdelivr.net/gh/twitter/twemoji@latest/assets/72x72/${codepointStr}.png`;
}

/**
 * Pega cor da borda ou tier (prioriza borda_cor1 para Prime)
 */
function getCardColor(card) {
    // 1. Prioridade: borda_cor1 (cartas Prime/Prime Purple)
    if (card.borda_cor1) return card.borda_cor1;
    
    // 2. Segunda prioridade: custom_border
    if (card.custom_border) return card.custom_border;
    
    // 3. Última opção: cor do tier
    const tier = card.tier || card.template_tier || 'comum';
    const tierColors = {
        'lendaria': '#FFD700',
        'epica': '#9B59B6',
        'rara': '#3498DB',
        'incomum': '#2ECC71',
        'comum': '#95A5A6'
    };
    
    return tierColors[tier.toLowerCase()] || '#95A5A6';
}

/**
 * Desenha uma mini carta
 */
async function drawMiniCard(ctx, card, x, y) {
    try {
        // 🎨 FUNDO DA CARTA - Suporta custom_background!
        if (card.custom_background) {
            const parts = card.custom_background.split('|');
            if (parts.length >= 2) {
                // Gradiente customizado
                const bgGradient = ctx.createLinearGradient(x, y, x, y + MINI_CARD_HEIGHT);
                bgGradient.addColorStop(0, parts[0]);
                bgGradient.addColorStop(1, parts[1]);
                ctx.fillStyle = bgGradient;
            } else {
                // Cor sólida customizada
                ctx.fillStyle = parts[0];
            }
        } else {
            // Fundo padrão (cinza claro)
            ctx.fillStyle = '#E0E0E0';
        }
        ctx.fillRect(x, y, MINI_CARD_WIDTH, MINI_CARD_HEIGHT);
        
        // BORDA COLORIDA (gradiente se tiver borda_cor1 e borda_cor2)
        if (card.borda_cor1 && card.borda_cor2) {
            const gradient = ctx.createLinearGradient(x, y, x + MINI_CARD_WIDTH, y + MINI_CARD_HEIGHT);
            gradient.addColorStop(0, card.borda_cor1);
            gradient.addColorStop(1, card.borda_cor2);
            ctx.strokeStyle = gradient;
            
            // 🌟 SUPER BRILHO CUSTOMIZADO - Múltiplas camadas para efeito de glow
            ctx.lineWidth = 4;
            
            // Camada 1: Sombra externa preta forte
            ctx.shadowBlur = 15;
            ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
            ctx.shadowOffsetX = 0;
            ctx.shadowOffsetY = 0;
            ctx.strokeRect(x + 2, y + 2, MINI_CARD_WIDTH - 4, MINI_CARD_HEIGHT - 4);
            
            // Camada 2: Glow da cor 1
            ctx.shadowBlur = 20;
            ctx.shadowColor = card.borda_cor1 + '99';
            ctx.strokeRect(x + 2, y + 2, MINI_CARD_WIDTH - 4, MINI_CARD_HEIGHT - 4);
            
            // Camada 3: Glow da cor 2 (mais fina)
            ctx.shadowBlur = 15;
            ctx.shadowColor = card.borda_cor2 + '88';
            ctx.lineWidth = 2;
            ctx.strokeRect(x + 2, y + 2, MINI_CARD_WIDTH - 4, MINI_CARD_HEIGHT - 4);
            
            ctx.shadowBlur = 0; // Reset shadow
        } else {
            // Usar cor do tier
            const cardColor = getCardColor(card);
            ctx.strokeStyle = cardColor;
            ctx.lineWidth = 4;
            ctx.strokeRect(x + 2, y + 2, MINI_CARD_WIDTH - 4, MINI_CARD_HEIGHT - 4);
        }
        
        // Avatar (emoji)
        const emoji = card.avatar || card.template_avatar || '⚽';
        try {
            const emojiUrl = getEmojiImageUrl(emoji);
            const emojiImg = await loadImage(emojiUrl);
            const avatarSize = 35;
            ctx.drawImage(
                emojiImg,
                x + (MINI_CARD_WIDTH - avatarSize) / 2,
                y + 15,
                avatarSize,
                avatarSize
            );
        } catch (err) {
            // Fallback: texto
            ctx.font = 'bold 28px Arial';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#333333';
            ctx.fillText(emoji, x + MINI_CARD_WIDTH / 2, y + 32);
        }
        
        // Nome do jogador
        ctx.font = 'bold 10px Arial';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#000000';
        const playerName = (card.player_name || 'Jogador').toUpperCase();
        const truncatedName = playerName.length > 8 ? playerName.substring(0, 8) : playerName;
        ctx.fillText(truncatedName, x + MINI_CARD_WIDTH / 2, y + 60);
        
        // Overall
        ctx.font = 'bold 18px Arial';
        ctx.fillStyle = '#FFD700';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2;
        const overall = card.overall_rating || 50;
        ctx.strokeText(overall.toString(), x + MINI_CARD_WIDTH / 2, y + 80);
        ctx.fillText(overall.toString(), x + MINI_CARD_WIDTH / 2, y + 80);
        
        // Posição
        ctx.font = 'bold 9px Arial';
        ctx.fillStyle = '#333333';
        ctx.lineWidth = 0;
        const posLabel = card.role ? card.role.toUpperCase() : '';
        if (posLabel) {
            ctx.fillText(posLabel, x + MINI_CARD_WIDTH / 2, y + 98);
        }
        
    } catch (error) {
        Logger.error('Erro ao desenhar mini carta:', error);
    }
}

/**
 * Gera imagem do campo com as 6 cartinhas
 */
async function generateMatchStartField(team1Cards, team2Cards) {
    try {
        const canvas = createCanvas(FIELD_WIDTH, FIELD_HEIGHT);
        const ctx = canvas.getContext('2d');
        
        // Fundo do campo
        try {
            const fieldBg = await loadImage(path.join(__dirname, '../../assets/images/campo_fundo.png'));
            ctx.drawImage(fieldBg, 0, 0, FIELD_WIDTH, FIELD_HEIGHT);
        } catch (err) {
            // Fallback: gradiente verde
            const bgGradient = ctx.createLinearGradient(0, 0, 0, FIELD_HEIGHT);
            bgGradient.addColorStop(0, '#2C5F2D');
            bgGradient.addColorStop(1, '#1A3A1B');
            ctx.fillStyle = bgGradient;
            ctx.fillRect(0, 0, FIELD_WIDTH, FIELD_HEIGHT);
        }
        
        // Posições das cartas (3 + 3)
        const spacing = 30;
        const startX = (FIELD_WIDTH - (MINI_CARD_WIDTH * 6 + spacing * 5)) / 2;
        const startY = (FIELD_HEIGHT - MINI_CARD_HEIGHT) / 2;
        
        // Time 1 (esquerda) - 3 cartas: GK, VL, PV
        let currentX = startX;
        for (const pos of ['gk', 'vl', 'pv']) {
            if (team1Cards[pos]) {
                await drawMiniCard(ctx, team1Cards[pos], currentX, startY);
            }
            currentX += MINI_CARD_WIDTH + spacing;
        }
        
        // Time 2 (direita) - 3 cartas: PV, VL, GK (INVERTIDO!)
        for (const pos of ['pv', 'vl', 'gk']) {
            if (team2Cards[pos]) {
                await drawMiniCard(ctx, team2Cards[pos], currentX, startY);
            }
            currentX += MINI_CARD_WIDTH + spacing;
        }
        
        // VS no centro
        ctx.font = 'bold 60px Arial';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 6;
        ctx.strokeText('VS', FIELD_WIDTH / 2, startY - 50);
        ctx.fillText('VS', FIELD_WIDTH / 2, startY - 50);
        
        return canvas.toBuffer('image/png');
        
    } catch (error) {
        Logger.error('Erro ao gerar campo inicial:', error);
        throw error;
    }
}

module.exports = {
    generateMatchStartField
};
