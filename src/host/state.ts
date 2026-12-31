/** 插件自己的小型持久化状态：用户保存的项目路径和隐藏的 MCP 目标。 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomic } from './util.js'

/** 状态文件格式。 */
interface StateDocument {
  readonly version: 1
  readonly projects: readonly string[]
  readonly hidden?: readonly string[]
}

/** 读取到的插件状态。 */
export interface PluginState {
  readonly projects: string[]
  readonly hidden: string[]
  readonly warning?: string
}

/** 读取项目列表和隐藏目标；损坏时返回空列表并附带警告。 */
export async function readState(home: string): Promise<PluginState> {
  const file = stateFile(home)
  try {
    const text = await readFile(file, 'utf8')
    const data: unknown = JSON.parse(text)
    if (typeof data !== 'object' || data === null || !('projects' in data) || !Array.isArray(data.projects)) {
      return { projects: [], hidden: [], warning: `状态文件 ${file} 格式不正确，已忽略` }
    }
    const projects = data.projects.filter((item): item is string => typeof item === 'string')
    if ('hidden' in data && data.hidden !== undefined && !Array.isArray(data.hidden)) {
      return {
        projects,
        hidden: [],
        warning: `状态文件 ${file} 的 hidden 字段格式不正确，已忽略`,
      }
    }
    const hidden = 'hidden' in data && Array.isArray(data.hidden)
      ? data.hidden.filter((item): item is string => typeof item === 'string')
      : []
    return {
      projects,
      hidden,
    }
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      return { projects: [], hidden: [] }
    }
    return {
      projects: [],
      hidden: [],
      warning: `读取状态文件 ${file} 失败：${error instanceof Error ? error.message : String(error)}`,
    }
  }
}

/** 读取保存的项目列表；损坏时返回空列表并附带警告。 */
export async function readProjects(home: string): Promise<{ projects: string[]; warning?: string }> {
  const state = await readState(home)
  return state.warning === undefined
    ? { projects: state.projects }
    : { projects: state.projects, warning: state.warning }
}

/** 原子保存项目列表。 */
export async function writeProjects(home: string, projects: readonly string[]): Promise<void> {
  const current = await readState(home)
  await writeState(home, { version: 1, projects, hidden: current.hidden })
}

/** 原子保存隐藏的 MCP 目标。 */
export async function writeHidden(home: string, hidden: readonly string[]): Promise<void> {
  const current = await readState(home)
  if (current.warning !== undefined) throw new Error(`无法保存隐藏设置：${current.warning}`)
  await writeState(home, { version: 1, projects: current.projects, hidden })
}

async function writeState(home: string, data: StateDocument): Promise<void> {
  await writeFileAtomic(stateFile(home), `${JSON.stringify(data, null, 2)}\n`)
}

/** 插件状态目录。 */
export function stateDirectory(home: string): string {
  return join(home, 'mcp-setting')
}

function stateFile(home: string): string {
  return join(stateDirectory(home), 'state.json')
}
