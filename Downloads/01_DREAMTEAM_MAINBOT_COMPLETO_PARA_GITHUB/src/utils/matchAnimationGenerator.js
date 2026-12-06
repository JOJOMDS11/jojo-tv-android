const { createCanvas, loadImage } = require('@napi-rs/canvas');
const GIFEncoder = require('gif-encoder-2');
const Logger = require('./logger');
const path = require('path');

/**
 * 🎮 GERADOR DE ANIMAÇÃO DE PARTIDA DE HAXBALL
 * Cria um GIF animado mostrando a partida em tempo real
 */

// Configurações da animação
const FIELD_WIDTH = 500; // Reduzido novamente
const FIELD_HEIGHT = 280; // Reduzido novamente
const BALL_RADIUS = 4; // MUITO menor - estilo Haxball!
const PLAYER_RADIUS = 10;
const BALL_COLOR = '#B917FF'; // Roxo da bola
const FPS = 6; // 6 fps
const TOTAL_FRAMES = 24; // 4 segundos

/**
 * Simula física básica de Haxball
 */
class HaxballPhysics {
    constructor() {
        this.ball = { x: FIELD_WIDTH / 2, y: FIELD_HEIGHT / 2, vx: 0, vy: 0 };
        this.scored = false;
        this.scoringTeam = null;
    }

    update() {
        // Atualizar posição da bola
        this.ball.x += this.ball.vx;
        this.ball.y += this.ball.vy;

        // Fricção (Haxball tem muita fricção)
        this.ball.vx *= 0.96;
        this.ball.vy *= 0.96;

        // ⚽ HAXBALL: Bola quica nas paredes superior/inferior
        if (this.ball.y - BALL_RADIUS <= 0 || this.ball.y + BALL_RADIUS >= FIELD_HEIGHT) {
            this.ball.vy *= -0.9; // Quica bem
            this.ball.y = Math.max(BALL_RADIUS, Math.min(FIELD_HEIGHT - BALL_RADIUS, this.ball.y));
        }

        // 🥅 GOLS: Verificar área do gol (apenas no centro das traves)
        const goalY = FIELD_HEIGHT / 2;
        const goalHeight = 80; // Reduzido - gol menor estilo Haxball

        // Gol esquerdo (time 2 marca)
        if (this.ball.x - BALL_RADIUS <= 0) {
            if (Math.abs(this.ball.y - goalY) < goalHeight / 2) {
                this.scored = true;
                this.scoringTeam = 2;
                return;
            } else {
                // Bateu na trave/parede - QUICA
                this.ball.vx *= -0.9;
                this.ball.x = BALL_RADIUS;
            }
        }

        // Gol direito (time 1 marca)
        if (this.ball.x + BALL_RADIUS >= FIELD_WIDTH) {
            if (Math.abs(this.ball.y - goalY) < goalHeight / 2) {
                this.scored = true;
                this.scoringTeam = 1;
                return;
            } else {
                // Bateu na trave/parede - QUICA
                this.ball.vx *= -0.9;
                this.ball.x = FIELD_WIDTH - BALL_RADIUS;
            }
        }
    }

    kickBall(fromX, fromY, power) {
        const dx = this.ball.x - fromX;
        const dy = this.ball.y - fromY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        
        if (dist < PLAYER_RADIUS + BALL_RADIUS + 5) {
            this.ball.vx = (dx / dist) * power;
            this.ball.vy = (dy / dist) * power;
        }
    }
}

/**
 * Classe para representar um jogador na animação
 * STATS INFLUENCIAM NO JOGO!
 */
class Player {
    constructor(teamId, position, initialX, initialY, card) {
        this.teamId = teamId;
        this.position = position; // 'GK', 'VL', 'PV'
        this.x = initialX;
        this.y = initialY;
        this.card = card; // Dados da carta (avatar, borda, stats, etc)
        this.hasKicked = false;
        
        // 📊 STATS EXTRAÍDAS DA CARTA
        this.overall = card?.overall_rating || 70;
        this.speed = this.getStatValue('drible') / 20; // Velocidade baseada em drible
        this.shootPower = this.getStatValue('finalizacao') / 10;
        this.defense = this.getStatValue('defesa') / 100;
        this.aggressiveness = position === 'PV' ? 0.9 : position === 'VL' ? 0.6 : 0.3;
    }

    getStatValue(statName) {
        try {
            if (this.card?.stats && typeof this.card.stats === 'object') {
                return this.card.stats[statName] || 60;
            }
        } catch (e) {}
        return 60; // Default
    }

    update(ballX, ballY) {
        // IA baseada em POSIÇÃO e STATS
        let targetX = this.x;
        let targetY = this.y;

        if (this.position === 'GK') {
            // Goleiro: ficar na linha do gol, seguir Y da bola
            targetX = this.teamId === 1 ? 80 : FIELD_WIDTH - 80;
            targetY = ballY;
        } else if (this.position === 'VL') {
            // Volante: meio-campo, ajudar na defesa e ataque
            const midX = this.teamId === 1 ? FIELD_WIDTH * 0.35 : FIELD_WIDTH * 0.65;
            targetX = ballX < FIELD_WIDTH / 2 ? midX - 50 : midX + 50;
            targetY = ballY;
        } else if (this.position === 'PV') {
            // Pivô: agressivo, sempre perto da bola
            targetX = ballX;
            targetY = ballY;
        }

        // Movimentar em direção ao target (velocidade baseada em stats)
        const dx = targetX - this.x;
        const dy = targetY - this.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist > 5) {
            this.x += (dx / dist) * this.speed * this.aggressiveness;
            this.y += (dy / dist) * this.speed * this.aggressiveness;
        }

        // Manter dentro do campo
        this.x = Math.max(PLAYER_RADIUS, Math.min(FIELD_WIDTH - PLAYER_RADIUS, this.x));
        this.y = Math.max(PLAYER_RADIUS, Math.min(FIELD_HEIGHT - PLAYER_RADIUS, this.y));
    }

    canKick(ballX, ballY) {
        const dx = ballX - this.x;
        const dy = ballY - this.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        return dist < PLAYER_RADIUS + BALL_RADIUS + 5;
    }
}

/**
 * Gera a animação completa da partida
 */
async function generateMatchAnimation(matchData) {
    try {
        const { team1Cards, team2Cards, matchResult, homeEmoji, awayEmoji } = matchData;

        // Criar encoder de GIF
        const encoder = new GIFEncoder(FIELD_WIDTH, FIELD_HEIGHT, 'neuquant');
        encoder.start();
        encoder.setDelay(1000 / FPS); // Delay entre frames
        encoder.setQuality(20); // Aumentado de 10 para reduzir tamanho (1-30, menor = melhor qualidade)
        encoder.setRepeat(0); // 0 = loop infinito

        // Carregar imagem de fundo
        let fieldBg = null;
        try {
            const fieldBgPath = path.join(__dirname, '../../assets/images/haxball_campo.png');
            fieldBg = await loadImage(fieldBgPath);
        } catch (err) {
            Logger.warn('Fundo do campo Haxball não encontrado');
        }

        // Inicializar física
        const physics = new HaxballPhysics();

        // Criar jogadores (3v3) COM POSIÇÕES CORRETAS
        const team1Players = [
            new Player(1, 'GK', 80, FIELD_HEIGHT / 2, team1Cards.gk),
            new Player(1, 'VL', FIELD_WIDTH * 0.35, FIELD_HEIGHT / 2 - 60, team1Cards.vl),
            new Player(1, 'PV', FIELD_WIDTH * 0.5, FIELD_HEIGHT / 2 + 60, team1Cards.pv)
        ];

        const team2Players = [
            new Player(2, 'GK', FIELD_WIDTH - 80, FIELD_HEIGHT / 2, team2Cards.gk),
            new Player(2, 'VL', FIELD_WIDTH * 0.65, FIELD_HEIGHT / 2 + 60, team2Cards.vl),
            new Player(2, 'PV', FIELD_WIDTH * 0.5, FIELD_HEIGHT / 2 - 60, team2Cards.pv)
        ];

        // Função para desenhar um frame
        const drawFrame = async (frameNumber) => {
            const canvas = createCanvas(FIELD_WIDTH, FIELD_HEIGHT);
            const ctx = canvas.getContext('2d');

            // Desenhar fundo
            if (fieldBg) {
                ctx.drawImage(fieldBg, 0, 0, FIELD_WIDTH, FIELD_HEIGHT);
            } else {
                // Gradiente verde como fallback
                const gradient = ctx.createLinearGradient(0, 0, 0, FIELD_HEIGHT);
                gradient.addColorStop(0, '#2a5f3a');
                gradient.addColorStop(1, '#1a4a2a');
                ctx.fillStyle = gradient;
                ctx.fillRect(0, 0, FIELD_WIDTH, FIELD_HEIGHT);
            }

            // Desenhar jogadores do time 1 (vermelho)
            for (const player of team1Players) {
                drawPlayer(ctx, player, '#FF3333');
            }

            // Desenhar jogadores do time 2 (azul)
            for (const player of team2Players) {
                drawPlayer(ctx, player, '#3333FF');
            }

            // ⚽ Desenhar bola (COR SÓLIDA sem sombra)
            ctx.fillStyle = BALL_COLOR;
            ctx.beginPath();
            ctx.arc(physics.ball.x, physics.ball.y, BALL_RADIUS, 0, Math.PI * 2);
            ctx.fill();
            
            // Borda preta fina para destacar
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 1;
            ctx.stroke();

            // Se marcou gol, mostrar celebração
            if (physics.scored) {
                ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
                ctx.fillRect(0, FIELD_HEIGHT / 2 - 60, FIELD_WIDTH, 120);
                
                ctx.fillStyle = physics.scoringTeam === 1 ? '#FF3333' : '#3333FF';
                ctx.font = 'bold 80px Arial';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('GOOOOOL!', FIELD_WIDTH / 2, FIELD_HEIGHT / 2);
            }

            // 📺 PLACAR ESTILO GLOBO (MINIMALISTA)
            // Calcular tempo da partida (em minutos:segundos)
            const totalSeconds = Math.floor((frameNumber / FPS));
            const minutes = Math.floor(totalSeconds / 60);
            const seconds = totalSeconds % 60;
            const timeString = `${minutes}:${seconds.toString().padStart(2, '0')}`;
            
            // Fundo semi-transparente compacto
            ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
            ctx.fillRect(FIELD_WIDTH / 2 - 45, 5, 90, 22);
            
            // Score atual
            const score1 = physics.scoringTeam === 1 ? 1 : 0;
            const score2 = physics.scoringTeam === 2 ? 1 : 0;
            
            // Emoji home (esquerda)
            const team1Emoji = homeEmoji || '🏠';
            ctx.font = '14px Arial';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(team1Emoji, FIELD_WIDTH / 2 - 30, 16);
            
            // Placar central
            ctx.fillStyle = '#FFFFFF';
            ctx.font = 'bold 14px Arial';
            ctx.fillText(`${score1}-${score2}`, FIELD_WIDTH / 2, 16);
            
            // Emoji away (direita)
            const team2Emoji = awayEmoji || '✈️';
            ctx.fillText(team2Emoji, FIELD_WIDTH / 2 + 30, 16);
            
            // Tempo embaixo do placar
            ctx.font = '10px Arial';
            ctx.fillStyle = '#FFD700';
            ctx.fillText(timeString, FIELD_WIDTH / 2, 28);

            return canvas;
        };

        const drawPlayer = (ctx, player, color) => {
            // Círculo do jogador
            ctx.fillStyle = color;
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(player.x, player.y, PLAYER_RADIUS, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Borda customizada se tiver
            if (player.card?.borda_cor1 && player.card?.borda_cor2) {
                const gradient = ctx.createLinearGradient(
                    player.x - PLAYER_RADIUS, 
                    player.y - PLAYER_RADIUS, 
                    player.x + PLAYER_RADIUS, 
                    player.y + PLAYER_RADIUS
                );
                gradient.addColorStop(0, player.card.borda_cor1);
                gradient.addColorStop(1, player.card.borda_cor2);
                ctx.strokeStyle = gradient;
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.arc(player.x, player.y, PLAYER_RADIUS + 2, 0, Math.PI * 2);
                ctx.stroke();
            }

            // Avatar/iniciais
            if (player.card?.avatar || player.card?.player_name) {
                ctx.fillStyle = '#FFFFFF';
                ctx.font = 'bold 10px Arial';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                const text = player.card.avatar 
                    ? String(player.card.avatar).substring(0, 2)
                    : player.card.player_name.substring(0, 2).toUpperCase();
                ctx.fillText(text, player.x, player.y);
            }
        };

        // Gerar frames
        let goalFrame = -1;

        for (let frame = 0; frame < TOTAL_FRAMES; frame++) {
            // Atualizar jogadores
            for (const player of [...team1Players, ...team2Players]) {
                player.update(physics.ball.x, physics.ball.y);
            }

            // 🎯 SISTEMA DE CHUTE BASEADO EM STATS
            // Qualquer jogador próximo pode chutar
            for (const player of [...team1Players, ...team2Players]) {
                if (player.canKick(physics.ball.x, physics.ball.y) && !player.hasKicked) {
                    // Potência do chute baseada na finalização
                    const power = player.shootPower * (10 + Math.random() * 5);
                    physics.kickBall(player.x, player.y, power);
                    player.hasKicked = true;
                    
                    // Resetar hasKicked após alguns frames
                    setTimeout(() => { player.hasKicked = false; }, 500);
                }
            }

            // Atualizar física
            physics.update();

            // Se marcou gol, registrar frame
            if (physics.scored && goalFrame === -1) {
                goalFrame = frame;
            }

            // Desenhar frame
            const canvas = await drawFrame(frame);
            encoder.addFrame(canvas.getContext('2d'));

            // Se marcou gol, manter celebração por alguns frames extras
            if (goalFrame !== -1 && frame - goalFrame < 10) {
                // Manter mesmo frame
            }
        }

        encoder.finish();
        const buffer = encoder.out.getData();

        Logger.info(`✅ Animação gerada: ${buffer.length} bytes`);
        return buffer;

    } catch (error) {
        Logger.error('❌ Erro ao gerar animação da partida:', error);
        return null;
    }
}

module.exports = {
    generateMatchAnimation
};
