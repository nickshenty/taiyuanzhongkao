import express from 'express';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { sendCode, login, me } from '../controllers/authController.js';
import {
  getOrder,
  myOrders,
  requireAdmin,
  adminMarkPaid,
  adminListOrders
} from '../controllers/orderController.js';

const router = express.Router();

// ---------- 认证 ----------
router.post('/auth/send-code', sendCode);
router.post('/auth/login', login);

// ---------- 账号信息（计费关闭时未登录也可访问）----------
router.get('/me', optionalAuth, me);
router.get('/me/orders', requireAuth, myOrders);

// ---------- 订单 ----------
router.get('/orders/:no', requireAuth, getOrder);

// ---------- 管理接口（stage0 人工确认支付）----------
router.get('/admin/orders', requireAdmin, adminListOrders);
router.post('/admin/orders/:no/paid', requireAdmin, adminMarkPaid);

// ---------- 支付回调（通道接入后启用）----------
router.post('/pay/notify/wechat', (req, res) =>
  res.status(503).json({ success: false, error: '微信支付尚未接入' })
);
router.post('/pay/notify/alipay', (req, res) =>
  res.status(503).json({ success: false, error: '支付宝尚未接入' })
);

export default router;
