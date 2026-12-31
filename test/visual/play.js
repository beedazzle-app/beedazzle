// A whole request at real speed through the real code, for quickpanel.html?state=play: the extension's own background
// and panel, a made-up page, and the answers of a real run (pink-hearts-titles-*-events.json: Haiku 5.5 asked for "Make
// it pink and girly, with little hearts" on Wikipedia, every piece at the moment it came).
//   run=2: the other run; quiet=1: without titles and counts; lump=1: each change all at once;
//   say=blue: that is sent after 8 s; stop=1: Stop after 8 s; speed=4: four times as fast.
const q = new URLSearchParams(location.search), speed = +(q.get('speed') || 1);
const ASK = 'Make it pink and girly, with little hearts';
const SAID = { pink: 'Wikipedia is pink now, with little hearts in the background and after each title. It stays that way on every article.', blue: 'Wikipedia is blue now instead of pink, and the little hearts are still there. It stays that way on every article.' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms / speed));

// Blue in place of pink: red and blue change places in every color, and nothing gets longer or shorter.
const toBlue = (text) => text.replace(/#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})\b/gi, '#$3$2$1').replace(/%23([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})\b/gi, '%23$3$2$1').replace(/pink/g, 'blue').replace(/Pink/g, 'Blue');

async function load(run) {
  const events = await (await fetch(new URL(`../test/visual/pink-hearts-titles-${run}-events.json`, document.baseURI))).json();
  return [...new Set(events.map((e) => e.answer))].map((n) => events.filter((e) => e.answer === n));
}

// One recorded answer as the server sends it. `from`: when it was asked for, on the recording's clock.
function stream(events, from, color, signal) {
  const text = new TextEncoder(), words = SAID[color];
  let json = events.map((e) => e.json ?? '').join(''), said = 0;
  if (color === 'blue') json = toBlue(json);
  const chars = events.filter((e) => e.delta === 'text_delta').reduce((n, e) => n + e.chars, 0);
  return new ReadableStream({
    async start(c) {
      signal?.addEventListener('abort', () => { try { c.error(signal.reason); } catch {} });
      const send = (type, d = {}) => c.enqueue(text.encode(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`));
      let used = 0, waited = '';
      const began = performance.now();
      for (const e of events) {
        await sleep(e.at - from - (performance.now() - began) * speed);
        if (signal?.aborted) return;
        const { index } = e;
        if (e.type === 'message_start') send(e.type, { message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
        else if (e.type === 'content_block_start') send(e.type, { index, content_block: e.block === 'thinking' ? { type: 'thinking', thinking: '', signature: '' } : e.block === 'tool_use' ? { type: 'tool_use', id: `t${e.at}`, name: e.tool, input: {} } : { type: 'text', text: '' } });
        else if (e.type === 'content_block_stop') { if (waited) send('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: waited } }); waited = ''; send(e.type, { index }); }
        else if (e.delta === 'thinking_delta') { if (!q.get('quiet')) send(e.type, { index, delta: { type: e.delta, thinking: color === 'blue' ? toBlue(e.title ?? '') : e.title ?? '', estimated_tokens: e.estimated_tokens ?? null } }); }
        else if (e.delta === 'signature_delta') send(e.type, { index, delta: { type: e.delta, signature: 's' } });
        else if (e.delta === 'input_json_delta') {
          const piece = json.slice(used, used += (e.json ?? '').length);
          if (q.get('lump')) waited += piece; else send(e.type, { index, delta: { type: e.delta, partial_json: piece } });
        } else if (e.delta === 'text_delta') {
          const was = said;
          said += e.chars;
          send(e.type, { index, delta: { type: e.delta, text: words.slice(Math.round(was / chars * words.length), Math.round(said / chars * words.length)) } });
        } else if (e.type === 'message_delta') send(e.type, { delta: { stop_reason: e.stop, stop_sequence: null }, usage: { output_tokens: 5 } });
        else if (e.type === 'message_stop') send(e.type);
      }
      c.close();
    },
  });
}

/** Puts the made-up server in place, starts the background, and asks once the panel is up. */
export async function play(startPanel) {
  const run = q.get('run') === '2' ? '2' : '1', first = await load(run), second = await load('2');
  let answers = first, n = 0, color = 'pink';
  const real = window.fetch.bind(window);
  const json = (data) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
  window.fetch = async (url, init = {}) => {
    const { hostname, pathname } = new URL(url?.url ?? url, location.href);
    if (hostname === location.hostname && !/^\/(health|ext)\b/.test(pathname)) return real(url, init);
    if (pathname === '/v1/ai/balance') return json({ available: true, credits: { granted: true, grant_usd: 10, left_usd: 7.42, spots_left: 60 }, models: [{ id: 'claude-auto', label: 'Auto', provider: 'anthropic', via: 'credits', auto: true }] });
    if (!pathname.startsWith('/v1/ai/anthropic/')) throw new TypeError('Failed to fetch');
    const asked = JSON.stringify(JSON.parse(init.body).messages);
    // A message sent into the work: from there on it is the other run, in blue.
    if (color === 'pink' && /<request>\\nblue/.test(asked)) { color = 'blue'; answers = second; n = 0; }
    const events = answers[n++] ?? answers.at(-1), before = answers[n - 2];
    return new Response(stream(events, before ? before.at(-1).at : 0, color, init.signal), { headers: { 'content-type': 'text/event-stream' } });
  };
  await import(new URL('background.js', document.baseURI).href);
  await startPanel();
  await sleep(700);
  const box = document.getElementById('prompt'), type = (text) => { box.value = text; box.dispatchEvent(new Event('input')); document.getElementById('send').click(); };
  type(ASK);
  await sleep(8000);
  if (q.get('say')) type(q.get('say') === '1' ? 'blue instead' : q.get('say'));
  if (q.get('stop')) (document.getElementById('stop') ?? document.getElementById('send')).click();
}
