import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// 客户端测试直接加载 TS 源码：Node 24 起支持类型擦除；
// 这里把源码里的 .js 相对路径解析到对应的 .ts 文件。
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.endsWith('.ts')) {
      const candidate = new URL(specifier.replace(/\.js$/u, '.ts'), context.parentURL)
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context)
    }
    return nextResolve(specifier, context)
  },
})

const { McpSettingsController } = await import('../src/client/controller.ts')

function dshEntry(entryId, serverName, transport, overrides = {}) {
  return {
    entryId,
    serverName,
    transport,
    envKeys: [],
    headerKeys: [],
    enabled: true,
    source: 'profile',
    editable: true,
    managed: true,
    ...overrides,
  }
}

function sourceServer(key, name, transport, overrides = {}) {
  return {
    key,
    name,
    transport,
    envKeys: [],
    secretEnvKeys: [],
    headerKeys: [],
    secretHeaderKeys: [],
    suggestedName: name,
    ...overrides,
  }
}

function sourceGroup(sourceId, servers) {
  return {
    sourceId,
    label: sourceId,
    path: `/tmp/${sourceId}`,
    scope: 'global',
    servers,
  }
}

function project(path, sources) {
  return { path, name: path, sources }
}

function scanOf(overrides = {}) {
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    profile: {
      name: 'desktop',
      patchPath: '/tmp/patch.yml',
      home: '/tmp/home',
      cwd: '/tmp/cwd',
      reload: 'live',
    },
    dsh: [],
    system: [],
    projects: [],
    savedProjects: [],
    hidden: [],
    warnings: [],
    ...overrides,
  }
}

function batchScan() {
  return scanOf({
    dsh: [
      dshEntry('mcp-a', 'a', 'stdio', { command: 'node' }),
      dshEntry('mcp-b', 'b', 'streamable-http', { url: 'http://127.0.0.1:1/mcp' }),
      dshEntry('mcp-sse', 'sse', 'sse', { url: 'http://127.0.0.1:2/sse' }),
    ],
    system: [
      sourceGroup('cursor', [
        sourceServer('src-1', 'one', 'stdio', { command: 'node', linkedEntryId: 'mcp-a' }),
        sourceServer('src-2', 'two', 'streamable-http', { url: 'http://127.0.0.1:3/mcp' }),
      ]),
    ],
    projects: [
      project('/tmp/project', [
        sourceGroup('vscode-project', [
          sourceServer('src-3', 'three', 'stdio', { command: 'node' }),
          sourceServer('src-4', 'four', 'stdio', { command: 'node' }),
        ]),
      ]),
    ],
    savedProjects: ['/tmp/project'],
  })
}

const workspaceSource = {
  subscribe: () => () => {},
  getSnapshot: () => ({ items: [], phase: 'ready', state: 'ready' }),
}

async function withController(scan, onTest, run, onTools) {
  const originalFetch = globalThis.fetch
  const requests = []
  const hiddenRequests = []
  const toolsRequests = []
  const hiddenState = [...(scan.hidden ?? [])]
  let active = 0
  let maxActive = 0
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url)
    if (path === '/api/mcp-setting/scan') return Response.json({ ...scan, hidden: [...hiddenState] })
    if (path === '/api/mcp-setting/hidden') {
      const body = JSON.parse(init.body)
      hiddenRequests.push([...body.hidden])
      hiddenState.splice(0, hiddenState.length, ...body.hidden)
      return Response.json({ ok: true, hidden: [...hiddenState] })
    }
    if (path === '/api/mcp-setting/tools') {
      const body = JSON.parse(init.body)
      const key = body.entryId === undefined ? `source:${body.key}` : `dsh:${body.entryId}`
      toolsRequests.push(key)
      const dsh = body.entryId !== undefined
      if (onTools !== undefined) return onTools(key, body)
      return Response.json({
        ok: true,
        target: dsh ? 'dsh' : 'source',
        ...(dsh ? { entryId: body.entryId } : { key: body.key }),
        serverName: key,
        transport: 'stdio',
        connected: true,
        durationMs: 5,
        checkedAt: new Date().toISOString(),
        protocolVersion: '2026-07-28',
        serverInfo: { name: 'fake', version: '1.0.0' },
        serverInstructions: 'use carefully',
        toolCount: 2,
        toolNames: ['alpha', 'beta'],
        tools: [
          {
            name: 'alpha',
            title: 'Alpha Tool',
            description: 'first tool',
            parameters: [
              { name: 'query', type: 'string', required: true, description: 'Search query' },
            ],
          },
          { name: 'beta', description: 'second tool', parameters: [] },
        ],
      })
    }
    if (path !== '/api/mcp-setting/test') throw new Error(`unexpected request ${path}`)
    const body = JSON.parse(init.body)
    const key = body.entryId === undefined ? `source:${body.key}` : `dsh:${body.entryId}`
    requests.push(key)
    active++
    maxActive = Math.max(maxActive, active)
    try {
      return await onTest(key, body)
    } finally {
      active--
    }
  }
  const controller = new McpSettingsController(workspaceSource)
  try {
    await controller.refresh()
    const injected = controller.inject()
    const store = injected.hooks.mcpSettings
    const snapshots = []
    store.subscribe(() => { snapshots.push(store.getSnapshot()) })
    await run({
      controller,
      injected,
      store,
      snapshots,
      requests,
      hiddenRequests,
      toolsRequests,
      maxActive: () => maxActive,
    })
  } finally {
    controller.dispose()
    globalThis.fetch = originalFetch
  }
}

test('test all probes grouped rows with bounded concurrency and reports summary', async () => {
  const delays = {
    'dsh:mcp-a': 20,
    'dsh:mcp-b': 60,
    'source:src-2': 30,
    'source:src-3': 40,
  }
  await withController(batchScan(), async (key) => {
    await new Promise(resolve => setTimeout(resolve, delays[key] ?? 10))
    if (key === 'source:src-3') {
      return Response.json({ ok: false, error: { code: 'boom', message: 'host error' } }, { status: 500 })
    }
    const connected = key !== 'source:src-2'
    const dsh = key.startsWith('dsh:')
    return Response.json({
      ok: true,
      target: dsh ? 'dsh' : 'source',
      ...(dsh ? { entryId: key.slice(4) } : { key: key.slice(7) }),
      serverName: key,
      transport: 'stdio',
      connected,
      durationMs: 12,
      checkedAt: new Date().toISOString(),
      ...(connected ? {} : { error: { code: 'network', message: 'offline' } }),
    })
  }, async ({ injected, store, snapshots, requests, maxActive }) => {
    const done = injected.testAll()
    const running = store.getSnapshot()
    assert.deepEqual(running.testAll, { total: 5, completed: 0 })
    assert.equal(running.busy.includes('test-all'), true)
    for (const key of ['dsh:mcp-a', 'dsh:mcp-b', 'source:src-1', 'source:src-2', 'source:src-3', 'source:src-4']) {
      assert.equal(running.tests[key].phase, 'running')
    }
    assert.equal(running.tests['dsh:mcp-sse'], undefined)

    await done
    const final = store.getSnapshot()
    assert.equal(maxActive(), 4)
    assert.deepEqual(requests.slice(0, 4), ['dsh:mcp-a', 'dsh:mcp-b', 'source:src-2', 'source:src-3'])
    assert.deepEqual(requests.slice(4), ['source:src-4'])
    assert.equal(requests.includes('source:src-1'), false)
    assert.equal(final.testAll, undefined)
    assert.equal(final.busy.includes('test-all'), false)
    assert.equal(final.tests['dsh:mcp-a'].phase, 'done')
    assert.equal(final.tests['dsh:mcp-a'].result.connected, true)
    assert.equal(final.tests['source:src-1'].phase, 'done')
    assert.equal(final.tests['source:src-1'].result.connected, true)
    assert.equal(final.tests['source:src-1'].result.target, 'source')
    assert.equal(final.tests['source:src-1'].result.key, 'src-1')
    assert.equal(final.tests['source:src-1'].result.entryId, undefined)
    assert.equal(final.tests['source:src-2'].phase, 'done')
    assert.equal(final.tests['source:src-2'].result.connected, false)
    assert.equal(final.tests['source:src-3'].phase, 'error')
    assert.equal(final.tests['source:src-4'].phase, 'done')
    assert.deepEqual(final.notice, {
      kind: 'tested-all',
      connected: 3,
      failed: 2,
      rows: 6,
      failedNames: ['two', 'three'],
    })

    const progress = []
    for (const snapshot of snapshots) {
      if (snapshot.testAll !== undefined && progress.at(-1) !== snapshot.testAll.completed) {
        progress.push(snapshot.testAll.completed)
      }
    }
    assert.deepEqual(progress, [0, 1, 2, 3, 4, 5])
  })
})

function toolListResponse(key, body, toolName) {
  return Response.json({
    ok: true,
    target: body.entryId === undefined ? 'source' : 'dsh',
    ...(body.entryId === undefined ? { key: body.key } : { entryId: body.entryId }),
    serverName: key,
    transport: 'stdio',
    connected: true,
    durationMs: 5,
    checkedAt: new Date().toISOString(),
    toolCount: 1,
    toolNames: [toolName],
    tools: [{ name: toolName, parameters: [] }],
  })
}

test('a stale tools response does not overwrite a newer request', async () => {
  let releaseFirst
  const firstResponse = new Promise(resolve => {
    releaseFirst = () => resolve(toolListResponse('source:src-2', { key: 'src-2' }, 'stale'))
  })
  let calls = 0
  await withController(batchScan(), async () => {
    throw new Error('unexpected connection test request')
  }, async ({ injected, store, toolsRequests }) => {
    const target = { kind: 'source', key: 'src-2' }
    const firstLoad = injected.toggleTools(target)
    assert.equal(store.getSnapshot().tools['source:src-2'].phase, 'loading')
    await injected.setHidden('source:src-2', true, 'two')
    assert.equal(store.getSnapshot().tools['source:src-2'], undefined)
    await injected.setHidden('source:src-2', false)
    await injected.toggleTools(target)
    assert.equal(store.getSnapshot().tools['source:src-2'].result.tools[0].name, 'fresh')
    releaseFirst()
    await firstLoad
    assert.equal(store.getSnapshot().tools['source:src-2'].result.tools[0].name, 'fresh')
    assert.deepEqual(toolsRequests, ['source:src-2', 'source:src-2'])
  }, async (key, body) => {
    calls++
    if (calls === 1) return firstResponse
    return toolListResponse(key, body, 'fresh')
  })
})

test('test all shares one probe for linked rows, including an untestable DSH entry', async () => {
  const scan = scanOf({
    dsh: [
      dshEntry('mcp-a', 'a', 'streamable-http', { url: 'http://127.0.0.1:1/mcp' }),
      dshEntry('mcp-b', 'b', 'stdio', { command: 'node' }),
      dshEntry('mcp-sse', 'sse', 'sse', { url: 'http://127.0.0.1:2/sse' }),
    ],
    system: [
      sourceGroup('cursor', [
        sourceServer('src-l1', 'linked-one', 'streamable-http', {
          url: 'http://127.0.0.1:1/mcp',
          linkedEntryId: 'mcp-a',
        }),
        sourceServer('src-l2', 'linked-two', 'streamable-http', {
          url: 'http://127.0.0.1:1/mcp',
          linkedEntryId: 'mcp-a',
        }),
        sourceServer('src-unlinked', 'unlinked', 'stdio', { command: 'node' }),
        sourceServer('src-sse-linked', 'sse-one', 'stdio', {
          command: 'node',
          linkedEntryId: 'mcp-sse',
        }),
      ]),
    ],
    projects: [
      project('/tmp/project', [
        sourceGroup('vscode-project', [
          sourceServer('src-b-linked', 'b-linked', 'stdio', { command: 'node', linkedEntryId: 'mcp-b' }),
          sourceServer('src-sse-linked-2', 'sse-two', 'stdio', {
            command: 'node',
            linkedEntryId: 'mcp-sse',
          }),
        ]),
      ]),
    ],
  })
  await withController(scan, async (key) => {
    await new Promise(resolve => setTimeout(resolve, 10))
    const dsh = key.startsWith('dsh:')
    return Response.json({
      ok: true,
      target: dsh ? 'dsh' : 'source',
      ...(dsh ? { entryId: key.slice(4) } : { key: key.slice(7) }),
      serverName: key,
      transport: 'stdio',
      connected: true,
      durationMs: 10,
      checkedAt: new Date().toISOString(),
    })
  }, async ({ injected, store, requests, maxActive }) => {
    await injected.testAll()
    const final = store.getSnapshot()
    assert.equal(maxActive(), 4)
    assert.deepEqual(requests, [
      'dsh:mcp-a',
      'dsh:mcp-b',
      'source:src-unlinked',
      'source:src-sse-linked',
    ])
    assert.equal(requests.includes('source:src-l1'), false)
    assert.equal(requests.includes('source:src-l2'), false)
    assert.equal(requests.includes('source:src-b-linked'), false)
    assert.equal(requests.includes('source:src-sse-linked-2'), false)
    for (const key of [
      'dsh:mcp-a',
      'dsh:mcp-b',
      'source:src-l1',
      'source:src-l2',
      'source:src-unlinked',
      'source:src-b-linked',
      'source:src-sse-linked',
      'source:src-sse-linked-2',
    ]) {
      assert.equal(final.tests[key].phase, 'done', key)
      assert.equal(final.tests[key].result.connected, true, key)
    }
    assert.equal(final.tests['dsh:mcp-a'].result.target, 'dsh')
    assert.equal(final.tests['dsh:mcp-a'].result.entryId, 'mcp-a')
    assert.equal(final.tests['source:src-l1'].result.target, 'source')
    assert.equal(final.tests['source:src-l1'].result.key, 'src-l1')
    assert.equal(final.tests['source:src-l1'].result.entryId, undefined)
    assert.equal(final.tests['source:src-l2'].result.key, 'src-l2')
    assert.equal(final.tests['source:src-b-linked'].result.key, 'src-b-linked')
    assert.equal(final.tests['source:src-sse-linked'].result.key, 'src-sse-linked')
    assert.equal(final.tests['source:src-sse-linked-2'].result.key, 'src-sse-linked-2')
    assert.deepEqual(final.notice, {
      kind: 'tested-all',
      connected: 4,
      failed: 0,
      rows: 8,
      failedNames: [],
    })
  })
})

test('hidden MCPs are skipped by test all and lose their row result', async () => {
  await withController(batchScan(), async (key) => {
    const dsh = key.startsWith('dsh:')
    return Response.json({
      ok: true,
      target: dsh ? 'dsh' : 'source',
      ...(dsh ? { entryId: key.slice(4) } : { key: key.slice(7) }),
      serverName: key,
      transport: 'stdio',
      connected: true,
      durationMs: 10,
      checkedAt: new Date().toISOString(),
    })
  }, async ({ injected, store, requests, hiddenRequests }) => {
    await injected.testAll()
    assert.equal(store.getSnapshot().tests['source:src-2'].phase, 'done')
    const firstBatch = requests.length

    assert.equal(await injected.setHidden('source:src-2', true, 'two'), true)
    let snapshot = store.getSnapshot()
    assert.deepEqual(snapshot.data.hidden, ['source:src-2'])
    assert.equal(snapshot.tests['source:src-2'], undefined)
    assert.deepEqual(snapshot.notice, {
      kind: 'target-hidden',
      key: 'source:src-2',
      hidden: true,
      label: 'two',
    })

    const beforeHiddenTest = requests.length
    assert.equal(await injected.test({ kind: 'source', key: 'src-2' }), undefined)
    assert.equal(requests.length, beforeHiddenTest)

    await injected.testAll()
    snapshot = store.getSnapshot()
    const secondBatch = requests.slice(firstBatch)
    assert.equal(secondBatch.includes('source:src-2'), false)
    assert.equal(secondBatch.length, 4)
    assert.deepEqual(snapshot.notice, {
      kind: 'tested-all',
      connected: 4,
      failed: 0,
      rows: 5,
      failedNames: [],
    })

    assert.equal(await injected.setHidden('source:src-2', false, 'two'), true)
    snapshot = store.getSnapshot()
    assert.deepEqual(snapshot.data.hidden, [])
    assert.deepEqual(snapshot.notice, {
      kind: 'target-hidden',
      key: 'source:src-2',
      hidden: false,
      label: 'two',
    })
    assert.deepEqual(hiddenRequests, [['source:src-2'], []])
  })
})

test('tools are loaded on demand, cached, reloaded and cleared when hidden', async () => {
  await withController(batchScan(), async () => {
    throw new Error('unexpected connection test request')
  }, async ({ controller, injected, store, toolsRequests }) => {
    const target = { kind: 'source', key: 'src-2' }
    const first = injected.toggleTools(target)
    assert.equal(store.getSnapshot().tools['source:src-2'].phase, 'loading')
    await first
    let snapshot = store.getSnapshot()
    assert.equal(snapshot.tools['source:src-2'].phase, 'done')
    assert.equal(snapshot.tools['source:src-2'].expanded, true)
    assert.equal(snapshot.tools['source:src-2'].result.serverInstructions, 'use carefully')
    assert.deepEqual(snapshot.tools['source:src-2'].result.tools.map(tool => tool.name), ['alpha', 'beta'])
    assert.deepEqual(toolsRequests, ['source:src-2'])

    await injected.toggleTools(target)
    snapshot = store.getSnapshot()
    assert.equal(snapshot.tools['source:src-2'].expanded, false)
    assert.deepEqual(toolsRequests, ['source:src-2'])

    await injected.toggleTools(target)
    snapshot = store.getSnapshot()
    assert.equal(snapshot.tools['source:src-2'].expanded, true)
    assert.deepEqual(toolsRequests, ['source:src-2'])

    const reload = injected.loadTools(target)
    let loading = store.getSnapshot().tools['source:src-2']
    assert.equal(loading.phase, 'loading')
    assert.equal(loading.expanded, true)
    assert.equal(loading.previous?.serverInstructions, 'use carefully')
    await injected.toggleTools(target)
    loading = store.getSnapshot().tools['source:src-2']
    assert.equal(loading.phase, 'loading')
    assert.equal(loading.expanded, false)
    await reload
    snapshot = store.getSnapshot()
    assert.equal(snapshot.tools['source:src-2'].phase, 'done')
    assert.equal(snapshot.tools['source:src-2'].expanded, false)
    assert.deepEqual(toolsRequests, ['source:src-2', 'source:src-2'])
    await injected.toggleTools(target)
    assert.equal(store.getSnapshot().tools['source:src-2'].expanded, true)
    assert.deepEqual(toolsRequests, ['source:src-2', 'source:src-2'])

    await controller.refresh()
    assert.deepEqual(store.getSnapshot().tools, {})
    await injected.loadTools(target)
    assert.equal(store.getSnapshot().tools['source:src-2'].phase, 'done')

    await injected.setHidden('source:src-2', true, 'two')
    snapshot = store.getSnapshot()
    assert.equal(snapshot.tools['source:src-2'], undefined)
    await injected.toggleTools(target)
    assert.equal(store.getSnapshot().tools['source:src-2'], undefined)
    assert.deepEqual(toolsRequests, ['source:src-2', 'source:src-2', 'source:src-2'])
  })
})
