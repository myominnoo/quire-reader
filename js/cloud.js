// Claude and ChatGPT, used directly from this page with the reader's own API key.
// A key is only ever sent to the service it belongs to, and nothing is sent until the reader picks one of its models.
const KEYS = 'quireKeys';
const read = s => { try { return JSON.parse(s.getItem(KEYS)) || {}; } catch { return {}; } };
export const remembered = () => localStorage.quireKeysOff !== '1';
export const key = id => read(sessionStorage)[id] || read(localStorage)[id] || '';
export function setKey(id, value, remember = remembered()) {
  localStorage.quireKeysOff = remember ? '' : '1';
  for (const s of [localStorage, sessionStorage]) {
    const all = read(s);
    delete all[id];
    if (value && s === (remember ? localStorage : sessionStorage)) all[id] = value;
    if (Object.keys(all).length) s.setItem(KEYS, JSON.stringify(all));
    else s.removeItem(KEYS);
  }
}

// Conversations here start with a system message; each service wants it apart from the rest, beginning with the reader.
function split(messages) {
  const [system, ...rest] = messages;
  while (rest[0]?.role === 'assistant') rest.shift();
  return { system: system.content, rest };
}
// These models can decline a question; the service then tries another model by itself.
const FALLBACK = /^claude-(fable-5(-[12])?|opus-5(-[56])?|sonnet-5-[56])$/;

export const SERVICES = {
  claude: {
    name: 'Claude',
    company: 'Anthropic',
    base: 'https://api.anthropic.com/v1',
    hint: 'sk-ant-…',
    keys: 'https://platform.claude.com/settings/keys',
    prefer: 'claude-opus-5-6',
    headers: k => (
      { 'x-api-key': k, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' }
    ),
    list: '/models?limit=100',
    models: data => data.map(m => ({ id: m.id, name: m.display_name || m.id, max: m.max_tokens })),
    ask(m, messages) {
      const { system, rest } = split(messages), again = FALLBACK.test(m.id);
      return {
        path: '/messages',
        headers: again ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {},
        body: {
          model: m.id,
          max_tokens: Math.min(16000, m.max || 16000),
          system,
          messages: rest,
          stream: true,
          ...again && { fallbacks: 'default' }
        }
      };
    },
    // Each event gives { text }, { end }, { cut } or { error }.
    event(d) {
      if (d.type === 'content_block_delta') return { text: d.delta?.type === 'text_delta' ? d.delta.text : '' };
      if (d.type === 'message_delta') {
        const why = d.delta?.stop_reason;
        return why === 'refusal'
          ? { error: 'Claude declined to answer this.' }
          : { cut: why === 'max_tokens' || why === 'model_context_window_exceeded' };
      }
      if (d.type === 'message_stop') return { end: true };
      return d.type === 'error' ? { error: d.error?.message || 'Claude stopped with an error.' } : {};
    },
  },
  chatgpt: {
    name: 'ChatGPT',
    company: 'OpenAI',
    base: 'https://api.openai.com/v1',
    hint: 'sk-…',
    keys: 'https://platform.openai.com/api-keys',
    prefer: 'gpt-6.3-astra',
    headers: k => ({ Authorization: `Bearer ${k}` }),
    list: '/models',
    // The list holds every kind of model, so keep the ones that chat and leave out dated copies.
    models: data =>
      data.filter(
        m =>
          /^(gpt-\d|chat-latest|o\d)/.test(m.id)
            && !/audio|realtime|image|transcribe|tts|search|instruct|codex|cyber|live|-\d{4}(-|$)/.test(m.id)
      )
        .sort((a, b) => (b.created || 0) - (a.created || 0))
        .map(m => ({
          id: m.id,
          name: m.id.replace(/^c/, 'C')
            .replace(/^gpt-([^-]+)/, 'GPT-$1')
            .replace(/-([a-z])/g, (_, c) => ` ${c.toUpperCase()}`)
        })),
    ask(m, messages) {
      const { system, rest } = split(messages);
      return {
        path: '/responses',
        headers: {},
        body: { model: m.id, instructions: system, input: rest, stream: true, store: false }
      };
    },
    event(d) {
      if (
        d.type === 'response.output_text.delta' || d.type === 'response.refusal.delta'
      ) return { text: d.delta || '' };
      if (d.type === 'response.completed') return { end: true };
      if (d.type === 'response.incomplete') return { end: true, cut: true };
      if (d.type === 'response.failed') return {
        error: d.response?.error?.message || 'ChatGPT stopped with an error.'
      };
      return d.type === 'error' ? { error: d.message || d.error?.message || 'ChatGPT stopped with an error.' } : {};
    },
  },
};

// What went wrong, in words that say what to do about it.
async function problem(s, r) {
  const e = (await r.json().catch(() => ({}))).error || {}, said = typeof e === 'string' ? e : e.message || '';
  if (r.status === 401) return /CORS/.test(said)
    ? `${s.company} does not let this account be used from a web page.`
    : `${s.name} did not accept the key. Check it in Settings, under AI.`;
  if (
    /quota|credit balance|billing/i.test(`${e.code} ${e.type} ${said}`)
  ) return `Your ${s.company} account has no API credit left. Add some on its website.`;
  if (
    r.status === 429
  ) return `${s.name} is getting too many questions from your account. Wait a moment and try again.`;
  if (r.status >= 500) return `${s.name} is busy or unavailable. Try again in a moment.`;
  return said || `${s.name} answered with error ${r.status}.`;
}
async function call(id, path, init = {}, k = key(id)) {
  const s = SERVICES[id];
  let r;
  try {
    r = await fetch(
      s.base + path,
      { ...init, credentials: 'omit', referrerPolicy: 'no-referrer', headers: { ...s.headers(k), ...init.headers } }
    );
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error(`${s.name} could not be reached. Check your internet connection.`);
  }
  if (!r.ok) throw Object.assign(new Error(await problem(s, r)), { status: r.status });
  return r;
}
export async function models(id, k) {
  const s = SERVICES[id],
    data = (await (await call(id, s.list, { signal: AbortSignal.timeout(10000) }, k)).json()).data;
  const list = s.models(data || []).map(m => ({ ...m, cloud: id, server: s.name, base: s.base, ready: true }));
  if (!list.length) throw new Error(`This key cannot use any ${s.name} model.`);
  return { server: `${s.name} (online)`, list };
}
export const preferred = (id, list) => list.find(m => m.id === SERVICES[id].prefer) || list[0];
export function ask(m, messages, signal) {
  const { path, headers, body } = SERVICES[m.cloud].ask(m, messages);
  return call(
    m.cloud,
    path,
    { method: 'POST', signal, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }
  );
}
