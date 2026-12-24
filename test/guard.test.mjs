import assert from 'node:assert/strict';
import { apply } from '../guard.js';
import { PROVIDERS, activeProviderToolNames, chooseProvider, mergeProviderState } from '../providers.js';

// Preset tools + every enabled provider's bridge tools.
const MARVIS = [
  'apply_patch', 'ask_user_question', 'create_goal', 'document_convert', 'document_recalculate',
  'document_render', 'edit', 'get_goal', 'glob', 'grep', 'job_kill', 'job_list', 'job_output',
  'present', 'pwsh', 'read', 'read_image', 'skill', 'todo_write', 'update_goal', 'web_fetch',
  'web_search', 'write',
  ...activeProviderToolNames(),
];

function makeHarness() {
  const listeners = new Map();
  const cleanups = [];
  const agents = [];
  const restrictions = [];
  const disposers = [];
  let allowOffered = true;
  let warnings = 0;
  const ctx = {
    agentPresets: {
      inspectCompositions(agentCtx) {
        return [{ id: agentCtx.preset }];
      },
    },
    agents: { list: () => agents },
    tools: {},
    on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(handler);
    },
    effect(fn) {
      const cleanup = fn();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
    },
  };
  const addAgent = (preset) => {
    const agent = {
      preset,
      ctx: {
        preset,
        tools: {
          restrict(filter) {
            if (!allowOffered) throw new Error('tools.restrict() names unknown inherited tools "marvis_status"');
            const entry = { agent, filter, disposed: false };
            restrictions.push(entry);
            return () => { entry.disposed = true; };
          },
        },
      },
    };
    agents.push(agent);
    return agent;
  };
  const emit = (event, payload) => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  };
  return {
    ctx, agents, restrictions, addAgent, emit,
    setAllowOffered(v) { allowOffered = v; },
    warn() { warnings += 1; },
    get warnings() { return warnings; },
    disposeAll() { for (const c of cleanups) c(); },
  };
}

// 1. Lead gets allow-list; every other preset gets a deny-only Marvis mask.
{
  const h = makeHarness();
  const lead = h.addAgent('marvis-lead');
  const other = h.addAgent('ptc');
  apply(h.ctx);
  assert.equal(h.restrictions.length, 2);
  assert.deepEqual([...h.restrictions[0].filter.allow].sort(), [...MARVIS].sort());
  assert.equal(h.restrictions[0].agent, lead);
  assert.deepEqual([...h.restrictions[1].filter.deny].sort(), activeProviderToolNames());
  assert.equal(h.restrictions[1].agent, other);
  assert.equal(h.restrictions[1].filter.allow, undefined, 'other agents keep their normal tools');
  // A tools/change refresh must not stack a second mask.
  h.emit('tools/change');
  assert.equal(h.restrictions.length, 2);
  // Disposing the agent releases its mask.
  h.emit('agent/disposed', { agent: lead });
  assert.equal(h.restrictions[0].disposed, true);
  h.disposeAll();
}

// 2. New agent created after load is restricted; preset switch releases the mask.
{
  const h = makeHarness();
  apply(h.ctx);
  const lead = h.addAgent('marvis-lead');
  h.emit('agent/created', { agent: lead });
  assert.equal(h.restrictions.length, 1);
  h.emit('agent-preset/selected', 's1', 'standard');
  lead.preset = 'standard';
  lead.ctx.preset = 'standard';
  h.emit('tools/change');
  assert.equal(h.restrictions[0].disposed, true);
  // Selecting marvis-lead again on the still-live agent reapplies fresh.
  lead.preset = 'marvis-lead';
  lead.ctx.preset = 'marvis-lead';
  h.emit('agent-preset/selected', 's1', 'marvis-lead');
  assert.equal(h.restrictions.length, 3);
  h.disposeAll();
  assert.equal(h.restrictions.every((r) => r.disposed), true);
}

// 3. Marvis bridge OFF: restriction rejects unknown names; retried after tools/change.
{
  const h = makeHarness();
  h.setAllowOffered(false);
  const lead = h.addAgent('marvis-lead');
  const warn = console.warn;
  console.warn = () => h.warn();
  try {
    apply(h.ctx);
    assert.equal(h.restrictions.length, 0);
    assert.equal(h.warnings, 1);
    h.emit('tools/change');
    assert.equal(h.warnings, 1, 'same failure must not spam warnings');
    h.setAllowOffered(true);
    h.emit('tools/change');
    assert.equal(h.restrictions.length, 1);
    assert.equal(h.restrictions[0].agent, lead);
    h.disposeAll();
  } finally {
    console.warn = warn;
  }
}

// 4. Provider registry exposes Marvis tools and routes by capability/quota.
{
  assert.deepEqual(activeProviderToolNames().sort(), [
    'marvis_ask', 'marvis_launch', 'marvis_new_chat', 'marvis_read', 'marvis_send', 'marvis_status',
  ]);
  const byCapability = chooseProvider({ capabilities: ['desktop-ui'] }, {});
  assert.equal(byCapability.providerId, 'marvis');
  const unknown = chooseProvider({}, {});
  assert.equal(unknown.providerId, 'marvis');
  assert.equal(unknown.quotaKnown, false);
  const known = chooseProvider({}, { marvis: { remaining: 12, source: 'manual' } });
  assert.equal(known.quotaKnown, true);
  const merged = mergeProviderState('marvis', { remaining: 12, source: 'api' });
  assert.equal(merged.remaining, 12);
  assert.equal(merged.source, 'api');
  assert.ok(merged.observedAt);
}

console.log('guard.test.mjs: all checks passed');
