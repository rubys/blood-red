// Requests per second, latency and memory for both blogs. Run bench/setup first.
import http from 'node:http'
import { spawn, execFile, execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { promisify } from 'node:util'

const WORK = new URL('work', import.meta.url).pathname
const run = promisify(execFile)
const sleep = ms => new Promise(done => setTimeout(done, ms))
const key = readFileSync(`${WORK}/key`, 'utf8').trim()
const css = readdirSync(`${WORK}/rails-blog/public/assets`).find(f => /^tailwind-.*\.css$/.test(f))

const rails = processes => ({
  cwd: `${WORK}/rails-blog`, cmd: ['bundle', 'exec', 'puma', '-C', 'config/puma.rb'],
  db: 'storage/production.sqlite3', css: `/assets/${css}`, settle: processes > 1 ? 1500 : 200,
  env: {
    RAILS_ENV: 'production', SECRET_KEY_BASE: key, RAILS_LOG_LEVEL: 'warn',
    ...(processes > 1 ? { WEB_CONCURRENCY: `${processes}` } : {})
  }
})
const setups = {
  'blood, 1 process': {
    cwd: `${WORK}/blood/examples/blog`, cmd: ['bin/blog'], db: 'storage/app.sqlite3',
    css: '/assets/tailwind.css', settle: 200, env: {}
  },
  'rails, 1 process x 3 threads': rails(1),
  'rails, 12 processes x 3 threads': rails(12)
}

let port = 4300
const children = []
process.on('exit', () => children.forEach(c => c.kill('SIGTERM')))

function request(method, path, body, headers = {}, agent) {
  const form = body
    ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) }
    : {}
  return new Promise((resolve, reject) => {
    const req = http.request({ host: 'localhost', port, method, path, agent, headers: { ...headers, ...form } }, res => {
      let text = ''
      res.on('data', d => text += d)
      res.on('end', () => resolve({ status: res.statusCode, body: text, headers: res.headers }))
    })
    req.on('error', reject)
    req.setTimeout(10000, () => req.destroy(new Error('timeout')))
    req.end(body)
  })
}

async function wrk(path, connections, seconds) {
  const { stdout } = await run('wrk', [`-t${Math.min(4, connections)}`, `-c${connections}`, `-d${seconds}s`,
    '--latency', `http://localhost:${port}${path}`])
  const find = rx => stdout.match(rx)?.[1]
  const problems = [find(/Non-2xx or 3xx responses: (\d+)/), find(/Socket errors: (.*)/)].filter(Boolean)
  return {
    rate: Math.round(find(/Requests\/sec:\s+([\d.]+)/)), p50: find(/^ +50% +(\S+)/m), p99: find(/^ +99% +(\S+)/m),
    problems: problems.length ? `  PROBLEMS: ${problems.join('; ')}` : ''
  }
}

// The server and its worker processes.
const family = pid => [pid, ...execFileSync('ps', ['-axo', 'pid=,ppid=']).toString().trim().split('\n')
  .map(line => line.trim().split(/\s+/).map(Number)).filter(([, parent]) => parent === pid).map(([p]) => p)]

const LINUX = process.platform === 'linux'
const TICKS = LINUX ? +execFileSync('getconf', ['CLK_TCK']) : 0

function cpuSeconds(pids) {
  if (LINUX) {
    // User and system time, counted from after the command name, which can contain spaces.
    return pids.reduce((sum, p) => {
      const f = readFileSync(`/proc/${p}/stat`, 'utf8').replace(/.*\) /s, '').split(' ')
      return sum + (+f[11] + +f[12]) / TICKS
    }, 0)
  }
  return execFileSync('ps', ['-o', 'time=', '-p', pids.join(',')]).toString().trim().split('\n')
    .reduce((sum, t) => sum + t.trim().split(':').reduce((s, part) => s * 60 + +part, 0), 0)
}

// Linux divides shared memory among the processes that share it (PSS). macOS's footprint may not.
function megabytes(pids) {
  if (LINUX) {
    const kb = p => +readFileSync(`/proc/${p}/smaps_rollup`, 'utf8').match(/^Pss:\s+(\d+) kB/m)[1]
    return Math.round(pids.reduce((sum, p) => sum + kb(p), 0) / 1024)
  }
  const out = execFileSync('footprint', pids.flatMap(p => ['-p', `${p}`])).toString()
  const unit = { KB: 1 / 1024, MB: 1, GB: 1024 }
  return Math.round([...out.matchAll(/Footprint: ([\d.]+) (KB|MB|GB)/g)].reduce((s, m) => s + m[1] * unit[m[2]], 0))
}

// Every run starts from the same rows.
const saved = s => `${WORK}/${s.db.replaceAll('/', '_')}.clean`
for (const s of new Set(Object.values(setups))) {
  execFileSync('sqlite3', [`${s.cwd}/${s.db}`, 'pragma wal_checkpoint(truncate)'])
  copyFileSync(`${s.cwd}/${s.db}`, saved(s))
}
function reset(s) {
  for (const end of ['-wal', '-shm']) rmSync(`${s.cwd}/${s.db}${end}`, { force: true })
  copyFileSync(saved(s), `${s.cwd}/${s.db}`)
}

async function addComments(count, atOnce) {
  const page = await request('GET', '/articles/3')
  const token = page.body.match(/action="\/articles\/3\/comments".*?name="authenticity_token" value="([^"]+)"/s)?.[1]
  const cookie = (page.headers['set-cookie'] || []).map(c => c.split(';')[0]).join('; ')
  const body = new URLSearchParams({
    'comment[commenter]': 'A', 'comment[body]': 'B', ...(token ? { authenticity_token: token } : {})
  }).toString()
  const agent = new http.Agent({ keepAlive: true, maxSockets: atOnce })
  const statuses = {}, times = []
  let left = count
  const start = performance.now()
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (left-- > 0) {
      const t = performance.now()
      const { status } = await request('POST', '/articles/3/comments', body, cookie ? { cookie } : {}, agent)
      times.push(performance.now() - t)
      statuses[status] = (statuses[status] || 0) + 1
    }
  }))
  const seconds = (performance.now() - start) / 1000
  agent.destroy()
  times.sort((a, b) => a - b)
  const at = part => times[Math.floor(count * part)].toFixed(1)
  return `${Math.round(count / seconds)}/s  p50 ${at(.5)}ms  p99 ${at(.99)}ms  ${JSON.stringify(statuses)}`
}

for (let round = 1; round <= 2; round++) {
  for (const [name, s] of Object.entries(setups)) {
    port++
    reset(s)
    const server = spawn(s.cmd[0], s.cmd.slice(1),
      { cwd: s.cwd, env: { ...process.env, ...s.env, PORT: `${port}` }, stdio: 'ignore' })
    children.push(server)
    for (let tries = 0; ; tries++) {
      if ((await request('GET', '/articles/1').catch(() => ({}))).status === 200) break
      if (tries > 3000) throw new Error(`${name} didn't start`)
      await sleep(10)
    }
    await sleep(s.settle)
    console.log(`round ${round}: ${name}`)
    const show = (what, value) => console.log('   ', what.padEnd(18), value)
    const idle = megabytes(family(server.pid))
    await wrk('/articles/1', 32, 3)
    await wrk('/articles', 32, 1)
    const pages = {
      'article page': '/articles/1', 'article list': '/articles', 'new article form': '/articles/new',
      'article JSON': '/articles/1.json', stylesheet: s.css
    }
    for (const [what, path] of Object.entries(pages)) {
      const pids = family(server.pid), cpu = cpuSeconds(pids), start = performance.now()
      const r = await wrk(path, 32, 2)
      const cores = (cpuSeconds(pids) - cpu) / ((performance.now() - start) / 1000)
      show(what, `${r.rate}/s  p50 ${r.p50}  p99 ${r.p99}  ${cores.toFixed(1)} cores${r.problems}`)
    }
    const one = await wrk('/articles/1', 1, 1)
    show('one visitor', `p50 ${one.p50}  p99 ${one.p99}`)
    show('add a comment', await addComments(1500, 16))
    show('memory', `${idle} MB idle, ${megabytes(family(server.pid))} MB after load`)
    server.kill('SIGTERM')
    await new Promise(done => server.on('exit', done))
    await sleep(300)
  }
}
Object.values(setups).forEach(reset)
