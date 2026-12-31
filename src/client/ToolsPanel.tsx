/** 展示一个 MCP 的工具列表、工具说明和输入参数。 */
import { useState } from 'react'
import { Button, Input, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { McpToolInfo, McpToolParameter } from '../protocol.js'
import type { McpToolsState } from './controller.js'
import type { McpSettingsSectionProps } from './Section.js'
import { testReason } from './test-diagnostics.js'

/** 工具面板的 props。 */
export interface McpToolsPanelProps {
  readonly id: string
  readonly serverName: string
  readonly state: McpToolsState
  readonly locked: boolean
  readonly t: McpSettingsSectionProps['t']
  readonly onReload: () => void
  readonly onCollapse: () => void
}

/**
 * 展开工具列表；连接失败、读取失败、加载中和重新读取都在面板内反馈。
 * @param props - 面板 id、服务名、工具状态、文案和动作。
 * @returns 工具面板。
 */
export function McpToolsPanel(props: McpToolsPanelProps) {
  const { id, serverName, state, locked, t, onReload, onCollapse } = props
  const [filter, setFilter] = useState('')
  const loading = state.phase === 'loading'
  const result = state.phase === 'done'
    ? state.result
    : state.phase === 'loading' ? state.previous : undefined
  const connected = result?.connected === true
  const tools = connected ? result?.tools : undefined
  const count = result === undefined ? undefined : result.toolCount ?? result.tools?.length
  const warning = connected ? result?.warning : undefined
  const normalizedFilter = filter.trim().toLowerCase()
  const filteredTools = tools === undefined
    ? undefined
    : normalizedFilter === '' ? tools : tools.filter(tool => matchesTool(tool, normalizedFilter))
  const filterActive = normalizedFilter !== ''
  const anyDescriptionTruncated = tools?.some(tool =>
    (tool.description?.endsWith('…') ?? false)
    || tool.parameters.some(parameter => parameter.description?.endsWith('…') ?? false)) ?? false
  const panelLabel = `${t('toolsPanelTitle')}: ${serverName}`
  const statusText = loading
    ? (result === undefined ? t('toolsLoading') : t('toolsReloading'))
    : state.phase === 'error'
      ? t('toolsLoadFailed')
      : result?.connected === false
        ? t('testFailed')
        : warning !== undefined
          ? t('toolsListFailed')
          : count !== undefined
            ? (count === 1 ? t('testToolCountOne') : t('testToolsCount', { count }))
            : ''
  const detail = result?.error?.detail ?? result?.error?.message
  return (
    <div
      className="dsh-mcp-tools-panel"
      id={id}
      role="region"
      aria-label={panelLabel}
      aria-busy={loading || undefined}
    >
      <span className="dsh-mcp-sr-only" role="status" aria-live="polite">{statusText}</span>
      <div className="dsh-mcp-tools-head">
        <div className="dsh-mcp-tools-title">
          <h3 className="dsh-mcp-tools-title-text">{t('toolsPanelTitle')}</h3>
          {connected && count !== undefined && (
            <Tag tone="quiet">
              {filterActive && tools !== undefined
                ? t('toolsFilteredCount', { shown: filteredTools?.length ?? 0, total: tools.length })
                : count === 1 ? t('testToolCountOne') : t('testToolsCount', { count })}
            </Tag>
          )}
        </div>
        <div className="dsh-mcp-tools-actions">
          <Button
            size="sm"
            variant="ghost"
            disabled={locked}
            aria-disabled={loading || undefined}
            aria-busy={loading || undefined}
            className={loading ? 'dsh-mcp-button-busy' : undefined}
            onClick={() => { if (!loading) onReload() }}
          >
            {t('toolsReload')}
          </Button>
          <Button size="sm" variant="ghost" disabled={locked} onClick={onCollapse}>
            {t('toolsCollapsePanel')}
          </Button>
        </div>
      </div>
      {loading && (
        <div className="dsh-mcp-tools-loading">
          <span className="dsh-mcp-spinner" aria-hidden="true" />
          {result === undefined ? t('toolsLoading') : t('toolsReloading')}
        </div>
      )}
      {state.phase === 'error' && (
        <div className="dsh-mcp-tools-error" role="alert">
          <Tag tone="danger">{t('toolsLoadFailed')}</Tag>
          <span>{state.message}</span>
        </div>
      )}
      {result?.connected === false && (
        <div className="dsh-mcp-tools-error" role="alert">
          <Tag tone="danger">{t('testFailed')}</Tag>
          <span>{testReason(result.error?.code, t)}</span>
          {detail !== undefined && detail !== '' ? <span className="dsh-mcp-test-detail">{detail}</span> : null}
        </div>
      )}
      {connected && warning !== undefined && (
        <div className="dsh-mcp-tools-warning" role="alert">
          <Tag tone="warning">{t('toolsListFailed')}</Tag>
          <span>{warningMessage(warning)}</span>
        </div>
      )}
      {connected && result?.serverInstructions !== undefined && (
        <div
          className="dsh-mcp-tools-instructions"
          tabIndex={0}
          aria-label={t('toolsServerInstructions')}
        >
          <div className="dsh-mcp-tools-subtitle">{t('toolsServerInstructions')}</div>
          <div>{result.serverInstructions}</div>
        </div>
      )}
      {connected && tools !== undefined && tools.length > 0 && (
        <div className="dsh-mcp-tools-filter">
          <Input
            className="dsh-mcp-tools-search"
            value={filter}
            placeholder={t('toolsFilterPlaceholder')}
            aria-label={t('toolsFilterPlaceholder')}
            onChange={event => { setFilter(event.currentTarget.value) }}
          />
        </div>
      )}
      {connected && tools !== undefined && tools.length > 0
        ? (
          <>
            {count !== undefined && count > tools.length && (
              <div className="dsh-mcp-tools-note">
                {t('toolsTruncated', { total: count, shown: tools.length })}
              </div>
            )}
            {anyDescriptionTruncated && (
              <div className="dsh-mcp-tools-note">{t('toolsDescriptionTruncated')}</div>
            )}
            {filteredTools !== undefined && filteredTools.length > 0
              ? (
                <ul
                  className="dsh-mcp-tools-list"
                  tabIndex={0}
                  aria-label={panelLabel}
                >
                  {filteredTools.map((tool, index) => (
                    <ToolCard key={`${tool.name}:${String(index)}`} tool={tool} t={t} />
                  ))}
                </ul>
              )
              : <div className="dsh-mcp-tools-empty">{t('toolsNoMatches')}</div>}
          </>
        )
        : connected && warning === undefined
          ? (
            <div className="dsh-mcp-tools-empty">
              {result.toolCount === undefined ? t('toolsNotDeclared') : t('toolsEmpty')}
            </div>
          )
          : null}
    </div>
  )
}

function ToolCard(props: {
  readonly tool: McpToolInfo
  readonly t: McpSettingsSectionProps['t']
}) {
  const { tool, t } = props
  const [expanded, setExpanded] = useState(false)
  const description = tool.description ?? ''
  const canClamp = description.length > 320
  const descriptionClass = description === ''
    ? 'dsh-mcp-tool-desc dsh-mcp-tool-desc-empty'
    : canClamp && !expanded
      ? 'dsh-mcp-tool-desc dsh-mcp-tool-desc-clamped'
      : 'dsh-mcp-tool-desc'
  return (
    <li className="dsh-mcp-tool">
      <div className="dsh-mcp-tool-head">
        <h4 className="dsh-mcp-tool-name">{tool.name}</h4>
        {tool.title !== undefined && tool.title !== tool.name && (
          <span className="dsh-mcp-tool-title">{tool.title}</span>
        )}
        <span className="dsh-mcp-tool-param-count">
          {tool.parameters.length === 0
            ? t('toolsNoParameters')
            : t('toolsParameterCount', { count: tool.parameters.length })}
        </span>
      </div>
      <p className={descriptionClass}>
        {description === '' ? t('toolsNoDescription') : description}
      </p>
      {canClamp && (
        <div className="dsh-mcp-tool-desc-toggle">
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={expanded}
            onClick={() => { setExpanded(value => !value) }}
          >
            {expanded ? t('toolsShowLess') : t('toolsShowMore')}
          </Button>
        </div>
      )}
      {tool.parameters.length > 0 && (
        <ul className="dsh-mcp-tool-params">
          {tool.parameters.map(parameter => (
            <ToolParameter key={parameter.name} parameter={parameter} t={t} />
          ))}
        </ul>
      )}
    </li>
  )
}

function ToolParameter(props: {
  readonly parameter: McpToolParameter
  readonly t: McpSettingsSectionProps['t']
}) {
  const { parameter, t } = props
  return (
    <li className="dsh-mcp-tool-param">
      <div className="dsh-mcp-tool-param-head">
        <span className="dsh-mcp-tool-param-name">{parameter.name}</span>
        <span
          className="dsh-mcp-tool-param-type"
          data-unknown={parameter.type === undefined ? true : undefined}
        >
          {parameter.type ?? t('toolsTypeUnknown')}
        </span>
        <span className="dsh-mcp-tool-param-req" data-required={parameter.required || undefined}>
          {parameter.required ? t('toolsParamRequired') : t('toolsParamOptional')}
        </span>
      </div>
      {parameter.description !== undefined && parameter.description !== '' && (
        <div className="dsh-mcp-tool-param-desc">{parameter.description}</div>
      )}
      {parameter.enumValues !== undefined && parameter.enumValues.length > 0 && (
        <div className="dsh-mcp-tool-param-enum">
          {t('toolsParamEnum', { values: parameter.enumValues.join(', ') })}
        </div>
      )}
    </li>
  )
}

function matchesTool(tool: McpToolInfo, filter: string): boolean {
  const haystack = [
    tool.name,
    tool.title ?? '',
    tool.description ?? '',
    ...tool.parameters.flatMap(parameter => [
      parameter.name,
      parameter.type ?? '',
      parameter.description ?? '',
      ...(parameter.enumValues ?? []),
    ]),
  ].join('\n').toLowerCase()
  return haystack.includes(filter)
}

function warningMessage(warning: string): string {
  const prefix = 'tools/list failed: '
  return warning.startsWith(prefix) ? warning.slice(prefix.length) : warning
}
