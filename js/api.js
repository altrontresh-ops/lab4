const BASE_URL = "https://jsonplaceholder.typicode.com";

export class HttpError extends Error {
  constructor(status, statusText) {
    super(`HTTP ${status}: ${statusText || "Помилка запиту"}`);
    this.name = "HttpError";
    this.status = status;
  }
}

export async function request(url, { method = "GET", body = null, headers = {}, signal = null } = {}) {
  const fetchHeaders = { Accept: "application/json", ...headers };
  const options = { method, headers: fetchHeaders };

  if (body !== null) {
    fetchHeaders["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }

  const timeoutSignal = AbortSignal.timeout(5000);
  options.signal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  const response = await fetch(url, options);
  if (!response.ok) {
    throw new HttpError(response.status, response.statusText);
  }

  try {
    return await response.json();
  } catch {
    throw new Error("Некоректний формат JSON");
  }
}

export async function requestWithRetry(url, options = {}, retries = 3) {
  const method = (options.method || "GET").toUpperCase();
  const maxAttempts = ["GET", "HEAD", "OPTIONS", "PUT", "DELETE"].includes(method) ? retries : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await request(url, options);
    } catch (error) {
      if (error.name === "AbortError" || error.name === "TimeoutError" || attempt === maxAttempts) {
        throw error;
      }
      if (error instanceof HttpError && error.status >= 400 && error.status < 500) {
        throw error;
      }
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
}

export async function fetchPosts({ page = 1, limit = 6, query = "", signal = null } = {}) {
  const params = new URLSearchParams({ _page: String(page), _limit: String(limit) });
  if (query) params.set("q", query);

  const items = await requestWithRetry(`${BASE_URL}/posts?${params.toString()}`, { signal });
  if (query) {
    const lower = query.toLowerCase();
    return items.filter((post) => post.title.toLowerCase().includes(lower));
  }
  return items;
}

export async function fetchPostDetailsParallel(post) {
  const t0 = performance.now();
  const [user, comments, userPosts] = await Promise.all([
    request(`${BASE_URL}/users/${post.userId}`),
    request(`${BASE_URL}/posts/${post.id}/comments`),
    request(`${BASE_URL}/posts?userId=${post.userId}`)
  ]);
  return { user, comments, userPosts, elapsed: Math.round(performance.now() - t0) };
}

export async function runBenchmark(userId = 1) {
  const urls = [
    `${BASE_URL}/users/${userId}`,
    `${BASE_URL}/posts?userId=${userId}`,
    `${BASE_URL}/albums?userId=${userId}`
  ];

  const tSeq = performance.now();
  for (const url of urls) await request(url);
  const seqMs = Math.round(performance.now() - tSeq);

  const tPar = performance.now();
  await Promise.all(urls.map((url) => request(url)));
  const parMs = Math.round(performance.now() - tPar);

  const settled = await Promise.allSettled([
    request(`${BASE_URL}/users/${userId}`),
    request(`${BASE_URL}/posts/0`),
    request(`${BASE_URL}/albums?userId=${userId}`)
  ]);

  return { seqMs, parMs, settled };
}