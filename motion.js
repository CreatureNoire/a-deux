/* Opening animation and presentation-only controls. Data changes live in app.js. */
(() => {
  const request = new URLSearchParams(location.search).get('saisie');
  let pendingShortcut = ['facture', 'budget'].includes(request) ? request : '';

  let installPrompt;
  let installBusy = false;
  let installConfirmed = false;
  const isAndroid = /Android/i.test(navigator.userAgent);
  const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const appDisplayMode = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)');
  const installedApp = () => installConfirmed || appDisplayMode.matches || Boolean(navigator.standalone);
  function updateInstallButtons() {
    document.querySelectorAll('[data-install]').forEach(button => {
      // Keep installation help reachable even when the icon was removed or no prompt is available.
      button.hidden = false;
      button.disabled = installBusy;
      button.textContent = button.closest('.app-resources') || installedApp()
        ? 'Application sur l’écran d’accueil' : 'Installer l’application';
    });
  }
  function showInstallHelp() {
    const dialog = document.getElementById('install-dialog');
    if (!dialog) return;
    const installed = installedApp();
    dialog.querySelector('[data-install-installed]').hidden = !installed;
    dialog.querySelector('[data-install-android]').hidden = installed || !isAndroid;
    dialog.querySelector('[data-install-ios]').hidden = installed || !isAppleMobile;
    dialog.querySelector('[data-install-desktop]').hidden = installed || isAndroid || isAppleMobile;
    if (!dialog.open) dialog.showModal();
  }
  appDisplayMode.addEventListener?.('change', updateInstallButtons);
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    updateInstallButtons();
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    installConfirmed = true;
    updateInstallButtons();
  });
  async function installApp() {
    if (installBusy) return;
    if (!installPrompt || installedApp()) { showInstallHelp(); return; }
    const current = installPrompt;
    installPrompt = null;
    installBusy = true;
    updateInstallButtons();
    try {
      await current.prompt();
      const choice = await current.userChoice;
      if (choice?.outcome === 'accepted') installConfirmed = true;
    } catch (_) {
      showInstallHelp();
    } finally {
      installBusy = false;
      updateInstallButtons();
    }
  }

  function openQuickEntry(target) {
    const dialog = document.getElementById('quick-dialog');
    if (!dialog || dialog.open || !document.getElementById('app-content')?.getClientRects().length) return;
    if (target) document.getElementById('quick-target').value = target;
    document.getElementById('quick-status').textContent = '';
    dialog.showModal();
    // Keep the mobile keyboard closed until the user chooses a field.
    document.getElementById('quick-target').focus();
  }

  function consumeShortcut() {
    if (!pendingShortcut || !document.getElementById('app-content')?.getClientRects().length) return;
    openQuickEntry(pendingShortcut);
    if (!document.getElementById('quick-dialog')?.open) return;
    pendingShortcut = '';
    const url = new URL(location.href);
    url.searchParams.delete('saisie');
    history.replaceState(history.state, '', url);
  }

  document.addEventListener('accounts:session', event => {
    updateInstallButtons();
    if (event.detail.authenticated) consumeShortcut();
  });

  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button?.hasAttribute('data-install')) installApp();
    if (button?.hasAttribute('data-replay-opening')) window.ADeuxOpening?.play();
    if (button?.hasAttribute('data-password-toggle')) {
      const field = document.getElementById('login-password');
      const revealing = field.type === 'password';
      field.type = revealing ? 'text' : 'password';
      button.setAttribute('aria-pressed', String(revealing));
      button.setAttribute('aria-label', revealing ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
    }
    if (button?.matches('[data-quick-open], [data-quick-preset]')) openQuickEntry(button.dataset.quickPreset);
    if (button?.hasAttribute('data-quick-close')) button.closest('dialog')?.close();
  });

  // Android may resume the installed window without navigating. Replay on a
  // longer return to the standalone app, while leaving any open form intact.
  let hiddenSince = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenSince = Date.now();
      return;
    }
    const away = hiddenSince ? Date.now() - hiddenSince : 0;
    hiddenSince = 0;
    if (away < 5 * 60 * 1000 || !window.matchMedia('(display-mode: standalone)').matches) return;
    if (document.querySelector('dialog[open]') ||
        document.activeElement?.matches('input, textarea, select, [contenteditable="true"]')) return;
    window.ADeuxOpening?.play();
  });

  function start() {
    updateInstallButtons();
    consumeShortcut();
    if (!document.hidden && !['facture','budget'].includes(request)) window.ADeuxOpening?.play();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();

  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {
        // Regular browser sessions remain usable without offline installation.
      });
    }, { once: true });
  }
})();
