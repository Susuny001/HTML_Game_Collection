const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.resolve(__dirname, '../霜熔深渊-离线版.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
function game(random = 0.125) {
  const noop = () => {};
  const elements = new Map();
  const queue = [], timers = [];
  let now = 0, lastTranslation;
  const launches = [];
  function target() {
    const handlers = {};
    return {
      addEventListener(type, fn) { (handlers[type] ||= []).push(fn); },
      send(type, event = {}) { for (const fn of handlers[type] || []) fn({ preventDefault: noop, ...event }); }
    };
  }
  function element(id) {
    if (!elements.has(id)) {
      const e = Object.assign(target(), { style: {}, className: '' });
      e.children = [];
      e.appendChild = node => e.children.push(node);
      Object.defineProperty(e, 'innerHTML', { set() { e.children.length = 0; } });
      e.classList = { contains: name => e.className.split(/\s+/).includes(name) };
      elements.set(id, e);
    }
    return elements.get(id);
  }
  const ctx = new Proxy({
    arc(x,y,r) { if (r === 7 && this.fillStyle === 'rgba(120,210,255,0.95)' && Math.abs(Math.hypot(x-400, y-300) - 560*0.032) < 0.001) launches.push(now); },
    translate(x,y) { lastTranslation = [x,y]; },
    createRadialGradient() { return { addColorStop: noop }; }
  }, { get: (o,k) => k in o ? o[k] : noop });
  const window = Object.assign(target(), { innerWidth: 800, innerHeight: 600 });
  const canvas = element('game');
  canvas.getContext = () => ctx;
  const math = Object.create(Math); math.random = () => random;
  vm.runInNewContext(script, { window, document: { getElementById: element, createElement: () => ({}) }, Math: math,
    setTimeout: (fn, delay) => timers.push({ at: now + delay, fn }),
    requestAnimationFrame: fn => queue.push(fn) });
  return { window, canvas, element, launches, time: () => Number(element('time').textContent),
    frame() {
      now += 32;
      for (const fn of queue.splice(0)) fn(now);
      for (let i = timers.length - 1; i >= 0; i--)
        if (timers[i].at <= now) timers.splice(i,1)[0].fn();
      return lastTranslation;
    },
    key(type, repeat = false) { window.send(type, { key: 'p', repeat }); }
  };
}
test('P key auto-repeat cannot restart the clock during one physical press', () => {
  const g = game();
  g.key('keydown'); g.key('keydown', true);
  for (let i = 0; i < 40; i++) g.frame();
  assert.equal(g.time(), 0);
  g.key('keyup'); g.key('keydown');
  for (let i = 0; i < 40; i++) g.frame();
  assert.ok(g.time() >= 1);
});
test('pointer and touch drag move the player only while playing', () => {
  const g = game(), c = g.canvas;
  c.send('pointerdown', { clientX: 400, clientY: 300 });
  c.send('pointermove', { clientX: 250, clientY: 200 });
  assert.deepEqual(g.frame(), [250,200]);
  g.key('keydown'); g.key('keyup');
  c.send('pointermove', { clientX: 550, clientY: 330 });
  const pointerPaused = g.frame();
  c.send('touchmove', { touches: [{ clientX: 600, clientY: 400 }] });
  const touchPaused = g.frame();
  assert.deepEqual([pointerPaused, touchPaused], [[250,200],[250,200]]);
  g.key('keydown');
  c.send('touchmove', { touches: [{ clientX: 515, clientY: 352 }] });
  assert.deepEqual(g.frame(), [515,352]);
});

test('losing focus releases movement even when keyup goes to another window', () => {
  const g = game(), start = g.frame();
  g.window.send('keydown', { key: 'ArrowRight' });
  const moving = g.frame();
  assert.ok(moving[0] > start[0]);
  g.window.send('blur');
  g.window.send('focus');
  assert.deepEqual(g.frame(), moving, 'no movement without a new press');
  g.window.send('keydown', { key: 'ArrowRight' });
  assert.ok(g.frame()[0] > moving[0]);
});
test('losing focus ends a drag; a fresh drag still works', () => {
  const g = game(), c = g.canvas;
  c.send('pointerdown', { clientX: 400, clientY: 300 });
  c.send('pointermove', { clientX: 250, clientY: 200 });
  const at = g.frame();
  assert.deepEqual(at, [250,200]);
  g.window.send('blur');
  g.window.send('focus');
  c.send('pointermove', { clientX: 520, clientY: 310 });
  assert.deepEqual(g.frame(), at, 'hover is not a drag after losing focus');
  c.send('pointerdown', { clientX: 520, clientY: 310 });
  c.send('pointermove', { clientX: 560, clientY: 340 });
  assert.deepEqual(g.frame(), [560,340]);
});

test('starting again resets both the upgrade clock and the displayed tier', () => {
  const g = game();
  function untilPanel(id) {
    for (let i = 0; i < 2200; i++) {
      if (g.element(id).classList.contains('show')) return g.time();
      g.frame();
    }
    assert.fail(id + ' panel did not appear');
  }
  assert.equal(untilPanel('pick'), 12);
  g.element('cards').children[0].onclick();
  assert.equal(g.element('lv').textContent, '阶 · 2');
  const corner = { clientX: 78, clientY: 20 };
  g.canvas.send('pointerdown', corner); g.canvas.send('pointermove', corner);
  untilPanel('over');
  g.element('again').onclick();
  const restartTier = g.element('lv').textContent;
  assert.deepEqual([restartTier, untilPanel('pick')], ['阶 · 1', 12]);
  g.element('cards').children[0].onclick();
  assert.equal(g.element('lv').textContent, '阶 · 2');
  assert.equal(untilPanel('pick'), 38);
});

test('pulse upgrade reduces the delay between successive rendered projectiles', () => {
  function afterPicking(name) {
    const g=game(0.45);
    for(let i=0;i<500&&!g.element('pick').classList.contains('show');i++)g.frame();
    const card=g.element('cards').children.find(c=>c.innerHTML.includes(name)); assert.ok(card);
    card.onclick(); g.launches.length=0;
    for(let i=0;i<54;i++)g.frame();
    return g.launches.slice(1).map((n,i)=>n-g.launches[i]);
  }
  const plain=afterPicking('熔核回响'), pulse=afterPicking('急速脉冲');
  assert.ok(plain.length>=3 && pulse.length>=3);
  assert.ok(Math.max(...pulse)<Math.min(...plain), JSON.stringify({plain,pulse}));
});