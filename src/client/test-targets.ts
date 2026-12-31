/** 批量测试的目标收集：可测试条件与页面每行的测试按钮保持一致。 */
import type { DshMcpEntry, McpSourceGroup, PublicMcpServer, ScanResponse } from '../protocol.js'

/** 连接测试目标：DSH 已加载的条目，或扫描到的系统/项目服务。 */
export type McpTestTarget =
  | { readonly kind: 'dsh'; readonly entryId: string }
  | { readonly kind: 'source'; readonly key: string }

/** 一次批量探测覆盖的一组行；已链接到同一服务的行共享结果。 */
export interface McpTestGroup {
  /** 实际发起探测的目标，也是 `members` 的第一项。 */
  readonly primary: McpTestTarget
  /** 这一组共享同一次探测结果的所有行目标。 */
  readonly members: readonly McpTestTarget[]
  /** 汇总提示里展示的服务名。 */
  readonly label: string
}

/** 测试结果在快照里的稳定键。 */
export function testKeyOf(target: McpTestTarget): string {
  return target.kind === 'dsh' ? `dsh:${target.entryId}` : `source:${target.key}`
}

/** DSH 条目是否具备可测试的传输方式。 */
export function isDshTestable(entry: Pick<DshMcpEntry, 'transport'>): boolean {
  return entry.transport === 'stdio' || entry.transport === 'streamable-http'
}

/** 来源服务是否具备可测试的传输方式和连接参数。 */
export function isSourceTestable(
  server: Pick<PublicMcpServer, 'transport' | 'command' | 'url' | 'unsupported'>,
): boolean {
  return server.unsupported === undefined && transportReady(server)
}

/** 连接参数是否足以发起一次探测。 */
function transportReady(value: { readonly transport: string; readonly command?: string; readonly url?: string }): boolean {
  if (value.transport === 'stdio') return value.command !== undefined
  if (value.transport === 'streamable-http') return value.url !== undefined
  return false
}

/**
 * 收集当前页面里所有可测试的 MCP，已接入的排在最前面。
 * 已链接到同一个 DSH 条目的来源行会合并进对应条目，共享一次探测；
 * DSH 条目本身不可测试时，这些来源行按键合并为一组。
 * 相同测试键只保留一个，页面里的测试状态本来就按这个键共享。
 */
export function collectTestGroups(
  data: Pick<ScanResponse, 'dsh' | 'system' | 'projects'>,
  hiddenKeys: ReadonlySet<string> = new Set(),
): McpTestGroup[] {
  const groups: MutableTestGroup[] = []
  const seen = new Set<string>()
  const dshGroups = new Map<string, MutableTestGroup>()
  const linkedGroups = new Map<string, MutableTestGroup>()
  const addGroup = (primary: McpTestTarget, label: string): MutableTestGroup => {
    const group: MutableTestGroup = { primary, members: [primary], label }
    groups.push(group)
    seen.add(testKeyOf(primary))
    return group
  }
  const addMember = (group: MutableTestGroup, member: McpTestTarget): void => {
    seen.add(testKeyOf(member))
    group.members.push(member)
  }
  for (const entry of data.dsh) {
    if (!isDshTestable(entry)) continue
    const primary: McpTestTarget = { kind: 'dsh', entryId: entry.entryId }
    if (hiddenKeys.has(testKeyOf(primary))) continue
    if (seen.has(testKeyOf(primary))) continue
    dshGroups.set(entry.entryId, addGroup(primary, entry.serverName))
  }
  const addSource = (server: PublicMcpServer): void => {
    if (!isSourceTestable(server)) return
    const target: McpTestTarget = { kind: 'source', key: server.key }
    if (hiddenKeys.has(testKeyOf(target))) return
    if (seen.has(testKeyOf(target))) return
    const linkedEntryId = server.linkedEntryId
    if (linkedEntryId !== undefined) {
      const dshGroup = dshGroups.get(linkedEntryId)
      if (dshGroup !== undefined) {
        addMember(dshGroup, target)
        return
      }
      const linkedGroup = linkedGroups.get(linkedEntryId)
      if (linkedGroup !== undefined) {
        addMember(linkedGroup, target)
        return
      }
      linkedGroups.set(linkedEntryId, addGroup(target, server.name))
      return
    }
    addGroup(target, server.name)
  }
  const addGroupServers = (group: McpSourceGroup) => {
    for (const server of group.servers) {
      addSource(server)
    }
  }
  for (const group of data.system) addGroupServers(group)
  for (const project of data.projects) {
    for (const group of project.sources) addGroupServers(group)
  }
  return groups
}

interface MutableTestGroup {
  readonly primary: McpTestTarget
  readonly members: McpTestTarget[]
  readonly label: string
}
