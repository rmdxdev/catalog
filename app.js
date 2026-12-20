// ===== Настройки =====
// Ник продавца без @: на него уйдёт заказ сообщением.
// Замени на свой перед публикацией.
const SELLER_USERNAME = "your_username";

// Тестовые товары. Потом заменим на загрузку из Google Таблицы (CSV).
// Фото лежат в папке images/ рядом с index.html: shop1.webp … shop12.webp.
// Путь относительный, поэтому работает и локально, и на GitHub Pages.
const PRODUCTS = [
  { id: 1,  name: "Беспроводные наушники", category: "Электроника", price: 350000 },
  { id: 2,  name: "Умные часы",            category: "Электроника", price: 620000 },
  { id: 3,  name: "Портативная колонка",   category: "Электроника", price: 280000 },
  { id: 4,  name: "Худи оверсайз",         category: "Одежда",      price: 240000 },
  { id: 5,  name: "Футболка базовая",      category: "Одежда",      price: 95000 },
  { id: 6,  name: "Кепка",                 category: "Одежда",      price: 70000 },
  { id: 7,  name: "Настольная лампа",      category: "Дом",         price: 180000 },
  { id: 8,  name: "Кружка керамическая",   category: "Дом",         price: 45000 },
  { id: 9,  name: "Плед",                  category: "Дом",         price: 210000 },
  { id: 10, name: "Рюкзак городской",      category: "Аксессуары",  price: 330000 },
  { id: 11, name: "Солнцезащитные очки",   category: "Аксессуары",  price: 150000 },
  { id: 12, name: "Кошелёк кожаный",       category: "Аксессуары",  price: 120000 },
].map(p => ({ ...p, image: `images/shop${p.id}.webp` }));

// ===== Telegram =====
// tg есть, если SDK загрузился; initData не пустой только внутри Telegram.
// По нему понимаем, где открыт сайт. ready() убирает загрузчик, expand() раскрывает окно.
const tg = window.Telegram ? window.Telegram.WebApp : null;
const inTelegram = Boolean(tg && tg.initData);
if (inTelegram) {
  tg.ready();
  tg.expand();
}

// ===== Состояние =====
// cart — { idТовара: количество }, activeCategory — выбранный фильтр.
// isCartOpen нужен главной кнопке Telegram: открыть корзину или оформить заказ.
let cart = loadCart();
let activeCategory = "Все";
let isCartOpen = false;

// Ссылки на элементы страницы, чтобы не искать их при каждой перерисовке.
const els = {
  chips: document.getElementById("chips"),
  grid: document.getElementById("grid"),
  cartCount: document.getElementById("cartCount"),
  floatBar: document.getElementById("floatBar"),
  overlay: document.getElementById("overlay"),
  cartBody: document.getElementById("cartBody"),
};

/**
 * Ищет товар по id.
 * @param {number} id
 * @returns {object|undefined} товар или undefined, если такого нет
 */
function findProduct(id) {
  return PRODUCTS.find(p => p.id === id);
}

/**
 * Загружает корзину из localStorage.
 * В приватном режиме и некоторых webview доступ кидает ошибку — тогда корзина пустая.
 * Товары, которых уже нет в каталоге, отбрасываем, чтобы не сломать сумму.
 * @returns {Object<string, number>} корзина { id: количество }
 */
function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem("cart") || "{}");
    const result = {};
    for (const [id, qty] of Object.entries(saved)) {
      if (findProduct(Number(id)) && qty > 0) result[id] = qty;
    }
    return result;
  } catch (e) {
    return {};
  }
}

/**
 * Сохраняет корзину в localStorage.
 * Ошибку глушим: без сохранения корзина просто живёт до закрытия страницы.
 */
function saveCart() {
  try {
    localStorage.setItem("cart", JSON.stringify(cart));
  } catch (e) { /* хранилище недоступно — работаем без него */ }
}

/**
 * Экранирует текст перед вставкой в HTML.
 * Сейчас данные наши, но потом они придут из таблицы — защищаемся заранее.
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

/**
 * Форматирует цену с пробелами между разрядами: 350000 → «350 000 сум».
 * @param {number} n
 * @returns {string}
 */
function formatPrice(n) {
  return new Intl.NumberFormat("ru-RU").format(n) + " сум";
}

/**
 * Считает общее количество товаров в корзине.
 * @returns {number}
 */
function cartCount() {
  return Object.values(cart).reduce((sum, qty) => sum + qty, 0);
}

/**
 * Считает сумму корзины.
 * @returns {number}
 */
function cartTotal() {
  return Object.entries(cart).reduce(
    (sum, [id, qty]) => sum + findProduct(Number(id)).price * qty, 0
  );
}

/**
 * Меняет количество товара в корзине. При нуле товар удаляется.
 * При добавлении в Telegram даём лёгкую вибрацию — так нажатие ощущается.
 * @param {number} id
 * @param {number} delta +1 или -1
 */
function changeQty(id, delta) {
  const next = (cart[id] || 0) + delta;
  if (next <= 0) delete cart[id];
  else cart[id] = next;

  saveCart();
  render();

  if (delta > 0 && inTelegram && tg.HapticFeedback) {
    tg.HapticFeedback.impactOccurred("light");
  }
}

/**
 * Возвращает HTML счётчика «− N +» для товара.
 * @param {number} id
 * @param {number} qty
 * @returns {string}
 */
function stepperHtml(id, qty) {
  return `
    <div class="stepper">
      <button data-action="minus" data-id="${id}">−</button>
      <span>${qty}</span>
      <button data-action="plus" data-id="${id}">+</button>
    </div>`;
}

/**
 * Рисует кнопки категорий. Список собирается из товаров,
 * поэтому новая категория в данных появится в фильтре сама.
 */
function renderChips() {
  const categories = ["Все", ...new Set(PRODUCTS.map(p => p.category))];
  els.chips.innerHTML = categories.map(c => `
    <button class="chip ${c === activeCategory ? "active" : ""}"
            data-action="category" data-category="${escapeHtml(c)}">${escapeHtml(c)}</button>
  `).join("");
}

/**
 * Рисует карточки товаров выбранной категории.
 * Если товар уже в корзине — вместо «В корзину» показываем счётчик.
 * loading="lazy" грузит фото только при прокрутке до них — быстрее на телефоне.
 */
function renderCatalog() {
  const list = activeCategory === "Все"
    ? PRODUCTS
    : PRODUCTS.filter(p => p.category === activeCategory);

  els.grid.innerHTML = list.map(p => {
    const qty = cart[p.id] || 0;
    const control = qty
      ? stepperHtml(p.id, qty)
      : `<button class="btn" data-action="add" data-id="${p.id}">В корзину</button>`;
    return `
      <article class="card">
        <img src="${p.image}" alt="${escapeHtml(p.name)}" loading="lazy">
        <div class="card-body">
          <div class="name">${escapeHtml(p.name)}</div>
          <div class="price">${formatPrice(p.price)}</div>
          ${control}
        </div>
      </article>`;
  }).join("");
}

/**
 * Рисует содержимое корзины: товары, итог и кнопки.
 * В Telegram кнопку «Оформить» не рисуем — её роль выполняет MainButton.
 */
function renderCart() {
  const entries = Object.entries(cart);
  if (entries.length === 0) {
    els.cartBody.innerHTML = `<div class="empty">Корзина пуста</div>`;
    return;
  }

  const items = entries.map(([id, qty]) => {
    const p = findProduct(Number(id));
    return `
      <div class="cart-item">
        <img src="${p.image}" alt="">
        <div class="info">
          <div>${escapeHtml(p.name)}</div>
          <div class="price">${formatPrice(p.price * qty)}</div>
        </div>
        ${stepperHtml(p.id, qty)}
      </div>`;
  }).join("");

  const orderBtn = inTelegram
    ? ""
    : `<button class="btn" data-action="order">Оформить заказ</button>`;

  els.cartBody.innerHTML = `
    ${items}
    <div class="total"><span>Итого</span><span>${formatPrice(cartTotal())}</span></div>
    <div class="actions">
      ${orderBtn}
      <button class="btn secondary" data-action="clear">Очистить</button>
    </div>`;
}

/**
 * Обновляет счётчик в шапке и нижнюю кнопку.
 * В Telegram — нативная MainButton: при закрытой корзине открывает её, при открытой — оформляет.
 * В браузере — своя плавающая кнопка, скрыта при пустой или открытой корзине.
 */
function updateButtons() {
  const count = cartCount();
  const total = formatPrice(cartTotal());
  els.cartCount.textContent = count;

  if (inTelegram) {
    if (count === 0) {
      tg.MainButton.hide();
      return;
    }
    tg.MainButton.setText(isCartOpen ? `Оформить заказ · ${total}` : `Корзина · ${total}`);
    tg.MainButton.show();
  } else {
    els.floatBar.textContent = `Корзина · ${count} шт · ${total}`;
    els.floatBar.classList.toggle("show", count > 0 && !isCartOpen);
  }
}

/** Перерисовывает всю страницу после любого изменения состояния. */
function render() {
  renderChips();
  renderCatalog();
  renderCart();
  updateButtons();
}

/**
 * Открывает корзину. В Telegram показываем системную кнопку «Назад»,
 * чтобы корзину можно было закрыть привычным жестом.
 */
function openCart() {
  isCartOpen = true;
  els.overlay.classList.add("open");
  if (inTelegram) tg.BackButton.show();
  updateButtons();
}

/** Закрывает корзину и прячет кнопку «Назад» в Telegram. */
function closeCart() {
  isCartOpen = false;
  els.overlay.classList.remove("open");
  if (inTelegram) tg.BackButton.hide();
  updateButtons();
}

/**
 * Собирает текст заказа и открывает чат с продавцом с готовым сообщением.
 * Бэкенд не нужен: покупатель сам нажимает «Отправить».
 * Если старый клиент Telegram не подставит текст, чат всё равно откроется.
 */
function sendOrder() {
  if (cartCount() === 0) return;

  const lines = Object.entries(cart).map(([id, qty], i) => {
    const p = findProduct(Number(id));
    return `${i + 1}. ${p.name} × ${qty} = ${formatPrice(p.price * qty)}`;
  });
  const text = [
    "Здравствуйте! Хочу заказать:",
    ...lines,
    "",
    `Итого: ${formatPrice(cartTotal())}`,
  ].join("\n");

  const url = `https://t.me/${SELLER_USERNAME}?text=${encodeURIComponent(text)}`;
  if (inTelegram) tg.openTelegramLink(url);
  else window.open(url, "_blank");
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
    case "plus":       changeQty(id, 1); break;
    case "minus":      changeQty(id, -1); break;
    case "category":   activeCategory = el.dataset.category; render(); break;
    case "open-cart":  openCart(); break;
    case "close-cart": closeCart(); break;
    case "clear":      cart = {}; saveCart(); render(); break;
    case "order":      sendOrder(); break;
  }
});

// Клик по затемнению вокруг шторки закрывает корзину.
// Проверяем target, чтобы клики внутри самой шторки её не закрывали.
els.overlay.addEventListener("click", (e) => {
  if (e.target === els.overlay) closeCart();
});

// Кнопки Telegram подписываем один раз; их текст и видимость меняет updateButtons().
if (inTelegram) {
  tg.MainButton.onClick(() => (isCartOpen ? sendOrder() : openCart()));
  tg.BackButton.onClick(closeCart);
}

// Первая отрисовка.
render();
