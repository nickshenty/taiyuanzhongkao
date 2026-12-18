const config = require('../../utils/config')
const api = require('../../utils/api')
const { buildGroups } = require('../../utils/ui')

Page({
  data: {
    targetYear: config.TARGET_YEAR,
    disclaimer: config.DISCLAIMER,

    // ---------- 账号 / 计费 ----------
    me: null,
    loginPhone: '',
    loginCode: '',
    loginLoading: false,
    loginCountdown: 0,
    loginError: '',

    // ---------- 输入 ----------
    score: '',
    junior: null,
    loading: false,
    error: '',

    // 选校弹层
    juniorOpen: false,
    keyword: '',
    juniorList: [],
    filteredJuniors: [],

    // 推荐结果
    result: null,
    groups: [],
    quotaNote: '',

    // 付费墙
    paywall: null
  },

  onLoad() {
    this.loadJuniorSchools()
    this.refreshMe()
  },

  onShow() {
    this.refreshMe()
  },

  /** 查询登录状态与剩余免费次数 */
  refreshMe() {
    api
      .me()
      .then((res) => this.setData({ me: res.data }))
      .catch(() => {})
  },

  // ==================== 登录 ====================
  onPhoneInput(e) {
    this.setData({ loginPhone: e.detail.value, loginError: '' })
  },

  onCodeInput(e) {
    this.setData({ loginCode: e.detail.value, loginError: '' })
  },

  sendCode() {
    const phone = String(this.data.loginPhone || '').trim()
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      return this.setData({ loginError: '请输入正确的 11 位手机号' })
    }
    if (this.data.loginCountdown > 0) return

    this.setData({ loginLoading: true, loginError: '' })
    api
      .sendCode(phone)
      .then((res) => {
        const devCode = res && res.data && res.data.devCode
        this.setData({
          loginLoading: false,
          loginCountdown: 60,
          ...(devCode ? { loginCode: devCode, loginError: `（开发环境）验证码 ${devCode}` } : {})
        })
        this._startCountdown()
      })
      .catch((err) => this.setData({ loginLoading: false, loginError: err.message }))
  },

  _startCountdown() {
    if (this._timer) clearInterval(this._timer)
    this._timer = setInterval(() => {
      const next = this.data.loginCountdown - 1
      if (next <= 0) {
        clearInterval(this._timer)
        this._timer = null
        this.setData({ loginCountdown: 0 })
      } else {
        this.setData({ loginCountdown: next })
      }
    }, 1000)
  },

  doLogin() {
    const phone = String(this.data.loginPhone || '').trim()
    const code = String(this.data.loginCode || '').trim()
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      return this.setData({ loginError: '请输入正确的 11 位手机号' })
    }
    if (!/^\d{6}$/.test(code)) {
      return this.setData({ loginError: '请输入 6 位验证码' })
    }

    this.setData({ loginLoading: true, loginError: '' })
    api
      .login(phone, code)
      .then((res) => {
        api.auth.setToken(res.data.token)
        this.setData({ loginLoading: false, loginPhone: '', loginCode: '' })
        this.refreshMe()
      })
      .catch((err) => this.setData({ loginLoading: false, loginError: err.message }))
  },

  logout() {
    api.auth.clear()
    this.setData({ me: null, result: null, groups: [], paywall: null, quotaNote: '' })
    this.refreshMe()
  },

  // ==================== 选校 ====================
  loadJuniorSchools() {
    api
      .getJuniorSchools()
      .then((list) => {
        this.setData({ juniorList: list, filteredJuniors: list })
      })
      .catch((err) => {
        this.setData({ error: `无法加载初中学校列表：${err.message}` })
      })
  },

  onScoreInput(e) {
    this.setData({ score: e.detail.value, error: '' })
  },

  openJuniorPicker() {
    this.setData({ juniorOpen: true, keyword: '', filteredJuniors: this.data.juniorList })
  },

  closeJuniorPicker() {
    this.setData({ juniorOpen: false })
  },

  onJuniorSearch(e) {
    const kw = (e.detail.value || '').trim()
    const list = this.data.juniorList
    this.setData({
      keyword: kw,
      filteredJuniors: kw ? list.filter((s) => s.name.indexOf(kw) >= 0) : list
    })
  },

  pickJunior(e) {
    const id = e.currentTarget.dataset.id
    const junior = this.data.juniorList.find((s) => s.id === id) || null
    this.setData({ junior, juniorOpen: false, error: '' })
  },

  noop() {},

  // ==================== 提交 ====================
  onSubmit() {
    const score = Number(this.data.score)
    if (!this.data.score || isNaN(score)) {
      return this.setData({ error: '请输入中考分数' })
    }
    if (score < 0 || score > 900) {
      return this.setData({ error: '分数应在 0–900 之间' })
    }
    if (!this.data.junior) {
      return this.setData({ error: '请选择就读的初中学校（用于定向名额判断）' })
    }

    this.setData({ loading: true, error: '' })

    api
      .getRecommendations({
        studentScore: score,
        juniorSchoolId: this.data.junior.id,
        targetYear: config.TARGET_YEAR
      })
      .then((res) => {
        if (res.needPay) {
          // 免费次数用完 → 展示付费墙
          return this.setData({
            loading: false,
            paywall: { order: res.order, preview: res.preview },
            result: null,
            groups: []
          })
        }
        const data = res.data
        this.setData({
          result: data,
          groups: buildGroups(data),
          quotaNote: (data && data.quotaNote) || '',
          paywall: null,
          loading: false
        })
        this.refreshMe()
      })
      .catch((err) => {
        this.setData({ loading: false, error: err.message })
      })
  },

  // ==================== 付费墙 ====================
  checkOrder() {
    const pw = this.data.paywall
    if (!pw || !pw.order) return
    api
      .getOrder(pw.order.outTradeNo)
      .then((res) => {
        const st = res.data.order.status
        if (st === 'paid') {
          const data = res.data.result
          if (data) {
            this.setData({
              result: data,
              groups: buildGroups(data),
              quotaNote: (data && data.quotaNote) || '',
              paywall: null
            })
            this.refreshMe()
          }
        } else {
          wx.showToast({ title: '尚未支付', icon: 'none' })
        }
      })
      .catch((err) => wx.showToast({ title: err.message, icon: 'none' }))
  },

  cancelPaywall() {
    this.setData({ paywall: null })
  },

  // ==================== 跳转 ====================
  toSchool(e) {
    const code = e.currentTarget.dataset.code
    wx.navigateTo({ url: `/pages/school/school?code=${code}` })
  },

  onShareAppMessage() {
    const { result, score, junior } = this.data
    const title = result
      ? `${score} 分（${junior.name}）的 2027 志愿推荐`
      : `${config.APP_NAME} · 输入分数看冲稳保`
    return { title, path: '/pages/index/index' }
  }
})
