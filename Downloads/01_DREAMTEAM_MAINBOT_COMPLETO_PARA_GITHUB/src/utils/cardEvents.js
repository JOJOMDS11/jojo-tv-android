const { EventEmitter } = require('events');

// Avisa quem estiver "ouvindo" (ex.: listas abertas do /minhascartas) que a coleção
// de um jogador mudou (carta ganha, vendida, transferida...). Os avisos são agrupados
// (debounce) para que uma venda em massa gere uma única atualização.
const emitter = new EventEmitter();
emitter.setMaxListeners(0);

const DEBOUNCE_MS = 2000;
const timers = new Map();

function notifyCardsChanged(...userIds) {
    for (const raw of userIds.flat()) {
        if (!raw) continue;
        const userId = String(raw);
        clearTimeout(timers.get(userId));
        timers.set(userId, setTimeout(() => {
            timers.delete(userId);
            try { emitter.emit('changed', userId); } catch (err) {
                console.warn('[cardEvents] listener falhou:', err && err.message ? err.message : err);
            }
        }, DEBOUNCE_MS));
    }
}

function onCardsChanged(listener) {
    emitter.on('changed', listener);
}

module.exports = { notifyCardsChanged, onCardsChanged };
