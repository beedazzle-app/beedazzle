// What the window shows of BeeDazzle AI: the buttons under a refusal, and chats without money or machinery.
// The rules first; then the real page on the demo shell, where Playwright is installed (PLAYWRIGHT_PATH, or beside Node).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MockShell } from '../desktop/host/dev/mock-shell.mjs';
import { createUiServer } from '../desktop/host/ui-server.mjs';
import { startWork } from '../extension/work.js';
import { agentUsage, creditsNote, offersFor, plainStep } from '../desktop/host/ui/beedazzle-ai.js';

const repo = fileURLToPath(new URL('..', import.meta.url));
const { chromium } = await import(process.env.PLAYWRIGHT_PATH || 'playwright').then(m => m.default ?? m, () => ({}));

test('used-up credits offer the plans first while they are on sale, then a key; today’s limit only the key', () => {
  const texts = (action, extra) => offersFor(action, extra).map(o => o.text);
  assert.deepEqual(texts('add-key', { plans: true }), ['See plans', 'Add your own key']);
  assert.deepEqual(texts('add-key'), ['Add your own key']);
  assert.deepEqual(texts('own-key', { plans: true }), ['Add your own key']);
  assert.deepEqual(texts('sign-in'), ['Sign in']); assert.deepEqual(texts('sign-in', { signedIn: true }), []); assert.deepEqual(texts(undefined, { plans: true }), []);
});

test('a BeeDazzle AI step keeps its words and pictures, its request stays out of the cost, and credits show only when low', () => {
  assert.deepEqual(plainStep({ what: 'Tried a change', tool: 'run_js', detail: 'x()', input: '{}', result: '1', error: 'TypeError', ok: false, ms: 5, at: 1, shots: ['a.png'] }),
    { what: 'Tried a change', note: undefined, ok: false, ms: 5, at: 1, shots: ['a.png'], failed: true });
  const own = { tokens: 10, usd: 1 };
  assert.deepEqual(agentUsage([{ role: 'work', usage: own, handoff: { agent: 'Claude Code' } }, { role: 'work', usage: { tokens: 5, usd: 1, credits: true }, handoff: { agent: 'BeeDazzle AI' } }, { role: 'bee', text: 'Hi' }]), [own]);
  assert.equal(creditsNote({ text: '$2 left' }), ''); assert.equal(creditsNote(null), ''); assert.equal(creditsNote({ text: '$0.62 left', low: true }), '$0.62 left');
  assert.equal(creditsNote({ text: 'Free credits used up', out: true }), 'Free credits used up'); assert.equal(creditsNote({ text: 'Free credits used up', out: true }, 'add-key'), '');
});

test('the window itself', { skip: !chromium && 'needs Playwright' }, async t => {
  const browser = await chromium.launch(); t.after(() => browser.close());
  const open = async options => {
    const shell = new MockShell(options), sent = [], real = shell.command.bind(shell);
    shell.command = body => { sent.push(body.type); return real(body); };
    const ui = createUiServer({ shell, uiDir: path.join(repo, 'desktop/host/ui'), assets: { icon: path.join(repo, 'desktop/assets/BeeDazzle.png'), beeCat: path.join(repo, 'extension/icons/cat-bee.png') }, entry: '/start' });
    await ui.listen(0); t.after(() => ui.close());
    const page = await browser.newPage(), wrong = []; page.setDefaultTimeout(8000); page.on('pageerror', e => wrong.push(e.message)); t.after(() => assert.deepEqual(wrong, []));
    await page.goto(`http://127.0.0.1:${ui.port}/start`); await page.waitForSelector('#app:not([hidden])');
    return { shell, sent, page, discord: () => page.locator('#apps .row', { hasText: 'Discord' }).first().click() };
  };
  const work = agent => ({ id: 'w', role: 'work', at: 1, seconds: 5, handoff: { agent, ...(agent === 'BeeDazzle AI' ? {} : { model: 'Opus 5.5' }) }, usage: { tokens: 4200, usd: 0.031, ...(agent === 'BeeDazzle AI' ? { credits: true } : {}) },
    steps: [{ what: 'Checked the connection', tool: 'runtime_status', input: '{"app":"x"}', result: '{}', ok: true, ms: 400 }, { what: 'Tried a change', tool: 'run_js', detail: 'go()', error: 'TypeError: x', ok: false, ms: 9 }] });
  const chat = agent => ({ discord: [{ id: 'c1', at: 1, updated: 2, messages: [{ id: 'y', role: 'you', text: 'Hide it', at: 1 }, work(agent), { id: 'b', role: 'bee', text: 'Hidden.', at: 2 }] }] });
  // Everything a person can read there, opened or not, tooltips included.
  const read = page => page.evaluate(() => [document.getElementById('chat').textContent, ...[...document.querySelectorAll('#chat [title], #chat [aria-label]')].map(e => `${e.title} ${e.getAttribute('aria-label') ?? ''}`)].join('\n'));
  const machinery = /\$0\.0|tokens|4\.2k|runtime_status|run_js|TypeError|go\(\)|null|undefined/;

  await t.test('out of credits: the plans, then the key, each opening its page', async () => {
    const { page, discord, sent, shell } = await open({ ai: 'credits' }); await discord();
    const offers = page.locator('.msg.error .offers button'); await offers.first().waitFor();
    assert.deepEqual(await offers.allTextContents(), ['See plans', 'Add your own key']);
    await offers.nth(0).click(); await offers.nth(1).click();
    assert.deepEqual(sent.filter(c => c.startsWith('open-')), ['open-plans', 'open-add-key']);
    shell.change({ credits: { ...shell.state.credits, plans: false } });
    await page.waitForFunction(() => document.querySelectorAll('.msg.error .offers button').length === 1);
    assert.deepEqual(await offers.allTextContents(), ['Add your own key']);
  });
  await t.test('a BeeDazzle AI chat, finished and at work, says what it did and nothing of the machinery', async () => {
    const { page, discord, shell } = await open({ ai: 'free' }); shell.chats = chat('BeeDazzle AI'); shell.publish(); await discord();
    await page.locator('.trace-head').click(); await page.getByText('Checked the connection').waitFor();
    const shown = await read(page); assert.doesNotMatch(shown, machinery); assert.match(shown, /Didn’t work/);
    assert.equal(await page.textContent('#composer-note'), '');
    shell.change({ runs: [{ id: 'r', app: 'discord', chat: 'c1', since: Date.now(), text: 'Working', handoff: { agent: 'BeeDazzle AI' }, usage: { tokens: 4200, usd: 0.031, credits: true }, steps: work('').steps }] });
    // Its steps are behind the card's count.
    await page.locator('.work-steps', { hasText: '2 steps' }).click(); await page.locator('.work-list', { hasText: 'Tried a change' }).waitFor(); assert.doesNotMatch(await read(page), machinery); assert.equal(await page.locator('#live-trace .trace').count(), 0);
    shell.change({ runs: [], credits: { text: '$0.62 left', out: false, low: true } });
    await page.waitForFunction(() => document.getElementById('composer-note').textContent === '$0.62 left');
  });
  const run = (extra = {}, state = {}) => ({ id: 'r', app: 'discord', chat: 'c1', since: Date.now(), text: 'Working', handoff: { agent: 'BeeDazzle AI' }, steps: [], ...extra, work: { ...startWork(Date.now(), 'thinking'), ...state } });
  const words = page => page.locator('.work-words').textContent();
  await t.test('the card says what goes on, in the app’s name, as text, and keeps its height', async () => {
    const { page, discord, shell } = await open({ ai: 'free' }); shell.chats = chat('BeeDazzle AI'); shell.publish(); await discord();
    shell.change({ runs: [run({}, { phase: 'reading' })] }); await page.locator('.work-words', { hasText: 'Reading Discord' }).waitFor();
    const height = () => page.locator('#work, .work').evaluate(e => e.offsetHeight), first = await height(); assert.equal(await page.locator('#stop').textContent().then(x => x.trim()), 'Stop'); assert(await page.locator('#send').isVisible());
    assert.equal(await page.getAttribute('#prompt', 'placeholder'), 'Add something or change your mind');
    shell.worked('r', { ...run().work, thought: 450, title: 'Outlining <b>the</b> look' }); await page.locator('.work-title', { hasText: 'Outlining <b>the</b> look' }).waitFor({ timeout: 5000 }); await page.waitForFunction(() => document.querySelectorAll('.comb .line').length === 4); assert.equal(await height(), first);
    shell.worked('r', { ...run().work, phase: 'making', name: 'A very long name '.repeat(5).trim(), thought: 450, cells: ['#ff0000', '#00ff00'], count: 2 }); await page.locator('.work-words', { hasText: 'Making “A very long' }).waitFor(); assert.equal(await height(), first);
    await page.waitForFunction(() => [...document.querySelectorAll('.comb .fill')].filter(f => /255/.test(f.style.fill)).length === 2);
    shell.worked('r', { ...run().work, phase: 'writing', answer: 'It is **pink**', answerAt: Date.now() }); await page.locator('#live-answer strong', { hasText: 'pink' }).waitFor();
    // Done, then it folds away; the finished answer is there once.
    shell.state.runs = []; shell.push('discord', 'c1', { role: 'bee', text: 'It is **pink** now.' }); await page.locator('.work-words', { hasText: 'Done' }).waitFor(); assert.equal(await page.locator('#live-answer').count(), 0);
    await page.locator('.work').waitFor({ state: 'hidden' });
  });
  await t.test('a message goes in while it works, Stop answers at once, and Esc stops only with an empty box', async () => {
    const { page, discord, shell, sent } = await open({ ai: 'free' }); shell.chats = chat('BeeDazzle AI'); shell.publish(); await discord();
    let stops = 0; shell.command = async body => { sent.push(body.type); if (body.type === 'cancel') stops++; if (body.type === 'ask') { shell.push('discord', 'c1', { role: 'you', text: body.text }); shell.worked('r', { ...run().work, said: 1 }); return { app: 'discord', chat: 'c1' }; } };
    shell.change({ runs: [run()] }); await page.locator('.work').waitFor(); assert(await page.locator('#send').isDisabled());
    await page.fill('#prompt', 'Blue instead'); await page.press('#prompt', 'Escape'); assert.equal(stops, 0);
    await page.click('#send'); await page.locator('.work-words', { hasText: 'Got it' }).waitFor(); await page.locator('.bubble', { hasText: 'Blue instead' }).waitFor(); assert.equal(await page.inputValue('#prompt'), '');
    // Within 100 ms of the click, before anything has confirmed it.
    const took = await page.evaluate(() => new Promise(r => { const at = performance.now(); new MutationObserver(() => { if (document.querySelector('.work-words').textContent === 'Stopped') r(performance.now() - at); }).observe(document.querySelector('.work-words'), { childList: true, subtree: true }); document.getElementById('stop').click(); }));
    assert(took < 100, `${took} ms`); for (let i = 0; i < 100 && !stops; i++) await new Promise(r => setTimeout(r, 10)); assert.equal(stops, 1);
    shell.state.runs = []; shell.push('discord', 'c1', { role: 'error', text: 'Request cancelled.' }); await page.locator('.work').waitFor({ state: 'hidden' });
    shell.change({ runs: [run()] }); await page.locator('.work').waitFor(); assert.notEqual(await words(page), 'Stopped'); await page.press('#prompt', 'Escape'); await page.locator('.work-words', { hasText: 'Stopped' }).waitFor(); for (let i = 0; i < 100 && stops < 2; i++) await new Promise(r => setTimeout(r, 10)); assert.equal(stops, 2);
  });
  await t.test('opened in the middle it shows what is there; a finished chat and a refusal play nothing', async () => {
    const { page, discord, shell } = await open({ ai: 'free' }); shell.chats = chat('BeeDazzle AI'); shell.change({ runs: [run({}, { phase: 'making', name: 'Pink', cells: ['#ff0000'], count: 1, thought: 300 })] });
    await discord(); await page.locator('.work-words', { hasText: 'Making “Pink”' }).waitFor(); assert.equal(await page.locator('.comb .line').count(), 3);
    shell.state.runs = []; shell.push('discord', 'c1', { role: 'error', text: 'Your free credits are used up.', action: 'add-key' }); await page.locator('.work').waitFor({ state: 'hidden' }); await page.locator('.msg.error .asks-cat').waitFor();
    await page.locator('#apps .row', { hasText: 'Slack' }).first().click(); await discord(); assert(await page.locator('.work').isHidden());
  });
  await t.test('Claude Code’s chat at work: its steps above the card, as they were, and no comb', async () => {
    const { page, discord, shell } = await open(); shell.chats = chat('Claude Code'); shell.publish(); await discord();
    shell.change({ runs: [run({ handoff: { agent: 'Claude Code' }, steps: work('').steps }, { phase: 'trying' })] }); await page.locator('#live-trace', { hasText: 'run_js' }).waitFor(); await page.locator('.work-words', { hasText: 'Trying it out' }).waitFor();
    assert(await page.locator('.work-steps').isHidden()); assert.equal(await page.locator('.comb').evaluate(e => getComputedStyle(e).visibility), 'hidden');
  });
  await t.test('Claude Code’s chat keeps its cost, tools and code', async () => {
    const { page, discord, shell } = await open(); shell.chats = chat('Claude Code'); shell.publish(); await discord();
    await page.locator('.trace-head').click(); await page.getByText('Checked the connection').waitFor();
    const shown = await read(page); for (const word of ['≈ $0.031', '4.2k tokens', 'runtime_status', 'TypeError', 'go()']) assert(shown.includes(word), word);
  });
  await t.test('a change saved several times in one request is one row, and Undo goes back a save at a time', async () => {
    const { page, discord, shell } = await open({}); const mod = shell.view().mods.discord[0], save = (id, title, of = mod.id) => ({ id, role: 'change', title, detail: '', mod: of, at: 3 });
    shell.chats = { discord: [{ id: 'c1', at: 1, updated: 2, messages: [{ id: 'y', role: 'you', text: 'Darker', at: 1 }, { id: 'b', role: 'bee', text: 'Done.', at: 2 },
      save('s1', 'Dark'), save('s2', 'Darker'), save('o', 'Other', 'gone'), save('s3', 'Darkest'), { id: 'y2', role: 'you', text: 'Bluer', at: 4 }, { id: 'b2', role: 'bee', text: 'Done.', at: 5 }, { ...save('s4', 'Blue'), at: 6 }] }] };
    const undo = id => { shell.edit('discord', m => m.id === id ? { ...m, undone: true } : null); shell.publish(); };
    const rows = () => page.locator('#thread .change').evaluateAll(all => all.map(r => [r.querySelector('strong').textContent, !!r.querySelector('.mod-switch'), !!r.querySelector('.button'), r.classList.contains('undone')]));
    const settle = title => page.locator('#thread .change strong', { hasText: new RegExp(`^${title}$`) }).waitFor();
    shell.publish(); await discord(); await settle('Darkest');
    assert.deepEqual(await rows(), [['Other', false, false, false], ['Darkest', true, false, false], ['Blue', true, true, false]]);
    undo('s4'); await page.locator('#thread .change.undone').waitFor();
    assert.deepEqual(await rows(), [['Other', false, false, false], ['Darkest', true, true, false], ['Blue', false, false, true]]);
    undo('s3'); await settle('Darker'); undo('s2'); await settle('Dark');
    assert.deepEqual((await rows())[0], ['Dark', true, false, false]);
  });
  await t.test('signed out: Sign in first, but an app opens for another agent and for changes saved in it', async () => {
    const { page, shell, sent } = await open({ empty: true }); const at = name => page.locator('#apps .row', { hasText: name }).first().click();
    const shows = title => page.locator('#thread .welcome h2', { hasText: title }).waitFor(), button = name => page.locator('#thread .welcome').getByRole('button', { name, exact: true });
    // Someone new, whatever the app is doing.
    for (const app of ['Discord', 'Slack', 'Obsidian', 'Visual Studio Code']) { await at(app); await shows('Change any app by asking'); }
    // An agent of their own needs the app open, not an account.
    shell.change({ connections: [{ id: 'k1', name: 'My agent' }] });
    await shows('What should change in Visual Studio Code?'); await button('Open Visual Studio Code').click(); assert(sent.includes('open-app'));
    await at('Slack'); await shows('Restart Slack to change it'); await at('Discord'); await shows('Change any app by asking');
    // Without one, only the app that has changes.
    await at('Slack'); shell.change({ connections: [] }); await shows('Change any app by asking');
    shell.mods.slack = [{ id: 's1', name: 'Quiet Slack', enabled: true }]; shell.publish(); await shows('Restart Slack to change it');
    await at('Obsidian'); await shows('Change any app by asking');
    // Its page follows at once when the person signs in, or picks an agent of their own.
    await button('Sign in').click(); await shows('Approve this computer'); shell.command({ type: 'account-cancel' }); await shows('Change any app by asking');
    shell.change({ agents: shell.state.agents.map(a => a.name === 'claude' ? { ...a, installed: true, ready: true } : a), selectedAgent: 'claude' }); await shows('Open Obsidian to change it');
  });
  await t.test('a new person adds BeeDazzle to Chrome from the home page', async () => {
    const { page, sent } = await open({ ai: 'free' });
    await page.getByRole('button', { name: 'Add BeeDazzle to Chrome' }).click(); assert(sent.includes('open-extension-store'));
  });
});
