/**
 * marvis-lead-tools guard.
 *
 * The PTC root exposes every inherited host tool as an SDK binding. This Host
 * plugin narrows the inherited surface for Agents composed under the
 * `marvis-lead` preset so that the only inherited tools are the six Marvis
 * bridge tools; the preset's own tools (run_code, fs, terminal, web, todo,
 * skills, etc.) stay available because a scope's own registrations are exempt
 * from the mask.
 *
 * If the Marvis switch is OFF, the bridge tools are not registered yet and
 * `tools.restrict({ allow })` rejects unknown names. In that case the guard
 * retries when the tool registry changes; meanwhile the preset stays usable
 * (and the persona tells the model to ask the user to turn the bridge on).
 */
export const name = 'marvis-lead-guard';
export const inject = ['tools', 'agents', 'agentPresets'];

const PRESET_ID = 'marvis-lead';
import { activeProviderToolNames } from './providers.js';

// Inherited tools this preset keeps visible in the PTC SDK:
// - every tool contributed by an enabled worker provider (currently Marvis);
// - preset tools mounted by cordis.patch.yml (Windows preset: no bash).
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
const ALLOWED_TOOLS = [...new Set([...PRESET_TOOLS, ...activeProviderToolNames()])].sort();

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

  const ensure = (agent) => {
    if (masks.has(agent) || pending.has(agent) || !isLead(agent)) return;
    pending.add(agent);
    try {
      const dispose = agent.ctx.tools.restrict({ allow: ALLOWED_TOOLS });
      masks.set(agent, dispose);
      warnings.delete(agent);
    } catch (error) {
      // Expected while the Marvis bridge is OFF (tools not registered yet).
      const message = String((error && error.message) || error);
      if (warnings.get(agent) !== message) {
        warnings.set(agent, message);
        console.warn('[marvis-lead-guard] 暂未应用 Marvis 工具过滤：' + message);
      }
    } finally {
      pending.delete(agent);
    }
  };

  const release = (agent) => {
    const dispose = masks.get(agent);
    masks.delete(agent);
    warnings.delete(agent);
    if (typeof dispose === 'function') {
      try {
        dispose();
      } catch (error) {
        console.warn('[marvis-lead-guard] 解除工具过滤失败：' + String((error && error.message) || error));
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
      if (isLead(agent)) ensure(agent);
      else if (masks.has(agent) || warnings.has(agent)) release(agent);
    }
  };

  ctx.on('agent/created', ({ agent }) => { ensure(agent); }, { global: true });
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
