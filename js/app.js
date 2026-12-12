import { debounce, storage } from "./utils.js";
import { fetchPosts, fetchPostDetailsParallel, runBenchmark, request } from "./api.js";

const CACHE_KEY = "posts_cache_lab4";
const CACHE_TTL = 5 * 60 * 1000;
const LIMIT = 6;

const state = { page: 1, query: "", posts: [], controller: null };

const searchInput = document.getElementById("search-input");
const loadMoreBtn = document.getElementById("load-more-btn");
const retryBtn = document.getElementById("retry-btn");
const test404Btn = document.getElementById("test-404-btn");
const benchmarkBtn = document.getElementById("benchmark-btn");
const corsBtn = document.getElementById("cors-test-btn");

const loadingBox = document.getElementById("state-loading");
const errorBox = document.getElementById("state-error");
const errorText = document.getElementById("error-message");
const emptyBox = document.getElementById("state-empty");
const postsGrid = document.getElementById("posts-grid");
const cacheBadge = document.getElementById("cache-status");
const detailsPanel = document.getElementById("details-panel");
const benchmarkOutput = document.getElementById("benchmark-output");

function setUIState(mode, message = "") {
  loadingBox.hidden = mode !== "loading";
  errorBox.hidden = mode !== "error";
  emptyBox.hidden = mode !== "empty";
  postsGrid.hidden = mode !== "success";
  searchInput.disabled = mode === "loading";
  loadMoreBtn.disabled = mode === "loading";

  if (mode === "error") {
    errorText.textContent = message;
    loadMoreBtn.hidden = true;
  }
}

function createPostCard(post) {
  const card = document.createElement("article");
  card.className = "card";
  card.dataset.id = post.id;

  const badge = document.createElement("small");
  badge.textContent = `Публікація #${post.id} • Автор ID: ${post.userId}`;

  const title = document.createElement("h2");
  title.textContent = post.title;

  const body = document.createElement("p");
  body.textContent = post.body;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "post-btn";
  btn.textContent = "Автор і коментарі";

  card.append(badge, title, body, btn);
  return card;
}

function renderPosts(append = false) {
  if (!append) postsGrid.replaceChildren();
  const fragment = document.createDocumentFragment();
  state.posts.slice(append ? -LIMIT : 0).forEach((post) => {
    fragment.append(createPostCard(post));
  });
  postsGrid.append(fragment);
}

async function loadPosts({ append = false } = {}) {
  state.controller?.abort();
  state.controller = new AbortController();

  if (!append) {
    state.page = 1;
    setUIState("loading");
  } else {
    loadMoreBtn.disabled = true;
    loadMoreBtn.textContent = "Завантаження...";
  }

  try {
    const newItems = await fetchPosts({
      page: state.page,
      limit: LIMIT,
      query: state.query,
      signal: state.controller.signal
    });

    state.posts = append ? [...state.posts, ...newItems] : newItems;

    if (!append && !state.query && newItems.length > 0) {
      storage.save(CACHE_KEY, { timestamp: Date.now(), items: newItems });
      cacheBadge.textContent = "Дані оновлено з сервера (кеш збережено)";
    }

    if (state.posts.length === 0) {
      setUIState("empty");
      loadMoreBtn.hidden = true;
    } else {
      setUIState("success");
      renderPosts(append);
      loadMoreBtn.hidden = newItems.length < LIMIT;
    }
  } catch (error) {
    if (error.name === "AbortError") return;
    const msg = error.name === "TimeoutError"
      ? "Перевищено час очікування відповіді (5 с)."
      : `Помилка: ${error.message}`;
    setUIState("error", msg);
  } finally {
    loadMoreBtn.disabled = false;
    loadMoreBtn.textContent = "Показати ще";
  }
}

async function openPostDetails(postId) {
  const post = state.posts.find((p) => p.id === Number(postId));
  if (!post) return;

  detailsPanel.hidden = false;
  detailsPanel.replaceChildren();
  const status = document.createElement("p");
  status.textContent = "Завантаження автора та коментарів (Promise.all)...";
  detailsPanel.append(status);

  try {
    const { user, comments, userPosts, elapsed } = await fetchPostDetailsParallel(post);
    detailsPanel.replaceChildren();

    const head = document.createElement("div");
    head.className = "details__head";
    const h3 = document.createElement("h3");
    h3.textContent = `Автор: ${user.name} (@${user.username})`;
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "Закрити ×";
    closeBtn.addEventListener("click", () => { detailsPanel.hidden = true; });
    head.append(h3, closeBtn);

    const meta = document.createElement("p");
    meta.textContent = `Email: ${user.email} | Місто: ${user.address.city} | Компанія: ${user.company.name} | Усього постів автора: ${userPosts.length} (завантажено за ${elapsed} мс)`;

    const ul = document.createElement("ul");
    comments.forEach((c) => {
      const li = document.createElement("li");
      const strong = document.createElement("strong");
      strong.textContent = `${c.name} (${c.email}): `;
      const span = document.createElement("span");
      span.textContent = c.body;
      li.append(strong, span);
      ul.append(li);
    });

    detailsPanel.append(head, meta, ul);
  } catch (error) {
    detailsPanel.textContent = `Помилка завантаження деталей: ${error.message}`;
  }
}

searchInput.addEventListener("input", debounce((e) => {
  state.query = e.target.value.trim();
  loadPosts({ append: false });
}, 400));

loadMoreBtn.addEventListener("click", () => {
  state.page += 1;
  loadPosts({ append: true });
});

retryBtn.addEventListener("click", () => loadPosts({ append: false }));

postsGrid.addEventListener("click", (e) => {
  const card = e.target.closest(".card");
  if (!card || !e.target.matches(".post-btn")) return;
  openPostDetails(card.dataset.id);
});

test404Btn.addEventListener("click", async () => {
  setUIState("loading");
  try {
    await request("https://jsonplaceholder.typicode.com/posts/0");
  } catch (error) {
    setUIState("error", `Тестовий збій: ${error.message}`);
  }
});

benchmarkBtn.addEventListener("click", async () => {
  benchmarkOutput.hidden = false;
  benchmarkOutput.textContent = "Вимірювання швидкості...";
  const { seqMs, parMs, settled } = await runBenchmark(1);
  const ok = settled.filter((r) => r.status === "fulfilled").length;
  const fail = settled.filter((r) => r.status === "rejected").length;
  benchmarkOutput.textContent = `Послідовно: ${seqMs} мс | Promise.all: ${parMs} мс | Promise.allSettled (із 1 битим URL): успішно — ${ok}, відхилено — ${fail}`;
});

corsBtn.addEventListener("click", async () => {
  console.log("--- Тест CORS ---");
  const simple = await fetch("https://jsonplaceholder.typicode.com/posts/1");
  console.log("1. Простий GET:", simple.status);

  const preflight = await fetch("https://jsonplaceholder.typicode.com/posts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "CORS test", body: "Text", userId: 1 })
  });
  console.log("2. POST із preflight OPTIONS:", preflight.status);

  try {
    await fetch("https://example.com/");
  } catch (err) {
    console.error("3. Очікувана помилка CORS:", err);
  }
});

(function init() {
  const cached = storage.load(CACHE_KEY);
  if (cached?.items?.length) {
    const isFresh = Date.now() - cached.timestamp < CACHE_TTL;
    state.posts = cached.items;
    setUIState("success");
    renderPosts(false);
    cacheBadge.textContent = isFresh
      ? "Показано свіжий кеш (оновлюємо...)"
      : "Показано застарілий кеш (оновлюємо...)";
  }
  loadPosts({ append: false });
})();