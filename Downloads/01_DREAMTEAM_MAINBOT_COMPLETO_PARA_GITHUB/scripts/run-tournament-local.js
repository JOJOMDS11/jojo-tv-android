// Local runner to execute the /iniciartorneio command logic without Discord.
// It mocks the `interaction` object used by the command so we can observe console output
// and the simulated match realtime edits.

const util = require('util');

async function main() {
    const command = require('../src/commands/iniciartorneio');

    // Simple mock interaction
    const logs = [];
    const mockInteraction = {
        options: {
            getString: (name) => {
                if (name === 'nome') return 'teste'; // tournament name created by simulate-tournament-test.js
                if (name === 'velocidade') return 'rapido';
                return null;
            },
            getFocused: () => ''
        },
        deferReply: async () => {
            console.log('[interaction] deferReply()');
        },
        editReply: async (obj) => {
            console.log('[interaction] editReply:', typeof obj === 'string' ? obj : util.inspect(obj, { depth: 3 }));
            return { id: 'initial-reply' };
        },
        followUp: async (obj) => {
            // Emulate a message object that has an edit method (used for live match updates)
            const content = obj?.content || (obj?.embeds ? obj.embeds.map(e => (e.title || e.description)).join('\n') : '');
            console.log('[interaction] followUp ->', content);

            const message = {
                id: Math.random().toString(36).slice(2, 9),
                edit: async (params) => {
                    const title = params?.embeds?.[0]?.title || params?.content || 'edited';
                    console.log(`[message ${message.id}] edit ->`, title);
                }
            };
            return message;
        }
    };

    try {
        // Ensure DB connection is established like the other scripts do
        const { connectDB } = require('../src/database/connection');
        await connectDB();

        await command.execute(mockInteraction);
        console.log('Runner finished.');
    } catch (e) {
        console.error('Runner error:', e);
        process.exit(1);
    }
}

main();
