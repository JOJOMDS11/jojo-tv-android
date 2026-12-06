const { query } = require('../connection');

// Criar tabela de coleções
async function createColecaoTable() {
    const sql = `
        CREATE TABLE IF NOT EXISTS colecoes (
            id INT AUTO_INCREMENT PRIMARY KEY,
            nome VARCHAR(100) NOT NULL UNIQUE,
            descricao TEXT,
            cor VARCHAR(7) DEFAULT '#FFD700',
            icone VARCHAR(10) DEFAULT '⭐',
            ativa BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    `;
    await query(sql);
}

async function createColecao(nome, descricao = '', cor = '#FFD700', icone = '⭐') {
    const sql = `INSERT INTO colecoes (nome, descricao, cor, icone) VALUES (?, ?, ?, ?)`;
    const result = await query(sql, [nome, descricao, cor, icone]);
    return result.insertId;
}

async function getColecaoById(id) {
    const rows = await query('SELECT * FROM colecoes WHERE id = ?', [id]);
    return rows[0] || null;
}

async function getAllColecoes() {
    return await query('SELECT * FROM colecoes WHERE ativa = TRUE ORDER BY nome');
}

async function updateColecao(id, data) {
    const { nome, descricao, cor, icone } = data;
    const sql = `UPDATE colecoes SET nome = ?, descricao = ?, cor = ?, icone = ? WHERE id = ?`;
    await query(sql, [nome, descricao, cor, icone, id]);
}

async function deleteColecao(id) {
    await query('DELETE FROM colecoes WHERE id = ?', [id]);
}

module.exports = {
    createColecaoTable,
    createColecao,
    getColecaoById,
    getAllColecoes,
    updateColecao,
    deleteColecao
};
