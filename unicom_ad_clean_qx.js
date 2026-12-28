/*
 * 中国联通 App 净化（Quantumult X 版）
 * 由 Surge 模块 unicom.sgmodule + unicom-ad-clean.js 转换而来，功能一致：
 *   去开屏广告 / 首页营销位 / 附近闪送 / 服务页营销位 / 「我的」页推广卡片，并注入「净化设置」开关面板
 *
 * 相对 Surge 版的改动：
 *   1) $persistentStore → $prefs（本文件顶部做了同签名适配，其余代码零改动）
 *   2) $argument 参数 → 本文件顶部 CONFIG（圈X 没有传参机制）
 *   3) 请求阶段本地响应：Surge 的 {response:{...}} → 圈X 的 {status,headers,body}
 *   4) Map Local 的 4 张底栏图标 → 内嵌 base64 data URI（圈X 没有 Map Local）
 *
 * 配套配置见 unicom_qx.conf
 */

const isQuanX = typeof $task !== "undefined";

// ===== 可改开关（改完保存脚本即可；App 内「我的 → 净化设置」保存后以此为准）=====
const CONFIG = {
  EnableAdClean: true, // 净化总开关
  EnableSign: true, // 每日自动签到（供签到脚本读取）
  SignCapture: true, // 抓取签到凭证（供签到脚本读取）
  HideNearbyTab: true, // 隐藏首页「附近 闪送」
  HideHomeTabs: true, // 隐藏首页购物频道栏
  HideHomeFeed: true, // 隐藏首页底部推荐流与兜底卡片
  HideReminder: false, // 隐藏首页全部服务提醒（false 保留真实流量余量提醒）
  HideMyDevice: true, // 隐藏「我的」页「我的设备」
  HideMyPoints: true, // 隐藏「我的」页「到期积分」
  HideMyWallet: true, // 隐藏「我的」页「我的钱包」
  HideMyGrid: true, // 隐藏「我的」页底部两排推广图标
  WithSign: true, // 面板里显示签到区块（配合 unicom_sign_qx.js）
  RewriteBottomTab: true, // 底栏第3栏改「签到」、第4栏改「通通客服」；若图标显示空白请改成 false
};

var $persistentStore =
  typeof $persistentStore !== "undefined" && $persistentStore
    ? $persistentStore
    : {
        read(key) {
          try {
            const v = $prefs.valueForKey(key);
            return v === undefined ? null : v;
          } catch (e) {
            return null;
          }
        },
        write(value, key) {
          try {
            return $prefs.setValueForKey(value, key);
          } catch (e) {
            return false;
          }
        },
      };

function buildArgumentString() {
  return [
    "WithSign=" + CONFIG.WithSign,
    "EnableAdClean=" + CONFIG.EnableAdClean,
    "EnableSign=" + CONFIG.EnableSign,
    "SignCapture=" + CONFIG.SignCapture,
    "HideNearbyTab=" + CONFIG.HideNearbyTab,
    "HideHomeTabs=" + CONFIG.HideHomeTabs,
    "HideHomeFeed=" + CONFIG.HideHomeFeed,
    "HideReminder=" + CONFIG.HideReminder,
    "HideMyDevice=" + CONFIG.HideMyDevice,
    "HideMyPoints=" + CONFIG.HideMyPoints,
    "HideMyWallet=" + CONFIG.HideMyWallet,
    "HideMyGrid=" + CONFIG.HideMyGrid,
  ].join("&");
}
/* ===== 适配层结束，以下为原脚本主体 ===== */

/*
 * 中国联通 App 净化脚本 (原 Surge 版，已适配圈X)
 * 适用版本：中国联通 iOS 13.x（基于实机抓包与前端源码精准适配）
 * 功能：
 *  - 去除开屏广告、首页「附近 闪送」/弹窗/悬浮窗/顶栏营销动图/大促轮播/专属优惠/OMO卡片/底部瀑布流与兜底卡片/热搜词
 *  - 还原底栏第 3 栏「送话费」广告图标为干净的「商城」图标
 *  - 去除服务页营销位
 *  - 净化「我的」页：保留「我的套餐/家庭/副卡/合约/云盘」与「我的订单」，彻底隐藏「装宽带」横幅、右侧「套餐升级」、「我的设备」、底部两排推广图标、「到期积分」、「我的钱包/借钱」与红点
 *  - 内置「我的 → 净化设置」可视化开关面板，实时持久化至 Surge 本地存储
 */

const STORE_KEY = "UNICOM_PURE_SETTINGS";
const SIGN_ACCOUNTS_KEY = "UNICOM_SIGN_ACCOUNTS_QX_V1";

const DEFAULT_OPTS = {
  EnableAdClean: true,
  EnableSign: true,
  SignCapture: true,
  HideNearbyTab: true,
  HideHomeTabs: true,
  HideHomeFeed: true,
  HideReminder: false,
  HideMyDevice: true,
  HideMyPoints: true,
  HideMyWallet: true,
  HideMyGrid: true,
};

const OPT_KEYS = Object.keys(DEFAULT_OPTS);

function safeParse(str) {
  try {
    return JSON.parse(str);
  } catch (e) {
    return null;
  }
}

function isPlainObj(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function toBool(v) {
  if (typeof v === "boolean") return v;
  const s = String(v).trim().toLowerCase();
  if (s === "true" || s === "1" || s === "yes") return true;
  if (s === "false" || s === "0" || s === "no") return false;
  return null;
}

function parseRawArgMap(raw) {
  const map = {};
  if (typeof raw !== "string" || !raw.trim()) return map;
  raw.split("&").forEach((pair) => {
    const idx = pair.indexOf("=");
    if (idx <= 0) return;
    const k = decodeURIComponent(pair.slice(0, idx).trim());
    const v = decodeURIComponent(pair.slice(idx + 1).trim());
    if (k) map[k] = v;
  });
  return map;
}

function parseArgs(raw) {
  const opts = Object.assign({}, DEFAULT_OPTS);
  const map = parseRawArgMap(raw);
  Object.keys(map).forEach((k) => {
    const v = toBool(map[k]);
    if (k in opts && v !== null) opts[k] = v;
  });
  return opts;
}

const RAW_ARG_STR = buildArgumentString();
const WITH_SIGN = toBool(parseRawArgMap(RAW_ARG_STR).WithSign) === true;

function readStoredSettings() {
  try {
    if (typeof $persistentStore === "undefined" || !$persistentStore || typeof $persistentStore.read !== "function") {
      return null;
    }
    const raw = $persistentStore.read(STORE_KEY);
    if (!raw) return null;
    const parsed = safeParse(raw);
    return isPlainObj(parsed) ? parsed : null;
  } catch (e) {
    return null;
  }
}

function writeStoredSettings(data) {
  try {
    if (typeof $persistentStore === "undefined" || !$persistentStore || typeof $persistentStore.write !== "function") {
      return { ok: false, err: "当前客户端不支持本地存储" };
    }
    const serialized = JSON.stringify(data);
    const written = $persistentStore.write(serialized, STORE_KEY);
    if (written === false) {
      return { ok: false, err: "存储写入返回false" };
    }
    const verify = $persistentStore.read(STORE_KEY);
    if (verify !== serialized) {
      return { ok: false, err: "回读校验失败" };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, err: "存储异常: " + (e && e.message ? e.message : String(e)) };
  }
}

function getSignAccountCount() {
  try {
    if (typeof $persistentStore === "undefined" || !$persistentStore || typeof $persistentStore.read !== "function") {
      return 0;
    }
    const raw = $persistentStore.read(SIGN_ACCOUNTS_KEY);
    if (!raw) return 0;
    const arr = safeParse(raw);
    return Array.isArray(arr) ? arr.filter((x) => isPlainObj(x) && x.v === 3 && (x.cookie || x.onlineBody)).length : 0;
  } catch (e) {
    return 0;
  }
}

function clearSignAccounts() {
  try {
    if (typeof $persistentStore === "undefined" || !$persistentStore || typeof $persistentStore.write !== "function") {
      return { ok: false, err: "当前客户端不支持本地存储" };
    }
    const written = $persistentStore.write("[]", SIGN_ACCOUNTS_KEY);
    if (written === false) {
      return { ok: false, err: "清空写入失败" };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, err: "清空异常: " + (e && e.message ? e.message : String(e)) };
  }
}

function loadEffectiveOpts() {
  const merged = parseArgs(RAW_ARG_STR);
  const saved = readStoredSettings();
  if (saved) {
    OPT_KEYS.forEach((k) => {
      const b = toBool(saved[k]);
      if (b !== null) merged[k] = b;
    });
  }
  return merged;
}

const OPTS = loadEffectiveOpts();

function jsonResp(status, payload) {
  const code = status || 200;
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-cache, no-store, must-revalidate",
  };
  const body = JSON.stringify(payload);
  // 圈X：直接返回 {status,headers,body} 作为本地响应
  if (isQuanX) return { status: "HTTP/1.1 " + code + " " + (code === 200 ? "OK" : ""), headers: headers, body: body };
  // Surge / Loon：包在 response 里
  return { response: { status: code, headers: headers, body: body } };
}

function handleSettingsRequest(url) {
  if (/\/unicompure\/clear_sign(\?|$)/.test(url)) {
    const res = clearSignAccounts();
    if (!res.ok) return $done(jsonResp(200, { ok: false, err: res.err }));
    return $done(jsonResp(200, { ok: true, count: 0 }));
  }

  if (/\/unicompure\/reset(\?|$)/.test(url)) {
    const defaults = parseArgs(RAW_ARG_STR);
    const res = writeStoredSettings(defaults);
    if (!res.ok) return $done(jsonResp(200, { ok: false, err: res.err }));
    return $done(jsonResp(200, { ok: true, opts: defaults }));
  }

  if (/\/unicompure\/save(\?|$)/.test(url)) {
    const rawBody = ($request && $request.body) || "";
    const incoming = safeParse(rawBody);
    if (!isPlainObj(incoming)) {
      return $done(jsonResp(200, { ok: false, err: "未收到有效参数" }));
    }
    const next = loadEffectiveOpts();
    OPT_KEYS.forEach((k) => {
      if (k in incoming) {
        const b = toBool(incoming[k]);
        if (b !== null) next[k] = b;
      }
    });
    const res = writeStoredSettings(next);
    if (!res.ok) return $done(jsonResp(200, { ok: false, err: res.err }));
    return $done(jsonResp(200, { ok: true, opts: next }));
  }

  return $done({});
}

function buildNoCacheHeaders(origHeaders) {
  const headers = {};
  if (isPlainObj(origHeaders)) {
    Object.keys(origHeaders).forEach((k) => {
      const lk = k.toLowerCase();
      if (
        lk === "content-length" ||
        lk === "content-encoding" ||
        lk === "etag" ||
        lk === "last-modified" ||
        lk === "cache-control"
      ) {
        return;
      }
      headers[k] = origHeaders[k];
    });
  }
  headers["Cache-Control"] = "no-cache, no-store, must-revalidate";
  return headers;
}

function injectIntoHead(html, snippet) {
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, snippet + "</head>");
  }
  return snippet + html;
}

function cleanHomeJingxuanHtml(html) {
  if (!OPTS.EnableAdClean || !OPTS.HideHomeFeed || typeof html !== "string") return null;
  const style =
    '<style id="unicom-pure-home">' +
    "#loadmon,#app{display:none!important;height:0!important;overflow:hidden!important}" +
    "html,body{margin:0!important;padding:0!important;height:0!important;min-height:0!important;max-height:0!important;overflow:hidden!important;background:transparent!important}" +
    "</style>";
  return injectIntoHead(html, style);
}

function cleanMyInfoHtml(html) {
  if (typeof html !== "string") return null;

  const baseCss =
    "#unicom-pure-entry.up-fallback{" +
    "margin:12px 12px 0;padding:14px 16px;background:#fff;border-radius:12px;" +
    "display:flex;align-items:center;justify-content:space-between;" +
    "box-shadow:0 1px 4px rgba(0,0,0,.04);cursor:pointer;-webkit-tap-highlight-color:transparent;" +
    "font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;box-sizing:border-box}" +
    "#unicom-pure-entry.up-fallback .up-l{display:flex;align-items:center;gap:10px}" +
    "#unicom-pure-entry.up-fallback .up-ic{width:24px;height:24px;display:block;flex-shrink:0}" +
    "#unicom-pure-entry.up-fallback .up-t{font-size:15px;font-weight:500;color:#222}" +
    "#unicom-pure-entry.up-fallback .up-r{font-size:16px;color:#b5b5b5;font-weight:500}" +
    "#unicom-pure-entry.up-tile{cursor:pointer;-webkit-tap-highlight-color:transparent}" +
    "#unicom-pure-mask{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.45);" +
    "display:none;align-items:flex-end;justify-content:center;" +
    "font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif}" +
    "#unicom-pure-mask.show{display:flex}" +
    "#unicom-pure-sheet{width:100%;max-height:84vh;background:#f5f5f7;border-radius:18px 18px 0 0;" +
    "display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box}" +
    "#unicom-pure-sheet .up-hd{display:flex;align-items:center;justify-content:space-between;" +
    "padding:14px 16px;background:#fff;border-bottom:1px solid #ececef;flex-shrink:0}" +
    "#unicom-pure-sheet .up-hd-t{font-size:16px;font-weight:600;color:#111}" +
    "#unicom-pure-sheet .up-hd-x{font-size:22px;line-height:1;color:#888;padding:0 4px;border:0;background:none}" +
    "#unicom-pure-sheet .up-bd{overflow-y:auto;-webkit-overflow-scrolling:touch;padding:10px 14px 8px;flex:1;min-height:0}" +
    "#unicom-pure-sheet .up-sec{font-size:12px;color:#8e8e93;padding:4px 4px 6px;font-weight:500}" +
    "#unicom-pure-sheet .up-grp{background:#fff;border-radius:12px;overflow:hidden;margin-bottom:10px}" +
    "#unicom-pure-sheet .up-row{display:flex;align-items:center;justify-content:space-between;" +
    "padding:11px 14px;border-bottom:1px solid #f2f2f5;font-size:15px;color:#222}" +
    "#unicom-pure-sheet .up-row:last-child{border-bottom:0}" +
    "#unicom-pure-sheet .up-sw{position:relative;width:46px;height:26px;flex-shrink:0}" +
    "#unicom-pure-sheet .up-sw input{opacity:0;width:0;height:0;position:absolute}" +
    "#unicom-pure-sheet .up-sl{position:absolute;inset:0;background:#d9d9de;border-radius:26px;transition:.2s}" +
    "#unicom-pure-sheet .up-sl:before{content:'';position:absolute;width:22px;height:22px;left:2px;top:2px;" +
    "background:#fff;border-radius:50%;box-shadow:0 1px 3px rgba(0,0,0,.22);transition:.2s}" +
    "#unicom-pure-sheet .up-sw input:checked+.up-sl{background:#34c759}" +
    "#unicom-pure-sheet .up-sw input:checked+.up-sl:before{transform:translateX(20px)}" +
    "#unicom-pure-sheet .up-ft{display:flex;gap:10px;padding:10px 14px 14px;background:#f5f5f7;" +
    "border-top:1px solid #e8e8ec;flex-shrink:0}" +
    "#unicom-pure-sheet .up-btn{flex:1;height:42px;border-radius:11px;border:0;font-size:15px;font-weight:600}" +
    "#unicom-pure-sheet .up-btn-save{background:#e60012;color:#fff}" +
    "#unicom-pure-sheet .up-btn-reset{background:#fff;color:#333;border:1px solid #dcdce0}" +
    "#unicom-pure-sheet .up-cnt{font-size:14px;color:#666}" +
    "#unicom-pure-sheet .up-btn-mini{padding:5px 12px;border-radius:8px;border:1px solid #f0cfd2;background:#fff5f5;color:#d93025;font-size:13px;font-weight:500}" +
    "#unicom-pure-toast{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:100000;" +
    "background:rgba(20,20,20,.88);color:#fff;padding:10px 18px;border-radius:10px;font-size:14px;" +
    "display:none;max-width:80vw;text-align:center;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif}";

  const bannerCss =
    "#myPackage .screenTypeDiv,#myPackage .new12-box>:not(.box-left){display:none!important}" +
    "#myPackage .new12-box .box-left{max-width:100%!important;width:100%!important;flex:1!important}" +
    "#myPackage .detail-box .detail-top-box{width:100%!important;margin-right:0!important}" +
    ".mypage>:not(.allbox):not(#unicom-pure-entry):not([data-up-keep]){display:none!important}";

  // 与「我的订单」线性轮廓图标同风格的深灰极简盾牌勾线图标（#222222，线宽 1.75，圆角端点）
  const iconSvgDataUri =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#222222" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M12 3.2L5.2 5.9v5.1c0 4.5 2.9 8.3 6.8 9.8 3.9-1.5 6.8-5.3 6.8-9.8V5.9L12 3.2z"/>' +
        '<path d="M9.1 12.1l2 2 3.9-4.1"/>' +
      "</svg>"
    );

  const initialOptsJson = JSON.stringify(OPTS);
  const bannerCssJson = JSON.stringify(bannerCss);
  const iconUriJson = JSON.stringify(iconSvgDataUri);
  const withSignJson = JSON.stringify(WITH_SIGN);
  const signCountJson = JSON.stringify(WITH_SIGN ? getSignAccountCount() : 0);

  const script =
    "<script>(function(){" +
    "var opts=" + initialOptsJson + ";" +
    "var BANNER_CSS=" + bannerCssJson + ";" +
    "var ICON_URI=" + iconUriJson + ";" +
    "var WITH_SIGN=" + withSignJson + ";" +
    "var signCount=" + signCountJson + ";" +
    "var GROUPS=[" +
    "{title:'',items:[['EnableAdClean','净化总开关']]}," +
    "{title:'首页',items:[" +
    "['HideNearbyTab','隐藏「附近 闪送」']," +
    "['HideHomeTabs','隐藏购物频道栏']," +
    "['HideHomeFeed','隐藏底部推荐流']," +
    "['HideReminder','隐藏全部服务提醒']" +
    "]}," +
    "{title:'我的',items:[" +
    "['HideMyDevice','隐藏「我的设备」']," +
    "['HideMyPoints','隐藏「到期积分」']," +
    "['HideMyWallet','隐藏「我的钱包」']," +
    "['HideMyGrid','隐藏底部推广图标']" +
    "]}" +
    "];" +
    "if(WITH_SIGN){" +
    "GROUPS.push({title:'自动签到',isSign:true,items:[" +
    "['EnableSign','启用自动签到']," +
    "['SignCapture','抓取签到凭证']" +
    "]});" +
    "}" +
    "function syncBannerStyle(){" +
    "var st=document.getElementById('unicom-pure-banner-css');" +
    "if(opts.EnableAdClean){" +
    "if(!st){st=document.createElement('style');st.id='unicom-pure-banner-css';st.textContent=BANNER_CSS;(document.head||document.documentElement).appendChild(st);}" +
    "}else if(st&&st.parentNode){st.parentNode.removeChild(st);}" +
    "}" +
    "function showToast(msg){" +
    "var t=document.getElementById('unicom-pure-toast');" +
    "if(!t){t=document.createElement('div');t.id='unicom-pure-toast';document.body.appendChild(t);}" +
    "t.textContent=msg;t.style.display='block';" +
    "clearTimeout(t._tm);t._tm=setTimeout(function(){t.style.display='none';},2200);" +
    "}" +
    "function ensureModal(){" +
    "var mask=document.getElementById('unicom-pure-mask');" +
    "if(mask)return mask;" +
    "mask=document.createElement('div');mask.id='unicom-pure-mask';" +
    "var sections='';" +
    "for(var g=0;g<GROUPS.length;g++){" +
    "var grp=GROUPS[g];" +
    "if(grp.title)sections+='<div class=\"up-sec\">'+grp.title+'</div>';" +
    "var rows='';" +
    "for(var i=0;i<grp.items.length;i++){" +
    "var k=grp.items[i][0],label=grp.items[i][1];" +
    "rows+='<div class=\"up-row\"><span>'+label+'</span><label class=\"up-sw\"><input type=\"checkbox\" data-k=\"'+k+'\"><span class=\"up-sl\"></span></label></div>';" +
    "}" +
    "if(grp.isSign){" +
    "rows+='<div class=\"up-row\"><span class=\"up-cnt\">已保存 <span id=\"up-sign-cnt\">'+signCount+'</span> 个账号</span><button id=\"up-clear-sign\" class=\"up-btn-mini\" type=\"button\">清空账号</button></div>';" +
    "}" +
    "sections+='<div class=\"up-grp\">'+rows+'</div>';" +
    "}" +
    "mask.innerHTML='<div id=\"unicom-pure-sheet\">'+" +
    "'<div class=\"up-hd\"><span class=\"up-hd-t\">中国联通 · 净化设置</span><button class=\"up-hd-x\" type=\"button\">×</button></div>'+" +
    "'<div class=\"up-bd\">'+sections+'</div>'+" +
    "'<div class=\"up-ft\"><button class=\"up-btn up-btn-reset\" type=\"button\">恢复默认</button><button class=\"up-btn up-btn-save\" type=\"button\">保存设置</button></div>'+" +
    "'</div>';" +
    "mask.addEventListener('click',function(ev){if(ev.target===mask)mask.classList.remove('show');});" +
    "mask.querySelector('.up-hd-x').addEventListener('click',function(){mask.classList.remove('show');});" +
    "var clrBtn=mask.querySelector('#up-clear-sign');" +
    "if(clrBtn){" +
    "clrBtn.addEventListener('click',function(){" +
    "if(signCount<=0){showToast('当前无已保存账号');return;}" +
    "if(!clrBtn._armed){" +
    "clrBtn._armed=true;clrBtn.textContent='确认清空';" +
    "clearTimeout(clrBtn._tm);clrBtn._tm=setTimeout(function(){clrBtn._armed=false;clrBtn.textContent='清空账号';},3500);" +
    "return;" +
    "}" +
    "clearTimeout(clrBtn._tm);clrBtn._armed=false;clrBtn.textContent='清空账号';" +
    "fetch('/unicompure/clear_sign',{method:'POST'})" +
    ".then(function(r){return r.json();})" +
    ".then(function(d){" +
    "if(d&&d.ok){signCount=0;var c=mask.querySelector('#up-sign-cnt');if(c)c.textContent='0';showToast('已清空全部签到账号');}" +
    "else{showToast('清空失败：'+((d&&d.err)||'未知错误'));}" +
    "}).catch(function(e){showToast('清空失败：'+(e&&e.message?e.message:'请求异常'));});" +
    "});" +
    "}" +
    "mask.querySelector('.up-btn-save').addEventListener('click',function(){" +
    "var next={};var inputs=mask.querySelectorAll('input[data-k]');" +
    "for(var i=0;i<inputs.length;i++)next[inputs[i].getAttribute('data-k')]=!!inputs[i].checked;" +
    "fetch('/unicompure/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)})" +
    ".then(function(r){return r.json();})" +
    ".then(function(d){" +
    "if(d&&d.ok){opts=d.opts||next;syncBannerStyle();sweep();mask.classList.remove('show');showToast('已保存，重启联通后全部生效');}" +
    "else{showToast('保存失败：'+((d&&d.err)||'未知错误'));}" +
    "}).catch(function(e){showToast('保存失败：'+(e&&e.message?e.message:'请求异常'));});" +
    "});" +
    "mask.querySelector('.up-btn-reset').addEventListener('click',function(){" +
    "fetch('/unicompure/reset',{method:'POST'})" +
    ".then(function(r){return r.json();})" +
    ".then(function(d){" +
    "if(d&&d.ok){opts=d.opts||opts;syncModal();syncBannerStyle();sweep();mask.classList.remove('show');showToast('已恢复默认，重启联通生效');}" +
    "else{showToast('重置失败：'+((d&&d.err)||'未知错误'));}" +
    "}).catch(function(e){showToast('重置失败：'+(e&&e.message?e.message:'请求异常'));});" +
    "});" +
    "document.body.appendChild(mask);" +
    "return mask;" +
    "}" +
    "function syncModal(){" +
    "var mask=ensureModal();var inputs=mask.querySelectorAll('input[data-k]');" +
    "for(var i=0;i<inputs.length;i++){var k=inputs[i].getAttribute('data-k');inputs[i].checked=!!opts[k];}" +
    "}" +
    "function openSettings(ev){if(ev){ev.preventDefault();ev.stopPropagation();}syncModal();ensureModal().classList.add('show');}" +
    "function findOrderTile(orderCard){" +
    "var all=orderCard.querySelectorAll('div,span,p,a');" +
    "var labelEl=null;" +
    "for(var i=0;i<all.length;i++){" +
    "var n=all[i];" +
    "if(n.children.length===0&&(n.textContent||'').replace(/\\s+/g,'')==='我的订单'){labelEl=n;break;}" +
    "}" +
    "if(!labelEl)return null;" +
    "var cur=labelEl.parentElement;" +
    "for(var depth=0;depth<4&&cur&&cur!==orderCard;depth++){" +
    "var imgs=cur.querySelectorAll('img');" +
    "if(imgs.length===1&&cur.parentElement){return cur;}" +
    "cur=cur.parentElement;" +
    "}" +
    "return null;" +
    "}" +
    "function mountBesideOrder(orderCard){" +
    "var existing=document.getElementById('unicom-pure-entry');" +
    "if(existing&&existing.classList.contains('up-tile')&&orderCard.contains(existing))return true;" +
    "var tile=findOrderTile(orderCard);" +
    "if(!tile||!tile.parentElement)return false;" +
    "if(existing&&existing.parentNode)existing.parentNode.removeChild(existing);" +
    "var clone=tile.cloneNode(true);" +
    "clone.id='unicom-pure-entry';" +
    "clone.classList.add('up-tile');" +
    "var img=clone.querySelector('img');" +
    "if(img){img.src=ICON_URI;img.removeAttribute('data-src');img.style.objectFit='contain';}" +
    "var leaves=clone.querySelectorAll('div,span,p,a');" +
    "for(var i=0;i<leaves.length;i++){" +
    "if(leaves[i].children.length===0&&(leaves[i].textContent||'').replace(/\\s+/g,'')==='我的订单'){leaves[i].textContent='净化设置';}" +
    "}" +
    "var dots=clone.querySelectorAll('[class*=\"red\"],[class*=\"dot\"],[class*=\"badge\"],[class*=\"corner\"],[class*=\"mark\"],[class*=\"tip\"]');" +
    "for(var j=0;j<dots.length;j++){if(dots[j]!==img&&dots[j].textContent!=='净化设置')dots[j].style.display='none';}" +
    "clone.addEventListener('click',openSettings,true);" +
    "var box=tile.parentElement;" +
    "box.insertBefore(clone,tile.nextSibling);" +
    "try{var cs=window.getComputedStyle(box);if(box.children.length<=2&&(cs.justifyContent==='space-between'||cs.justifyContent==='space-around')){box.style.justifyContent='flex-start';}}catch(e){}" +
    "return true;" +
    "}" +
    "function ensureFallbackEntry(root){" +
    "if(document.getElementById('unicom-pure-entry'))return;" +
    "var card=document.createElement('div');card.id='unicom-pure-entry';card.className='up-fallback';" +
    "card.innerHTML='<div class=\"up-l\"><img class=\"up-ic\" src=\"'+ICON_URI+'\" alt=\"\"><span class=\"up-t\">净化设置</span></div><span class=\"up-r\">›</span>';" +
    "card.addEventListener('click',openSettings);" +
    "root.appendChild(card);" +
    "}" +
    "function setKeep(el,keep){" +
    "if(keep){el.setAttribute('data-up-keep','1');el.style.removeProperty('display');}" +
    "else{el.removeAttribute('data-up-keep');}" +
    "}" +
    "function sweep(){" +
    "syncBannerStyle();" +
    "var root=document.querySelector('.mypage');if(!root)return;" +
    "var on=!!opts.EnableAdClean;" +
    "var kids=root.children;" +
    "var mounted=false;" +
    "for(var i=0;i<kids.length;i++){" +
    "var el=kids[i];if(!el||el.id==='myPackage'||el.id==='unicom-pure-entry'||(el.classList&&el.classList.contains('allbox')))continue;" +
    "var txt=(el.textContent||'');" +
    "if(txt.indexOf('我的订单')!==-1){" +
    "setKeep(el,true);" +
    "if(mountBesideOrder(el))mounted=true;" +
    "var nodes=el.querySelectorAll('div,span,a,p');" +
    "for(var j=0;j<nodes.length;j++){" +
    "var t=(nodes[j].textContent||'').replace(/\\s+/g,'');" +
    "if(/^(流量套餐|领话费|领会员|领福利|送会员|送话费|话费券|优惠券|特惠套餐)>?$/.test(t)&&nodes[j].children.length<=2){" +
    "if(on){nodes[j].style.setProperty('display','none','important');}else{nodes[j].style.removeProperty('display');}" +
    "}" +
    "}" +
    "continue;" +
    "}" +
    "if(!on){setKeep(el,true);continue;}" +
    "if(txt.indexOf('我的设备')!==-1||txt.indexOf('换机享补贴')!==-1){setKeep(el,!opts.HideMyDevice);continue;}" +
    "if(txt.indexOf('享数码好物')!==-1||txt.indexOf('1元1GB')!==-1||txt.indexOf('积分兑好物')!==-1||(txt.indexOf('宽带办理')!==-1&&txt.indexOf('选靓号')!==-1)){setKeep(el,!opts.HideMyGrid);continue;}" +
    "if(txt.indexOf('到期积分')!==-1||txt.indexOf('可用积分')!==-1||txt.indexOf('积分当钱花')!==-1){setKeep(el,!opts.HideMyPoints);continue;}" +
    "if(txt.indexOf('我的钱包')!==-1||txt.indexOf('话费优惠')!==-1||txt.indexOf('话费立减')!==-1){setKeep(el,!opts.HideMyWallet);continue;}" +
    "setKeep(el,false);" +
    "}" +
    "if(!mounted&&sweep._allowFallback)ensureFallbackEntry(root);" +
    "}" +
    "var obs=new MutationObserver(sweep);" +
    "function boot(){sweep();obs.observe(document.documentElement,{childList:true,subtree:true});}" +
    "if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',boot);}else{boot();}" +
    "setTimeout(sweep,300);setTimeout(function(){sweep._allowFallback=true;sweep();},900);" +
    "})();</script>";

  const initialBannerStyle = OPTS.EnableAdClean
    ? '<style id="unicom-pure-banner-css">' + bannerCss + "</style>"
    : "";
  const style = '<style id="unicom-pure-base">' + baseCss + "</style>" + initialBannerStyle;
  return injectIntoHead(html, style + script);
}

function cleanAccountListData(obj) {
  if (!isPlainObj(obj)) return false;
  let changed = false;
  if (isPlainObj(obj.adv) && isPlainObj(obj.adv.startup_adv)) {
    if (Array.isArray(obj.adv.startup_adv.advCntList) && obj.adv.startup_adv.advCntList.length > 0) {
      obj.adv.startup_adv.advCntList = [];
      changed = true;
    }
    if (obj.adv.startup_adv.qkActId) {
      obj.adv.startup_adv.qkActId = "";
      changed = true;
    }
  }
  return changed;
}

const SIGNIN_TAB_URL =
  "https://img.client.10010.com/SigininApp/index.html?cdncachetime=cdncachetime&channel=shouye&webViewNavIsHidden=webViewNavIsHidden#/";
const KEFU_MINI_URL =
  "https://edop_unicom?appid=edop_unicom_3652df63&publishType=2&path=index.html";

function cleanClientConfig(obj) {
  if (!isPlainObj(obj) || typeof obj.DTO !== "string") return false;
  const dto = safeParse(obj.DTO);
  if (!isPlainObj(dto)) return false;
  dto.tencentAdvertFlag = "0";
  dto.adMaxTime = "0";
  dto.homePopUpUrl = "";
  dto.dailyLotteryIsShow = "0";
  dto.woKouLingOpen = "0";
  dto.logupload = "0";
  dto.clientClickLogUpload = "0";
  dto.isOpenClickCount = "0";
  obj.DTO = JSON.stringify(dto);
  return true;
}

function cleanQueryIndexCfig(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  const d = obj.data;
  obj.cacheTime = "0";
  d.h5CDNCacheTime = 1;
  d.kaiPingShowFlag = "0";
  d.blackBarOpenFlag = false;
  d.blackBarUrl = "";
  d.badgeText = "";
  d.esimPadSwitchFlag = "0";
  d.esimIphoneTitle = "";
  d.esimIphoneJumpUrl = "";
  d.esimPadTitle = "";
  d.esimPadJumpUrl = "";
  d.satisfiedSwitch = "0";
  d.userGuidSwitch = "0";
  d.guidPageOpenFlag = false;
  d.signImg = "";
  d.signedImg = "";
  d.signDiffImg = "";
  d.signUrl = "";
  if (OPTS.HideNearbyTab) {
    d.indexHeadTabOpenFlag = false;
    if (isPlainObj(d.indexHeadTab)) {
      d.indexHeadTab.img = "";
      if (Array.isArray(d.indexHeadTab.tabCfgArray)) {
        d.indexHeadTab.tabCfgArray = d.indexHeadTab.tabCfgArray.filter(
          (t) => isPlainObj(t) && t.title === "首页"
        );
      }
    }
  }
  if (OPTS.HideHomeTabs) {
    d.indexSelectedTabOpenFlag = false;
    if (isPlainObj(d.indexSelectedTab)) {
      d.indexSelectedTab.tabCfgArray = [];
    }
  }
  if (OPTS.HideMyDevice) {
    d.myDeviceSwitchFlag = "0";
    d.myDeviceProgramUrls = "";
  }
  return true;
}

function cleanFuInter(obj) {
  if (!isPlainObj(obj)) return false;
  let changed = false;
  if (isPlainObj(obj["HomeFusion.backGroundQuery"])) {
    obj["HomeFusion.backGroundQuery"].result = [];
    changed = true;
  }
  if (isPlainObj(obj["HomeFusion.fuchuangAdv_A8"])) {
    obj["HomeFusion.fuchuangAdv_A8"].advCntList = [];
    changed = true;
  }
  if (CONFIG.RewriteBottomTab && isPlainObj(obj["HomeFusion.bottomLabel"])) {
    // 第 3 栏（商城）改为「签到」，第 4 栏（权益）改为「通通客服」（官方 edop_unicom_3652df63 小程序）
    obj["HomeFusion.bottomLabel"].bottomMallKey = {
      bottomStartTime: "2025-01-01 00:00:00",
      bottomEndTime: "2035-12-31 23:59:59",
      isLoad: "1",
      linkUrl: SIGNIN_TAB_URL,
      miniProgramUrl: "",
      pageType: "1",
      bottomPicInfoVo: [
        {
          arrangementType: "0",
          iconUrl: "data:image/png;base64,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",
          indexType: "0",
          title: "签到",
          typeName: "点击前",
        },
        {
          arrangementType: "0",
          iconUrl: "data:image/png;base64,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",
          indexType: "1",
          title: "签到",
          typeName: "点击后",
        },
      ],
    };
    obj["HomeFusion.bottomLabel"].bottomWealthKey = {
      bottomStartTime: "2025-01-01 00:00:00",
      bottomEndTime: "2035-12-31 23:59:59",
      isLoad: "1",
      linkUrl: KEFU_MINI_URL,
      miniProgramUrl: KEFU_MINI_URL,
      pageType: "2",
      bottomPicInfoVo: [
        {
          arrangementType: "0",
          iconUrl: "data:image/png;base64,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",
          indexType: "0",
          title: "通通客服",
          typeName: "点击前",
        },
        {
          arrangementType: "0",
          iconUrl: "data:image/png;base64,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",
          indexType: "1",
          title: "通通客服",
          typeName: "点击后",
        },
      ],
    };
    changed = true;
  }
  return changed;
}

function cleanNavHome(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.datas)) return false;
  if (Array.isArray(obj.datas.homeTopMenuItems) && obj.datas.homeTopMenuItems.length > 0) {
    // 去掉首页顶栏右上角的「通通/客服」与「签到」，保留搜索框内「扫一扫」
    const filtered = obj.datas.homeTopMenuItems.filter((item) => {
      if (!isPlainObj(item)) return false;
      const name = String(item.menuName || "").trim();
      return name !== "通通" && name !== "签到" && name !== "客服";
    });
    if (filtered.length !== obj.datas.homeTopMenuItems.length) {
      obj.datas.homeTopMenuItems = filtered;
      return true;
    }
  }
  return false;
}

function cleanNineQueryCfig(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  const d = obj.data;
  let changed = false;
  obj.cacheTime = "0";
  if (d.signImg || d.signedImg || d.signUrl || d.pageListItem) {
    d.signImg = "";
    d.signedImg = "";
    d.signUrl = "";
    d.pageListItem = null;
    changed = true;
  }
  if (isPlainObj(d.wifiVo)) {
    d.wifiVo.indexOpenFlag = false;
    d.wifiVo.indexIcon = "";
    d.wifiVo.indexLink = "";
    changed = true;
  }
  return changed;
}

function cleanHomePopUp() {
  return { status: "9999", msg: "弹窗返回空", data: null };
}

function cleanActivityPop() {
  return { code: "0201", desc: "弹窗总次数已达上限" };
}

function cleanTopAdGet(obj) {
  if (!isPlainObj(obj)) return false;
  if (Array.isArray(obj.data) && obj.data.length > 0) {
    obj.data = [];
    return true;
  }
  return false;
}

function cleanSearchScrollWord(obj) {
  if (!isPlainObj(obj)) return false;
  let changed = false;
  Object.keys(obj).forEach((k) => {
    if (Array.isArray(obj[k]) && obj[k].length > 0) {
      obj[k] = [];
      changed = true;
    }
  });
  return changed;
}

function cleanQuery517Active(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  const d = obj.data;
  d.carouselFlag = false;
  d.fallbackShowFlag = false;
  d.homeShowFlag = false;
  d.myShowFlag = false;
  d.searchShowFlag = false;
  d.central = [];
  d.top = [];
  return true;
}

function cleanExclusiveOffers(obj) {
  if (!isPlainObj(obj)) return false;
  obj.cacheTime = "0";
  obj.respCode = "9999";
  obj.respMessage = "";
  obj.data = null;
  return true;
}

function cleanQueryOMO(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  obj.cacheTime = "0";
  const d = obj.data;
  d.omoOpenFlag = "0";
  d.omoStarRateOpenFlag = false;
  d.useNewGoodsFlag = false;
  d.queryOMOHotRecommendDataFlag = false;
  d.deviceBlackShowFlag = false;
  d.listOMOInfo = [];
  return true;
}

function cleanIndexWaterfall(obj) {
  if (!isPlainObj(obj)) return false;
  obj.cacheTime = "0";
  obj.respCode = "9999";
  obj.respMessage = "";
  obj.data = null;
  return true;
}

function cleanServiceReminder(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  const d = obj.data;
  const isRealUsageNotice = d.messageType === "2" && Boolean(d.flowNum);
  if (OPTS.HideReminder || !isRealUsageNotice) {
    obj.data = null;
    return true;
  }
  return false;
}

function cleanSmartService(obj) {
  if (!isPlainObj(obj)) return false;
  if (isPlainObj(obj.data) && Object.keys(obj.data).length > 0) {
    obj.data = {};
    return true;
  }
  return false;
}

function cleanServiceMarketingBits(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  const d = obj.data;
  d.hiddenTop = true;
  d.hiddenBottom = true;
  d.topList = [];
  d.bottomList = [];
  return true;
}

function cleanMyUnicomDate(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  const d = obj.data;
  let changed = false;
  ["tagTitle", "tagLinkUrl", "tagMaterialId", "tagQkActId"].forEach((k) => {
    if (d[k]) {
      d[k] = "";
      changed = true;
    }
  });
  return changed;
}

function cleanMyNewUserInfo(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  const d = obj.data;
  let changed = false;
  if (isPlainObj(d.userInfoData) && d.userInfoData.trafficVo) {
    d.userInfoData.trafficVo = null;
    changed = true;
  }
  return changed;
}

function cleanPrecisionKeyAndActivity(obj) {
  if (!OPTS.HideMyGrid) return false;
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  if (Array.isArray(obj.data.goods) && obj.data.goods.length > 0) {
    obj.data.goods = [];
    return true;
  }
  return false;
}

function cleanMyPoints(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  const d = obj.data;
  d.goodsList = [];
  d.myPointsRedShowFlag = false;
  if (OPTS.HideMyPoints) {
    d.myPointsShowFlag = false;
  }
  return true;
}

function cleanAggregateFloorConfig(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  const d = obj.data;
  d.isCarousel = 0;
  d.aggregateFloorMore = null;
  if (isPlainObj(d.myOrder)) {
    d.myOrder.redDotSwitch = false;
    d.myOrder.cornerMarkData = {};
  }
  ["myPacks", "shoppingCart", "couponCollectionCenter", "browsingHistory"].forEach((k) => {
    if (isPlainObj(d[k])) {
      d[k].configFlag = false;
      d[k].dataFlag = false;
      d[k].redDotSwitch = false;
      d[k].cornerMarkData = {};
    }
  });
  return true;
}

function cleanMyDeviceInfo(obj) {
  if (!OPTS.HideMyDevice) return false;
  if (!isPlainObj(obj)) return false;
  obj.code = "9999";
  obj.data = null;
  return true;
}

function cleanMyColorfulRingtone(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  obj.data.showFlag = false;
  obj.data.goodsList = [];
  return true;
}

function cleanMyRecommend(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  obj.data.myRecommendShowFlag = false;
  obj.data.pageList = [];
  return true;
}

function cleanCopywritingAd(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  obj.data.pageList = [];
  return true;
}

function cleanMyWallet(obj) {
  if (!isPlainObj(obj) || !isPlainObj(obj.data)) return false;
  const d = obj.data;
  d.redDataSize = 0;
  if (OPTS.HideMyWallet) {
    d.payShowFlag = false;
  } else if (isPlainObj(d.thirdPlace) && /借钱|贷款|金融/.test(d.thirdPlace.title || "")) {
    d.thirdPlace = null;
  }
  return true;
}

(function main() {
  const url = ($request && $request.url) || "";
  if (!url) return $done({});

  // 1. 内置「净化设置」保存/重置/清空账号接口（http-request）
  if (typeof $response === "undefined" || !$response) {
    if (/^https:\/\/img\.client\.10010\.com\/unicompure\/(save|reset|clear_sign)(\?|$)/.test(url)) {
      return handleSettingsRequest(url);
    }
    return $done({});
  }

  const body = $response.body || "";
  if (!body) return $done({});

  // 2. 「我的」页面 HTML（即使关闭净化总开关也保留「净化设置」入口，确保随时能重新开启）
  if (/^https:\/\/img\.client\.10010\.com\/myinfo12\/index\.html(\?|$)/.test(url)) {
    const out = cleanMyInfoHtml(body);
    if (out) {
      return $done({ headers: buildNoCacheHeaders($response.headers), body: out });
    }
    return $done({});
  }

  // 总开关关闭时放行其余全部响应
  if (!OPTS.EnableAdClean) return $done({});

  // 3. 首页精选 HTML
  if (/^https:\/\/img\.client\.10010\.com\/homejingxuan12\/index\.html(\?|$)/.test(url)) {
    const out = cleanHomeJingxuanHtml(body);
    if (out) {
      return $done({ headers: buildNoCacheHeaders($response.headers), body: out });
    }
    return $done({});
  }

  if (/\/mobileService\/activity\/homePopUpActivityNew\.htm(\?|$)/.test(url)) {
    return $done({ body: JSON.stringify(cleanHomePopUp()) });
  }
  if (/\/activityRecharge2026\/pop\/queryPopInfo(\?|$)/.test(url)) {
    return $done({ body: JSON.stringify(cleanActivityPop()) });
  }

  const obj = safeParse(body);
  if (!obj) return $done({});

  let modified = false;
  if (/\/mobileService\/customer\/accountListData\.htm(\?|$)/.test(url)) {
    modified = cleanAccountListData(obj);
  } else if (/\/mobileService\/customer\/getclientconfig\.htm(\?|$)/.test(url)) {
    modified = cleanClientConfig(obj);
  } else if (/\/clientIndex\/api\/v1\/index\/queryIndexCfig\//.test(url)) {
    modified = cleanQueryIndexCfig(obj);
  } else if (/\/clientIndex\/homefusion\/fuInter(\?|$)/.test(url)) {
    modified = cleanFuInter(obj);
  } else if (/\/clientIndex\/v1\/api\/navHome(\?|$)/.test(url)) {
    modified = cleanNavHome(obj);
  } else if (/\/mobileserviceNine\/api\/v1\/index\/queryCfig(\?|$)/.test(url)) {
    modified = cleanNineQueryCfig(obj);
  } else if (/\/getDataFromService\?.*methodType=topAdGet/.test(url)) {
    modified = cleanTopAdGet(obj);
  } else if (/\/search_service\/search\/searchScrollWord(\?|$)/.test(url)) {
    modified = cleanSearchScrollWord(obj);
  } else if (/\/clientIndex\/v1\/api\/query517Active(\?|$)/.test(url)) {
    modified = cleanQuery517Active(obj);
  } else if (/\/clientIndex\/api\/v1\/index\/queryIndexExclusiveOffers\//.test(url)) {
    modified = cleanExclusiveOffers(obj);
  } else if (/\/clientIndex\/api\/v1\/index\/queryOMO\//.test(url)) {
    modified = cleanQueryOMO(obj);
  } else if (/\/clientIndex\/api\/v1\/index\/queryIndexWaterfall\//.test(url)) {
    modified = cleanIndexWaterfall(obj);
  } else if (/\/clientIndex\/v1\/api\/serviceReminder(\?|$)/.test(url)) {
    modified = cleanServiceReminder(obj);
  } else if (/\/mobileserviceimportant\/customer\/querySmartServicekhd\.htm(\?|$)/.test(url)) {
    modified = cleanSmartService(obj);
  } else if (/\/mobileserviceNine\/api\/v1\/homeService\/getServiceHomeMarketingBits(\?|$)/.test(url)) {
    modified = cleanServiceMarketingBits(obj);
  } else if (/\/clientMyPage\/v1\/api\/getMyUnicomDate(\?|$)/.test(url)) {
    modified = cleanMyUnicomDate(obj);
  } else if (/\/clientMyPage\/v1\/api\/newUserInfo(\?|$)/.test(url)) {
    modified = cleanMyNewUserInfo(obj);
  } else if (/\/clientMyPage\/v1\/api\/precisionKeyAndActivity(\?|$)/.test(url)) {
    modified = cleanPrecisionKeyAndActivity(obj);
  } else if (/\/clientMyPage\/v1\/api\/myPoints(\?|$)/.test(url)) {
    modified = cleanMyPoints(obj);
  } else if (/\/clientMyPage\/v1\/api\/aggregateFloorConfig(\?|$)/.test(url)) {
    modified = cleanAggregateFloorConfig(obj);
  } else if (/\/clientMyPage\/v1\/api\/getDeviceInfo(\?|$)/.test(url)) {
    modified = cleanMyDeviceInfo(obj);
  } else if (/\/clientMyPage\/v1\/api\/myColorfulRingtone(\?|$)/.test(url)) {
    modified = cleanMyColorfulRingtone(obj);
  } else if (/\/clientMyPage\/v1\/api\/myRecommend(\?|$)/.test(url)) {
    modified = cleanMyRecommend(obj);
  } else if (/\/clientMyPage\/v1\/api\/copywritingAdvertisement(\?|$)/.test(url)) {
    modified = cleanCopywritingAd(obj);
  } else if (/\/clientMyPage\/v1\/api\/myWallet(\?|$)/.test(url)) {
    modified = cleanMyWallet(obj);
  }

  if (modified) {
    return $done({ body: JSON.stringify(obj) });
  }
  return $done({});
})();
