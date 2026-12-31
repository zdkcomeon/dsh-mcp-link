/** 设置页的数据读取与动作控制器。 */
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {
  CreateEntryRequest,
  CreateEntryResponse,
  EditableEntry,
  EntryDetailResponse,
  ErrorResponse,
  HiddenTargetsRequest,
  HiddenTargetsResponse,
  LinkRequest,
  LinkResponse,
  ListToolsResponse,
  ProjectsRequest,
  ProjectsResponse,
  ReconnectRequest,
  ReconnectResponse,
  ScanResponse,
  TestConnectionRequest,
  TestConnectionResult,
  UnlinkRequest,
  UnlinkResponse,
  UpdateEntryRequest,
  UpdateEntryResponse,
} from '../protocol.js'
import { API_BASE } from '../protocol.js'
import { SnapshotStore } from './store.js'
import { collectTestGroups, testKeyOf, type McpTestGroup, type McpTestTarget } from './test-targets.js'
import type { WorkspaceSourceLike } from './workspaces.js'

/** 一次性操作结果。 */
export type McpNotice =
  | { readonly kind: 'linked'; readonly restartRequired: boolean }
  | { readonly kind: 'unlinked'; readonly restartRequired: boolean }
  | { readonly kind: 'updated'; readonly restartRequired: boolean }
  | { readonly kind: 'created'; readonly restartRequired: boolean }
  | { readonly kind: 'projects-saved' }
  | { readonly kind: 'reconnected'; readonly connected: boolean; readonly message?: string }
  | { readonly kind: 'reconnect-failed'; readonly message: string }
  | {
    readonly kind: 'tested-all'
    readonly connected: number
    readonly failed: number
    readonly rows: number
    readonly failedNames: readonly string[]
  }
  | { readonly kind: 'target-hidden'; readonly key: string; readonly hidden: boolean; readonly label?: string }
  | { readonly kind: 'error'; readonly message: string }

/** 下拉列表中的一项工作区或自定义项目。 */
export interface WorkspaceOption {
  readonly id: string
  readonly path: string
  readonly title: string
  readonly selected: boolean
  /** 不在 DSH 工作区列表里、由用户手动添加的路径。 */
  readonly custom: boolean
}

/** 一次连接测试在页面里的状态。 */
export type McpTestState =
  | { readonly phase: 'running' }
  | { readonly phase: 'done'; readonly result: TestConnectionResult }
  | { readonly phase: 'error'; readonly message: string }

/** 一键测试全部 MCP 时的进度；按合并后的探测目标计数。 */
export interface McpTestAllProgress {
  readonly total: number
  readonly completed: number
}

/** 一次工具列表读取在页面里的状态。 */
export type McpToolsState =
  | {
    readonly phase: 'loading'
    readonly expanded: boolean
    /** 重新读取时保留上一次的结果，避免面板内容闪烁消失。 */
    readonly previous?: ListToolsResponse
  }
  | { readonly phase: 'done'; readonly result: ListToolsResponse; readonly expanded: boolean }
  | { readonly phase: 'error'; readonly message: string; readonly expanded: boolean }

/** 页面快照。 */
export interface McpSnapshot {
  readonly status: 'loading' | 'ready' | 'error'
  readonly data?: ScanResponse
  readonly error?: string
  /** 正在执行的操作键。 */
  readonly busy: readonly string[]
  readonly notice?: McpNotice
  /** 每个目标最近一次连接测试的状态。 */
  readonly tests: Readonly<Record<string, McpTestState>>
  /** 每个目标最近一次工具列表读取的状态与展开状态。 */
  readonly tools: Readonly<Record<string, McpToolsState>>
  /** 一键测试全部 MCP 的进度；空闲时省略。 */
  readonly testAll?: McpTestAllProgress
  /** 工作区列表加手动添加的路径。 */
  readonly workspaces: readonly WorkspaceOption[]
  /** 工作区列表的加载状态。 */
  readonly workspaceState: 'loading' | 'ready' | 'error'
}

/** 注入给页面的动作面。 */
export interface McpSettingsInjected {
  readonly hooks: {
    readonly mcpSettings: HostObservable<McpSnapshot>
  }
  refresh: () => void
  clearNotice: () => void
  link: (key: string, serverName: string) => Promise<boolean>
  unlink: (entryId: string) => Promise<boolean>
  /** 测试一条 MCP 的连接，结果写入快照；请求失败时返回 undefined。 */
  test: (target: McpTestTarget) => Promise<TestConnectionResult | undefined>
  /** 测试当前页面所有可测试的 MCP，逐行更新结果并汇总。 */
  testAll: () => Promise<void>
  /** 展开、收起或读取一条 MCP 的工具列表。 */
  toggleTools: (target: McpTestTarget) => Promise<void>
  /** 强制重新读取一条 MCP 的工具列表并展开。 */
  loadTools: (target: McpTestTarget) => Promise<void>
  /** 隐藏或恢复一个 MCP 目标；隐藏的行不再展示，也不参与测试。 */
  setHidden: (key: string, hidden: boolean, label?: string) => Promise<boolean>
  /** 重新加载一条已接入 MCP 的 mcp-client 条目。 */
  reconnect: (entryId: string) => Promise<boolean>
  /** 读取一条已接入 MCP 的可编辑配置。 */
  loadEntry: (entryId: string) => Promise<EditableEntry>
  /** 保存一条已接入 MCP 的配置。 */
  updateEntry: (request: UpdateEntryRequest) => Promise<boolean>
  /** 新增一条 MCP。 */
  createEntry: (request: CreateEntryRequest) => Promise<boolean>
  /** 勾选或取消一个工作区/自定义路径。 */
  setProjectSelected: (path: string, selected: boolean) => Promise<boolean>
  /** 清空所有已选路径。 */
  clearProjects: () => Promise<boolean>
  /** 添加一个不在工作区列表里的项目路径。 */
  addProject: (path: string) => Promise<boolean>
}

const INITIAL: McpSnapshot = {
  status: 'loading',
  busy: [],
  tests: {},
  tools: {},
  workspaces: [],
  workspaceState: 'loading',
}

/** 一键测试全部 MCP 时同时进行的探测量。 */
const TEST_ALL_CONCURRENCY = 4
const TEST_ALL_BUSY = 'test-all'

/** 管理页面状态与所有 Host 请求。 */
export class McpSettingsController {
  private readonly store = new SnapshotStore<McpSnapshot>(INITIAL)
  private readonly workspaceSource: WorkspaceSourceLike
  private readonly unsubscribeWorkspaces: () => void
  private readonly runningTests = new Map<string, Promise<TestConnectionResult | undefined>>()
  private readonly toolRequests = new Map<string, number>()
  private toolRequestSeq = 0
  private selectedPaths = new Set<string>()
  private generation = 0
  private disposed = false
  private noticeTimer: ReturnType<typeof setTimeout> | undefined

  /** @param workspaceSource - DSH 工作区列表服务（`ctx.workspaces.list`）。 */
  constructor(workspaceSource: WorkspaceSourceLike) {
    this.workspaceSource = workspaceSource
    this.unsubscribeWorkspaces = workspaceSource.subscribe(() => { this.syncWorkspaces() })
    this.syncWorkspaces()
  }

  /** 读取一次扫描结果。 */
  async refresh(): Promise<void> {
    this.clearTestAllNotice()
    const generation = ++this.generation
    this.patch(current => {
      const { error: _error, ...rest } = current
      return {
        ...rest,
        status: current.data === undefined ? 'loading' : 'ready',
        busy: addBusy(current.busy, 'refresh'),
      }
    })
    try {
      const data = await apiRequest<ScanResponse>('/scan')
      if (this.stale(generation)) return
      this.selectedPaths = new Set(data.savedProjects)
      this.toolRequests.clear()
      this.patch(current => {
        const { error: _error, ...rest } = current
        return {
          ...rest,
          status: 'ready',
          data,
          tools: {},
          busy: removeBusy(current.busy, 'refresh'),
        }
      })
      this.syncWorkspaces()
    } catch (error) {
      if (this.stale(generation)) return
      this.patch(current => ({
        ...current,
        status: current.data === undefined ? 'error' : 'ready',
        error: messageOf(error),
        busy: removeBusy(current.busy, 'refresh'),
      }))
    }
  }

  /** 接入一条系统 MCP。 */
  async link(key: string, serverName: string): Promise<boolean> {
    const busyKey = `link:${key}`
    this.patch(current => ({ ...current, busy: addBusy(current.busy, busyKey) }))
    try {
      const body: LinkRequest = { key, serverName }
      const result = await apiRequest<LinkResponse>('/link', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      this.setNotice({ kind: 'linked', restartRequired: result.restartRequired })
      this.clearTest(`dsh:${result.entryId}`)
      this.clearTools(`dsh:${result.entryId}`)
      await this.refresh()
      return true
    } catch (error) {
      this.setNotice({ kind: 'error', message: messageOf(error) })
      return false
    } finally {
      this.patch(current => ({ ...current, busy: removeBusy(current.busy, busyKey) }))
    }
  }

  /** 从当前 profile 移除一条 MCP。 */
  async unlink(entryId: string): Promise<boolean> {
    const busyKey = `unlink:${entryId}`
    this.patch(current => ({ ...current, busy: addBusy(current.busy, busyKey) }))
    try {
      const body: UnlinkRequest = { entryId }
      const result = await apiRequest<UnlinkResponse>('/unlink', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      this.setNotice({ kind: 'unlinked', restartRequired: result.restartRequired })
      this.clearTest(`dsh:${entryId}`)
      this.clearTools(`dsh:${entryId}`)
      await this.refresh()
      return true
    } catch (error) {
      this.setNotice({ kind: 'error', message: messageOf(error) })
      return false
    } finally {
      this.patch(current => ({ ...current, busy: removeBusy(current.busy, busyKey) }))
    }
  }

  /** 测试一条 MCP 的连接；结果只更新这一行的状态，不弹全局提示。 */
  async test(target: McpTestTarget): Promise<TestConnectionResult | undefined> {
    const key = testKeyOf(target)
    const running = this.runningTests.get(key)
    if (running !== undefined) return running
    const snapshot = this.store.getSnapshot()
    if (snapshot.busy.includes(TEST_ALL_BUSY)) return undefined
    if (snapshot.tests[key]?.phase === 'running') return undefined
    if (snapshot.data?.hidden?.includes(key) === true) return undefined
    if (snapshot.notice?.kind === 'tested-all') this.setNotice(undefined)
    return this.launchTest(target, key)
  }

  /** 隐藏或恢复一个 MCP 目标；隐藏时同时丢弃这一行之前的测试结果。 */
  async setHidden(key: string, hidden: boolean, label?: string): Promise<boolean> {
    const busyKey = 'hidden'
    const before = this.store.getSnapshot()
    if (before.busy.length > 0 || before.tests[key]?.phase === 'running') return false
    this.clearTestAllNotice()
    this.patch(current => ({ ...current, busy: addBusy(current.busy, busyKey) }))
    let succeeded = false
    try {
      const current = this.store.getSnapshot()
      if (current.data === undefined) return false
      const existing = current.data.hidden ?? []
      const next = hidden
        ? (existing.includes(key) ? existing : [...existing, key])
        : existing.filter(item => item !== key)
      const body: HiddenTargetsRequest = { hidden: next }
      const result = await apiRequest<HiddenTargetsResponse>('/hidden', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      this.toolRequests.delete(key)
      this.patch(current => {
        if (current.data === undefined) return current
        const tools = { ...current.tools }
        delete tools[key]
        if (!hidden) {
          return { ...current, data: { ...current.data, hidden: result.hidden }, tools }
        }
        const tests = { ...current.tests }
        delete tests[key]
        return {
          ...current,
          data: { ...current.data, hidden: result.hidden },
          tests,
          tools,
        }
      })
      succeeded = true
      return true
    } catch (error) {
      this.setNotice({ kind: 'error', message: messageOf(error) })
      return false
    } finally {
      this.patch(current => ({ ...current, busy: removeBusy(current.busy, busyKey) }))
      if (succeeded) {
        this.setNotice({
          kind: 'target-hidden',
          key,
          hidden,
          ...(label === undefined ? {} : { label }),
        })
      }
    }
  }

  /** 一键测试当前页面所有可测试的 MCP，逐个更新行内结果，结束后给出汇总提示。 */
  async testAll(): Promise<void> {
    const snapshot = this.store.getSnapshot()
    if (snapshot.busy.length > 0) return
    if (Object.values(snapshot.tools).some(state => state.phase === 'loading')) return
    if (snapshot.data === undefined) return
    const groups = collectTestGroups(snapshot.data, new Set(snapshot.data.hidden))
    if (groups.length === 0) return
    const total = groups.length
    const rows = groups.reduce((sum, group) => sum + group.members.length, 0)
    const queue = [...groups]
    this.setNotice(undefined)
    this.patch(current => {
      const tests: Record<string, McpTestState> = { ...current.tests }
      for (const group of groups) {
        for (const member of group.members) tests[testKeyOf(member)] = { phase: 'running' }
      }
      return {
        ...current,
        busy: addBusy(current.busy, TEST_ALL_BUSY),
        testAll: { total, completed: 0 },
        tests,
      }
    })
    let connected = 0
    let failed = 0
    const failedNames: string[] = []
    const worker = async (): Promise<void> => {
      for (;;) {
        const group = queue.shift()
        if (group === undefined) return
        const result = await this.probeGroup(group)
        if (result?.connected === true) connected++
        else {
          failed++
          if (!failedNames.includes(group.label)) failedNames.push(group.label)
        }
        this.patch(current => current.testAll === undefined
          ? current
          : { ...current, testAll: { total, completed: current.testAll.completed + 1 } })
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(TEST_ALL_CONCURRENCY, total) }, () => worker()))
    } finally {
      this.patch(current => {
        const { testAll: _testAll, ...rest } = current
        return { ...rest, busy: removeBusy(current.busy, TEST_ALL_BUSY) }
      })
      this.setNotice({ kind: 'tested-all', connected, failed, rows, failedNames })
    }
  }

  /** 展开、收起或读取一条 MCP 的工具列表；收起后再次展开会复用已有结果。 */
  async toggleTools(target: McpTestTarget): Promise<void> {
    const key = testKeyOf(target)
    const snapshot = this.store.getSnapshot()
    const state = snapshot.tools[key]
    if (snapshot.busy.length > 0 || snapshot.data?.hidden?.includes(key) === true) return
    if (state !== undefined && state.expanded) {
      this.patch(current => {
        const currentState = current.tools[key]
        if (currentState === undefined) return current
        return { ...current, tools: { ...current.tools, [key]: { ...currentState, expanded: false } } }
      })
      return
    }
    if (state !== undefined && state.phase !== 'error') {
      this.patch(current => {
        const currentState = current.tools[key]
        if (currentState === undefined || currentState.phase === 'error') return current
        return { ...current, tools: { ...current.tools, [key]: { ...currentState, expanded: true } } }
      })
      return
    }
    await this.startTools(target, key)
  }

  /** 强制重新读取一条 MCP 的工具列表并展开。 */
  async loadTools(target: McpTestTarget): Promise<void> {
    const key = testKeyOf(target)
    const snapshot = this.store.getSnapshot()
    if (snapshot.tools[key]?.phase === 'loading') return
    if (snapshot.busy.length > 0 || snapshot.data?.hidden?.includes(key) === true) return
    await this.startTools(target, key)
  }

  private async startTools(target: McpTestTarget, key: string): Promise<void> {
    const before = this.store.getSnapshot().tools[key]
    const previous = before?.phase === 'done'
      ? before.result
      : before?.phase === 'loading' ? before.previous : undefined
    const request = ++this.toolRequestSeq
    this.toolRequests.set(key, request)
    this.patch(current => ({
      ...current,
      tools: {
        ...current.tools,
        [key]: {
          phase: 'loading',
          expanded: true,
          ...(previous === undefined ? {} : { previous }),
        },
      },
    }))
    try {
      const body: TestConnectionRequest = target.kind === 'dsh'
        ? { entryId: target.entryId }
        : { key: target.key }
      const result = await apiRequest<ListToolsResponse>('/tools', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      if (this.toolRequests.get(key) !== request) return
      this.toolRequests.delete(key)
      this.patch(current => {
        const currentState = current.tools[key]
        if (currentState?.phase !== 'loading') return current
        return {
          ...current,
          tools: { ...current.tools, [key]: { phase: 'done', result, expanded: currentState.expanded } },
        }
      })
    } catch (error) {
      if (this.toolRequests.get(key) !== request) return
      this.toolRequests.delete(key)
      this.patch(current => {
        const currentState = current.tools[key]
        if (currentState?.phase !== 'loading') return current
        return {
          ...current,
          tools: {
            ...current.tools,
            [key]: { phase: 'error', message: messageOf(error), expanded: currentState.expanded },
          },
        }
      })
    }
  }

  /** 探测一组共享连接的行，并把结果同步给组内所有行。 */
  private async probeGroup(group: McpTestGroup): Promise<TestConnectionResult | undefined> {
    const primaryKey = testKeyOf(group.primary)
    const result = await this.launchTest(group.primary, primaryKey)
    if (group.members.length === 1) return result
    const primaryState = this.store.getSnapshot().tests[primaryKey]
    const errorMessage = primaryState?.phase === 'error' ? primaryState.message : 'connection test failed'
    this.patch(current => {
      const tests: Record<string, McpTestState> = { ...current.tests }
      for (const member of group.members) {
        const key = testKeyOf(member)
        if (key === primaryKey) continue
        tests[key] = result === undefined
          ? { phase: 'error', message: errorMessage }
          : { phase: 'done', result: resultForMember(result, member) }
      }
      return { ...current, tests }
    })
    return result
  }

  /** 启动一次连接测试；相同目标已有测试在进行时复用同一个请求。 */
  private launchTest(target: McpTestTarget, key: string): Promise<TestConnectionResult | undefined> {
    const running = this.runningTests.get(key)
    if (running !== undefined) return running
    const promise = this.executeTest(target, key)
    this.runningTests.set(key, promise)
    void promise.finally(() => {
      if (this.runningTests.get(key) === promise) this.runningTests.delete(key)
    })
    return promise
  }

  private async executeTest(target: McpTestTarget, key: string): Promise<TestConnectionResult | undefined> {
    this.patch(current => ({
      ...current,
      tests: { ...current.tests, [key]: { phase: 'running' } },
    }))
    try {
      const body: TestConnectionRequest = target.kind === 'dsh'
        ? { entryId: target.entryId }
        : { key: target.key }
      const result = await apiRequest<TestConnectionResult>('/test', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      this.patch(current => ({
        ...current,
        tests: { ...current.tests, [key]: { phase: 'done', result } },
      }))
      return result
    } catch (error) {
      this.patch(current => ({
        ...current,
        tests: { ...current.tests, [key]: { phase: 'error', message: messageOf(error) } },
      }))
      return undefined
    }
  }

  /** 重新加载一条已接入 MCP 的 mcp-client 条目，并用测试结果刷新这一行。 */
  async reconnect(entryId: string): Promise<boolean> {
    const busyKey = `reconnect:${entryId}`
    this.patch(current => ({ ...current, busy: addBusy(current.busy, busyKey) }))
    try {
      const body: ReconnectRequest = { entryId }
      const result = await apiRequest<ReconnectResponse>('/reconnect', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      this.clearTools(`dsh:${entryId}`)
      const test = result.test
      if (test !== undefined) {
        this.patch(current => ({
          ...current,
          tests: { ...current.tests, [`dsh:${entryId}`]: { phase: 'done', result: test } },
        }))
      }
      if (!result.reloaded) {
        this.setNotice({ kind: 'reconnect-failed', message: result.error?.message ?? 'reconnect failed' })
      } else {
        this.setNotice({
          kind: 'reconnected',
          connected: test?.connected === true,
          ...(result.error === undefined ? {} : { message: result.error.message }),
        })
      }
      return result.reloaded
    } catch (error) {
      this.setNotice({ kind: 'error', message: messageOf(error) })
      return false
    } finally {
      this.patch(current => ({ ...current, busy: removeBusy(current.busy, busyKey) }))
    }
  }

  /** 读取一条已接入 MCP 的完整连接信息。 */
  async loadEntry(entryId: string): Promise<EditableEntry> {
    const response = await apiRequest<EntryDetailResponse>(`/entry?entryId=${encodeURIComponent(entryId)}`)
    return response.entry
  }

  /** 新增一条 MCP。 */
  async createEntry(request: CreateEntryRequest): Promise<boolean> {
    this.patch(current => ({ ...current, busy: addBusy(current.busy, 'create') }))
    try {
      const body = request
      const result = await apiRequest<CreateEntryResponse>('/entry', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      this.setNotice({ kind: 'created', restartRequired: result.restartRequired })
      await this.refresh()
      return true
    } catch (error) {
      this.setNotice({ kind: 'error', message: messageOf(error) })
      return false
    } finally {
      this.patch(current => ({ ...current, busy: removeBusy(current.busy, 'create') }))
    }
  }

  /** 保存一条已接入 MCP 的配置。 */
  async updateEntry(request: UpdateEntryRequest): Promise<boolean> {
    const busyKey = `update:${request.entryId}`
    this.patch(current => ({ ...current, busy: addBusy(current.busy, busyKey) }))
    try {
      const body = request
      const result = await apiRequest<UpdateEntryResponse>('/entry', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      this.setNotice({ kind: 'updated', restartRequired: result.restartRequired })
      this.clearTest(`dsh:${request.entryId}`)
      this.clearTools(`dsh:${request.entryId}`)
      await this.refresh()
      return true
    } catch (error) {
      this.setNotice({ kind: 'error', message: messageOf(error) })
      return false
    } finally {
      this.patch(current => ({ ...current, busy: removeBusy(current.busy, busyKey) }))
    }
  }

  /** 保存项目列表。 */
  async saveProjects(projects: readonly string[]): Promise<boolean> {
    const previous = this.selectedPaths
    this.selectedPaths = new Set(projects)
    this.syncWorkspaces()
    this.patch(current => ({ ...current, busy: addBusy(current.busy, 'projects') }))
    try {
      const body: ProjectsRequest = { projects }
      await apiRequest<ProjectsResponse>('/projects', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      this.setNotice({ kind: 'projects-saved' })
      await this.refresh()
      return true
    } catch (error) {
      this.selectedPaths = previous
      this.syncWorkspaces()
      this.setNotice({ kind: 'error', message: messageOf(error) })
      return false
    } finally {
      this.patch(current => ({ ...current, busy: removeBusy(current.busy, 'projects') }))
    }
  }

  /** 勾选或取消一个工作区/自定义路径。 */
  async setProjectSelected(path: string, selected: boolean): Promise<boolean> {
    const next = new Set(this.selectedPaths)
    if (selected) next.add(path)
    else next.delete(path)
    return this.saveProjects([...next])
  }

  /** 清空所有已选路径。 */
  async clearProjects(): Promise<boolean> {
    return this.saveProjects([])
  }

  /** 追加一个不在工作区列表里的项目路径。 */
  async addProject(path: string): Promise<boolean> {
    const next = new Set(this.selectedPaths)
    next.add(path)
    return this.saveProjects([...next])
  }

  /** 构造注入面。 */
  inject(): McpSettingsInjected {
    return {
      hooks: { mcpSettings: this.store },
      refresh: () => { void this.refresh() },
      clearNotice: () => { this.setNotice(undefined) },
      link: (key, serverName) => this.link(key, serverName),
      unlink: entryId => this.unlink(entryId),
      test: target => this.test(target),
      testAll: () => this.testAll(),
      toggleTools: target => this.toggleTools(target),
      loadTools: target => this.loadTools(target),
      setHidden: (key, hidden, label) => this.setHidden(key, hidden, label),
      reconnect: entryId => this.reconnect(entryId),
      loadEntry: entryId => this.loadEntry(entryId),
      updateEntry: request => this.updateEntry(request),
      createEntry: request => this.createEntry(request),
      setProjectSelected: (path, selected) => this.setProjectSelected(path, selected),
      clearProjects: () => this.clearProjects(),
      addProject: path => this.addProject(path),
    }
  }

  /** 释放定时器并忽略迟到的响应。 */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.generation++
    this.unsubscribeWorkspaces()
    if (this.noticeTimer !== undefined) {
      clearTimeout(this.noticeTimer)
      this.noticeTimer = undefined
    }
  }

  private stale(generation: number): boolean {
    return this.disposed || generation !== this.generation
  }

  /** 把 DSH 工作区列表与已选路径合并为下拉选项。 */
  private syncWorkspaces(): void {
    if (this.disposed) return
    const snapshot = this.workspaceSource.getSnapshot()
    const workspacePaths = new Set<string>()
    const workspaces: WorkspaceOption[] = []
    for (const item of snapshot.items) {
      // DSH 0.4 允许多个工作区共用同一目录；项目扫描和已选状态都以目录为键，这里按目录去重。
      if (workspacePaths.has(item.path)) continue
      workspacePaths.add(item.path)
      workspaces.push({
        id: item.workspaceId,
        path: item.path,
        title: item.title.trim() === '' ? baseName(item.path) : item.title,
        selected: this.selectedPaths.has(item.path),
        custom: false,
      })
    }
    for (const path of this.selectedPaths) {
      if (workspacePaths.has(path)) continue
      workspaces.push({
        id: `custom:${path}`,
        path,
        title: baseName(path),
        selected: true,
        custom: true,
      })
    }
    const workspaceState = snapshot.phase === 'ready'
      ? snapshot.state === 'error' ? 'error' : 'ready'
      : 'loading'
    this.patch(current => ({ ...current, workspaces, workspaceState }))
  }

  private patch(update: (current: McpSnapshot) => McpSnapshot): void {
    if (this.disposed) return
    this.store.set(update(this.store.getSnapshot()))
  }

  /** 丢弃某个目标上一次的测试结果，避免修改配置后展示过期状态。 */
  private clearTest(key: string): void {
    this.patch(current => {
      if (!Object.hasOwn(current.tests, key)) return current
      const tests = { ...current.tests }
      delete tests[key]
      return { ...current, tests }
    })
  }

  /** 丢弃某个目标缓存的工具列表，避免修改配置后展示过期工具。 */
  private clearTools(key: string): void {
    this.toolRequests.delete(key)
    this.patch(current => {
      if (!Object.hasOwn(current.tools, key)) return current
      const tools = { ...current.tools }
      delete tools[key]
      return { ...current, tools }
    })
  }

  private setNotice(notice: McpNotice | undefined): void {
    if (this.disposed) return
    if (this.noticeTimer !== undefined) {
      clearTimeout(this.noticeTimer)
      this.noticeTimer = undefined
    }
    this.patch(current => {
      if (notice === undefined) {
        const { notice: _drop, ...rest } = current
        return rest
      }
      return { ...current, notice }
    })
    if (notice !== undefined && !(notice.kind === 'tested-all' && notice.failed > 0)) {
      this.noticeTimer = setTimeout(() => {
        this.noticeTimer = undefined
        this.patch(current => {
          const { notice: _drop, ...rest } = current
          return rest
        })
      }, 8000)
    }
  }

  /** 开始新的刷新或测试时，丢弃上一次批量测试的汇总。 */
  private clearTestAllNotice(): void {
    if (this.store.getSnapshot().notice?.kind === 'tested-all') this.setNotice(undefined)
  }
}

/** 把探测结果改写成另一行自己的目标标识。 */
function resultForMember(result: TestConnectionResult, member: McpTestTarget): TestConnectionResult {
  if (member.kind === 'dsh') {
    const { key: _key, ...rest } = result
    return { ...rest, target: 'dsh', entryId: member.entryId }
  }
  const { entryId: _entryId, key: _key, ...rest } = result
  return { ...rest, target: 'source', key: member.key }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init.headers ?? {}),
    },
  })
  const text = await response.text()
  let parsed: unknown = {}
  if (text !== '') {
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new Error(text)
    }
  }
  if (!response.ok) {
    const failure = parsed as Partial<ErrorResponse>
    throw new Error(failure.error?.message ?? `HTTP ${String(response.status)}`)
  }
  return parsed as T
}

function addBusy(busy: readonly string[], key: string): string[] {
  return busy.includes(key) ? [...busy] : [...busy, key]
}

function removeBusy(busy: readonly string[], key: string): string[] {
  return busy.includes(key) ? busy.filter(item => item !== key) : [...busy]
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function baseName(path: string): string {
  const parts = path.replace(/[\\/]+$/u, '').split(/[\\/]/u)
  return parts[parts.length - 1] ?? path
}
