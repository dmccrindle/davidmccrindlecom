import { defineConfig, loadEnv } from 'vite'
import { resolve } from 'path'
import fs from 'fs'

function csvField(v) {
  const s = String(v ?? '')
  return s.includes(',') || s.includes('"') || s.includes('\n')
    ? '"' + s.replace(/"/g, '""') + '"'
    : s
}

function apiHandler(fn) {
  return (req, res) => {
    if (req.method !== 'POST') { res.statusCode = 405; res.end(); return }
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      try {
        fn(JSON.parse(body), res)
      } catch (e) {
        res.statusCode = 500
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ ok: false, error: e.message }))
      }
    })
  }
}

function readCSV() {
  const csvPath = resolve(__dirname, 'public/data/concerts.csv')
  const text = fs.readFileSync(csvPath, 'utf8')
  const lines = text.split('\n')
  const header = lines[0]
  const dataLines = lines.slice(1).filter(l => l.trim())
  return { csvPath, header, dataLines }
}

function cmsApi() {
  return {
    name: 'cms-api',
    configureServer(server) {
      server.middlewares.use('/api/add-concert', apiHandler((d, res) => {
        const { csvPath, header, dataLines } = readCSV()
        const row = [d.date, d.artist, d.support, d.festival ? 'Yes' : '', d.tour, d.venue, d.city, d.country, d.friends, d.notes].map(csvField).join(',')
        fs.writeFileSync(csvPath, header + '\n' + dataLines.join('\n') + '\n' + row + '\n', 'utf8')
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ ok: true }))
      }))

      server.middlewares.use('/api/edit-concert', apiHandler((d, res) => {
        const { csvPath, header, dataLines } = readCSV()
        const idx = parseInt(d.rowIndex)
        if (idx < 0 || idx >= dataLines.length) throw new Error('Invalid row index')
        dataLines[idx] = [d.date, d.artist, d.support, d.festival ? 'Yes' : '', d.tour, d.venue, d.city, d.country, d.friends, d.notes].map(csvField).join(',')
        fs.writeFileSync(csvPath, header + '\n' + dataLines.join('\n') + '\n', 'utf8')
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ ok: true }))
      }))

      server.middlewares.use('/api/delete-concert', apiHandler((d, res) => {
        const { csvPath, header, dataLines } = readCSV()
        const idx = parseInt(d.rowIndex)
        if (idx < 0 || idx >= dataLines.length) throw new Error('Invalid row index')
        dataLines.splice(idx, 1)
        fs.writeFileSync(csvPath, header + '\n' + dataLines.join('\n') + '\n', 'utf8')
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ ok: true }))
      }))
    },
  }
}

// Dev-only: serve /api/live-archive. Runs the real handler when Upstash creds are in
// .env.local (vercel env pull .env.local); otherwise serves scripts/la-seed.json read-only.
function liveArchiveApi() {
  return {
    name: 'live-archive-api',
    configureServer(server) {
      server.middlewares.use('/api/live-archive', async (req, res) => {
        const send = (code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)) }
        try {
          const url = new URL(req.originalUrl || req.url, 'http://localhost')
          let body = {}
          if (req.method === 'POST') {
            const raw = await new Promise(r => { let b = ''; req.on('data', c => { b += c }); req.on('end', () => r(b)) })
            body = raw ? JSON.parse(raw) : {}
          }
          if (!process.env.UPSTASH_REDIS_REST_URL) {
            if (req.method !== 'GET') return send(503, { error: 'Upstash is not configured locally. Run: vercel env pull .env.local' })
            const seedPath = resolve(__dirname, 'scripts/la-seed.json')
            const seed = fs.existsSync(seedPath) ? JSON.parse(fs.readFileSync(seedPath, 'utf8')) : { venues: {}, artists: {} }
            return send(200, { venues: seed.venues, venueAliases: {}, artists: seed.artists, artistAliases: {}, seed: true })
          }
          const mod = await server.ssrLoadModule('/api/live-archive.js')
          const shim = {
            status(c) { res.statusCode = c; return shim },
            json(o) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); return shim },
            setHeader: (...a) => res.setHeader(...a),
            end: (...a) => res.end(...a),
          }
          await mod.default(Object.assign(req, { query: Object.fromEntries(url.searchParams), body, laDevBypass: true }), shim)
        } catch (e) {
          send(500, { error: e.message })
        }
      })
    },
  }
}

// Dev-only: /api/story (recap story images). Reads the sheet and, if .env.local has the
// Upstash creds, the store; it never writes.
function storyApi() {
  return {
    name: 'story-api',
    configureServer(server) {
      server.middlewares.use('/api/story', async (req, res) => {
        try {
          const url = new URL(req.originalUrl || req.url, 'http://localhost')
          const mod = await server.ssrLoadModule('/api/story.js')
          const buf = await mod.renderStory(Number(url.searchParams.get('y')), String(url.searchParams.get('c') || ''))
          if (!buf) { res.statusCode = 404; return res.end('No such story') }
          res.setHeader('Content-Type', 'image/png')
          res.end(buf)
        } catch (e) {
          res.statusCode = 500
          res.end(e.message)
        }
      })
    },
  }
}

// Dev-only: /api/setlist, read-only (serves cached setlists; never calls setlist.fm or writes)
function setlistApi() {
  return {
    name: 'setlist-api',
    configureServer(server) {
      // Read-only: photos uploaded in the CMS
      server.middlewares.use('/api/la-photo', async (req, res) => {
        try {
          const url = new URL(req.originalUrl || req.url, 'http://localhost')
          const mod = await server.ssrLoadModule('/api/la-photo.js')
          const shim = {
            status(c) { res.statusCode = c; return shim },
            setHeader: (...a) => res.setHeader(...a),
            end: (...a) => res.end(...a),
          }
          await mod.default({ query: Object.fromEntries(url.searchParams) }, shim)
        } catch (e) { res.statusCode = 500; res.end(e.message) }
      })
      server.middlewares.use('/api/setlist', async (req, res) => {
        res.setHeader('Content-Type', 'application/json')
        try {
          const key = new URL(req.originalUrl || req.url, 'http://localhost').searchParams.get('key') || ''
          const core = await server.ssrLoadModule('/api/_lib/la-core.js')
          const { SETLISTS } = await server.ssrLoadModule('/api/_lib/setlistfm.js')
          const { publicRec } = await server.ssrLoadModule('/api/setlist.js')
          const rec = core.hasStore() ? await core.getOne(SETLISTS, key) : null
          res.end(JSON.stringify(publicRec(rec)))
        } catch (e) {
          res.statusCode = 500
          res.end(JSON.stringify({ error: e.message }))
        }
      })
    },
  }
}

// Custom plugin: rewrites deep sub-routes to their page's index.html
// so that refreshing on a History API URL (e.g. /live-archive/artists/coldplay)
// serves the right HTML rather than a 404.
function mpaFallback() {
  return {
    name: 'mpa-fallback',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url.split('?')[0]

        // Don't rewrite real file requests (JS, CSS, assets, etc.)
        if (/\.\w+$/.test(url)) return next()

        if (url.startsWith('/live-archive')) {
          req.url = '/live-archive/index.html'
        } else if (url.startsWith('/concert-archive')) {
          res.statusCode = 301
          res.setHeader('Location', url.replace('/concert-archive', '/live-archive'))
          res.end()
          return
        } else if (url.startsWith('/experience/portfolio')) {
          req.url = '/experience/portfolio/index.html'
        } else if (url.startsWith('/about-me')) {
          req.url = '/about-me/index.html'
        } else if (url.startsWith('/experience')) {
          req.url = '/experience/index.html'
        } else if (url.startsWith('/say-hi')) {
          req.url = '/say-hi/index.html'
        } else if (url.startsWith('/cms')) {
          req.url = '/cms/index.html'
        } else if (url.startsWith('/vibin')) {
          req.url = '/vibin/index.html'
        }

        next()
      })
    },
  }
}

export default defineConfig(({ mode }) => {
 // Upstash keys are Production-only in Vercel; fall back to .env.production.local for local dev
 const env = { ...loadEnv('production', process.cwd(), ''), ...loadEnv(mode, process.cwd(), '') }
 for (const k of ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN']) if (env[k] && !process.env[k]) process.env[k] = env[k]
 return {
  root: '.',
  appType: 'mpa',
  plugins: [cmsApi(), liveArchiveApi(), storyApi(), setlistApi(), mpaFallback()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        aboutMe: resolve(__dirname, 'about-me/index.html'),
        experience: resolve(__dirname, 'experience/index.html'),
        liveArchive: resolve(__dirname, 'live-archive/index.html'),
        sayHi: resolve(__dirname, 'say-hi/index.html'),
        portfolio: resolve(__dirname, 'experience/portfolio/index.html'),
        login: resolve(__dirname, 'login/index.html'),
        cms: resolve(__dirname, 'cms/index.html'),
        vibin: resolve(__dirname, 'vibin/index.html'),
      },
    },
  },
 }
})
