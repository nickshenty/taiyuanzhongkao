import assert from 'node:assert';
import crypto from 'node:crypto';
import {
  buildSignMessage,
  buildAuthHeader,
  verifyNotifySignature,
  decryptNotifyResource
} from '../src/services/payments/wechatPay.js';
import {
  buildSignContent,
  signParams,
  verifySign,
  buildWapPayUrl
} from '../src/services/payments/alipay.js';
import { percentEncode, aliyunRpcSignature } from '../src/services/smsService.js';

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log('✅', name); }
  catch (e) { fail++; console.log('❌', name, '->', e.message); }
};

const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const priv = rsa.privateKey.export({ type: 'pkcs8', format: 'pem' });
const pub = rsa.publicKey.export({ type: 'spki', format: 'pem' });

// ==================== 微信支付 ====================
t('微信签名串格式：method\\nurl\\ntimestamp\\nnonce\\nbody\\n', () => {
  assert.equal(buildSignMessage('POST', '/v3/pay/transactions/h5', '1700000000', 'abc', '{"a":1}'),
    'POST\n/v3/pay/transactions/h5\n1700000000\nabc\n{"a":1}\n');
});

t('微信 Authorization 头签名可用公钥验证', () => {
  const body = '{"mchid":"1900000109"}';
  const header = buildAuthHeader({
    method: 'POST', urlPath: '/v3/pay/transactions/h5', body,
    privateKey: priv, mchId: '1900000109', serialNo: 'SERIAL',
    timestamp: '1700000000', nonce: 'nonce123'
  });
  assert.ok(header.startsWith('WECHATPAY2-SHA256-RSA2048 '));
  const sig = header.match(/signature="([^"]+)"/)[1];
  const msg = buildSignMessage('POST', '/v3/pay/transactions/h5', '1700000000', 'nonce123', body);
  const ok = crypto.createVerify('RSA-SHA256').update(msg).verify(pub, sig, 'base64');
  assert.equal(ok, true);
});

t('微信回调验签：正确签名通过，篡改 body 失败', () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = 'n1';
  const body = '{"id":"evt"}';
  const signature = crypto.createSign('RSA-SHA256').update(`${ts}\n${nonce}\n${body}\n`).sign(priv, 'base64');
  const old = process.env.WECHAT_PAY_PUBLIC_KEY;
  process.env.WECHAT_PAY_PUBLIC_KEY = pub;
  assert.equal(verifyNotifySignature({ timestamp: ts, nonce, signature, body }), true);
  assert.equal(verifyNotifySignature({ timestamp: ts, nonce, signature, body: body + 'x' }), false);
  assert.equal(verifyNotifySignature({ timestamp: ts, nonce, signature: 'bad', body }), false);
  process.env.WECHAT_PAY_PUBLIC_KEY = old;
});

t('微信回调验签：超过 5 分钟的时间戳拒绝', () => {
  const ts = String(Math.floor(Date.now() / 1000) - 600);
  const body = '{}';
  const signature = crypto.createSign('RSA-SHA256').update(`${ts}\nnonce\n${body}\n`).sign(priv, 'base64');
  const old = process.env.WECHAT_PAY_PUBLIC_KEY;
  process.env.WECHAT_PAY_PUBLIC_KEY = pub;
  assert.equal(verifyNotifySignature({ timestamp: ts, nonce: 'nonce', signature, body }), false);
  process.env.WECHAT_PAY_PUBLIC_KEY = old;
});

t('微信回调解密：AES-256-GCM 往返一致', () => {
  const key = '0123456789abcdef0123456789abcdef'; // 32 字节
  const iv = 'abcdefghijkl'; // 12 字节
  const aad = 'transaction';
  const plain = JSON.stringify({ out_trade_no: 'TZ123', trade_state: 'SUCCESS' });
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(key), Buffer.from(iv));
  cipher.setAAD(Buffer.from(aad));
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const resource = { ciphertext: Buffer.concat([enc, tag]).toString('base64'), nonce: iv, associated_data: aad };
  const out = decryptNotifyResource(resource, key);
  assert.equal(out.out_trade_no, 'TZ123');
  assert.equal(out.trade_state, 'SUCCESS');
});

// ==================== 支付宝 ====================
t('支付宝待签名串排除 sign/sign_type 并按 key 排序', () => {
  const c = buildSignContent({ b: '2', a: '1', sign: 'x', sign_type: 'RSA2' });
  assert.equal(c, 'a=1&b=2');
});

t('支付宝签名可用公钥验证，篡改金额验签失败', () => {
  const params = { app_id: '2021000000', method: 'alipay.trade.wap.pay', total: '20.00' };
  params.sign = signParams(params, priv);
  params.sign_type = 'RSA2';
  assert.equal(verifySign(params, pub), true);
  const tampered = { ...params, total: '0.01' };
  assert.equal(verifySign(tampered, pub), false);
});

t('支付宝手机网站支付 URL 包含方法/签名，可验证', () => {
  const old = { ...process.env };
  process.env.ALIPAY_APP_ID = '2021000000';
  process.env.ALIPAY_PRIVATE_KEY = priv;
  process.env.ALIPAY_PUBLIC_KEY = pub;
  process.env.ALIPAY_NOTIFY_URL = 'https://example.com/notify';
  const url = buildWapPayUrl({ out_trade_no: 'TZ20260001', amount: 2000 });
  process.env = old;
  const u = new URL(url);
  assert.equal(u.searchParams.get('method'), 'alipay.trade.wap.pay');
  assert.ok(u.searchParams.get('sign'));
  const biz = JSON.parse(u.searchParams.get('biz_content'));
  assert.equal(biz.total_amount, '20.00');
  const params = Object.fromEntries(u.searchParams.entries());
  assert.equal(verifySign(params, pub), true);
});

// ==================== 阿里云短信签名 ====================
t('阿里云 percentEncode 符合 RFC3986', () => {
  assert.equal(percentEncode('a b'), 'a%20b');
  assert.equal(percentEncode("!'()*"), '%21%27%28%29%2A');
  assert.equal(percentEncode('~'), '~');
});

t('阿里云短信 RPC 签名稳定且不同参数不同', () => {
  const p = { AccessKeyId: 'k', Action: 'SendSms', PhoneNumbers: '13800138000', Timestamp: '2026-01-01T00:00:00Z' };
  const s1 = aliyunRpcSignature(p, 'secret');
  const s2 = aliyunRpcSignature(p, 'secret');
  const s3 = aliyunRpcSignature({ ...p, PhoneNumbers: '13800138001' }, 'secret');
  assert.equal(s1, s2);
  assert.notEqual(s1, s3);
  assert.ok(s1.length > 20);
});

console.log(`\n通过 ${pass}，失败 ${fail}`);
process.exit(fail === 0 ? 0 : 1);
