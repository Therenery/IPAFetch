(function () {
  var ua = navigator.userAgent || '';
  var STORAGE_KEY = 'ipafetch_landing_lang';
  var latestRelease = null;
  var latestConfig = null;

  var I18N = {
    zh: {
      pageTitle: 'IPAFetch — 开源 IPA 管理与软件源聚合工具',
      inappTip: '当前为微信或 QQ 内置浏览器，请点击右上角选择「在浏览器中打开」以下载安装包。',
      navFeatures: '功能',
      navScreenshots: '界面',
      navDownloads: '下载',
      navNotes: '说明',
      navWebApp: '网页版',
      heroKicker: '开源软件 · iOS / iPadOS / Android / Web',
      heroLead: '用于管理 IPA 软件源、追踪 GitHub 开源项目，并与 iDroid 配合完成安装。<br class="desktop-break" />支持网页版、Android 与 iOS / iPadOS。',
      heroRepoLink: 'GitHub 仓库（源代码与 Releases） →',
      idroidTag: 'iDroid 整合',
      idroidDesc: '面向 iDroid 用户，Android 伴侣客户端可下载未加密的明文 .ipa 文件，并直接移交 dev.idroid.panel 发起安装；若移交失败，也会保留在手机下载目录作为备用路径。',
      btnHeroAndroid: '下载 Android 版',
      btnHeroIOS: '下载 iOS 版',
      btnHeroWeb: '打开网页版',
      metaVersionLabel: '当前版本',
      metaSuffix: ' · 免费开源 · 无需注册登录',
      mockNav1: '发现',
      mockNav2: '搜索',
      mockNav3: '软件源',
      mockNav4: '追踪',
      mockHeading: '更新列表',
      mockCard1Title: '开源项目发布',
      mockCard1Sub: '来源：GitHub Releases',
      mockCard2Title: '第三方软件源',
      mockCard2Sub: '同一应用的多版本自动归并',
      mockCard2Badge: '已合并',
      mockCard3Title: '安装包传输',
      mockCard3Sub: 'Android 端支持移交 iDroid 安装',
      mockCard3Badge: '直连',
      featuresTitle: '主要功能',
      featuresSub: '集中管理软件源、更新追踪与安装包获取。',
      f1Label: '软件源导入',
      f1Title: '兼容多种常见软件源格式',
      f1Desc: '支持导入 AltStore、SideStore、TrollApps、Feather、ESign、Scarlet 和 PlayCover 格式的软件源链接或文本。针对条目较多的大源，解析时会自动按应用标识合并历史版本。',
      f2Label: '更新追踪',
      f2Title: '追踪 GitHub 开源项目',
      f2Desc: '可手动添加需要关注的开源仓库，在列表页下拉刷新即可检查新版本，并支持 ETag 缓存请求。',
      f3Label: '本地存储',
      f3Title: '无账号体系，无后端服务',
      f3Desc: '软件源、追踪列表和偏好设置均保存在当前设备本地，不上传个人订阅记录。',
      f4Label: '网络与安装',
      f4Title: '原生请求与平台分流',
      f4Desc: 'Android 与 iOS 客户端内置原生网络请求，可绕开浏览器跨域限制拉取外部源。Android 端下载 IPA 后可移交 iDroid 面板安装，或保存至手机下载目录。',
      shotsTitle: '界面预览',
      shotsSub: '深色模式实机界面，适配手机、平板与桌面浏览器。',
      shot1Badge: '发现',
      shot1Title: '开源应用列表',
      shot1Cap: '发现页',
      shot2Badge: '搜索',
      shot2Title: '跨源聚合搜索',
      shot2Cap: '跨源搜索',
      shot3Badge: '详情',
      shot3Title: '详情与三态防呆',
      shot3Cap: '应用详情',
      shot4Badge: '软件源',
      shot4Title: '多格式源管理',
      shot4Cap: '软件源',
      splitTag: '安装分流',
      splitDesc: 'iDroid（安卓）用户：请直接安装 Android APK（支持源聚合、Mach-O 验壳并一键直传 iDroid，无需也不要在 iDroid 容器内安装 IPA 版）。iOS / iPadOS 真机用户：请下载 IPA 安装包，配合 TrollStore / SideStore / LiveContainer / Feather 使用。',
      shotPending: '截图待补充',
      dlTitle: '下载',
      androidTitle: 'Android 版',
      iosTitle: 'iOS / iPadOS 版',
      fileLabel: '文件名：',
      sizeLabel: '大小：',
      sizePending: '待同步',
      copyBtn: '复制',
      copiedBtn: '已复制',
      copyFailBtn: '请手动复制',
      btnDirectApk: '下载 APK',
      btnDirectIpa: '下载 IPA',
      btnGithubFallback: 'GitHub 备用',
      step1Title: 'Android / iDroid',
      step1Desc: '安装 APK 后，下载的 IPA 可移交 iDroid 面板安装，或保存到本地下载目录。',
      step2Title: 'iOS / iPadOS',
      step2Desc: '提供未签名通用 IPA 文件，请使用常用的侧载工具签名安装。',
      step3Title: '网页版',
      step3Desc: '通过浏览器直接访问，无需安装客户端，适合查看目录与管理追踪列表。',
      faqTitle: '说明',
      faqSub: '软件定位与使用范围。',
      q1: '是否包含破解或砸壳内容？',
      a1: '不包含。IPAFetch 仅提供工具本身，默认索引来自公开的开源项目，不内置任何第三方商业源。第三方源由用户自行导入。',
      q2: '支持哪些文件格式？',
      a2: '仅支持未加密的明文 .ipa 与 .tipa 文件。依赖系统级提权的工具在普通沙盒或 iDroid 环境中无法直接运行，界面内会给出提示。',
      q3: '数据是否会上传？',
      a3: '不会。无账号体系，无后台服务器。订阅源、追踪列表和配置项均仅保存在本机。',
      footerOpen: '开源项目',
      footerNote: '由个人借助 AI 辅助开发，初衷是解决自己日常找包与更新追踪的痛点。项目免费开源，欢迎在 GitHub 提建议或反馈问题。',
      contactLink: '联系反馈',
      defaultNotes: '修复下拉刷新状态复位问题，新增追踪列表下拉检查更新，支持按应用自动合并多版本记录。',
      toggleLabel: 'EN'
    },
    en: {
      pageTitle: 'IPAFetch — Open-source IPA tracker and source manager',
      inappTip: 'You are viewing this page in WeChat or QQ. Tap the menu icon in the top-right corner and open it in a browser to download installers.',
      navFeatures: 'Features',
      navScreenshots: 'Screenshots',
      navDownloads: 'Downloads',
      navNotes: 'Notes',
      navWebApp: 'Web App',
      heroKicker: 'Open-source software · iOS / iPadOS / Android / Web',
      heroLead: 'A cross-platform tool for managing IPA repositories, tracking GitHub releases, and installing packages with iDroid.<br class="desktop-break" />Available on Web, Android, and iOS / iPadOS.',
      heroRepoLink: 'GitHub Repository (Source & Releases) →',
      idroidTag: 'iDroid Integration',
      idroidDesc: 'For iDroid users, the Android companion app downloads unencrypted .ipa files and hands them off directly to dev.idroid.panel for installation, while also keeping a copy in the Downloads folder as a fallback.',
      btnHeroAndroid: 'Download for Android',
      btnHeroIOS: 'Download for iOS',
      btnHeroWeb: 'Open Web App',
      metaVersionLabel: 'Current version',
      metaSuffix: ' · Free & open source · No account required',
      mockNav1: 'Discover',
      mockNav2: 'Search',
      mockNav3: 'Sources',
      mockNav4: 'Tracker',
      mockHeading: 'Updates',
      mockCard1Title: 'Open-source releases',
      mockCard1Sub: 'Source: GitHub Releases',
      mockCard2Title: 'Third-party repositories',
      mockCard2Sub: 'Groups multiple versions per app',
      mockCard2Badge: 'Merged',
      mockCard3Title: 'Package handoff',
      mockCard3Sub: 'Send downloads to iDroid on Android',
      mockCard3Badge: 'Direct',
      featuresTitle: 'Features',
      featuresSub: 'Repository management, update tracking, and package downloads in one place.',
      f1Label: 'Repositories',
      f1Title: 'Supports common repository formats',
      f1Desc: 'Import repository URLs or text in AltStore, SideStore, TrollApps, Feather, ESign, Scarlet, and PlayCover formats. Large repositories with duplicate app entries are automatically grouped by bundle identifier.',
      f2Label: 'Updates',
      f2Title: 'Track GitHub open-source releases',
      f2Desc: 'Add repositories manually and pull down on the tracker page to check for new versions, with ETag caching support.',
      f3Label: 'Local storage',
      f3Title: 'No accounts or backend server',
      f3Desc: 'Repositories, tracked projects, and preferences are stored locally on your device without uploading subscriptions.',
      f4Label: 'Networking & install',
      f4Title: 'Native fetching and platform handoff',
      f4Desc: 'The Android and iOS apps include a native fetch bridge to load external repositories without browser CORS limits. On Android, downloaded IPA files can be sent to iDroid or saved locally.',
      shotsTitle: 'Screenshots',
      shotsSub: 'Dark mode mobile captures for phone, tablet, and desktop browsers.',
      shot1Badge: 'Discover',
      shot1Title: 'Open-source catalog',
      shot1Cap: 'Discover',
      shot2Badge: 'Search',
      shot2Title: 'Cross-source search',
      shot2Cap: 'Search',
      shot3Badge: 'Details',
      shot3Title: 'DRM badge & handoff',
      shot3Cap: 'App Details',
      shot4Badge: 'Sources',
      shot4Title: 'Repository manager',
      shot4Cap: 'Sources',
      splitTag: 'Which build?',
      splitDesc: 'iDroid (Android) users: install the Android APK directly (aggregates sources, runs Mach-O inspection, and hands off to iDroid; do not install the IPA inside iDroid). iOS / iPadOS device users: download the IPA for TrollStore, SideStore, LiveContainer, or Feather.',
      shotPending: 'Screenshot coming soon',
      dlTitle: 'Downloads',
      androidTitle: 'Android',
      iosTitle: 'iOS / iPadOS',
      fileLabel: 'File: ',
      sizeLabel: 'Size: ',
      sizePending: 'Pending sync',
      copyBtn: 'Copy',
      copiedBtn: 'Copied',
      copyFailBtn: 'Copy manually',
      btnDirectApk: 'Download APK',
      btnDirectIpa: 'Download IPA',
      btnGithubFallback: 'GitHub Releases',
      step1Title: 'Android / iDroid',
      step1Desc: 'Install the APK, then hand off downloaded IPA files to iDroid or save them to the Downloads folder.',
      step2Title: 'iOS / iPadOS',
      step2Desc: 'Provided as an unsigned universal IPA. Install it using your preferred sideloading tool.',
      step3Title: 'Web App',
      step3Desc: 'Run directly in a browser without installing an app to browse the catalog and manage tracked projects.',
      faqTitle: 'Notes',
      faqSub: 'Scope and behavior.',
      q1: 'Does it include cracked or decrypted apps?',
      a1: 'No. IPAFetch is a standalone open-source client. The default index only includes public open-source releases. Any third-party repositories are added manually by the user.',
      q2: 'Which package formats are supported?',
      a2: 'Only unencrypted .ipa and .tipa files are supported. Tools that require system-level privileges cannot run in standard sandboxes or iDroid, and the app displays a notice accordingly.',
      q3: 'Is any user data uploaded?',
      a3: 'No. There are no user accounts and no backend servers. Repositories, tracked projects, and settings remain on your device.',
      footerOpen: 'Open-source project',
      footerNote: 'Built as a personal project with AI assistance to solve everyday IPA tracking and source management needs. Free, open source, and open to feedback on GitHub.',
      contactLink: 'Feedback',
      defaultNotes: 'Fixed pull-to-refresh reset behavior, added pull-to-refresh checking in the tracker, and grouped multiple versions under the same app.',
      toggleLabel: '中文'
    }
  };

  function detectLang() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'zh' || saved === 'en') return saved;
    } catch (_) {}
    var navLang = (navigator.language || 'zh').toLowerCase();
    return navLang.indexOf('zh') === 0 ? 'zh' : 'en';
  }

  var currentLang = detectLang();

  function setText(id, text) {
    var el = document.getElementById(id);
    if (el && typeof text === 'string') {
      el.textContent = text;
    }
  }

  function formatBytes(bytes) {
    var dict = I18N[currentLang];
    if (typeof bytes !== 'number' || !isFinite(bytes) || bytes <= 0) {
      return dict.sizePending;
    }
    var mb = bytes / (1024 * 1024);
    if (mb >= 1) {
      return mb.toFixed(2) + ' MB';
    }
    return Math.round(bytes / 1024) + ' KB';
  }

  function bindPlatform(prefix, tag, pkg) {
    if (!pkg || typeof pkg !== 'object') return;
    setText(prefix + '-version', tag || '');
    var minOS = currentLang === 'en' ? (pkg.minOS_en || pkg.minOS) : pkg.minOS;
    if (minOS) setText(prefix + '-minos', minOS);
    if (pkg.filename) setText(prefix + '-filename', pkg.filename);
    setText(prefix + '-size', formatBytes(pkg.size));

    var shaBox = document.getElementById(prefix + '-sha-box');
    var shaEl = document.getElementById(prefix + '-sha');
    if (shaBox && shaEl) {
      if (pkg.sha256 && pkg.sha256.trim()) {
        shaEl.textContent = pkg.sha256.trim();
        shaBox.hidden = false;
      } else {
        shaBox.hidden = true;
      }
    }

    var primaryBtn = document.getElementById(prefix + '-primary-btn');
    var fallbackBtn = document.getElementById(prefix + '-fallback-btn');
    if (primaryBtn && pkg.url) {
      primaryBtn.href = pkg.url.startsWith('/') ? '.' + pkg.url : pkg.url;
      if (pkg.filename) primaryBtn.setAttribute('download', pkg.filename);
    }
    if (fallbackBtn && pkg.fallbackUrl && /^https?:\/\//i.test(pkg.fallbackUrl)) {
      fallbackBtn.href = pkg.fallbackUrl;
    }
  }

  function applyRelease() {
    var dict = I18N[currentLang];
    if (!latestRelease) {
      setText('release-summary', dict.defaultNotes);
      setText('android-size', dict.sizePending);
      setText('ios-size', dict.sizePending);
      return;
    }
    var rel = latestRelease;
    var tag = rel.tag || (rel.version ? 'v' + rel.version : 'v0.6.2');
    setText('hero-version', tag);
    setText('preview-version-label', 'IPAFetch ' + tag);
    if (rel.releaseDate) {
      var sep = document.getElementById('hero-date-sep');
      if (sep) sep.hidden = false;
      setText('hero-date', rel.releaseDate);
    }
    var notes = currentLang === 'en' ? (rel.notes_en || dict.defaultNotes) : (rel.notes || dict.defaultNotes);
    setText('release-summary', notes);
    bindPlatform('android', tag, rel.android);
    bindPlatform('ios', tag, rel.ios);
  }

  function renderFooterRecords(cfg) {
    var container = document.getElementById('footer-records');
    if (!container || !cfg) return;
    container.innerHTML = '';

    var appendItem = function (label, url) {
      var trimmed = (label || '').trim();
      if (!trimmed) return;
      if (url && /^https?:\/\//i.test(url)) {
        var a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = trimmed;
        container.appendChild(a);
      } else {
        var span = document.createElement('span');
        span.textContent = trimmed;
        container.appendChild(span);
      }
    };

    if (cfg.domain && cfg.domain.trim()) appendItem(cfg.domain.trim(), '');
    if (cfg.icpNumber && cfg.icpNumber.trim()) {
      appendItem(cfg.icpNumber.trim(), cfg.icpUrl || 'https://beian.miit.gov.cn/');
    }
    if (cfg.policeNumber && cfg.policeNumber.trim()) {
      appendItem(cfg.policeNumber.trim(), cfg.policeUrl || 'https://beian.mps.gov.cn/');
    }
    if (cfg.contactEmail && cfg.contactEmail.trim()) {
      var mail = document.createElement('a');
      mail.href = 'mailto:' + cfg.contactEmail.trim();
      mail.textContent = cfg.contactEmail.trim();
      container.appendChild(mail);
    }
    if (cfg.contactUrl && /^https?:\/\//i.test(cfg.contactUrl.trim())) {
      appendItem(I18N[currentLang].contactLink, cfg.contactUrl.trim());
    }
  }

  function applyLanguage(lang) {
    currentLang = lang === 'en' ? 'en' : 'zh';
    var dict = I18N[currentLang];
    document.documentElement.lang = currentLang === 'en' ? 'en' : 'zh-CN';
    document.title = dict.pageTitle;

    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('data-i18n');
      if (!key || !Object.prototype.hasOwnProperty.call(dict, key)) continue;
      if (key === 'heroLead') {
        nodes[i].innerHTML = dict[key];
      } else {
        nodes[i].textContent = dict[key];
      }
    }

    var toggle = document.getElementById('lang-toggle');
    if (toggle) toggle.textContent = dict.toggleLabel;

    applyRelease();
    if (latestConfig) renderFooterRecords(latestConfig);
  }

  var toggleBtn = document.getElementById('lang-toggle');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', function () {
      var next = currentLang === 'zh' ? 'en' : 'zh';
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch (_) {}
      applyLanguage(next);
    });
  }

  function copyText(text, onDone) {
    var fallback = function () {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        onDone(ok);
      } catch (_) {
        onDone(false);
      }
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(function () { onDone(true); }, fallback);
    } else {
      fallback();
    }
  }

  if (/MicroMessenger|\bQQ\//i.test(ua)) {
    var tip = document.getElementById('inapp-browser-tip');
    if (tip) tip.hidden = false;
  }

  var isAndroid = /Android/i.test(ua);
  var isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var heroActions = document.getElementById('hero-actions');
  if (heroActions) {
    var btnWeb = heroActions.querySelector('[data-hero-action="web"]');
    var btnAndroid = heroActions.querySelector('[data-hero-action="android"]');
    var btnIOS = heroActions.querySelector('[data-hero-action="ios"]');
    var cardAndroid = document.getElementById('card-android');
    var cardIOS = document.getElementById('card-ios');
    var setPrimary = function (btn, primary) {
      if (!btn) return;
      btn.classList.toggle('btn-primary', primary);
      btn.classList.toggle('btn-secondary', !primary);
    };
    if (isAndroid && btnAndroid) {
      heroActions.insertBefore(btnAndroid, heroActions.firstChild);
      setPrimary(btnAndroid, true);
      setPrimary(btnWeb, false);
      setPrimary(btnIOS, false);
      if (cardAndroid) cardAndroid.classList.add('is-recommended');
    } else if (isIOS && btnWeb && btnIOS) {
      heroActions.insertBefore(btnWeb, heroActions.firstChild);
      heroActions.insertBefore(btnIOS, btnWeb.nextSibling);
      setPrimary(btnWeb, true);
      setPrimary(btnIOS, true);
      setPrimary(btnAndroid, false);
      if (cardIOS) cardIOS.classList.add('is-recommended');
    }
  }

  applyLanguage(currentLang);

  function initAnalytics(analytics) {
    if (!analytics || typeof analytics !== 'object') return;
    var cfToken = typeof analytics.cloudflareToken === 'string' ? analytics.cloudflareToken.trim() : '';
    if (cfToken && /^[a-zA-Z0-9_-]{8,128}$/.test(cfToken)) {
      var cfScript = document.createElement('script');
      cfScript.defer = true;
      cfScript.src = 'https://static.cloudflareinsights.com/beacon.min.js';
      cfScript.setAttribute('data-cf-beacon', JSON.stringify({ token: cfToken }));
      cfScript.setAttribute('data-analytics-provider', 'cloudflare');
      document.head.appendChild(cfScript);
    }

    var umamiUrl = typeof analytics.umamiScriptUrl === 'string' ? analytics.umamiScriptUrl.trim() : '';
    var umamiId = typeof analytics.umamiWebsiteId === 'string' ? analytics.umamiWebsiteId.trim() : '';
    if (umamiUrl && umamiId && /^https:\/\/[^\s]+$/i.test(umamiUrl) && /^[a-zA-Z0-9_-]{6,128}$/.test(umamiId)) {
      var umamiScript = document.createElement('script');
      umamiScript.defer = true;
      umamiScript.src = umamiUrl;
      umamiScript.setAttribute('data-website-id', umamiId);
      umamiScript.setAttribute('data-analytics-provider', 'umami');
      document.head.appendChild(umamiScript);
    }
  }

  fetch('./site.config.json', { cache: 'no-cache' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (cfg) {
      if (!cfg || typeof cfg !== 'object') return;
      latestConfig = cfg;
      if (cfg.siteName && cfg.siteName.trim()) {
        var names = document.querySelectorAll('[data-site-name]');
        for (var i = 0; i < names.length; i++) names[i].textContent = cfg.siteName.trim();
      }
      if (cfg.webAppUrl && /^https?:\/\//i.test(cfg.webAppUrl)) {
        var webLinks = document.querySelectorAll('[data-webapp-link]');
        for (var j = 0; j < webLinks.length; j++) webLinks[j].href = cfg.webAppUrl;
      }
      if (cfg.githubRepoUrl && /^https?:\/\//i.test(cfg.githubRepoUrl)) {
        var repoLinks = document.querySelectorAll('[data-repo-link]');
        for (var k = 0; k < repoLinks.length; k++) repoLinks[k].href = cfg.githubRepoUrl;
      }
      renderFooterRecords(cfg);
      initAnalytics(cfg.analytics);
    })
    .catch(function () {});

  fetch('./downloads/release.json', { cache: 'no-cache' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (rel) {
      if (!rel || typeof rel !== 'object') return;
      latestRelease = rel;
      applyRelease();
    })
    .catch(function () {});

  var copyBtns = document.querySelectorAll('[data-copy-target]');
  for (var c = 0; c < copyBtns.length; c++) {
    (function (btn) {
      btn.addEventListener('click', function () {
        var targetId = btn.getAttribute('data-copy-target');
        var targetEl = targetId ? document.getElementById(targetId) : null;
        var val = targetEl ? (targetEl.textContent || '').trim() : '';
        if (!val) return;
        var dict = I18N[currentLang];
        copyText(val, function (ok) {
          btn.textContent = ok ? dict.copiedBtn : dict.copyFailBtn;
          window.setTimeout(function () {
            btn.textContent = I18N[currentLang].copyBtn;
          }, 1800);
        });
      });
    })(copyBtns[c]);
  }

  var lightbox = document.getElementById('lightbox');
  var lightboxImg = document.getElementById('lightbox-img');
  var lightboxCaption = document.getElementById('lightbox-caption');
  var lightboxClose = document.getElementById('lightbox-close');

  function closeLightbox() {
    if (!lightbox) return;
    lightbox.hidden = true;
    if (lightboxImg) lightboxImg.removeAttribute('src');
  }
  if (lightbox) {
    lightbox.addEventListener('click', function (ev) {
      if (ev.target === lightbox) closeLightbox();
    });
  }
  if (lightboxClose) lightboxClose.addEventListener('click', closeLightbox);
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') closeLightbox();
  });

  var shotCards = document.querySelectorAll('[data-shot-card]');
  for (var s = 0; s < shotCards.length; s++) {
    (function (card) {
      var trigger = card.querySelector('[data-shot-trigger]');
      var img = card.querySelector('[data-shot-img]');
      var placeholder = card.querySelector('[data-shot-placeholder]');
      var caption = card.querySelector('figcaption');
      if (!trigger || !img || !placeholder) return;

      var markMissing = function () {
        img.hidden = true;
        placeholder.hidden = false;
        trigger.classList.add('is-placeholder');
        trigger.disabled = true;
      };
      var markLoaded = function () {
        img.hidden = false;
        placeholder.hidden = true;
        trigger.classList.remove('is-placeholder');
        trigger.disabled = false;
      };
      markLoaded();
      img.addEventListener('load', function () {
        if (img.naturalWidth > 0) markLoaded();
      });
      img.addEventListener('error', markMissing);
      if (img.complete && img.naturalWidth === 0) markMissing();

      trigger.addEventListener('click', function () {
        if (img.hidden || !img.complete || img.naturalWidth === 0) return;
        if (lightbox && lightboxImg && lightboxCaption) {
          lightboxImg.src = img.currentSrc || img.src;
          lightboxImg.alt = img.alt || '';
          lightboxCaption.textContent = caption ? caption.textContent || '' : '';
          lightbox.hidden = false;
        }
      });
    })(shotCards[s]);
  }
})();
