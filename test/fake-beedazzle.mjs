// A stand-in for BeeDazzle's server, for the app's own agent: GET /v1/ai/balance and the Anthropic-format
// messages endpoint, streaming. No test ever reaches the real one.
//   const fake = await startFakeBeeDazzle(); fake.url, fake.requests, fake.close()
// Each request takes the next of fake.queue: { text, thinking, tools: [{ name, input }], stop, usage, model,
// hold: a promise waited for after the text, tokens: counts with the thinking, hang: true (never finishes), cut: true (stops in the middle), rawInput } or { status, type, message }.
import http from 'node:http';

export const FAKE_TOKEN = 'bd_desktop_' + 'Z9'.repeat(16);
export async function startFakeBeeDazzle({ token = FAKE_TOKEN } = {}) {
  const fake = { requests: [], queue: [], others: [], closed: 0, credits: { granted: true, grant_usd: 10, left_usd: 7.42, spots_left: 0 }, token };
  const price = (input, output) => ({ input, output, cache_read: input / 10, cache_write: input * 1.25 });
  fake.models = [{ id: 'claude-auto', label: 'Auto', provider: 'anthropic', via: 'credits', auto: true }, { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', provider: 'anthropic', via: 'credits', price: price(1, 5) }];
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    const refuse = (status, type, message) => { res.writeHead(status, { 'content-type': 'application/json', 'x-should-retry': 'false' }); res.end(JSON.stringify({ type: 'error', error: { type, message } })); };
    if (req.headers.authorization !== `Bearer ${fake.token}`) return refuse(401, 'unauthorized', 'Sign in to BeeDazzle again.');
    if (req.method === 'GET' && req.url === '/v1/ai/balance') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ available: true, credits: fake.credits, paid: fake.paid ?? null, models: fake.models })); }
    if (req.method !== 'POST' || req.url !== '/v1/ai/anthropic/v1/messages') { fake.others.push(`${req.method} ${req.url}`); return refuse(404, 'not_found', 'Not found.'); }
    fake.requests.push({ headers: req.headers, body: JSON.parse(raw), bytes: raw.length });
    const a = fake.queue.shift() ?? { text: 'Done.' };
    if (a.status) return refuse(a.status, a.type, a.message ?? 'Refused.');
    res.on('close', () => { if (!res.writableEnded) fake.closed++; });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = e => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    const usage = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, ...a.usage };
    send({ type: 'message_start', message: { id: 'msg_' + fake.requests.length, type: 'message', role: 'assistant', model: a.model || 'claude-haiku-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } });
    let index = 0;
    const block = (start, deltas) => { send({ type: 'content_block_start', index, content_block: start }); for (const delta of deltas) send({ type: 'content_block_delta', index, delta }); send({ type: 'content_block_stop', index: index++ }); };
    if (a.thinking) block({ type: 'thinking', thinking: '', signature: '' }, [{ type: 'thinking_delta', thinking: a.thinking, ...(a.tokens ? { estimated_tokens: a.tokens } : {}) }, { type: 'signature_delta', signature: 'signed' }]);
    if (a.text) block({ type: 'text', text: '' }, [{ type: 'text_delta', text: a.text }]);
    if (a.hang) return;
    if (a.hold) { await a.hold; if (res.destroyed) return; }
    if (a.cut) return res.destroy();
    if (a.streamError) { send({ type: 'error', error: a.streamError }); return res.end(); }
    for (const [i, t] of (a.tools || []).entries()) block({ type: 'tool_use', id: `toolu_${fake.requests.length}_${i}`, name: t.name, input: {} }, [{ type: 'input_json_delta', partial_json: JSON.stringify(t.input ?? {}) }]);
    send({ type: 'message_delta', delta: { stop_reason: a.stop || (a.tools ? 'tool_use' : 'end_turn'), stop_sequence: null }, usage: { output_tokens: usage.output_tokens } });
    send({ type: 'message_stop' }); res.end();
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  fake.url = `http://127.0.0.1:${server.address().port}`;
  fake.close = () => new Promise(r => { server.closeAllConnections(); server.close(r); });
  return fake;
}
