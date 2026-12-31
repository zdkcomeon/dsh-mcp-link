import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { readProjects, readState, writeHidden, writeProjects } from '../lib/host/state.js'

async function tempHome() {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-mcp-link-state-'))
  const home = join(dir, 'home')
  await mkdir(join(home, 'mcp-setting'), { recursive: true })
  return { dir, home }
}

test('keeps hidden targets when saving projects and the other way around', async () => {
  const { dir, home } = await tempHome()
  try {
    await writeProjects(home, ['/tmp/project-a'])
    await writeHidden(home, ['source:abc', 'dsh:mcp-a'])
    let state = await readState(home)
    assert.deepEqual(state.projects, ['/tmp/project-a'])
    assert.deepEqual(state.hidden, ['source:abc', 'dsh:mcp-a'])

    await writeProjects(home, ['/tmp/project-b'])
    state = await readState(home)
    assert.deepEqual(state.projects, ['/tmp/project-b'])
    assert.deepEqual(state.hidden, ['source:abc', 'dsh:mcp-a'])
    assert.deepEqual((await readProjects(home)).projects, ['/tmp/project-b'])

    await writeHidden(home, [])
    state = await readState(home)
    assert.deepEqual(state.projects, ['/tmp/project-b'])
    assert.deepEqual(state.hidden, [])

    const document = JSON.parse(await readFile(join(home, 'mcp-setting', 'state.json'), 'utf8'))
    assert.equal(document.version, 1)
    assert.deepEqual(document.hidden, [])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('reads legacy state without hidden targets and rejects saving over corrupt state', async () => {
  const { dir, home } = await tempHome()
  try {
    const file = join(home, 'mcp-setting', 'state.json')
    await writeFile(file, JSON.stringify({ version: 1, projects: ['/tmp/legacy'] }))
    const legacy = await readState(home)
    assert.deepEqual(legacy.projects, ['/tmp/legacy'])
    assert.deepEqual(legacy.hidden, [])
    assert.equal(legacy.warning, undefined)

    await writeFile(file, '{not-json')
    const corrupt = await readState(home)
    assert.match(corrupt.warning ?? '', /读取状态文件/u)
    await assert.rejects(writeHidden(home, ['source:abc']), /状态文件/u)
    await writeFile(file, JSON.stringify({ version: 1, projects: [], hidden: 'bad' }))
    const wrongHidden = await readState(home)
    assert.match(wrongHidden.warning ?? '', /hidden/u)
    await assert.rejects(writeHidden(home, ['source:abc']), /hidden/u)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
