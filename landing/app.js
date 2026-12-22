(function () {
  var btn = document.getElementById('copy-source-btn');
  var codeEl = document.getElementById('official-source-url');
  if (!btn || !codeEl) return;

  var defaultLabel = btn.textContent || '复制源地址';

  function fallbackCopy(text) {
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
      return ok;
    } catch (_) {
      return false;
    }
  }

  btn.addEventListener('click', function () {
    var text = (codeEl.textContent || '').trim();
    if (!text) return;

    var done = function (ok) {
      btn.textContent = ok ? '已复制源地址' : '请手动复制';
      window.setTimeout(function () {
        btn.textContent = defaultLabel;
      }, 1800);
    };

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(
        function () {
          done(true);
        },
        function () {
          done(fallbackCopy(text));
        }
      );
    } else {
      done(fallbackCopy(text));
    }
  });
})();
