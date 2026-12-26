import { getOrderByNo, markOrderPaid, expireOrderIfNeeded } from '../services/billingService.js';
import * as wechat from '../services/payments/wechatPay.js';
import * as alipay from '../services/payments/alipay.js';

const CHANNELS = ['wechat_h5', 'wechat_native', 'alipay_wap', 'alipay_page'];

/**
 * POST /api/orders/:no/pay  { channel }
 * 为待支付订单发起支付：返回跳转地址或二维码内容
 */
export async function createPayment(req, res) {
  try {
    const channel = req.body?.channel;
    if (!CHANNELS.includes(channel)) {
      return res.status(400).json({
        success: false,
        error: `channel 仅支持：${CHANNELS.join(' / ')}`
      });
    }

    let order = await getOrderByNo(req.params.no, req.user.userId);
    if (!order) return res.status(404).json({ success: false, error: '订单不存在' });
    order = await expireOrderIfNeeded(order);

    if (order.status === 'paid') {
      return res.status(409).json({ success: false, error: '订单已支付' });
    }
    if (order.status !== 'pending') {
      return res.status(409).json({ success: false, error: '订单已关闭，请重新生成方案' });
    }

    if (channel === 'wechat_h5') {
      const r = await wechat.createH5Payment(order, {
        clientIp: req.ip,
        description: `太原中考志愿推荐方案-${order.out_trade_no}`
      });
      return res.json({ success: true, data: { channel, type: 'redirect', url: r.h5Url } });
    }
    if (channel === 'wechat_native') {
      const r = await wechat.createNativePayment(order, {
        description: `太原中考志愿推荐方案-${order.out_trade_no}`
      });
      return res.json({ success: true, data: { channel, type: 'qr', codeUrl: r.codeUrl } });
    }
    if (channel === 'alipay_wap') {
      return res.json({ success: true, data: { channel, type: 'redirect', url: alipay.buildWapPayUrl(order) } });
    }
    if (channel === 'alipay_page') {
      return res.json({ success: true, data: { channel, type: 'redirect', url: alipay.buildPagePayUrl(order) } });
    }
  } catch (e) {
    // 通道未配置/签名错误等
    const status = e.status || 500;
    res.status(status).json({ success: false, code: e.code, error: e.message });
  }
}

/** 微信支付回调（API v3） */
export async function wechatNotify(req, res) {
  try {
    if (!wechat.wechatConfigured()) {
      return res.status(503).json({ code: 'FAIL', message: '微信支付尚未配置' });
    }
    const body = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
    const ok = wechat.verifyNotifySignature({
      timestamp: req.headers['wechatpay-timestamp'],
      nonce: req.headers['wechatpay-nonce'],
      signature: req.headers['wechatpay-signature'],
      body
    });
    if (!ok) return res.status(401).json({ code: 'FAIL', message: '验签失败' });

    const payload = req.body || {};
    const resource = payload.resource;
    if (!resource) return res.status(400).json({ code: 'FAIL', message: '缺少 resource' });

    const obj = wechat.decryptNotifyResource(resource, process.env.WECHAT_API_V3_KEY);
    if (!obj || obj.trade_state !== 'SUCCESS') {
      return res.json({ code: 'SUCCESS', message: '已接收' });
    }

    const order = await getOrderByNo(obj.out_trade_no);
    if (!order) return res.status(404).json({ code: 'FAIL', message: '订单不存在' });
    if (Number(obj.amount?.total) !== Number(order.amount)) {
      return res.status(400).json({ code: 'FAIL', message: '金额不一致' });
    }

    await markOrderPaid(obj.out_trade_no, {
      channel: 'wechat',
      transactionId: obj.transaction_id || null
    });
    return res.json({ code: 'SUCCESS', message: '成功' });
  } catch (e) {
    console.error('[wechatNotify]', e);
    return res.status(500).json({ code: 'FAIL', message: e.message });
  }
}

/** 支付宝回调（异步通知，需返回纯文本 success） */
export async function alipayNotify(req, res) {
  try {
    if (!alipay.alipayConfigured()) return res.status(503).send('fail');
    const params = req.body || {};
    if (!alipay.verifyNotify(params)) return res.status(401).send('fail');
    if (params.app_id !== process.env.ALIPAY_APP_ID) return res.status(400).send('fail');

    if (!['TRADE_SUCCESS', 'TRADE_FINISHED'].includes(params.trade_status)) {
      return res.send('success');
    }

    const order = await getOrderByNo(params.out_trade_no);
    if (!order) return res.status(404).send('fail');
    const paidFen = Math.round(Number(params.total_amount) * 100);
    if (paidFen !== Number(order.amount)) return res.status(400).send('fail');

    await markOrderPaid(params.out_trade_no, {
      channel: 'alipay',
      transactionId: params.trade_no || null
    });
    return res.send('success');
  } catch (e) {
    console.error('[alipayNotify]', e);
    return res.status(500).send('fail');
  }
}
