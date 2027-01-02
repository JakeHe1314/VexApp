'use strict';

/**
 * 把主进程的更新快照翻译成渲染层提示文案。
 * 渲染层只读状态、只显示提示；重试 / 重启安装 / 手动下载都在托盘菜单里操作。
 */
function getNoticeModel(snapshot) {
  const runtime = (snapshot && snapshot.runtime) || {};
  const update = (snapshot && snapshot.update) || {};
  const mode = runtime.mode || update.mode || 'dev';
  const versionText = update.version ? ' v' + update.version : '';
  const state = update.state || 'idle';

  if (mode === 'portable') {
    return {
      show: true,
      tone: 'info',
      text: '便携版请手动下载新版：在托盘菜单点击「便携版请手动下载新版」',
      autoHideMs: 9000
    };
  }
  if (mode !== 'installed') {
    return { show: false, tone: 'info', text: '', autoHideMs: 0 };
  }

  if (state === 'available') {
    return { show: true, tone: 'info', text: '发现新版本' + versionText + '，正在准备下载…', autoHideMs: 0 };
  }
  if (state === 'downloading') {
    const percent = Math.max(0, Math.min(100, Math.round(Number(update.percent) || 0)));
    return {
      show: true,
      tone: 'info',
      text: '正在下载更新' + versionText + (percent > 0 ? ' ' + percent + '%' : '') + '…',
      autoHideMs: 0
    };
  }
  if (state === 'downloaded') {
    return {
      show: true,
      tone: 'ready',
      text: '新版本' + versionText + ' 已下载完成，请到托盘菜单点击「重启安装更新」',
      autoHideMs: 0
    };
  }
  if (state === 'error') {
    return {
      show: true,
      tone: 'error',
      text: '更新失败：正在自动重试，也可到托盘菜单点击「重试检查更新」或「手动下载新版」',
      autoHideMs: 20000
    };
  }
  return { show: false, tone: 'info', text: '', autoHideMs: 0 };
}

function buildUpdateNoticeScript() {
  return `(() => {
    const api = window.vexDesktop;
    if (!api || typeof api.onUpdateStatus !== 'function' || typeof api.getUpdateStatus !== 'function') return false;
    if (window.__vexUpdateNoticeInstalled) return true;
    window.__vexUpdateNoticeInstalled = true;
    const getNoticeModel = ${getNoticeModel.toString()};
    let el = document.getElementById('vex-desktop-update-notice');
    if (!el) {
      el = document.createElement('div');
      el.id = 'vex-desktop-update-notice';
      el.setAttribute('role', 'status');
      el.style.cssText = [
        'position:fixed', 'right:18px', 'bottom:18px', 'z-index:2147483000',
        'max-width:330px', 'padding:11px 14px', 'border-radius:14px',
        'border:1px solid rgba(255,176,116,.34)',
        'background:linear-gradient(135deg, rgba(26,16,10,.95), rgba(45,26,16,.95))',
        'color:#fff3e4',
        'font:500 13px/1.5 "Microsoft YaHei UI","PingFang SC","Segoe UI",system-ui,sans-serif',
        'box-shadow:0 12px 34px rgba(0,0,0,.38)',
        'pointer-events:none', 'display:none', 'white-space:normal', 'word-break:break-word'
      ].join(';');
      if (document.body) document.body.appendChild(el);
      else document.documentElement.appendChild(el);
    }
    let hideTimer = 0;
    function render(snapshot) {
      const model = getNoticeModel(snapshot);
      if (!el) return;
      if (!model || !model.show || !model.text) {
        el.style.display = 'none';
        return;
      }
      el.textContent = model.text;
      el.dataset.tone = model.tone || 'info';
      el.style.borderColor = model.tone === 'ready'
        ? 'rgba(255,176,116,.62)'
        : model.tone === 'error'
          ? 'rgba(255,120,96,.50)'
          : 'rgba(255,176,116,.34)';
      el.style.display = 'block';
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = 0;
      if (model.autoHideMs > 0) {
        hideTimer = setTimeout(function () {
          if (el) el.style.display = 'none';
          hideTimer = 0;
        }, model.autoHideMs);
      }
    }
    api.onUpdateStatus(render);
    Promise.resolve(api.getUpdateStatus()).then(render).catch(function () {});
    return true;
  })();`;
}

module.exports = { getNoticeModel, buildUpdateNoticeScript };
