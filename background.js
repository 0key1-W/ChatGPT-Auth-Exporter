'use strict';

// 后台 service worker：负责跨域取 session + 触发下载，不依赖 popup 生命周期

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'fetch_session') {
    fetchChatGPTSession()
      .then((data) => sendResponse({ success: true, data }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true; // 保持异步通道
  }

  if (message.action === 'download_auth_json') {
    const dataUrl = 'data:application/json;charset=utf-8,' + encodeURIComponent(message.jsonContent);
    chrome.downloads.download(
      { url: dataUrl, filename: 'auth.json', saveAs: false, conflictAction: 'overwrite' },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          sendResponse({ success: false, error: chrome.runtime.lastError.message });
        } else {
          sendResponse({ success: true, downloadId });
        }
      }
    );
    return true;
  }
});

async function fetchChatGPTSession() {
  const response = await fetch('https://chatgpt.com/api/auth/session', {
    method: 'GET',
    headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
  });

  if (response.status === 401 || response.status === 403) {
    throw new Error('UNAUTHORIZED');
  }
  if (!response.ok) {
    throw new Error('HTTP ' + response.status);
  }

  const data = await response.json();
  if (!data || !data.accessToken) {
    throw new Error('UNAUTHORIZED');
  }
  return data;
}
