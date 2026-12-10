(function () {
  'use strict';

  const legacyKey = 'srbiz.analytics-consent.v1';
  const denied = Object.freeze({
    analytics_storage: 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied'
  });
  const analyticsGranted = Object.freeze({
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied'
  });

  function ensureGtag() {
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () {
      window.dataLayer.push(arguments);
    };
  }

  function updateConsent(values) {
    ensureGtag();
    window.gtag('consent', 'update', values);
  }

  const preferenceKey = 'srbiz.analytics-consent.v2';
  const grantKey = 'grant';
  const database = new Promise(resolve => {
    try {
      const request = indexedDB.open(preferenceKey, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('consent');
      request.onsuccess = () => request.result && resolve(request.result);
      request.onerror = request.onblocked = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });

  let choice = null;
  let temporary = null;
  let channel;
  try {
    if (window.BroadcastChannel) channel = new window.BroadcastChannel(preferenceKey);
  } catch (_) {
    // Storage events still cover changes to localStorage.
  }

  function readLocal(key = preferenceKey) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch (_) {
      return null;
    }
  }

  function writeLocal(record) {
    try {
      const json = JSON.stringify(record);
      localStorage.setItem(preferenceKey, json);
      return localStorage.getItem(preferenceKey) === json;
    } catch (_) {
      return false;
    }
  }

  async function transaction(mode, action) {
    const db = await database;
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const tx = db.transaction('consent', mode);
        const store = tx.objectStore('consent');
        const request = store.get(grantKey);
        let result = null;
        tx.onabort = tx.onerror = () => resolve(null);
        tx.oncomplete = () => resolve(result);
        request.onsuccess = () => {
          try {
            result = action(store, request.result);
          } catch (_) {
            tx.abort();
          }
        };
      } catch (_) {
        resolve(null);
      }
    });
  }

  function applyChoice(value) {
    if (value === choice) return;
    choice = value;
    updateConsent(value === 'analytics-granted' ? analyticsGranted : denied);
  }

  let selection = Promise.resolve();
  let pendingWithdrawals = 0;

  function enqueueChoice(action) {
    selection = selection.then(action).catch(() => false);
    return selection;
  }

  let readVersion = 0;
  async function syncChoice() {
    const version = ++readVersion;
    const grant = await transaction('readonly', (_, record) => record);
    if (version !== readVersion || pendingWithdrawals) return;
    const local = readLocal();
    // Never restore legacy grants or grant without both matching records.
    if (typeof grant === 'string' && local?.grant === grant && temporary !== grant) {
      applyChoice('analytics-granted');
    } else if (local?.denied || readLocal(legacyKey)?.value === 'analytics-denied' || temporary) {
      applyChoice('analytics-denied');
    } else {
      applyChoice(null);
    }
  }

  async function acceptAnalytics() {
    const grant = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    const saved = await transaction('readwrite', store => {
      if (pendingWithdrawals || !writeLocal({ grant, updatedAt: new Date().toISOString() })) return false;
      store.put(grant, grantKey);
      return true;
    });
    if (saved && !pendingWithdrawals) channel?.postMessage('sync');
    await syncChoice();
    return saved === true && choice === 'analytics-granted' && readLocal()?.grant === grant;
  }

  async function rejectAnalytics(previous = readLocal()?.grant, relay = true) {
    temporary = previous || true;
    ++readVersion;
    applyChoice('analytics-denied');
    const denial = { denied: true, updatedAt: new Date().toISOString() };
    if (relay && readLocal(legacyKey)?.value === 'analytics-granted') {
      try {
        localStorage.setItem(legacyKey, JSON.stringify({ value: 'analytics-denied', updatedAt: denial.updatedAt }));
      } catch (_) {
        // Older documents can only observe a legacy withdrawal when that store is writable.
      }
    }
    let savedLocal = false;
    const savedDatabase = await transaction('readwrite', (store, grant) => {
      const local = readLocal();
      if (!relay && local?.grant !== previous) return false;
      if (local?.grant === previous || !local?.grant) savedLocal = writeLocal(denial);
      if (grant === previous || (!previous && !local?.grant)) {
        store.delete(grantKey);
        return true;
      }
      return false;
    });
    if (!savedLocal && savedDatabase === null && (readLocal()?.grant === previous || !readLocal()?.grant)) {
      savedLocal = writeLocal(denial);
    }
    const saved = savedLocal || savedDatabase === true;
    if (saved) channel?.postMessage('sync');
    else if (relay && typeof previous === 'string') channel?.postMessage({ withdrawn: previous });
    await syncChoice();
    return saved;
  }

  if (channel) channel.onmessage = event => {
    if (event.data === 'sync') return syncChoice();
    const previous = event.data?.withdrawn;
    if (typeof previous === 'string' && readLocal()?.grant === previous) rejectAnalytics(previous, false);
  };

  window.addEventListener('storage', event => {
    if (event.key !== preferenceKey && event.key !== null) return;
    try {
      if (event.storageArea === localStorage) syncChoice();
    } catch (_) {
      // A suspended tab also reconciles when it becomes active again.
    }
  });
  window.addEventListener('pageshow', syncChoice);
  window.addEventListener('focus', syncChoice);
  const ready = syncChoice();
  window.SRBizConsent = Object.freeze({
    acceptAnalytics: () => enqueueChoice(acceptAnalytics),
    rejectAnalytics: () => {
      // Deny now while persistence waits for any earlier choice from this tab.
      pendingWithdrawals++;
      applyChoice('analytics-denied');
      return enqueueChoice(async () => {
        try {
          return await rejectAnalytics();
        } finally {
          pendingWithdrawals--;
          await syncChoice();
        }
      });
    },
    current: () => choice,
    ready
  });
})();

// Both the themed header and the standalone 404 use this already-loaded script.
window.SRBizInitMenu = function () {
  const button = document.querySelector('[data-menu-button]');
  const nav = document.querySelector('.site-nav');
  const header = button ? button.closest('.site-header') : null;
  const menuMedia = window.matchMedia('(max-width: 980px)');

  if (button && nav && header) {
    const navLinks = Array.from(nav.querySelectorAll('a[href]'));

    function setMenuOpen(open, options) {
      const settings = options || {};
      const shouldOpen = Boolean(open && menuMedia.matches);
      nav.classList.toggle('is-open', shouldOpen);
      button.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');

      if (shouldOpen && settings.focusFirst && navLinks[0]) {
        navLinks[0].focus();
      } else if (!shouldOpen && settings.restoreFocus) {
        button.focus();
      }
    }

    header.classList.add('is-menu-enhanced');
    button.hidden = false;
    setMenuOpen(false);

    button.addEventListener('click', function () {
      const isOpen = button.getAttribute('aria-expanded') === 'true';
      setMenuOpen(!isOpen, { focusFirst: !isOpen });
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && button.getAttribute('aria-expanded') === 'true') {
        event.preventDefault();
        setMenuOpen(false, { restoreFocus: true });
      }
    });

    document.addEventListener('click', function (event) {
      if (button.getAttribute('aria-expanded') === 'true' && !header.contains(event.target)) {
        setMenuOpen(false);
      }
    });

    nav.addEventListener('click', function (event) {
      if (event.target.closest('a')) {
        setMenuOpen(false);
      }
    });

    function handleMenuMediaChange(event) {
      if (!event.matches) setMenuOpen(false);
    }

    if (menuMedia.addEventListener) {
      menuMedia.addEventListener('change', handleMenuMediaChange);
    } else {
      menuMedia.addListener(handleMenuMediaChange);
    }
  }
};
