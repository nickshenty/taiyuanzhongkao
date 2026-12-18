-- 太原中考志愿咨询系统 - 迁移006
-- 收费功能：用户、验证码、使用记录、订单
-- 创建时间: 2026-12-18
--
-- 计费规则（见 docs/PAYMENT.md）：
--   一次 = 提交（分数、就读初中、目标年份）并成功生成推荐方案
--   每账号 2 次免费，之后 20 元/次
--   手机号是唯一身份标识，多端合并计次

-- 1. 用户（手机号为唯一身份）
CREATE TABLE IF NOT EXISTS users (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '用户ID',
  phone       VARCHAR(20) NOT NULL COMMENT '手机号（唯一身份）',
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户表';

-- 2. 短信验证码
CREATE TABLE IF NOT EXISTS sms_codes (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  phone       VARCHAR(20) NOT NULL COMMENT '手机号',
  code        VARCHAR(10) NOT NULL COMMENT '验证码',
  purpose     VARCHAR(20) DEFAULT 'login' COMMENT '用途',
  expires_at  DATETIME NOT NULL COMMENT '过期时间',
  used        TINYINT(1) DEFAULT 0 COMMENT '是否已使用',
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_phone_created (phone, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='短信验证码表';

-- 3. 使用记录（计费单元）
CREATE TABLE IF NOT EXISTS usage_records (
  id               BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id          BIGINT NOT NULL COMMENT '用户ID',
  target_year      INT NOT NULL COMMENT '目标年份',
  score            INT NOT NULL COMMENT '考生分数',
  junior_school_id VARCHAR(32) DEFAULT NULL COMMENT '就读初中ID',
  is_free          TINYINT(1) DEFAULT 0 COMMENT '是否免费次数',
  order_id         BIGINT DEFAULT NULL COMMENT '付费订单ID',
  created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_user_created (user_id, created_at),
  UNIQUE KEY uniq_order (order_id),
  CONSTRAINT fk_usage_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='使用记录（计费单元）';

-- 4. 订单
CREATE TABLE IF NOT EXISTS orders (
  id             BIGINT AUTO_INCREMENT PRIMARY KEY,
  out_trade_no   VARCHAR(64) NOT NULL COMMENT '商户订单号',
  user_id        BIGINT NOT NULL COMMENT '用户ID',
  amount         INT NOT NULL COMMENT '金额（分）',
  status         ENUM('pending','paid','closed','refunded') DEFAULT 'pending',
  channel        VARCHAR(16) DEFAULT NULL COMMENT 'wechat/alipay/manual',
  transaction_id VARCHAR(64) DEFAULT NULL COMMENT '渠道流水号',
  params         JSON DEFAULT NULL COMMENT '下单参数快照（分数/初中/年份）',
  paid_at        DATETIME DEFAULT NULL,
  expires_at     DATETIME NOT NULL COMMENT '过期时间',
  created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_out_trade_no (out_trade_no),
  INDEX idx_user (user_id),
  INDEX idx_status (status),
  CONSTRAINT fk_order_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='支付订单表';
