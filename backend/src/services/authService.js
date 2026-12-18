import { query } from '../config/database.js';
import { signToken } from '../utils/token.js';
import { sendSms } from './smsService.js';

const CODE_TTL_SECONDS = 300; // 验证码有效期 5 分钟
const RESEND_INTERVAL_MS = 60 * 1000; // 同手机号 60 秒内不可重发
const MAX_SENDS_PER_HOUR = 5; // 每小时最多 5 次

export function normalizePhone(p) {
  return String(p || '').replace(/[^\d]/g, '');
}

export function isValidPhone(p) {
  return /^1[3-9]\d{9}$/.test(p);
}

/**
 * 发送登录验证码
 */
export async function sendLoginCode(input) {
  const phone = normalizePhone(input);
  if (!isValidPhone(phone)) {
    throw Object.assign(new Error('手机号格式不正确'), { status: 400 });
  }

  // 冷却时间
  const last = await query(
    'SELECT created_at FROM sms_codes WHERE phone = ? ORDER BY id DESC LIMIT 1',
    [phone]
  );
  if (last.length) {
    const elapsed = Date.now() - new Date(last[0].created_at).getTime();
    if (elapsed < RESEND_INTERVAL_MS) {
      throw Object.assign(
        new Error(`发送过于频繁，请 ${Math.ceil((RESEND_INTERVAL_MS - elapsed) / 1000)} 秒后再试`),
        { status: 429 }
      );
    }
  }

  // 每小时上限
  const since = new Date(Date.now() - 3600 * 1000);
  const cnt = await query(
    'SELECT COUNT(*) AS n FROM sms_codes WHERE phone = ? AND created_at >= ?',
    [phone, since]
  );
  if (Number(cnt[0].n) >= MAX_SENDS_PER_HOUR) {
    throw Object.assign(new Error('该手机号发送次数过多，请稍后再试'), { status: 429 });
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  await query(
    'INSERT INTO sms_codes (phone, code, purpose, expires_at) VALUES (?, ?, ?, ?)',
    [phone, code, 'login', new Date(Date.now() + CODE_TTL_SECONDS * 1000)]
  );

  await sendSms(phone, code, 'login');

  // 仅在非生产环境且显式开启时回显验证码，便于本地联调
  const echo = process.env.NODE_ENV !== 'production' && process.env.SMS_ECHO === '1';
  return {
    sent: true,
    ttlSeconds: CODE_TTL_SECONDS,
    ...(echo ? { devCode: code } : {})
  };
}

/**
 * 手机号 + 验证码登录（未注册则自动注册）
 */
export async function loginWithCode(inputPhone, inputCode) {
  const phone = normalizePhone(inputPhone);
  const code = String(inputCode || '').trim();
  if (!isValidPhone(phone)) {
    throw Object.assign(new Error('手机号格式不正确'), { status: 400 });
  }
  if (!/^\d{6}$/.test(code)) {
    throw Object.assign(new Error('验证码应为 6 位数字'), { status: 400 });
  }

  const rows = await query(
    `SELECT id, code FROM sms_codes
     WHERE phone = ? AND used = 0 AND expires_at > NOW()
     ORDER BY id DESC LIMIT 1`,
    [phone]
  );
  if (!rows.length) {
    throw Object.assign(new Error('验证码已过期或不存在，请重新获取'), { status: 400 });
  }
  if (String(rows[0].code) !== code) {
    throw Object.assign(new Error('验证码不正确'), { status: 400 });
  }

  await query('UPDATE sms_codes SET used = 1 WHERE id = ?', [rows[0].id]);

  // 首次登录即注册
  let users = await query('SELECT id, phone FROM users WHERE phone = ?', [phone]);
  if (!users.length) {
    await query('INSERT INTO users (phone) VALUES (?)', [phone]);
    users = await query('SELECT id, phone FROM users WHERE phone = ?', [phone]);
  }

  const user = users[0];
  const token = signToken({ userId: Number(user.id), phone: user.phone });

  return {
    token,
    user: { id: Number(user.id), phone: user.phone }
  };
}
