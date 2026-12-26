import express from 'express';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { sendCode, login, me } from '../controllers/authController.js';
import {
  getOrder,
  myOrders,
  requireAdmin,
  adminMarkPaid,
  adminListOrders,
  myUsage,
  myUsageResult,
  cancelMyOrder,
  adminRefund
} from '../controllers/orderController.js';
import { createPayment, wechatNotify, alipayNotify } from '../controllers/payController.js';

const router = express.Router();

// ---------- 认证 ----------
router.post('/auth/send-code', sendCode);
router.post('/auth/login', login);

// ---------- 账号信息（计费关闭时未登录也可访问）----------
router.get('/me', optionalAuth, me);
router.get('/me/orders', requireAuth, myOrders);
router.get('/me/usage', requireAuth, myUsage);
router.get('/me/usage/:id/result', requireAuth, myUsageResult);

// ---------- 订单 ----------
router.get('/orders/:no', requireAuth, getOrder);
router.post('/orders/:no/cancel', requireAuth, cancelMyOrder);
router.post('/orders/:no/pay', requireAuth, createPayment);

// ---------- 管理接口（stage0 人工确认支付）----------
router.get('/admin/orders', requireAdmin, adminListOrders);
router.post('/admin/orders/:no/paid', requireAdmin, adminMarkPaid);
router.post('/admin/orders/:no/refund', requireAdmin, adminRefund);

// ---------- 支付回调（微信 APIv3 / 支付宝）----------
router.post('/pay/notify/wechat', wechatNotify);
router.post('/pay/notify/alipay', alipayNotify);

export default router;
