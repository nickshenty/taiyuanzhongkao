import { useEffect, useRef, useState } from 'react'
import { api } from '../../utils/api'

/**
 * 付费墙：免费次数用完后展示
 * 阶段 0 没有在线支付通道，用户支付后由管理员确认，再点"刷新"获取结果
 */
export default function Paywall({ order, preview, onPaid, onCancel }) {
  const [status, setStatus] = useState('pending')
  const [checking, setChecking] = useState(false)
  const [remaining, setRemaining] = useState('')
  const [error, setError] = useState('')
  const pollRef = useRef(null)

  const amount = (order?.amountFen ?? 2000) / 100

  // 倒计时
  useEffect(() => {
    if (!order?.expiresAt) return
    const tick = () => {
      const ms = new Date(order.expiresAt).getTime() - Date.now()
      if (ms <= 0) {
        setRemaining('已超时')
        return
      }
      const m = Math.floor(ms / 60000)
      const s = Math.floor((ms % 60000) / 1000)
      setRemaining(`${m} 分 ${String(s).padStart(2, '0')} 秒`)
    }
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [order?.expiresAt])

  async function check() {
    if (!order?.outTradeNo) return
    setChecking(true)
    setError('')
    try {
      const res = await api.getOrder(order.outTradeNo)
      const st = res?.data?.order?.status
      setStatus(st || 'pending')
      if (st === 'paid') {
        if (res.data.result) onPaid?.(res.data.result)
        else if (res.data.resultError) setError(`结果生成失败：${res.data.resultError}`)
      }
    } catch (e) {
      setError(e.message || '查询失败')
    } finally {
      setChecking(false)
    }
  }

  // 自动轮询 3 秒一次
  useEffect(() => {
    if (!order?.outTradeNo) return
    check()
    pollRef.current = setInterval(check, 3000)
    return () => clearInterval(pollRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.outTradeNo])

  if (status === 'paid') {
    return (
      <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
        <h2 className="text-lg font-semibold text-emerald-800">支付成功</h2>
        <p className="mt-1 text-sm text-emerald-700">
          正在获取完整推荐方案…
        </p>
      </section>
    )
  }

  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50 p-5">
      <h2 className="text-lg font-semibold text-amber-900">免费次数已用完</h2>
      <p className="mt-1 text-sm text-amber-800">
        前 2 次免费已使用完毕。支付 <b>¥{amount.toFixed(2)}</b> 可查看本次完整推荐方案，
        同一方案支付后可随时回看，不重复计次。
      </p>

      {preview && (
        <div className="mt-3 rounded-lg bg-white/70 p-3 text-sm text-amber-900">
          本次方案共 <b>{preview.total}</b> 所学校：
          冲 {preview.counts?.risky ?? 0} 所 · 稳 {preview.counts?.stable ?? 0} 所 · 保{' '}
          {preview.counts?.safe ?? 0} 所
          {preview.samples && (
            <div className="mt-1 text-xs text-amber-700">
              抽取：{Object.values(preview.samples).filter(Boolean).join(' / ')}
            </div>
          )}
        </div>
      )}

      <div className="mt-3 space-y-1 text-sm text-amber-900">
        <div>
          订单号：<code className="rounded bg-white/70 px-1.5 py-0.5">{order?.outTradeNo}</code>
        </div>
        <div>
          应付金额：<b>¥{amount.toFixed(2)}</b>
          {remaining && <span className="ml-2 text-xs text-amber-700">（剩余 {remaining}）</span>}
        </div>
      </div>

      <p className="mt-3 rounded-lg bg-white/70 p-3 text-xs leading-relaxed text-amber-800">
        线上支付通道正在接入中。当前阶段请联系管理员完成支付，并提供上面的订单号；
        管理员确认后，这里会自动刷新出完整结果。
      </p>

      {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={check}
          disabled={checking}
          className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-60"
        >
          {checking ? '查询中…' : '我已支付，刷新结果'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-amber-300 px-4 py-2 text-sm text-amber-800 hover:bg-amber-100"
        >
          返回修改
        </button>
      </div>
    </section>
  )
}
