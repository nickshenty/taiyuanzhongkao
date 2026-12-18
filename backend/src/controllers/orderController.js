import { generateRecommendations } from '../services/recommendationService.js';
import {
  getOrderByNo,
  listOrders,
  markOrderPaid,
  listPendingOrders
} from '../services/billingService.js';

function orderToClient(o) {
  return {
    outTradeNo: o.out_trade_no,
    amountFen: o.amount,
    status: o.status,
    channel: o.channel,
    createdAt: o.created_at,
    paidAt: o.paid_at,
    expiresAt: o.expires_at
  };
}

function parseParams(o) {
  try {
    return typeof o.params === 'string' ? JSON.parse(o.params) : o.params || {};
  } catch {
    return {};
  }
}

/**
 * GET /api/orders/:no
 * 已支付则返回该订单对应的推荐结果（计费已锁定，回看不再计次）
 */
export async function getOrder(req, res) {
  try {
    const order = await getOrderByNo(req.params.no, req.user.userId);
    if (!order) {
      return res.status(404).json({ success: false, error: '订单不存在' });
    }

    const payload = orderToClient(order);

    if (order.status !== 'paid') {
      return res.json({ success: true, data: { order: payload, result: null } });
    }

    const p = parseParams(order);
    const rec = await generateRecommendations(p.studentScore, p.juniorSchoolId, p.targetYear);

    res.json({
      success: true,
      data: {
        order: payload,
        result: rec.success ? rec : null,
        resultError: rec.success ? undefined : rec.error
      }
    });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
}

/** GET /api/me/orders */
export async function myOrders(req, res) {
  try {
    const rows = await listOrders(req.user.userId);
    res.json({ success: true, data: rows.map(orderToClient) });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
}

/** 管理员鉴权（stage0 手动确认支付） */
export function requireAdmin(req, res, next) {
  const expected = process.env.ADMIN_TOKEN;
  const got = req.headers['x-admin-token'];
  if (!expected) {
    return res.status(404).json({ success: false, error: '未启用管理接口' });
  }
  if (got !== expected) {
    return res.status(403).json({ success: false, error: '管理令牌无效' });
  }
  next();
}

/** POST /api/admin/orders/:no/paid  —— stage0 人工确认收款 */
export async function adminMarkPaid(req, res) {
  try {
    const { order, alreadyPaid } = await markOrderPaid(req.params.no, {
      channel: 'manual',
      transactionId: req.body?.transactionId || null
    });
    res.json({ success: true, data: { order: orderToClient(order), alreadyPaid } });
  } catch (e) {
    res.status(e.status || 500).json({ success: false, error: e.message });
  }
}

/** GET /api/admin/orders?status=pending */
export async function adminListOrders(req, res) {
  try {
    const status = req.query.status || 'pending';
    if (status !== 'pending') {
      return res.status(400).json({ success: false, error: '仅支持 status=pending' });
    }
    const rows = await listPendingOrders();
    res.json({ success: true, data: rows.map(orderToClient) });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
}
