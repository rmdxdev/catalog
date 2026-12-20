// ===== Настройки =====
// Ник продавца без @: на него уйдёт заказ сообщением.
// Замени на свой перед публикацией.
const SELLER_USERNAME = "your_username";

// Сколько миллисекунд висит всплывашка «… в корзине».
const TOAST_MS = 2500;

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
const ICON_PLUS = '<svg aria-hidden="true" viewBox="0 0 24 24" class="icon"><path d="M12 5v14M5 12h14"/></svg>';
const ICON_FILTER = '<svg aria-hidden="true" viewBox="0 0 24 24" class="icon icon--sm"><path d="M4 7h16M7 12h10M10 17h4"/></svg>';
// Иконки кнопки вида: показываем тот вид, на который переключит нажатие.
const ICON_LAYOUT_WIDE = '<svg aria-hidden="true" viewBox="0 0 24 24" class="icon"><rect x="4" y="4" width="16" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/></svg>';
const ICON_LAYOUT_GRID = '<svg aria-hidden="true" viewBox="0 0 24 24" class="icon"><rect x="4" y="4" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2"/></svg>';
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
// PRODUCTS — товары из data.json, cart — { idТовара: количество }.
// view — открытый экран: "catalog", "search" или "cart".
// pendingCategory — выбор в шторке, применяется только по кнопке «Показать модели».
let PRODUCTS = [];
let cart = {};
let activeCategory = ALL;
let pendingCategory = ALL;
let view = "catalog";
let loaded = false;
let catalogScroll = 0;
let toastTimer = null;
// Вид плиток: "grid" — две в ряд, "wide" — одна крупная. Запоминается между заходами.
let layout = loadLayout();

// Ссылки на элементы страницы, чтобы не искать их при каждой перерисовке.
const els = {
  app: document.querySelector(".app"),
  catalogView: document.getElementById("catalogView"),
  searchView: document.getElementById("searchView"),
  cartView: document.getElementById("cartView"),
  chips: document.getElementById("chips"),
  grid: document.getElementById("grid"),
  layoutBtn: document.getElementById("layoutBtn"),
  errorState: document.getElementById("errorState"),
  searchInput: document.getElementById("searchInput"),
  clearSearch: document.querySelector('[data-action="clear-search"]'),
  searchBody: document.getElementById("searchBody"),
  cartFilled: document.getElementById("cartFilled"),
  cartEmpty: document.getElementById("cartEmpty"),
  cartItems: document.getElementById("cartItems"),
  cartSummary: document.getElementById("cartSummary"),
  clearCartBtn: document.getElementById("clearCartBtn"),
  cartBar: document.getElementById("cartBar"),
  cartBarBtn: document.getElementById("cartBarBtn"),
  orderBar: document.getElementById("orderBar"),
  orderBtn: document.getElementById("orderBtn"),
  toast: document.getElementById("toast"),
  toastText: document.getElementById("toastText"),
  sheet: document.getElementById("sheet"),
  sheetChips: document.getElementById("sheetChips"),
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
 * Форматирует цену с пробелами между разрядами: 180000 → «180 000 сум».
 * @param {number} n
 * @returns {string}
 */
function formatPrice(n) {
  return new Intl.NumberFormat("ru-RU").format(n) + " сум";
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
 * Список категорий в порядке появления в data.json, первым — «Все».
 * @returns {string[]}
 */
function categories() {
  return [ALL, ...new Set(PRODUCTS.map(p => p.category).filter(Boolean))];
}

/** @returns {number} общее количество штук в корзине */
function cartCount() {
  return Object.values(cart).reduce((sum, qty) => sum + qty, 0);
}

/** @returns {number} сумма корзины */
function cartTotal() {
  return Object.entries(cart).reduce(
    (sum, [id, qty]) => sum + findProduct(Number(id)).price * qty, 0
  );
}

/**
 * Короткая вибрация в Telegram. В браузере ничего не делает.
 * @param {"light"|"medium"} style
 */
function haptic(style) {
  if (inTelegram && tg.HapticFeedback) tg.HapticFeedback.impactOccurred(style);
}

// ===== Хранение корзины =====

/**
 * Загружает корзину из localStorage.
 * Товары, которых уже нет в каталоге, отбрасываем, чтобы не сломать сумму.
 * В приватном режиме доступ к хранилищу кидает ошибку — тогда начинаем с пустой корзины.
 * @returns {Object<string, number>}
 */
function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem("cart") || "{}");
    const result = {};
    for (const [id, qty] of Object.entries(saved)) {
      if (findProduct(Number(id)) && Number.isInteger(qty) && qty > 0) result[id] = qty;
    }
    return result;
  } catch (e) {
    return {};
  }
}

/**
 * Сохраняет корзину. Ошибку глушим:
 * без хранилища корзина просто живёт до закрытия страницы.
 */
function saveCart() {
  try {
    localStorage.setItem("cart", JSON.stringify(cart));
  } catch (e) { /* хранилище недоступно — работаем без него */ }
}

/**
 * Меняет количество товара. При нуле товар удаляется из корзины.
 * Первое добавление товара показывает всплывашку «… в корзине».
 * @param {number} id
 * @param {number} delta +1 или -1
 */
function changeQty(id, delta) {
  const product = findProduct(id);
  if (!product) return;

  const before = cart[id] || 0;
  const next = before + delta;
  if (next <= 0) delete cart[id];
  else cart[id] = next;

  saveCart();
  // Обновляем только этот товар: полная перерисовка пересоздаёт <img>, и фото мигают.
  refreshProduct(id);

  if (delta > 0) haptic("light");
  if (before === 0 && delta > 0) showToast(product);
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
 * Применяет вид к сетке и обновляет кнопку.
 * Подпись говорит, что сделает нажатие, — так понятнее для экранного диктора.
 */
function renderLayout() {
  const wide = layout === "wide";
  els.grid.classList.toggle("grid--wide", wide);
  els.layoutBtn.innerHTML = wide ? ICON_LAYOUT_GRID : ICON_LAYOUT_WIDE;
  els.layoutBtn.setAttribute("aria-label", wide ? "Показать по две в ряд" : "Показать по одной в ряд");
}

/** Переключает вид плиток и сохраняет выбор. Ошибку хранилища глушим: вид просто не запомнится. */
function toggleLayout() {
  layout = layout === "wide" ? "grid" : "wide";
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
      <div class="card-foot" style="padding:0">
        <div class="skeleton" style="width:40%;height:14px"></div>
        <div class="skeleton" style="width:44px;height:44px;border-radius:14px"></div>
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
 * Изменяемая часть карточки: текст и низ.
 * Если товар в корзине: цена переезжает под название, а вместо «+» — счётчик на всю ширину.
 * Фото сюда не входит, чтобы при смене количества его не пересоздавать.
 * @param {object} p товар
 * @returns {string}
 */
function cardBodyHtml(p) {
  const qty = cart[p.id] || 0;
  const name = escapeHtml(p.name);
  const price = formatPrice(p.price);

  const foot = qty
    ? `<div class="card-foot">
         <div class="stepper stepper--wide">
           <button data-action="minus" data-id="${p.id}" aria-label="Убрать одну «${name}»">−</button>
           <span class="stepper-count">${qty} шт</span>
           <button data-action="plus" data-id="${p.id}" aria-label="Добавить ещё «${name}»">+</button>
         </div>
       </div>`
    : `<div class="card-foot">
         <span class="price">${price}</span>
         <button class="add-btn" data-action="add" data-id="${p.id}" aria-label="Добавить «${name}» в корзину">${ICON_PLUS}</button>
       </div>`;

  return `
      <div class="card-text">
        <span class="card-name">${name}</span>
        ${qty ? `<span class="price">${price}</span>` : ""}
        <span class="card-desc">${escapeHtml(p.description)}</span>
      </div>
      ${foot}`;
}

/**
 * HTML карточки целиком: фото + изменяемая часть.
 * data-id нужен, чтобы потом найти карточку и обновить только её.
 * @param {object} p товар
 * @returns {string}
 */
function cardHtml(p) {
  const qty = cart[p.id] || 0;
  return `
    <article class="card ${qty ? "card--in-cart" : ""}" data-id="${p.id}">
      <div class="card-img" style="background:${tintFor(p)}">
        <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" loading="lazy">
      </div>
      <div class="card-body">${cardBodyHtml(p)}</div>
    </article>`;
}

/** Рисует сетку товаров выбранной категории. */
function renderGrid() {
  const list = activeCategory === ALL
    ? PRODUCTS
    : PRODUCTS.filter(p => p.category === activeCategory);
  els.grid.innerHTML = list.map(cardHtml).join("");
}

// ===== Отрисовка: строки (поиск и корзина) =====

/**
 * Изменяемая часть строки: текст и справа «+» или счётчик. Без фото — по той же причине, что у карточки.
 * @param {object} p товар
 * @param {string} query строка поиска для подсветки ("" — без подсветки)
 * @returns {string}
 */
function rowBodyHtml(p, query) {
  const qty = cart[p.id] || 0;
  const name = escapeHtml(p.name);

  const control = qty
    ? `<div class="stepper">
         <button data-action="minus" data-id="${p.id}" aria-label="Убрать одну «${name}»">−</button>
         <span class="stepper-count">${qty}</span>
         <button data-action="plus" data-id="${p.id}" aria-label="Добавить ещё «${name}»">+</button>
       </div>`
    : `<button class="add-btn" data-action="add" data-id="${p.id}" aria-label="Добавить «${name}» в корзину">${ICON_PLUS}</button>`;

  return `
      <div class="row-text">
        <span class="row-name">${highlight(p.name, query)}</span>
        <span class="row-desc">${escapeHtml(p.description)}</span>
        <span class="price">${formatPrice(p.price)}</span>
      </div>
      ${control}`;
}

/**
 * HTML строки целиком: фото слева + изменяемая часть.
 * @param {object} p товар
 * @param {string} query строка поиска для подсветки
 * @returns {string}
 */
function rowHtml(p, query) {
  return `
    <article class="row" data-id="${p.id}">
      <div class="row-img" style="background:${tintFor(p)}">
        <img src="${escapeHtml(p.image)}" alt="" loading="lazy">
      </div>
      <div class="row-body">${rowBodyHtml(p, query)}</div>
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

// ===== Отрисовка: корзина =====

/**
 * Рисует корзину: строки товаров и итог.
 */
function renderCart() {
  const entries = Object.entries(cart);
  const isEmpty = entries.length === 0;

  els.cartFilled.hidden = isEmpty;
  els.cartEmpty.hidden = !isEmpty;
  els.clearCartBtn.disabled = isEmpty;
  if (isEmpty) return;

  els.cartItems.innerHTML = entries.map(([id]) => rowHtml(findProduct(Number(id)), "")).join("");
  renderCartSummary();
}

/** Рисует блок итога корзины. Вынесен отдельно, чтобы обновлять его без перерисовки строк. */
function renderCartSummary() {
  const count = cartCount();
  els.cartSummary.innerHTML = `
    <div class="summary-row"><span>Товары, ${count} шт</span><span>${formatPrice(cartTotal())}</span></div>
    <div class="summary-line"></div>
    <div class="summary-total"><span>Итого</span><span>${formatPrice(cartTotal())}</span></div>`;
}

/**
 * Обновляет на экране один товар после смены количества.
 * Меняем только текст и кнопки — фото остаются те же, поэтому не мигают.
 * Карточка в сетке и строка в поиске могут быть скрыты — их тоже обновляем,
 * чтобы при возврате на экран всё было актуально.
 * @param {number} id
 */
function refreshProduct(id) {
  const p = findProduct(id);
  const qty = cart[id] || 0;

  const card = els.grid.querySelector(`.card[data-id="${id}"]`);
  if (card) {
    card.classList.toggle("card--in-cart", qty > 0);
    card.querySelector(".card-body").innerHTML = cardBodyHtml(p);
  }

  const searchRow = els.searchBody.querySelector(`.row[data-id="${id}"]`);
  if (searchRow) {
    searchRow.querySelector(".row-body").innerHTML = rowBodyHtml(p, els.searchInput.value.trim());
  }

  // В корзине: товар с нулём убираем из списка; пустая корзина — экран «Корзина пуста».
  if (view === "cart") {
    const cartRow = els.cartItems.querySelector(`.row[data-id="${id}"]`);
    if (cartCount() === 0) renderCart();
    else if (cartRow && qty === 0) { cartRow.remove(); renderCartSummary(); }
    else if (cartRow) { cartRow.querySelector(".row-body").innerHTML = rowBodyHtml(p, ""); renderCartSummary(); }
  }

  renderBottom();
}

/**
 * Показывает нужную нижнюю кнопку:
 * в каталоге и поиске — «Корзина · N шт», в корзине — «Оформить заказ».
 * Пока каталог не загрузился, кнопок нет.
 */
function renderBottom() {
  const count = cartCount();
  const total = formatPrice(cartTotal());
  const showCartBar = loaded && count > 0 && view !== "cart";
  const showOrderBar = loaded && count > 0 && view === "cart";

  els.cartBar.hidden = !showCartBar;
  els.orderBar.hidden = !showOrderBar;
  els.app.classList.toggle("app--order", showOrderBar);

  els.cartBarBtn.innerHTML = `<span>Корзина · ${count} шт</span><span>${total}</span>`;
  els.orderBtn.textContent = `Оформить заказ · ${total}`;
}

/** Перерисовывает всё, что зависит от корзины и открытого экрана. */
function renderAll() {
  if (!loaded) return;
  renderChips();
  renderGrid();
  if (view === "search") renderSearch();
  if (view === "cart") renderCart();
  renderBottom();
}

// ===== Экраны и навигация =====

/**
 * Переключает экран. Позицию прокрутки каталога запоминаем,
 * чтобы после поиска или корзины вернуться туда же.
 * @param {"catalog"|"search"|"cart"} name
 */
function showView(name) {
  if (view === "catalog") catalogScroll = window.scrollY;
  view = name;

  els.catalogView.hidden = name !== "catalog";
  els.searchView.hidden = name !== "search";
  els.cartView.hidden = name !== "cart";
  if (name === "cart") hideToast();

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
  if (view !== "catalog" || !els.sheet.hidden) tg.BackButton.show();
  else tg.BackButton.hide();
}

/** Шаг назад: сначала закрываем шторку, потом возвращаемся в каталог. */
function goBack() {
  if (!els.sheet.hidden) closeSheet();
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

/** Открывает шторку, начиная с текущей категории. Всплывашку прячем, чтобы не висела поверх. */
function openSheet() {
  hideToast();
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

// ===== Всплывашка =====

/**
 * Показывает «Название в корзине» на TOAST_MS миллисекунд.
 * Таймер перезапускается, если товары добавляют подряд.
 * @param {object} product
 */
function showToast(product) {
  if (view === "cart") return;
  els.toastText.textContent = `${product.name} в корзине`;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, TOAST_MS);
}

/** Прячет всплывашку. */
function hideToast() {
  clearTimeout(toastTimer);
  els.toast.hidden = true;
}

// ===== Заказ =====

/**
 * Очищает корзину. В Telegram сначала спрашивает подтверждение родным окном,
 * в браузере чистит сразу.
 */
function clearCart() {
  const doClear = () => {
    cart = {};
    saveCart();
    renderAll();
  };
  const question = "Убрать все товары из корзины?";
  if (inTelegram && tg.isVersionAtLeast("6.2")) {
    tg.showConfirm(question, ok => { if (ok) doClear(); });
  } else {
    // В браузере чистим сразу: системный confirm в некоторых встроенных окнах не показывается.
    doClear();
  }
}

/**
 * Собирает текст заказа и открывает чат с продавцом с готовым сообщением.
 * Бэкенд не нужен: покупатель сам нажимает «Отправить».
 * Если старый клиент не подставит текст, чат всё равно откроется.
 */
function sendOrder() {
  if (cartCount() === 0) return;
  if (SELLER_USERNAME === "your_username") {
    console.warn("Укажи свой ник в SELLER_USERNAME в начале app.js");
  }

  const lines = Object.entries(cart).map(([id, qty], i) => {
    const p = findProduct(Number(id));
    return `${i + 1}. ${p.name} × ${qty} = ${formatPrice(p.price * qty)}`;
  });
  const parts = ["Здравствуйте! Хочу заказать:", ...lines, "", `Итого: ${formatPrice(cartTotal())}`];

  const url = `https://t.me/${SELLER_USERNAME}?text=${encodeURIComponent(parts.join("\n"))}`;
  if (inTelegram) {
    tg.openTelegramLink(url);
  } else {
    // Вне Telegram открываем ссылку через временный <a>: window.open часто блокируется.
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    a.click();
  }
}

// ===== События =====
// Один обработчик на всю страницу: кнопки помечены data-action.
// Так клики работают и после перерисовки, без повторной подписки.
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const id = Number(el.dataset.id);

  switch (el.dataset.action) {
    case "add":
    case "plus":           changeQty(id, 1); break;
    case "minus":          changeQty(id, -1); break;
    case "category":       activeCategory = el.dataset.category; renderAll(); break;
    case "open-sheet":     openSheet(); break;
    case "sheet-category": pendingCategory = el.dataset.category; renderSheetChips(); break;
    case "apply-category": applyCategory(); break;
    case "close-sheet":    closeSheet(); break;
    case "toggle-layout":  toggleLayout(); break;
    case "open-search":    showView("search"); break;
    case "clear-search":   els.searchInput.value = ""; renderSearch(); els.searchInput.focus(); break;
    case "open-cart":      showView("cart"); break;
    case "back":           goBack(); break;
    case "clear-cart":     clearCart(); break;
    case "order":          sendOrder(); break;
    case "reload":         window.location.reload(); break;
  }
});

// Поиск обновляется на каждый ввод символа.
els.searchInput.addEventListener("input", renderSearch);

// Клик по затемнению вокруг шторки закрывает её; клик внутри шторки — нет.
els.sheet.addEventListener("click", (e) => {
  if (e.target === els.sheet) closeSheet();
});

// Escape закрывает шторку — удобно на компьютере.
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !els.sheet.hidden) closeSheet();
});

// Системная кнопка «Назад» в Telegram подписывается один раз.
if (inTelegram) tg.BackButton.onClick(goBack);

// ===== Загрузка каталога =====

/**
 * Загружает товары из data.json.
 * cache: "no-cache" — чтобы после правки файла на GitHub не показывалась старая версия.
 * Товары без id, названия или цены отбрасываем, чтобы одна опечатка не ломала весь каталог.
 * @returns {Promise<object[]>}
 * @throws {Error} если файл не найден или в нём не массив
 */
async function loadProducts() {
  const res = await fetch("data.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`data.json: HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data)) throw new Error("data.json должен быть массивом товаров");

  return data
    .filter(p => Number.isInteger(p.id) && p.name && Number.isFinite(p.price))
    .map(p => ({ description: "", category: "", image: "", ...p }));
}

/**
 * Старт: скелетоны, загрузка товаров, корзина из хранилища, отрисовка.
 * Если data.json не загрузился (нет интернета, file:// без сервера, опечатка в JSON),
 * показываем экран ошибки с кнопкой «Обновить».
 */
async function init() {
  // Вид ставим до скелетонов, чтобы они сразу были нужного размера.
  renderLayout();
  renderSkeleton();
  try {
    PRODUCTS = await loadProducts();
    cart = loadCart();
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
