// RAM census: load a capture build dir, gc, sum retained CPU
// attribute arrays + texture image backing by scene-root group,
// with a canvas-texture breakdown and held() GPU totals. Promoted
// from out/bench scratch 2026-12-25 (perf audit): this is the
// before/after measure for memory work; bench.mjs prices textures
// at 4 B/texel and overstates KTX2 sets ~4x.
//   npm run capture && node scripts/ram-census.mjs out/capture '?proof'
import { chromium } from 'playwright-core'
import { existsSync, readdirSync } from 'node:fs'
import { resolve, extname, join } from 'node:path'
import { homedir } from 'node:os'

const root = resolve(process.argv[2] || '/tmp/ram-before')
const query = process.argv[3] || '?proof'
const cache = join(homedir(), '.cache/ms-playwright')
const executablePath = process.env.CHROME || readdirSync(cache)
  .filter(n => n.startsWith('chromium_headless_shell-')).sort().reverse()
  .map(n => join(cache, n, 'chrome-headless-shell-linux64/chrome-headless-shell'))
  .find(f => existsSync(f))
const browser = await chromium.launch({ executablePath, args: [
  '--use-angle=swiftshader', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader',
  '--enable-webgl', '--enable-precise-memory-info', '--js-flags=--expose-gc'] })
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 },
    deviceScaleFactor: 1, serviceWorkers: 'block' })
  page.on('pageerror', e => console.error('PAGEERROR', e.message))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    const path = resolve(root, url.pathname === '/' ? 'index.html' : '.' + url.pathname)
    if (url.origin !== 'http://localhost' || !path.startsWith(root + '/') || !existsSync(path))
      return route.abort()
    const type = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
      '.woff': 'font/woff', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.webp': 'image/webp' }
    return route.fulfill({ path, contentType: type[extname(path)] || 'application/octet-stream' })
  })
  await page.addInitScript(() => {
    window.__heapPeak = 0
    setInterval(() => { window.__heapPeak = Math.max(window.__heapPeak, performance.memory.usedJSHeapSize) }, 50)
  })
  const t0 = performance.now()
  await page.goto('http://localhost/' + query)
  for (let waited = 0; ; waited += 30000) {
    const state = await page.evaluate(() => ({
      study: !!window.study,
      stage: document.body.innerText.slice(0, 200).replace(/\s+/g, ' '),
      heapMB: Math.round(performance.memory.usedJSHeapSize / 1048576),
    })).catch(e => ({ error: e.message }))
    console.error('wait', waited / 1000 + 's', JSON.stringify(state))
    if (state.study) break
    if (waited > 900000) throw new Error('timeout waiting for study')
    await page.waitForTimeout(30000)
  }
  const readyMs = Math.round(performance.now() - t0)
  // Let idle warm/release work settle, then gc twice.
  await page.waitForTimeout(8000)
  const out = await page.evaluate(async () => {
    window.gc?.(); await new Promise(r => setTimeout(r, 500)); window.gc?.()
    const { ctx } = window.study
    const MB = 1048576
    const groups = {}
    const seenGeo = new Set(), seenAttr = new Set(), seenTex = new Set(), seenImg = new Set()
    const texKinds = {}
    let attrBytes = 0, attrNull = 0, indexBytes = 0, indexNull = 0, instBytes = 0
    let texImgBytes = 0, texCount = 0, meshes = 0, objects = 0
    const topGeos = []
    const groupOf = o => {
      let n = o
      while (n.parent && n.parent !== ctx.scene) n = n.parent
      return (n.name || n.type || '?').slice(0, 40)
    }
    const imgBytes = t => {
      const im = t.image
      if (!im) return 0
      if (im.data?.byteLength) return im.data.byteLength
      return (im.width || 0) * (im.height || 0) * (im.depth || 1) * 4
    }
    const imgKind = t => {
      const im = t.image
      if (!im) return 'none'
      if (typeof ImageBitmap !== 'undefined' && im instanceof ImageBitmap) return 'bitmap'
      if (im.tagName) return im.tagName
      if (im.data) return 'data:' + (im.data.constructor?.name || '?')
      if (im.getContext) return 'canvas'
      return 'other:' + Object.keys(im).slice(0, 3).join(',')
    }
    ctx.scene.traverse(o => {
      objects++
      if (!(o.isMesh || o.isPoints || o.isLine)) return
      meshes++
      const gname = groupOf(o)
      const G = groups[gname] ??= { meshes: 0, attrMB: 0, indexMB: 0, texMB: 0, instMB: 0 }
      G.meshes++
      if (o.isInstancedMesh && o.instanceMatrix?.array) {
        instBytes += o.instanceMatrix.array.byteLength
        G.instMB += o.instanceMatrix.array.byteLength / MB
        if (o.instanceColor?.array) { instBytes += o.instanceColor.array.byteLength; G.instMB += o.instanceColor.array.byteLength / MB }
      }
      for (const m of [o.material].flat()) {
        if (!m) continue
        const texs = new Set()
        for (const v of Object.values(m)) if (v?.isTexture) texs.add(v)
        for (const u of Object.values(m.uniforms || {})) {
          const v = u?.value
          for (const t of [v].flat()) if (t?.isTexture) texs.add(t)
        }
        for (const t of texs) {
          if (seenTex.has(t)) continue
          seenTex.add(t); texCount++
          const kind = imgKind(t)
          const k = texKinds[kind] ??= { n: 0, mb: 0 }
          k.n++
          if (t.image && !seenImg.has(t.image)) {
            seenImg.add(t.image)
            const b = imgBytes(t)
            texImgBytes += b; k.mb += b / MB; G.texMB += b / MB
          }
        }
      }
      const g = o.geometry
      if (!g || seenGeo.has(g)) return
      seenGeo.add(g)
      let gb = 0
      for (const a of Object.values(g.attributes)) {
        const buf = a.isInterleavedBufferAttribute ? a.data : a
        if (seenAttr.has(buf)) continue
        seenAttr.add(buf)
        if (buf.array) { attrBytes += buf.array.byteLength; gb += buf.array.byteLength; G.attrMB += buf.array.byteLength / MB }
        else attrNull++
      }
      if (g.index) {
        if (g.index.array) { indexBytes += g.index.array.byteLength; gb += g.index.array.byteLength; G.indexMB += g.index.array.byteLength / MB }
        else indexNull++
      }
      if (gb > 200000) topGeos.push([+(gb / MB).toFixed(2), o.name || o.type, gname,
        Object.keys(g.attributes).join('+'), o.isInstancedMesh ? 'inst' : o.isSkinnedMesh ? 'skin' : ''])
    })
    for (const G of Object.values(groups))
      for (const k of ['attrMB', 'indexMB', 'texMB', 'instMB']) G[k] = +G[k].toFixed(2)
    topGeos.sort((a, b) => b[0] - a[0])
    return {
      heapMB: +(performance.memory.usedJSHeapSize / MB).toFixed(1),
      heapPeakMB: +(window.__heapPeak / MB).toFixed(1),
      heapLimitMB: +(performance.memory.jsHeapSizeLimit / MB).toFixed(0),
      info: { geometries: ctx.renderer.info.memory.geometries,
        textures: ctx.renderer.info.memory.textures, programs: ctx.renderer.info.programs.length },
      meshes, objects, uniqueGeometries: seenGeo.size,
      retainedAttrMB: +(attrBytes / MB).toFixed(2), attrNullCount: attrNull,
      retainedIndexMB: +(indexBytes / MB).toFixed(2), indexNullCount: indexNull,
      instanceMatrixMB: +(instBytes / MB).toFixed(2),
      textureCount: texCount, textureImageMB: +(texImgBytes / MB).toFixed(2),
      texKinds: Object.fromEntries(Object.entries(texKinds).map(([k, v]) => [k, { n: v.n, mb: +v.mb.toFixed(2) }])),
      groups: Object.fromEntries(Object.entries(groups)
        .sort((a, b) => (b[1].attrMB + b[1].indexMB + b[1].texMB) - (a[1].attrMB + a[1].indexMB + a[1].texMB))
        .slice(0, 30)),
      topGeos: topGeos.slice(0, 25),
      shapes: ctx.shapes?.length,
      canvasDetail: (() => {
        const byImage = new Map()
        ctx.scene.traverse(o => {
          if (!(o.isMesh || o.isPoints || o.isLine) || !o.material) return
          for (const m of [o.material].flat()) {
            if (!m) continue
            const slots = []
            for (const [k, v] of Object.entries(m)) if (v?.isTexture) slots.push([k, v])
            for (const [k, u] of Object.entries(m.uniforms || {}))
              for (const t of [u?.value].flat()) if (t?.isTexture) slots.push(['u.' + k, t])
            for (const [slot, t] of slots) {
              const im = t.image
              if (!im || im.tagName !== 'CANVAS' || !(im.width > 1)) continue
              const e = byImage.get(im) ?? {mb: im.width * im.height * 4 / MB,
                w: im.width, h: im.height, tex: new Set(), slots: new Set(),
                mats: new Set(), names: new Set(), dynamic: false,
                onUpdate: false, uploaded: false, visible: false}
              e.tex.add(t); e.slots.add(slot); e.mats.add(m.type)
              e.names.add(t.name || m.name || '?')
              e.dynamic ||= !!t.userData.dynamic
              e.onUpdate ||= !!t.onUpdate
              e.uploaded ||= !!ctx.renderer.properties.get(t)?.__webglTexture
              let vis = o.visible, p = o.parent
              while (vis && p) { vis = p.visible; p = p.parent }
              e.visible ||= vis
              byImage.set(im, e)
            }
          }
        })
        const rows = [...byImage.values()].map(e => ({mb: +e.mb.toFixed(2),
          size: e.w + 'x' + e.h, textures: e.tex.size,
          slots: [...e.slots].slice(0, 4), mats: [...e.mats].slice(0, 3),
          names: [...e.names].slice(0, 3), dynamic: e.dynamic,
          onUpdate: e.onUpdate, uploaded: e.uploaded, visible: e.visible}))
        rows.sort((a, b) => b.mb - a.mb)
        const agg = {}
        for (const r of rows) {
          const k = [r.uploaded ? 'uploaded' : 'not-uploaded',
            r.textures > 1 ? 'shared-image' : 'own-image',
            r.dynamic ? 'dynamic' : 'static',
            r.onUpdate ? 'onUpdate' : 'no-onUpdate'].join('/')
          agg[k] = +(((agg[k] || 0) + r.mb)).toFixed(1)
        }
        return {aggMB: agg, top: rows.slice(0, 20)}
      })(),
      heldMB: ctx.held ? Object.fromEntries(Object.entries(ctx.held())
        .map(([k, v]) => [k, +(v / MB).toFixed(1)])) : null,
      // Merged tile stores: room (cap) against live, per store and total.
      // bytes is one side of the card; the GPU buffers hold it again.
      merged: ctx.island?.merged ? (() => {
        const m = ctx.island.merged
        const mb = b => +(b / MB).toFixed(2)
        return { bytes: m.bytes, liveBytes: m.liveBytes,
          roomMB: mb(m.bytes), liveMB: mb(m.liveBytes), slackMB: mb(m.bytes - m.liveBytes),
          stores: Object.fromEntries(Object.entries(m.stores).map(([name, s]) =>
            [name, { tiles: s.tiles, vertices: s.vertices, room: s.room,
              corners: s.corners, indexRoom: s.indexRoom, blank: s.blank,
              roomMB: mb(s.bytes), liveMB: mb(s.liveBytes), slackMB: mb(s.bytes - s.liveBytes) }])) }
      })() : null,
    }
  })
  console.log(JSON.stringify({ root, query, readyMs, ...out }, null, 1))
} finally { await browser.close() }
