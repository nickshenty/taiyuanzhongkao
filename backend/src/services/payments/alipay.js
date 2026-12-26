import crypto from 'crypto';

/**
 * 支付宝适配器（电脑网站支付 alipay.trade.page.pay / 手机网站支付 alipay.trade.wap.pay）
 *
 * 需要的环境变量：
 *   ALIPAY_APP_ID
 *   ALIPAY_PRIVATE_KEY    应用私钥（RSA2，PKCS8 PEM，或 \n 转义的字符串）
 *   ALIPAY_PUBLIC_KEY     支付宝公钥（用于回调验签）
 *   ALIPAY_NOTIFY_URL     回调地址，必须 https
 *   ALIPAY_RETURN_URL     同步跳转地址（可选）
 *   ALIPAY_GATEWAY        默认 https://openapi.alipay.com/gateway.do
 */

const GATEWAY = () => process.env.ALIPAY_GATEWAY || 'https://openapi.alipay.com/gateway.do';

function loadKey(envName) {
  const v = process.env[envName];
  if (!v) return '';
  return v.includes('BEGIN') ? v.replace(/\\n/g, '\n') : v.replace(/\\n/g, '\n');
}

export function alipayConfigured() {
  return Boolean(
    process.env.ALIPAY_APP_ID &&
      process.env.ALIPAY_PRIVATE_KEY &&
      process.env.ALIPAY_PUBLIC_KEY &&
      process.env.ALIPAY_NOTIFY_URL
  );
}

/** 待签名串：按 key 升序，排除 sign / sign_type，用原始值拼接 */
export function buildSignContent(params) {
  return Object.keys(params)
    .filter((k) => k !== 'sign' && k !== 'sign_type' && params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
}

export function signParams(params, privateKey) {
  const content = buildSignContent(params);
  return crypto.createSign('RSA-SHA256').update(content).sign(privateKey, 'base64');
}

export function verifySign(params, publicKey) {
  if (!params.sign || !params.sign_type) return false;
  try {
    const content = buildSignContent(params);
    return crypto
      .createVerify('RSA-SHA256')
      .update(content)
      .verify(publicKey, params.sign, 'base64');
  } catch {
    return false;
  }
}

function timestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(
    d.getMinutes()
  )}:${p(d.getSeconds())}`;
}

function buildUrl(order, method, productCode) {
  const params = {
    app_id: process.env.ALIPAY_APP_ID,
    method,
    format: 'JSON',
    charset: 'utf-8',
    sign_type: 'RSA2',
    timestamp: timestamp(),
    version: '1.0',
    notify_url: process.env.ALIPAY_NOTIFY_URL,
    ...(process.env.ALIPAY_RETURN_URL ? { return_url: process.env.ALIPAY_RETURN_URL } : {}),
    biz_content: JSON.stringify({
      out_trade_no: order.out_trade_no,
      total_amount: (order.amount / 100).toFixed(2),
      subject: '太原中考志愿推荐方案',
      product_code: productCode
    })
  };
  params.sign = signParams(params, loadKey('ALIPAY_PRIVATE_KEY'));
  const qs = Object.keys(params)
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
    .join('&');
  return `${GATEWAY()}?${qs}`;
}

/** 电脑网站支付（PC） */
export function buildPagePayUrl(order) {
  if (!alipayConfigured()) {
    throw Object.assign(new Error('支付宝尚未配置'), { status: 503, code: 'PAYMENT_NOT_CONFIGURED' });
  }
  return buildUrl(order, 'alipay.trade.page.pay', 'FAST_INSTANT_TRADE_PAY');
}

/** 手机网站支付（H5） */
export function buildWapPayUrl(order) {
  if (!alipayConfigured()) {
    throw Object.assign(new Error('支付宝尚未配置'), { status: 503, code: 'PAYMENT_NOT_CONFIGURED' });
  }
  return buildUrl(order, 'alipay.trade.wap.pay', 'QUICK_WAP_WAY');
}

/** 回调验签（支付宝公钥 RSA2） */
export function verifyNotify(params) {
  if (!process.env.ALIPAY_PUBLIC_KEY) return false;
  return verifySign(params, loadKey('ALIPAY_PUBLIC_KEY'));
}
