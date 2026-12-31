/** 注册在 DSH 认证通道下的 HTTP 接口。 */
import type { CreateEntryRequest, ErrorResponse, HiddenTargetsRequest, HiddenTargetsResponse, LinkRequest, ProjectsRequest, ReconnectRequest, TestConnectionRequest, UnlinkRequest, UpdateEntryRequest } from '../protocol.js'
import { API_BASE } from '../protocol.js'
import { ActionError, createEntry, entryDetail, linkServer, saveHiddenTargets, saveProjectPaths, unlinkServer, updateEntry, type ActionContext } from './actions.js'
import { reconnectMcp } from './reconnect.js'
import { scanAll, type LoaderLike, type ProfileLike } from './scan.js'
import { readProjects, readState } from './state.js'
import { listConnectionTools, testConnection } from './test.js'

/** Connection Fetch 路由允许的 HTTP 方法。DSH 0.3 起只接受 GET、HEAD 和 POST。 */
type FetchMethod = 'GET' | 'HEAD' | 'POST'

/** Connection Fetch 路由的最小结构。 */
interface FetchRoute {
  readonly path: string
  readonly methods: readonly FetchMethod[]
  readonly requestBody: 'buffered'
  readonly fetch: (request: Request) => Promise<Response>
}

/** Connection 服务的最小接口。 */
interface ConnectionLike {
  readonly fetch: {
    register(route: FetchRoute): () => Promise<void>
  }
}

/** 路由需要的宿主上下文。 */
export interface RoutesContext {
  readonly getConnection: () => ConnectionLike | undefined
  readonly getLoader: () => LoaderLike | undefined
  readonly getProfile: () => ProfileLike | undefined
  readonly getLiveReload: () => boolean
  readonly projects: readonly string[]
  readonly log: {
    info(message: string): void
    warn(message: string): void
  }
  readonly effect: (register: () => () => Promise<void>, label: string) => void
}

/** 注册全部接口。 */
export function registerRoutes(context: RoutesContext): void {
  const connection = context.getConnection()
  if (connection === undefined) {
    context.log.warn('mcp_setting.connection_missing: Connection service is unavailable')
    return
  }
  const routes: FetchRoute[] = [
    {
      path: `${API_BASE}/scan`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: request => handle(context, request, scan),
    },
    {
      path: `${API_BASE}/link`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => handle(context, request, link),
    },
    {
      path: `${API_BASE}/unlink`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => handle(context, request, unlink),
    },
    {
      path: `${API_BASE}/projects`,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: request => handle(context, request, projects),
    },
    {
      path: `${API_BASE}/hidden`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => handle(context, request, hidden),
    },
    {
      path: `${API_BASE}/entry`,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: request => handle(context, request, entry),
    },
    {
      path: `${API_BASE}/test`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => handle(context, request, test),
    },
    {
      path: `${API_BASE}/tools`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => handle(context, request, tools),
    },
    {
      path: `${API_BASE}/reconnect`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => handle(context, request, reconnect),
    },
  ]
  for (const route of routes) {
    context.effect(
      () => connection.fetch.register(route),
      `dsh-mcp-link: ${route.path}`,
    )
  }
}

async function scan(context: RoutesContext, request: Request): Promise<Response> {
  const url = new URL(request.url)
  const extraProject = url.searchParams.get('project')?.trim() ?? ''
  const saved = await readState(profileOf(context).home)
  const projects = extraProject === '' ? saved.projects : [...saved.projects, extraProject]
  const result = await scanAll({
    loader: loaderOf(context),
    profile: profileOf(context),
    savedProjects: projects,
    configProjects: context.projects,
    liveReload: context.getLiveReload(),
  })
  return json({
    ...result.response,
    hidden: saved.hidden,
    warnings: [...(saved.warning === undefined ? [] : [saved.warning]), ...result.response.warnings],
  })
}

async function link(context: RoutesContext, request: Request): Promise<Response> {
  const body = await readJson<LinkRequest>(request)
  if (typeof body.key !== 'string' || body.key === '') {
    throw new ActionError(400, 'invalid-request', '缺少 key')
  }
  if (body.serverName !== undefined && typeof body.serverName !== 'string') {
    throw new ActionError(400, 'invalid-request', 'serverName 必须是字符串')
  }
  const response = await linkServer(actionContext(context), body)
  context.log.info(`mcp_setting.link_completed: entry=${response.entryId} applied=${String(response.applied)}`)
  return json(response)
}

async function unlink(context: RoutesContext, request: Request): Promise<Response> {
  const body = await readJson<UnlinkRequest>(request)
  if (typeof body.entryId !== 'string' || body.entryId === '') {
    throw new ActionError(400, 'invalid-request', '缺少 entryId')
  }
  const response = await unlinkServer(actionContext(context), body.entryId)
  context.log.info(`mcp_setting.unlink_completed: entry=${body.entryId} applied=${String(response.applied)}`)
  return json(response)
}

async function entry(context: RoutesContext, request: Request): Promise<Response> {
  if (request.method === 'GET') {
    const entryId = new URL(request.url).searchParams.get('entryId') ?? ''
    const response = await entryDetail(actionContext(context), entryId)
    context.log.info(`mcp_setting.entry_read: entry=${entryId}`)
    return json(response)
  }
  if (request.method === 'POST') {
    const body = await readJson<CreateEntryRequest & { entryId?: unknown }>(request)
    if (body.entryId !== undefined) {
      if (typeof body.entryId !== 'string' || body.entryId === '') {
        throw new ActionError(400, 'invalid-request', 'entryId 必须是非空字符串')
      }
      const response = await updateEntry(actionContext(context), body as UpdateEntryRequest)
      context.log.info(`mcp_setting.entry_updated: entry=${body.entryId} applied=${String(response.applied)}`)
      return json(response)
    }
    const response = await createEntry(actionContext(context), body)
    context.log.info(`mcp_setting.entry_created: entry=${response.entryId} applied=${String(response.applied)}`)
    return json(response)
  }
  throw new ActionError(405, 'method-not-allowed', '只支持 GET 和 POST')
}

async function test(context: RoutesContext, request: Request): Promise<Response> {
  const body = await readJson<TestConnectionRequest>(request)
  if (body.entryId !== undefined && typeof body.entryId !== 'string') {
    throw new ActionError(400, 'invalid-request', 'entryId 必须是字符串')
  }
  if (body.key !== undefined && typeof body.key !== 'string') {
    throw new ActionError(400, 'invalid-request', 'key 必须是字符串')
  }
  const response = await testConnection(actionContext(context), body)
  context.log.info(
    `mcp_setting.connection_tested: target=${response.target} entry=${response.entryId ?? '-'} key=${response.key ?? '-'}`
    + ` server=${response.serverName.replace(/\s+/gu, '_')} transport=${response.transport} connected=${String(response.connected)}`
    + ` duration=${String(response.durationMs)}ms${response.error === undefined ? '' : ` code=${response.error.code}`}`,
  )
  return json(response)
}

async function tools(context: RoutesContext, request: Request): Promise<Response> {
  const body = await readJson<TestConnectionRequest>(request)
  if (body.entryId !== undefined && typeof body.entryId !== 'string') {
    throw new ActionError(400, 'invalid-request', 'entryId 必须是字符串')
  }
  if (body.key !== undefined && typeof body.key !== 'string') {
    throw new ActionError(400, 'invalid-request', 'key 必须是字符串')
  }
  const response = await listConnectionTools(actionContext(context), body)
  context.log.info(
    `mcp_setting.tools_listed: target=${response.target} entry=${response.entryId ?? '-'} key=${response.key ?? '-'}`
    + ` server=${response.serverName.replace(/\s+/gu, '_')} transport=${response.transport} connected=${String(response.connected)}`
    + ` tools=${String(response.tools?.length ?? 0)} count=${String(response.toolCount ?? 0)} duration=${String(response.durationMs)}ms`
    + `${response.error === undefined ? '' : ` code=${response.error.code}`}`,
  )
  return json(response)
}

async function reconnect(context: RoutesContext, request: Request): Promise<Response> {
  const body = await readJson<ReconnectRequest>(request)
  if (body.entryId !== undefined && typeof body.entryId !== 'string') {
    throw new ActionError(400, 'invalid-request', 'entryId 必须是字符串')
  }
  if (body.serverName !== undefined && typeof body.serverName !== 'string') {
    throw new ActionError(400, 'invalid-request', 'serverName 必须是字符串')
  }
  const response = await reconnectMcp(actionContext(context), body)
  context.log.info(
    `mcp_setting.reconnect_completed: entry=${response.entryId} server=${response.serverName.replace(/\s+/gu, '_')}`
    + ` transport=${response.transport} reloaded=${String(response.reloaded)} duration=${String(response.reloadDurationMs)}ms`
    + ` connected=${String(response.test?.connected === true)}${response.error === undefined ? '' : ` code=${response.error.code}`}`,
  )
  return json(response)
}

async function projects(context: RoutesContext, request: Request): Promise<Response> {
  if (request.method === 'GET') {
    const saved = await readProjects(profileOf(context).home)
    return json({ ok: true, projects: saved.projects })
  }
  const body = await readJson<ProjectsRequest>(request)
  if (!Array.isArray(body.projects) || body.projects.some(item => typeof item !== 'string')) {
    throw new ActionError(400, 'invalid-request', 'projects 必须是字符串数组')
  }
  const saved = await saveProjectPaths(actionContext(context), body.projects)
  return json({ ok: true, projects: saved })
}

async function hidden(context: RoutesContext, request: Request): Promise<Response> {
  const body = await readJson<HiddenTargetsRequest>(request)
  if (!Array.isArray(body.hidden) || body.hidden.some(item => typeof item !== 'string')) {
    throw new ActionError(400, 'invalid-request', 'hidden 必须是字符串数组')
  }
  const saved = await saveHiddenTargets({ profile: profileOf(context) }, body.hidden)
  const response: HiddenTargetsResponse = { ok: true, hidden: saved }
  context.log.info(`mcp_setting.hidden_saved: count=${String(saved.length)}`)
  return json(response)
}

async function handle(
  context: RoutesContext,
  request: Request,
  handler: (context: RoutesContext, request: Request) => Promise<Response>,
): Promise<Response> {
  try {
    return await handler(context, request)
  } catch (error) {
    if (error instanceof ActionError) {
      return json(errorBody(error.code, error.message), error.status)
    }
    const message = error instanceof Error ? error.message : String(error)
    context.log.warn(`mcp_setting.request_failed: ${request.method} ${new URL(request.url).pathname} ${message}`)
    return json(errorBody('internal', message), 500)
  }
}

function loaderOf(context: RoutesContext): LoaderLike {
  const loader = context.getLoader()
  if (loader === undefined) throw new ActionError(503, 'loader-unavailable', '当前环境没有可用的 DSH Loader')
  return loader
}

function profileOf(context: RoutesContext): ProfileLike {
  const profile = context.getProfile()
  if (profile === undefined) throw new ActionError(503, 'profile-unavailable', '当前不是 dsh profile 启动，无法管理配置')
  return profile
}

function actionContext(context: RoutesContext): ActionContext {
  return {
    loader: loaderOf(context),
    profile: profileOf(context),
    liveReload: context.getLiveReload(),
    configProjects: context.projects,
  }
}

async function readJson<T>(request: Request): Promise<T> {
  try {
    const value: unknown = await request.json()
    if (typeof value !== 'object' || value === null) throw new Error('请求体必须是 JSON 对象')
    return value as T
  } catch (error) {
    if (error instanceof ActionError) throw error
    throw new ActionError(400, 'invalid-json', `请求体解析失败：${error instanceof Error ? error.message : String(error)}`)
  }
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: { 'cache-control': 'no-store' },
  })
}

function errorBody(code: string, message: string): ErrorResponse {
  return { ok: false, error: { code, message } }
}
