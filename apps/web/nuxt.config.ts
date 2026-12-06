export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  // Отчёт — рабочий инструмент за ссылкой, SEO не нужен: SPA проще и без гидрации.
  ssr: false,
  devtools: { enabled: false },
  css: [
    '@fontsource-variable/source-serif-4',
    '@fontsource-variable/inter',
    '@fontsource-variable/jetbrains-mono',
    '~/assets/main.css',
  ],
  app: {
    head: {
      htmlAttrs: { lang: 'ru' },
      title: 'Interview Insights',
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
    },
  },
  runtimeConfig: {
    // Куда проксировать /api/**. В compose переопределяется NUXT_API_URL=http://api:3001
    apiUrl: 'http://localhost:3001',
  },
  typescript: { strict: true },
});
