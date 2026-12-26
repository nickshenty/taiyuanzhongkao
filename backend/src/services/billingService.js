import crypto from 'crypto';
import pool, { query } from '../config/database.js';

/**
 * 计费服务
 *
 * 规则（docs/PAYMENT.md）：
 *   一次 = 提交（分数、就读初中、目标年份）并成功生成推荐方案
 *   每账号 2 次免费；之后 20 元/次
 *   手机号是唯一身份，同一手机号多端合并计次
 */

export function billingEnabled() {
  return ['1', 'true', 'yes', 'on'].includes(
    String(process.env.BILLING_ENABLED || '').toLowerCase()
  );
}

export function freeLimit() {
  return Number(process.env.FREE_TRIAL_LIMIT ?? 2);
}

export function priceFen() {
  return Number(process.env.PRICE_FEN ?? 2000);
}

export function orderTtlMinutes() {
  return Number(process.env.ORDER_TTL_MIN ?? 30);
}

/** 账号使用情况 */
export async function getUsageSummary(userId) {
  const rows = await query(
    `SELECT COUNT(*) AS used,
            COALESCE(SUM(is_free = 1), 0) AS freeUsed
     FROM usage_records WHERE user_id = ?`,
    [userId]
  );
  const used = Number(rows[0].used || 0);
  const freeUsed = Number(rows[0].freeUsed || 0);
  const limit = freeLimit();
  return {
    used,
    freeUsed,
    freeRemaining: Math.max(0, limit - freeUsed),
    freeLimit: limit,
    priceFen: priceFen()
  };
}

/**
 * 尝试消耗一次免费额度（事务内锁定用户行，避免并发超发）
 * @returns {Promise<{free:boolean}>}
 */
export async function claimFreeUsage(userId, { targetYear, score, juniorSchoolId }) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);

    const [rows] = await conn.query(
      'SELECT COALESCE(SUM(is_free = 1), 0) AS freeUsed FROM usage_records WHERE user_id = ?',
      [userId]
    );
    const freeUsed = Number(rows[0].freeUsed || 0);

    if (freeUsed >= freeLimit()) {
      await conn.commit();
      return { free: false };
    }

    await conn.query(
      `INSERT INTO usage_records (user_id, target_year, score, junior_school_id, is_free)
       VALUES (?, ?, ?, ?, 1)`,
      [userId, targetYear, score, juniorSchoolId]
    );
    await conn.commit();
    return { free: true };
  } catch (e) {
    try { await conn.rollback(); } catch { /* ignore */ }
    throw e;
  } finally {
    conn.release();
  }
}

/** 记录一次付费使用（幂等：order_id 唯一） */
export async function recordPaidUsage({ userId, targetYear, score, juniorSchoolId, orderId }) {
  const existing = await query('SELECT id FROM usage_records WHERE order_id = ?', [orderId]);
  if (existing.length) return { created: false };
  await query(
    `INSERT INTO usage_records (user_id, target_year, score, junior_school_id, is_free, order_id)
     VALUES (?, ?, ?, ?, 0, ?)`,
    [userId, targetYear, score, juniorSchoolId, orderId]
  );
  return { created: true };
}

/** 生成商户订单号 */
function makeOutTradeNo() {
  return `TZ${Date.now()}${crypto.randomBytes(4).toString('hex')}`;
}

/** 关闭已过期订单 */
export async function closeExpiredOrders() {
  await query("UPDATE orders SET status = 'closed' WHERE status = 'pending' AND expires_at < NOW()");
}

/** 创建订单（pending） */
export async function createOrder(userId, params) {
  await closeExpiredOrders();
  const outTradeNo = makeOutTradeNo();
  const expiresAt = new Date(Date.now() + orderTtlMinutes() * 60 * 1000);
  await query(
    `INSERT INTO orders (out_trade_no, user_id, amount, params, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
    [outTradeNo, userId, priceFen(), JSON.stringify(params), expiresAt]
  );
  const rows = await query('SELECT * FROM orders WHERE out_trade_no = ?', [outTradeNo]);
  return rows[0];
}

export async function getOrderByNo(outTradeNo, userId = null) {
  const rows = userId
    ? await query('SELECT * FROM orders WHERE out_trade_no = ? AND user_id = ?', [outTradeNo, userId])
    : await query('SELECT * FROM orders WHERE out_trade_no = ?', [outTradeNo]);
  return rows[0] || null;
}

export async function listOrders(userId, limit = 50) {
  return query(
    'SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT ?',
    [userId, Number(limit)]
  );
}

export async function listPendingOrders(limit = 100) {
  return query(
    "SELECT * FROM orders WHERE status = 'pending' ORDER BY id DESC LIMIT ?",
    [Number(limit)]
  );
}

/**
 * 标记订单已支付（幂等）
 * 支付渠道回调、以及 stage0 的管理员手动确认都走这里
 */
export async function markOrderPaid(outTradeNo, { channel = 'manual', transactionId = null } = {}) {
  const order = await getOrderByNo(outTradeNo);
  if (!order) throw Object.assign(new Error('订单不存在'), { status: 404 });

  if (order.status === 'paid') {
    return { order, alreadyPaid: true };
  }
  if (order.status === 'closed') {
    throw Object.assign(new Error('订单已关闭，无法支付'), { status: 409 });
  }
  if (order.status === 'refunded') {
    throw Object.assign(new Error('订单已退款'), { status: 409 });
  }

  await query(
    "UPDATE orders SET status = 'paid', paid_at = NOW(), channel = ?, transaction_id = ? WHERE out_trade_no = ?",
    [channel, transactionId, outTradeNo]
  );

  const params = typeof order.params === 'string' ? JSON.parse(order.params) : order.params || {};
  await recordPaidUsage({
    userId: order.user_id,
    targetYear: params.targetYear,
    score: params.studentScore,
    juniorSchoolId: params.juniorSchoolId,
    orderId: order.id
  });

  return { order: await getOrderByNo(outTradeNo), alreadyPaid: false };
}

/** 我的使用记录（方案历史），含所属订单信息 */
export async function getUsageRecords(userId, limit = 100) {
  return query(
    `SELECT ur.id, ur.target_year, ur.score, ur.junior_school_id, ur.is_free,
            ur.order_id, ur.created_at,
            o.out_trade_no, o.status AS order_status, o.amount AS amount_fen,
            js.name AS junior_school_name
     FROM usage_records ur
     LEFT JOIN orders o ON o.id = ur.order_id
     LEFT JOIN junior_schools js ON js.id = ur.junior_school_id
     WHERE ur.user_id = ?
     ORDER BY ur.id DESC
     LIMIT ?`,
    [userId, Number(limit)]
  );
}

/** 待支付订单若已过期，惰性置为 closed（不依赖定时任务） */
export async function expireOrderIfNeeded(order) {
  if (
    order &&
    order.status === 'pending' &&
    order.expires_at &&
    new Date(order.expires_at).getTime() < Date.now()
  ) {
    await query("UPDATE orders SET status = 'closed' WHERE id = ? AND status = 'pending'", [
      order.id
    ]);
    return { ...order, status: 'closed' };
  }
  return order;
}

/** 用户取消自己的待支付订单 */
export async function cancelOrder(outTradeNo, userId) {
  const order = await getOrderByNo(outTradeNo, userId);
  if (!order) throw Object.assign(new Error('订单不存在'), { status: 404 });
  if (order.status !== 'pending') {
    throw Object.assign(new Error('只有待支付订单可以取消'), { status: 409 });
  }
  await query("UPDATE orders SET status = 'closed' WHERE id = ? AND status = 'pending'", [order.id]);
  return getOrderByNo(outTradeNo, userId);
}

/**
 * 管理员退款（异常兜底，如支付成功但结果生成失败）
 * 按规则已生成结果的订单不退，因此退款同时撤销本次付费使用记录。
 */
export async function refundOrder(outTradeNo) {
  const order = await getOrderByNo(outTradeNo);
  if (!order) throw Object.assign(new Error('订单不存在'), { status: 404 });
  if (order.status !== 'paid') {
    throw Object.assign(new Error('只有已支付订单可以退款'), { status: 409 });
  }
  await query("UPDATE orders SET status = 'refunded' WHERE id = ?", [order.id]);
  await query('DELETE FROM usage_records WHERE order_id = ?', [order.id]);
  return getOrderByNo(outTradeNo);
}

/** 管理员按状态查订单 */
export async function listOrdersByStatus(status = 'pending', limit = 100) {
  if (status === 'all') {
    return query('SELECT * FROM orders ORDER BY id DESC LIMIT ?', [Number(limit)]);
  }
  return query('SELECT * FROM orders WHERE status = ? ORDER BY id DESC LIMIT ?', [
    status,
    Number(limit)
  ]);
}
