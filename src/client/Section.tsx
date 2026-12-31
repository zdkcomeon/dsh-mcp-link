/** MCP 链接设置页。 */
import { useEffect, useId, useState, type KeyboardEvent } from 'react'
import { Button, Input, Modal, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, InjectFace } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { CreateEntryRequest, DshMcpEntry, EditableEntry, EntrySettings, McpSourceGroup, PublicMcpServer, TestConnectionResult, TestFailureCode } from '../protocol.js'
import type { McpSettingsInjected, McpSnapshot, McpTestState, WorkspaceOption } from './controller.js'
import { EntryEditor } from './EntryEditor.js'
import { JsonImportDialog } from './JsonImportDialog.js'
import { NS } from './locales.js'
import { collectTestGroups, isDshTestable, isSourceTestable, testKeyOf, type McpTestTarget } from './test-targets.js'
import { WorkspaceSelect } from './WorkspaceSelect.js'

/** 页面 props：运行时关闭设置、locale 文案、注入的数据与动作。 */
export type McpSettingsSectionProps =
  PropsLocale<typeof NS>
  & InjectFace<McpSettingsInjected>

/** 测试失败后等待用户确认的重连。 */
interface PendingReconnect {
  readonly entry: DshMcpEntry
  readonly result: TestConnectionResult
}

/** 单个 MCP 服务行。 */
function ServerRow(props: {
  readonly server: PublicMcpServer
  readonly busy: boolean
  readonly locked: boolean
  readonly testState: McpTestState | undefined
  readonly onLink: (server: PublicMcpServer) => void
  readonly onTest: (target: McpTestTarget) => void
  readonly t: McpSettingsSectionProps['t']
}) {
  const { server, busy, locked, testState, onLink, onTest, t } = props
  const linked = server.linkedEntryId !== undefined
  const blocked = server.unsupported !== undefined || server.disabled === true
  const testing = testState?.phase === 'running'
  const testable = isSourceTestable(server)
  const tags = (
    <div className="dsh-mcp-row-title">
      <span className="dsh-mcp-name">{server.name}</span>
      <Tag tone="outline">{server.transport}</Tag>
      {linked ? <Tag tone="success">{t('linked')}</Tag> : null}
      {!linked && server.unsupported === undefined && server.nameConflictEntryId !== undefined
        ? <Tag tone="warning">{t('nameConflict')}</Tag>
        : null}
      {server.disabled === true ? <Tag tone="quiet">{t('disabled')}</Tag> : null}
    </div>
  )
  return (
    <div className="dsh-mcp-row">
      <div className="dsh-mcp-row-main">
        {tags}
        <div className="dsh-mcp-row-meta">
          {server.command !== undefined && (
            <span className="dsh-mcp-code">
              {t('command')}: {[server.command, ...(server.args ?? [])].join(' ')}
            </span>
          )}
          {server.url !== undefined && <span className="dsh-mcp-code">{t('url')}: {server.url}</span>}
          {server.cwd !== undefined && <span>{t('cwd')}: <span className="dsh-mcp-code">{server.cwd}</span></span>}
          {linked && server.linkedServerName !== undefined && server.linkedServerName !== server.name
            ? <span>DSH: {server.linkedServerName}</span>
            : null}
          {server.envKeys.length > 0 && (
            <span>
              {t('env')}: {server.envKeys.join(', ')}
              {server.secretEnvKeys.length > 0 ? ` (${String(server.secretEnvKeys.length)} ${t('secretHidden')})` : ''}
            </span>
          )}
          {server.headerKeys.length > 0 && (
            <span>
              {t('headers')}: {server.headerKeys.join(', ')}
              {server.secretHeaderKeys.length > 0 ? ` (${String(server.secretHeaderKeys.length)} ${t('secretHidden')})` : ''}
            </span>
          )}
        </div>
        {server.unsupported !== undefined && (
          <div className="dsh-mcp-row-meta" style={{ color: 'var(--dsw-alias-state-error-primary)' }}>
            {server.unsupported}
          </div>
        )}
        <TestResultView state={testState} t={t} />
      </div>
      <div className="dsh-mcp-row-actions">
        <Button
          size="sm"
          variant="outline"
          disabled={testing || locked || !testable}
          title={testable
            ? t('testHint')
            : (server.unsupported ?? (server.disabled === true ? t('disabled') : t('testUnavailable')))}
          onClick={() => { onTest({ kind: 'source', key: server.key }) }}
        >
          {testing ? t('testing') : t('testConnection')}
        </Button>
        {linked ? null : (
          <Button
            size="sm"
            variant="primary"
            disabled={busy || blocked || locked}
            title={server.unsupported ?? (server.disabled === true ? t('disabled') : undefined)}
            onClick={() => { onLink(server) }}
          >
            {busy ? t('linking') : t('link')}
          </Button>
        )}
      </div>
    </div>
  )
}

/** 一组系统 MCP 来源。 */
function SourceGroup(props: {
  readonly group: McpSourceGroup
  readonly filter: string
  readonly busy: readonly string[]
  readonly locked: boolean
  readonly tests: Readonly<Record<string, McpTestState>>
  readonly onLink: (server: PublicMcpServer) => void
  readonly onTest: (target: McpTestTarget) => void
  readonly t: McpSettingsSectionProps['t']
}) {
  const { group, filter, busy, locked, tests, onLink, onTest, t } = props
  const servers = group.servers.filter(server => matches(server, filter))
  if (servers.length === 0 && group.error === undefined) return null
  return (
    <details className="dsh-mcp-source" open>
      <summary>
        <div className="dsh-mcp-source-title">
          <span className="dsh-mcp-source-name">{group.label}</span>
          <Tag tone="quiet">{group.scope === 'project' ? t('project') : t('source')}</Tag>
        </div>
        <span className="dsh-mcp-source-path" title={group.path}>{group.path}</span>
      </summary>
      {group.error !== undefined && <div className="dsh-mcp-row dsh-mcp-warning">{group.error}</div>}
      {servers.map(server => (
        <ServerRow
          key={server.key}
          server={server}
          busy={busy.includes(`link:${server.key}`)}
          locked={locked}
          testState={tests[testKeyOf({ kind: 'source', key: server.key })]}
          onLink={onLink}
          onTest={onTest}
          t={t}
        />
      ))}
    </details>
  )
}

/** 已接入 DSH 的一行。 */
function DshRow(props: {
  readonly entry: DshMcpEntry
  readonly busy: boolean
  readonly locked: boolean
  readonly loading: boolean
  readonly testState: McpTestState | undefined
  readonly reconnectBusy: boolean
  readonly onEdit: (entry: DshMcpEntry) => void
  readonly onUnlink: (entry: DshMcpEntry) => void
  readonly onTest: (entry: DshMcpEntry) => void
  readonly onReconnect: (entry: DshMcpEntry) => void
  readonly t: McpSettingsSectionProps['t']
}) {
  const { entry, busy, locked, loading, testState, reconnectBusy, onEdit, onUnlink, onTest, onReconnect, t } = props
  const source = entry.source === 'profile'
    ? t('fromProfile')
    : entry.source === 'home' ? t('fromHome') : t('fromBundle')
  const testing = testState?.phase === 'running'
  const testable = isDshTestable(entry)
  return (
    <div className="dsh-mcp-row">
      <div className="dsh-mcp-row-main">
        <div className="dsh-mcp-row-title">
          <span className="dsh-mcp-name">{entry.serverName}</span>
          <Tag tone="outline">{entry.transport}</Tag>
          <Tag tone="info">{source}</Tag>
          {entry.managed ? <Tag tone="neutral">{t('managed')}</Tag> : null}
          {!entry.enabled ? <Tag tone="quiet">{t('disabled')}</Tag> : null}
        </div>
        <div className="dsh-mcp-row-meta">
          <span className="dsh-mcp-code">{entry.entryId}</span>
          {entry.command !== undefined && (
            <span className="dsh-mcp-code">
              {[entry.command, ...(entry.args ?? [])].join(' ')}
            </span>
          )}
          {entry.url !== undefined && <span className="dsh-mcp-code">{entry.url}</span>}
          {entry.envKeys.length > 0 && <span>{t('env')}: {entry.envKeys.join(', ')}</span>}
          {entry.headerKeys.length > 0 && <span>{t('headers')}: {entry.headerKeys.join(', ')}</span>}
        </div>
        <TestResultView
          state={testState}
          t={t}
          onReconnect={entry.enabled && !locked ? () => { onReconnect(entry) } : undefined}
          reconnectBusy={reconnectBusy}
        />
      </div>
      <div className="dsh-mcp-row-actions">
        <Button
          size="sm"
          variant="outline"
          disabled={testing || busy || locked || !testable}
          title={testable ? t('testHint') : t('testUnavailable')}
          onClick={() => { onTest(entry) }}
        >
          {testing ? t('testing') : t('testConnection')}
        </Button>
        {entry.editable && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy || loading || locked}
            onClick={() => { onEdit(entry) }}
          >
            {loading ? t('loading') : t('edit')}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={busy || loading || !entry.editable || locked}
          title={entry.editable ? undefined : t('notEditable')}
          onClick={() => { onUnlink(entry) }}
        >
          {busy ? t('unlinking') : t('unlink')}
        </Button>
      </div>
    </div>
  )
}

const BLANK_ENTRY: EditableEntry = {
  entryId: '',
  serverName: '',
  transport: 'stdio',
  env: [],
  headers: [],
}

/** 导航栏选中来源后的 MCP 列表。 */
function SourcePanel(props: {
  readonly group: McpSourceGroup
  readonly busy: readonly string[]
  readonly locked: boolean
  readonly tests: Readonly<Record<string, McpTestState>>
  readonly onLink: (server: PublicMcpServer) => void
  readonly onTest: (target: McpTestTarget) => void
  readonly t: McpSettingsSectionProps['t']
}) {
  const { group, busy, locked, tests, onLink, onTest, t } = props
  return (
    <div className="dsh-mcp-source-panel">
      <div className="dsh-mcp-source-panel-head">
        <span className="dsh-mcp-source-path" title={group.path}>{group.path}</span>
        <Tag tone="quiet">{group.scope === 'project' ? t('project') : t('source')}</Tag>
      </div>
      {group.error !== undefined && <div className="dsh-mcp-row dsh-mcp-warning">{group.error}</div>}
      {group.servers.map(server => (
        <ServerRow
          key={server.key}
          server={server}
          busy={busy.includes(`link:${server.key}`)}
          locked={locked}
          testState={tests[testKeyOf({ kind: 'source', key: server.key })]}
          onLink={onLink}
          onTest={onTest}
          t={t}
        />
      ))}
    </div>
  )
}

/** 来源在列表里的稳定 key。 */
function sourceKeyOf(group: McpSourceGroup): string {
  return `${group.sourceId}\u0000${group.path}`
}

/** 页面主体。 */
export function McpSettingsSection(props: McpSettingsSectionProps) {
  const {
    t, useMcpSettings, refresh, clearNotice, link, unlink, test, testAll, reconnect, loadEntry, updateEntry, createEntry,
    setProjectSelected, clearProjects, addProject,
  } = props
  const snapshot: McpSnapshot = useMcpSettings(value => value)
  const testAllHelpId = useId()
  const [filter, setFilter] = useState('')
  const [pendingLink, setPendingLink] = useState<PublicMcpServer | null>(null)
  const [pendingName, setPendingName] = useState('')
  const [linkError, setLinkError] = useState('')
  const [pendingUnlink, setPendingUnlink] = useState<DshMcpEntry | null>(null)
  const [pendingReconnect, setPendingReconnect] = useState<PendingReconnect | null>(null)
  const [editing, setEditing] = useState<EditableEntry | null>(null)
  const [editLoadingId, setEditLoadingId] = useState<string | null>(null)
  const [editError, setEditError] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [addMode, setAddMode] = useState<'choose' | 'json' | 'gui'>('choose')
  const [activeSourceKey, setActiveSourceKey] = useState<string | null>(null)
  // 只在挂载时读取一次；不要把注入面函数的身份放进依赖，否则父级重建注入面时会反复触发刷新。
  useEffect(() => { refresh() }, [])

  const data = snapshot.data
  const busy = snapshot.busy
  const tests = snapshot.tests
  const filtered = filter.trim().toLowerCase()
  const runTest = (target: McpTestTarget) => { void test(target) }
  const runDshTest = async (entry: DshMcpEntry) => {
    const result = await test({ kind: 'dsh', entryId: entry.entryId })
    if (entry.enabled && result !== undefined && !result.connected && shouldOfferReconnect(result)) {
      setPendingReconnect({ entry, result })
    }
  }
  const runReconnect = (entry: DshMcpEntry) => { void reconnect(entry.entryId) }
  const confirmReconnect = async () => {
    const pending = pendingReconnect
    if (pending === null) return
    await reconnect(pending.entry.entryId)
    setPendingReconnect(null)
  }
  if (snapshot.status === 'loading' && data === undefined) {
    return (
      <section className="dsh-mcp-page" aria-label={t('nav')}>
        <Header t={t} snapshot={snapshot} onRefresh={refresh} />
        <div className="dsh-mcp-loading"><span className="dsh-mcp-spinner" />{t('loading')}</div>
      </section>
    )
  }
  if (snapshot.status === 'error' && data === undefined) {
    return (
      <section className="dsh-mcp-page" aria-label={t('nav')}>
        <Header t={t} snapshot={snapshot} onRefresh={refresh} />
        <div className="dsh-mcp-warning">
          <strong>{t('loadFailed')}</strong>
          <span>{snapshot.error}</span>
          <div><Button size="sm" variant="outline" onClick={refresh}>{t('retry')}</Button></div>
        </div>
      </section>
    )
  }
  if (data === undefined) return null

  const systemCount = data.system.reduce((sum, group) => sum + group.servers.length, 0)
  const projectCount = data.projects.reduce(
    (sum, project) => sum + project.sources.reduce((inner, group) => inner + group.servers.length, 0),
    0,
  )
  const linkedCount = [...data.system, ...data.projects.flatMap(project => project.sources)]
    .reduce((sum, group) => sum + group.servers.filter(server => server.linkedEntryId !== undefined).length, 0)
  const testAllState = snapshot.testAll
  const testableCount = collectTestGroups(data).length
  const anyTestRunning = Object.values(tests).some(state => state.phase === 'running')
  const batchLocked = testAllState !== undefined
  const testAllBlocked = batchLocked || anyTestRunning || busy.length > 0
  const openLink = (server: PublicMcpServer) => {
    setPendingLink(server)
    setPendingName(server.suggestedName)
    setLinkError('')
  }
  const closeLink = () => {
    setPendingLink(null)
    setLinkError('')
  }
  const confirmLink = async () => {
    if (pendingLink === null) return
    const name = pendingName.trim()
    if (!/^[A-Za-z0-9_-]{1,32}$/u.test(name)) {
      setLinkError(t('serverNameHint'))
      return
    }
    const ok = await link(pendingLink.key, name)
    if (ok) closeLink()
    else setLinkError(t('error'))
  }
  const confirmUnlink = async () => {
    if (pendingUnlink === null) return
    const ok = await unlink(pendingUnlink.entryId)
    if (ok) setPendingUnlink(null)
  }
  const openEditor = async (entry: DshMcpEntry) => {
    setEditLoadingId(entry.entryId)
    setEditError('')
    try {
      setEditing(await loadEntry(entry.entryId))
    } catch (error) {
      setEditError(error instanceof Error ? error.message : String(error))
    } finally {
      setEditLoadingId(null)
    }
  }
  const saveEntry = async (settings: EntrySettings): Promise<boolean> => {
    if (editing === null) return false
    const ok = await updateEntry({ ...settings, entryId: editing.entryId })
    if (ok) setEditing(null)
    return ok
  }
  const closeAdd = () => {
    setAddOpen(false)
    setAddMode('choose')
  }
  const saveNewEntry = async (settings: EntrySettings): Promise<boolean> => {
    const ok = await createEntry(settings)
    if (ok) closeAdd()
    return ok
  }
  const importEntry = async (request: CreateEntryRequest): Promise<boolean> => {
    const ok = await createEntry(request)
    if (ok) closeAdd()
    return ok
  }
  const notice = noticeOf(snapshot, t)
  const reconnectBusy = pendingReconnect !== null && busy.includes(`reconnect:${pendingReconnect.entry.entryId}`)
  const systemGroups = data.system
    .map(group => ({ group, servers: group.servers.filter(server => matches(server, filtered)) }))
    .filter(item => item.servers.length > 0 || (filtered === '' && item.group.error !== undefined))
  const foundSourceIndex = activeSourceKey === null
    ? 0
    : systemGroups.findIndex(item => sourceKeyOf(item.group) === activeSourceKey)
  const activeSourceIndex = Math.max(0, foundSourceIndex)
  const activeSource = systemGroups[activeSourceIndex]
  const onSourceTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    if (systemGroups.length === 0) return
    const delta = event.key === 'ArrowRight' ? 1 : -1
    const nextIndex = (index + delta + systemGroups.length) % systemGroups.length
    const next = systemGroups[nextIndex]
    if (next === undefined) return
    setActiveSourceKey(sourceKeyOf(next.group))
    const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    tabs?.[nextIndex]?.focus()
  }

  return (
    <section className="dsh-mcp-page" aria-label={t('nav')}>
      <Header t={t} snapshot={snapshot} onRefresh={refresh} />
      {notice !== undefined && (
        <div className="dsh-mcp-notice" data-kind={notice.kind}>
          <span
            className="dsh-mcp-notice-text"
            role={notice.kind === 'error' ? 'alert' : 'status'}
          >
            {notice.text}
          </span>
          <Button size="sm" variant="ghost" onClick={clearNotice}>{t('close')}</Button>
        </div>
      )}
      {editError !== '' && (
        <div className="dsh-mcp-warning">
          <strong>{t('editLoadFailed')}</strong>
          <span>{editError}</span>
          <div><Button size="sm" variant="outline" onClick={() => { setEditError('') }}>{t('close')}</Button></div>
        </div>
      )}
      <div className="dsh-mcp-stats">
        <span className="dsh-mcp-stat"><strong>{data.dsh.length}</strong>{t('dshSection')}</span>
        <span className="dsh-mcp-stat"><strong>{systemCount}</strong>{t('systemSection')}</span>
        <span className="dsh-mcp-stat"><strong>{projectCount}</strong>{t('projectSection')}</span>
        <span className="dsh-mcp-stat"><strong>{linkedCount}</strong>{t('linkedCount')}</span>
        <span className="dsh-mcp-stat">
          {data.profile.name} · {data.profile.reload === 'live' ? t('reloadLive') : t('reloadRestart')}
        </span>
      </div>
      <div className="dsh-mcp-hint">{t('testHint')}</div>
      {data.warnings.length > 0 && (
        <details className="dsh-mcp-warning">
          <summary>{t('warnings')} ({data.warnings.length})</summary>
          {data.warnings.map((warning, index) => <div key={`${String(index)}:${warning}`}>{warning}</div>)}
        </details>
      )}
      <div className="dsh-mcp-toolbar-row">
        <Input
          className="dsh-mcp-search"
          value={filter}
          placeholder={t('searchPlaceholder')}
          onChange={event => { setFilter(event.currentTarget.value) }}
          aria-label={t('searchPlaceholder')}
        />
      </div>

      <section className="dsh-mcp-section">
        <div className="dsh-mcp-section-head">
          <h2 className="dsh-mcp-section-title">{t('dshSection')}</h2>
          <div className="dsh-mcp-section-actions">
            {testAllState === undefined
              ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={testAllBlocked || testableCount === 0}
                  title={testableCount === 0
                    ? t('testAllUnavailable')
                    : testAllBlocked ? t('testAllBusy') : t('testAllHint')}
                  aria-describedby={testAllHelpId}
                  onClick={() => { void testAll() }}
                >
                  {t('testAll')}
                </Button>
              )
              : (
                <span className="dsh-mcp-test-all-progress" role="status" aria-live="polite">
                  <span className="dsh-mcp-spinner" aria-hidden="true" />
                  {t('testAllProgress', { done: testAllState.completed, total: testAllState.total })}
                </span>
              )}
            <span id={testAllHelpId} className="dsh-mcp-sr-only">{t('testAllHint')}</span>
            <Button
              size="sm"
              variant="primary"
              disabled={batchLocked}
              onClick={() => { setAddMode('choose'); setAddOpen(true) }}
            >
              {t('addMcp')}
            </Button>
            <span className="dsh-mcp-section-count">{data.dsh.length} {t('servers')}</span>
          </div>
        </div>
        {data.dsh.length === 0
          ? <div className="dsh-mcp-empty">{t('dshEmpty')}</div>
          : (
            <div className="dsh-mcp-card">
              {data.dsh.map(entry => (
                <DshRow
                  key={entry.entryId}
                  entry={entry}
                  busy={busy.includes(`unlink:${entry.entryId}`)
                    || busy.includes(`update:${entry.entryId}`)
                    || busy.includes(`reconnect:${entry.entryId}`)}
                  locked={batchLocked}
                  loading={editLoadingId === entry.entryId}
                  testState={tests[testKeyOf({ kind: 'dsh', entryId: entry.entryId })]}
                  reconnectBusy={busy.includes(`reconnect:${entry.entryId}`)}
                  onEdit={entryToEdit => { void openEditor(entryToEdit) }}
                  onUnlink={setPendingUnlink}
                  onTest={entryToTest => { void runDshTest(entryToTest) }}
                  onReconnect={runReconnect}
                  t={t}
                />
              ))}
            </div>
          )}
      </section>

      <section className="dsh-mcp-section">
        <div className="dsh-mcp-section-head">
          <h2 className="dsh-mcp-section-title">{t('systemSection')}</h2>
          <span className="dsh-mcp-section-count">{systemCount} {t('servers')}</span>
        </div>
        {systemGroups.length === 0
          ? <div className="dsh-mcp-empty">{filtered === '' ? t('systemEmpty') : t('noMatches')}</div>
          : (
            <div className="dsh-mcp-source-browser">
              <div className="dsh-mcp-source-tabs" role="tablist" aria-label={t('systemSection')}>
                {systemGroups.map((item, index) => {
                  const selected = index === activeSourceIndex
                  const failedCount = failedCountOf(item.servers, tests)
                  return (
                    <button
                      key={sourceKeyOf(item.group)}
                      id={`mcp-system-tab-${String(index)}`}
                      type="button"
                      role="tab"
                      className="dsh-mcp-source-tab"
                      data-active={selected || undefined}
                      aria-selected={selected}
                      aria-controls="mcp-system-panel"
                      tabIndex={selected ? 0 : -1}
                      onClick={() => { setActiveSourceKey(sourceKeyOf(item.group)) }}
                      onKeyDown={event => { onSourceTabKeyDown(event, index) }}
                    >
                      <span>{item.group.label}</span>
                      <span className="dsh-mcp-source-tab-count">{item.servers.length}</span>
                      {failedCount > 0
                        ? (
                          <span
                            className="dsh-mcp-source-tab-failed"
                            title={t('testFailedCount', { count: failedCount })}
                            aria-label={t('testFailedCount', { count: failedCount })}
                          >
                            {failedCount}
                          </span>
                        )
                        : null}
                      {item.servers.some(server => server.linkedEntryId !== undefined)
                        ? <span className="dsh-mcp-source-tab-linked" role="img" aria-label={t('linked')} />
                        : null}
                    </button>
                  )
                })}
              </div>
              {activeSource !== undefined && (
                <div
                  className="dsh-mcp-card"
                  id="mcp-system-panel"
                  role="tabpanel"
                  aria-labelledby={`mcp-system-tab-${String(activeSourceIndex)}`}
                >
                  <SourcePanel
                    group={{ ...activeSource.group, servers: activeSource.servers }}
                    busy={busy}
                    locked={batchLocked}
                    tests={tests}
                    onLink={openLink}
                    onTest={runTest}
                    t={t}
                  />
                </div>
              )}
            </div>
          )}
      </section>

      <section className="dsh-mcp-section">
        <div className="dsh-mcp-section-head">
          <h2 className="dsh-mcp-section-title">{t('projectSection')}</h2>
          <span className="dsh-mcp-section-count">{projectCount} {t('servers')}</span>
        </div>
        <WorkspaceSelect
          workspaces={snapshot.workspaces}
          state={snapshot.workspaceState}
          busy={busy.includes('projects') || batchLocked}
          t={t}
          onToggle={(path, selected) => { void setProjectSelected(path, selected) }}
          onClear={() => { void clearProjects() }}
          onAddCustom={addProject}
        />
        <div className="dsh-mcp-hint">{t('projectHint')}</div>
        {data.projects.length === 0
          ? <div className="dsh-mcp-empty">{t('projectEmpty')}</div>
          : data.projects.map(project => (
            <div className="dsh-mcp-project-block" key={project.path}>
              <div className="dsh-mcp-project-head">
                <div className="dsh-mcp-project-title">
                  <span className="dsh-mcp-project-name">{workspaceTitle(project.path, snapshot.workspaces) ?? project.name}</span>
                  <span className="dsh-mcp-source-path" title={project.path}>{project.path}</span>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy.includes('projects') || batchLocked}
                  onClick={() => { void setProjectSelected(project.path, false) }}
                >
                  {t('deselectProject')}
                </Button>
              </div>
              {project.error !== undefined && <div className="dsh-mcp-warning">{project.error}</div>}
              {project.sources.length === 0 && project.error === undefined
                ? <div className="dsh-mcp-empty">{t('projectNoMcp')}</div>
                : (
                  <div className="dsh-mcp-card">
                    {project.sources.map(group => (
                      <SourceGroup
                        key={group.sourceId + group.path}
                        group={group}
                        filter={filtered}
                        busy={busy}
                        locked={batchLocked}
                        tests={tests}
                        onLink={openLink}
                        onTest={runTest}
                        t={t}
                      />
                    ))}
                  </div>
                )}
            </div>
          ))}
      </section>

      <Modal
        open={pendingLink !== null}
        onClose={closeLink}
        title={t('linkDialogTitle')}
        closeLabel={t('close')}
        description={t('linkDialogDescription')}
        footer={(
          <div className="dsh-mcp-dialog-actions">
            <Button size="md" variant="outline" onClick={closeLink}>{t('cancel')}</Button>
            <Button
              size="md"
              variant="primary"
              disabled={pendingLink !== null && busy.includes(`link:${pendingLink.key}`)}
              onClick={() => { void confirmLink() }}
            >
              {pendingLink !== null && busy.includes(`link:${pendingLink.key}`) ? t('linking') : t('confirm')}
            </Button>
          </div>
        )}
      >
        {pendingLink !== null && (
          <div className="dsh-mcp-dialog-body">
            <div className="dsh-mcp-dialog-summary">
              <span className="dsh-mcp-name">{pendingLink.name}</span>
              <span className="dsh-mcp-code">
                {pendingLink.command !== undefined
                  ? [pendingLink.command, ...(pendingLink.args ?? [])].join(' ')
                  : pendingLink.url}
              </span>
              <span className="dsh-mcp-dialog-hint">{pendingLink.transport}</span>
            </div>
            <label className="dsh-mcp-dialog-label" htmlFor="dsh-mcp-server-name">{t('serverName')}</label>
            <Input
              id="dsh-mcp-server-name"
              value={pendingName}
              onChange={event => { setPendingName(event.currentTarget.value) }}
              aria-label={t('serverName')}
            />
            <span className="dsh-mcp-dialog-hint">{t('serverNameHint')}</span>
            {linkError !== '' && <span className="dsh-mcp-dialog-error">{linkError}</span>}
          </div>
        )}
      </Modal>

      <Modal
        open={addOpen && addMode === 'choose'}
        onClose={closeAdd}
        title={t('addMcpTitle')}
        closeLabel={t('close')}
        description={t('addMcpDescription')}
      >
        <div className="dsh-mcp-add-choices">
          <button type="button" className="dsh-mcp-add-choice" onClick={() => { setAddMode('json') }}>
            <span className="dsh-mcp-add-choice-title">{t('importJson')}</span>
            <span className="dsh-mcp-add-choice-desc">{t('importJsonDesc')}</span>
          </button>
          <button type="button" className="dsh-mcp-add-choice" onClick={() => { setAddMode('gui') }}>
            <span className="dsh-mcp-add-choice-title">{t('guiConfig')}</span>
            <span className="dsh-mcp-add-choice-desc">{t('guiConfigDesc')}</span>
          </button>
        </div>
      </Modal>

      {addOpen && addMode === 'json' && (
        <JsonImportDialog
          busy={busy.includes('create')}
          t={t}
          onClose={closeAdd}
          onImport={importEntry}
        />
      )}

      {addOpen && addMode === 'gui' && (
        <EntryEditor
          entry={BLANK_ENTRY}
          mode="create"
          busy={busy.includes('create')}
          t={t}
          onClose={closeAdd}
          onSave={saveNewEntry}
        />
      )}

      {editing !== null && (
        <EntryEditor
          entry={editing}
          busy={busy.includes(`update:${editing.entryId}`)}
          t={t}
          onClose={() => { setEditing(null) }}
          onSave={saveEntry}
        />
      )}

      <Modal
        open={pendingReconnect !== null}
        onClose={() => { if (!reconnectBusy) setPendingReconnect(null) }}
        title={t('reconnectDialogTitle')}
        closeLabel={t('close')}
        description={t('reconnectDialogDescription')}
        footer={(
          <div className="dsh-mcp-dialog-actions">
            <Button
              size="md"
              variant="outline"
              disabled={reconnectBusy}
              onClick={() => { setPendingReconnect(null) }}
            >
              {t('cancel')}
            </Button>
            <Button
              size="md"
              variant="primary"
              disabled={reconnectBusy}
              onClick={() => { void confirmReconnect() }}
            >
              {reconnectBusy ? t('reconnecting') : t('reconnect')}
            </Button>
          </div>
        )}
      >
        {pendingReconnect !== null && (
          <div className="dsh-mcp-dialog-body">
            <div className="dsh-mcp-dialog-summary">
              <span className="dsh-mcp-name">{pendingReconnect.entry.serverName}</span>
              <span className="dsh-mcp-code">{pendingReconnect.entry.entryId}</span>
            </div>
            <TestResultView state={{ phase: 'done', result: pendingReconnect.result }} t={t} />
            <span className="dsh-mcp-dialog-hint">{t('reconnectDialogHint')}</span>
          </div>
        )}
      </Modal>

      <Modal
        open={pendingUnlink !== null}
        onClose={() => { setPendingUnlink(null) }}
        title={t('unlinkDialogTitle')}
        closeLabel={t('close')}
        description={t('unlinkDialogDescription')}
        footer={(
          <div className="dsh-mcp-dialog-actions">
            <Button size="md" variant="outline" onClick={() => { setPendingUnlink(null) }}>{t('cancel')}</Button>
            <Button
              size="md"
              variant="primary"
              disabled={pendingUnlink !== null && busy.includes(`unlink:${pendingUnlink.entryId}`)}
              onClick={() => { void confirmUnlink() }}
            >
              {pendingUnlink !== null && busy.includes(`unlink:${pendingUnlink.entryId}`) ? t('unlinking') : t('confirmUnlink')}
            </Button>
          </div>
        )}
      >
        {pendingUnlink !== null && (
          <div className="dsh-mcp-dialog-body">
            <div className="dsh-mcp-dialog-summary">
              <span className="dsh-mcp-name">{pendingUnlink.serverName}</span>
              <span className="dsh-mcp-code">{pendingUnlink.entryId}</span>
            </div>
          </div>
        )}
      </Modal>
    </section>
  )
}

/** 主面板里的 MCP 链接页，复用设置页的同一份内容。 */
export function McpSettingsPanel(props: McpSettingsSectionProps) {
  return (
    <div className="dsh-mcp-panel">
      <McpSettingsSection {...props} />
    </div>
  )
}

/** 一行连接测试的结果。 */
function TestResultView(props: {
  readonly state: McpTestState | undefined
  readonly t: McpSettingsSectionProps['t']
  readonly onReconnect?: (() => void) | undefined
  readonly reconnectBusy?: boolean
}) {
  const { state, t, onReconnect, reconnectBusy } = props
  if (state === undefined || state.phase === 'running') return null
  if (state.phase === 'error') {
    return (
      <div className="dsh-mcp-test" data-state="failed" role="status">
        <Tag tone="danger">{t('testFailed')}</Tag>
        <span>{state.message}</span>
      </div>
    )
  }
  const result = state.result
  if (!result.connected) {
    const detail = result.error?.detail ?? result.error?.message
    return (
      <div className="dsh-mcp-test" data-state="failed" role="status">
        <Tag tone="danger">{t('testFailed')}</Tag>
        <span>{testReason(result.error?.code, t)}</span>
        {detail !== undefined && detail !== '' ? <span className="dsh-mcp-test-detail">{detail}</span> : null}
        {onReconnect !== undefined && shouldOfferReconnect(result) && (
          <Button
            size="sm"
            variant="ghost"
            disabled={reconnectBusy === true}
            title={t('reconnectHint')}
            onClick={onReconnect}
          >
            {reconnectBusy === true ? t('reconnecting') : t('reconnect')}
          </Button>
        )}
      </div>
    )
  }
  const toolTitle = result.toolNames !== undefined && result.toolNames.length > 0
    ? result.toolNames.join(', ')
    : undefined
  const serverInfo = result.serverInfo
  const serverLabel = serverInfo === undefined || serverInfo.name === undefined
    ? undefined
    : serverInfo.version === undefined ? serverInfo.name : `${serverInfo.name} ${serverInfo.version}`
  return (
    <div className="dsh-mcp-test" data-state="ok" role="status">
      <Tag tone="success">{t('testSucceeded')}</Tag>
      <span>{t('testDuration', { ms: result.durationMs })}</span>
      {result.protocolVersion !== undefined && (
        <span>{t('testProtocol', { version: result.protocolVersion })}</span>
      )}
      {result.toolCount !== undefined && (
        <span title={toolTitle}>
          {result.toolCount === 1 ? t('testToolCountOne') : t('testToolsCount', { count: result.toolCount })}
        </span>
      )}
      {serverLabel !== undefined && <span className="dsh-mcp-test-detail">{serverLabel}</span>}
      {result.warning !== undefined && <span className="dsh-mcp-test-detail">{result.warning}</span>}
      {onReconnect !== undefined && (
        <Button
          size="sm"
          variant="ghost"
          disabled={reconnectBusy === true}
          title={t('reconnectHint')}
          onClick={onReconnect}
        >
          {reconnectBusy === true ? t('reconnecting') : t('reconnect')}
        </Button>
      )}
    </div>
  )
}

/** 这些失败和连接状态有关，重连有机会恢复；配置类错误不提示重连。 */
const RECONNECTABLE_FAILURES: ReadonlySet<TestFailureCode> = new Set([
  'network',
  'timeout',
  'closed',
  'exited',
  'http-status',
  'rpc-error',
])

function shouldOfferReconnect(result: TestConnectionResult): boolean {
  const code = result.error?.code
  return code !== undefined && RECONNECTABLE_FAILURES.has(code)
}

function testReason(
  code: TestFailureCode | undefined,
  t: McpSettingsSectionProps['t'],
): string {
  switch (code) {
    case 'spawn-failed':
      return t('testReasonSpawn')
    case 'exited':
      return t('testReasonExited')
    case 'timeout':
      return t('testReasonTimeout')
    case 'network':
      return t('testReasonNetwork')
    case 'http-status':
      return t('testReasonHttp')
    case 'protocol':
      return t('testReasonProtocol')
    case 'rpc-error':
      return t('testReasonRpc')
    case 'unresolved':
      return t('testReasonUnresolved')
    case 'missing-command':
    case 'missing-url':
      return t('testReasonMissing')
    case 'unsupported':
      return t('testReasonUnsupported')
    case 'closed':
      return t('testReasonClosed')
    default:
      return t('testReasonUnknown')
  }
}

function Header(props: {
  readonly t: McpSettingsSectionProps['t']
  readonly snapshot: McpSnapshot
  readonly onRefresh: () => void
}) {
  const { t, snapshot, onRefresh } = props
  return (
    <header className="dsh-mcp-head">
      <div className="dsh-mcp-head-copy">
        <h1 className="dsh-mcp-title">{t('title')}</h1>
        <p className="dsh-mcp-desc">{t('description')}</p>
      </div>
      <Button
        size="md"
        variant="outline"
        disabled={snapshot.busy.includes('refresh') || snapshot.testAll !== undefined}
        onClick={onRefresh}
      >
        {snapshot.busy.includes('refresh') ? t('refreshing') : t('refresh')}
      </Button>
    </header>
  )
}

function workspaceTitle(path: string, workspaces: readonly WorkspaceOption[]): string | undefined {
  return workspaces.find(item => item.path === path)?.title
}

function matches(server: PublicMcpServer, filter: string): boolean {
  if (filter === '') return true
  const haystack = [
    server.name,
    server.transport,
    server.command ?? '',
    ...(server.args ?? []),
    server.url ?? '',
    server.cwd ?? '',
    ...server.envKeys,
    ...server.headerKeys,
  ].join('\n').toLowerCase()
  return haystack.includes(filter)
}

function failedCountOf(
  servers: readonly PublicMcpServer[],
  tests: Readonly<Record<string, McpTestState>>,
): number {
  let count = 0
  for (const server of servers) {
    const state = tests[testKeyOf({ kind: 'source', key: server.key })]
    if (state === undefined || state.phase === 'running') continue
    if (state.phase === 'error' || !state.result.connected) count++
  }
  return count
}

function formatFailedNames(
  names: readonly string[],
  t: McpSettingsSectionProps['t'],
): string {
  const shown = names.slice(0, 5)
  const rest = names.length - shown.length
  const text = shown.join(t('testAllListSeparator'))
  return rest > 0 ? `${text} ${t('testAllMoreFailed', { count: rest })}` : text
}

function noticeOf(
  snapshot: McpSnapshot,
  t: McpSettingsSectionProps['t'],
): { kind: 'success' | 'warning' | 'error'; text: string } | undefined {
  const notice = snapshot.notice
  if (notice === undefined) return undefined
  switch (notice.kind) {
    case 'linked':
      return { kind: 'success', text: notice.restartRequired ? t('linkedRestartNotice') : t('linkedNotice') }
    case 'unlinked':
      return { kind: 'success', text: notice.restartRequired ? t('unlinkedRestartNotice') : t('unlinkedNotice') }
    case 'updated':
      return { kind: 'success', text: notice.restartRequired ? t('updatedRestartNotice') : t('updatedNotice') }
    case 'created':
      return { kind: 'success', text: notice.restartRequired ? t('createdRestartNotice') : t('createdNotice') }
    case 'projects-saved':
      return { kind: 'success', text: t('projectSaved') }
    case 'reconnected':
      return {
        kind: notice.connected ? 'success' : 'error',
        text: notice.message ?? (notice.connected ? t('reconnectSucceeded') : t('reconnectStillFailed')),
      }
    case 'reconnect-failed':
      return { kind: 'error', text: `${t('reconnectError')}: ${notice.message}` }
    case 'tested-all': {
      const names = formatFailedNames(notice.failedNames, t)
      if (notice.failed === 0) {
        return {
          kind: 'success',
          text: t('testAllDoneAllOk', { connected: notice.connected, rows: notice.rows }),
        }
      }
      if (notice.connected === 0) {
        return {
          kind: 'error',
          text: t('testAllDoneAllFailed', { failed: notice.failed, rows: notice.rows, names }),
        }
      }
      return {
        kind: 'warning',
        text: t('testAllDone', {
          connected: notice.connected,
          failed: notice.failed,
          rows: notice.rows,
          names,
        }),
      }
    }
    case 'error':
      return { kind: 'error', text: `${t('error')}: ${notice.message}` }
    default:
      return undefined
  }
}
