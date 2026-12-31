import assert from 'node:assert/strict'
import test from 'node:test'
import { collectTestGroups, isDshTestable, isSourceTestable, testKeyOf } from '../src/client/test-targets.ts'

function dshEntry(entryId, transport, overrides = {}) {
  return {
    entryId,
    serverName: entryId,
    transport,
    envKeys: [],
    headerKeys: [],
    enabled: true,
    source: 'profile',
    editable: true,
    managed: false,
    ...overrides,
  }
}

function sourceServer(key, transport, overrides = {}) {
  return {
    key,
    name: key,
    transport,
    envKeys: [],
    secretEnvKeys: [],
    headerKeys: [],
    secretHeaderKeys: [],
    suggestedName: key,
    ...overrides,
  }
}

function group(sourceId, servers) {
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

const dshTarget = entryId => ({ kind: 'dsh', entryId })
const sourceTarget = key => ({ kind: 'source', key })
const testGroup = (primary, members, label) => ({ primary, members, label })

test('collects testable MCPs in page order: DSH, system, project', () => {
  const data = {
    dsh: [
      dshEntry('mcp-idea', 'streamable-http'),
      dshEntry('mcp-sse', 'sse'),
      dshEntry('mcp-disabled', 'stdio', { enabled: false }),
    ],
    system: [
      group('cursor', [
        sourceServer('cursor-stdio', 'stdio', { command: 'node' }),
        sourceServer('cursor-sse', 'sse', { url: 'http://127.0.0.1:1/sse' }),
        sourceServer('cursor-missing', 'stdio'),
        sourceServer('cursor-unsupported', 'streamable-http', {
          url: 'http://127.0.0.1:2/mcp',
          unsupported: 'needs input',
        }),
        sourceServer('cursor-disabled', 'stdio', { command: 'node', disabled: true }),
        sourceServer('cursor-http', 'streamable-http', { url: 'http://127.0.0.1:3/mcp' }),
      ]),
    ],
    projects: [
      project('/workspace/app', [
        group('vscode-project', [
          sourceServer('project-http', 'streamable-http', { url: 'http://127.0.0.1:4/mcp' }),
          sourceServer('project-command', 'stdio', { command: 'node' }),
        ]),
      ]),
    ],
  }

  assert.deepEqual(collectTestGroups(data), [
    testGroup(dshTarget('mcp-idea'), [dshTarget('mcp-idea')], 'mcp-idea'),
    testGroup(dshTarget('mcp-disabled'), [dshTarget('mcp-disabled')], 'mcp-disabled'),
    testGroup(sourceTarget('cursor-stdio'), [sourceTarget('cursor-stdio')], 'cursor-stdio'),
    testGroup(sourceTarget('cursor-disabled'), [sourceTarget('cursor-disabled')], 'cursor-disabled'),
    testGroup(sourceTarget('cursor-http'), [sourceTarget('cursor-http')], 'cursor-http'),
    testGroup(sourceTarget('project-http'), [sourceTarget('project-http')], 'project-http'),
    testGroup(sourceTarget('project-command'), [sourceTarget('project-command')], 'project-command'),
  ])
})

test('deduplicates shared source keys across groups and projects', () => {
  const shared = sourceServer('shared', 'streamable-http', { url: 'http://127.0.0.1:9/mcp' })
  const data = {
    dsh: [],
    system: [group('claude-code', [shared, shared])],
    projects: [
      project('/a', [group('claude-code-project', [shared])]),
      project('/b', [group('claude-code-project', [sourceServer('other', 'stdio', { command: 'node' })])]),
    ],
  }

  assert.deepEqual(collectTestGroups(data), [
    testGroup(sourceTarget('shared'), [sourceTarget('shared')], 'shared'),
    testGroup(sourceTarget('other'), [sourceTarget('other')], 'other'),
  ])
})

test('groups linked rows with their DSH entry or by linked entry id', () => {
  const data = {
    dsh: [
      dshEntry('mcp-idea', 'streamable-http'),
      dshEntry('mcp-sse', 'sse'),
    ],
    system: [
      group('cursor', [
        sourceServer('cursor-idea-1', 'streamable-http', {
          url: 'http://127.0.0.1:1/mcp',
          linkedEntryId: 'mcp-idea',
        }),
        sourceServer('cursor-idea-2', 'streamable-http', {
          url: 'http://127.0.0.1:1/mcp',
          linkedEntryId: 'mcp-idea',
        }),
        sourceServer('cursor-only', 'stdio', { command: 'node' }),
        sourceServer('cursor-sse-linked', 'stdio', { command: 'node', linkedEntryId: 'mcp-sse' }),
        sourceServer('cursor-sse-unusable', 'sse', {
          url: 'http://127.0.0.1:2/sse',
          linkedEntryId: 'mcp-sse',
        }),
      ]),
    ],
    projects: [
      project('/workspace/app', [
        group('vscode-project', [
          sourceServer('project-idea', 'streamable-http', {
            url: 'http://127.0.0.1:1/mcp',
            linkedEntryId: 'mcp-idea',
          }),
          sourceServer('project-sse-linked', 'stdio', { command: 'node', linkedEntryId: 'mcp-sse' }),
        ]),
      ]),
    ],
  }

  assert.deepEqual(collectTestGroups(data), [
    testGroup(
      dshTarget('mcp-idea'),
      [
        dshTarget('mcp-idea'),
        sourceTarget('cursor-idea-1'),
        sourceTarget('cursor-idea-2'),
        sourceTarget('project-idea'),
      ],
      'mcp-idea',
    ),
    testGroup(sourceTarget('cursor-only'), [sourceTarget('cursor-only')], 'cursor-only'),
    testGroup(
      sourceTarget('cursor-sse-linked'),
      [sourceTarget('cursor-sse-linked'), sourceTarget('project-sse-linked')],
      'cursor-sse-linked',
    ),
  ])
})

test('skips hidden rows and re-groups visible linked rows whose DSH entry is hidden', () => {
  const data = {
    dsh: [
      dshEntry('mcp-idea', 'streamable-http'),
      dshEntry('mcp-b', 'stdio'),
    ],
    system: [
      group('cursor', [
        sourceServer('src-idea-linked', 'streamable-http', {
          url: 'http://127.0.0.1:1/mcp',
          linkedEntryId: 'mcp-idea',
        }),
        sourceServer('src-hidden', 'stdio', { command: 'node' }),
        sourceServer('src-b-linked', 'stdio', { command: 'node', linkedEntryId: 'mcp-b' }),
      ]),
    ],
    projects: [
      project('/workspace/app', [
        group('vscode-project', [
          sourceServer('project-idea-linked', 'streamable-http', {
            url: 'http://127.0.0.1:1/mcp',
            linkedEntryId: 'mcp-idea',
          }),
          sourceServer('project-hidden', 'stdio', { command: 'node' }),
        ]),
      ]),
    ],
  }

  assert.deepEqual(
    collectTestGroups(data, new Set(['dsh:mcp-idea', 'source:src-hidden', 'source:project-hidden'])),
    [
      testGroup(
        dshTarget('mcp-b'),
        [dshTarget('mcp-b'), sourceTarget('src-b-linked')],
        'mcp-b',
      ),
      testGroup(
        sourceTarget('src-idea-linked'),
        [sourceTarget('src-idea-linked'), sourceTarget('project-idea-linked')],
        'src-idea-linked',
      ),
    ],
  )

  assert.deepEqual(
    collectTestGroups(data, new Set(['source:src-b-linked'])),
    [
      testGroup(
        dshTarget('mcp-idea'),
        [dshTarget('mcp-idea'), sourceTarget('src-idea-linked'), sourceTarget('project-idea-linked')],
        'mcp-idea',
      ),
      testGroup(dshTarget('mcp-b'), [dshTarget('mcp-b')], 'mcp-b'),
      testGroup(sourceTarget('src-hidden'), [sourceTarget('src-hidden')], 'src-hidden'),
      testGroup(sourceTarget('project-hidden'), [sourceTarget('project-hidden')], 'project-hidden'),
    ],
  )

  assert.deepEqual(
    collectTestGroups(data, new Set([
      'dsh:mcp-idea',
      'dsh:mcp-b',
      'source:src-idea-linked',
      'source:src-hidden',
      'source:src-b-linked',
      'source:project-idea-linked',
      'source:project-hidden',
    ])),
    [],
  )
})

test('matches row test buttons for DSH and source transport readiness', () => {
  assert.equal(isDshTestable({ transport: 'stdio' }), true)
  assert.equal(isDshTestable({ transport: 'streamable-http' }), true)
  assert.equal(isDshTestable({ transport: 'sse' }), false)
  assert.equal(isDshTestable({ transport: 'unknown' }), false)

  assert.equal(isSourceTestable({ transport: 'stdio', command: 'node' }), true)
  assert.equal(isSourceTestable({ transport: 'stdio' }), false)
  assert.equal(isSourceTestable({ transport: 'streamable-http', url: 'http://127.0.0.1:1/mcp' }), true)
  assert.equal(isSourceTestable({ transport: 'streamable-http' }), false)
  assert.equal(isSourceTestable({ transport: 'sse', url: 'http://127.0.0.1:1/sse' }), false)
  assert.equal(
    isSourceTestable({ transport: 'streamable-http', url: 'http://127.0.0.1:1/mcp', unsupported: 'needs input' }),
    false,
  )
})

test('builds stable test state keys per target kind', () => {
  assert.equal(testKeyOf({ kind: 'dsh', entryId: 'mcp-idea' }), 'dsh:mcp-idea')
  assert.equal(testKeyOf({ kind: 'source', key: 'abc123' }), 'source:abc123')
})
