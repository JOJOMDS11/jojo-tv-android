#!/usr/bin/env python3
"""Liga o matchLog nos 3 comandos do bot. Rode na RAIZ do bot:  python3 aplicar_ganchos.py
Seguro rodar 2x (não duplica). Antes: copie src/utils/matchLog.js para o bot."""
import sys, os
def patch(path, anchor, add):
    s = open(path, encoding='utf-8').read()
    if "utils/matchLog" in s:
        print("já aplicado:", path); return
    if s.count(anchor) != 1:
        sys.exit(f"ERRO: âncora não encontrada exatamente 1x em {path} (achei {s.count(anchor)}). Me avise.")
    open(path, 'w', encoding='utf-8').write(s.replace(anchor, anchor + add))
    print("ok:", path)

if not os.path.isdir('src/commands'): sys.exit("Rode na raiz do bot (onde fica a pasta src).")

patch('src/commands/desafiar.js',
"\t\t\t\tconst score2 = (result && result.score) ? Number(result.score.team2) || 0 : 0;\n",
"""
\t\t\t\t// 📊 Registro detalhado para o painel (nunca interrompe a partida)
\t\t\t\trequire('../utils/matchLog').logMatch({
\t\t\t\t\tkind: 'desafiar', cards1: team1Cards, cards2: team2Cards, result,
\t\t\t\t\tname1: challengerTeam.name, name2: challengedTeam.name,
\t\t\t\t\tp1Id: challengerTeam.owner_discord_id, p2Id: challengedTeam.owner_discord_id,
\t\t\t\t\tcoach1: bonuses1.coach, coach2: bonuses2.coach, sponsor1: bonuses1.sponsor, sponsor2: bonuses2.sponsor,
\t\t\t\t\tstyle1: bonuses1.estilo, style2: bonuses2.estilo, durationSeconds: DESAFIAR_DURATION_SECONDS
\t\t\t\t});
""")

patch('src/commands/amistoso.js',
"            const scoreBot = Number(result.score.team2);\n",
"""
            // 📊 Registro detalhado para o painel (nunca interrompe a partida)
            require('../utils/matchLog').logMatch({
                kind: 'amistoso', cards1: userCards, cards2: botCards, result,
                name1: userTeamName, name2: botName, p1Id: interaction.user.id, p2Id: null,
                coach1: userCoach, coach2: botCoach, sponsor1: userSponsor, sponsor2: botSponsor,
                style1: userEstiloId, style2: botCards.estilo, durationSeconds: AMISTOSO_DURATION_SECONDS
            });
""")

patch('src/commands/torre.js',
"        const scoreBot = Number(result.score && result.score.team2) || 0;\n",
"""
        // 📊 Registro detalhado para o painel (nunca interrompe a partida)
        require('../utils/matchLog').logMatch({
            kind: 'arena', cards1: userCards, cards2: botCards, result,
            name1: userTeamName, name2: botName, p1Id: discordId, p2Id: null,
            coach1: userCoach, coach2: builtBot.botCoach, sponsor1: userSponsor, sponsor2: botSponsorRows,
            style1: userEstiloId, style2: botCards.estilo, durationSeconds: duration,
            meta: {
                floor, is_boss: isBossFloor(floor), ascension: ascensionLevel, rematch: !!isChallengeRematch,
                relics: activeEquippedRelics, buff: (parseTowerJson(progressState.active_buff, {}) || {}).code || null, effects: roguelikeEffects.applied || [],
                contract: activeContract ? (activeContract.code || activeContract.id || null) : null,
                pressure: Number(builtBot.pressure) || 0, difficulty: Number(builtBot.multiplier) || null
            }
        });
""")
