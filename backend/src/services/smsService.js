/**
 * 短信发送（验证码）
 *
 * 通过 SMS_PROVIDER 切换：
 *   console  —— 开发/stage0：只打印到服务端日志，不实际发送
 *   aliyun   —— 预留：需接入阿里云短信（SDK + 签名）
 *
 * 生产环境若仍为 console，验证码不会真正到达用户手机，
 * 因此正式开放登录前必须配置真实短信服务。
 */
export function smsProvider() {
  return (process.env.SMS_PROVIDER || 'console').toLowerCase();
}

export async function sendSms(phone, code, purpose = 'login') {
  const provider = smsProvider();

  if (provider === 'console') {
    console.log(`[SMS:console] ${purpose} 验证码 ${code} -> ${phone}`);
    return { ok: true, provider: 'console' };
  }

  if (provider === 'aliyun') {
    throw new Error(
      '阿里云短信尚未接入，请先实现 smsService 中的 aliyun 分支并配置 AccessKey/SignName/TemplateCode'
    );
  }

  throw new Error(`未知的 SMS_PROVIDER: ${provider}`);
}
