(function () {
  var ua = navigator.userAgent || '';

  function setText(id, text) {
    var el = document.getElementById(id);
    if (el && typeof text === 'string') {
      el.textContent = text;
    }
  }

  function formatBytes(bytes) {
    if (typeof bytes !== 'number' || !isFinite(bytes) || bytes <= 0) {
      return '待同步';
    }
    var mb = bytes / (1024 * 1024);
    if (mb >= 1) {
      return mb.toFixed(2) + ' MB';
    }
    return Math.round(bytes / 1024) + ' KB';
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
      navigator.clipboard.writeText(text).then(
        function () {
          onDone(true);
        },
        fallback
      );
    } else {
      fallback();
    }
  }

  // 1. 微信 / QQ 内置浏览器提示
  if (/MicroMessenger|\bQQ\//i.test(ua)) {
    var tip = document.getElementById('inapp-browser-tip');
    if (tip) {
      tip.hidden = false;
    }
  }

  // 2. 按设备 UA 调整首屏主推顺序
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

  // 3. 加载站点配置 site.config.json
  function renderFooterRecords(cfg) {
    var container = document.getElementById('footer-records');
    if (!container) return;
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

    if (cfg.domain && cfg.domain.trim()) {
      appendItem(cfg.domain.trim(), '');
    }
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
      appendItem('联系反馈', cfg.contactUrl.trim());
    }
  }

  fetch('./site.config.json', { cache: 'no-cache' })
    .then(function (r) {
      return r.ok ? r.json() : null;
    })
    .then(function (cfg) {
      if (!cfg || typeof cfg !== 'object') return;
      if (cfg.siteName && cfg.siteName.trim()) {
        var names = document.querySelectorAll('[data-site-name]');
        for (var i = 0; i < names.length; i++) {
          names[i].textContent = cfg.siteName.trim();
        }
      }
      if (cfg.webAppUrl && /^https?:\/\//i.test(cfg.webAppUrl)) {
        var webLinks = document.querySelectorAll('[data-webapp-link]');
        for (var j = 0; j < webLinks.length; j++) {
          webLinks[j].href = cfg.webAppUrl;
        }
      }
      if (cfg.githubRepoUrl && /^https?:\/\//i.test(cfg.githubRepoUrl)) {
        var repoLinks = document.querySelectorAll('[data-repo-link]');
        for (var k = 0; k < repoLinks.length; k++) {
          repoLinks[k].href = cfg.githubRepoUrl;
        }
      }
      renderFooterRecords(cfg);
    })
    .catch(function () {
      // 配置文件读取失败时保留页面静态默认值
    });

  // 4. 加载动态下载信息 downloads/release.json
  function bindPlatform(prefix, tag, pkg) {
    if (!pkg || typeof pkg !== 'object') return;
    setText(prefix + '-version', tag || '');
    if (pkg.minOS) {
      setText(prefix + '-minos', pkg.minOS);
    }
    if (pkg.filename) {
      setText(prefix + '-filename', pkg.filename);
    }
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
      if (pkg.filename) {
        primaryBtn.setAttribute('download', pkg.filename);
      }
    }
    if (fallbackBtn && pkg.fallbackUrl && /^https?:\/\//i.test(pkg.fallbackUrl)) {
      fallbackBtn.href = pkg.fallbackUrl;
    }
  }

  fetch('./downloads/release.json', { cache: 'no-cache' })
    .then(function (r) {
      return r.ok ? r.json() : null;
    })
    .then(function (rel) {
      if (!rel || typeof rel !== 'object') return;
      var tag = rel.tag || (rel.version ? 'v' + rel.version : 'v0.6.2');
      setText('hero-version', tag);
      setText('preview-version-label', 'IPAFetch ' + tag);
      if (rel.releaseDate) {
        var sep = document.getElementById('hero-date-sep');
        if (sep) sep.hidden = false;
        setText('hero-date', rel.releaseDate);
      }
      if (rel.notes) {
        setText('release-summary', rel.notes);
      }
      bindPlatform('android', tag, rel.android);
      bindPlatform('ios', tag, rel.ios);
    })
    .catch(function () {
      // 读取失败时保留静态模板默认值
    });

  // 5. SHA-256 一键复制
  var copyBtns = document.querySelectorAll('[data-copy-target]');
  for (var c = 0; c < copyBtns.length; c++) {
    (function (btn) {
      var defaultLabel = btn.textContent || '复制';
      btn.addEventListener('click', function () {
        var targetId = btn.getAttribute('data-copy-target');
        var targetEl = targetId ? document.getElementById(targetId) : null;
        var val = targetEl ? (targetEl.textContent || '').trim() : '';
        if (!val) return;
        copyText(val, function (ok) {
          btn.textContent = ok ? '已复制' : '请手动复制';
          window.setTimeout(function () {
            btn.textContent = defaultLabel;
          }, 1800);
        });
      });
    })(copyBtns[c]);
  }

  // 6. 截图防裂图降级与灯箱放大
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
  if (lightboxClose) {
    lightboxClose.addEventListener('click', closeLightbox);
  }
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

      img.addEventListener('error', markMissing);
      if (img.complete && img.naturalWidth === 0) {
        markMissing();
      }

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
