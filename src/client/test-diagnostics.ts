/** 连接测试结果的本地化诊断和重连判断。 */
import type { TestConnectionResult, TestFailureCode } from '../protocol.js'
import type { McpSettingsSectionProps } from './Section.js'

/** 这些失败和连接状态有关，重连有机会恢复；配置类错误不提示重连。 */
const RECONNECTABLE_FAILURES: ReadonlySet<TestFailureCode> = new Set([
  'network',
  'timeout',
  'closed',
  'exited',
  'http-status',
  'rpc-error',
])

/** 这个失败是否值得提示重连。 */
export function shouldOfferReconnect(result: TestConnectionResult): boolean {
  const code = result.error?.code
  return code !== undefined && RECONNECTABLE_FAILURES.has(code)
}

/** 把测试失败码转换成页面文案。 */
export function testReason(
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
