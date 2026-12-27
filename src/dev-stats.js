// Dev Mode stats overlay: FPS, frame times, renderer load, memory and
// entity counts, for judging performance on the machine actually playing.
// It exists only while Dev Mode + Stats are on (main.js creates/destroys
// it like freeze capture): off, there is no DOM, no ring and no per-frame
// work at all. On, frame() is two ring writes; the text refreshes at
// 4 Hz and the graph at 10 Hz, so the overlay does not distort what it
// measures. Memory figures are estimates: GPU bytes are what the page
// asked the card to hold (render/held.js), JS heap is Chrome's
// performance.memory where it exists.

const RING = 240 // ~4 s at 60 fps

export const formatBytes = bytes => {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

export const formatCount = n =>
  Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—'

// The quality mode plus whatever the governor has actually shed to
// reach the frame rate above it: the level below full, the render
// scale under nominal, the CPU-effort step. Bare "auto" hid all of
// it, so FPS could not be judged against what was given up for it
// (the pause Graphics tile already names the shed; this matches it).
// At full quality it reads exactly as before -- just the mode.
export function qualityLabel(d = {}) {
  const parts = [d.quality ?? '—']
  if (['trim','lean','bare'].includes(d.qualityLevel)) parts.push(d.qualityLevel)
  if (Number.isFinite(d.qualityScale) && d.qualityScale < .995)
    parts.push(Math.max(1, Math.round(Math.min(1, d.qualityScale) * 100)) + '%')
  if (d.qualityEffort > 0) parts.push('effort' + d.qualityEffort)
  return parts.join('·')
}

// Frame-time summary over the ring's live entries: average, p95, worst,
// mean FPS and the 1%-low FPS (the slowest hundredth of frames), which
// is the number that matches how stutter feels.
export function summarizeFrames(times, count) {
  const n = Math.min(count, times.length)
  if (!n) return {fps:0, avg:0, p95:0, worst:0, low1:0}
  const sorted = [...times.slice(0, n)].sort((a, b) => a - b)
  const avg = sorted.reduce((sum, ms) => sum + ms, 0) / n
  const slow = sorted.slice(Math.max(0, Math.floor(n * .99)))
  const slowAvg = slow.reduce((sum, ms) => sum + ms, 0) / slow.length
  return {
    fps: avg ? 1000 / avg : 0,
    avg,
    p95: sorted[Math.min(n - 1, Math.floor(n * .95))],
    worst: sorted[n - 1],
    low1: slowAvg ? 1000 / slowAvg : 0
  }
}

// sample(): the slow-changing facts, read at text-refresh time only —
// {calls, triangles, programs, geometries, textures, gpu:{buffers,
// textures, renderbuffers, total}, heap:{used,total,limit}|null,
// merged:{bytes,liveBytes}|null (island merged stores, room vs live),
// people, cars, enemies, heli, width, height, dpr, quality,
// qualityLevel, qualityScale, qualityEffort, city,
// position:{x,y,z}, speed, mode, hitches, freezes, worstHitch}
export function createDevStats({sample, doc = globalThis.document} = {}) {
  const times = new Float64Array(RING)
  let at = 0, filled = 0, stepMs = 0, renderMs = 0
  let lastText = 0, lastGraph = 0

  const el = doc.createElement('div')
  el.id = 'dev-stats'
  el.setAttribute('aria-hidden', 'true')
  el.style.cssText = 'position:fixed;left:10px;top:10px;z-index:40;pointer-events:none;' +
    'background:rgba(8,12,20,.78);color:#d7e6f5;border:1px solid rgba(140,190,240,.35);' +
    'border-radius:10px;padding:8px 10px;font:11px/1.5 ui-monospace,Menlo,Consolas,monospace;' +
    'white-space:pre;min-width:248px;backdrop-filter:blur(4px)'
  const head = doc.createElement('div')
  head.style.cssText = 'font-size:15px;font-weight:700;color:#fff'
  const graph = doc.createElement('canvas')
  graph.width = 248; graph.height = 44
  graph.style.cssText = 'display:block;margin:4px 0'
  const body = doc.createElement('div')
  el.append(head, graph, body)
  doc.body.append(el)
  const ctx2d = graph.getContext('2d')

  const drawGraph = () => {
    const {width:w, height:h} = graph
    ctx2d.clearRect(0, 0, w, h)
    // 16.7 ms and 33.3 ms guides (60 / 30 fps), graph top is 50 ms.
    ctx2d.fillStyle = 'rgba(140,190,240,.25)'
    for (const ms of [16.7, 33.3]) ctx2d.fillRect(0, h - ms / 50 * h, w, 1)
    const barW = w / RING
    for (let i = 0; i < filled; i++) {
      const ms = times[(at - filled + i + RING) % RING]
      ctx2d.fillStyle = ms <= 17.5 ? '#57d977' : ms <= 34 ? '#f2c94c' : '#ff5c5c'
      const bh = Math.min(h, ms / 50 * h)
      ctx2d.fillRect(i * barW, h - bh, Math.max(1, barW - .5), bh)
    }
  }

  const refresh = () => {
    const s = summarizeFrames(times, filled)
    const d = sample?.() ?? {}
    head.textContent = `${s.fps.toFixed(0)} FPS · ${s.avg.toFixed(1)} ms`
    const rows = [
      `frame p95 ${s.p95.toFixed(1)} · worst ${s.worst.toFixed(1)} · 1% low ${s.low1.toFixed(0)} fps`,
      `cpu step ${stepMs.toFixed(1)} ms · render ${renderMs.toFixed(1)} ms`,
      `draws ${formatCount(d.calls)} · tris ${formatCount(d.triangles)} · programs ${formatCount(d.programs)}`,
      `geometries ${formatCount(d.geometries)} · textures ${formatCount(d.textures)}`,
      d.gpu ? `GPU ${formatBytes(d.gpu.total)} (tex ${formatBytes(d.gpu.textures)} · buf ${formatBytes(d.gpu.buffers)} · rb ${formatBytes(d.gpu.renderbuffers)})` : null,
      d.heap ? `JS heap ${formatBytes(d.heap.used)} / ${formatBytes(d.heap.total)} (limit ${formatBytes(d.heap.limit)})` : 'JS heap — (Chrome only)',
      d.merged ? `merged stores ${formatBytes(d.merged.liveBytes)} live / ${formatBytes(d.merged.bytes)} room` : null,
      `people ${formatCount(d.people)} · cars ${formatCount(d.cars)} · enemies ${formatCount(d.enemies)} · heli ${d.heli ? 'yes' : 'no'}`,
      `${formatCount(d.width)}×${formatCount(d.height)} @${(d.dpr ?? 1).toFixed(2)}x · ${qualityLabel(d)} · ${d.city ?? '—'}`,
      d.position ? `pos ${d.position.x.toFixed(0)}, ${d.position.y.toFixed(0)}, ${d.position.z.toFixed(0)} · ${d.speed?.toFixed(1) ?? '—'} m/s · ${d.mode ?? '—'}` : null,
      `hitches ${formatCount(d.hitches)} · freezes ${formatCount(d.freezes)} · worst ${formatCount(d.worstHitch)} ms`
    ]
    body.textContent = rows.filter(Boolean).join('\n')
  }

  return {
    // One drawn frame: its wall interval and the main-thread split.
    frame(ms, step = 0, render = 0, now = performance.now()) {
      if (!(ms > 0) || ms > 1000) return
      times[at] = ms
      at = (at + 1) % RING
      filled = Math.min(RING, filled + 1)
      stepMs = stepMs * .8 + step * .2
      renderMs = renderMs * .8 + render * .2
      if (now - lastGraph >= 100) { lastGraph = now; drawGraph() }
      if (now - lastText >= 250) { lastText = now; refresh() }
    },
    stop() { el.remove() }
  }
}
