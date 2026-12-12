// Paste the GENERATED worker.mjs into Cloudflare Dashboard (module Worker).
// This template is generated with an exact, versioned bundle allowlist.
const ASSETS = __ASSET_ALLOWLIST__;
const IMMUTABLE = 'public, max-age=31536000, immutable';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range, If-Range, If-None-Match, Content-Type, X-Unity-Version',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, ETag, X-Asset-Cache',
  'Access-Control-Max-Age': '86400',
  'X-Content-Type-Options': 'nosniff'
};
function failure(status, head = false, extra = {}) {
  return new Response(head ? null : 'Asset unavailable.', {
    status, headers: {...CORS, 'Cache-Control': 'no-store', ...extra}
  });
}
function interval(value, size) {
  if (!value) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!m || (!m[1] && !m[2])) throw Error();
  let start, end;
  if (!m[1]) {
    const suffix = Number(m[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) throw Error();
    start = Math.max(0, size - suffix); end = size - 1;
  } else {
    start = Number(m[1]); end = m[2] ? Number(m[2]) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) throw Error();
    end = Math.min(end, size - 1);
  }
  return {start, end};
}
// Used only on cold Range requests when the full response has not reached edge cache.
// At most one upstream chunk is held. No arrayBuffer(), Blob or whole-file buffering.
function sliceStream(body, start, end) {
  const reader = body.getReader(); let offset = 0;
  return new ReadableStream({
    async pull(controller) {
      try {
        while (true) {
          const {value, done} = await reader.read();
          if (done) { controller.close(); return; }
          const from = Math.max(0, start - offset);
          const to = Math.min(value.byteLength, end + 1 - offset);
          offset += value.byteLength;
          if (to > from) controller.enqueue(value.subarray(from, to));
          if (offset > end) { controller.close(); await reader.cancel(); return; }
          if (to > from) return;
        }
      } catch (_) { controller.error(new Error('Asset stream interrupted.')); }
    },
    cancel(reason) { return reader.cancel(reason); }
  });
}
async function origin(path, env, range) {
  const segment = value => encodeURIComponent(value);
  const url = `https://api.github.com/repos/${segment(env.GITHUB_OWNER)}/${segment(env.GITHUB_REPO)}/contents/${path.split('/').map(segment).join('/')}?ref=${segment(env.GITHUB_REF || 'main')}`;
  let response = await fetch(url, {
    headers: {'Authorization': `Bearer ${env.GITHUB_TOKEN}`, 'Accept': 'application/vnd.github.raw+json',
      'User-Agent': 'asset-delivery-worker', 'Accept-Encoding': 'identity',
      ...(range ? {'Range': `bytes=${range.start}-${range.end}`} : {}), 'X-GitHub-Api-Version': '2022-11-28'},
    redirect: 'manual', signal: AbortSignal.timeout(15000)
  });
  // GitHub may redirect raw downloads internally. Never forward the PAT to another host,
  // never return a Location header, and never accept an arbitrary redirect target.
  for (let i = 0; response.status >= 300 && response.status < 400 && i < 3; ++i) {
    const location = response.headers.get('Location');
    await response.body?.cancel();
    if (!location) throw Error();
    const next = new URL(location);
    const prefix = `/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/`;
    if (next.protocol !== 'https:' || next.hostname !== 'raw.githubusercontent.com' ||
        next.port || next.username || next.password || !next.pathname.startsWith(prefix)) throw Error();
    response = await fetch(next, {headers: {'Accept-Encoding': 'identity', ...(range ? {'Range': `bytes=${range.start}-${range.end}`} : {})}, redirect: 'manual', signal: AbortSignal.timeout(15000)});
  }
  return response;
}
export default {
  async fetch(request, env, ctx) {
    const head = request.method === 'HEAD';
    try {
      const url = new URL(request.url);
      // Reject percent encodings, backslashes, extra separators, query strings and all
      // unknown paths. URL normalization cannot expose anything outside this exact list.
      const path = url.pathname.slice(1);
      if (url.search || /[%\\]/.test(url.pathname) || !Object.hasOwn(ASSETS, path)) return failure(404, head);
      if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: CORS});
      if (!['GET', 'HEAD'].includes(request.method)) return failure(405, head, {'Allow': 'GET, HEAD, OPTIONS'});
      if (!env.GITHUB_TOKEN || !env.GITHUB_OWNER || !env.GITHUB_REPO) return failure(503, head);
      const [size, sha256] = ASSETS[path];
      const etag = `"${sha256}"`;
      const headers = {...CORS, 'Content-Type': 'application/octet-stream', 'Content-Length': String(size),
        'Cache-Control': IMMUTABLE, 'Accept-Ranges': 'bytes', 'ETag': etag};
      if ((request.headers.get('If-None-Match') || '').split(',').map(s => s.trim()).some(s => s === etag || s === '*')) {
        delete headers['Content-Length'];
        return new Response(null, {status: 304, headers});
      }
      let range = null;
      const ifRange = request.headers.get('If-Range');
      try { range = interval(!ifRange || ifRange === etag ? request.headers.get('Range') : null, size); }
      catch (_) { return failure(416, head, {'Content-Range': `bytes */${size}`}); }
      // HEAD is metadata-only; it must not download a complete bundle.
      if (head) return new Response(null, {status: 200, headers});
      const key = new Request(url.origin + '/' + path);
      let response;
      try { response = await caches.default.match(range ? new Request(key, {headers: {'Range': `bytes=${range.start}-${range.end}`}}) : key); } catch (_) { /* optional edge cache */ }
      let cacheState = response ? 'HIT' : 'MISS';
      if (!response) {
        const upstream = await origin(path, env, range);
        const length = upstream.headers.get('Content-Length');
        const partial = range && upstream.status === 206;
        const expectedLength = partial ? range.end - range.start + 1 : size;
        const type = (upstream.headers.get('Content-Type') || '').split(';')[0].trim();
        if ((upstream.status !== 200 && !partial) || !upstream.body ||
            (length && Number(length) !== expectedLength) ||
            (partial && upstream.headers.get('Content-Range') !== `bytes ${range.start}-${range.end}/${size}`) ||
            (upstream.headers.get('Content-Encoding') && upstream.headers.get('Content-Encoding') !== 'identity') ||
            !['application/octet-stream', 'application/vnd.github.raw+json'].includes(type)) {
          await upstream.body?.cancel(); return failure(502);
        }
        // Construct new headers, never copy upstream headers or upstream error bodies.
        response = new Response(upstream.body, {status: partial ? 206 : 200, headers: partial ? {...headers, 'Content-Length': String(expectedLength)} : headers});
        // Partial responses are never cached. Full downloads populate per-location cache.
        // Cold ranges stream directly without teeing an entire file into JS memory.
        if (!range) { const copy = response.clone(); ctx.waitUntil(Promise.resolve().then(() => caches.default.put(key, copy)).catch(() => {})); }
      }
      const clientHeaders = new Headers(headers);
      clientHeaders.set('X-Asset-Cache', cacheState);
      if (range) {
        clientHeaders.set('Content-Length', String(range.end - range.start + 1));
        clientHeaders.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
        return new Response(response.status === 206 ? response.body : sliceStream(response.body, range.start, range.end), {status: 206, headers: clientHeaders});
      }
      return new Response(response.body, {status: 200, headers: clientHeaders});
    } catch (_) { return failure(502, head); } // No upstream URL, token or exception detail.
  }
};
