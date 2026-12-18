/**
 * 支付通道（stage0：未接入）
 *
 * 正式接入前需要：
 *   - 微信支付：商户号 + APIv3 密钥 + 商户证书 + 已备案域名
 *   - 支付宝：应用 + RSA2 密钥 + 已备案域名
 *
 * 在此之前，订单通过管理员接口手动标记已支付（POST /api/admin/orders/:no/paid），
 * 用于跑通完整计费流程与验收演示。
 */

export function paymentChannels() {
  return {
    wechat: Boolean(process.env.WECHAT_MCH_ID),
    alipay: Boolean(process.env.ALIPAY_APP_ID)
  };
}

export async function createPayment(order, channel) {
  const channels = paymentChannels();
  if (!channels[channel]) {
    throw Object.assign(
      new Error(
        `支付通道 ${channel} 尚未配置。` +
          '待商户号与备案域名就绪后接入；当前可由管理员手动确认订单。'
      ),
      { status: 503, code: 'PAYMENT_NOT_CONFIGURED' }
    );
  }
  throw Object.assign(new Error('支付通道适配器尚未实现'), { status: 501 });
}
