// Legacy Tripo Studio Web export interceptor.
// Paste into the Tripo Studio browser console after setting ASSET_NAME.
// Intercepts blob/download GLB exports and POSTs them directly to local recv_multi.py.
// Check window.__capResult after clicking Export.
((ASSET_NAME = 'my_character', PORT = 8765) => {
  window.__capResult = null;
  window.__capLog = [];
  const blobs = new Map();
  const origCreate = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (o) => {
    const u = origCreate(o);
    if (o instanceof Blob) {
      blobs.set(u, o);
      window.__capLog.push(`blob ${o.size} ${o.type}`);
    }
    return u;
  };
  const send = async (a) => {
    const href = a.href;
    window.__capLog.push(`anchor ${a.download} ${href.slice(0, 80)}`);
    try {
      const blob = blobs.get(href) || (await (await fetch(href)).blob());
      const r = await fetch(`http://127.0.0.1:${PORT}/${ASSET_NAME}`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: blob,
      });
      window.__capResult = { status: r.status, body: await r.text(), size: blob.size, download: a.download };
    } catch (e) {
      window.__capResult = { error: String(e) };
    }
  };
  const isDl = (a) => a instanceof HTMLAnchorElement && (a.hasAttribute('download') || a.href.startsWith('blob:'));
  const oClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (isDl(this)) {
      send(this);
      return;
    }
    return oClick.call(this);
  };
  const oDispatch = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = function (e) {
    if (e.type === 'click' && isDl(this)) {
      send(this);
      return false;
    }
    return oDispatch.call(this, e);
  };
  document.addEventListener(
    'click',
    (e) => {
      const a = e.target.closest?.('a');
      if (a && isDl(a)) {
        e.preventDefault();
        e.stopPropagation();
        send(a);
      }
    },
    true,
  );
  const oOpen = window.open;
  window.open = function (u, ...r) {
    window.__capLog.push(`open ${String(u).slice(0, 80)}`);
    if (/\.glb|\.zip/.test(String(u))) {
      send(Object.assign(document.createElement('a'), { href: u, download: 'open' }));
      return null;
    }
    return oOpen.call(window, u, ...r);
  };
  return `capture installed for ${ASSET_NAME} -> 127.0.0.1:${PORT}`;
})();
