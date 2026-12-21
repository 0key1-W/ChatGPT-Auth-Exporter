'use strict';

const CHATGPT_ORIGIN = 'https://chatgpt.com';

const $ = (id) => document.getElementById(id);
const els = {
  status: $('status'),
  account: $('account'),
  avatar: $('avatar'),
  email: $('email'),
  plan: $('plan'),
  countdown: $('countdown'),
  exportBtn: $('exportBtn'),
  loginBtn: $('loginBtn'),
  refreshBtn: $('refreshBtn'),
  toast: $('toast'),
};

let globalSession = null;
let countdownTimer = null;

/* ---------- utils ---------- */

function base64UrlEncode(obj) {
  const str = JSON.stringify(obj);
  const base64 = btoa(unescape(encodeURIComponent(str)));
  return base64.replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function decodeJwtPayload(token) {
  try {
    const seg = token.split('.')[1];
    if (!seg) return null;
    let b64 = seg.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) {
    return null;
  }
}

/* ---------- 构造 Codex auth.json（对齐已验证的实现） ---------- */

function generateCodexAuthJson(session) {
  const payload = decodeJwtPayload(session.accessToken) || {};
  const auth = payload['https://api.openai.com/auth'] || {};
  const profile = payload['https://api.openai.com/profile'] || {};

  // account_id / plan 优先用 session 顶层字段，回落 JWT claims
  const account = session.account || {};
  const accountId = account.id || account.account_id || auth.chatgpt_account_id || '';
  const planType = account.planType || account.plan_type || auth.chatgpt_plan_type || 'free';
  const userId = (session.user && session.user.id) || auth.chatgpt_user_id || auth.user_id || '';
  const email = (session.user && session.user.email) || profile.email || '';

  const iat = Math.floor(Date.now() / 1000);
  const exp = session.expires
    ? Math.floor(new Date(session.expires).getTime() / 1000)
    : iat + 30 * 24 * 3600;

  // Codex 不校验 id_token 签名，只读取 payload 里的账号信息
  const jwtHeader = { alg: 'none', typ: 'JWT', cpa_synthetic: true };
  const jwtPayload = {
    iat,
    exp,
    'https://api.openai.com/auth': {
      chatgpt_account_id: accountId,
      chatgpt_plan_type: planType,
      chatgpt_user_id: userId,
      user_id: userId,
    },
    email,
  };
  const syntheticIdToken = `${base64UrlEncode(jwtHeader)}.${base64UrlEncode(jwtPayload)}.synthetic`;

  // 关键：refresh_token 必须是非空字符串，否则 Codex 启动即报 empty string 拒绝登录
  const refreshToken = session.sessionToken || 'placeholder';

  return JSON.stringify(
    {
      auth_mode: 'chatgpt',
      OPENAI_API_KEY: null,
      tokens: {
        id_token: syntheticIdToken,
        access_token: session.accessToken,
        refresh_token: refreshToken,
        account_id: accountId,
      },
      last_refresh: new Date().toISOString(),
    },
    null,
    2
  );
}

/* ---------- 与后台通信 ---------- */

function sendMessage(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (response) => {
      resolve({ response, error: chrome.runtime.lastError && chrome.runtime.lastError.message });
    });
  });
}

/* ---------- ui ---------- */

function planLabel(p) {
  const map = {
    free: 'Free', plus: 'Plus', pro: 'Pro', team: 'Team',
    business: 'Business', enterprise: 'Enterprise',
  };
  const key = String(p || '').toLowerCase();
  return map[key] || p || 'Unknown';
}

function formatDuration(ms) {
  if (ms <= 0) return '已过期';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}天 ${h}小时`;
  if (h > 0) return `${h}小时 ${m}分`;
  if (m > 0) return `${m}分 ${sec}秒`;
  return `${sec}秒`;
}

function startCountdown(expMs) {
  if (countdownTimer) clearInterval(countdownTimer);
  const tick = () => {
    const left = expMs - Date.now();
    els.countdown.textContent = formatDuration(left);
    if (left <= 0) {
      els.countdown.classList.add('expired');
      clearInterval(countdownTimer);
    }
  };
  tick();
  countdownTimer = setInterval(tick, 1000);
}

function showStatus(type, title, desc, showLogin) {
  els.status.classList.remove('hidden');
  els.status.dataset.type = type;
  els.status.querySelector('.status-title').textContent = title;
  els.status.querySelector('.status-desc').textContent = desc;
  els.loginBtn.classList.toggle('hidden', !showLogin);
  els.account.classList.add('hidden');
  els.exportBtn.classList.add('hidden');
}

function showAccount(session) {
  const user = session.user || {};
  const payload = decodeJwtPayload(session.accessToken) || {};
  const auth = payload['https://api.openai.com/auth'] || {};
  const account = session.account || {};
  const plan = account.planType || account.plan_type || auth.chatgpt_plan_type || 'free';
  const expMs = session.expires
    ? new Date(session.expires).getTime()
    : (payload.exp || 0) * 1000;

  els.status.classList.add('hidden');
  els.account.classList.remove('hidden');
  els.exportBtn.classList.remove('hidden');

  if (user.image) {
    els.avatar.src = user.image;
    els.avatar.style.display = '';
  } else {
    els.avatar.style.display = 'none';
  }
  els.email.textContent = user.email || user.name || '已登录账号';
  els.plan.textContent = planLabel(plan);
  els.plan.className = 'plan plan-' + String(plan).toLowerCase();
  els.countdown.classList.remove('expired');
  startCountdown(expMs);
}

function toast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => els.toast.classList.remove('show'), 2600);
}

async function init() {
  showStatus('loading', '正在读取会话…', '请保持浏览器已登录 chatgpt.com', false);
  const { response, error } = await sendMessage({ action: 'fetch_session' });
  if (error) {
    showStatus('error', '后台通信失败', error, true);
    return;
  }
  if (response && response.success) {
    globalSession = response.data;
    showAccount(response.data);
  } else {
    const reason =
      response && response.error === 'UNAUTHORIZED'
        ? '当前处于未登录状态，请先登录 chatgpt.com'
        : '请确认已登录、网络可访问 chatgpt.com（必要时开启代理）';
    showStatus('warn', '读取会话失败', reason, true);
  }
}

async function exportAuth() {
  if (!globalSession) return;
  const jsonContent = generateCodexAuthJson(globalSession);
  const { response, error } = await sendMessage({ action: 'download_auth_json', jsonContent });
  if (error || !response || !response.success) {
    toast('导出失败，请重试');
  } else {
    toast('auth.json 已开始下载');
  }
}

els.exportBtn.addEventListener('click', exportAuth);
els.refreshBtn.addEventListener('click', init);
els.loginBtn.addEventListener('click', () => chrome.tabs.create({ url: CHATGPT_ORIGIN }));

init();
