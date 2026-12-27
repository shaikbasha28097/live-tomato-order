const API_BASE = import.meta.env?.VITE_API_URL || "http://localhost:8000";
const WS_BASE = API_BASE.replace(/^http/i, "ws");

function getErrorMessage(data, fallback = "Request failed") {
  if (!data) return fallback;
  if (typeof data.detail === "string") return data.detail;
  if (data.error?.message) return data.error.message;
  return fallback;
}

export async function apiRequest(path, { token, headers = {}, ...options } = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(getErrorMessage(data, `Request failed (${res.status})`));
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const resolveMediaUrl = (url) => {
  if (!url) return "/images/biryani.jpg";
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  if (url.startsWith("/uploads/")) return `${API_BASE}${url}`;
  return url;
};

// Auth & OTP
export const sendOtp = (phone, purpose = "register") =>
  apiRequest("/api/v1/auth/otp/send", { method: "POST", body: JSON.stringify({ phone, purpose }) });

export const verifyOtp = (phone, otp_code, purpose = "register") =>
  apiRequest("/api/v1/auth/otp/verify", { method: "POST", body: JSON.stringify({ phone, otp_code, purpose }) });

export const registerCustomerV1 = (payload) =>
  apiRequest("/api/v1/auth/register/customer", { method: "POST", body: JSON.stringify(payload) });

export const loginCustomerV1 = (identifier, password) =>
  apiRequest("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ identifier, password }) });

export const logoutUser = (token) =>
  apiRequest("/api/v1/auth/logout", { method: "POST", token });

export const fetchMe = (token) => apiRequest("/api/v1/auth/me", { token });

// Catalog & AI
export const fetchCategories = () => apiRequest("/api/v1/categories");

export const fetchRestaurants = ({ lat = 17.4319, lng = 78.4092, search = "", category = "", veg_only = false, min_rating = 0, sort = "distance" } = {}) => {
  const qs = new URLSearchParams({ lat, lng, search, category, veg_only, min_rating, sort });
  return apiRequest(`/api/v1/restaurants?${qs}`);
};

export const fetchRestaurantDetail = (id, lat = 17.4319, lng = 78.4092) =>
  apiRequest(`/api/v1/restaurants/${id}?lat=${lat}&lng=${lng}`);

export const searchCatalog = (q, lat = 17.4319, lng = 78.4092) =>
  apiRequest(`/api/v1/search?q=${encodeURIComponent(q)}&lat=${lat}&lng=${lng}`);

export const fetchRecommendations = (token, lat = 17.4319, lng = 78.4092) =>
  apiRequest(`/api/v1/ai/recommendations?lat=${lat}&lng=${lng}`, { token });

export const askVoiceAi = ({ token, text, language = "en", lat = 17.4319, lng = 78.4092, order_id = null }) =>
  apiRequest("/api/v1/ai/voice", {
    method: "POST",
    token,
    body: JSON.stringify({ text, language, lat, lng, order_id }),
  });

// Addresses
export const fetchAddresses = (token) => apiRequest("/api/v1/addresses", { token });

export const createAddress = (token, payload) =>
  apiRequest("/api/v1/addresses", { method: "POST", token, body: JSON.stringify(payload) });

export const deleteAddress = (token, id) =>
  apiRequest(`/api/v1/addresses/${id}`, { method: "DELETE", token });

// Orders
export const createOrderV1 = (token, payload) =>
  apiRequest("/api/v1/orders", { method: "POST", token, body: JSON.stringify(payload) });

export const fetchMyOrders = (token) => apiRequest("/api/v1/orders", { token });

export const fetchOrderDetail = (token, orderId) => apiRequest(`/api/v1/orders/${orderId}`, { token });

export const cancelOrderV1 = (token, orderId, reason = "Cancelled by customer") =>
  apiRequest(`/api/v1/orders/${orderId}/cancel`, { method: "POST", token, body: JSON.stringify({ reason }) });

export const updateOrderLocationV1 = (token, orderId, payload) =>
  apiRequest(`/api/v1/orders/${orderId}/location`, { method: "PATCH", token, body: JSON.stringify(payload) });

export const submitOrderReview = (token, orderId, rating, comment) =>
  apiRequest(`/api/v1/orders/${orderId}/review`, { method: "POST", token, body: JSON.stringify({ rating, comment }) });

export const submitComplaint = (token, payload) =>
  apiRequest("/api/v1/complaints", { method: "POST", token, body: JSON.stringify(payload) });

export const openOrderSocket = (orderId, onEvent) => {
  const ws = new WebSocket(`${WS_BASE}/ws/orders/${orderId}`);
  const pingTimer = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) ws.send("ping");
  }, 15000);
  ws.onmessage = (evt) => {
    if (evt.data === "pong") return;
    try {
      onEvent(JSON.parse(evt.data));
    } catch {
      // ignore non-json
    }
  };
  return () => {
    clearInterval(pingTimer);
    ws.close();
  };
};

// Backwards-compatible exports for existing helpers
export const askSupport = ({ token, question, orderId }) =>
  askVoiceAi({ token, text: question, order_id: orderId });

export { API_BASE, WS_BASE };
