import { verifyToken } from '../utils/token.js';

function readToken(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

/** 必须登录 */
export function requireAuth(req, res, next) {
  const data = verifyToken(readToken(req));
  if (!data) {
    return res.status(401).json({
      success: false,
      code: 'NEED_LOGIN',
      error: '请先使用手机号登录'
    });
  }
  req.user = data;
  next();
}

/** 可选登录：有 token 就解析，没有也继续 */
export function optionalAuth(req, res, next) {
  const data = verifyToken(readToken(req));
  if (data) req.user = data;
  next();
}
