/* PWA do Tesourinha Beauty: registra o service worker e mostra o convite "Instalar app".
 * Gerado no build (scripts/pwa/apply.mjs). Não depende do React: funciona nos três apps. */
;(function () {
  var cfg = window.__TESOURINHA_PWA__ || {}
  var scope = cfg.scope || '/'
  var name = cfg.name || 'Tesourinha'
  var KEY = 'tesourinha-pwa-dispensado:' + scope
  var WAIT_DAYS = 14

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register(scope + 'sw.js', { scope: scope }).catch(function () {})
    })
  }

  var standalone =
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true
  if (standalone) {
    document.documentElement.classList.add('pwa-standalone')
    return
  }

  function dismissedRecently() {
    try {
      var t = Number(localStorage.getItem(KEY) || 0)
      return t && Date.now() - t < WAIT_DAYS * 864e5
    } catch (e) {
      return false
    }
  }
  function remember() {
    try {
      localStorage.setItem(KEY, String(Date.now()))
    } catch (e) {}
  }

  var ua = navigator.userAgent || ''
  var isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  var isIOSSafari = isIOS && /safari/i.test(ua) && !/crios|fxios|edgios|opios/i.test(ua)

  var deferred = null
  var banner = null

  function css() {
    if (document.getElementById('pwa-install-css')) return
    var s = document.createElement('style')
    s.id = 'pwa-install-css'
    s.textContent =
      '.pwa-install{position:fixed;z-index:2147483000;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 12px);' +
      'max-width:420px;margin:0 auto;display:flex;align-items:center;gap:12px;padding:12px 12px 12px 14px;border-radius:20px;' +
      'background:rgba(11,11,12,.94);border:1px solid rgba(255,255,255,.1);color:#fff;box-shadow:0 18px 50px rgba(0,0,0,.35);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);' +
      "font:500 14px/1.35 -apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',Roboto,Arial,sans-serif;animation:pwa-in .32s cubic-bezier(.2,.8,.2,1)}" +
      '.pwa-install img{width:44px;height:44px;border-radius:12px;flex-shrink:0}' +
      '.pwa-install .t{flex:1;min-width:0}.pwa-install strong{display:block;font-size:15px;font-weight:650}' +
      '.pwa-install small{display:block;color:rgba(255,255,255,.66);font-size:12.5px;margin-top:1px}' +
      '.pwa-install button{appearance:none;border:0;cursor:pointer;font:inherit}' +
      '.pwa-install .go{min-height:40px;padding:0 16px;border-radius:999px;color:#fff;font-weight:650;white-space:nowrap;' +
      'background:linear-gradient(135deg,#FF8A3D,#FF6A13 55%,#F2540A);box-shadow:0 6px 16px rgba(255,106,19,.35)}' +
      '.pwa-install .x{width:36px;height:36px;border-radius:50%;background:rgba(255,255,255,.1);color:rgba(255,255,255,.8);font-size:18px;line-height:36px;flex-shrink:0}' +
      '.pwa-install svg{vertical-align:-3px}' +
      '@media (min-width:821px){.pwa-install{left:auto;right:24px;top:auto;bottom:24px;margin:0;width:380px}}' +
      '@keyframes pwa-in{from{transform:translateY(-12px);opacity:0}}'
    document.head.appendChild(s)
  }

  var shareIcon =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FF8A3D" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>'

  function hide() {
    if (banner) banner.remove()
    banner = null
  }

  function show(mode) {
    if (banner || dismissedRecently()) return
    css()
    banner = document.createElement('div')
    banner.className = 'pwa-install'
    banner.setAttribute('role', 'dialog')
    banner.setAttribute('aria-label', 'Instalar ' + name)
    var text =
      mode === 'ios'
        ? '<small>Toque em ' + shareIcon + ' Compartilhar e depois em “Adicionar à Tela de Início”.</small>'
        : '<small>Acesso rápido, em tela cheia, direto da sua tela inicial.</small>'
    banner.innerHTML =
      '<img src="' + scope + 'icons/icon-192.png" alt="">' +
      '<div class="t"><strong>Instale o ' + name + '</strong>' + text + '</div>' +
      (mode === 'ios' ? '' : '<button class="go" type="button">Instalar app</button>') +
      '<button class="x" type="button" aria-label="Agora não">×</button>'
    banner.querySelector('.x').addEventListener('click', function () {
      remember()
      hide()
    })
    var go = banner.querySelector('.go')
    if (go)
      go.addEventListener('click', function () {
        if (!deferred) return hide()
        deferred.prompt()
        deferred.userChoice.finally(function () {
          deferred = null
          hide()
        })
      })
    document.body.appendChild(banner)
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault()
    deferred = e
    setTimeout(function () {
      show('prompt')
    }, 2500)
  })
  window.addEventListener('appinstalled', function () {
    remember()
    hide()
  })

  if (isIOSSafari) {
    window.addEventListener('load', function () {
      setTimeout(function () {
        show('ios')
      }, 3500)
    })
  }

  // Permite abrir o convite por um botão do próprio app: window.tesourinhaInstall()
  window.tesourinhaInstall = function () {
    try {
      localStorage.removeItem(KEY)
    } catch (e) {}
    if (deferred) return show('prompt')
    if (isIOS) return show('ios')
    return false
  }
})()
