const { query } = require('../database/connection');
const { convertAvatar } = require('../utils/emojiConverter');

async function migrateAvatars() {
    console.log('🔄 Migrando avatares...');
    
    // Atualizar templates
    const templates = await query('SELECT * FROM player_templates');
    for (const t of templates) {
        const newAvatar = convertAvatar(t.avatar);
        if (newAvatar !== t.avatar) {
            await query('UPDATE player_templates SET avatar = ? WHERE id = ?', [newAvatar, t.id]);
            console.log(`✅ Template ${t.name}: ${t.avatar} → ${newAvatar}`);
        }
    }
    
    // Atualizar cartas
    const cards = await query('SELECT * FROM cards');
    for (const c of cards) {
        const newAvatar = convertAvatar(c.avatar);
        if (newAvatar !== c.avatar) {
            await query('UPDATE cards SET avatar = ? WHERE id = ?', [newAvatar, c.id]);
            console.log(`✅ Carta ${c.id}: ${c.avatar} → ${newAvatar}`);
        }
    }
    
    console.log('✅ Migração concluída!');
}

// Executar se chamado diretamente
if (require.main === module) {
    migrateAvatars().then(() => process.exit(0)).catch(err => {
        console.error(err);
        process.exit(1);
    });
}

module.exports = { migrateAvatars };
