/* Installation sharing and explicit application updates. No account data is stored here. */
(() => {
  const pageRelease = Object.freeze({ version: '1.2.4', revision: '12-settlements' });
  const installURL = 'https://creaturenoire.github.io/a-deux/?installer=1';
  let registrationPromise;
  let available = null;
  let busy = false;
  let message = '';
  let failed = false;
  let widgetVersion = '1.1.5';

  function render() {
    document.querySelectorAll('[data-app-version]').forEach(node => { node.textContent = 'Version ' + pageRelease.version; });
    document.querySelectorAll('[data-update-check]').forEach(button => {
      button.disabled = busy;
      button.textContent = busy ? 'Vérification en cours…' : 'Vérifier les mises à jour';
    });
    document.querySelectorAll('[data-update-apply]').forEach(button => {
      button.hidden = !available;
      button.disabled = busy;
    });
    document.querySelectorAll('[data-update-status]').forEach(node => {
      node.textContent = message;
      node.classList.toggle('is-error', failed);
    });
    document.querySelectorAll('[data-widget-update]').forEach(link => {
      link.textContent = 'Télécharger le widget Android · ' + widgetVersion;
      link.href = './downloads/a-deux-android.apk?v=' + encodeURIComponent(widgetVersion);
    });
  }
  function status(text, error = false) { message = text; failed = error; render(); }
  function validRelease(value) {
    return value && /^\d+\.\d+\.\d+$/.test(value.version) && /^[a-zA-Z0-9._-]{1,60}$/.test(value.revision);
  }
  function sameRelease(a, b) { return a?.revision === b?.revision && a?.version === b?.version; }
  function markReady(release) {
    available = { version: release.version, revision: release.revision };
    status('La version ' + release.version + ' est prête. Tu peux l’appliquer après avoir enregistré tes saisies.');
  }
  function bounded(promise, milliseconds) {
    let timer;
    return Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), milliseconds);
    })]).finally(() => clearTimeout(timer));
  }
  function workerRelease(worker, milliseconds = 1200) {
    return new Promise((resolve, reject) => {
      if (!worker || worker.state !== 'activated') { reject(new Error('no-controller')); return; }
      const channel = new MessageChannel();
      const finish = (error, value) => {
        clearTimeout(timer);
        channel.port1.onmessage = null;
        channel.port1.close();
        channel.port2.close();
        if (error) reject(error); else resolve(value);
      };
      const timer = setTimeout(() => finish(new Error('worker-timeout')), milliseconds);
      channel.port1.onmessage = event => {
        const value = event.data;
        if (value?.type === 'A_DEUX_RELEASE' && validRelease(value)) finish(null, value);
        else finish(new Error('invalid-release'));
      };
      try { worker.postMessage({ type: 'A_DEUX_GET_RELEASE' }, [channel.port2]); }
      catch (error) { finish(error); }
    });
  }
  function ensureRegistration() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return Promise.reject(new Error('unsupported'));
    if (!registrationPromise) {
      registrationPromise = navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        .catch(error => { registrationPromise = null; throw error; });
    }
    return registrationPromise;
  }
  async function inspectController() {
    if (busy) return;
    const controller = navigator.serviceWorker.controller;
    try {
      // clients.claim() can emit controllerchange while activation is finishing.
      const deadline = performance.now() + 3000;
      while (controller?.state === 'activating' && controller === navigator.serviceWorker.controller && performance.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      const release = await workerRelease(controller);
      if (!busy && controller === navigator.serviceWorker.controller && !sameRelease(release, pageRelease)) markReady(release);
    } catch (_) { /* Older shells have no metadata handler; the manual check remains available. */ }
  }
  async function fetchRelease() {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 12000);
    try {
      const url = new URL('./release.json', location.href);
      url.searchParams.set('check', String(Date.now()));
      const response = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: abort.signal });
      if (!response.ok) throw new Error('release-unavailable');
      const release = await response.json();
      if (!validRelease(release) || !/^\d+\.\d+\.\d+$/.test(release.widgetVersion)) throw new Error('invalid-release');
      return release;
    } finally { clearTimeout(timer); }
  }
  async function waitForController(release) {
    const end = performance.now() + 20000;
    while (performance.now() < end) {
      const controller = navigator.serviceWorker.controller;
      try {
        const info = await workerRelease(controller, Math.min(1200, Math.max(50, end - performance.now())));
        if (controller === navigator.serviceWorker.controller && sameRelease(info, release)) return info;
      } catch (_) { /* Installation can still be in progress, or the previous worker may not answer. */ }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    throw new Error('shell-not-ready');
  }
  async function checkUpdates() {
    if (busy) return;
    if (!navigator.onLine) { status('Connecte-toi à Internet pour vérifier les mises à jour.', true); return; }
    busy = true;
    status('Recherche de la dernière version…');
    try {
      const release = await fetchRelease();
      widgetVersion = release.widgetVersion;
      const registration = await bounded(ensureRegistration(), 12000);
      status('Vérification et préparation de l’application…');
      await bounded(registration.update(), 15000);
      const ready = await waitForController(release);
      if (sameRelease(ready, pageRelease)) {
        available = null;
        status('A-deux est à jour · version ' + pageRelease.version + '.');
      } else markReady(ready);
    } catch (error) {
      const text = error.message === 'unsupported'
        ? 'La mise à jour intégrée nécessite un navigateur compatible, comme Chrome ou Safari. Ouvre A-deux dans ce navigateur.'
        : 'Impossible de terminer la vérification ou le téléchargement. Vérifie ta connexion et réessaie ; la version actuelle reste disponible.';
      status(text, true);
    } finally { busy = false; render(); }
  }
  function reloadBlock() {
    const safety = window.ADeuxReloadState?.();
    if (!safety?.ready) return 'Attends la fin de l’ouverture de ta session avant de recharger.';
    if (safety.pendingWrites) return 'Un enregistrement est en cours. Attends sa confirmation avant d’appliquer la mise à jour.';
    if (safety.temporaryData) return 'Cette session conserve des données seulement en mémoire. Exporte-les avant de fermer cette session et de rouvrir A-deux.';
    return '';
  }
  async function applyUpdate() {
    if (busy || !available) return;
    const target = available;
    busy = true;
    render();
    try {
      const controller = navigator.serviceWorker.controller;
      const ready = await workerRelease(controller);
      if (controller !== navigator.serviceWorker.controller || !sameRelease(ready, target)) {
        available = null;
        status('La version prête a changé. Vérifie à nouveau les mises à jour.', true);
        return;
      }
      let block = reloadBlock();
      if (block) { status(block, true); return; }
      if (!window.confirm('Appliquer la version ' + target.version + ' et recharger A-deux ?\n\nEnregistre d’abord tes saisies. Les champs non enregistrés seront perdus.')) return;
      block = reloadBlock();
      if (block) { status(block, true); return; }
      location.reload();
    } catch (_) { status('Impossible de préparer le rechargement. Vérifie à nouveau les mises à jour.', true); }
    finally { busy = false; render(); }
  }
  async function copyInstallLink() {
    const result = document.querySelector('[data-share-status]');
    try {
      await navigator.clipboard.writeText(installURL);
      result.textContent = 'Lien copié.';
    } catch (_) {
      const input = document.getElementById('app-install-link');
      input.focus(); input.select();
      result.textContent = 'Maintiens le lien sélectionné pour le copier.';
    }
  }
  document.addEventListener('accounts:session', render);
  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button?.hasAttribute('data-update-check')) checkUpdates();
    if (button?.hasAttribute('data-update-apply')) applyUpdate();
    if (button?.hasAttribute('data-share-install')) {
      const dialog = document.getElementById('share-install-dialog');
      document.querySelector('[data-share-status]').textContent = '';
      if (!dialog.open) dialog.showModal();
    }
    if (button?.hasAttribute('data-share-close')) document.getElementById('share-install-dialog')?.close();
    if (button?.hasAttribute('data-copy-install-link')) copyInstallLink();
  });
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.addEventListener('controllerchange', inspectController);
    const register = () => { ensureRegistration().then(inspectController).catch(() => {}); };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }
  render();
})();
