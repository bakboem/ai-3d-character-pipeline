/**
 * Stage 4 — OPTIONAL Mixamo Browser Console Helper (unofficial export endpoints).
 *
 * TERMS RISK: this script calls Mixamo's undocumented `/api/v1/animations/export`
 * and `/api/v1/characters/:id/monitor` endpoints. That is NOT the supported
 * Mixamo download path and may violate Adobe Mixamo terms of use. The default
 * workflow is: use the mixamo.com "Download" button, save FBX/ZIP into
 * `workspace/mixamo/_inbox`, then `charpipe mixamo collect` + `charpipe mixamo bake`.
 *
 * Paste into DevTools Console on an already-logged-in https://www.mixamo.com tab
 * only if you accept that risk. Never print access_token or signed job_result URLs.
 * Configure your browser's download directory to your dedicated Mixamo inbox folder
 * (see `collect_downloads.py`).
 *
 * Helpers exposed on `window`:
 *   await mxPrimary()                        // Check active primary character
 *   await mxSetPrimary(charId)               // Switch active primary character
 *   await mxPacks(['Pro Melee Axe Pack'])    // Look up MotionPack product IDs by name
 *   await mxSearch('sword slash')            // Search individual Motion clips
 *   await mxDlPack(charId, productId)        // Export & download one full MotionPack (T-pose, FBX 2019, 30fps)
 *   await mxDlSingle(charId, productId)      // Export & download one single Motion (with skin, FBX 2019, 30fps)
 *   mxRun(charId, items, 'pack'|'single')    // Background queue with 30s throttle between exports; stops on failure
 */

window.__H = () => ({
  Authorization: 'Bearer ' + localStorage.getItem('access_token'),
  'X-Api-Key': 'mixamo2',
  'Content-Type': 'application/json',
});

window.__get = (u) => fetch(u, { headers: window.__H(), credentials: 'include' }).then((r) => r.json());

window.mxPrimary = async () => {
  const p = await window.__get('/api/v1/characters/primary');
  return { id: p.primary_character_id, name: p.primary_character_name };
};

window.mxSetPrimary = async (charId) => {
  const r = await fetch('/api/v1/characters/update_primary', {
    method: 'POST',
    headers: window.__H(),
    credentials: 'include',
    body: JSON.stringify({ primary_character_id: charId }),
  });
  return { status: r.status, now: (await window.mxPrimary()).name };
};

window.mxPacks = async (names) => {
  const all = [];
  for (let p = 1; p <= 5; p++) {
    const j = await window.__get(`/api/v1/products?page=${p}&limit=96&type=MotionPack`);
    all.push(...j.results);
    if (p >= j.pagination.num_pages) break;
  }
  return names.map((n) => ({
    name: n,
    id: (all.find((x) => x.name.toLowerCase() === n.toLowerCase()) || {}).id,
  }));
};

window.mxSearch = async (q) =>
  (await window.__get(`/api/v1/products?page=1&limit=48&order=&type=Motion&query=${encodeURIComponent(q)}`)).results.map((x) => ({
    id: x.id,
    name: x.name,
    desc: x.description,
  }));

window.__waitExport = async (charId, tries) => {
  for (let i = 0; i < tries; i++) {
    await new Promise((s) => setTimeout(s, 3000));
    const m = await window.__get(`/api/v1/characters/${charId}/monitor`);
    if (m.status === 'completed' && m.job_result) {
      const a = document.createElement('a');
      a.href = m.job_result;
      a.download = '';
      document.body.appendChild(a);
      a.click();
      a.remove();
      return { ok: true, waited: (i + 1) * 3 };
    }
    if (m.status === 'failed') {
      return { failed: true, msg: JSON.stringify(m.job_result || m.message).slice(0, 200) };
    }
  }
  return { timeout: true };
};

window.mxDlPack = async (charId, productId) => {
  const p = await window.__get(`/api/v1/products/${productId}?similar=0&character_id=${charId}`);
  const gms = p.details.motions.map((m) => ({
    name: m.name,
    'model-id': m.gms_hash['model-id'],
    mirror: m.gms_hash.mirror,
    trim: m.gms_hash.trim,
    overdrive: 0,
    params: m.gms_hash.params.map((x) => x[1]).join(','),
    'arm-space': m.gms_hash['arm-space'],
    inplace: m.gms_hash.inplace,
  }));
  const body = {
    gms_hash: gms,
    preferences: { format: 'fbx7_2019', mesh_motionpack: 't-pose', fps: '30', reducekf: '0' },
    character_id: charId,
    type: 'MotionPack',
    product_name: p.name,
  };
  const r = await fetch('/api/v1/animations/export', {
    method: 'POST',
    headers: window.__H(),
    credentials: 'include',
    body: JSON.stringify(body),
  });
  if (!r.ok) return { name: p.name, exportStatus: r.status };
  return { name: p.name, clips: gms.length, ...(await window.__waitExport(charId, 100)) };
};

window.mxDlSingle = async (charId, productId, options = {}) => {
  const d = await window.__get(`/api/v1/products/${productId}?similar=0&character_id=${charId}`);
  const g = d.details.gms_hash;
  const body = {
    gms_hash: [
      {
        'model-id': g['model-id'],
        mirror: options.mirror ?? g.mirror,
        trim: g.trim,
        overdrive: 0,
        params: g.params.map((p) => p[1]).join(','),
        'arm-space': g['arm-space'],
        inplace: options.inplace ?? g.inplace,
      },
    ],
    preferences: { format: 'fbx7_2019', skin: 'true', fps: '30', reducekf: '0' },
    character_id: charId,
    type: 'Motion',
    product_name: d.name,
  };
  const ex = await fetch('/api/v1/animations/export', {
    method: 'POST',
    headers: window.__H(),
    credentials: 'include',
    body: JSON.stringify(body),
  });
  if (!ex.ok) return { name: d.name, exportStatus: ex.status };
  await new Promise((s) => setTimeout(s, 2000));
  return { name: d.name, ...(await window.__waitExport(charId, 40)) };
};

// Rate-limited background queue (default 30s delay between exports; stops immediately on error)
window.mxRun = async (charId, items, kind = 'pack', delayMs = 30000) => {
  window.__log = [];
  window.__done = false;
  for (const it of items) {
    let r;
    try {
      r = kind === 'pack' ? await window.mxDlPack(charId, it.id) : await window.mxDlSingle(charId, it.id, it.options);
    } catch (e) {
      r = { name: it.name, err: String(e) };
    }
    window.__log.push(r);
    if (!r.ok) {
      window.__done = 'stopped';
      return;
    }
    await new Promise((s) => setTimeout(s, delayMs));
  }
  window.__done = true;
};

'mixamo helpers ready';
