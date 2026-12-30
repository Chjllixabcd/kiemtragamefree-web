(function () {
  // 1. Bỏ qua lệnh gọi thẳng API Epic (xóa 2 lỗi CORS, web tự đọc games.json)
  if (typeof window.fetch === "function") {
    const origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = typeof input === "string" ? input : (input && (input.url || input.href)) || "";
      if (url.includes("epicgames.com/freeGamesPromotions")) {
        return Promise.reject(new TypeError("Skipped direct Epic API"));
      }
      return origFetch(input, init);
    };
  }

  // 2. Tắt đăng ký Service Worker đang thiếu file (xóa lỗi 404 script)
  try {
    if (navigator.serviceWorker && typeof navigator.serviceWorker.register === "function") {
      navigator.serviceWorker.register = function () {
        return Promise.resolve({
          scope: "/",
          active: null,
          installing: null,
          waiting: null,
          update: function () { return Promise.resolve(); },
          unregister: function () { return Promise.resolve(true); },
          addEventListener: function () {},
          removeEventListener: function () {}
        });
      };
    }
  } catch (e) {}

  // 3. Tự tạo nền màu chuyển sắc cho cả 200 nhân vật (không còn lỗi 404 ảnh)
  const palettes = [
    ["#1a103c", "#5b21b6", "#0ea5e9"],
    ["#0f172a", "#0284c7", "#93c5fd"],
    ["#1e1b4b", "#be185d", "#fb7185"],
    ["#064e3b", "#0d9488", "#5eead4"],
    ["#1f1135", "#7c3aed", "#ec4899"],
    ["#172554", "#2563eb", "#38bdf8"],
    ["#3b0764", "#9333ea", "#f472b6"],
    ["#27272a", "#ea580c", "#fbbf24"],
    ["#0c4a6e", "#0891b2", "#67e8f9"],
    ["#31102f", "#e11d48", "#fb923c"]
  ];

  const cache = {};
  function makeEntry(key) {
    if (cache[key]) return cache[key];
    let h = 0;
    for (let i = 0; i < key.length; i++) {
      h = (h * 31 + key.charCodeAt(i)) >>> 0;
    }
    const [c1, c2, c3] = palettes[h % palettes.length];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${c1}"/><stop offset="50%" stop-color="${c2}"/><stop offset="100%" stop-color="${c3}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
    const encoded = encodeURIComponent(svg).replace(/[()']/g, (c) => "%" + c.charCodeAt(0).toString(16));
    return (cache[key] = {
      isVideo: false,
      name: key + ".jpg",
      src: "data:image/svg+xml," + encoded
    });
  }

  const ignore = new Set(["then", "toJSON", "__esModule", "length", "constructor", "prototype"]);
  const isKey = (p) => typeof p === "string" && !ignore.has(p) && !(p in Object.prototype);
  const base = { dio: makeEntry("dio"), rukia: makeEntry("rukia") };

  window.IMAGE_MANIFEST = new Proxy(base, {
    get(target, prop, receiver) {
      if (Object.prototype.hasOwnProperty.call(target, prop)) return target[prop];
      if (!isKey(prop)) return Reflect.get(target, prop, receiver);
      return makeEntry(prop);
    },
    has(target, prop) {
      return isKey(prop) ? true : Reflect.has(target, prop);
    },
    getOwnPropertyDescriptor(target, prop) {
      if (Object.prototype.hasOwnProperty.call(target, prop)) {
        return Reflect.getOwnPropertyDescriptor(target, prop);
      }
      if (!isKey(prop)) return Reflect.getOwnPropertyDescriptor(target, prop);
      return { enumerable: true, configurable: true, writable: true, value: makeEntry(prop) };
    }
  });
})();
