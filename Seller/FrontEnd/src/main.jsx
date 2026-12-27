import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const API = import.meta.env?.VITE_API_URL || "http://localhost:8000";
const WS_BASE = API.replace(/^http/i, "ws");

const FlameIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
    <path d="M12 2C9.2 5.4 6 8.3 6 12.8C6 16.2 8.7 19 12 19C15.3 19 18 16.2 18 12.8C18 10.6 16.9 8.5 15.6 6.9C15.4 8.5 14.3 9.7 13.1 10C14 7.3 13.4 4.2 12 2Z" fill="currentColor" />
    <path d="M12 19C10.3 19 9 17.6 9 15.8C9 14.2 10.2 13 12 11.4C13.8 13 15 14.2 15 15.8C15 17.6 13.7 19 12 19Z" fill="#FFCE8A" />
  </svg>
);

const DietMark = ({ veg }) => <span className={`diet-mark ${veg ? "veg" : "nonveg"}`} />;

const mediaUrl = (u) => {
  if (!u) return "/images/biryani.jpg";
  if (u.startsWith("http")) return u;
  if (u.startsWith("/uploads/")) return `${API}${u}`;
  return u;
};

async function apiReq(path, { token, ...opts } = {}) {
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: {
      ...(opts.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...opts.headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || data.error?.message || `Error ${res.status}`);
  return data;
}

function App() {
  const [tab, setTab] = useState("orders");
  const [owner, setOwner] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("swiftsellerOwner") || "null");
    } catch {
      return null;
    }
  });
  const [restaurant, setRestaurant] = useState(null);
  const [kpis, setKpis] = useState({ new_orders: 0, preparing: 0, ready: 0, total_orders: 0, sales: 0 });
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [menuSearch, setMenuSearch] = useState("");
  const [toast, setToast] = useState("");
  const [showAuth, setShowAuth] = useState(false);
  const [authMode, setAuthMode] = useState("login");
  const [authErr, setAuthErr] = useState("");
  const [otpHint, setOtpHint] = useState("");

  const [showProdModal, setShowProdModal] = useState(false);
  const [editingProd, setEditingProd] = useState(null);
  const [prodForm, setProdForm] = useState({
    name: "",
    category_name: "Biryani",
    description: "",
    price: 199,
    stock: 20,
    is_veg: true,
    is_bestseller: false,
    image_url: "/images/biryani.jpg",
  });

  const [authForm, setAuthForm] = useState({
    full_name: "",
    email: "",
    phone: "",
    password: "",
    otp_code: "",
    restaurant_name: "",
    restaurant_address: "",
    locality: "Jubilee Hills",
    category_name: "Biryani",
    opening_time: "09:00",
    closing_time: "23:00",
    business_details: "",
    fssai_number: "",
    restaurant_image_url: "/images/biryani.jpg",
  });

  const notify = (msg) => setToast(msg);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadAll = async (tok = owner?.token) => {
    if (!tok) return;
    try {
      const [dash, prods] = await Promise.all([
        apiReq("/api/v1/seller/dashboard", { token: tok }),
        apiReq("/api/v1/seller/products", { token: tok }),
      ]);
      setRestaurant(dash.restaurant);
      setKpis(dash.kpis);
      setOrders(dash.orders || []);
      setProducts(prods || []);
    } catch (err) {
      notify(err.message);
    }
  };

  useEffect(() => {
    if (owner?.token) loadAll(owner.token);
  }, [owner?.token]);

  // Live WebSocket for incoming customer orders & status updates
  useEffect(() => {
    if (!restaurant?.id || !owner?.token) return;
    const ws = new WebSocket(`${WS_BASE}/ws/seller/${restaurant.id}`);
    const ping = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send("ping");
    }, 15000);
    ws.onmessage = (evt) => {
      if (evt.data === "pong") return;
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === "order_placed") notify(`🔔 New Order ${msg.order_number} (₹${msg.total})!`);
        loadAll();
      } catch {
        // ignore
      }
    };
    return () => {
      clearInterval(ping);
      ws.close();
    };
  }, [restaurant?.id, owner?.token]);

  const uploadImage = async (file, onDone) => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await apiReq("/api/v1/uploads/image", { method: "POST", body: fd });
      onDone(res.url);
      notify("Image uploaded!");
    } catch (err) {
      notify(err.message);
    }
  };

  const handleSendOtp = async () => {
    setAuthErr("");
    try {
      const res = await apiReq("/api/v1/auth/otp/send", {
        method: "POST",
        body: JSON.stringify({ phone: authForm.phone, purpose: "register" }),
      });
      if (res.dev_otp) {
        setOtpHint(res.dev_otp);
        setAuthForm((f) => ({ ...f, otp_code: res.dev_otp }));
      }
      notify(res.dev_otp ? `OTP sent (Dev OTP: ${res.dev_otp})` : "OTP sent!");
    } catch (err) {
      setAuthErr(err.message);
    }
  };

  const handleAuth = async (e) => {
    e.preventDefault();
    setAuthErr("");
    try {
      const data =
        authMode === "login"
          ? await apiReq("/api/v1/auth/login", {
              method: "POST",
              body: JSON.stringify({ identifier: authForm.email, password: authForm.password }),
            })
          : await apiReq("/api/v1/auth/register/seller", {
              method: "POST",
              body: JSON.stringify({ ...authForm, latitude: 17.4342, longitude: 78.4145 }),
            });
      const next = { token: data.access_token, ...data.user };
      setOwner(next);
      localStorage.setItem("swiftsellerOwner", JSON.stringify(next));
      setShowAuth(false);
      notify(`Welcome, ${next.full_name}!`);
    } catch (err) {
      setAuthErr(err.message);
    }
  };

  const handleLogout = async () => {
    if (owner?.token) await apiReq("/api/v1/auth/logout", { method: "POST", token: owner.token }).catch(() => {});
    setOwner(null);
    setRestaurant(null);
    setOrders([]);
    setProducts([]);
    localStorage.removeItem("swiftsellerOwner");
    notify("Signed out.");
  };

  const toggleStoreOpen = async () => {
    if (!restaurant) return;
    try {
      const updated = await apiReq("/api/v1/seller/restaurant", {
        method: "PATCH",
        token: owner.token,
        body: JSON.stringify({ is_open: !restaurant.is_open }),
      });
      setRestaurant(updated);
      notify(updated.is_open ? "Store is now OPEN!" : "Store paused.");
    } catch (err) {
      notify(err.message);
    }
  };

  const orderAction = async (orderId, action, label) => {
    try {
      await apiReq(`/api/v1/seller/orders/${orderId}/${action}`, {
        method: "POST",
        token: owner.token,
      });
      notify(label);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  };

  const saveProduct = async (e) => {
    e.preventDefault();
    try {
      if (editingProd) {
        await apiReq(`/api/v1/seller/products/${editingProd.id}`, {
          method: "PATCH",
          token: owner.token,
          body: JSON.stringify({ ...prodForm, price: Number(prodForm.price), stock: Number(prodForm.stock) }),
        });
        notify("Product updated!");
      } else {
        await apiReq("/api/v1/seller/products", {
          method: "POST",
          token: owner.token,
          body: JSON.stringify({ ...prodForm, price: Number(prodForm.price), stock: Number(prodForm.stock) }),
        });
        notify("Product published to live menu!");
      }
      setShowProdModal(false);
      setEditingProd(null);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  };

  const deleteProduct = async (id) => {
    try {
      await apiReq(`/api/v1/seller/products/${id}`, { method: "DELETE", token: owner.token });
      notify("Product deleted.");
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  };

  const toggleProductStock = async (p) => {
    try {
      await apiReq(`/api/v1/seller/products/${p.id}`, {
        method: "PATCH",
        token: owner.token,
        body: JSON.stringify({ is_available: !p.in_stock }),
      });
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  };

  const saveRestaurantSettings = async () => {
    try {
      const updated = await apiReq("/api/v1/seller/restaurant", {
        method: "PATCH",
        token: owner.token,
        body: JSON.stringify({
          name: restaurant.name,
          address: restaurant.address,
          locality: restaurant.locality,
          category_name: restaurant.category_name,
          opening_time: restaurant.opening_time,
          closing_time: restaurant.closing_time,
          prep_time_mins: Number(restaurant.prep_time_mins),
          offer_headline: restaurant.offer_headline,
          image_url: restaurant.image_url,
        }),
      });
      setRestaurant(updated);
      notify("Restaurant settings saved!");
    } catch (err) {
      notify(err.message);
    }
  };

  const newOrders = orders.filter((o) => ["placed", "pending"].includes(o.status));
  const prepOrders = orders.filter((o) => ["accepted", "preparing"].includes(o.status));
  const readyOrders = orders.filter((o) => ["ready", "assigned", "picked_up", "arrived"].includes(o.status));
  const pastOrders = orders.filter((o) => ["delivered", "cancelled"].includes(o.status));
  const filteredMenu = products.filter((p) => `${p.name} ${p.category_name}`.toLowerCase().includes(menuSearch.toLowerCase()));

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand-row">
          <div className="brand-mark"><FlameIcon /></div>
          <div>
            <div className="brand-name">SwiftSeller</div>
            <span className="role-pill">SELLER HUB</span>
          </div>
        </div>
        <nav className="side-nav">
          <button className={`side-btn ${tab === "orders" ? "active" : ""}`} onClick={() => setTab("orders")}>
            <span>Live Orders</span>
            {newOrders.length > 0 && <span className="side-count">{newOrders.length}</span>}
          </button>
          <button className={`side-btn ${tab === "menu" ? "active" : ""}`} onClick={() => setTab("menu")}><span>Menu & Stock</span></button>
          <button className={`side-btn ${tab === "history" ? "active" : ""}`} onClick={() => setTab("history")}><span>Sales & History</span></button>
          <button className={`side-btn ${tab === "settings" ? "active" : ""}`} onClick={() => setTab("settings")}><span>Outlet Profile</span></button>
        </nav>
        {restaurant && (
          <div className="side-footer">
            <div className="outlet-mini">
              <img src={mediaUrl(restaurant.image_url)} alt={restaurant.name} />
              <div>
                <strong>{restaurant.name}</strong>
                <small>{restaurant.is_verified ? "Verified ✓" : "Pending Admin"}</small>
              </div>
            </div>
          </div>
        )}
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-title">
            <small>{restaurant ? restaurant.name.toUpperCase() : "RESTAURANT PARTNER"}</small>
            <h1>
              {tab === "orders" && "Live Kitchen Orders"}
              {tab === "menu" && "Menu Management"}
              {tab === "history" && "Sales & Order History"}
              {tab === "settings" && "Outlet Profile"}
            </h1>
          </div>
          <div className="topbar-actions">
            {restaurant && (
              <button className={`store-toggle ${restaurant.is_open ? "open" : ""}`} onClick={toggleStoreOpen}>
                <span className="pulse-dot" />
                <span>{restaurant.is_open ? "STORE OPEN" : "CLOSED"}</span>
                <span className={`sw-track ${restaurant.is_open ? "on" : ""}`}><span className="sw-knob" /></span>
              </button>
            )}
            <button className="profile-btn" onClick={() => (owner ? handleLogout() : setShowAuth(true))}>
              {owner ? "Sign Out" : "Sign In"}
            </button>
          </div>
        </header>

        <div className="content">
          {!owner ? (
            <div className="panel-card" style={{ maxWidth: 520, margin: "32px auto", textAlign: "center", padding: "44px 32px" }}>
              <div style={{ fontSize: 56 }}>🍽️</div>
              <h2 style={{ margin: "12px 0 8px", fontSize: 24 }}>SwiftSeller Restaurant Console</h2>
              <p style={{ color: "var(--muted)", margin: "0 0 22px", fontSize: 14 }}>
                Register your restaurant with OTP & business details, upload product images, accept orders live, and trigger smart rider dispatch.
              </p>
              <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
                <button className="btn-primary" style={{ padding: "0 24px" }} onClick={() => { setAuthMode("login"); setShowAuth(true); }}>Seller Login</button>
                <button className="btn-ghost" style={{ padding: "0 24px" }} onClick={() => { setAuthMode("register"); setShowAuth(true); }}>Register Outlet</button>
              </div>
              <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 18 }}>
                Seeded Seller: <code>seller@swiftcart.in</code> / <code>Seller@1234</code>
              </p>
            </div>
          ) : (
            <>
              {tab === "orders" && (
                <>
                  <div className="kpi-grid">
                    <div className="kpi-card"><small>New Orders</small><strong style={{ color: "var(--brand)" }}>{kpis.new_orders}</strong></div>
                    <div className="kpi-card"><small>Preparing</small><strong style={{ color: "var(--amber)" }}>{kpis.preparing}</strong></div>
                    <div className="kpi-card"><small>Ready / Dispatched</small><strong style={{ color: "var(--green)" }}>{kpis.ready}</strong></div>
                    <div className="kpi-card"><small>Total Sales</small><strong>₹{kpis.sales}</strong></div>
                    <div className="kpi-card"><small>Total Orders</small><strong>{kpis.total_orders}</strong></div>
                  </div>

                  <div className="board-grid">
                    <div className="board-col">
                      <div className="col-head new"><span>New</span><span className="col-badge">{newOrders.length}</span></div>
                      {newOrders.map((o) => (
                        <article className="ticket new" key={o.id}>
                          <div className="ticket-top"><span className="ticket-id">{o.order_number}</span><span className="time-pill">NEW</span></div>
                          <div className="ticket-customer">Customer: <strong>{o.customer_name}</strong></div>
                          <div className="ticket-items">
                            {o.items.map((i, idx) => (
                              <div className="ticket-item-row" key={idx}><DietMark veg={i.is_veg} /><span>{i.qty} × {i.name}</span></div>
                            ))}
                          </div>
                          {o.cooking_note && <div className="ticket-note">{o.cooking_note}</div>}
                          <div className="ticket-bill"><span className="paid-chip">{o.payment_method?.toUpperCase()} • {o.payment_status?.toUpperCase()}</span><strong>₹{o.total}</strong></div>
                          <div className="ticket-actions">
                            <button className="btn-ghost danger" onClick={() => orderAction(o.id, "reject", "Order rejected")}>Reject</button>
                            <button className="btn-primary green" onClick={() => orderAction(o.id, "accept", "Order accepted!")}>Accept</button>
                          </div>
                        </article>
                      ))}
                    </div>

                    <div className="board-col">
                      <div className="col-head prep"><span>Preparing</span><span className="col-badge">{prepOrders.length}</span></div>
                      {prepOrders.map((o) => (
                        <article className="ticket prep" key={o.id}>
                          <div className="ticket-top"><span className="ticket-id">{o.order_number}</span><span className="time-pill">{o.status.toUpperCase()}</span></div>
                          <div className="ticket-items">
                            {o.items.map((i, idx) => (
                              <div className="ticket-item-row" key={idx}><DietMark veg={i.is_veg} /><span>{i.qty} × {i.name}</span></div>
                            ))}
                          </div>
                          <div style={{ display: "grid", gap: 8 }}>
                            {o.status === "accepted" && (
                              <button className="btn-ghost" onClick={() => orderAction(o.id, "preparing", "Marked preparing")}>Start Preparing</button>
                            )}
                            <button className="btn-primary" onClick={() => orderAction(o.id, "ready", "Ready! Smart rider dispatch alerted.")}>
                              MARK READY FOR PICKUP →
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>

                    <div className="board-col">
                      <div className="col-head ready"><span>Ready & Rider</span><span className="col-badge">{readyOrders.length}</span></div>
                      {readyOrders.map((o) => (
                        <article className="ticket ready" key={o.id}>
                          <div className="ticket-top"><span className="ticket-id">{o.order_number}</span><span className="time-pill ok">{o.status.toUpperCase()}</span></div>
                          <div className="ticket-items">
                            {o.items.map((i, idx) => (
                              <div className="ticket-item-row" key={idx}><DietMark veg={i.is_veg} /><span>{i.qty} × {i.name}</span></div>
                            ))}
                          </div>
                          <div className="rider-assigned-box">
                            <span>{o.rider ? `🛵 ${o.rider.name} (${o.rider.phone})` : "Searching nearest online rider..."}</span>
                            <strong>₹{o.total}</strong>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {tab === "menu" && (
                <>
                  <div className="toolbar">
                    <input className="search-input" placeholder="Search dishes..." value={menuSearch} onChange={(e) => setMenuSearch(e.target.value)} />
                    <button
                      className="btn-primary"
                      style={{ height: 44, padding: "0 20px" }}
                      onClick={() => {
                        setEditingProd(null);
                        setProdForm({ name: "", category_name: "Biryani", description: "", price: 199, stock: 20, is_veg: true, is_bestseller: false, image_url: "/images/biryani.jpg" });
                        setShowProdModal(true);
                      }}
                    >
                      + Add Product
                    </button>
                  </div>
                  <div className="menu-grid">
                    {filteredMenu.map((p) => (
                      <article className={`menu-card ${p.in_stock ? "" : "soldout"}`} key={p.id}>
                        <img src={mediaUrl(p.image_url)} alt={p.name} />
                        <div className="menu-card-body">
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <DietMark veg={p.is_veg} />
                            <small style={{ color: "var(--muted)", fontWeight: 700 }}>{p.category_name}</small>
                          </div>
                          <h3>{p.name}</h3>
                          <p>{p.description}</p>
                          <div className="menu-card-foot">
                            <strong>₹{p.price} • Stock: {p.stock}</strong>
                            <div style={{ display: "flex", gap: 6 }}>
                              <button className="btn-ghost" style={{ height: 30, padding: "0 8px", fontSize: 11.5 }} onClick={() => toggleProductStock(p)}>
                                {p.in_stock ? "Available" : "Sold out"}
                              </button>
                              <button
                                className="btn-ghost"
                                style={{ height: 30, padding: "0 8px", fontSize: 11.5 }}
                                onClick={() => {
                                  setEditingProd(p);
                                  setProdForm({ name: p.name, category_name: p.category_name, description: p.description, price: p.price, stock: p.stock, is_veg: p.is_veg, is_bestseller: p.is_bestseller, image_url: p.image_url });
                                  setShowProdModal(true);
                                }}
                              >
                                Edit
                              </button>
                              <button className="btn-ghost danger" style={{ height: 30, padding: "0 8px", fontSize: 11.5 }} onClick={() => deleteProduct(p.id)}>
                                Del
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                </>
              )}

              {tab === "history" && (
                <div className="panel-card">
                  <h2 style={{ marginTop: 0 }}>Completed & Past Orders</h2>
                  <p style={{ color: "var(--muted)" }}>Total Revenue: <strong>₹{kpis.sales}</strong> across <strong>{kpis.total_orders}</strong> orders</p>
                  {pastOrders.length === 0 ? (
                    <p style={{ color: "var(--muted)" }}>No completed or cancelled orders yet.</p>
                  ) : (
                    pastOrders.map((o) => (
                      <div className="campaign-row" key={o.id}>
                        <div>
                          <strong>{o.order_number} • {o.customer_name}</strong>
                          <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{o.items.map((i) => `${i.qty}× ${i.name}`).join(", ")}</div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <strong>₹{o.total}</strong>
                          <div style={{ fontSize: 11.5, fontWeight: 800, color: o.status === "delivered" ? "var(--green)" : "var(--red)" }}>{o.status.toUpperCase()}</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === "settings" && restaurant && (
                <div className="panel-card" style={{ maxWidth: 640 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 16 }}>
                    <img src={mediaUrl(restaurant.image_url)} alt="" style={{ width: 82, height: 68, borderRadius: 12, objectFit: "cover" }} />
                    <div>
                      <h2 style={{ margin: 0 }}>{restaurant.name}</h2>
                      <input type="file" accept="image/*" onChange={(e) => uploadImage(e.target.files?.[0], (url) => setRestaurant({ ...restaurant, image_url: url }))} />
                    </div>
                  </div>
                  <label className="field-label">Restaurant Name</label>
                  <input className="field-input" value={restaurant.name} onChange={(e) => setRestaurant({ ...restaurant, name: e.target.value })} />
                  <label className="field-label">Address</label>
                  <input className="field-input" value={restaurant.address} onChange={(e) => setRestaurant({ ...restaurant, address: e.target.value })} />
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <div><label className="field-label">Opening Time</label><input className="field-input" value={restaurant.opening_time} onChange={(e) => setRestaurant({ ...restaurant, opening_time: e.target.value })} /></div>
                    <div><label className="field-label">Closing Time</label><input className="field-input" value={restaurant.closing_time} onChange={(e) => setRestaurant({ ...restaurant, closing_time: e.target.value })} /></div>
                  </div>
                  <label className="field-label">Offer Banner Headline</label>
                  <input className="field-input" value={restaurant.offer_headline || ""} onChange={(e) => setRestaurant({ ...restaurant, offer_headline: e.target.value })} />
                  <button className="btn-primary green" style={{ width: "100%", height: 44, marginTop: 16 }} onClick={saveRestaurantSettings}>
                    Save Changes
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <nav className="mobile-nav">
        {[["orders", "📋", "Orders"], ["menu", "🍽️", "Menu"], ["history", "📊", "Sales"], ["settings", "⚙️", "Outlet"]].map(([k, ic, lb]) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}><span>{ic}</span>{lb}</button>
        ))}
      </nav>

      {/* Product Add/Edit Modal */}
      {showProdModal && (
        <>
          <div className="backdrop" onClick={() => setShowProdModal(false)} />
          <form className="modal-center" onSubmit={saveProduct}>
            <h2 style={{ margin: "0 0 10px" }}>{editingProd ? "Edit Product" : "Add New Product"}</h2>
            <label className="field-label">Name</label>
            <input className="field-input" required value={prodForm.name} onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })} />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
              <div><label className="field-label">Category</label><input className="field-input" value={prodForm.category_name} onChange={(e) => setProdForm({ ...prodForm, category_name: e.target.value })} /></div>
              <div><label className="field-label">Price (₹)</label><input className="field-input" type="number" required value={prodForm.price} onChange={(e) => setProdForm({ ...prodForm, price: e.target.value })} /></div>
              <div><label className="field-label">Stock</label><input className="field-input" type="number" required value={prodForm.stock} onChange={(e) => setProdForm({ ...prodForm, stock: e.target.value })} /></div>
            </div>
            <label className="field-label">Description</label>
            <input className="field-input" value={prodForm.description} onChange={(e) => setProdForm({ ...prodForm, description: e.target.value })} />
            <label className="field-label">Upload Product Image</label>
            <input type="file" accept="image/*" onChange={(e) => uploadImage(e.target.files?.[0], (url) => setProdForm({ ...prodForm, image_url: url }))} />
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button type="button" className={prodForm.is_veg ? "btn-primary green" : "btn-ghost"} style={{ flex: 1 }} onClick={() => setProdForm({ ...prodForm, is_veg: true })}>Veg</button>
              <button type="button" className={!prodForm.is_veg ? "btn-primary" : "btn-ghost"} style={{ flex: 1 }} onClick={() => setProdForm({ ...prodForm, is_veg: false })}>Non-Veg</button>
            </div>
            <button type="submit" className="btn-primary" style={{ width: "100%", height: 44, marginTop: 16 }}>Save Product</button>
          </form>
        </>
      )}

      {/* Auth Modal */}
      {showAuth && (
        <>
          <div className="backdrop" onClick={() => setShowAuth(false)} />
          <form className="modal-center" onSubmit={handleAuth}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ margin: 0 }}>{authMode === "login" ? "Seller Login" : "Register Restaurant"}</h2>
              <button type="button" onClick={() => setShowAuth(false)} style={{ border: 0, background: "var(--bg)", width: 32, height: 32, borderRadius: "50%" }}>✕</button>
            </div>
            <button type="button" onClick={() => setAuthMode(authMode === "login" ? "register" : "login")} style={{ border: 0, background: "transparent", color: "var(--brand)", fontWeight: 700, padding: "6px 0" }}>
              {authMode === "login" ? "New seller? Register outlet with OTP →" : "Already have an account? Login →"}
            </button>
            {authErr && <div style={{ background: "#fff1f3", color: "#c92a3e", padding: 10, borderRadius: 8, fontSize: 13 }}>{authErr}</div>}

            {authMode === "register" && (
              <>
                <label className="field-label">Seller Full Name</label>
                <input className="field-input" required value={authForm.full_name} onChange={(e) => setAuthForm({ ...authForm, full_name: e.target.value })} />
                <label className="field-label">Mobile & OTP</label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input className="field-input" required value={authForm.phone} onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })} />
                  <button type="button" className="btn-ghost" onClick={handleSendOtp}>Send OTP</button>
                </div>
                <input className="field-input" style={{ marginTop: 6 }} placeholder="6-digit OTP" value={authForm.otp_code} onChange={(e) => setAuthForm({ ...authForm, otp_code: e.target.value })} />
                {otpHint && <small style={{ color: "var(--green-dark)", fontWeight: 700 }}>Dev OTP: {otpHint}</small>}
                <label className="field-label">Restaurant / Shop Name</label>
                <input className="field-input" required value={authForm.restaurant_name} onChange={(e) => setAuthForm({ ...authForm, restaurant_name: e.target.value })} />
                <label className="field-label">Address</label>
                <input className="field-input" required value={authForm.restaurant_address} onChange={(e) => setAuthForm({ ...authForm, restaurant_address: e.target.value })} />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <div><label className="field-label">Opening</label><input className="field-input" value={authForm.opening_time} onChange={(e) => setAuthForm({ ...authForm, opening_time: e.target.value })} /></div>
                  <div><label className="field-label">Closing</label><input className="field-input" value={authForm.closing_time} onChange={(e) => setAuthForm({ ...authForm, closing_time: e.target.value })} /></div>
                </div>
                <label className="field-label">Business / FSSAI Details</label>
                <input className="field-input" value={authForm.fssai_number} onChange={(e) => setAuthForm({ ...authForm, fssai_number: e.target.value })} />
                <label className="field-label">Shop Image</label>
                <input type="file" accept="image/*" onChange={(e) => uploadImage(e.target.files?.[0], (url) => setAuthForm({ ...authForm, restaurant_image_url: url }))} />
              </>
            )}

            <label className="field-label">Email</label>
            <input className="field-input" type="email" required value={authForm.email} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} />
            <label className="field-label">Password</label>
            <input className="field-input" type="password" required value={authForm.password} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} />
            <button type="submit" className="btn-primary" style={{ width: "100%", height: 44, marginTop: 14 }}>
              {authMode === "login" ? "SIGN IN" : "REGISTER OUTLET"}
            </button>
            {authMode === "login" && (
              <button type="button" className="btn-ghost" style={{ width: "100%", marginTop: 8 }} onClick={() => setAuthForm({ ...authForm, email: "seller@swiftcart.in", password: "Seller@1234" })}>
                Fill Seeded Seller Credentials
              </button>
            )}
          </form>
        </>
      )}

      {toast && <div className="toast" onClick={() => setToast("")}>{toast}</div>}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
