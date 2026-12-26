import { generateRecommendations } from '../services/recommendationService.js';
import { query } from '../config/database.js';
import {
  getOrderByNo,
  listOrders,
  markOrderPaid,
  listOrdersByStatus,
  getUsageRecords,
  expireOrderIfNeeded,
  cancelOrder,
  refundOrder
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
    let order = await getOrderByNo(req.params.no, req.user.userId);
    if (!order) {
      return res.status(404).json({ success: false, error: '订单不存在' });
    }
    // 待支付订单超过 30 分钟 → 视为已关闭
    order = await expireOrderIfNeeded(order);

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
    const allowed = ['pending', 'paid', 'closed', 'refunded', 'all'];
    if (!allowed.includes(status)) {
      return res.status(400).json({
        success: false,
        error: `status 仅支持：${allowed.join(' / ')}`
      });
    }
    const rows = await listOrdersByStatus(status);
    res.json({ success: true, data: rows.map(orderToClient) });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
}

/** GET /api/me/usage —— 我的方案历史 */
export async function myUsage(req, res) {
  try {
    const rows = await getUsageRecords(req.user.userId);
    res.json({
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        targetYear: r.target_year,
        score: r.score,
        juniorSchoolId: r.junior_school_id,
        juniorSchoolName: r.junior_school_name || null,
        isFree: Boolean(r.is_free),
        orderId: r.order_id,
        outTradeNo: r.out_trade_no || null,
        orderStatus: r.order_status || null,
        amountFen: r.amount_fen ?? null,
        createdAt: r.created_at
      }))
    });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
}

/** POST /api/orders/:no/cancel —— 用户取消自己的待支付订单 */
export async function cancelMyOrder(req, res) {
  try {
    const order = await cancelOrder(req.params.no, req.user.userId);
    res.json({ success: true, data: { order: orderToClient(order) } });
  } catch (e) {
    res.status(e.status || 500).json({ success: false, error: e.message });
  }
}

/** POST /api/admin/orders/:no/refund —— 管理员退款（异常兜底） */
export async function adminRefund(req, res) {
  try {
    const order = await refundOrder(req.params.no);
    res.json({ success: true, data: { order: orderToClient(order) } });
  } catch (e) {
    res.status(e.status || 500).json({ success: false, error: e.message });
  }
}

/**
 * GET /api/me/usage/:id/result —— 回看历史方案（不再计次）
 * 免费与付费的使用记录都可回看；参数取自 usage_records 的快照。
 */
export async function myUsageResult(req, res) {
  try {
    const rows = await query(
      `SELECT id, target_year, score, junior_school_id
       FROM usage_records WHERE id = ? AND user_id = ?`,
      [req.params.id, req.user.userId]
    );
    if (!rows.length) {
      return res.status(404).json({ success: false, error: '使用记录不存在' });
    }
    const u = rows[0];
    const rec = await generateRecommendations(u.score, u.junior_school_id, u.target_year);
    if (!rec.success) return res.status(400).json(rec);
    res.json({ success: true, data: rec });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
}
