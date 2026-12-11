const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.resolve(__dirname, '../霜熔深渊-离线版.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
function game() {
  const noop = () => {};
  const elements = new Map();
  const queue = [];
  let now = 0, lastTranslation;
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
      e.classList = { contains: name => e.className.split(/\s+/).includes(name) };
      elements.set(id, e);
    }
    return elements.get(id);
  }
  const ctx = new Proxy({
    translate(x,y) { lastTranslation = [x,y]; },
    createRadialGradient() { return { addColorStop: noop }; }
  }, { get: (o,k) => k in o ? o[k] : noop });
  const window = Object.assign(target(), { innerWidth: 800, innerHeight: 600 });
  const canvas = element('game');
  canvas.getContext = () => ctx;
  const math = Object.create(Math); math.random = () => 0.125;
  vm.runInNewContext(script, { window, document: { getElementById: element }, Math: math,
    requestAnimationFrame: fn => queue.push(fn) });
  return { window, canvas, time: () => Number(element('time').textContent),
    frame() { queue.shift()(now += 32); return lastTranslation; },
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
