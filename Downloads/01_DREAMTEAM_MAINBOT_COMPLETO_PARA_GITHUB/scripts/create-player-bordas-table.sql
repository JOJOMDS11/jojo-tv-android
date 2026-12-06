-- Script para criar tabela player_bordas automaticamente no Render
-- Execute este script no banco de dados principal

CREATE TABLE IF NOT EXISTS player_bordas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    discord_id VARCHAR(255) NOT NULL,
    cor1 VARCHAR(7) NOT NULL,
    cor2 VARCHAR(7) DEFAULT NULL,
    codigo_resgate VARCHAR(50) UNIQUE NOT NULL,
    resgatada BOOLEAN DEFAULT FALSE,
    data_resgate TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_discord_id (discord_id),
    INDEX idx_codigo (codigo_resgate)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Adicionar coluna borda_id na tabela user_cards se não existir
ALTER TABLE user_cards 
ADD COLUMN IF NOT EXISTS borda_id INT DEFAULT NULL,
ADD FOREIGN KEY IF NOT EXISTS (borda_id) REFERENCES player_bordas(id) ON DELETE SET NULL;

SELECT 'Tabela player_bordas criada com sucesso!' AS status;
