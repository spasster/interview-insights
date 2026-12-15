// Браузер ходит только на свой origin: без CORS, а адрес API задаётся при запуске (NUXT_API_URL).
export default defineEventHandler(async (event) => {
  const { apiUrl } = useRuntimeConfig(event);
  try {
    return await proxyRequest(event, `${apiUrl}${event.path}`);
  } catch {
    // API не поднят: интерфейс по 502 пишет «Сервер не отвечает», а не «Ошибка на сервере»
    throw createError({ statusCode: 502, statusMessage: 'API недоступен' });
  }
});
