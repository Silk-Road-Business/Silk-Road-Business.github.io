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

  function readChoice() {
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

  function saveChoice(value) {
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        value: value,
        updatedAt: new Date().toISOString()
      }));
    } catch (_) {
      // The current page can still honor the choice when persistence is unavailable.
    }
  }

  function choose(value, consent) {
    updateConsent(consent);
    saveChoice(value);
  }

  window.SRBizConsent = Object.freeze({
    acceptAnalytics: function () {
      choose('analytics-granted', analyticsGranted);
    },
    rejectAnalytics: function () {
      choose('analytics-denied', denied);
    },
    current: readChoice
  });

  const savedChoice = readChoice();
  if (savedChoice === 'analytics-granted') {
    updateConsent(analyticsGranted);
  } else if (savedChoice === 'analytics-denied') {
    updateConsent(denied);
  }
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
