// Installation is optional. The ordinary website also works without a worker.
(() => {
  const install = document.getElementById('installApp');
  const help = document.getElementById('iosInstall');
  const standalone = matchMedia('(display-mode: standalone)');
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let promptEvent;
  let installed = false;

  function updateButton() {
    install.hidden = installed || standalone.matches || navigator.standalone ||
      (!promptEvent && !apple);
  }

  window.addEventListener('beforeinstallprompt',event => {
    event.preventDefault();
    promptEvent = event;
    updateButton();
  });
  install.onclick = async () => {
    if (!promptEvent) {
      if (apple) help.showModal();
      return;
    }
    // Browser install prompts are single-use and require a user gesture.
    const current = promptEvent;
    promptEvent = null;
    updateButton();
    try {
      await current.prompt();
      await current.userChoice;
    } catch {
      notify('Use your browser menu to install FocusIQ.');
    }
  };
  window.addEventListener('appinstalled',() => {
    installed = true;
    promptEvent = null;
    updateButton();
  });
  standalone.addEventListener?.('change',updateButton);
  if (!window.isSecureContext || location.protocol === 'file:') return;
  updateButton();

  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load',async () => {
    try {
      const registration = await navigator.serviceWorker.register('./service-worker.js',{
        scope:'./',updateViaCache:'none'
      });
      // Recheck long-running installations without interrupting study sessions.
      let checked = Date.now();
      document.addEventListener('visibilitychange',() => {
        if (document.hidden || !navigator.onLine || Date.now()-checked < 3600000) return;
        checked = Date.now();
        registration.update().catch(()=>{});
      });
      registration.addEventListener('updatefound',() => {
        const worker = registration.installing;
        worker?.addEventListener('statechange',() => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            notify('Update ready. Close all FocusIQ windows and reopen to apply it.');
          }
        });
      });
    } catch (error) {
      console.warn('Offline support unavailable',error);
    }
  });
})();
