const DESCRIPTION =
  'Разбор пользовательских интервью по гипотезам: какие интервью подтверждают гипотезу, какие ей противоречат. Каждая цитата открывается в расшифровке.';

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  // Отчёт — рабочий инструмент за ссылкой, SEO не нужен: SPA проще и без гидрации.
  ssr: false,
  devtools: { enabled: false },
  // Шрифты лежат в сборке, а не на Google Fonts: в закрытом контуре банка внешней сети нет.
  css: [
    '@fontsource-variable/golos-text',
    '@fontsource-variable/jetbrains-mono',
    '~/assets/main.css',
  ],
  app: {
    head: {
      htmlAttrs: { lang: 'ru' },
      title: 'Interview Insights',
      // Описание и og-теги нужны для превью ссылки в мессенджерах
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: DESCRIPTION },
        { property: 'og:type', content: 'website' },
        { property: 'og:title', content: 'Interview Insights' },
        { property: 'og:description', content: DESCRIPTION },
      ],
      // Выбранная тема ставится до отрисовки, иначе при загрузке мигает светлая
      script: [{ innerHTML: "try{var s=localStorage.getItem('scheme');if(s==='light'||s==='dark')document.documentElement.dataset.theme=s}catch(e){}" }],
    },
  },
  runtimeConfig: {
    // Куда проксировать /api/**. В compose переопределяется NUXT_API_URL=http://api:3001
    apiUrl: 'http://localhost:3001',
  },
  typescript: { strict: true },
});
