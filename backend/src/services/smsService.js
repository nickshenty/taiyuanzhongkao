import crypto from 'crypto';

/**
 * 短信发送（验证码）
 *
 * SMS_PROVIDER=console  —— 开发/stage0：只打印到服务端日志，不实际发送
 * SMS_PROVIDER=aliyun   —— 阿里云短信（dysmsapi，RPC 签名，无需 SDK）
 *
 * 阿里云所需环境变量：
 *   ALIYUN_SMS_ACCESS_KEY_ID
 *   ALIYUN_SMS_ACCESS_KEY_SECRET
 *   ALIYUN_SMS_SIGN_NAME        短信签名（须报备审核通过）
 *   ALIYUN_SMS_TEMPLATE_CODE    验证码模板 CODE，如 SMS_123456789
 */
export function smsProvider() {
  return (process.env.SMS_PROVIDER || 'console').toLowerCase();
}

/** 阿里云 RPC 的 RFC3986 编码（空格→%20，~不编码，! ' ( ) * 要编码） */
export function percentEncode(value) {
  return encodeURIComponent(String(value))
    .replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
    .replace(/%7E/g, '~');
}

/**
 * 阿里云 RPC 签名（HMAC-SHA1）—— 独立导出，便于单元测试
 * @param {Record<string,string>} params 不含 Signature 的参数
 */
export function aliyunRpcSignature(params, accessKeySecret, method = 'GET') {
  const canonical = Object.keys(params)
    .sort()
    .map((k) => `${percentEncode(k)}=${percentEncode(params[k])}`)
    .join('&');
  const stringToSign = `${method}&${percentEncode('/')}&${percentEncode(canonical)}`;
  return crypto
    .createHmac('sha1', `${accessKeySecret}&`)
    .update(stringToSign)
    .digest('base64');
}

export function aliyunSmsConfigured() {
  return Boolean(
    process.env.ALIYUN_SMS_ACCESS_KEY_ID &&
      process.env.ALIYUN_SMS_ACCESS_KEY_SECRET &&
      process.env.ALIYUN_SMS_SIGN_NAME &&
      process.env.ALIYUN_SMS_TEMPLATE_CODE
  );
}

async function sendViaAliyun(phone, code) {
  if (!aliyunSmsConfigured()) {
    throw new Error(
      '阿里云短信未配置：需要 ALIYUN_SMS_ACCESS_KEY_ID / ACCESS_KEY_SECRET / SIGN_NAME / TEMPLATE_CODE'
    );
  }

  const params = {
    AccessKeyId: process.env.ALIYUN_SMS_ACCESS_KEY_ID,
    Action: 'SendSms',
    Format: 'JSON',
    PhoneNumbers: phone,
    RegionId: process.env.ALIYUN_SMS_REGION_ID || 'cn-hangzhou',
    SignName: process.env.ALIYUN_SMS_SIGN_NAME,
    SignatureMethod: 'HMAC-SHA1',
    SignatureNonce: crypto.randomUUID(),
    SignatureVersion: '1.0',
    TemplateCode: process.env.ALIYUN_SMS_TEMPLATE_CODE,
    TemplateParam: JSON.stringify({ code }),
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    Version: '2017-05-25'
  };

  params.Signature = aliyunRpcSignature(params, process.env.ALIYUN_SMS_ACCESS_KEY_SECRET);

  const query = Object.keys(params)
    .sort()
    .map((k) => `${percentEncode(k)}=${percentEncode(params[k])}`)
    .join('&');

  const res = await fetch(`https://dysmsapi.aliyuncs.com/?${query}`, {
    method: 'GET',
    signal: AbortSignal.timeout(8000)
  });
  const data = await res.json().catch(() => null);
  if (!data || data.Code !== 'OK') {
    throw new Error(
      `阿里云短信发送失败：${data ? `${data.Code || ''} ${data.Message || ''}` : `HTTP ${res.status}`}`
    );
  }
  return { ok: true, provider: 'aliyun', bizId: data.BizId || null };
}

export async function sendSms(phone, code, purpose = 'login') {
  const provider = smsProvider();

  if (provider === 'console') {
    console.log(`[SMS:console] ${purpose} 验证码 ${code} -> ${phone}`);
    return { ok: true, provider: 'console' };
  }

  if (provider === 'aliyun') {
    return sendViaAliyun(phone, code);
  }

  throw new Error(`未知的 SMS_PROVIDER: ${provider}`);
}
