-- HOTFIX DreamTeam: informação confiável da mudança de posição (legado permanece NULL).
BEGIN;
ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS position_changed BOOLEAN DEFAULT NULL;
ALTER TABLE borda_codes ADD COLUMN IF NOT EXISTS exclusivo_card_id INTEGER;
COMMIT;
-- NÃO atualiza automaticamente a KNK #965 ou outras cartas antigas.
-- Execute `node scripts/repair-knk-965.js` APENAS após confirmar no banco ausência de cosméticos.
