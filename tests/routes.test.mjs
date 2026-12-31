import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { registerRoutes } from '../lib/host/routes.js'

const fixture = fileURLToPath(new URL('./fixtures/fake-mcp-stdio.mjs', import.meta.url))

async function fixtureFiles() {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-mcp-link-routes-'))
  const home = join(dir, 'home')
  const profileDir = join(dir, 'profile')
  await mkdir(home, { recursive: true })
  await mkdir(profileDir, { recursive: true })
  const patchPath = join(profileDir, 'cordis.patch.yml')
  await writeFile(patchPath, '[]\n')
  const profile = { name: 'test', patchPath, home, cwd: dir }
  return { dir, profile }
}

function routeOf(loader, profile) {
  const routes = new Map()
  const logs = []
  registerRoutes({
    getConnection: () => ({
      fetch: {
        register: route => {
          routes.set(route.path, route)
          return async () => undefined
        },
      },
    }),
    getLoader: () => loader,
    getProfile: () => profile,
    getLiveReload: () => false,
    projects: [],
    log: {
      info: message => { logs.push(message) },
      warn: message => { logs.push(message) },
    },
    effect: register => { void register() },
  })
  return { routes, logs }
}

function request(body, path = '/api/mcp-setting/test') {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

test('routes a connection test through the authenticated /api handler', async () => {
  const files = await fixtureFiles()
  try {
    const config = {
      serverName: 'fake',
      transport: 'stdio',
      command: process.execPath,
      args: [fixture],
      env: { FAKE_MCP_CONFIG_TOKEN: 'configured-token' },
    }
    const loader = {
      entries: () => [{
        options: { id: 'mcp-fake', name: '@deepseek-ai/dsh-mcp-client', config },
        fiber: { state: 2, config },
      }],
    }
    const { routes, logs } = routeOf(loader, files.profile)
    const route = routes.get('/api/mcp-setting/test')
    assert.ok(route)
    assert.deepEqual(route.methods, ['POST'])
    const response = await route.fetch(request({ entryId: 'mcp-fake' }))
    assert.equal(response.status, 200)
    const payload = await response.json()
    assert.equal(payload.ok, true)
    assert.equal(payload.target, 'dsh')
    assert.equal(payload.connected, true)
    assert.equal(payload.toolCount, 2)
    assert.ok(logs.some(line => line.startsWith('mcp_setting.connection_tested:')))
    assert.ok(logs.every(line => !line.includes('configured-token')))
  } finally {
    await rm(files.dir, { recursive: true, force: true })
  }
})

test('routes a tool list request through the authenticated /api handler', async () => {
  const files = await fixtureFiles()
  try {
    const config = {
      serverName: 'fake',
      transport: 'stdio',
      command: process.execPath,
      args: [fixture],
      env: { FAKE_MCP_CONFIG_TOKEN: 'configured-token' },
    }
    const loader = {
      entries: () => [{
        options: { id: 'mcp-fake', name: '@deepseek-ai/dsh-mcp-client', config },
        fiber: { state: 2, config },
      }],
    }
    const { routes, logs } = routeOf(loader, files.profile)
    const route = routes.get('/api/mcp-setting/tools')
    assert.ok(route)
    assert.deepEqual(route.methods, ['POST'])
    const response = await route.fetch(request({ entryId: 'mcp-fake' }, '/api/mcp-setting/tools'))
    assert.equal(response.status, 200)
    const payload = await response.json()
    assert.equal(payload.ok, true)
    assert.equal(payload.target, 'dsh')
    assert.equal(payload.connected, true)
    assert.equal(payload.toolCount, 2)
    assert.deepEqual(payload.toolNames, ['alpha', 'beta'])
    assert.equal(payload.tools[0].name, 'alpha')
    assert.equal(payload.tools[0].description, 'first tool')
    assert.equal(payload.tools[0].parameters[0].name, 'query')
    assert.equal(payload.tools[0].parameters[0].required, true)
    assert.equal(payload.serverInstructions, 'fake instructions')
    assert.ok(logs.some(line => line.startsWith('mcp_setting.tools_listed:')))
    assert.ok(logs.every(line => !line.includes('configured-token')))

    const bad = await route.fetch(request({}, '/api/mcp-setting/tools'))
    assert.equal(bad.status, 400)
    const badPayload = await bad.json()
    assert.equal(badPayload.error.code, 'invalid-request')
  } finally {
    await rm(files.dir, { recursive: true, force: true })
  }
})

test('routes a reconnect through the authenticated /api handler', async () => {
  const files = await fixtureFiles()
  try {
    const config = {
      serverName: 'fake',
      transport: 'stdio',
      command: process.execPath,
      args: [fixture],
      env: { FAKE_MCP_CONFIG_TOKEN: 'configured-token' },
    }
    const calls = []
    const loader = {
      entries: () => [{
        options: { id: 'mcp-reconnect-route', name: '@deepseek-ai/dsh-mcp-client', config },
        fiber: {
          uid: 1,
          state: 2,
          config,
          update(next, noSave) {
            calls.push({ next, noSave })
          },
          async await() {},
        },
      }],
    }
    const { routes, logs } = routeOf(loader, files.profile)
    const route = routes.get('/api/mcp-setting/reconnect')
    assert.ok(route)
    assert.deepEqual(route.methods, ['POST'])
    const response = await route.fetch(request(
      { entryId: 'mcp-reconnect-route' },
      '/api/mcp-setting/reconnect',
    ))
    assert.equal(response.status, 200)
    const payload = await response.json()
    assert.equal(payload.ok, true)
    assert.equal(payload.reloaded, true)
    assert.equal(payload.test.connected, true)
    assert.equal(payload.test.toolCount, 2)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].noSave, true)
    assert.ok(logs.some(line => line.startsWith('mcp_setting.reconnect_completed:')))
    assert.ok(logs.every(line => !line.includes('configured-token')))
  } finally {
    await rm(files.dir, { recursive: true, force: true })
  }
})

test('returns 400 for a test request without a target', async () => {
  const files = await fixtureFiles()
  try {
    const { routes } = routeOf({ entries: () => [] }, files.profile)
    const route = routes.get('/api/mcp-setting/test')
    assert.ok(route)
    const response = await route.fetch(request({}))
    assert.equal(response.status, 400)
    const payload = await response.json()
    assert.equal(payload.ok, false)
    assert.equal(payload.error.code, 'invalid-request')
  } finally {
    await rm(files.dir, { recursive: true, force: true })
  }
})

test('returns 404 for an unknown entry id', async () => {
  const files = await fixtureFiles()
  try {
    const { routes } = routeOf({ entries: () => [] }, files.profile)
    const route = routes.get('/api/mcp-setting/test')
    assert.ok(route)
    const response = await route.fetch(request({ entryId: 'mcp-missing' }))
    assert.equal(response.status, 404)
    const payload = await response.json()
    assert.equal(payload.error.code, 'not-found')
  } finally {
    await rm(files.dir, { recursive: true, force: true })
  }
})

test('uses only Connection-supported fetch methods', async () => {
  const files = await fixtureFiles()
  try {
    const { routes } = routeOf({ entries: () => [] }, files.profile)
    assert.deepEqual(routes.get('/api/mcp-setting/entry')?.methods, ['GET', 'POST'])
    assert.deepEqual(routes.get('/api/mcp-setting/projects')?.methods, ['GET', 'POST'])
    for (const route of routes.values()) {
      for (const method of route.methods) {
        assert.ok(['GET', 'HEAD', 'POST'].includes(method), `unexpected method ${method}`)
      }
    }
  } finally {
    await rm(files.dir, { recursive: true, force: true })
  }
})

test('saves hidden MCP targets and returns them in scan', async () => {
  const files = await fixtureFiles()
  try {
    const { routes, logs } = routeOf({ entries: () => [] }, files.profile)
    const hiddenRoute = routes.get('/api/mcp-setting/hidden')
    assert.ok(hiddenRoute)
    assert.deepEqual(hiddenRoute.methods, ['POST'])
    const response = await hiddenRoute.fetch(request({
      hidden: ['source:abc', 'dsh:mcp-a', 'source:abc', ' ', 'source:xyz'],
    }, '/api/mcp-setting/hidden'))
    assert.equal(response.status, 200)
    const payload = await response.json()
    assert.deepEqual(payload, { ok: true, hidden: ['source:abc', 'dsh:mcp-a', 'source:xyz'] })
    assert.ok(logs.some(line => line.startsWith('mcp_setting.hidden_saved: count=3')))

    const scanRoute = routes.get('/api/mcp-setting/scan')
    assert.ok(scanRoute)
    const scanResponse = await scanRoute.fetch(new Request('http://localhost/api/mcp-setting/scan', { method: 'GET' }))
    assert.equal(scanResponse.status, 200)
    const scanPayload = await scanResponse.json()
    assert.deepEqual(scanPayload.hidden, ['source:abc', 'dsh:mcp-a', 'source:xyz'])

    const state = JSON.parse(await readFile(join(files.profile.home, 'mcp-setting', 'state.json'), 'utf8'))
    assert.deepEqual(state.hidden, ['source:abc', 'dsh:mcp-a', 'source:xyz'])
  } finally {
    await rm(files.dir, { recursive: true, force: true })
  }
})

test('rejects a hidden request with non-string entries', async () => {
  const files = await fixtureFiles()
  try {
    const { routes } = routeOf({ entries: () => [] }, files.profile)
    const hiddenRoute = routes.get('/api/mcp-setting/hidden')
    assert.ok(hiddenRoute)
    const response = await hiddenRoute.fetch(request({ hidden: ['source:abc', 42] }, '/api/mcp-setting/hidden'))
    assert.equal(response.status, 400)
    const payload = await response.json()
    assert.equal(payload.ok, false)
    assert.equal(payload.error.code, 'invalid-request')

    const tooMany = await hiddenRoute.fetch(request({
      hidden: Array.from({ length: 501 }, (_, index) => `source:${String(index)}`),
    }, '/api/mcp-setting/hidden'))
    assert.equal(tooMany.status, 400)
    const tooManyPayload = await tooMany.json()
    assert.equal(tooManyPayload.ok, false)
    assert.equal(tooManyPayload.error.code, 'too-many-hidden')
  } finally {
    await rm(files.dir, { recursive: true, force: true })
  }
})

test('creates and updates entries through POST /api/mcp-setting/entry', async () => {
  const files = await fixtureFiles()
  try {
    await writeFile(files.profile.patchPath, `- insert:
    - id: mcp-edit
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: edit
        transport: stdio
        command: old-command
`)
    const { routes, logs } = routeOf({ entries: () => [] }, files.profile)
    const route = routes.get('/api/mcp-setting/entry')
    assert.ok(route)

    const updateResponse = await route.fetch(request({
      entryId: 'mcp-edit',
      serverName: 'edited',
      transport: 'stdio',
      command: 'node',
      env: [],
      headers: [],
    }, '/api/mcp-setting/entry'))
    assert.equal(updateResponse.status, 200)
    const updated = await updateResponse.json()
    assert.equal(updated.ok, true)
    assert.equal(updated.restartRequired, true)
    assert.match(await readFile(files.profile.patchPath, 'utf8'), /serverName: edited/u)
    assert.ok(logs.some(line => line.includes('entry=mcp-edit') && line.includes('applied=false')))

    const createResponse = await route.fetch(request({
      serverName: 'added',
      transport: 'stdio',
      command: 'node',
      env: [],
      headers: [],
    }, '/api/mcp-setting/entry'))
    assert.equal(createResponse.status, 200)
    const created = await createResponse.json()
    assert.equal(created.ok, true)
    assert.equal(created.serverName, 'added')
    assert.match(await readFile(files.profile.patchPath, 'utf8'), /serverName: added/u)
    assert.ok(logs.some(line => line.includes(`entry=${created.entryId}`) && line.includes('entry_created')))
  } finally {
    await rm(files.dir, { recursive: true, force: true })
  }
})
