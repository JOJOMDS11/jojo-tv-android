const { createCanvas, registerFont, loadImage } = require('@napi-rs/canvas');
const Logger = require('./logger');
const path = require('path');
const twemoji = require('twemoji');

// 🎨 Função para converter emoji para URL da imagem Twemoji
function getEmojiImageUrl(emoji) {
    // Remover variation selectors
    const cleanEmoji = String(emoji).replace(/[\uFE0E\uFE0F]/g, '');
    
    // Obter codepoint em hexadecimal
    const codepoints = [];
    for (let i = 0; i < cleanEmoji.length; i++) {
        const code = cleanEmoji.codePointAt(i);
        if (code) {
            codepoints.push(code.toString(16));
            if (code > 0xFFFF) i++; // Pular surrogate pair
        }
    }
    
    // Juntar codepoints com hífen (padrão Twemoji)
    const codepointStr = codepoints.join('-');
    
    // URL do CDN do Twemoji (PNG 72x72)
    return `https://cdn.jsdelivr.net/gh/twitter/twemoji@latest/assets/72x72/${codepointStr}.png`;
}

// 🎨 REGISTRAR FONTE DE EMOJIS (Noto Color Emoji)
// Esta fonte contém TODOS os emojis: 🅿️ 🔥 😳 ⚽ 👑 etc.
try {
    const emojiFont = path.join(__dirname, '../../assets/fonts/NotoColorEmoji.ttf');
    registerFont(emojiFont, { family: 'Emoji' });
    Logger.debug('✅ Fonte Noto Color Emoji carregada com sucesso!');
} catch (error) {
    Logger.warn('⚠️ Fonte Noto Color Emoji não encontrada. Emojis podem não renderizar corretamente.');
    Logger.warn('   Baixe de: https://github.com/googlefonts/noto-emoji/raw/main/fonts/NotoColorEmoji.ttf');
    Logger.warn('   Coloque em: assets/fonts/NotoColorEmoji.ttf');
}

// Helper simples para detectar se um texto é provavelmente um emoji/abreviação curta
function isProbablyEmoji(str) {
    if (!str) return false;
    try {
        const chars = Array.from(String(str));
        // Considera emoji/abreviação quando tem até 2 "grapheme clusters" e contém caractere não alfanumérico
        if (chars.length <= 2 && /[^\w\s]/.test(str)) return true;
        // Também aceita se for 1-2 caracteres alfabéticos (iniciais)
        if (chars.length <= 2) return true;
    } catch (e) {
        return false;
    }
    return false;
}

/**
 * Gera imagem simples para comandos como obter, mostrarcartas
 * Apenas avatar, overall e raridade - sem stats
 */
function ajustarFonte(ctx, texto, larguraMax, tamanhoInicial, tamanhoMinimo) {
    let tamanho = tamanhoInicial;
    ctx.font = `bold ${tamanho}px Arial`;
    while (tamanho > tamanhoMinimo && ctx.measureText(texto).width > larguraMax) {
        tamanho -= 1;
        ctx.font = `bold ${tamanho}px Arial`;
    }
    return ctx.font;
}

// baseline 'alphabetic' fixa: o nome fica ACIMA do overall, sem sobrepor
function desenharTextosCarta(ctx, largura, t) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#FFFFFF';
    const nome = String(t.nome || 'Unknown');
    ctx.font = ajustarFonte(ctx, nome, largura - 36, t.nomeTamanho, 11);
    ctx.fillText(nome, largura / 2, t.nomeY);
    ctx.font = `bold ${t.overallTamanho}px Arial`;
    ctx.fillText(String(t.overall), largura / 2, t.overallY);
    ctx.font = `bold ${t.raridadeTamanho}px Arial`;
    ctx.fillText(String(t.raridade), largura / 2, t.raridadeY);
}

async function generateSimpleCardImage(cardData) {
    try {
        // Dimensões menores para imagem simples
        const width = 200;
        const height = 250;

        // Criar canvas
        const canvas = createCanvas(width, height);
        const ctx = canvas.getContext('2d');

        // Cores por raridade (cores corretas)
        const rarityColors = {
            'Prime': '#8B5CF6',    // Roxo
            'Prime Purple': '#6D28D9', // Exclusiva: roxo intenso
            'GOAT': '#DC2626',     // Vermelho
            'Médio': '#EAB308',    // Amarelo
            'Bagre': '#6B7280'     // Cinza
        };

        const color = rarityColors[cardData.rarity] || rarityColors['Bagre'];

        // 🎨 Background - Suporta FUNDO CUSTOMIZADO!
        if (cardData.custom_background) {
            const parts = cardData.custom_background.split('|');
            if (parts.length >= 2) {
                // Gradiente customizado
                const bgGradient = ctx.createLinearGradient(0, 0, 0, height);
                bgGradient.addColorStop(0, parts[0]);
                bgGradient.addColorStop(1, parts[1]);
                ctx.fillStyle = bgGradient;
            } else {
                // Cor sólida customizada
                ctx.fillStyle = parts[0];
            }
        } else {
            // Prime Purple recebe um fundo roxo padrão próprio, sem mudar cosméticos salvos.
            if (cardData.rarity === 'Prime Purple') {
                const gradient = ctx.createLinearGradient(0, 0, width, height);
                gradient.addColorStop(0, '#A855F7');
                gradient.addColorStop(1, '#3B0764');
                ctx.fillStyle = gradient;
            } else ctx.fillStyle = color;
        }
        ctx.fillRect(0, 0, width, height);

        // Borda padrão Purple, respeitando bordas personalizadas existentes.
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 3;
        ctx.strokeRect(0, 0, width, height);

        // 🎨 BORDA CUSTOMIZADA - Se carta tiver borda_cor1 e borda_cor2
        if (cardData.borda_cor1 && cardData.borda_cor2) {
            // Criar gradiente linear com as cores customizadas
            const gradient = ctx.createLinearGradient(0, 0, width, height);
            gradient.addColorStop(0, cardData.borda_cor1);
            gradient.addColorStop(1, cardData.borda_cor2);
            
            ctx.strokeStyle = gradient;
            ctx.lineWidth = 8; // Borda mais grossa para destacar
            ctx.strokeRect(4, 4, width - 8, height - 8);
            
            // Borda interna para dar profundidade
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
            ctx.lineWidth = 2;
            ctx.strokeRect(10, 10, width - 20, height - 20);
        }

        // Área do avatar (círculo no topo)
        const avatarSize = 88;
        const avatarX = width / 2;
        const avatarY = 60;

        // Círculo de fundo para o avatar
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(avatarX, avatarY, avatarSize / 2, 0, 2 * Math.PI);
        ctx.fill();
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 3;
        ctx.stroke();

        // 😎 EMOJI RENDERING PERFEITO - Usar imagem do Twemoji
        if (cardData.avatar) {
            let avatarText = String(cardData.avatar);
            avatarText = avatarText.replace(/[\uFE0E\uFE0F]/g, ''); // Remover variation selectors
            
            const isEmoji = isProbablyEmoji(avatarText);

            if (isEmoji || avatarText.length <= 2) {
                try {
                    const emojiUrl = getEmojiImageUrl(avatarText);
                    const emojiImage = await loadImage(emojiUrl);
                    
                    // Desenhar emoji centralizado
                    const emojiSize = avatarSize * 0.7;
                    ctx.drawImage(
                        emojiImage, 
                        avatarX - emojiSize / 2, 
                        avatarY - emojiSize / 2, 
                        emojiSize, 
                        emojiSize
                    );
                } catch (emojiError) {
                    // Fallback: usar texto
                    Logger.debug('Emoji não carregou, usando fallback');
                    const fallback = avatarText.length > 2 ? avatarText.substring(0, 2).toUpperCase() : avatarText.toUpperCase();
                    ctx.fillStyle = '#000000';
                    ctx.font = 'bold 40px Arial';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(fallback, avatarX, avatarY);
                }
            } else {
                // Para avatares maiores (como "jojo"), usar as primeiras 2 letras em maiúsculo
                const displayText = avatarText.substring(0, 2).toUpperCase();
                ctx.fillStyle = '#000000';
                ctx.font = 'bold 32px Arial';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(displayText, avatarX, avatarY);
            }
         } else if (cardData.template_avatar) {
            // Usar template_avatar se disponível
            let avatarText = String(cardData.template_avatar);
            avatarText = avatarText.replace(/[\uFE0E\uFE0F]/g, '');
            
            const isEmoji = isProbablyEmoji(avatarText);

            if (isEmoji || avatarText.length <= 2) {
                // 😎 USAR TWEMOJI também para template_avatar
                try {
                    const emojiUrl = getEmojiImageUrl(avatarText);
                    const emojiImage = await loadImage(emojiUrl);
                    
                    const emojiSize = avatarSize * 0.7;
                    ctx.drawImage(
                        emojiImage, 
                        avatarX - emojiSize / 2, 
                        avatarY - emojiSize / 2, 
                        emojiSize, 
                        emojiSize
                    );
                } catch (emojiError) {
                    Logger.debug('Emoji template não carregou, usando fallback');
                    const fallback = avatarText.length > 2 ? avatarText.substring(0, 2).toUpperCase() : avatarText.toUpperCase();
                    ctx.fillStyle = '#000000';
                    ctx.font = 'bold 40px Arial';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(fallback, avatarX, avatarY);
                }
             } else {
                 const displayText = avatarText.substring(0, 2).toUpperCase();
                 ctx.fillStyle = '#000000';
                 ctx.font = 'bold 32px Arial';
                 ctx.textAlign = 'center';
                 ctx.textBaseline = 'middle';
                 ctx.fillText(displayText, avatarX, avatarY);
             }
         } else {
             // Fallback para iniciais do nome do jogador
             const initials = (cardData.player_name || 'UK').substring(0, 2).toUpperCase();
             ctx.fillStyle = '#000000';
             ctx.font = 'bold 32px Arial';
             ctx.textAlign = 'center';
             ctx.textBaseline = 'middle';
             ctx.fillText(initials, avatarX, avatarY);
         }

        desenharTextosCarta(ctx, width, {
            nome: cardData.player_name, nomeTamanho: 20, nomeY: 132,
            overall: cardData.overall_rating || cardData.overall || '70', overallTamanho: 60, overallY: 196,
            raridade: String(cardData.rarity || 'BAGRE').toUpperCase(), raridadeTamanho: 16, raridadeY: 228
        });

        return canvas.toBuffer('image/png');

    } catch (error) {
        console.error('Erro ao gerar imagem simples da carta:', error);
        return null;
    }
}

/**
 * Gera imagem com stats para comandos como escalar, stats
 */
async function generateCardImageWithStats(cardData) {
    try {
        // Dimensões da carta (ajustado para incluir stats)
        const width = 200;
        const height = 350;

        // Criar canvas
        const canvas = createCanvas(width, height);
        const ctx = canvas.getContext('2d');

        // Cores por raridade (cores corretas)
        const rarityColors = {
            'Prime': '#8B5CF6',    // Roxo
            'Prime Purple': '#6D28D9', // Exclusiva: roxo intenso
            'GOAT': '#DC2626',     // Vermelho
            'Médio': '#EAB308',    // Amarelo
            'Bagre': '#6B7280'     // Cinza
        };

        const color = rarityColors[cardData.rarity] || rarityColors['Bagre'];

        // 🎨 Background - Suporta FUNDO CUSTOMIZADO!
        if (cardData.custom_background) {
            const parts = cardData.custom_background.split('|');
            if (parts.length >= 2) {
                // Gradiente customizado
                const bgGradient = ctx.createLinearGradient(0, 0, 0, height);
                bgGradient.addColorStop(0, parts[0]);
                bgGradient.addColorStop(1, parts[1]);
                ctx.fillStyle = bgGradient;
            } else {
                // Cor sólida customizada
                ctx.fillStyle = parts[0];
            }
        } else {
            // Fundo padrão Purple para cartas sem fundo personalizado.
            if (cardData.rarity === 'Prime Purple') {
                const gradient = ctx.createLinearGradient(0, 0, width, height);
                gradient.addColorStop(0, '#A855F7');
                gradient.addColorStop(1, '#3B0764');
                ctx.fillStyle = gradient;
            } else ctx.fillStyle = color;
        }
        ctx.fillRect(0, 0, width, height);

        // Borda padrão; Prime Purple recebe um contorno roxo distinto.
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 3;
        ctx.strokeRect(0, 0, width, height);

        // Borda personalizada persistida (inclusive Purple Prime somente borda).
        if (cardData.borda_cor1 && cardData.borda_cor2) {
            const border = ctx.createLinearGradient(0, 0, width, height);
            border.addColorStop(0, cardData.borda_cor1);
            border.addColorStop(1, cardData.borda_cor2);
            ctx.strokeStyle = border;
            ctx.lineWidth = 8;
            ctx.strokeRect(4, 4, width - 8, height - 8);
        }

        // Área do avatar (círculo no topo)
        const avatarSize = 80;
        const avatarX = width / 2;
        const avatarY = 60;

        // Círculo de fundo para o avatar
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(avatarX, avatarY, avatarSize / 2, 0, 2 * Math.PI);
        ctx.fill();
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Desenhar emoji/avatar de 2 caracteres
        if (cardData.avatar && cardData.avatar.length <= 2) {
            ctx.fillStyle = '#000000';
            ctx.font = 'bold 32px Arial';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(cardData.avatar, avatarX, avatarY);
        } else {
            // Fallback para iniciais se não for emoji
            const initials = (cardData.player_name || 'UK').substring(0, 2).toUpperCase();
            ctx.fillStyle = '#000000';
            ctx.font = 'bold 24px Arial';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(initials, avatarX, avatarY);
        }

        desenharTextosCarta(ctx, width, {
            nome: cardData.player_name, nomeTamanho: 18, nomeY: 128,
            overall: cardData.overall || cardData.overall_rating || '70', overallTamanho: 48, overallY: 184,
            raridade: String(cardData.rarity || 'BAGRE').toUpperCase(), raridadeTamanho: 14, raridadeY: 212
        });

        // No more stats drawn for this simplified layout
        return canvas.toBuffer('image/png');

    } catch (error) {
        console.error('Erro ao gerar imagem da carta com stats:', error);
        return null;
    }
}

// Ensure a generateSimpleCardImage export exists. If the file already defines it, this will not overwrite; otherwise we provide a simple fallback.
if (typeof module !== 'undefined') {
    try {
        if (typeof generateSimpleCardImage === 'function') {
            module.exports = module.exports || {};
            module.exports.generateSimpleCardImage = generateSimpleCardImage;
        } else {
            // Usa o createCanvas de @napi-rs/canvas já importado no módulo.
            async function generateSimpleCardImage(cardData = {}) {
                try {
                    const width = 120;
                    const height = 220;
                    const canvas = createCanvas(width, height);
                    const ctx = canvas.getContext('2d');

                    // background
                    ctx.fillStyle = cardData.bgColor || '#666';
                    ctx.fillRect(0, 0, width, height);
                    // border
                    ctx.strokeStyle = '#000'; ctx.lineWidth = 4; ctx.strokeRect(0,0,width,height);

                    // avatar circle
                    const avatarX = width / 2;
                    const avatarY = 40;
                    const avatarR = 30;
                    ctx.fillStyle = '#fff';
                    ctx.beginPath(); ctx.arc(avatarX, avatarY, avatarR, 0, Math.PI*2); ctx.fill();
                    ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke();

                    // draw avatar char or initials
                    const avatar = (cardData.avatar || '').toString();
                    ctx.fillStyle = '#000';
                    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                    if (avatar && avatar.length <= 2) {
                        ctx.font = 'bold 26px Arial'; ctx.fillText(avatar, avatarX, avatarY);
                    } else {
                        const initials = (cardData.player_name || 'UK').substring(0,2).toUpperCase();
                        ctx.font = 'bold 20px Arial'; ctx.fillText(initials, avatarX, avatarY);
                    }

                    // name below avatar (new requirement)
                    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px Arial';
                    ctx.textAlign = 'center'; ctx.fillText(cardData.player_name || 'Jogador', avatarX, avatarY + avatarR + 16);

                    // overall (big)
                    ctx.font = 'bold 28px Arial'; ctx.fillText(String(cardData.overall || cardData.overall_rating || '70'), avatarX, avatarY + avatarR + 54);

                    // rarity below overall
                    ctx.font = 'bold 12px Arial'; ctx.fillText(cardData.rarity || 'Bagre', avatarX, avatarY + avatarR + 76);

                    return canvas.toBuffer('image/png');
                } catch (err) {
                    console.error('fallback generateSimpleCardImage error', err);
                    return null;
                }
            }
            module.exports = module.exports || {};
            module.exports.generateSimpleCardImage = generateSimpleCardImage;
        }
    } catch (e) {
        // ignore
    }
}

/**
 * 🏟️ NOVA FUNÇÃO: Gera layout de campo com 3 cartas
 * GK no fundo, VL e PV na frente lado a lado
 */
async function generateFieldLayoutImage(cards) {
    try {
        // Cards: { gk, vl, pv } - cada um com cardData
        const { gk, vl, pv } = cards;

        // Dimensões do campo (REDUZIDO para ficar melhor)
        const fieldWidth = 500;
        const fieldHeight = 400;
        const cardWidth = 140;
        const cardHeight = 190;

        const canvas = createCanvas(fieldWidth, fieldHeight);
        const ctx = canvas.getContext('2d');

        // �️ CARREGAR E DESENHAR IMAGEM DE FUNDO DO CAMPO
        try {
            const fieldBgPath = path.join(__dirname, '../../assets/images/campo_fundo.png');
            const fieldImage = await loadImage(fieldBgPath);
            ctx.drawImage(fieldImage, 0, 0, fieldWidth, fieldHeight);
        } catch (imgError) {
            Logger.warn('⚠️ Imagem de fundo do campo não encontrada, usando gradiente');
            // Fallback: gradiente verde
            const gradient = ctx.createLinearGradient(0, 0, 0, fieldHeight);
            gradient.addColorStop(0, '#1a5f3a');
            gradient.addColorStop(1, '#0d3d24');
            ctx.fillStyle = gradient;
            ctx.fillRect(0, 0, fieldWidth, fieldHeight);
        }

        // Função auxiliar para desenhar uma carta pequena no campo
        const drawMiniCard = async (cardData, x, y, label) => {
            if (!cardData) {
                // Carta vazia
                ctx.fillStyle = 'rgba(128, 128, 128, 0.5)';
                ctx.fillRect(x, y, cardWidth, cardHeight);
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                ctx.strokeRect(x, y, cardWidth, cardHeight);
                
                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold 16px Arial';
                ctx.textAlign = 'center';
                ctx.fillText('VAGA', x + cardWidth / 2, y + cardHeight / 2);
                ctx.fillText(label, x + cardWidth / 2, y + cardHeight / 2 + 20);
                return;
            }

            // Cores por raridade
            const rarityColors = {
                'Prime Purple': '#6B21A8',
                'Prime': '#8B5CF6',
                'GOAT': '#DC2626',
                'Médio': '#EAB308',
                'Bagre': '#6B7280'
            };

            const color = rarityColors[cardData.rarity] || rarityColors['Bagre'];

            // 🎨 Background da carta - Suporta FUNDO CUSTOMIZADO!
            if (cardData.custom_background) {
                // Usar custom_background (formato: cor1|cor2 ou cor1|cor2|pattern)
                const parts = cardData.custom_background.split('|');
                if (parts.length >= 2) {
                    // Gradiente customizado
                    const bgGradient = ctx.createLinearGradient(x, y, x, y + cardHeight);
                    bgGradient.addColorStop(0, parts[0]);
                    bgGradient.addColorStop(1, parts[1]);
                    ctx.fillStyle = bgGradient;
                } else {
                    // Cor sólida
                    ctx.fillStyle = parts[0];
                }
            } else if (cardData.fundo_cor1 && cardData.fundo_cor2) {
                // Fallback: usar fundo_cor1 e fundo_cor2 diretamente
                const bgGradient = ctx.createLinearGradient(x, y, x, y + cardHeight);
                bgGradient.addColorStop(0, cardData.fundo_cor1);
                bgGradient.addColorStop(1, cardData.fundo_cor2);
                ctx.fillStyle = bgGradient;
            } else {
                // Fundo padrão por raridade
                ctx.fillStyle = color;
            }
            ctx.fillRect(x, y, cardWidth, cardHeight);

            // � BORDA CUSTOMIZADA SUPER CHAMATIVA (DRIP!)
            if (cardData.borda_cor1 && cardData.borda_cor2) {
                // Camada 1: Sombra externa preta para destaque
                ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
                ctx.shadowBlur = 15;
                ctx.shadowOffsetX = 0;
                ctx.shadowOffsetY = 0;
                
                // Camada 2: Borda grossa com gradiente
                const borderGradient = ctx.createLinearGradient(x, y, x + cardWidth, y + cardHeight);
                borderGradient.addColorStop(0, cardData.borda_cor1);
                borderGradient.addColorStop(0.5, cardData.borda_cor2);
                borderGradient.addColorStop(1, cardData.borda_cor1);
                ctx.strokeStyle = borderGradient;
                ctx.lineWidth = 14; // MUITO MAIS GROSSA!
                ctx.strokeRect(x + 7, y + 7, cardWidth - 14, cardHeight - 14);
                
                // Camada 3: Borda interna brilhante (efeito de luz)
                ctx.shadowBlur = 0;
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
                ctx.lineWidth = 3;
                ctx.strokeRect(x + 14, y + 14, cardWidth - 28, cardHeight - 28);
                
                // Resetar sombra
                ctx.shadowColor = 'transparent';
                ctx.shadowBlur = 0;
            } else {
                ctx.strokeStyle = '#000000';
                ctx.lineWidth = 3;
                ctx.strokeRect(x, y, cardWidth, cardHeight);
            }

            // Círculo do avatar
            const avatarX = x + cardWidth / 2;
            const avatarY = y + 50;
            const avatarR = 30;

            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(avatarX, avatarY, avatarR, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 2;
            ctx.stroke();

            // 😎 EMOJI RENDERING PERFEITO - Usar imagem do Twemoji
            let avatarText = String(cardData.avatar || cardData.template_avatar || '⚽');
            avatarText = avatarText.replace(/[\uFE0E\uFE0F]/g, ''); // Remover variation selectors
            
            // Tentar carregar emoji como imagem
            try {
                const emojiUrl = getEmojiImageUrl(avatarText);
                const emojiImage = await loadImage(emojiUrl);
                
                // Desenhar emoji centralizado no círculo
                const emojiSize = avatarR * 1.4; // 140% do raio
                ctx.drawImage(
                    emojiImage, 
                    avatarX - emojiSize / 2, 
                    avatarY - emojiSize / 2, 
                    emojiSize, 
                    emojiSize
                );
            } catch (emojiError) {
                // Fallback: usar iniciais se emoji não carregar
                Logger.debug(`Emoji não carregou para ${avatarText}, usando fallback`);
                const initials = avatarText.length <= 2 
                    ? avatarText.toUpperCase() 
                    : (cardData.player_name || 'UK').substring(0, 2).toUpperCase();
                
                ctx.fillStyle = '#000000';
                ctx.font = 'bold 24px Arial';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(initials, avatarX, avatarY);
            }

            // Nome do jogador
            ctx.fillStyle = '#FFFFFF';
            ctx.font = 'bold 14px Arial';
            ctx.textAlign = 'center';
            const playerName = cardData.player_name || 'Jogador';
            // Truncar nome se muito longo
            const truncatedName = playerName.length > 10 ? playerName.substring(0, 10) + '...' : playerName;
            ctx.fillText(truncatedName, avatarX, avatarY + avatarR + 15);

            // Overall (grande)
            ctx.font = 'bold 36px Arial';
            ctx.fillText(String(cardData.overall_rating || cardData.overall || '70'), avatarX, avatarY + avatarR + 55);

            // Raridade
            ctx.font = 'bold 11px Arial';
            const rarityText = (cardData.rarity || 'BAGRE').toUpperCase();
            const truncatedRarity = rarityText.length > 12 ? rarityText.substring(0, 12) : rarityText;
            ctx.fillText(truncatedRarity, avatarX, avatarY + avatarR + 78);

            // ❌ REMOVIDO: Label da posição (não precisa mais da sombra preta)
        };


        // 🏟️ POSICIONAMENTO TÁTICO CORRETO
        // GK: No gol (bem atrás, esquerda)
        const gkX = 30;
        const gkY = (fieldHeight - cardHeight) / 2;
        await drawMiniCard(gk, gkX, gkY);

        // VL: No meio-campo (centro)
        const vlX = (fieldWidth - cardWidth) / 2;
        const vlY = (fieldHeight - cardHeight) / 2;
        await drawMiniCard(vl, vlX, vlY);

        // PV: Na área adversária (frente, direita)
        const pvX = fieldWidth - cardWidth - 30;
        const pvY = (fieldHeight - cardHeight) / 2;
        await drawMiniCard(pv, pvX, pvY);

        return canvas.toBuffer('image/png');

    } catch (error) {
        console.error('❌ Erro ao gerar layout de campo:', error);
        return null;
    }
}

async function generatePackImage(cards) {
    try {
        const list = (cards || []).filter(Boolean);
        if (list.length === 0) return null;

        const cardWidth = 200;
        const cardHeight = 250;
        const gap = 12;
        const canvas = createCanvas(list.length * cardWidth + (list.length - 1) * gap, cardHeight);
        const ctx = canvas.getContext('2d');

        for (let i = 0; i < list.length; i++) {
            const buffer = await generateSimpleCardImage(list[i]);
            if (!buffer) continue;
            const image = await loadImage(buffer);
            ctx.drawImage(image, i * (cardWidth + gap), 0, cardWidth, cardHeight);
        }

        return canvas.toBuffer('image/png');
    } catch (error) {
        console.error('Erro ao gerar imagem do pacote:', error);
        return null;
    }
}

module.exports = {
    generateSimpleCardImage,
    generatePackImage,
    generateCardImageWithStats,
    generateFieldLayoutImage
};
