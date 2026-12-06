// Браузер ходит только на свой origin: без CORS, а адрес API задаётся при запуске (NUXT_API_URL).
export default defineEventHandler((event) => {
  const { apiUrl } = useRuntimeConfig(event);
  return proxyRequest(event, `${apiUrl}${event.path}`);
});
