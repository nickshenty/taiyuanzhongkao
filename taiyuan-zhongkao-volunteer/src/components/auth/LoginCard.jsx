import { useEffect, useRef, useState } from 'react'
import { api, auth } from '../../utils/api'

/**
 * 手机号 + 验证码登录
 * 计费开启后必须先登录（手机号是唯一计费身份，多端合并计次）
 */
export default function LoginCard({ onSuccess }) {
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [sending, setSending] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [error, setError] = useState('')
  const timer = useRef(null)

  useEffect(() => {
    return () => {
      if (timer.current) clearInterval(timer.current)
    }
  }, [])

  function startCountdown(sec = 60) {
    setCountdown(sec)
    if (timer.current) clearInterval(timer.current)
    timer.current = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) {
          clearInterval(timer.current)
          return 0
        }
        return c - 1
      })
    }, 1000)
  }

  const phoneOk = /^1[3-9]\d{9}$/.test(phone.trim())

  async function sendCode() {
    if (!phoneOk) return setError('请输入正确的 11 位手机号')
    setSending(true)
    setError('')
    try {
      const res = await api.sendCode(phone.trim())
      startCountdown(60)
      const devCode = res?.data?.devCode
      if (devCode) {
        setCode(devCode)
        setError(`（开发环境）验证码已自动填入：${devCode}`)
      }
    } catch (e) {
      setError(e.message || '发送失败')
    } finally {
      setSending(false)
    }
  }

  async function submit(e) {
    e.preventDefault()
    if (!phoneOk) return setError('请输入正确的 11 位手机号')
    if (!/^\d{6}$/.test(code.trim())) return setError('请输入 6 位验证码')
    setSubmitting(true)
    setError('')
    try {
      const res = await api.login(phone.trim(), code.trim())
      auth.setToken(res.data.token)
      onSuccess?.(res.data)
    } catch (e2) {
      setError(e2.message || '登录失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">手机号登录</h2>
      <p className="mt-1 text-sm text-slate-500">
        使用手机号登录后开始使用。同一手机号在手机、电脑、小程序上的使用次数会合并计算。
      </p>

      <form onSubmit={submit} className="mt-4 space-y-3">
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">手机号</span>
          <input
            type="tel"
            inputMode="numeric"
            maxLength={11}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="请输入 11 位手机号"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">验证码</span>
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="6 位验证码"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
            <button
              type="button"
              onClick={sendCode}
              disabled={sending || countdown > 0 || !phoneOk}
              className="shrink-0 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {countdown > 0 ? `${countdown}s` : sending ? '发送中…' : '获取验证码'}
            </button>
          </div>
        </label>

        {error && <p className="text-sm text-rose-600">{error}</p>}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-blue-600 px-4 py-2.5 font-medium text-white transition hover:bg-blue-700 disabled:opacity-60"
        >
          {submitting ? '登录中…' : '登录 / 注册'}
        </button>
      </form>
    </section>
  )
}
