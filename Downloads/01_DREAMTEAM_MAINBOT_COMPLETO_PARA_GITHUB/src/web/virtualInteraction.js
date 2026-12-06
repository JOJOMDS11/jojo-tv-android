'use strict';
// Adaptador servidor -> comandos oficiais. Não simula regras, apenas a interface de resposta Discord.
const { EventEmitter } = require('events');

function sanitizePayload(input) {
  const data = typeof input === 'string' ? { content: input } : (input || {});
  const embeds = (data.embeds || []).slice(0, 8).map(e => {
    try { return typeof e.toJSON === 'function' ? e.toJSON() : JSON.parse(JSON.stringify(e)); }
    catch { return {}; }
  }).map(e => ({
    title: String(e.title || '').slice(0, 256),
    description: String(e.description || '').slice(0, 4096),
    color: e.color || null,
    fields: (e.fields || []).slice(0, 25).map(f => ({ name: String(f.name || '').slice(0, 256), value: String(f.value || '').slice(0, 1024) })),
    footer: e.footer?.text ? String(e.footer.text).slice(0, 2048) : null
  }));
  const components = (data.components || []).slice(0, 5).flatMap(row => {
    try { const json = typeof row.toJSON === 'function' ? row.toJSON() : row;
      return (json.components || []).flatMap(c => {
        if (c.disabled || !c.custom_id) return [];
        if (c.type === 2) return [{ id: c.custom_id, type: 'button', label: String(c.label || 'Selecionar').slice(0, 80), values: [] }];
        if (c.type === 3) return [{ id: c.custom_id, type: 'select', label: String(c.placeholder || 'Escolha uma opção').slice(0, 100), min: Number(c.min_values || 1), max: Number(c.max_values || 1), values: (c.options || []).map(o => ({ label: String(o.label || '').slice(0, 100), value: String(o.value || '').slice(0, 100), description: String(o.description || '').slice(0, 100) })) }];
        return []; // menus com entradas variáveis não são aceitos via API nesta versão
      });
    } catch { return []; }
  });
  return { content: String(data.content || '').slice(0, 3000), embeds, components, ephemeral: !!data.ephemeral };
}

function createVirtualInteraction({ user, id, subcommand = null, integer = null, customId = null, values = [], publish, originalMessage = null, client = null, onAwait = null, guildId = null }) {
  let main = null;
  const makeMessage = () => ({
    get embeds() { return main?.embeds || []; },
    edit: async payload => send(payload, 'edit'),
    awaitMessageComponent: opts => onAwait ? onAwait(opts) : Promise.reject(new Error('Coletor indisponível no painel web')),
    createMessageComponentCollector: () => {
      const c = new EventEmitter(); c.stop = () => c.emit('end'); return c;
    }
  });
  const send = async (payload, kind = 'edit') => {
    const view = sanitizePayload(payload);
    if (kind === 'followUp') await publish(view, 'extra');
    else { main = view; await publish(view, 'main'); }
    return makeMessage();
  };
  return {
    id: String(id || ''),
    user: { id: String(user.id), username: String(user.username || 'Jogador'), tag: String(user.username || 'Jogador') },
    guildId,
    client,
    get channel() { return { send: p => send(p, 'followUp') }; },
    get message() { return originalMessage || makeMessage(); },
    options: { getSubcommand: () => subcommand, getInteger: () => integer, getUser: () => null },
    customId, values,
    deferred: false, replied: false,
    isButton: () => !!customId && !values.length,
    isStringSelectMenu: () => !!customId && !!values.length,
    async deferReply() { this.deferred = true; },
    async deferUpdate() { this.deferred = true; },
    async reply(payload) { this.replied = true; return send(payload, 'edit'); },
    async editReply(payload) { this.replied = true; return send(payload, 'edit'); },
    async followUp(payload) { return send(payload, 'followUp'); },
    async update(payload) { this.replied = true; return send(payload, 'edit'); },
    async deleteReply() { main = null; await publish({ content:'', embeds:[], components:[] }, 'main'); },
    async fetchReply() { return makeMessage(); }
  };
}
module.exports = { createVirtualInteraction, sanitizePayload };
