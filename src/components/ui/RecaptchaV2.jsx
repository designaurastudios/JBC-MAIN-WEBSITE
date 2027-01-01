import React, { useEffect, useRef, useState } from 'react';

const RECAPTCHA_V2_SITE_KEY =
  import.meta.env.VITE_RECAPTCHA_V2_SITE_KEY || '6LfbN1YuAAAAALSdN90eabpKWb9VxjPRqvNa9Gvj';

let recaptchaScriptPromise = null;

function loadRecaptchaV2Script() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.grecaptcha && typeof window.grecaptcha.render === 'function') {
    return Promise.resolve(window.grecaptcha);
  }
  if (recaptchaScriptPromise) return recaptchaScriptPromise;

  recaptchaScriptPromise = new Promise((resolve, reject) => {
    const callbackName = '__jbcOnRecaptchaV2Load';
    window[callbackName] = () => {
      if (window.grecaptcha) {
        resolve(window.grecaptcha);
      } else {
        reject(new Error('reCAPTCHA failed to initialize'));
      }
    };

    const existing = document.querySelector('script[data-jbc-recaptcha="v2"]');
    if (existing) return;

    const script = document.createElement('script');
    script.src = `https://www.google.com/recaptcha/api.js?onload=${callbackName}&render=explicit`;
    script.async = true;
    script.defer = true;
    script.setAttribute('data-jbc-recaptcha', 'v2');
    script.onerror = () => {
      recaptchaScriptPromise = null;
      reject(new Error('Failed to load reCAPTCHA script'));
    };
    document.head.appendChild(script);
  });

  return recaptchaScriptPromise;
}

export function RecaptchaV2({ onVerify, resetKey = 0, error = null }) {
  const containerRef = useRef(null);
  const widgetIdRef = useRef(null);
  const onVerifyRef = useRef(onVerify);
  const [loadError, setLoadError] = useState(false);

  onVerifyRef.current = onVerify;

  useEffect(() => {
    let mounted = true;

    loadRecaptchaV2Script()
      .then((grecaptcha) => {
        if (!mounted || !containerRef.current) return;
        if (widgetIdRef.current !== null) return;

        widgetIdRef.current = grecaptcha.render(containerRef.current, {
          sitekey: RECAPTCHA_V2_SITE_KEY,
          callback: (token) => onVerifyRef.current?.(token),
          'expired-callback': () => onVerifyRef.current?.(null),
          'error-callback': () => onVerifyRef.current?.(null),
        });
      })
      .catch(() => {
        if (mounted) setLoadError(true);
      });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (resetKey > 0 && widgetIdRef.current !== null && window.grecaptcha?.reset) {
      try {
        window.grecaptcha.reset(widgetIdRef.current);
      } catch {}
    }
  }, [resetKey]);

  return (
    <div className="space-y-1.5">
      <div ref={containerRef} className="min-h-[78px]" />
      {loadError && (
        <p className="text-xs text-red-600 font-medium">
          Unable to load CAPTCHA verification. Please disable ad-blockers or refresh the page.
        </p>
      )}
      {error && !loadError && (
        <p className="text-xs text-red-600 font-medium">{error}</p>
      )}
    </div>
  );
}
