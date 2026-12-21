// ===== Настройки =====
// Имя Telegram-канала без @. Кнопка «Перейти» ведёт на https://t.me/<канал>/<номер поста>.
const CHANNEL = "wqqwqwqwxx";

// Пастельные подложки под фото: видны, пока картинка грузится,
// и закрывают пустое место, если фото не квадратное.
const TINTS = [
  "linear-gradient(135deg, #DCE4FF, #EEDCFF)",
  "linear-gradient(135deg, #FFDCEB, #FFE9DA)",
  "linear-gradient(135deg, #D6F5EE, #DCE4FF)",
  "linear-gradient(135deg, #EEDCFF, #FFDCEB)",
];

// Название пункта «все категории».
const ALL = "Все";

// Иконки, которые рисуются из JS. Цвет берут из currentColor.
const ICON_TG = '<svg aria-hidden="true" viewBox="0 0 24 24" class="icon"><path d="M21 4L3 11l6 2.5L21 4l-3 16-6.5-5L9 13.5M11.5 15l-2.5 4v-5.5"/></svg>';
const ICON_FILTER = '<svg aria-hidden="true" viewBox="0 0 24 24" class="icon icon--sm"><path d="M4 7h16M7 12h10M10 17h4"/></svg>';
const ICON_SEARCH_BIG = '<svg aria-hidden="true" viewBox="0 0 24 24" class="icon icon--big"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5M8.5 11h5"/></svg>';

// ===== Telegram =====
// initData не пустой только внутри Telegram — так понимаем, где открыт сайт.
// Цвета шапки и фона Telegram красим под дизайн; в старых клиентах этих методов нет.
const tg = window.Telegram ? window.Telegram.WebApp : null;
const inTelegram = Boolean(tg && tg.initData);
if (inTelegram) {
  tg.ready();
  tg.expand();
  try {
    if (tg.isVersionAtLeast("6.1")) {
      tg.setHeaderColor("#C9D6FF");
      tg.setBackgroundColor("#FBFAFF");
    }
  } catch (e) { /* старый клиент — оставляем цвета Telegram */ }
}

// ===== Состояние =====
// PRODUCTS — товары из data.json. view — открытый экран: "catalog" или "search".
// pendingCategory — выбор в шторке, применяется только по кнопке «Показать модели».
let PRODUCTS = [];
// Порядок категорий из data.json (поле "categories"). По нему рисуются чипсы.
let CATEGORY_ORDER = [];
let activeCategory = ALL;
let pendingCategory = ALL;
let view = "catalog";
let loaded = false;
let catalogScroll = 0;
// id товара, открытого в окне подробностей; null — окно закрыто.
let openProductId = null;
// Вид плиток: "grid" — две в ряд, "wide" — одна крупная. Запоминается между заходами.
let layout = loadLayout();

// Ссылки на элементы страницы, чтобы не искать их при каждой перерисовке.
const els = {
  catalogView: document.getElementById("catalogView"),
  searchView: document.getElementById("searchView"),
  chips: document.getElementById("chips"),
  grid: document.getElementById("grid"),
  layoutBtns: document.querySelectorAll('[data-action="set-layout"]'),
  errorState: document.getElementById("errorState"),
  searchInput: document.getElementById("searchInput"),
  clearSearch: document.querySelector('[data-action="clear-search"]'),
  searchBody: document.getElementById("searchBody"),
  sheet: document.getElementById("sheet"),
  sheetChips: document.getElementById("sheetChips"),
  productSheet: document.getElementById("productSheet"),
  productInfo: document.getElementById("productInfo"),
  productFoot: document.getElementById("productFoot"),
};

// ===== Вспомогательные функции =====

/**
 * Ищет товар по id.
 * @param {number} id
 * @returns {object|undefined} товар или undefined, если такого нет
 */
function findProduct(id) {
  return PRODUCTS.find(p => p.id === id);
}

/**
 * Экранирует текст перед вставкой в HTML.
 * Данные приходят из data.json, который правится руками, — защищаемся от случайных < и &.
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

/**
 * Форматирует цену в рублях с пробелами между разрядами: 1490 → «1 490 ₽».
 * @param {number} n
 * @returns {string}
 */
function formatPrice(n) {
  return new Intl.NumberFormat("ru-RU").format(n) + " ₽";
}

/**
 * Выбирает форму слова по числу: 1 модель, 2 модели, 5 моделей.
 * 11–14 — особый случай русского языка, там всегда третья форма.
 * @param {number} n
 * @param {[string, string, string]} forms
 * @returns {string}
 */
function plural(n, forms) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

/**
 * Приводит строку к виду для поиска: нижний регистр и «ё» как «е».
 * Длина строки не меняется — это важно для подсветки совпадения.
 * @param {string} str
 * @returns {string}
 */
function normalize(str) {
  return String(str).toLowerCase().replace(/ё/g, "е");
}

/**
 * Возвращает HTML названия, где найденная часть обёрнута в <mark>.
 * Если совпадение только в описании — название без подсветки.
 * @param {string} name
 * @param {string} query
 * @returns {string}
 */
function highlight(name, query) {
  const i = normalize(name).indexOf(normalize(query));
  if (!query || i === -1) return escapeHtml(name);
  return escapeHtml(name.slice(0, i))
    + "<mark>" + escapeHtml(name.slice(i, i + query.length)) + "</mark>"
    + escapeHtml(name.slice(i + query.length));
}

/**
 * Пастельная подложка для товара: цвета чередуются по id.
 * @param {object} p товар
 * @returns {string} значение CSS background
 */
function tintFor(p) {
  return TINTS[(Math.abs(p.id) - 1 + TINTS.length) % TINTS.length];
}

/**
 * Список категорий для чипсов, первым — «Все».
 * Порядок — как в поле "categories" в data.json. Категории без товаров скрываем,
 * чтобы покупатель не открыл пустой раздел.
 * Если у товара категория, которой нет в списке (опечатка или забыли добавить),
 * она всё равно появится — в конце, чтобы товар не пропал из фильтра.
 * @returns {string[]}
 */
function categories() {
  const used = new Set(PRODUCTS.map(p => p.category).filter(Boolean));
  const ordered = CATEGORY_ORDER.filter(c => used.has(c));
  const extra = [...used].filter(c => !CATEGORY_ORDER.includes(c));
  return [ALL, ...ordered, ...extra];
}

/**
 * Короткая вибрация в Telegram. В браузере ничего не делает.
 * @param {"light"|"medium"} style
 */
function haptic(style) {
  if (inTelegram && tg.HapticFeedback) tg.HapticFeedback.impactOccurred(style);
}

// ===== Ссылки на посты =====

/**
 * Ссылка на пост товара: https://t.me/<CHANNEL>/<номер из поля "post">.
 * Номер можно записать числом или строкой из цифр — ИИ и люди путают кавычки.
 * Нет номера или 0 — возвращаем "", кнопка станет неактивной.
 * @param {object} p товар
 * @returns {string}
 */
function linkFor(p) {
  const post = String(p.post ?? "").trim();
  if (/^[1-9]\d*$/.test(post)) return `https://t.me/${CHANNEL}/${post}`;
  console.warn(`data.json: у товара ${p.id} нет номера поста в поле "post"`);
  return "";
}

/**
 * HTML кнопки «Перейти» к посту. Это настоящая <a>: в браузере открывается сама,
 * а в Telegram клик перехватывается и пост открывается внутри Telegram (см. openLink).
 * Без ссылки рисуем ту же кнопку бледной и некликабельной, чтобы карточки стояли ровно.
 * @param {object} p товар
 * @param {"card"|"product"|"row"} place где кнопка: в карточке, в окне товара или в строке поиска
 * @returns {string}
 */
function linkBtnHtml(p, place) {
  const url = linkFor(p);
  const cls = place === "row" ? "add-btn" : "buy-btn";
  const text = place === "row" ? "" : `<span>${place === "product" ? "Перейти к посту" : "Перейти"}</span>`;
  const aria = `Перейти к посту о «${escapeHtml(p.name)}»`;
  if (!url) return `<span class="${cls} is-off" aria-disabled="true" aria-label="${aria}">${ICON_TG}${text}</span>`;
  return `<a class="${cls}" href="${escapeHtml(url)}" target="_blank" rel="noopener"
             data-action="open-link" aria-label="${aria}">${ICON_TG}${text}</a>`;
}

/**
 * Открывает ссылку внутри Telegram: t.me — родным способом (пост или чат откроется в приложении),
 * остальные — во встроенном браузере. В обычном браузере сюда не попадаем: работает сама <a>.
 * @param {string} url
 */
function openLink(url) {
  haptic("light");
  if (/^https:\/\/t\.me\//i.test(url)) {
    tg.openTelegramLink(url);
    // На телефоне каталог лежит поверх канала, и пост прокручивается под ним.
    // Свернуть приложение из кода нельзя, поэтому закрываем его, чтобы пост было видно.
    // На компьютере каталог — отдельное окно, а закрытие там отменяет переход к посту в том же канале,
    // поэтому закрываем только на iOS и Android. Пауза — чтобы Telegram успел начать переход.
    if (tg.platform === "ios" || tg.platform === "android") setTimeout(() => tg.close(), 300);
  } else {
    tg.openLink(url);
  }
}

// ===== Вид плиток =====

/**
 * Читает сохранённый вид плиток. Любое неизвестное значение и ошибка хранилища — две в ряд.
 * @returns {"grid"|"wide"}
 */
function loadLayout() {
  try {
    return localStorage.getItem("layout") === "wide" ? "wide" : "grid";
  } catch (e) {
    return "grid";
  }
}

/**
 * Применяет вид к сетке и подсвечивает выбранную кнопку переключателя.
 * aria-pressed одновременно красит кнопку (через CSS) и сообщает выбор экранному диктору.
 */
function renderLayout() {
  els.grid.classList.toggle("grid--wide", layout === "wide");
  els.layoutBtns.forEach(btn => btn.setAttribute("aria-pressed", String(btn.dataset.layout === layout)));
}

/**
 * Ставит вид плиток и сохраняет выбор. Повторное нажатие на уже выбранный вид ничего не делает.
 * Ошибку хранилища глушим: вид просто не запомнится.
 * @param {"grid"|"wide"} value
 */
function setLayout(value) {
  if (value === layout || (value !== "grid" && value !== "wide")) return;
  layout = value;
  try { localStorage.setItem("layout", layout); } catch (e) { /* без хранилища */ }
  renderLayout();
  haptic("light");
}

// ===== Отрисовка: каталог =====

/** Скелетоны на время загрузки data.json: серые чипсы и 4 пустые карточки. */
function renderSkeleton() {
  els.chips.innerHTML = [58, 92, 90, 76]
    .map(w => `<div class="skeleton-chip" style="width:${w}px" aria-hidden="true"></div>`).join("");

  const card = `
    <div class="card" aria-hidden="true">
      <div class="card-img skeleton" style="border-radius:16px"></div>
      <div class="skeleton" style="width:70%;height:14px"></div>
      <div class="skeleton skeleton--light" style="width:92%;height:10px"></div>
      <div class="skeleton skeleton--light" style="width:60%;height:10px"></div>
      <div class="card-foot">
        <div class="skeleton" style="width:100%;height:44px;border-radius:14px"></div>
      </div>
    </div>`;
  els.grid.innerHTML = card.repeat(4);
}

/**
 * Рисует ряд категорий: кнопка шторки + чипсы.
 * Новая категория в data.json появится здесь сама.
 */
function renderChips() {
  const filter = `<button class="chip chip--filter" data-action="open-sheet" aria-label="Все категории">${ICON_FILTER}</button>`;
  const chips = categories().map(c => `
    <button class="chip ${c === activeCategory ? "chip--active" : ""}"
            data-action="category" data-category="${escapeHtml(c)}"
            aria-pressed="${c === activeCategory}">${escapeHtml(c)}</button>`).join("");
  els.chips.innerHTML = filter + chips;
}

/**
 * Цена с подписью после косой черты: «780 ₽ / набор» или «210 ₽ / 1 модель».
 * Подпись берётся из поля "set" (true — набор, false — одна модель).
 * Поля нет или там не true/false — только цена, чтобы не показать неправду.
 * @param {object} p товар
 * @returns {string} HTML цены
 */
function priceHtml(p) {
  const unit = p.set === true ? "набор" : p.set === false ? "1 модель" : "";
  return formatPrice(p.price) + (unit ? `<span class="price-unit"> / ${unit}</span>` : "");
}

/**
 * HTML карточки: фото, название, цена, описание и кнопка «Перейти».
 * Окно товара открывается только по клику на фото.
 * Внизу всегда кнопка высотой 44px, поэтому карточки в ряду стоят ровно.
 * @param {object} p товар
 * @returns {string}
 */
function cardHtml(p) {
  const name = escapeHtml(p.name);
  return `
    <article class="card" data-id="${p.id}">
      <button class="card-img" style="background:${tintFor(p)}" data-action="open-product" data-id="${p.id}"
              aria-label="Подробнее о «${name}»">
        <img src="${escapeHtml(p.image)}" alt="" loading="lazy">
        ${p.category ? `<span class="card-tag">${escapeHtml(p.category)}</span>` : ""}
      </button>
      <div class="card-body">
        <div class="card-text">
          <div class="card-head">
            <span class="card-name">${name}</span>
            <span class="price">${priceHtml(p)}</span>
          </div>
          <span class="card-desc">${escapeHtml(p.description)}</span>
        </div>
        <div class="card-foot">${linkBtnHtml(p, "card")}</div>
      </div>
    </article>`;
}

/** Рисует сетку товаров выбранной категории. */
function renderGrid() {
  const list = activeCategory === ALL
    ? PRODUCTS
    : PRODUCTS.filter(p => p.category === activeCategory);
  els.grid.innerHTML = list.map(cardHtml).join("");
}

// ===== Отрисовка: поиск =====

/**
 * HTML строки результата поиска: фото слева, текст, справа кнопка-ссылка на пост.
 * @param {object} p товар
 * @param {string} query строка поиска для подсветки
 * @returns {string}
 */
function rowHtml(p, query) {
  return `
    <article class="row" data-id="${p.id}">
      <button class="row-img" style="background:${tintFor(p)}" data-action="open-product" data-id="${p.id}"
              aria-label="Подробнее о «${escapeHtml(p.name)}»">
        <img src="${escapeHtml(p.image)}" alt="" loading="lazy">
      </button>
      <div class="row-text">
        <span class="row-name">${highlight(p.name, query)}</span>
        <span class="row-desc">${escapeHtml(p.description)}</span>
        <span class="price">${priceHtml(p)}</span>
      </div>
      ${linkBtnHtml(p, "row")}
    </article>`;
}

/**
 * Рисует результаты поиска. Ищем по названию и описанию.
 * Пустая строка — подсказка, нет совпадений — экран «Ничего не нашлось».
 */
function renderSearch() {
  const query = els.searchInput.value.trim();
  els.clearSearch.hidden = !els.searchInput.value;

  if (!query) {
    els.searchBody.innerHTML = `<p class="hint">Введите название или описание модели</p>`;
    return;
  }

  const q = normalize(query);
  const found = PRODUCTS.filter(p => normalize(p.name).includes(q) || normalize(p.description).includes(q));

  if (found.length === 0) {
    els.searchBody.innerHTML = `
      <div class="state">
        <div class="state-icon">${ICON_SEARCH_BIG}</div>
        <h2 class="state-title">Ничего не нашлось</h2>
        <p class="state-text">Попробуйте другое слово или откройте весь каталог</p>
        <button class="btn-dark" data-action="back">Весь каталог</button>
      </div>`;
    return;
  }

  const word = plural(found.length, ["модель", "модели", "моделей"]);
  els.searchBody.innerHTML = `
    <span class="found">Найдено: ${found.length} ${word}</span>
    <div class="rows">${found.map(p => rowHtml(p, query)).join("")}</div>`;
}

/** Перерисовывает каталог и, если открыт, поиск. */
function renderAll() {
  if (!loaded) return;
  renderChips();
  renderGrid();
  if (view === "search") renderSearch();
}

// ===== Экраны и навигация =====

/**
 * Переключает экран. Позицию прокрутки каталога запоминаем,
 * чтобы после поиска вернуться туда же.
 * @param {"catalog"|"search"} name
 */
function showView(name) {
  if (view === "catalog") catalogScroll = window.scrollY;
  view = name;

  els.catalogView.hidden = name !== "catalog";
  els.searchView.hidden = name !== "search";

  renderAll();

  if (name === "catalog") window.scrollTo(0, catalogScroll);
  else window.scrollTo(0, 0);
  if (name === "search") els.searchInput.focus();

  updateBackButton();
}

/**
 * Кнопка «Назад» в шапке Telegram: видна везде, кроме главного экрана каталога.
 */
function updateBackButton() {
  if (!inTelegram) return;
  if (view !== "catalog" || !els.sheet.hidden || openProductId !== null) tg.BackButton.show();
  else tg.BackButton.hide();
}

/** Шаг назад: сначала закрываем окно товара, потом шторку, потом возвращаемся в каталог. */
function goBack() {
  if (openProductId !== null) closeProduct();
  else if (!els.sheet.hidden) closeSheet();
  else if (view !== "catalog") showView("catalog");
}

// ===== Шторка категорий =====

/** Рисует чипсы в шторке, отмечая выбранный, но ещё не применённый пункт. */
function renderSheetChips() {
  els.sheetChips.innerHTML = categories().map(c => `
    <button class="chip chip--soft ${c === pendingCategory ? "chip--active" : ""}"
            data-action="sheet-category" data-category="${escapeHtml(c)}"
            aria-pressed="${c === pendingCategory}">${escapeHtml(c)}</button>`).join("");
}

/** Открывает шторку, начиная с текущей категории. */
function openSheet() {
  pendingCategory = activeCategory;
  renderSheetChips();
  els.sheet.hidden = false;
  updateBackButton();
}

/** Закрывает шторку без применения выбора. */
function closeSheet() {
  els.sheet.hidden = true;
  updateBackButton();
}

/**
 * Применяет категорию из шторки и прокручивает ряд чипсов к ней,
 * чтобы выбранная категория была видна, даже если она в конце списка.
 */
function applyCategory() {
  activeCategory = pendingCategory;
  closeSheet();
  renderAll();
  const active = els.chips.querySelector(".chip--active");
  if (active) active.scrollIntoView({ inline: "center", block: "nearest" });
}

// ===== Окно товара =====

/**
 * Открывает окно с полной информацией о товаре.
 * @param {number} id
 */
function openProduct(id) {
  const p = findProduct(id);
  if (!p) return;
  openProductId = id;

  els.productInfo.innerHTML = `
    <div class="product-img" style="background:${tintFor(p)}">
      <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}">
    </div>
    ${p.category ? `<span class="product-cat">${escapeHtml(p.category)}</span>` : ""}
    <div class="product-head">
      <h2 class="product-title" id="productTitle">${escapeHtml(p.name)}</h2>
      <span class="product-price">${priceHtml(p)}</span>
    </div>
    <p class="product-desc">${escapeHtml(p.description)}</p>`;
  els.productFoot.innerHTML = linkBtnHtml(p, "product");

  els.productSheet.hidden = false;
  // Длинное описание могли прокрутить в прошлый раз — начинаем сверху.
  els.productSheet.querySelector(".sheet").scrollTop = 0;
  updateBackButton();
}

/** Закрывает окно товара. */
function closeProduct() {
  openProductId = null;
  els.productSheet.hidden = true;
  updateBackButton();
}

// ===== События =====
// Один обработчик на всю страницу: кнопки помечены data-action.
// Так клики работают и после перерисовки, без повторной подписки.
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const id = Number(el.dataset.id);

  switch (el.dataset.action) {
    case "open-link":
      // В браузере ссылка открывается сама; в Telegram — через его методы, иначе пост не откроется в приложении.
      if (inTelegram) { e.preventDefault(); openLink(el.href); }
      break;
    case "category":       activeCategory = el.dataset.category; renderAll(); break;
    case "open-sheet":     openSheet(); break;
    case "sheet-category": pendingCategory = el.dataset.category; renderSheetChips(); break;
    case "apply-category": applyCategory(); break;
    case "close-sheet":    closeSheet(); break;
    case "set-layout":     setLayout(el.dataset.layout); break;
    case "open-product":   openProduct(id); break;
    case "close-product":  closeProduct(); break;
    case "open-search":    showView("search"); break;
    case "clear-search":   els.searchInput.value = ""; renderSearch(); els.searchInput.focus(); break;
    case "back":           goBack(); break;
    case "reload":         window.location.reload(); break;
  }
});

// Поиск обновляется на каждый ввод символа.
els.searchInput.addEventListener("input", renderSearch);

// Клик по затемнению вокруг шторки закрывает её; клик внутри шторки — нет.
els.sheet.addEventListener("click", (e) => {
  if (e.target === els.sheet) closeSheet();
});

// Так же закрывается окно товара — кликом по затемнению вокруг.
els.productSheet.addEventListener("click", (e) => {
  if (e.target === els.productSheet) closeProduct();
});

// Escape закрывает окно товара или шторку — удобно на компьютере.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (openProductId !== null) closeProduct();
  else if (!els.sheet.hidden) closeSheet();
});

// Системная кнопка «Назад» в Telegram подписывается один раз.
if (inTelegram) tg.BackButton.onClick(goBack);

// ===== Загрузка каталога =====

/**
 * Загружает каталог из data.json: { "categories": [...], "products": [...] }.
 * Старый формат (просто массив товаров) тоже понимаем — тогда порядок категорий берётся из товаров.
 * cache: "no-cache" — чтобы после правки файла на GitHub не показывалась старая версия.
 * Товары без id, названия или цены отбрасываем, чтобы одна опечатка не ломала весь каталог.
 * Повторяющийся id — ошибка в данных: оставляем первый товар, а про второй пишем в консоль.
 * @returns {Promise<{categories: string[], products: object[]}>}
 * @throws {Error} если файл не найден или в нём нет списка товаров
 */
async function loadCatalog() {
  const res = await fetch("data.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`data.json: HTTP ${res.status}`);
  const data = await res.json();

  const list = Array.isArray(data) ? data : data.products;
  if (!Array.isArray(list)) throw new Error('В data.json нет списка "products"');
  const order = Array.isArray(data.categories) ? data.categories.filter(c => typeof c === "string") : [];

  const seen = new Set();
  const products = list
    .filter(p => Number.isInteger(p.id) && p.name && Number.isFinite(p.price))
    .filter(p => {
      if (seen.has(p.id)) { console.warn(`data.json: id ${p.id} повторяется, товар «${p.name}» пропущен`); return false; }
      seen.add(p.id);
      return true;
    })
    .map(p => ({ description: "", category: "", image: "", post: 0, ...p }));

  return { categories: order, products };
}

/**
 * Старт: скелетоны, загрузка товаров, отрисовка.
 * Если data.json не загрузился (нет интернета, file:// без сервера, опечатка в JSON),
 * показываем экран ошибки с кнопкой «Обновить».
 */
async function init() {
  // Вид ставим до скелетонов, чтобы они сразу были нужного размера.
  renderLayout();
  renderSkeleton();
  try {
    const catalog = await loadCatalog();
    PRODUCTS = catalog.products;
    CATEGORY_ORDER = catalog.categories;
    loaded = true;
    els.grid.removeAttribute("aria-busy");
    renderAll();
  } catch (e) {
    console.error(e);
    els.chips.innerHTML = "";
    els.grid.hidden = true;
    els.errorState.hidden = false;
  }
}

init();
