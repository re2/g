// 银盛支付去广告（Quantumult X）
// 版本日期: 2026-12-27 10:07:56
// 作者: w713324
// 清空 ads.ysepay.com 明文广告响应里的 data，其余广告接口在 .conf 里请求层拦截。

let body = $response.body;

try {
  const obj = JSON.parse(body);
  if (obj && typeof obj === "object") {
    obj.data = null;
    body = JSON.stringify(obj);
  }
} catch (e) {
  // 非 JSON 响应原样放行
}

$done({ body });
