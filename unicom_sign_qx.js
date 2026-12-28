/*
 * 中国联通自动签到（Quantumult X 版）
 * 由 Surge 版 unicom_sign.js 改造而来，改动点：
 *  - $httpClient + 回调  →  $task.fetch + Promise（去掉 auto-cookie / full-header-mode 等 Surge 专有参数）
 *  - resp.status         →  statusCode
 *  - $persistentStore    →  $prefs.valueForKey / $prefs.setValueForKey
 *  - $argument / 净化面板 →  脚本顶部 CONFIG 常量（改完保存脚本即可）
 * 保留功能：多账号抓取去重、onLine.htm 自动续期、每日签到、月签有礼领取、红包与积分查询
 *
 * 配套配置见 unicom_sign_qx.conf：[rewrite_local] 抓凭证，[mitm] 解密，[task_local] 定时签到
 */

const CONFIG = {
  enable: true,   // 自动签到开关（定时任务执行时是否真去签到）
  capture: true,  // 抓取登录凭证开关
};

const ACCOUNTS_KEY = "UNICOM_SIGN_ACCOUNTS_QX_V1";
const PURE_SETTINGS_KEY = "UNICOM_PURE_SETTINGS";
const SIGNIN_REFERER = "https://img.client.10010.com/SigininApp/index.html";
const SIGNIN_ORIGIN = "https://img.client.10010.com";
const DEFAULT_WEB_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 unicom{version:iphone_c@13.0300}";
const DEFAULT_APP_UA =
  "ChinaUnicom4.x/13.3 (com.chinaunicom.mobilebusiness; build:77; iOS 18.7) Alamofire/4.7.3 unicom{version:iphone_c@13.0300}";

const NOTIFY_TITLE = "中国联通签到";
const isQuanX = typeof $task !== "undefined";

/* ---------- 环境适配层 ---------- */

function storeRead(key) {
  try {
    const v = isQuanX ? $prefs.valueForKey(key) : $persistentStore.read(key);
    return v === undefined ? null : v;
  } catch (e) {
    return null;
  }
}

function storeWrite(value, key) {
  try {
    if (isQuanX) return Boolean($prefs.setValueForKey(value, key));
    return Boolean($persistentStore.write(value, key));
  } catch (e) {
    return false;
  }
}

function notify(title, subtitle, body) {
  try {
    if (isQuanX) {
      $notify(title, subtitle || "", body || "");
    } else if (typeof $notification !== "undefined") {
      $notification.post(title, subtitle || "", body || "");
    }
  } catch (e) {}
}

function done(payload) {
  try {
    $done(payload === undefined ? {} : payload);
  } catch (e) {}
}

function withTimeout(promise, seconds) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ err: "timeout", status: 0, headers: {}, body: "" });
    }, seconds * 1000);
    promise.then((v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(v);
    });
  });
}

function httpRequest(method, options) {
  const url = options.url;
  const headers = options.headers || {};
  const timeout = options.timeout || 20;
  const m = String(method || "GET").toUpperCase();
  const body = m === "GET" ? undefined : options.body === undefined ? "" : options.body;

  if (isQuanX) {
    let p;
    try {
      p = $task.fetch({ url: url, method: m, headers: headers, body: body });
    } catch (e) {
      return Promise.resolve({ err: String((e && e.message) || e), status: 0, headers: {}, body: "" });
    }
    return withTimeout(
      p.then((r) => ({
        err: null,
        status: (r && r.statusCode) || 0,
        headers: (r && r.headers) || {},
        body: (r && r.body) || "",
      })).catch((e) => ({
        err: String((e && (e.error || e.message)) || e),
        status: 0,
        headers: {},
        body: "",
      })),
      timeout
    );
  }

  // Surge / Loon / Stash 兼容（原始逻辑，留作对照）
  return withTimeout(
    new Promise((resolve) => {
      const req = { url: url, headers: headers, timeout: timeout, "auto-cookie": false, "full-header-mode": true };
      if (body !== undefined) req.body = body;
      const fn = m === "POST" ? $httpClient.post : $httpClient.get;
      fn(req, (err, resp, respBody) => {
        if (err) return resolve({ err: String(err), status: 0, headers: {}, body: "" });
        resolve({
          err: null,
          status: (resp && resp.status) || 0,
          headers: (resp && resp.headers) || {},
          body: respBody || "",
        });
      });
    }),
    timeout
  );
}

/* ---------- 工具函数 ---------- */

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

function loadConfig() {
  const cfg = { enable: CONFIG.enable !== false, capture: CONFIG.capture !== false };
  // 跟随「净化设置」面板里保存的开关（App 内保存的内容优先）
  try {
    const raw = storeRead(PURE_SETTINGS_KEY);
    if (raw) {
      const saved = safeParse(raw);
      if (isPlainObj(saved)) {
        const en = toBool(saved.EnableSign);
        const cap = toBool(saved.SignCapture);
        if (en !== null) cfg.enable = en;
        if (cap !== null) cfg.capture = cap;
      }
    }
  } catch (e) {}
  return cfg;
}

function getHeaderValuesCI(headers, name) {
  const target = name.toLowerCase();
  const values = [];
  if (Array.isArray(headers)) {
    for (let i = 0; i < headers.length; i++) {
      const item = headers[i];
      if (!isPlainObj(item)) continue;
      const k = item.field !== undefined ? item.field : item.name !== undefined ? item.name : item.key;
      if (k && String(k).toLowerCase() === target && item.value !== undefined && item.value !== null) {
        values.push(String(item.value));
      }
    }
    return values;
  }
  if (isPlainObj(headers)) {
    const keys = Object.keys(headers);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() === target) {
        const val = headers[keys[i]];
        if (Array.isArray(val)) {
          val.forEach((v) => {
            if (v !== undefined && v !== null) values.push(String(v));
          });
        } else if (val !== undefined && val !== null) {
          values.push(String(val));
        }
      }
    }
  }
  return values;
}

function getHeaderCI(headers, name, sep) {
  const vals = getHeaderValuesCI(headers, name);
  if (vals.length === 0) return "";
  return sep !== undefined ? vals.join(sep) : vals[0];
}

function parseCookieToMap(cookieStr) {
  const map = {};
  if (typeof cookieStr !== "string" || !cookieStr.trim()) return map;
  cookieStr.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx <= 0) return;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) map[k] = v;
  });
  return map;
}

function mapToCookieString(map) {
  return Object.keys(map)
    .filter((k) => k && map[k] !== undefined && map[k] !== null)
    .map((k) => `${k}=${map[k]}`)
    .join("; ");
}

function parseSetCookieHeader(setCookieVal) {
  const updates = {};
  if (!setCookieVal) return updates;
  const rawList = Array.isArray(setCookieVal) ? setCookieVal : [String(setCookieVal)];
  const list = [];
  rawList.forEach((item) => {
    String(item)
      .split(/,(?=\s*[A-Za-z0-9_.-]+=)/)
      .forEach((seg) => list.push(seg));
  });
  const skipAttrs = {
    path: 1,
    domain: 1,
    expires: 1,
    "max-age": 1,
    samesite: 1,
    httponly: 1,
    secure: 1,
    version: 1,
    comment: 1,
    priority: 1,
  };
  list.forEach((entry) => {
    const firstPart = String(entry).split(";")[0].trim();
    const idx = firstPart.indexOf("=");
    if (idx <= 0) return;
    const k = firstPart.slice(0, idx).trim();
    const v = firstPart.slice(idx + 1).trim();
    if (!k || skipAttrs[k.toLowerCase()]) return;
    updates[k] = v;
  });
  return updates;
}

function mergeCookies(baseStr, patchMapOrStr) {
  const base = parseCookieToMap(baseStr);
  const patch = typeof patchMapOrStr === "string" ? parseCookieToMap(patchMapOrStr) : patchMapOrStr || {};
  Object.keys(patch).forEach((k) => {
    if (patch[k] !== undefined && patch[k] !== null && patch[k] !== "") {
      base[k] = patch[k];
    }
  });
  return mapToCookieString(base);
}

function parseFormBody(bodyStr) {
  const params = {};
  if (typeof bodyStr !== "string" || !bodyStr) return params;
  bodyStr.split("&").forEach((pair) => {
    const idx = pair.indexOf("=");
    if (idx <= 0) return;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1);
    if (k) params[k] = v;
  });
  return params;
}

function cleanId(val) {
  const s = String(val || "").trim();
  return s && s !== "null" && s !== "undefined" ? s : "";
}

function extractIdentity(cookieStr, formParams) {
  const ck = parseCookieToMap(cookieStr);
  const mobile = cleanId(ck.c_mobile) || cleanId(ck.u_account);
  const tokenUid = cleanId(ck.TOKEN_UID);
  const deviceCode =
    cleanId(formParams && formParams.deviceCode ? decodeURIComponent(formParams.deviceCode) : "") ||
    cleanId(ck.d_deviceCode) ||
    cleanId(ck.devicedId);
  return { mobile, tokenUid, deviceCode };
}

function loadAccounts() {
  const raw = storeRead(ACCOUNTS_KEY);
  if (!raw) return [];
  const arr = safeParse(raw);
  if (!Array.isArray(arr)) return [];
  // 过滤旧版（v < 3）记录，避免冷启动拆分成两个账号的残留
  return arr.filter((x) => isPlainObj(x) && x.v === 3 && (x.cookie || x.onlineBody));
}

function saveAccounts(list) {
  return storeWrite(JSON.stringify(list), ACCOUNTS_KEY);
}

function formatBeijingTime() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 19).replace("T", " ");
}

function updateFormParam(bodyStr, key, newVal, encode) {
  if (typeof bodyStr !== "string" || !bodyStr || !key) return bodyStr;
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|&)${escapedKey}=[^&]*`);
  if (!re.test(bodyStr)) return bodyStr;
  const val = encode ? encodeURIComponent(String(newVal)) : String(newVal);
  return bodyStr.replace(re, `$1${key}=${val}`);
}

function refreshOnlineBodyReqtime(bodyStr) {
  if (typeof bodyStr !== "string" || !bodyStr) return bodyStr;
  const nowStr = formatBeijingTime();
  const shouldEncode = /reqtime=[^&]*%/.test(bodyStr);
  return updateFormParam(bodyStr, "reqtime", nowStr, shouldEncode);
}

function findMatchingAccountIndex(accounts, id) {
  // 1. 优先按手机号/登录账号精确匹配
  if (id.mobile) {
    const byMobile = accounts.findIndex((a) => a.mobile && a.mobile === id.mobile);
    if (byMobile !== -1) return byMobile;
  }
  // 2. 按 TOKEN_UID 匹配（若双方都有不同的 mobile，说明同机切换了账号，不合并）
  if (id.tokenUid) {
    const byTokenUid = accounts.findIndex((a) => {
      if (!a.tokenUid || a.tokenUid !== id.tokenUid) return false;
      if (id.mobile && a.mobile && a.mobile !== id.mobile) return false;
      return true;
    });
    if (byTokenUid !== -1) return byTokenUid;
  }
  // 3. 当某一方尚未拿到 mobile（如冷启动 onLine.htm）时，按 deviceCode 合并
  if (id.deviceCode) {
    const byDev = accounts.findIndex((a) => {
      if (!a.deviceCode || a.deviceCode !== id.deviceCode) return false;
      return !id.mobile || !a.mobile;
    });
    if (byDev !== -1) return byDev;
  }
  return -1;
}

/* ---------- 抓凭证 ---------- */

function handleCapture(cfg) {
  if (!cfg.capture) return done({});
  const url = (typeof $request !== "undefined" && $request && $request.url) || "";
  const headers = (typeof $request !== "undefined" && $request && $request.headers) || {};
  const cookie = getHeaderCI(headers, "Cookie", "; ");
  const ua = getHeaderCI(headers, "User-Agent");
  const body = (typeof $request !== "undefined" && $request && $request.body) || "";
  const isOnline = /\/mobileService\/onLine\.htm(\?|$)/.test(url);

  if (isOnline && !/token_online=/.test(body)) {
    return done({});
  }
  if (!isOnline && !cookie) {
    return done({});
  }

  const formParams = isOnline ? parseFormBody(body) : {};
  const id = extractIdentity(cookie, formParams);
  if (!id.mobile && !id.tokenUid && !id.deviceCode) return done({});

  const accounts = loadAccounts();
  let idx = findMatchingAccountIndex(accounts, id);
  let isNew = false;
  let upgradedOnline = false;

  if (idx === -1) {
    isNew = true;
    accounts.push({
      v: 3,
      uid: "",
      mobile: "",
      tokenUid: "",
      deviceCode: "",
      cookie: "",
      webUA: DEFAULT_WEB_UA,
      appUA: DEFAULT_APP_UA,
      onlineBody: "",
      updatedAt: Date.now(),
    });
    idx = accounts.length - 1;
  }

  const acc = accounts[idx];
  acc.v = 3;
  const prevHasOnline = Boolean(acc.onlineBody);
  const prevCookie = acc.cookie || "";
  if (id.mobile) acc.mobile = id.mobile;
  if (id.tokenUid) acc.tokenUid = id.tokenUid;
  if (id.deviceCode) acc.deviceCode = id.deviceCode;
  acc.uid = acc.mobile || acc.tokenUid || (acc.deviceCode ? "dev:" + acc.deviceCode : "");
  if (cookie) acc.cookie = mergeCookies(acc.cookie, cookie);
  if (isOnline) {
    acc.onlineBody = body;
    if (ua) acc.appUA = ua;
    if (!prevHasOnline) upgradedOnline = true;
  } else if (ua) {
    acc.webUA = ua;
  }
  acc.updatedAt = Date.now();

  const shouldNotify = isNew || upgradedOnline || (!isOnline && !prevCookie && Boolean(acc.cookie));

  saveAccounts(accounts);

  if (shouldNotify) {
    const label = `账号 ${idx + 1}`;
    const modeTip = acc.onlineBody ? "（已获取自动续期凭证）" : "（建议重启一次联通以补充自动续期凭证）";
    notify(NOTIFY_TITLE, `${label}凭证${isNew ? "已保存" : "已升级"}`, `共 ${accounts.length} 个账号${modeTip}`);
  }
  return done({});
}

/* ---------- 签到 ---------- */

function buildSignHeaders(acc, isPost) {
  const h = {
    Cookie: acc.cookie || "",
    "User-Agent": acc.webUA || DEFAULT_WEB_UA,
    Origin: SIGNIN_ORIGIN,
    Referer: SIGNIN_REFERER,
    Accept: "application/json, text/plain, */*",
  };
  if (isPost) {
    h["Content-Type"] = "application/x-www-form-urlencoded";
  }
  return h;
}

async function refreshSession(acc) {
  if (!acc.onlineBody) return { ok: false, skipped: true };
  const body = refreshOnlineBodyReqtime(acc.onlineBody);
  const res = await httpRequest("POST", {
    url: "https://loginxx.10010.com/mobileService/onLine.htm",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": acc.appUA || DEFAULT_APP_UA,
      Cookie: acc.cookie || "",
    },
    body: body,
  });
  if (res.err) return { ok: false, reason: res.err };

  const setCookieHeader = getHeaderValuesCI(res.headers, "Set-Cookie");
  const updates = parseSetCookieHeader(setCookieHeader);
  const json = safeParse(res.body);
  if (isPlainObj(json)) {
    if (json.ecs_token) updates.ecs_token = String(json.ecs_token);
    if (json.t3_token) updates.t3_token = String(json.t3_token);
    if (String(json.code) === "0" && json.token_online) {
      const shouldEncode = /token_online=[^&]*%/.test(acc.onlineBody);
      acc.onlineBody = updateFormParam(acc.onlineBody, "token_online", json.token_online, shouldEncode);
    }
  }
  if (Object.keys(updates).length > 0) {
    acc.cookie = mergeCookies(acc.cookie, updates);
    acc.updatedAt = Date.now();
    return { ok: true, refreshedKeys: Object.keys(updates).length };
  }
  if (isPlainObj(json) && String(json.code) !== "0") {
    return { ok: false, reason: json.dsc || json.msg || `code=${json.code}` };
  }
  return { ok: false, reason: "未返回新 Cookie" };
}

async function runAccount(acc, index) {
  const label = `账号 ${index + 1}`;
  const notes = [];

  // 1. 优先用 onLine.htm 自动续期
  const ref = await refreshSession(acc);
  if (!ref.ok && !ref.skipped) {
    console.log(`[${label}] 续期提示: ${ref.reason}`);
  }

  // 2. 查询连续签到状态
  const imei = encodeURIComponent(acc.deviceCode || "");
  const contUrl = `https://activity.10010.com/sixPalaceGridTurntableLottery/signin/getContinuous?taskId=&channel=shouye&imei=${imei}`;
  const contRes = await httpRequest("GET", { url: contUrl, headers: buildSignHeaders(acc, false) });
  if (contRes.err) {
    return `${label}：查询失败（${contRes.err}）`;
  }
  const contJson = safeParse(contRes.body);
  if (!isPlainObj(contJson) || contJson.code !== "0000" || !isPlainObj(contJson.data)) {
    const desc = (contJson && (contJson.desc || contJson.msg || contJson.code)) || `HTTP ${contRes.status}`;
    return `${label}：登录态可能失效（${desc}），请开启抓包并重进一次联通`;
  }

  let contData = contJson.data;
  const todaySigned = String(contData.todayIsSignIn || "").toLowerCase() === "y";

  // 3. 若未签到，执行每日签到
  if (!todaySigned) {
    const signRes = await httpRequest("POST", {
      url: "https://activity.10010.com/sixPalaceGridTurntableLottery/signin/daySign",
      headers: buildSignHeaders(acc, true),
      body: "channelFlag=&shareCl=&shareCode=",
    });
    const signJson = safeParse(signRes.body);
    if (!signRes.err && isPlainObj(signJson) && signJson.code === "0000") {
      const sd = signJson.data || {};
      const prizeText = [sd.prizeCount, sd.prizeName].filter(Boolean).join("") || "奖励已到账";
      notes.push(`签到成功（+${prizeText}）`);
      const contRes2 = await httpRequest("GET", { url: contUrl, headers: buildSignHeaders(acc, false) });
      const contJson2 = safeParse(contRes2.body);
      if (isPlainObj(contJson2) && contJson2.code === "0000" && isPlainObj(contJson2.data)) {
        contData = contJson2.data;
      }
    } else {
      const msg = (signJson && (signJson.desc || signJson.msg || signJson.code)) || signRes.err || `HTTP ${signRes.status}`;
      notes.push(`签到失败（${msg}）`);
    }
  } else {
    notes.push("今日已签");
  }

  // 4. 自动检查并领取「月签有礼」（连续 3 个月额外话费红包）
  const monthRes = await httpRequest("GET", {
    url: "https://activity.10010.com/sixPalaceGridTurntableLottery/floor/getMonthSign",
    headers: buildSignHeaders(acc, false),
  });
  const monthJson = safeParse(monthRes.body);
  if (
    !monthRes.err &&
    isPlainObj(monthJson) &&
    monthJson.code === "0000" &&
    isPlainObj(monthJson.data) &&
    Array.isArray(monthJson.data.taskList)
  ) {
    const pending = monthJson.data.taskList.filter(
      (t) => isPlainObj(t) && String(t.taskStatus) === "1" && t.taskId && t.id
    );
    for (let i = 0; i < pending.length; i++) {
      const item = pending[i];
      const rewardUrl =
        `https://activity.10010.com/sixPalaceGridTurntableLottery/task/getTaskReward` +
        `?taskId=${encodeURIComponent(item.taskId)}&taskType=30&id=${encodeURIComponent(item.id)}`;
      const rwRes = await httpRequest("GET", { url: rewardUrl, headers: buildSignHeaders(acc, false) });
      const rwJson = safeParse(rwRes.body);
      const innerCode = rwJson && rwJson.data && rwJson.data.code;
      if (!rwRes.err && isPlainObj(rwJson) && rwJson.code === "0000" && (!innerCode || innerCode === "0000")) {
        notes.push(`月签${item.taskName || ""}已领`);
      }
    }
  }

  // 5. 查询话费红包余额与积分
  const results = await Promise.all([
    httpRequest("POST", {
      url: "https://act.10010.com/SigninApp/convert/getTelephone",
      headers: buildSignHeaders(acc, true),
      body: "",
    }),
    httpRequest("GET", {
      url: "https://activity.10010.com/sixPalaceGridTurntableLottery/signin/getIntegral",
      headers: buildSignHeaders(acc, false),
    }),
  ]);

  const telJson = safeParse(results[0].body);
  const intJson = safeParse(results[1].body);
  const days = contData.continueCountCur || contData.continueCount || "";
  if (days) {
    notes.push(`连签 ${days} 天`);
  }
  if (isPlainObj(telJson) && telJson.status === "0000" && isPlainObj(telJson.data) && telJson.data.telephone !== undefined) {
    notes.push(`红包 ${telJson.data.telephone} 元`);
  }
  if (isPlainObj(intJson) && intJson.code === "0000" && isPlainObj(intJson.data) && intJson.data.integralTotal !== undefined) {
    notes.push(`积分 ${intJson.data.integralTotal}`);
  }

  return `${label}：${notes.join("｜")}`;
}

const CAPTURE_URL_RE =
  /^https:\/\/(loginxx\.10010\.com\/mobileService\/onLine\.htm|act\.10010\.com\/SigninApp\/convert\/getTelephone|activity\.10010\.com\/sixPalaceGridTurntableLottery\/signin\/(getIntegral|getContinuous))(\?|$)/;

(async function main() {
  const cfg = loadConfig();

  // 抓包模式：仅在命中联通目标接口时进入，避免定时任务的空 $request 误判
  if (
    typeof $request !== "undefined" &&
    $request &&
    typeof $request.url === "string" &&
    CAPTURE_URL_RE.test($request.url)
  ) {
    return handleCapture(cfg);
  }

  // 定时/手动签到模式
  if (!cfg.enable) {
    console.log("[中国联通签到] 自动签到开关已关闭，跳过本次运行");
    return done();
  }

  const accounts = loadAccounts();
  if (accounts.length === 0) {
    const tip = "尚未获取账号凭证：请确认 CONFIG.capture 为 true，打开中国联通 App 并进入一次「签到」页面";
    console.log(`[中国联通签到] ${tip}`);
    notify(NOTIFY_TITLE, "尚未获取账号凭证", "请打开中国联通 App 并进入一次「签到」页面");
    return done();
  }

  console.log(`[中国联通签到] 开始执行，共 ${accounts.length} 个账号`);
  const lines = [];
  for (let i = 0; i < accounts.length; i++) {
    try {
      const line = await runAccount(accounts[i], i);
      lines.push(line);
      console.log(line);
    } catch (e) {
      const errLine = `账号 ${i + 1}：执行异常（${e && e.message ? e.message : String(e)}）`;
      lines.push(errLine);
      console.log(errLine);
    }
  }

  // 回写续期后的新 Cookie
  saveAccounts(accounts);

  notify(NOTIFY_TITLE, "", lines.join("\n"));
  return done();
})();
