import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
// Dynamic (lazy) locale map to reduce initial bundle size.
// Each locale is loaded only when needed via import() code-splitting.
const dynamicLoaders: Record<string, () => Promise<any>> = {
  en: () => import(/* webpackChunkName: "i18n-en" */ './locales/en/translation.json'),
  es: () => import(/* webpackChunkName: "i18n-es" */ './locales/es/translation.json'),
  fr: () => import(/* webpackChunkName: "i18n-fr" */ './locales/fr/translation.json'),
  de: () => import(/* webpackChunkName: "i18n-de" */ './locales/de/translation.json'),
  pt: () => import(/* webpackChunkName: "i18n-pt" */ './locales/pt/translation.json'),
  it: () => import(/* webpackChunkName: "i18n-it" */ './locales/it/translation.json'),
  tr: () => import(/* webpackChunkName: "i18n-tr" */ './locales/tr/translation.json'),
  nl: () => import(/* webpackChunkName: "i18n-nl" */ './locales/nl/translation.json'),
  pl: () => import(/* webpackChunkName: "i18n-pl" */ './locales/pl/translation.json'),
  ru: () => import(/* webpackChunkName: "i18n-ru" */ './locales/ru/translation.json'),
  ja: () => import(/* webpackChunkName: "i18n-ja" */ './locales/ja/translation.json'),
  'zh-CN': () => import(/* webpackChunkName: "i18n-zhCN" */ './locales/zh-CN/translation.json'),
  'zh-TW': () => import(/* webpackChunkName: "i18n-zhTW" */ './locales/zh-TW/translation.json'),
  ko: () => import(/* webpackChunkName: "i18n-ko" */ './locales/ko/translation.json'),
  hi: () => import(/* webpackChunkName: "i18n-hi" */ './locales/hi/translation.json'),
  bn: () => import(/* webpackChunkName: "i18n-bn" */ './locales/bn/translation.json'),
  vi: () => import(/* webpackChunkName: "i18n-vi" */ './locales/vi/translation.json'),
  th: () => import(/* webpackChunkName: "i18n-th" */ './locales/th/translation.json'),
  id: () => import(/* webpackChunkName: "i18n-id" */ './locales/id/translation.json'),
  ro: () => import(/* webpackChunkName: "i18n-ro" */ './locales/ro/translation.json'),
};

// Runtime resources store (only languages actually loaded are stored here)
const resources: Record<string, { translation: any }> = {};

export function mapToResourceLang(lng: string) {
  if (!lng) return 'en';
  const lower = lng.toLowerCase();
  // Chinese variants normalization
  if (lower === 'zh' || lower.startsWith('zh-hans') || lower.startsWith('zh-cn') || lower.startsWith('zh-sg') || lower.startsWith('zh-my')) return 'zh-CN';
  if (lower.startsWith('zh-tw') || lower.startsWith('zh-hk') || lower.startsWith('zh-mo') || lower.startsWith('zh-hant')) return 'zh-TW';
  // Legacy Indonesian code
  if (lower === 'in' || lower.startsWith('in-id')) return 'id';
  const base = lower.split('-')[0];
  // Prefer an exact dynamic loader key
  if (dynamicLoaders[lower]) return lower;
  if (dynamicLoaders[base]) return base;
  return 'en';
}

export async function setupI18n(lang: string) {
  const target = mapToResourceLang(lang || 'en');
  // Load locale JSON if not yet loaded
  if (!resources[target] && dynamicLoaders[target]) {
    try {
      const mod = await dynamicLoaders[target]();
      resources[target] = { translation: (mod as any).default || mod };
    } catch {
      if (target !== 'en' && !resources['en'] && dynamicLoaders['en']) {
        try { const fallback = await dynamicLoaders['en'](); resources['en'] = { translation: (fallback as any).default || fallback }; } catch { /* noop */ }
      }
    }
  }
  // Ensure fallback English loaded
  if (!resources['en'] && dynamicLoaders['en']) {
    try { const enMod = await dynamicLoaders['en'](); resources['en'] = { translation: (enMod as any).default || enMod }; } catch { /* noop */ }
  }

  if (!i18n.isInitialized) {
    await i18n
      .use(initReactI18next)
      .init({
        resources,
        lng: resources[target] ? target : 'en',
        fallbackLng: 'en',
        interpolation: { escapeValue: false },
        returnEmptyString: false,
      });
  } else if (target && i18n.language !== target) {
    // Add newly loaded resources on the fly
    if (resources[target] && !i18n.hasResourceBundle(target, 'translation')) {
      i18n.addResourceBundle(target, 'translation', resources[target].translation, true, true);
    }
    await i18n.changeLanguage(target);
  }
  return i18n;
}

export default i18n;
