import { sendLoginCode, loginWithCode } from '../services/authService.js';
import {
  billingEnabled,
  getUsageSummary,
  freeLimit,
  priceFen
} from '../services/billingService.js';
import { wechatConfigured } from '../services/payments/wechatPay.js';
import { alipayConfigured } from '../services/payments/alipay.js';

/** POST /api/auth/send-code  { phone } */
export async function sendCode(req, res) {
  try {
    const result = await sendLoginCode(req.body?.phone);
    res.json({ success: true, data: result });
  } catch (e) {
    res.status(e.status || 500).json({ success: false, error: e.message });
  }
}

/** POST /api/auth/login  { phone, code } */
export async function login(req, res) {
  try {
    const { token, user } = await loginWithCode(req.body?.phone, req.body?.code);
    // 附带账号额度信息，便于前端一次拿到
    const summary = await getUsageSummary(user.id);
    res.json({
      success: true,
      data: {
        token,
        user,
        billing: {
          enabled: billingEnabled(),
          freeRemaining: summary.freeRemaining,
          used: summary.used,
          freeLimit: freeLimit(),
          priceFen: priceFen()
        },
        channels: { wechat: wechatConfigured(), alipay: alipayConfigured() }
      }
    });
  } catch (e) {
    res.status(e.status || 500).json({ success: false, error: e.message });
  }
}

/**
 * GET /api/me
 * 未登录也返回 200，让前端据此决定是否展示登录（计费关闭时无需登录）
 */
export async function me(req, res) {
  const enabled = billingEnabled();
  const channels = { wechat: wechatConfigured(), alipay: alipayConfigured() };
  if (!req.user) {
    return res.json({
      success: true,
      data: {
        loggedIn: false,
        user: null,
        billing: { enabled, freeLimit: freeLimit(), priceFen: priceFen() },
        channels
      }
    });
  }

  try {
    const summary = await getUsageSummary(req.user.userId);
    res.json({
      success: true,
      data: {
        loggedIn: true,
        user: { id: req.user.userId, phone: req.user.phone },
        billing: {
          enabled,
          freeRemaining: summary.freeRemaining,
          freeUsed: summary.freeUsed,
          used: summary.used,
          freeLimit: summary.freeLimit,
          priceFen: summary.priceFen
        },
        channels
      }
    });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
}
