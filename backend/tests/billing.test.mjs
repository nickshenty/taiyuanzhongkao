import assert from 'node:assert';
import { signToken, verifyToken } from '../src/utils/token.js';
import { billingEnabled, freeLimit, priceFen } from '../src/services/billingService.js';

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log('✅', name); }
  catch (e) { fail++; console.log('❌', name, '->', e.message); }
};

// ---------- token ----------
t('签名后可验证', () => {
  const tk = signToken({ userId: 1, phone: '13800138000' }, 60);
  const data = verifyToken(tk);
  assert.equal(data.userId, 1);
  assert.equal(data.phone, '13800138000');
});

t('篡改内容后验证失败', () => {
  const tk = signToken({ userId: 1, phone: '13800138000' }, 60);
  const [body, sig] = tk.split('.');
  const forged = Buffer.from(JSON.stringify({ userId: 999, phone: '13800138000', exp: 9999999999 })).toString('base64url');
  assert.equal(verifyToken(`${forged}.${sig}`), null);
});

t('篡改签名后验证失败', () => {
  const tk = signToken({ userId: 1, phone: '13800138000' }, 60);
  const [body] = tk.split('.');
  assert.equal(verifyToken(`${body}.forged`), null);
});

t('过期令牌返回 null', () => {
  const tk = signToken({ userId: 1, phone: '13800138000' }, -10);
  assert.equal(verifyToken(tk), null);
});

t('非法格式返回 null', () => {
  assert.equal(verifyToken('abc'), null);
  assert.equal(verifyToken(''), null);
  assert.equal(verifyToken(null), null);
});

// ---------- 计费参数 ----------
t('billingEnabled 读取环境变量', () => {
  const old = process.env.BILLING_ENABLED;
  process.env.BILLING_ENABLED = 'true';
  assert.equal(billingEnabled(), true);
  process.env.BILLING_ENABLED = 'false';
  assert.equal(billingEnabled(), false);
  process.env.BILLING_ENABLED = old ?? '';
});

t('免费额度默认 2 次', () => {
  const old = process.env.FREE_TRIAL_LIMIT;
  delete process.env.FREE_TRIAL_LIMIT;
  assert.equal(freeLimit(), 2);
  process.env.FREE_TRIAL_LIMIT = old ?? '';
});

t('价格默认 2000 分（20 元）', () => {
  const old = process.env.PRICE_FEN;
  delete process.env.PRICE_FEN;
  assert.equal(priceFen(), 2000);
  process.env.PRICE_FEN = old ?? '';
});

console.log(`\n通过 ${pass}，失败 ${fail}`);
process.exit(fail === 0 ? 0 : 1);
