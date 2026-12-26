import { useEffect, useRef, useState } from 'react'
import { api } from '../../utils/api'

/**
 * 付费墙：免费次数用完后展示
 * - 配置了微信/支付宝商户号时：显示支付按钮（手机端 H5 支付，PC 端扫码）
 * - 未配置时：保留人工确认流程（管理员确认后自动刷新）
 */
export default function Paywall({ order, preview, onPaid, onCancel, channels }) {
  const [status, setStatus] = useState('pending')
  const [checking, setChecking] = useState(false)
  const [remaining, setRemaining] = useState('')
  const [error, setError] = useState('')
  const [payLoading, setPayLoading] = useState(null)
  const [payError, setPayError] = useState('')
  const [qr, setQr] = useState(null)
  const pollRef = useRef(null)

  const amount = (order?.amountFen ?? 2000) / 100
  const hasWechat = !!channels?.wechat
  const hasAlipay = !!channels?.alipay
  const anyChannel = hasWechat || hasAlipay
  const isMobile =
    typeof navigator !== 'undefined' && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)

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

  async function startPay(channel) {
    setPayLoading(channel)
    setPayError('')
    try {
      const res = await api.payOrder(order.outTradeNo, channel)
      const d = res.data
      if (d.type === 'redirect' && d.url) {
        window.location.href = d.url
      } else if (d.type === 'qr' && d.codeUrl) {
        const QRCode = (await import('qrcode')).default
        const dataUrl = await QRCode.toDataURL(d.codeUrl, { width: 220, margin: 1 })
        setQr({ codeUrl: d.codeUrl, dataUrl })
      }
    } catch (e2) {
      setPayError(e2.message || '发起支付失败')
    } finally {
      setPayLoading(null)
    }
  }

  if (status === 'paid') {
    return (
      <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
        <h2 className="text-lg font-semibold text-emerald-800">支付成功</h2>
        <p className="mt-1 text-sm text-emerald-700">正在获取完整推荐方案…</p>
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

      {anyChannel ? (
        <div className="mt-3 rounded-lg bg-white/70 p-3">
          <div className="text-sm font-medium text-amber-900">选择支付方式</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {hasWechat && (
              <button
                type="button"
                disabled={!!payLoading}
                onClick={() => startPay(isMobile ? 'wechat_h5' : 'wechat_native')}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {payLoading === (isMobile ? 'wechat_h5' : 'wechat_native')
                  ? '跳转中…'
                  : isMobile
                    ? '微信支付'
                    : '微信扫码支付'}
              </button>
            )}
            {hasAlipay && (
              <button
                type="button"
                disabled={!!payLoading}
                onClick={() => startPay(isMobile ? 'alipay_wap' : 'alipay_page')}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {payLoading === (isMobile ? 'alipay_wap' : 'alipay_page')
                  ? '跳转中…'
                  : '支付宝支付'}
              </button>
            )}
          </div>

          {qr && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-white p-3 text-center">
              <img src={qr.dataUrl} alt="微信支付二维码" className="mx-auto h-56 w-56" />
              <p className="mt-1 text-xs text-slate-500">请使用微信扫一扫支付 ¥{amount.toFixed(2)}</p>
            </div>
          )}
          {payError && <p className="mt-2 text-sm text-rose-600">{payError}</p>}
          <p className="mt-2 text-xs text-slate-500">支付完成后页面会自动刷新。</p>
        </div>
      ) : (
        <p className="mt-3 rounded-lg bg-white/70 p-3 text-xs leading-relaxed text-amber-800">
          线上支付通道尚未配置。当前阶段请联系管理员完成支付，并提供上面的订单号；
          管理员确认后，这里会自动刷新出完整结果。
        </p>
      )}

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
