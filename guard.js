/**
 * marvis-lead-tools guard (Marvis 插件隔离).
 *
 * The PTC root exposes every inherited host tool as an SDK binding. This Host
 * plugin keeps the worker bridge tools (currently the six Marvis tools) callable
 * only for Agents composed under the `marvis-lead` preset:
 * - lead Agent: restrict the inherited surface to preset tools + provider tools;
 * - every other Agent: deny only the provider bridge tools, leaving all other
 *   normal tools available.
 *
 * A scope's own registrations are exempt from its restrictions, so the preset's
 * own tools stay visible. If the Marvis switch is OFF, the provider tools are not
 * registered yet; `restrict({ allow })` rejects unknown names, so the guard
 * retries allow-list application when the tool registry changes.
 */
export const name = 'marvis-lead-guard';
export const inject = ['tools', 'agents', 'agentPresets'];

const PRESET_ID = 'marvis-lead';
import { activeProviderToolNames } from './providers.js';

// Tools contributed by enabled worker providers (currently Marvis).
const PROVIDER_TOOLS = activeProviderToolNames();

// Preset tools mounted by cordis.patch.yml (Windows preset: no bash).
const PRESET_TOOLS = [
  'apply_patch',
  'ask_user_question',
  'create_goal',
  'document_convert',
  'document_recalculate',
  'document_render',
  'edit',
  'get_goal',
  'glob',
  'grep',
  'job_kill',
  'job_list',
  'job_output',
  'present',
  'pwsh',
  'read',
  'read_image',
  'skill',
  'todo_write',
  'update_goal',
  'web_fetch',
  'web_search',
  'write',
];
const ALLOWED_TOOLS = [...new Set([...PRESET_TOOLS, ...PROVIDER_TOOLS])].sort();

export function apply(ctx) {
  /** @type {Map<object, () => void>} */
  const masks = new Map();
  /** @type {Set<object>} */
  const pending = new Set();
  /** @type {Map<object, string>} */
  const warnings = new Map();

  const isLead = (agent) => {
    try {
      const compositions = ctx.agentPresets.inspectCompositions(agent.ctx);
      return compositions.some((composition) => composition.id === PRESET_ID);
    } catch {
      return false;
    }
  };

  const applyMask = (agent, kind) => {
    pending.add(agent);
    try {
      const filter = kind === 'allow'
        ? { allow: ALLOWED_TOOLS }
        : { deny: PROVIDER_TOOLS };
      const dispose = agent.ctx.tools.restrict(filter);
      masks.set(agent, { dispose, kind });
      warnings.delete(agent);
    } catch (error) {
      const message = String((error && error.message) || error);
      if (warnings.get(agent) !== message) {
        warnings.set(agent, message);
        console.warn('[marvis-lead-guard] 暂未应用工具隔离：' + message);
      }
    } finally {
      pending.delete(agent);
    }
  };

  const release = (agent, clearWarning = true) => {
    const entry = masks.get(agent);
    masks.delete(agent);
    if (clearWarning) warnings.delete(agent);
    if (entry && typeof entry.dispose === 'function') {
      try {
        entry.dispose();
      } catch (error) {
        console.warn('[marvis-lead-guard] 解除工具隔离失败：' + String((error && error.message) || error));
      }
    }
  };

  const refresh = () => {
    let agents;
    try {
      agents = ctx.agents.list();
    } catch {
      return;
    }
    for (const agent of agents) {
      const kind = isLead(agent) ? 'allow' : 'deny';
      const current = masks.get(agent);
      if (current && current.kind === kind) continue;
      release(agent, false);
      applyMask(agent, kind);
    }
  };

  ctx.on('agent/created', () => { refresh(); }, { global: true });
  ctx.on('agent/disposed', ({ agent }) => { release(agent); }, { global: true });
  ctx.on('agent-preset/selected', () => { refresh(); }, { global: true });
  ctx.on('tools/change', refresh, { global: true });
  ctx.effect(() => {
    refresh();
    return () => {
      for (const agent of [...masks.keys()]) release(agent);
      warnings.clear();
    };
  }, 'marvis-lead-guard: tool masks');
}
