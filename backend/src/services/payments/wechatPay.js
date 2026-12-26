import crypto from 'crypto';
import fs from 'node:fs';

/**
 * 微信支付 API v3 适配器（H5 支付 / Native 扫码 / 回调验签与解密）
 *
 * 需要的环境变量：
 *   WECHAT_APP_ID            公众号/小程序 AppID（与商户号绑定）
 *   WECHAT_MCH_ID            商户号
 *   WECHAT_MCH_SERIAL_NO     商户 API 证书序列号
 *   WECHAT_PRIVATE_KEY_PATH  商户 API 私钥 apiclient_key.pem 的路径
 *   WECHAT_API_V3_KEY        APIv3 密钥（32 字节）
 *   WECHAT_PAY_PUBLIC_KEY_PATH 微信支付公钥（PEM 文件）
 *   WECHAT_NOTIFY_URL        回调地址，必须 https
 *
 * 说明：采用"微信支付公钥"模式验签（商户平台可下载），无需下载平台证书。
 */

const API_BASE = 'https://api.mch.weixin.qq.com';

function readPem(pathEnv, contentEnv) {
  const p = process.env[pathEnv];
  if (p && fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
  const c = process.env[contentEnv];
  if (c) return c.replace(/\\n/g, '\n');
  return '';
}

export function wechatConfigured() {
  return Boolean(
    process.env.WECHAT_APP_ID &&
      process.env.WECHAT_MCH_ID &&
      process.env.WECHAT_MCH_SERIAL_NO &&
      (process.env.WECHAT_PRIVATE_KEY_PATH || process.env.WECHAT_PRIVATE_KEY) &&
      process.env.WECHAT_API_V3_KEY &&
      process.env.WECHAT_NOTIFY_URL
  );
}

/** 构造 API v3 请求签名串 */
export function buildSignMessage(method, urlPath, timestamp, nonce, body) {
  return `${method}\n${urlPath}\n${timestamp}\n${nonce}\n${body}\n`;
}

/** 生成 Authorization 请求头 */
export function buildAuthHeader({ method, urlPath, body, privateKey, mchId, serialNo, timestamp, nonce }) {
  const ts = timestamp || String(Math.floor(Date.now() / 1000));
  const nc = nonce || crypto.randomBytes(16).toString('hex');
  const message = buildSignMessage(method, urlPath, ts, nc, body);
  const signature = crypto.createSign('RSA-SHA256').update(message).sign(privateKey, 'base64');
  return (
    `WECHATPAY2-SHA256-RSA2048 mchid="${mchId}",nonce_str="${nc}",` +
    `signature="${signature}",timestamp="${ts}",serial_no="${serialNo}"`
  );
}

async function apiRequest(method, urlPath, payload) {
  if (!wechatConfigured()) {
    throw Object.assign(new Error('微信支付尚未配置'), {
      status: 503,
      code: 'PAYMENT_NOT_CONFIGURED'
    });
  }
  const body = payload ? JSON.stringify(payload) : '';
  const privateKey = readPem('WECHAT_PRIVATE_KEY_PATH', 'WECHAT_PRIVATE_KEY');
  const authorization = buildAuthHeader({
    method,
    urlPath,
    body,
    privateKey,
    mchId: process.env.WECHAT_MCH_ID,
    serialNo: process.env.WECHAT_MCH_SERIAL_NO
  });

  const res = await fetch(`${API_BASE}${urlPath}`, {
    method,
    headers: {
      Authorization: authorization,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'tyzk-backend/1.0'
    },
    body: body || undefined,
    signal: AbortSignal.timeout(15000)
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* 非 JSON */
  }
  if (!res.ok) {
    const message = data?.message || text.slice(0, 200) || `HTTP ${res.status}`;
    throw Object.assign(new Error(`微信支付下单失败：${message}`), {
      status: 502,
      code: data?.code,
      detail: data
    });
  }
  return data;
}

/** H5 支付（手机浏览器）—— 返回 h5_url，前端跳转 */
export async function createH5Payment(order, { clientIp, description } = {}) {
  const data = await apiRequest('POST', '/v3/pay/transactions/h5', {
    appid: process.env.WECHAT_APP_ID,
    mchid: process.env.WECHAT_MCH_ID,
    description: description || '太原中考志愿推荐方案',
    out_trade_no: order.out_trade_no,
    notify_url: process.env.WECHAT_NOTIFY_URL,
    amount: { total: order.amount, currency: 'CNY' },
    scene_info: {
      payer_client_ip: clientIp || '127.0.0.1',
      h5_info: { type: 'Wap' }
    }
  });
  return { h5Url: data?.h5_url };
}

/** Native 扫码支付（PC 网页）—— 返回 code_url，前端生成二维码 */
export async function createNativePayment(order, { description } = {}) {
  const data = await apiRequest('POST', '/v3/pay/transactions/native', {
    appid: process.env.WECHAT_APP_ID,
    mchid: process.env.WECHAT_MCH_ID,
    description: description || '太原中考志愿推荐方案',
    out_trade_no: order.out_trade_no,
    notify_url: process.env.WECHAT_NOTIFY_URL,
    amount: { total: order.amount, currency: 'CNY' }
  });
  return { codeUrl: data?.code_url };
}

/** 验证回调签名（微信支付公钥模式） */
export function verifyNotifySignature({ timestamp, nonce, signature, body }) {
  const publicKey = readPem('WECHAT_PAY_PUBLIC_KEY_PATH', 'WECHAT_PAY_PUBLIC_KEY');
  if (!publicKey) return false;
  if (!timestamp || !nonce || !signature) return false;
  // 防重放：时间偏差超过 5 分钟视为无效
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const message = `${timestamp}\n${nonce}\n${body}\n`;
  try {
    return crypto
      .createVerify('RSA-SHA256')
      .update(message)
      .verify(publicKey, signature, 'base64');
  } catch {
    return false;
  }
}

/** 解密回调 resource（AEAD_AES_256_GCM） */
export function decryptNotifyResource(resource, apiV3Key) {
  const buf = Buffer.from(resource.ciphertext, 'base64');
  const authTag = buf.subarray(buf.length - 16);
  const data = buf.subarray(0, buf.length - 16);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    Buffer.from(apiV3Key, 'utf8'),
    Buffer.from(resource.nonce, 'utf8')
  );
  decipher.setAuthTag(authTag);
  if (resource.associated_data) decipher.setAAD(Buffer.from(resource.associated_data, 'utf8'));
  const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  return JSON.parse(plain);
}
