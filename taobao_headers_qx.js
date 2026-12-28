/*
 * 淘宝请求头修正（圈X 版）
 * 替代 Loon 插件里的两条重写：
 *   header-replace Accept-Encoding gzip
 *   header-del available-dictionary Available-Dictionary x-zstd X-Zstd
 * 作用：让接口返回普通的 gzip 压缩，去掉淘宝新的字典压缩头，否则脚本拿到的 body 解不开、净化失效。
 */

const DROP = ["available-dictionary", "x-zstd"];

(function main() {
  const headers = Object.assign({}, ($request && $request.headers) || {});
  Object.keys(headers).forEach((k) => {
    if (DROP.indexOf(k.toLowerCase()) !== -1) delete headers[k];
  });
  headers["Accept-Encoding"] = "gzip";
  $done({ headers: headers });
})();
