'use strict';

/**
 * 主窗口桌面设置面板：在主窗口工具栏注入一个「桌面设置」按钮，
 * 打开后提供「桌面灵动岛」分组（开关、自动收起、提示时长、主题、透明度、
 * 屏幕选择、全屏隐藏、预览与重置位置）。只调用 preload 白名单里的
 * window.vexDesktop 接口，不直接接触 ipcRenderer。
 */
function buildDesktopSettingsScript() {
  return `(() => {
    const api = window.vexDesktop;
    if (!api || typeof api.getIslandSettings !== 'function' || typeof api.updateIslandSettings !== 'function') return false;
    if (window.__vexDesktopSettingsInstalled) return true;
    window.__vexDesktopSettingsInstalled = true;

    const CSS = [
      '#vex-desktop-settings{position:fixed;inset:0;z-index:2147482500;display:flex;align-items:center;justify-content:center;padding:22px;background:rgba(23,17,13,.42);backdrop-filter:blur(5px);font-family:"Microsoft YaHei UI","PingFang SC","Segoe UI",system-ui,sans-serif;color:#38281c;}',
      '#vex-desktop-settings[hidden]{display:none!important;}',
      '#vex-desktop-settings *{box-sizing:border-box;}',
      '#vex-desktop-settings .vxds-panel{width:min(520px,calc(100vw - 36px));max-height:min(760px,86vh);overflow:auto;border-radius:24px;border:1px solid rgba(82,52,28,.18);background:linear-gradient(150deg,#fbf4e6 0%,#f3e6cf 60%,#ecdcbf 100%);box-shadow:0 24px 70px rgba(24,14,6,.42),inset 0 1px 0 rgba(255,255,255,.8);padding:22px 22px 18px;position:relative;}',
      '#vex-desktop-settings .vxds-panel::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:.45;background:radial-gradient(circle at 10% 15%,rgba(255,255,255,.7) 0 1px,transparent 1.4px) 0 0/15px 13px;mix-blend-mode:multiply;}',
      '#vex-desktop-settings .vxds-hd{position:relative;display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:16px;}',
      '#vex-desktop-settings .vxds-hd h2{margin:0;font-size:20px;line-height:1.2;letter-spacing:.2px;font-weight:800;color:#322216;}',
      '#vex-desktop-settings .vxds-hd p{margin:5px 0 0;font-size:12px;color:rgba(64,44,28,.62);line-height:1.45;}',
      '#vex-desktop-settings .vxds-x{width:32px;height:32px;flex:none;border-radius:50%;border:1px solid rgba(78,50,28,.16);background:rgba(255,255,255,.55);color:#4b3524;font-size:18px;line-height:1;cursor:pointer;display:grid;place-items:center;transition:background .16s,transform .14s;}',
      '#vex-desktop-settings .vxds-x:hover{background:#fff;transform:rotate(4deg);}',
      '#vex-desktop-settings .vxds-card{position:relative;border-radius:18px;border:1px solid rgba(80,52,30,.15);background:rgba(255,252,245,.66);box-shadow:inset 0 1px 0 rgba(255,255,255,.8);padding:15px 16px 14px;}',
      '#vex-desktop-settings .vxds-card-hd{display:flex;align-items:center;gap:8px;margin-bottom:12px;}',
      '#vex-desktop-settings .vxds-card-hd h3{margin:0;font-size:14.5px;font-weight:800;color:#342317;}',
      '#vex-desktop-settings .vxds-pill{margin-left:auto;font-size:10px;letter-spacing:.08em;text-transform:uppercase;font-weight:800;color:#c34a1d;background:rgba(232,97,43,.12);border:1px solid rgba(232,97,43,.22);padding:3px 8px;border-radius:999px;}',
      '#vex-desktop-settings .vxds-row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:10px 0;border-top:1px solid rgba(82,54,32,.10);}',
      '#vex-desktop-settings .vxds-row:first-of-type{border-top:0;padding-top:2px;}',
      '#vex-desktop-settings .vxds-row .vxds-lab{min-width:0;display:flex;flex-direction:column;gap:3px;}',
      '#vex-desktop-settings .vxds-row b{font-size:13px;font-weight:700;color:#3b291c;}',
      '#vex-desktop-settings .vxds-row small{font-size:11px;line-height:1.45;color:rgba(70,48,30,.6);}',
      '#vex-desktop-settings .vxds-row input[type="checkbox"]{appearance:none;-webkit-appearance:none;flex:none;width:42px;height:24px;border-radius:999px;border:1px solid rgba(78,50,28,.18);background:rgba(86,62,42,.16);position:relative;cursor:pointer;transition:background .18s,border-color .18s;}',
      '#vex-desktop-settings .vxds-row input[type="checkbox"]::after{content:"";position:absolute;left:3px;top:2px;width:18px;height:18px;border-radius:50%;background:#fffaf1;box-shadow:0 1px 4px rgba(45,25,10,.28);transition:transform .18s cubic-bezier(.2,.8,.2,1);}',
      '#vex-desktop-settings .vxds-row input[type="checkbox"]:checked{background:#e8612b;border-color:#d95522;}',
      '#vex-desktop-settings .vxds-row input[type="checkbox"]:checked::after{transform:translateX(18px);}',
      '#vex-desktop-settings .vxds-range{display:flex;align-items:center;gap:10px;flex:none;width:170px;max-width:52%;}',
      '#vex-desktop-settings .vxds-range input[type="range"]{flex:1;min-width:0;accent-color:#e8612b;cursor:pointer;}',
      '#vex-desktop-settings .vxds-range output{flex:none;width:50px;text-align:right;font-size:11.5px;font-variant-numeric:tabular-nums;font-weight:700;color:#a9431d;}',
      '#vex-desktop-settings select{flex:none;max-width:56%;height:32px;border-radius:10px;border:1px solid rgba(78,50,28,.2);background:rgba(255,252,246,.9);color:#3b291c;font:inherit;font-size:12px;padding:0 8px;outline:none;cursor:pointer;}',
      '#vex-desktop-settings select:focus{border-color:#e8612b;box-shadow:0 0 0 3px rgba(232,97,43,.14);}',
      '#vex-desktop-settings .vxds-ft{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:14px;flex-wrap:wrap;}',
      '#vex-desktop-settings .vxds-status{font-size:11.5px;color:rgba(70,48,30,.62);line-height:1.4;flex:1;min-width:140px;}',
      '#vex-desktop-settings .vxds-actions{display:flex;align-items:center;gap:8px;flex:none;}',
      '#vex-desktop-settings .vxds-btn{height:34px;padding:0 13px;border-radius:999px;border:1px solid rgba(78,50,28,.18);background:rgba(255,255,255,.68);color:#3b291c;font:inherit;font-size:12px;font-weight:700;cursor:pointer;transition:background .15s,border-color .15s,transform .14s;}',
      '#vex-desktop-settings .vxds-btn:hover{background:#fff;border-color:rgba(78,50,28,.3);}',
      '#vex-desktop-settings .vxds-btn:active{transform:scale(.96);}',
      '#vex-desktop-settings .vxds-btn.pri{background:linear-gradient(145deg,#f08a52,#dc5a27);border-color:#d24f1e;color:#fff8ee;box-shadow:0 5px 14px rgba(210,79,30,.26);}',
      '#vex-island-settings-btn.on{color:#f7f3e7;background:rgba(255,255,255,.14);}',
      '@media (max-width:620px){#vex-desktop-settings{padding:12px;}#vex-desktop-settings .vxds-panel{padding:17px 15px 14px;border-radius:20px;}#vex-desktop-settings .vxds-row{gap:10px;}#vex-desktop-settings .vxds-range{width:140px;} }'
    ].join('\\n');

    let styleEl = document.getElementById('vex-desktop-settings-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'vex-desktop-settings-style';
      styleEl.textContent = CSS;
      (document.head || document.documentElement).appendChild(styleEl);
    }

    let btn = document.getElementById('vex-island-settings-btn');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'vex-island-settings-btn';
      btn.type = 'button';
      btn.className = 'mode';
      btn.title = '桌面设置 · 桌面灵动岛';
      btn.setAttribute('aria-label', '桌面设置（桌面灵动岛）');
      btn.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true" style="width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.3;stroke-linecap:round;stroke-linejoin:round"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M12.4 3.6l-1.2 1.2M4.8 11.2l-1.2 1.2"/></svg>';
      const fctl = document.querySelector('.fctl');
      const lyricBtn = document.getElementById('dlyricbtn');
      if (fctl) {
        if (lyricBtn && lyricBtn.parentNode === fctl) fctl.insertBefore(btn, lyricBtn.nextSibling);
        else fctl.appendChild(btn);
      } else if (document.body) {
        document.body.appendChild(btn);
      }
    }

    let modal = document.getElementById('vex-desktop-settings');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'vex-desktop-settings';
      modal.hidden = true;
      modal.innerHTML =
        '<div class="vxds-panel" role="dialog" aria-modal="true" aria-label="桌面设置">' +
          '<header class="vxds-hd">' +
            '<div><h2>桌面设置</h2><p>VexApp 桌面壳 · 修改后立即生效，并自动保存到本机</p></div>' +
            '<button class="vxds-x" id="vxds-close" type="button" aria-label="关闭桌面设置">×</button>' +
          '</header>' +
          '<section class="vxds-card">' +
            '<div class="vxds-card-hd"><h3>桌面灵动岛</h3><span class="vxds-pill">Vex Island</span></div>' +
            '<label class="vxds-row"><span class="vxds-lab"><b>启用桌面灵动岛</b><small>屏幕顶部居中悬浮胶囊；关闭后可从托盘或本页重新打开</small></span><input id="vxds-enabled" type="checkbox"></label>' +
            '<label class="vxds-row"><span class="vxds-lab"><b>鼠标移出自动收起</b><small>关闭后需要点灵动岛右上角的收起按钮才会收回</small></span><input id="vxds-autocollapse" type="checkbox"></label>' +
            '<label class="vxds-row"><span class="vxds-lab"><b>临时展开时长</b><small>切歌、播放暂停、音量变化、收藏成功时短暂展开</small></span><span class="vxds-range"><input id="vxds-transient" type="range" min="1500" max="2500" step="100" value="2000" aria-label="临时展开时长"><output id="vxds-transient-out">2.0 秒</output></span></label>' +
            '<label class="vxds-row"><span class="vxds-lab"><b>主题</b><small>苹果动态岛是纯黑胶囊 + 弹簧形变和入场动画；也可选玻璃、纸片或跟随 Vex</small></span><select id="vxds-theme" aria-label="灵动岛主题"><option value="dynamic">苹果动态岛（默认）</option><option value="glass">玻璃胶囊</option><option value="paper">纸片风格</option><option value="follow">跟随 Vex 主题</option></select></label>' +
            '<label class="vxds-row"><span class="vxds-lab"><b>透明度</b><small>只调整胶囊背景，不降低文字和按钮的可读性</small></span><span class="vxds-range"><input id="vxds-opacity" type="range" min="50" max="100" step="1" value="92" aria-label="灵动岛透明度"><output id="vxds-opacity-out">92%</output></span></label>' +
            '<label class="vxds-row"><span class="vxds-lab"><b>显示屏幕</b><small>多屏时按 DIP 定位到所选屏幕顶部居中；拖动灵动岛也会自动切换</small></span><select id="vxds-screen" aria-label="灵动岛显示屏幕"></select></label>' +
            '<label class="vxds-row"><span class="vxds-lab"><b>全屏时隐藏</b><small>主窗口进入全屏或网页全屏时自动收起灵动岛</small></span><input id="vxds-fullscreen" type="checkbox"></label>' +
          '</section>' +
          '<footer class="vxds-ft">' +
            '<span class="vxds-status" id="vxds-status">设置会自动保存</span>' +
            '<span class="vxds-actions">' +
              '<button class="vxds-btn" id="vxds-reset" type="button">重置位置</button>' +
              '<button class="vxds-btn pri" id="vxds-preview" type="button">预览灵动岛</button>' +
            '</span>' +
          '</footer>' +
        '</div>';
      (document.body || document.documentElement).appendChild(modal);
    }

    const $ = (id) => document.getElementById(id);
    const el = {
      enabled: $('vxds-enabled'), autoCollapse: $('vxds-autocollapse'),
      transient: $('vxds-transient'), transientOut: $('vxds-transient-out'),
      theme: $('vxds-theme'), opacity: $('vxds-opacity'), opacityOut: $('vxds-opacity-out'),
      screen: $('vxds-screen'), fullscreen: $('vxds-fullscreen'),
      status: $('vxds-status'), preview: $('vxds-preview'), reset: $('vxds-reset'), close: $('vxds-close')
    };
    let snapshot = null;
    let transientTimer = 0;
    let opacityTimer = 0;
    let statusTimer = 0;

    function setStatus(text, sticky) {
      if (!el.status) return;
      el.status.textContent = text;
      if (statusTimer) clearTimeout(statusTimer);
      statusTimer = 0;
      if (!sticky) {
        statusTimer = setTimeout(function () {
          if (el.status) el.status.textContent = '设置会自动保存';
          statusTimer = 0;
        }, 3200);
      }
    }

    function displayLabel(d, index) {
      const name = (d && d.label) ? d.label : ('显示器 ' + (index + 1));
      const size = d && d.width && d.height ? (' · ' + d.width + '×' + d.height) : '';
      const scale = d && d.scaleFactor && Number(d.scaleFactor) !== 1 ? (' · ' + Math.round(Number(d.scaleFactor) * 100) + '%') : '';
      return name + (d && d.primary ? '（主显示器）' : '') + size + scale;
    }

    function fill(s) {
      if (!s || typeof s !== 'object') return;
      snapshot = s;
      if (el.enabled) el.enabled.checked = !!s.enabled;
      if (el.autoCollapse) el.autoCollapse.checked = !!s.autoCollapse;
      if (el.transient) {
        const ms = Math.min(2500, Math.max(1500, Number(s.transientMs) || 2000));
        if (document.activeElement !== el.transient) el.transient.value = String(ms);
        if (el.transientOut) el.transientOut.textContent = (ms / 1000).toFixed(1) + ' 秒';
      }
      if (el.theme) el.theme.value = (s.theme === 'dynamic' || s.theme === 'glass' || s.theme === 'paper' || s.theme === 'follow') ? s.theme : 'dynamic';
      if (el.opacity) {
        const pct = Math.round(Math.min(1, Math.max(0.5, Number(s.opacity) || 0.92)) * 100);
        if (document.activeElement !== el.opacity) el.opacity.value = String(pct);
        if (el.opacityOut) el.opacityOut.textContent = pct + '%';
      }
      if (el.fullscreen) el.fullscreen.checked = !!s.hideOnFullscreen;
      if (el.screen) {
        const displays = Array.isArray(s.displays) ? s.displays : [];
        const key = displays.map(function (d) { return d.id + ':' + displayLabel(d, 0); }).join('|');
        if (el.screen.dataset.options !== key) {
          const opts = displays.map(function (d, i) {
            return '<option value="' + String(d.id).replace(/"/g, '&quot;') + '">' + displayLabel(d, i).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</option>';
          }).join('');
          el.screen.innerHTML = opts || '<option value="">主显示器</option>';
          el.screen.dataset.options = key;
        }
        const current = String(s.screenId || s.targetDisplayId || '');
        if (current) el.screen.value = current;
      }
    }

    function applyPatch(patch) {
      if (!patch || typeof patch !== 'object') return;
      setStatus('正在保存…', true);
      Promise.resolve(api.updateIslandSettings(patch)).then(function (s) {
        if (s) fill(s);
        setStatus('已保存，立即生效');
      }).catch(function () {
        setStatus('保存失败，请重试');
      });
    }

    if (el.enabled) el.enabled.addEventListener('change', function () { applyPatch({ enabled: !!el.enabled.checked }); });
    if (el.autoCollapse) el.autoCollapse.addEventListener('change', function () { applyPatch({ autoCollapse: !!el.autoCollapse.checked }); });
    if (el.theme) el.theme.addEventListener('change', function () { applyPatch({ theme: el.theme.value }); });
    if (el.screen) el.screen.addEventListener('change', function () { if (el.screen.value) applyPatch({ screenId: el.screen.value }); });
    if (el.fullscreen) el.fullscreen.addEventListener('change', function () { applyPatch({ hideOnFullscreen: !!el.fullscreen.checked }); });
    if (el.transient) {
      el.transient.addEventListener('input', function () {
        if (el.transientOut) el.transientOut.textContent = (Number(el.transient.value) / 1000).toFixed(1) + ' 秒';
        if (transientTimer) clearTimeout(transientTimer);
        transientTimer = setTimeout(function () {
          transientTimer = 0;
          applyPatch({ transientMs: Number(el.transient.value) || 2000 });
        }, 140);
      });
    }
    if (el.opacity) {
      el.opacity.addEventListener('input', function () {
        if (el.opacityOut) el.opacityOut.textContent = Number(el.opacity.value) + '%';
        if (opacityTimer) clearTimeout(opacityTimer);
        opacityTimer = setTimeout(function () {
          opacityTimer = 0;
          applyPatch({ opacity: (Number(el.opacity.value) || 92) / 100 });
        }, 140);
      });
    }
    el.preview.addEventListener('click', function () {
      Promise.resolve(api.previewIsland()).then(function () {
        setStatus('已触发预览：灵动岛会播放入场动画并展开约 2.5 秒', true);
      }).catch(function () { setStatus('预览失败，请重试'); });
    });
    el.reset.addEventListener('click', function () {
      Promise.resolve(api.resetIslandPosition()).then(function (s) {
        if (s) fill(s);
        setStatus('已重置到所选屏幕顶部居中');
      }).catch(function () { setStatus('重置失败，请重试'); });
    });

    function openModal() {
      modal.hidden = false;
      btn.classList.add('on');
      setStatus('设置会自动保存');
      Promise.resolve(api.getIslandSettings()).then(fill).catch(function () {});
      setTimeout(function () { if (el.enabled) el.enabled.focus(); }, 30);
    }
    function closeModal() {
      modal.hidden = true;
      btn.classList.remove('on');
    }
    btn.addEventListener('click', function (e) { e.stopPropagation(); if (modal.hidden) openModal(); else closeModal(); });
    el.close.addEventListener('click', closeModal);
    modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });
    modal.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
      } else {
        e.stopPropagation();
      }
    }, true);
    if (typeof api.onIslandSettingsChanged === 'function') {
      api.onIslandSettingsChanged(function (s) { if (s) fill(s); });
    }
    Promise.resolve(api.getIslandSettings()).then(fill).catch(function () {});
    return true;
  })();`;
}

module.exports = { buildDesktopSettingsScript };
