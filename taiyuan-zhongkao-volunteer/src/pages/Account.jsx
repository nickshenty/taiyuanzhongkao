import { useEffect, useState } from 'react'
import LoginCard from '../components/auth/LoginCard'
import Paywall from '../components/billing/Paywall'
import RecommendationCard from '../components/cards/RecommendationCard'
import { api, auth } from '../utils/api'
import { STRATEGY_ORDER, STRATEGIES } from '../utils/constants'

const ORDER_STATUS = {
  pending: { label: '待支付', cls: 'bg-amber-100 text-amber-800' },
  paid: { label: '已支付', cls: 'bg-emerald-100 text-emerald-800' },
  closed: { label: '已关闭', cls: 'bg-slate-200 text-slate-600' },
  refunded: { label: '已退款', cls: 'bg-rose-100 text-rose-700' },
}

function fmtTime(t) {
  if (!t) return '—'
  const d = new Date(t)
  if (isNaN(d)) return String(t)
  return d.toLocaleString('zh-CN', { hour12: false })
}

export default function Account() {
  const [me, setMe] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('usage')
  const [usage, setUsage] = useState([])
  const [orders, setOrders] = useState([])
  const [result, setResult] = useState(null)
  const [paywall, setPaywall] = useState(null)
  const [busyId, setBusyId] = useState(null)

  async function refresh() {
    try {
      const res = await api.me()
      setMe(res.data)
      if (res.data.loggedIn) {
        const [u, o] = await Promise.all([api.myUsage(), api.myOrders()])
        setUsage(u.data || [])
        setOrders(o.data || [])
      } else {
        setUsage([])
        setOrders([])
        setResult(null)
      }
    } catch (e) {
      setError(e.message || '加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function logout() {
    auth.clear()
    setResult(null)
    refresh()
  }

  async function viewUsage(u) {
    setBusyId(u.id)
    setError('')
    try {
      const res = await api.getUsageResult(u.id)
      setResult(res.data)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (e) {
      setError(e.message || '方案加载失败')
    } finally {
      setBusyId(null)
    }
  }

  async function cancelOrder(no) {
    if (!window.confirm('确认取消该待支付订单？')) return
    setBusyId(no)
    try {
      await api.cancelOrder(no)
      await refresh()
    } catch (e) {
      setError(e.message || '取消失败')
    } finally {
      setBusyId(null)
    }
  }

  if (loading) return <p className="py-16 text-center text-sm text-slate-400">加载中…</p>

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">我的账号</h1>
        <p className="mt-1 text-sm text-slate-500">
          手机号是唯一账号，手机、电脑、小程序共用同一份额度与订单。
        </p>
      </header>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {!me?.loggedIn && (
        <>
          {me?.billing?.enabled === false ? (
            <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
              当前为免费开放阶段，账号与计费功能尚未开启。
              无需登录即可使用全部功能。
            </div>
          ) : (
            <LoginCard
              onSuccess={() => {
                setLoading(true)
                refresh()
              }}
            />
          )}
        </>
      )}

      {me?.loggedIn && (
        <>
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-sm text-slate-600">
              已登录 <b className="text-slate-900">{me.user.phone}</b>
              {me.billing?.enabled && (
                <>
                  <span className="mx-2 text-slate-300">|</span>
                  剩余免费 <b className="text-blue-600">{me.billing.freeRemaining}</b> 次
                  <span className="ml-2 text-xs text-slate-400">
                    之后 ¥{(me.billing.priceFen / 100).toFixed(2)}/次
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={logout}
              className="rounded border border-slate-300 px-3 py-1 text-xs text-slate-600 hover:bg-slate-50"
            >
              退出登录
            </button>
          </section>

          {result && (
            <section className="space-y-4 rounded-xl border border-blue-200 bg-blue-50/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm text-slate-700">
                  方案回看：<b>{result.studentScore}</b> 分 ·{' '}
                  {result.juniorSchool?.name || result.juniorSchoolId} · {result.targetYear} 年 ·
                  共 {result.totalRecommendations} 所
                </div>
                <button
                  type="button"
                  onClick={() => setResult(null)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-600"
                >
                  收起
                </button>
              </div>
              {STRATEGY_ORDER.map((key) => {
                const list = result.recommendations?.[key] || []
                if (!list.length) return null
                const s = STRATEGIES[key]
                return (
                  <div key={key}>
                    <div className="mb-2 flex items-center gap-2">
                      <span className={`h-2.5 w-2.5 rounded-full ${s.dot}`} />
                      <h3 className="font-semibold text-slate-900">{s.label}</h3>
                      <span className="text-xs text-slate-500">{list.length} 所</span>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {list.map((item) => (
                        <RecommendationCard key={item.schoolCode} item={item} strategyKey={key} />
                      ))}
                    </div>
                  </div>
                )
              })}
              <p className="text-xs text-slate-500">回看历史方案不会重复计次。</p>
            </section>
          )}

          {paywall && (
            <Paywall
              order={paywall}
              preview={null}
              channels={me?.channels}
              onPaid={(data) => {
                setPaywall(null)
                setResult(data)
                refresh()
              }}
              onCancel={() => setPaywall(null)}
            />
          )}

          <div className="flex gap-2">
            {[
              ['usage', '我的方案'],
              ['orders', '我的订单'],
            ].map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`rounded-lg px-4 py-2 text-sm ${
                  tab === k
                    ? 'bg-blue-100 font-medium text-blue-900'
                    : 'border border-slate-200 bg-white text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'usage' && (
            <section className="space-y-2">
              {!usage.length && (
                <p className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-400">
                  还没有使用记录。
                </p>
              )}
              {usage.map((u) => (
                <div
                  key={u.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-4 text-sm"
                >
                  <div>
                    <div className="text-slate-800">
                      <b>{u.score}</b> 分 · {u.juniorSchoolName || u.juniorSchoolId} ·{' '}
                      {u.targetYear} 年
                    </div>
                    <div className="mt-1 text-xs text-slate-400">
                      {fmtTime(u.createdAt)} ·{' '}
                      {u.isFree ? (
                        <span className="text-emerald-600">免费额度</span>
                      ) : (
                        <span className="text-blue-600">
                          已付费 ¥{((u.amountFen ?? 0) / 100).toFixed(2)}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === u.id}
                    onClick={() => viewUsage(u)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    {busyId === u.id ? '加载中…' : '查看方案'}
                  </button>
                </div>
              ))}
            </section>
          )}

          {tab === 'orders' && (
            <section className="space-y-2">
              {!orders.length && (
                <p className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-400">
                  还没有订单。
                </p>
              )}
              {orders.map((o) => {
                const st = ORDER_STATUS[o.status] || { label: o.status, cls: 'bg-slate-100' }
                return (
                  <div
                    key={o.outTradeNo}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-4 text-sm"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="text-xs text-slate-500">{o.outTradeNo}</code>
                        <span className={`rounded-full px-2 py-0.5 text-xs ${st.cls}`}>{st.label}</span>
                      </div>
                      <div className="mt-1 text-xs text-slate-400">
                        ¥{(o.amountFen / 100).toFixed(2)} · 创建 {fmtTime(o.createdAt)}
                        {o.paidAt ? ` · 支付 ${fmtTime(o.paidAt)}` : ''}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      {o.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => setPaywall(o)}
                            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs text-white hover:bg-amber-700"
                          >
                            继续支付
                          </button>
                          <button
                            type="button"
                            disabled={busyId === o.outTradeNo}
                            onClick={() => cancelOrder(o.outTradeNo)}
                            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600 disabled:opacity-50"
                          >
                            取消
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )
              })}
            </section>
          )}
        </>
      )}
    </div>
  )
}
