'use strict';

/**
 * Runs the whole game script from index.html in Node, with a stand-in page.
 * Tests reach the real functions and variables through game.run('code').
 * Nothing from the game is copied or re-implemented here.
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class ClassList {
  constructor(names) { this.names = new Set(names); }
  add(...n) { n.forEach(x => this.names.add(x)); }
  remove(...n) { n.forEach(x => this.names.delete(x)); }
  contains(n) { return this.names.has(n); }
  toggle(n, on = !this.names.has(n)) { this.names[on ? 'add' : 'delete'](n); return on; }
}

class Target {
  constructor() { this.listeners = {}; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter(f => f !== fn); }
  fire(type, props = {}) {
    const event = { type, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() { this.stopped = true; }, ...props };
    for (const fn of this.listeners[type] || []) { if (event.stopped) break; fn.call(this, event); }
    return event;
  }
  dispatchEvent(event) { return this.fire(event.type, event); }
}

// Every drawing call is counted by name, so a test can prove that a frame allocates nothing.
function makeBrush(calls) {
  const state = { globalAlpha: 1, canvas: null };
  return new Proxy(state, {
    get(_, key) {
      if (key in state) return state[key];
      if (typeof key !== 'string') return undefined;
      return (...args) => {
        calls[key] = (calls[key] || 0) + 1;
        if (/^create.*Gradient$/.test(key)) return { addColorStop() {} };
        if (key === 'measureText') return { width: String(args[0]).length * 6 };
        if (key === 'getContextAttributes') return {};
        if (key === 'getImageData' || key === 'createImageData') return { data: new Uint8ClampedArray(4) };
      };
    },
    set(_, key, value) { state[key] = value; return true; }
  });
}

function loadGame({ file = path.join(__dirname, '..', '..', 'index.html'), save, url = 'http://localhost/', onvo, touch = false } = {}) {
  const html = fs.readFileSync(file, 'utf8').replaceAll('\r', '');
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0];
  const door = script.lastIndexOf('})();');
  const calls = {};
  const timers = new Map();
  let clock = 1000, nextId = 1;
  const store = new Map(save === undefined ? [] : [['bat11_en_profile_v1', typeof save === 'string' ? save : JSON.stringify(save)]]);

  class El extends Target {
    constructor(tag = 'div', id = '', names = []) {
      super();
      Object.assign(this, { tagName: tag.toUpperCase(), id, classList: new ClassList(names), dataset: {}, style: { setProperty() {}, removeProperty() {} }, attrs: {}, children: [], textContent: '', value: '', src: '', disabled: false, isConnected: true, offsetHeight: 20, offsetWidth: 20, clientWidth: 1280, clientHeight: 720, width: 300, height: 150 });
    }
    get className() { return [...this.classList.names].join(' '); }
    set className(v) { this.classList = new ClassList(String(v).split(/\s+/).filter(Boolean)); }
    get innerHTML() { return this.html || ''; }
    set innerHTML(v) { this.html = String(v); this.children = []; }
    get childElementCount() { return this.children.length; }
    get firstElementChild() { return this.children[0] || (this.first ||= new El()); }
    get parentElement() { return (this.up ||= new El()); }
    getContext() { return (this.brush ||= makeBrush(calls)); }
    getBoundingClientRect() { return { left: 0, top: 0, right: 400, bottom: 400, width: 400, height: 400, x: 0, y: 0 }; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    toggleAttribute() {}
    appendChild(el) { el.up = this; this.children.push(el); return el; }
    append(...els) { els.forEach(e => this.appendChild(typeof e === 'string' ? new El('#text') : e)); }
    replaceChildren(...els) { this.children = []; this.append(...els); }
    remove() {} insertBefore(el) { return this.appendChild(el); } removeChild() {}
    querySelector() { return new El(); }
    querySelectorAll() { return []; }
    contains() { return false; } closest() { return null; } matches() { return false; }
    focus() {} blur() {} select() {} setPointerCapture() {} releasePointerCapture() {} scrollIntoView() {}
    click() { if (!this.disabled) this.fire('click'); }
    checkVisibility() { return !this.classList.contains('hidden'); }
    toDataURL() { return 'data:,'; }
  }

  const byId = new Map(), groups = new Map();
  for (const m of html.slice(0, html.indexOf('<script>\n') + 1 || undefined).matchAll(/<(\w+)([^>]*)>/g)) {
    const attrs = Object.fromEntries([...m[2].matchAll(/([\w-]+)="([^"]*)"/g)].map(a => [a[1], a[2]]));
    const el = new El(m[1], attrs.id || '', (attrs.class || '').split(/\s+/).filter(Boolean));
    for (const [k, v] of Object.entries(attrs)) if (k.startsWith('data-')) el.dataset[k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = v;
    if (attrs.id) byId.set(attrs.id, el);
    for (const name of el.classList.names) (groups.get(name) || groups.set(name, []).get(name)).push(el);
  }

  const document = Object.assign(new Target(), {
    hidden: false, visibilityState: 'visible', body: new El('body'), documentElement: new El('html'), activeElement: null, fullscreenEnabled: true, fullscreenElement: null,
    getElementById: id => byId.get(id) || null,
    createElement: tag => new El(tag), createElementNS: (_, tag) => new El(tag), createTextNode: text => Object.assign(new El('#text'), { textContent: text }), createDocumentFragment: () => new El(),
    querySelector: sel => (sel.startsWith('#') && byId.get(sel.slice(1))) || (groups.get(sel.slice(1)) || [])[0] || new El(),
    querySelectorAll: sel => { const cls = sel.match(/\.([\w-]+)$/); return cls ? groups.get(cls[1]) || [] : []; },
    execCommand: () => false
  });
  const address = new URL(url);
  class FakeWebSocket { constructor(to) { this.url = to; this.readyState = 1; this.sent = []; this.bufferedAmount = 0; } send(raw) { this.sent.push(JSON.parse(raw)); } close() { this.readyState = 3; } }
  const storage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const quiet = () => {};
  const window = Object.assign(new Target(), {
    document, location: address, innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    navigator: { userAgent: 'node', maxTouchPoints: touch ? 5 : 0, vibrate: quiet }, localStorage: storage, sessionStorage: { getItem: () => null, setItem: quiet },
    performance: { now: () => clock }, requestAnimationFrame: () => nextId++, cancelAnimationFrame: quiet,
    setTimeout: (fn, ms = 0) => { timers.set(nextId, { fn, at: clock + ms }); return nextId++; }, clearTimeout: id => timers.delete(id),
    setInterval: (fn, ms) => { timers.set(nextId, { fn, at: clock + ms, every: ms }); return nextId++; }, clearInterval: id => timers.delete(id),
    matchMedia: q => ({ matches: touch && /coarse/.test(q), addEventListener: quiet, addListener: quiet }), getComputedStyle: () => ({}),
    MutationObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} disconnect() {} }, Path2D: class { constructor() { calls.Path2D = (calls.Path2D || 0) + 1; } addPath() {} },
    WebSocket: FakeWebSocket, URL, URLSearchParams, Blob: class {}, Image: El, Audio: El, TextEncoder, crypto: require('node:crypto').webcrypto, console, open: quiet
  });
  if (onvo) window.__onvoGame = onvo;
  window.window = window.self = window.top = window;
  const context = vm.createContext(window);
  vm.runInContext(`${script.slice(0, door)}\n  window.__run = code => eval(code);\n${script.slice(door)}`, context, { filename: 'index.html', timeout: 5000 });

  return {
    run: code => window.__run(code), el: id => byId.get(id), window, document, calls, store,
    saved: () => JSON.parse(store.get('bat11_en_profile_v1')),
    key: (type, code, extra) => window.fire(type, { code, key: code, repeat: false, ...extra }),
    // Moves the clock and runs the timers that fall due.
    wait(ms) {
      const end = clock + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        clock = Math.max(clock, due[1].at);
        if (due[1].every) due[1].at += due[1].every; else timers.delete(due[0]);
        due[1].fn();
      }
      clock = end;
    },
    steps(n) { for (let i = 0; i < n; i++) { this.wait(1000 / 60); window.__run('update(FIXED_DT)'); } }
  };
}

module.exports = { loadGame };
