/**
 * 后端 API 客户端
 *
 * 开发环境通过 Vite 代理（vite.config.js）把 /api 转发到本地后端，
 * 生产环境可用 VITE_API_BASE 指定完整地址。
 */

const BASE =
  (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '') + '/api'

const TOKEN_KEY = 'tyzk_token'

export const auth = {
  getToken: () => {
    try {
      return localStorage.getItem(TOKEN_KEY) || ''
    } catch {
      return ''
    }
  },
  setToken: (t) => {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t)
      else localStorage.removeItem(TOKEN_KEY)
    } catch {
      /* 隐私模式下忽略 */
    }
  },
  clear: () => auth.setToken('')
}

async function request(path, options = {}) {
  const token = auth.getToken()
  const res = await fetch(`${BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
    ...options,
  })

  let body = null
  try {
    body = await res.json()
  } catch {
    /* 非 JSON 响应 */
  }

  if (!res.ok) {
    const msg =
      body?.error || body?.message || `请求失败（HTTP ${res.status}）`
    const err = new Error(msg)
    err.status = res.status
    err.body = body
    throw err
  }
  return body
}

const qs = (obj) => {
  const p = new URLSearchParams()
  Object.entries(obj || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') p.append(k, v)
  })
  const s = p.toString()
  return s ? `?${s}` : ''
}

export const api = {
  // ---------- 基础 ----------
  health: () => request('/../../health').catch(() => null),

  getYears: () => request('/years'),
  getYear: (year) => request(`/years/${year}`),
  getYearSchools: (year, type = 'all') =>
    request(`/years/${year}/schools${qs({ type })}`),

  // ---------- 学校 ----------
  getSchools: (params) => request(`/schools${qs(params)}`),
  getSchool: (code) => request(`/schools/${code}`),
  getSchoolHistory: (code) => request(`/schools/${code}/history`),

  // ---------- 初中 / 定向 ----------
  getJuniorSchools: () => request('/junior-schools/list/all'),
  getJuniorSchoolQuotas: (id, year) =>
    request(`/junior-schools/${id}/quotas${qs({ year })}`),

  // ---------- 预测 ----------
  getPredictions: (year, params) =>
    request(`/predictions/${year}${qs(params)}`),
  getPredictionStatistics: (year) =>
    request(`/predictions/${year}/statistics`),
  getSchoolPrediction: (code, year) =>
    request(`/predictions/school/${code}${qs({ year })}`),

  // ---------- 推荐（核心） ----------
  getRecommendations: ({ studentScore, juniorSchoolId, targetYear }) =>
    request('/recommendations', {
      method: 'POST',
      body: JSON.stringify({ studentScore, juniorSchoolId, targetYear }),
    }),

  // ---------- 账号 / 计费 ----------
  sendCode: (phone) =>
    request('/auth/send-code', { method: 'POST', body: JSON.stringify({ phone }) }),
  login: (phone, code) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify({ phone, code }) }),
  me: () => request('/me'),
  getOrder: (outTradeNo) => request(`/orders/${encodeURIComponent(outTradeNo)}`),
  myOrders: () => request('/me/orders'),
  myUsage: () => request('/me/usage'),
  getUsageResult: (id) => request(`/me/usage/${id}/result`),
  cancelOrder: (outTradeNo) =>
    request(`/orders/${encodeURIComponent(outTradeNo)}/cancel`, {
      method: 'POST',
      body: '{}',
    }),
  payOrder: (outTradeNo, channel) =>
    request(`/orders/${encodeURIComponent(outTradeNo)}/pay`, {
      method: 'POST',
      body: JSON.stringify({ channel }),
    }),

  // ---------- 算法信息 ----------
  getAlgorithmInfo: () => request('/algorithm/info'),
  getRecommendationInfo: () => request('/recommendations/info'),
}

export default api
