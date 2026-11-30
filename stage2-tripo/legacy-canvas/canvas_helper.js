// Legacy VueFlow DOM helper for Tripo Studio Web Canvas node inspection & wiring.
window.T = {
  sleep: (t) => new Promise((r) => setTimeout(r, t)),
  ev: (type, el, x, y) =>
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: 1, view: window })),
  ctr: (h) => {
    const b = h.getBoundingClientRect();
    return [b.x + b.width / 2, b.y + b.height / 2];
  },
  node: (k) => [...document.querySelectorAll('.vue-flow__node')].find((n) => n.innerText.split('\n')[0].startsWith('#' + k + ' ')),
  async connect(sk, tk, port) {
    const s = this.node(sk).querySelector('.vue-flow__handle[data-handleid="output"]');
    const t = this.node(tk).querySelector(`.vue-flow__handle[data-handleid="${port}"]`);
    if (!s || !t) return `nohandle ${sk}->${tk}:${port}`;
    const [sx, sy] = this.ctr(s);
    const [tx, ty] = this.ctr(t);
    this.ev('mousedown', s, sx, sy);
    for (let i = 1; i <= 8; i++) {
      this.ev('mousemove', document, sx + ((tx - sx) * i) / 8, sy + ((ty - sy) * i) / 8);
      await this.sleep(20);
    }
    this.ev('mousemove', t, tx, ty);
    await this.sleep(50);
    this.ev('mouseup', t, tx, ty);
    await this.sleep(400);
    return 'ok';
  },
  handles: (k) => [...window.T.node(k).querySelectorAll('.vue-flow__handle')].map((h) => h.dataset.handleid),
  edges: () => [...document.querySelectorAll('[aria-label^="Edge from"]')].map((e) => e.getAttribute('aria-label')),
  names: () => [...document.querySelectorAll('.vue-flow__node')].map((n) => n.innerText.split('\n')[0]),
  thumbs: (k) => [...window.T.node(k).querySelectorAll('img')].map((i) => i.src.slice(-40)),
  btns: (k) =>
    [...window.T.node(k).querySelectorAll('button')]
      .map((b) => b.innerText.replace(/\n/g, ''))
      .filter(Boolean)
      .join('/'),
};
