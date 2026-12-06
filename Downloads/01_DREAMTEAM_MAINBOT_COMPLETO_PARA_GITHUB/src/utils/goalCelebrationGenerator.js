const { createCanvas, loadImage } = require('@napi-rs/canvas');
const GIFEncoder = require('gif-encoder-2');
const Logger = require('./logger');
const path = require('path');

/**
 * 🎉 GERADOR DE ANIMAÇÃO DE GOL
 * Cria um GIF curto e impactante quando sai gol
 */

const CARD_WIDTH = 180;
const CARD_HEIGHT = 250;

// O servidor não tem fonte de emoji: ctx.fillText('🔥') sai como quadradinho vazio.
// O resto do bot desenha o emoji como imagem do Twemoji; aqui fazemos igual (com cache).
const avatarImageCache = new Map();
function twemojiUrl(emoji) {
    const cps = [];
    const clean = String(emoji).replace(/[\uFE0E\uFE0F]/g, '');
    for (let i = 0; i < clean.length; i++) {
        const code = clean.codePointAt(i);
        if (code) { cps.push(code.toString(16)); if (code > 0xFFFF) i++; }
    }
    return `https://cdn.jsdelivr.net/gh/twitter/twemoji@latest/assets/72x72/${cps.join('-')}.png`;
}
async function loadAvatarImage(avatar) {
    const key = String(avatar || '');
    if (!key) return null;
    if (avatarImageCache.has(key)) return avatarImageCache.get(key);
    let img = null;
    try {
        const looksLikeText = /^[\w\s]+$/.test(key) && key.length > 2; // ex.: "jojo" (não é emoji)
        if (!looksLikeText) img = await loadImage(twemojiUrl(key));
    } catch (e) {
        Logger.warn(`⚠️ Avatar "${key}" não carregou no GIF, usando iniciais`);
    }
    avatarImageCache.set(key, img);
    return img;
}
// Desenha o avatar centralizado: imagem do emoji, ou as 2 primeiras letras se não houver imagem
function drawAvatar(ctx, img, avatar, cx, cy, size) {
    if (img) {
        ctx.drawImage(img, cx - size / 2, cy - size / 2, size, size);
        return;
    }
    const txt = String(avatar || '⚽').replace(/[\uFE0E\uFE0F]/g, '').substring(0, 2).toUpperCase();
    ctx.font = 'bold 56px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(txt, cx, cy);
}

/**
 * Determina a cor de FUNDO baseada na RARITY (Prime Purple = roxo, Prime = roxo, GOAT = vermelho, outros = cinza)
 * Agora também suporta FUNDOS PERSONALIZADOS!
 */
function getTierBackgroundColor(card) {
    // 🎨 PRIORIDADE: Se tem fundo customizado, usa ele!
    if (card.custom_background) {
        console.log('🎨 [DEBUG] Fundo customizado detectado:', card.custom_background);
        return parseCustomBackground(card.custom_background);
    }

    // Pegar RARITY da carta (Prime, GOAT, Médio, Bagre, Prime Purple)
    const rarity = (card.rarity || '').trim();
    
    console.log('🎨 [DEBUG] getTierBackgroundColor:', { 
        tier: card.tier, 
        template_tier: card.template_tier, 
        rarity: card.rarity,
        final: rarity 
    });
    
    // Mapear cores por RARITY
    const rarityColors = {
        'Prime Purple': '#8B5CF6',  // Roxo vibrante
        'Prime': '#8B5CF6',          // Roxo vibrante
        'GOAT': '#DC2626',           // Vermelho forte
        'Médio': '#EAB308',          // Amarelo
        'Bagre': '#6B7280'           // Cinza escuro
    };
    
    const color = rarityColors[rarity] || '#95A5A6'; // Default: cinza
    console.log('🎨 [DEBUG] Cor escolhida:', color);
    return color;
}

/**
 * Parse custom background string (formato: "cor1|cor2|pattern" ou apenas "cor1")
 * Retorna objeto com informações do gradiente
 */
function parseCustomBackground(customBg) {
    if (!customBg) return null;
    
    const parts = customBg.split('|');
    
    if (parts.length >= 2) {
        // Gradiente
        return {
            type: 'gradient',
            color1: parts[0],
            color2: parts[1],
            pattern: parts[2] || 'linear'
        };
    } else {
        // Cor sólida
        return {
            type: 'solid',
            color1: parts[0]
        };
    }
}

/**
 * Determina a cor base da carta (borda customizada ou tier)
 */
function getCardColor(card) {
    // Se tem borda_cor1, usa ela (Prime/Prime Purple)
    if (card.borda_cor1) {
        return card.borda_cor1;
    }
    
    // Se tem borda customizada, usa ela
    if (card.custom_border) {
        return card.custom_border;
    }
    
    // Senão, usa cor do tier
    const tier = card.tier || card.template_tier || 'comum';
    const tierColors = {
        'lendaria': '#FFD700',    // Dourado
        'epica': '#9B59B6',       // Roxo
        'rara': '#3498DB',        // Azul
        'incomum': '#2ECC71',     // Verde
        'comum': '#95A5A6'        // Cinza
    };
    
    return tierColors[tier.toLowerCase()] || '#95A5A6';
}

/**
 * Gera GIF de celebração de gol com a carta do jogador brilhando
 * @param {Object} card - Dados da carta do jogador que marcou
 * @param {string} eventType - 'goal', 'save', 'own_goal'
 * @returns {Buffer} Buffer do GIF gerado
 */
async function generateGoalCelebration(card, eventType = 'goal') {
    try {
        const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT);
        const ctx = canvas.getContext('2d');
        
        const encoder = new GIFEncoder(CARD_WIDTH, CARD_HEIGHT, 'neuquant', true);
        encoder.setQuality(15);
        encoder.setDelay(400); // 400ms por frame (antes 150ms, rápido demais)
        encoder.setRepeat(0); // Loop infinito
        encoder.start();

        // 🎨 Pegar cor da BORDA (prioriza custom) e cor de FUNDO (baseado no tier/rarity)
        const borderColor = getCardColor(card);
        const bgColor = getTierBackgroundColor(card);
        
        // Criar variações de brilho baseadas na cor de FUNDO
        const hexToRgb = (hex) => {
            const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
            return result ? {
                r: parseInt(result[1], 16),
                g: parseInt(result[2], 16),
                b: parseInt(result[3], 16)
            } : { r: 255, g: 215, b: 0 };
        };
        
        const rgb = hexToRgb(bgColor);
        const glowColors = [
            `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.9)`,
            `rgba(255, 255, 255, 0.9)`,
            `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.7)`,
            `rgba(255, 255, 255, 0.7)`,
            `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 1.0)`,
        ];

        const avatarImg = await loadAvatarImage(card.avatar || '⚽');

        // Gerar 10 frames de animação
        for (let frame = 0; frame < 10; frame++) {
            ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
            
            // 🎨 Background - Suporta FUNDO CUSTOMIZADO ou cor da rarity
            const bgGradient = ctx.createLinearGradient(0, 0, 0, CARD_HEIGHT);
            const lightenColor = (color, percent) => {
                const rgb = hexToRgb(color);
                const factor = 1 + (percent / 100);
                return `rgb(${Math.min(255, Math.floor(rgb.r * factor))}, ${Math.min(255, Math.floor(rgb.g * factor))}, ${Math.min(255, Math.floor(rgb.b * factor))})`;
            };
            
            // Verificar se bgColor é um objeto (fundo customizado) ou string (cor padrão)
            if (typeof bgColor === 'object' && bgColor !== null) {
                // FUNDO CUSTOMIZADO
                if (bgColor.type === 'gradient') {
                    console.log('🎨 Aplicando gradiente customizado:', bgColor);
                    bgGradient.addColorStop(0, bgColor.color1);
                    bgGradient.addColorStop(1, bgColor.color2);
                } else {
                    // Cor sólida customizada
                    bgGradient.addColorStop(0, lightenColor(bgColor.color1, 20));
                    bgGradient.addColorStop(1, bgColor.color1);
                }
            } else {
                // COR PADRÃO (baseada na rarity)
                if (eventType === 'goal') {
                    bgGradient.addColorStop(0, lightenColor(bgColor, 30));
                    bgGradient.addColorStop(1, bgColor);
                } else if (eventType === 'save') {
                    bgGradient.addColorStop(0, lightenColor(bgColor, 20));
                    bgGradient.addColorStop(1, bgColor);
                } else {
                    bgGradient.addColorStop(0, bgColor);
                    bgGradient.addColorStop(1, lightenColor(bgColor, -30));
                }
            }
            
            ctx.fillStyle = bgGradient;
            ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

            // Efeito de brilho pulsante
            const glowIntensity = Math.abs(Math.sin(frame * 0.5)) * 30;
            ctx.shadowBlur = glowIntensity;
            ctx.shadowColor = glowColors[frame % glowColors.length];

            // Avatar do jogador (emoji grande)
            drawAvatar(ctx, avatarImg, card.avatar || '⚽', CARD_WIDTH / 2, CARD_HEIGHT / 2 - 20, 84);

            // Reset shadow
            ctx.shadowBlur = 0;

            // Nome do jogador
            ctx.font = 'bold 20px Arial';
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 3;
            const playerName = (card.player_name || 'Jogador').toUpperCase();
            ctx.strokeText(playerName, CARD_WIDTH / 2, CARD_HEIGHT - 60);
            ctx.fillText(playerName, CARD_WIDTH / 2, CARD_HEIGHT - 60);

            // Texto "GOOOL!" ou "DEFESA!"
            ctx.font = 'bold 32px Arial';
            const text = eventType === 'goal' ? 'GOOOL!' : eventType === 'save' ? 'DEFESA!' : 'GOL!';
            
            // Efeito de escala pulsante no texto
            const scale = 1 + Math.sin(frame * 0.6) * 0.15;
            ctx.save();
            ctx.translate(CARD_WIDTH / 2, CARD_HEIGHT - 20);
            ctx.scale(scale, scale);
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 4;
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeText(text, 0, 0);
            ctx.fillText(text, 0, 0);
            ctx.restore();

            // BORDA MAIS CHAMATIVA com GRADIENTE (borda_cor1 → borda_cor2) ou cor única
            const borderWidth = 8 + Math.sin(frame * 0.5) * 4; // Borda mais grossa (8-12px)
            ctx.lineWidth = borderWidth;
            
            if (card.borda_cor1 && card.borda_cor2) {
                // GRADIENTE DIAGONAL para bordas personalizadas
                const gradient = ctx.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
                gradient.addColorStop(0, card.borda_cor1);
                gradient.addColorStop(1, card.borda_cor2);
                ctx.strokeStyle = gradient;
                
                // 🌟 SUPER BRILHO CUSTOMIZADO - Múltiplas camadas para efeito de glow intenso
                // Camada 1: Sombra externa preta forte para contraste
                ctx.shadowBlur = 25;
                ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
                ctx.shadowOffsetX = 0;
                ctx.shadowOffsetY = 0;
                ctx.strokeRect(borderWidth / 2, borderWidth / 2, CARD_WIDTH - borderWidth, CARD_HEIGHT - borderWidth);
                
                // Camada 2: Glow externo da cor 1
                ctx.shadowBlur = 30;
                ctx.shadowColor = card.borda_cor1 + '99'; // Com transparência para suavidade
                ctx.shadowOffsetX = 0;
                ctx.shadowOffsetY = 0;
                ctx.strokeRect(borderWidth / 2, borderWidth / 2, CARD_WIDTH - borderWidth, CARD_HEIGHT - borderWidth);
                
                // Camada 3: Glow interno da cor 2 (mais claro)
                ctx.shadowBlur = 20;
                ctx.shadowColor = card.borda_cor2 + '88';
                ctx.shadowOffsetX = 0;
                ctx.shadowOffsetY = 0;
                ctx.lineWidth = borderWidth * 0.6; // Borda mais fina para o glow interno
                ctx.strokeRect(borderWidth / 2, borderWidth / 2, CARD_WIDTH - borderWidth, CARD_HEIGHT - borderWidth);
                
                ctx.shadowBlur = 0; // Reset shadow
            } else {
                // Cor única (borda padrão do tier ou custom_border)
                ctx.strokeStyle = borderColor;
                
                // Adicionar sombra na borda para efeito mais chamativo
                ctx.shadowBlur = 15;
                ctx.shadowColor = borderColor;
                ctx.strokeRect(borderWidth / 2, borderWidth / 2, CARD_WIDTH - borderWidth, CARD_HEIGHT - borderWidth);
                ctx.shadowBlur = 0; // Reset shadow
            }

            encoder.addFrame(ctx);
        }

        encoder.finish();
        const buffer = encoder.out.getData();
        Logger.info(`✅ GIF de ${eventType} gerado: ${buffer.length} bytes`);
        return buffer;

    } catch (error) {
        Logger.error('❌ Erro ao gerar GIF de celebração:', error);
        throw error;
    }
}

/**
 * Gera GIF de gol contra (mais sarcástico)
 */
async function generateOwnGoalCelebration(card) {
    try {
        const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT);
        const ctx = canvas.getContext('2d');
        
        const encoder = new GIFEncoder(CARD_WIDTH, CARD_HEIGHT, 'neuquant', true);
        encoder.setQuality(15);
        encoder.setDelay(500); // antes 200ms
        encoder.setRepeat(0);
        encoder.start();

        const avatarImg = await loadAvatarImage(card.avatar || '🤦');

        for (let frame = 0; frame < 8; frame++) {
            ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
            
            // Background vermelho/preto alternando
            const bgColor = frame % 2 === 0 ? '#8B0000' : '#000000';
            ctx.fillStyle = bgColor;
            ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

            // Avatar do jogador
            drawAvatar(ctx, avatarImg, card.avatar || '🤦', CARD_WIDTH / 2, CARD_HEIGHT / 2 - 20, 84);

            // Nome
            ctx.font = 'bold 18px Arial';
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 3;
            const playerName = (card.player_name || 'Jogador').toUpperCase();
            ctx.strokeText(playerName, CARD_WIDTH / 2, CARD_HEIGHT - 60);
            ctx.fillText(playerName, CARD_WIDTH / 2, CARD_HEIGHT - 60);

            // Texto "GOL CONTRA!"
            ctx.font = 'bold 28px Arial';
            ctx.fillStyle = '#FF0000';
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 4;
            ctx.strokeText('GOL CONTRA!', CARD_WIDTH / 2, CARD_HEIGHT - 20);
            ctx.fillText('GOL CONTRA!', CARD_WIDTH / 2, CARD_HEIGHT - 20);

            encoder.addFrame(ctx);
        }

        encoder.finish();
        return encoder.out.getData();

    } catch (error) {
        Logger.error('❌ Erro ao gerar GIF de gol contra:', error);
        throw error;
    }
}

module.exports = {
    generateGoalCelebration,
    generateOwnGoalCelebration
};
