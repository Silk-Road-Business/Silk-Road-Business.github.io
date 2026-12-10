(function () {
  'use strict';

  const storageKey = 'srbiz.analytics-consent.v1';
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

  // Only used if localStorage refuses both the denial and removal of an old grant.
  const vetoCookie = 'srbiz_analytics_revoked';
  function hasVeto() {
    try {
      return document.cookie.split(';').some(item => item.trim() === vetoCookie + '=1');
    } catch (_) {
      return false;
    }
  }

  function readChoice() {
    if (hasVeto()) return 'analytics-denied';
    try {
      const record = JSON.parse(localStorage.getItem(storageKey));
      if (record && (record.value === 'analytics-granted' || record.value === 'analytics-denied')) {
        return record.value;
      }
    } catch (_) {
      // Keep the privacy-safe denied defaults when browser storage is unavailable.
    }
    return null;
  }

  let volatileDenial = false;
  let channel;
  try {
    if (window.BroadcastChannel) channel = new window.BroadcastChannel(storageKey);
  } catch (_) {
    // Storage events still handle persisted choices.
  }

  function currentChoice() {
    return volatileDenial ? 'analytics-denied' : readChoice();
  }

  function saveChoice(value) {
    try {
      const record = JSON.stringify({ value, updatedAt: new Date().toISOString() });
      localStorage.setItem(storageKey, record);
      return localStorage.getItem(storageKey) === record;
    } catch (_) {
      return false;
    }
  }

  function notifyPeers(message) {
    if (channel) channel.postMessage(message);
  }

  function rejectAnalytics() {
    updateConsent(denied);
    if (saveChoice('analytics-denied')) return true;
    try {
      // Removing the stale grant needs no quota and emits a native storage event.
      localStorage.removeItem(storageKey);
      if (localStorage.getItem(storageKey) === null) return true;
    } catch (_) {
      // A browser policy can also prevent removal.
    }
    try {
      document.cookie = vetoCookie + '=1; Path=/; Max-Age=34560000; SameSite=Strict; Secure';
    } catch (_) {}
    const persisted = hasVeto();
    volatileDenial = !persisted;
    notifyPeers(persisted ? 'sync' : 'deny');
    return persisted;
  }

  function acceptAnalytics() {
    const saved = saveChoice('analytics-granted');
    const liftedVeto = hasVeto();
    if (liftedVeto) {
      // Only an explicit, persisted grant may lift the fallback veto.
      if (!saved) return false;
      try {
        document.cookie = vetoCookie + '=; Path=/; Max-Age=0; SameSite=Strict; Secure';
      } catch (_) {}
      if (hasVeto()) return false;
    }
    volatileDenial = false;
    updateConsent(analyticsGranted);
    if (saved && liftedVeto) notifyPeers('sync');
    return true;
  }

  window.SRBizConsent = Object.freeze({ acceptAnalytics, rejectAnalytics, current: currentChoice });

  if (channel) channel.onmessage = function (event) {
    if (event.data === 'deny') {
      // This tab may still be able to retire a grant that the sender could not change.
      volatileDenial = !saveChoice('analytics-denied');
    }
    else if (event.data !== 'sync') return;
    // An unrelated or delayed sync must never clear a volatile withdrawal.
    updateConsent(currentChoice() === 'analytics-granted' ? analyticsGranted : denied);
  };

  // Retire the stale grant as soon as the primary store is writable again.
  if (hasVeto()) saveChoice('analytics-denied');
  const savedChoice = readChoice();
  if (savedChoice === 'analytics-granted') {
    updateConsent(analyticsGranted);
  } else if (savedChoice === 'analytics-denied') {
    updateConsent(denied);
  }

  window.addEventListener('storage', function (event) {
    if (event.key !== storageKey && event.key !== null) return;
    try {
      if (event.storageArea !== localStorage) return;
    } catch (_) { return; }
    // Read the latest choice in case several tabs changed it before this event ran.
    updateConsent(currentChoice() === 'analytics-granted' ? analyticsGranted : denied);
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
