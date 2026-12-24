/**
 * Worker provider registry for the DSH 主控 plugin.
 *
 * Marvis is the first implemented adapter. Future adapters (WorkBuddy、豆包、
 * 千问、zcode 等) implement the same shape and add their tool names here so the
 * Host guard and the DSH persona can discover them without code changes in the
 * preset itself.
 *
 * Each provider declares:
 * - tools: the bridge tool names it contributes to the PTC SDK;
 * - capabilities: what kinds of work it can do (used for routing);
 * - quota: how DSH should reason about remaining account/token quota;
 * - sessionPolicy: how many concurrent conversations it supports.
 *
 * DSH keeps a per-workspace provider-state file (`.worker-lead/providers.json`)
 * with observed/estimated quota. `source: 'unknown'` means the bridge does not
 * expose a quota API yet; do not invent numbers.
 */

export const PROVIDERS = Object.freeze({
  marvis: {
    id: 'marvis',
    name: '本机 Marvis',
    type: 'marvis',
    enabled: true,
    tools: {
      status: 'marvis_status',
      launch: 'marvis_launch',
      newChat: 'marvis_new_chat',
      send: 'marvis_send',
      ask: 'marvis_ask',
      read: 'marvis_read',
    },
    capabilities: ['desktop-ui', 'web-search', 'file-ops', 'code', 'self-test', 'local-software'],
    quota: {
      source: 'unknown', // 'api' | 'manual' | 'unknown'
      unit: 'credits',
      remaining: null,
      total: null,
      observedAt: null,
      policy: 'ask-if-unknown', // 'always-ask' | 'ask-if-unknown' | 'assume-available'
    },
    sessionPolicy: {
      singleCurrentChat: true,
      concurrentDispatch: false,
      cancelSupported: false,
    },
    notes: 'Marvis 桌面端同一时刻一个当前会话；桥接没有取消工具。额度通常需用户手动确认。',
  },
});

/** All tool names contributed by enabled providers (for the Host guard). */
export function activeProviderToolNames() {
  const names = new Set();
  for (const provider of Object.values(PROVIDERS)) {
    if (!provider.enabled) continue;
    for (const tool of Object.values(provider.tools)) names.add(tool);
  }
  return [...names].sort();
}

/** Tool names for one provider (for dispatch prompts and diagnostics). */
export function providerToolNames(providerId) {
  const provider = PROVIDERS[providerId];
  return provider ? Object.values(provider.tools).sort() : [];
}

/**
 * Pick a provider for a task. Kept deliberately simple and side-effect free so
 * DSH can call it inside run_code and explain the choice to the user.
 *
 * @param {object} task - { capabilities?: string[], providerId?: string }
 * @param {object} state - provider state read from `.worker-lead/providers.json`
 * @returns {{ providerId: string, reason: string, quotaKnown: boolean }}
 */
export function chooseProvider(task = {}, state = {}) {
  const requested = task.providerId;
  if (requested && PROVIDERS[requested]) {
    return { providerId: requested, reason: '用户指定 provider', quotaKnown: hasKnownQuota(requested, state) };
  }
  const required = new Set(task.capabilities ?? []);
  const candidates = Object.values(PROVIDERS)
    .filter((provider) => provider.enabled)
    .filter((provider) => required.size === 0 || [...required].every((cap) => provider.capabilities.includes(cap)));
  if (candidates.length === 0) {
    return { providerId: 'marvis', reason: '没有匹配能力的 provider，回退到 Marvis', quotaKnown: hasKnownQuota('marvis', state) };
  }
  if (candidates.length === 1) {
    const only = candidates[0];
    return { providerId: only.id, reason: '唯一具备所需能力的 provider', quotaKnown: hasKnownQuota(only.id, state) };
  }
  // Prefer a provider with known remaining quota; otherwise keep Marvis first.
  const withQuota = candidates.filter((provider) => hasKnownQuota(provider.id, state));
  const chosen = withQuota[0] ?? candidates[0];
  return {
    providerId: chosen.id,
    reason: withQuota.length > 0 ? '按剩余额度选择可用 provider' : '额度未知，按默认顺序选择 Marvis',
    quotaKnown: hasKnownQuota(chosen.id, state),
  };
}

function hasKnownQuota(providerId, state) {
  const provider = PROVIDERS[providerId];
  const observed = state[providerId];
  if (!provider || !observed) return false;
  return observed.remaining !== undefined && observed.remaining !== null;
}

/** Merge observed quota into a state object without inventing numbers. */
export function mergeProviderState(providerId, observed = {}) {
  const current = { ...observed };
  if (observed.remaining !== undefined && observed.remaining !== null) {
    current.remaining = observed.remaining;
    current.source = observed.source ?? 'manual';
    current.observedAt = observed.observedAt ?? new Date().toISOString();
  }
  return current;
}
