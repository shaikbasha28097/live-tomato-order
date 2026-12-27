import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { MapContainer, Marker, Polyline, Popup, TileLayer } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./styles.css";

const API = import.meta.env?.VITE_API_URL || "http://localhost:8000";
const WS_BASE = API.replace(/^http/i, "ws");

const FlameIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
    <path d="M12 2C9.2 5.4 6 8.3 6 12.8C6 16.2 8.7 19 12 19C15.3 19 18 16.2 18 12.8C18 10.6 16.9 8.5 15.6 6.9C15.4 8.5 14.3 9.7 13.1 10C14 7.3 13.4 4.2 12 2Z" fill="currentColor" />
    <path d="M12 19C10.3 19 9 17.6 9 15.8C9 14.2 10.2 13 12 11.4C13.8 13 15 14.2 15 15.8C15 17.6 13.7 19 12 19Z" fill="#FFCE8A" />
  </svg>
);

const makePin = (emoji, bg) =>
  L.divIcon({
    className: "",
    html: `<div style="width:40px;height:40px;border-radius:50%;background:${bg};display:grid;place-items:center;font-size:20px;box-shadow:0 6px 16px rgba(0,0,0,0.28);border:3px solid #fff">${emoji}</div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });

const shopPin = makePin("🍽️", "#ff5200");
const homePin = makePin("🏠", "#1ba672");
const riderPin = makePin("🛵", "#02060c");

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
  const [tab, setTab] = useState("duty");
  const [partner, setPartner] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("swiftridePartner") || "null");
    } catch {
      return null;
    }
  });
  const [dashboard, setDashboard] = useState(null);
  const [historyData, setHistoryData] = useState({ total_deliveries: 0, total_earnings: 0, deliveries: [] });
  const [online, setOnline] = useState(false);
  const [activeTrip, setActiveTrip] = useState(null);
  const [requests, setRequests] = useState([]);
  const [riderLoc, setRiderLoc] = useState({ lat: 17.4332, lng: 78.411 });
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");
  const [toast, setToast] = useState("");
  const [loading, setLoading] = useState(false);

  // Auth drawer state
  const [showAuth, setShowAuth] = useState(false);
  const [authMode, setAuthMode] = useState("login");
  const [authErr, setAuthErr] = useState("");
  const [otpHint, setOtpHint] = useState("");
  const [form, setForm] = useState({
    full_name: "",
    email: "",
    phone: "",
    password: "",
    otp_code: "",
    personal_address: "",
    vehicle_type: "bike",
    vehicle_reg_number: "",
    driving_licence: "",
    profile_photo_url: "",
  });

  const notify = (msg) => setToast(msg);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3800);
    return () => clearTimeout(t);
  }, [toast]);

  const loadDashboard = async (tok = partner?.token) => {
    if (!tok) return;
    setLoading(true);
    try {
      const data = await apiReq("/api/v1/rider/dashboard", { token: tok });
      setDashboard(data);
      setOnline(Boolean(data.rider?.is_online));
      setActiveTrip(data.active_order);
      setRequests(data.requests || []);
      if (data.location?.lat) setRiderLoc(data.location);
      const hist = await apiReq("/api/v1/rider/history", { token: tok });
      setHistoryData(hist);
    } catch (err) {
      notify(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (partner?.token) loadDashboard(partner.token);
  }, [partner?.token]);

  // Real-time WebSocket listener for new orders & customer drop pin changes
  useEffect(() => {
    const rid = dashboard?.rider?.rider_id || partner?.rider_id;
    if (!rid || !partner?.token) return;
    const ws = new WebSocket(`${WS_BASE}/ws/rider/${rid}`);
    const ping = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send("ping");
    }, 15000);
    ws.onmessage = (evt) => {
      if (evt.data === "pong") return;
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === "customer_location_updated") {
          notify("📍 Customer updated delivery location! Map & ETA refreshed.");
          setActiveTrip((prev) =>
            prev && prev.id === msg.order_id
              ? {
                  ...prev,
                  delivery: msg.delivery,
                  delivery_address: msg.delivery.address || prev.delivery_address,
                  distance_km: msg.distance_km ?? prev.distance_km,
                  eta_minutes: msg.eta_minutes ?? prev.eta_minutes,
                }
              : prev
          );
        } else if (msg.type === "new_delivery_request") {
          notify(`New delivery request from ${msg.restaurant_name}!`);
          loadDashboard();
        } else {
          loadDashboard();
        }
      } catch {
        // ignore
      }
    };
    return () => {
      clearInterval(ping);
      ws.close();
    };
  }, [dashboard?.rider?.rider_id, partner?.rider_id, partner?.token]);

  // Live GPS updates every 4 seconds when online
  useEffect(() => {
    if (!online || !partner?.token) return;
    const sendPing = (lat, lng, heading = 0) => {
      setRiderLoc({ lat, lng });
      apiReq("/api/v1/rider/location", {
        method: "POST",
        token: partner.token,
        body: JSON.stringify({ lat, lng, heading }),
      }).catch(() => {});
    };
    const id = setInterval(() => {
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => sendPing(pos.coords.latitude, pos.coords.longitude, pos.coords.heading || 0),
          () => {}
        );
      }
    }, 4000);
    return () => clearInterval(id);
  }, [online, partner?.token]);

  const toggleOnline = async () => {
    if (!partner?.token) {
      setShowAuth(true);
      return;
    }
    try {
      const res = await apiReq("/api/v1/rider/availability", {
        method: "POST",
        token: partner.token,
        body: JSON.stringify({ is_online: !online, lat: riderLoc.lat, lng: riderLoc.lng }),
      });
      setOnline(res.is_online);
      notify(res.is_online ? "You are now ONLINE & visible to dispatch!" : "You are now OFFLINE.");
      loadDashboard();
    } catch (err) {
      notify(err.message);
    }
  };

  const acceptOrder = async (orderId) => {
    try {
      const order = await apiReq(`/api/v1/rider/orders/${orderId}/accept`, {
        method: "POST",
        token: partner.token,
      });
      setActiveTrip(order);
      setRequests((prev) => prev.filter((r) => r.id !== orderId));
      setTab("delivery");
      notify(`Order ${order.order_number} accepted! Head to ${order.restaurant_name}.`);
    } catch (err) {
      notify(err.message);
    }
  };

  const rejectOrder = async (orderId) => {
    await apiReq(`/api/v1/rider/orders/${orderId}/reject`, { method: "POST", token: partner.token }).catch(() => {});
    setRequests((prev) => prev.filter((r) => r.id !== orderId));
    notify("Request declined.");
  };

  const markPickup = async () => {
    try {
      const updated = await apiReq(`/api/v1/rider/orders/${activeTrip.id}/pickup`, {
        method: "POST",
        token: partner.token,
      });
      setActiveTrip(updated);
      notify("Order picked up! Customer notified live.");
    } catch (err) {
      notify(err.message);
    }
  };

  const markArrived = async () => {
    try {
      const updated = await apiReq(`/api/v1/rider/orders/${activeTrip.id}/arrived`, {
        method: "POST",
        token: partner.token,
      });
      setActiveTrip(updated);
      notify("Marked arrived. Request 6-digit PIN from customer.");
    } catch (err) {
      notify(err.message);
    }
  };

  const simulateStepTowardCustomer = async () => {
    if (!activeTrip) return;
    const nextLat = riderLoc.lat + (activeTrip.delivery.lat - riderLoc.lat) * 0.35;
    const nextLng = riderLoc.lng + (activeTrip.delivery.lng - riderLoc.lng) * 0.35;
    setRiderLoc({ lat: nextLat, lng: nextLng });
    try {
      await apiReq("/api/v1/rider/location", {
        method: "POST",
        token: partner.token,
        body: JSON.stringify({ lat: nextLat, lng: nextLng }),
      });
      notify("GPS ping broadcast to customer map!");
      loadDashboard();
    } catch (err) {
      notify(err.message);
    }
  };

  const verifyPinAndDeliver = async (e) => {
    e.preventDefault();
    setPinError("");
    if (!/^\d{6}$/.test(pinInput)) {
      setPinError("Enter the exact 6-digit PIN given by the customer.");
      return;
    }
    try {
      const res = await apiReq(`/api/v1/rider/orders/${activeTrip.id}/verify-pin`, {
        method: "POST",
        token: partner.token,
        body: JSON.stringify({ pin: pinInput }),
      });
      notify(`✅ Delivery PIN verified! Earned ₹${res.payout}`);
      setPinInput("");
      setActiveTrip(null);
      setTab("duty");
      loadDashboard();
    } catch (err) {
      setPinError(err.message);
    }
  };

  const handlePhotoUpload = async (file) => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await apiReq("/api/v1/uploads/image", { method: "POST", body: fd });
      setForm((f) => ({ ...f, profile_photo_url: res.url }));
      notify("Profile photo uploaded!");
    } catch (err) {
      setAuthErr(err.message);
    }
  };

  const handleSendOtp = async () => {
    setAuthErr("");
    try {
      const res = await apiReq("/api/v1/auth/otp/send", {
        method: "POST",
        body: JSON.stringify({ phone: form.phone, purpose: "register" }),
      });
      if (res.dev_otp) {
        setOtpHint(res.dev_otp);
        setForm((f) => ({ ...f, otp_code: res.dev_otp }));
      }
      notify(res.dev_otp ? `OTP sent (Dev OTP: ${res.dev_otp})` : "OTP sent!");
    } catch (err) {
      setAuthErr(err.message);
    }
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthErr("");
    try {
      let data;
      if (authMode === "login") {
        data = await apiReq("/api/v1/auth/login", {
          method: "POST",
          body: JSON.stringify({ identifier: form.email, password: form.password }),
        });
      } else {
        data = await apiReq("/api/v1/auth/register/rider", {
          method: "POST",
          body: JSON.stringify({ ...form, latitude: riderLoc.lat, longitude: riderLoc.lng }),
        });
      }
      const next = { token: data.access_token, ...data.user };
      setPartner(next);
      localStorage.setItem("swiftridePartner", JSON.stringify(next));
      setShowAuth(false);
      notify(`Welcome, ${next.full_name}!`);
    } catch (err) {
      setAuthErr(err.message);
    }
  };

  const handleLogout = async () => {
    if (partner?.token) await apiReq("/api/v1/auth/logout", { method: "POST", token: partner.token }).catch(() => {});
    setPartner(null);
    setDashboard(null);
    setActiveTrip(null);
    setRequests([]);
    setOnline(false);
    localStorage.removeItem("swiftridePartner");
    notify("Signed out.");
  };

  const riderInfo = dashboard?.rider || partner;

  return (
    <div>
      <header className="nav">
        <div className="nav-inner">
          <button className="brand-btn" onClick={() => setTab("duty")}>
            <span className="brand-mark"><FlameIcon /></span>
            <span className="brand-name">SwiftRide</span>
            <span className="role-pill">RIDER</span>
          </button>

          <nav className="nav-links">
            {[
              ["duty", "Duty & Requests"],
              ["delivery", activeTrip ? "Live Trip ●" : "Navigation"],
              ["earnings", "Earnings & History"],
              ["profile", "Profile"],
            ].map(([k, label]) => (
              <button key={k} className={`nav-item ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </nav>

          <div className="nav-right">
            <button className={`duty-toggle ${online ? "online" : ""}`} onClick={toggleOnline}>
              <span className="duty-dot" />
              <span>{online ? "ONLINE" : "OFFLINE"}</span>
              <span className="duty-switch"><span className="duty-knob" /></span>
            </button>
            <button className="profile-chip" onClick={() => (partner ? setTab("profile") : setShowAuth(true))}>
              <span className="mini-av">{(riderInfo?.full_name || "R").slice(0, 2).toUpperCase()}</span>
              <span className="chip-name">{riderInfo ? riderInfo.full_name.split(" ")[0] : "Sign In"}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        {!partner ? (
          <div className="panel-card" style={{ maxWidth: 520, margin: "40px auto", textAlign: "center", padding: "44px 32px" }}>
            <div style={{ fontSize: 56 }}>🛵</div>
            <h1 style={{ margin: "12px 0 8px", fontSize: 26 }}>SwiftRide Delivery Partner</h1>
            <p style={{ color: "var(--muted)", margin: "0 0 22px", fontSize: 14.5 }}>
              Sign in or register with vehicle & driving licence details to receive live orders, update GPS every 4 seconds, and verify deliveries with customer PIN.
            </p>
            <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
              <button className="btn-primary orange" style={{ padding: "0 24px" }} onClick={() => { setAuthMode("login"); setShowAuth(true); }}>
                Rider Login
              </button>
              <button className="btn-ghost" style={{ padding: "0 24px" }} onClick={() => { setAuthMode("register"); setShowAuth(true); }}>
                Register as Rider
              </button>
            </div>
            <p style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 18 }}>
              Seeded Rider: <code>rider@swiftcart.in</code> / <code>Rider@1234</code>
            </p>
          </div>
        ) : (
          <>
            {tab === "duty" && (
              <>
                <div className={`duty-banner ${online ? "online" : ""}`}>
                  <div>
                    <small>{online ? "LIVE GPS ACTIVE (4s SYNC)" : "OFFLINE"} • {riderInfo?.is_verified ? "VERIFIED PARTNER ✓" : "PENDING ADMIN VERIFICATION"}</small>
                    <h1>{online ? "Ready for nearby orders" : "Go online to receive deliveries"}</h1>
                    <p>Vehicle: {riderInfo?.vehicle_type} • {riderInfo?.vehicle_reg_number}</p>
                  </div>
                  <div style={{ display: "flex", gap: 10 }}>
                    <button className="banner-btn" onClick={() => loadDashboard()}>↻ Refresh</button>
                    <button className="banner-btn" onClick={toggleOnline}>{online ? "Go Offline" : "Go Online"}</button>
                  </div>
                </div>

                <div className="kpi-grid" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
                  <div className="kpi-card"><small>Total Earnings</small><strong>₹{historyData.total_earnings}</strong><em>Verified deliveries</em></div>
                  <div className="kpi-card"><small>Deliveries Done</small><strong>{historyData.total_deliveries}</strong><em>Completed with PIN</em></div>
                  <div className="kpi-card"><small>Open Requests</small><strong>{requests.length}</strong><em>Ready at kitchens</em></div>
                  <div className="kpi-card"><small>Rating</small><strong>{riderInfo?.rating || 4.9} ★</strong><em>Partner score</em></div>
                </div>

                <div className="duty-grid">
                  <div className="panel-card" style={{ padding: 14 }}>
                    <div className="map-shell">
                      <div className="map-chip">
                        <strong>Live Rider GPS Map</strong>
                        <span>{riderLoc.lat.toFixed(4)}, {riderLoc.lng.toFixed(4)}</span>
                      </div>
                      <MapContainer center={[riderLoc.lat, riderLoc.lng]} zoom={13} style={{ width: "100%", height: "100%" }} zoomControl={false}>
                        <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                        <Marker position={[riderLoc.lat, riderLoc.lng]} icon={riderPin}><Popup>Your Live Location</Popup></Marker>
                        {requests.map((r) => (
                          <Marker key={r.id} position={[r.pickup.lat, r.pickup.lng]} icon={shopPin}>
                            <Popup>{r.restaurant_name} (₹{r.estimated_payout})</Popup>
                          </Marker>
                        ))}
                      </MapContainer>
                    </div>
                  </div>

                  <div>
                    {activeTrip && (
                      <div className="offer-card" style={{ borderColor: "var(--green)", marginBottom: 16 }}>
                        <div className="offer-top">
                          <span className="offer-badge" style={{ background: "var(--green-bg)", color: "var(--green-dark)" }}>
                            ACTIVE ORDER • {activeTrip.status.toUpperCase()}
                          </span>
                          <strong>{activeTrip.order_number}</strong>
                        </div>
                        <h3 style={{ margin: "0 0 6px" }}>{activeTrip.restaurant_name}</h3>
                        <p style={{ margin: "0 0 12px", fontSize: 13, color: "var(--muted)" }}>Drop: {activeTrip.delivery_address}</p>
                        <button className="btn-primary" style={{ width: "100%" }} onClick={() => setTab("delivery")}>
                          Open Live Navigation & PIN →
                        </button>
                      </div>
                    )}

                    <h3 style={{ margin: "0 0 12px" }}>Nearby Delivery Requests ({requests.length})</h3>
                    {loading && <p style={{ fontSize: 13, color: "var(--muted)" }}>Loading...</p>}
                    {requests.length === 0 ? (
                      <div className="panel-card" style={{ textAlign: "center", padding: 36, color: "var(--muted)" }}>
                        No ready orders waiting right now. When a seller marks an order READY, it appears here live!
                      </div>
                    ) : (
                      requests.map((req) => (
                        <div className="offer-card" key={req.id} style={{ marginBottom: 14 }}>
                          <div className="offer-top">
                            <span className="offer-badge">{req.order_number} • {req.pickup_km} km away</span>
                            <span className="offer-payout">₹{req.estimated_payout}</span>
                          </div>
                          <div className="route-stops">
                            <div className="stop-item">
                              <span className="stop-dot pickup" />
                              <small>PICKUP</small>
                              <strong>{req.restaurant_name}</strong>
                              <span>{req.restaurant_address}</span>
                            </div>
                            <div className="stop-item">
                              <span className="stop-dot drop" />
                              <small>DROP ({req.distance_km} km)</small>
                              <strong>{req.customer_name}</strong>
                              <span>{req.delivery_address}</span>
                            </div>
                          </div>
                          <div className="btn-row">
                            <button className="btn-ghost" onClick={() => rejectOrder(req.id)}>Reject</button>
                            <button className="btn-primary" onClick={() => acceptOrder(req.id)}>ACCEPT ORDER</button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}

            {tab === "delivery" && (
              activeTrip ? (
                <div className="duty-grid">
                  <div className="panel-card" style={{ padding: 14 }}>
                    <div className="map-shell tall">
                      <div className="map-chip">
                        <strong>{activeTrip.order_number} • {activeTrip.status.toUpperCase()}</strong>
                        <span>{activeTrip.distance_km} km to customer • ETA {activeTrip.eta_minutes} mins</span>
                      </div>
                      <MapContainer center={[(activeTrip.delivery.lat + riderLoc.lat) / 2, (activeTrip.delivery.lng + riderLoc.lng) / 2]} zoom={13} style={{ width: "100%", height: "100%" }} zoomControl={false}>
                        <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                        <Marker position={[activeTrip.pickup.lat, activeTrip.pickup.lng]} icon={shopPin}><Popup>{activeTrip.restaurant_name}</Popup></Marker>
                        <Marker position={[activeTrip.delivery.lat, activeTrip.delivery.lng]} icon={homePin}><Popup>Customer Drop: {activeTrip.delivery_address}</Popup></Marker>
                        <Marker position={[riderLoc.lat, riderLoc.lng]} icon={riderPin}><Popup>You</Popup></Marker>
                        <Polyline positions={[[activeTrip.pickup.lat, activeTrip.pickup.lng], [riderLoc.lat, riderLoc.lng], [activeTrip.delivery.lat, activeTrip.delivery.lng]]} color="#ff5200" weight={5} dashArray="10 8" />
                      </MapContainer>
                    </div>
                    <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
                      <a
                        className="btn-primary orange"
                        style={{ flex: 1, display: "grid", placeItems: "center", textDecoration: "none" }}
                        target="_blank"
                        rel="noreferrer"
                        href={`https://www.google.com/maps/dir/?api=1&origin=${riderLoc.lat},${riderLoc.lng}&destination=${activeTrip.delivery.lat},${activeTrip.delivery.lng}&travelmode=two_wheeler`}
                      >
                        Navigate with Google Maps ↗
                      </a>
                      <button className="btn-ghost" onClick={simulateStepTowardCustomer}>
                        Send GPS Ping
                      </button>
                    </div>
                  </div>

                  <div className="panel-card">
                    <span className="offer-badge">{activeTrip.status.toUpperCase()} • {activeTrip.payment_method?.toUpperCase()}</span>
                    <div className="route-stops" style={{ marginTop: 16 }}>
                      <div className="stop-item">
                        <span className="stop-dot pickup" />
                        <small>PICKUP</small>
                        <strong>{activeTrip.restaurant_name}</strong>
                        <span>{activeTrip.restaurant_address}</span>
                      </div>
                      <div className="stop-item">
                        <span className="stop-dot drop" />
                        <small>DELIVER TO (UPDATES LIVE)</small>
                        <strong>{activeTrip.customer_name} • {activeTrip.customer_phone}</strong>
                        <span>{activeTrip.delivery_address}</span>
                      </div>
                    </div>

                    <div style={{ background: "var(--bg)", borderRadius: 12, padding: 12, marginBottom: 16, fontSize: 13.5 }}>
                      <strong>Items:</strong>{" "}
                      {(activeTrip.items || []).map((i) => `${i.qty}× ${i.name}`).join(", ")}
                      <div style={{ marginTop: 6, fontWeight: 800 }}>Order Total: ₹{activeTrip.total} ({activeTrip.payment_status.toUpperCase()})</div>
                    </div>

                    {activeTrip.status === "assigned" && (
                      <button className="btn-primary orange" style={{ width: "100%" }} onClick={markPickup}>
                        MARK ORDER PICKED UP
                      </button>
                    )}

                    {activeTrip.status === "picked_up" && (
                      <button className="btn-primary orange" style={{ width: "100%", marginBottom: 14 }} onClick={markArrived}>
                        MARK ARRIVED AT CUSTOMER
                      </button>
                    )}

                    {["picked_up", "arrived"].includes(activeTrip.status) && (
                      <form onSubmit={verifyPinAndDeliver} style={{ marginTop: 10, paddingTop: 14, borderTop: "1px dashed var(--line)" }}>
                        <label style={{ fontSize: 13, fontWeight: 800, color: "var(--ink)" }}>
                          Customer 6-Digit Delivery PIN (Required)
                        </label>
                        <small style={{ display: "block", color: "var(--muted)", marginTop: 2 }}>
                          Ask the customer for their PIN. Delivery cannot be completed without backend verification.
                        </small>
                        <input
                          className="otp-input"
                          value={pinInput}
                          onChange={(e) => setPinInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
                          placeholder="••••••"
                        />
                        {pinError && (
                          <div style={{ color: "var(--red)", fontSize: 13, fontWeight: 700, marginBottom: 10 }}>{pinError}</div>
                        )}
                        <button type="submit" className="btn-primary" style={{ width: "100%" }}>
                          VERIFY PIN & COMPLETE DELIVERY
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              ) : (
                <div className="panel-card" style={{ textAlign: "center", padding: 60 }}>
                  <h2>No active trip</h2>
                  <button className="btn-primary orange" style={{ width: 200 }} onClick={() => setTab("duty")}>View Requests</button>
                </div>
              )
            )}

            {tab === "earnings" && (
              <div className="panel-card">
                <h2 style={{ marginTop: 0 }}>Completed Deliveries & Earnings</h2>
                <div className="kpi-grid" style={{ gridTemplateColumns: "repeat(2, 1fr)", marginBottom: 18 }}>
                  <div className="kpi-card"><small>Total Earnings</small><strong>₹{historyData.total_earnings}</strong></div>
                  <div className="kpi-card"><small>Total Completed</small><strong>{historyData.total_deliveries}</strong></div>
                </div>
                <div className="history-list">
                  {historyData.deliveries.length === 0 ? (
                    <p style={{ color: "var(--muted)" }}>Complete your first PIN-verified delivery to see payout history.</p>
                  ) : (
                    historyData.deliveries.map((d) => (
                      <div className="history-row" key={d.id}>
                        <div>
                          <strong style={{ display: "block" }}>{d.restaurant_name} → {d.customer_name}</strong>
                          <small style={{ color: "var(--muted)" }}>{d.order_number} • {d.distance_km} km • PIN Verified ✓</small>
                        </div>
                        <strong style={{ color: "var(--green-dark)" }}>+₹{d.payout}</strong>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {tab === "profile" && (
              <div className="panel-card" style={{ maxWidth: 620 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 18 }}>
                  {riderInfo?.profile_photo_url ? (
                    <img src={`${API}${riderInfo.profile_photo_url}`} alt="" style={{ width: 64, height: 64, borderRadius: "50%", objectFit: "cover" }} />
                  ) : (
                    <div style={{ width: 64, height: 64, borderRadius: "50%", background: "var(--brand-bg)", color: "var(--brand)", display: "grid", placeItems: "center", fontWeight: 800, fontSize: 22 }}>
                      {(riderInfo?.full_name || "R").slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <h2 style={{ margin: 0 }}>{riderInfo?.full_name}</h2>
                    <small style={{ color: "var(--muted)" }}>{riderInfo?.email} • {riderInfo?.phone}</small>
                  </div>
                </div>
                <div className="history-list">
                  <div className="history-row"><span>Verification</span><strong>{riderInfo?.is_verified ? "Verified ✓" : "Pending Admin Approval"}</strong></div>
                  <div className="history-row"><span>Vehicle</span><strong>{riderInfo?.vehicle_type} • {riderInfo?.vehicle_reg_number}</strong></div>
                  <div className="history-row"><span>Driving Licence</span><strong>{riderInfo?.driving_licence}</strong></div>
                  <div className="history-row"><span>Address</span><strong>{riderInfo?.personal_address}</strong></div>
                  <div className="history-row"><span>Live GPS</span><strong>{riderLoc.lat.toFixed(4)}, {riderLoc.lng.toFixed(4)}</strong></div>
                </div>
                <button className="btn-primary orange" style={{ width: "100%", marginTop: 18 }} onClick={handleLogout}>
                  Sign Out
                </button>
              </div>
            )}
          </>
        )}
      </main>

      <nav className="mobile-nav">
        {[["duty", "🏠", "Duty"], ["delivery", "🧭", "Trip"], ["earnings", "₹", "Earnings"], ["profile", "👤", "Profile"]].map(([k, ic, lb]) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}><span>{ic}</span>{lb}</button>
        ))}
      </nav>

      {showAuth && (
        <>
          <div className="backdrop" onClick={() => setShowAuth(false)} />
          <div className="drawer">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <h2 style={{ margin: 0 }}>{authMode === "login" ? "Rider Login" : "Rider Registration"}</h2>
              <button onClick={() => setShowAuth(false)} style={{ border: 0, background: "var(--bg)", width: 32, height: 32, borderRadius: "50%" }}>✕</button>
            </div>
            <button type="button" onClick={() => setAuthMode(authMode === "login" ? "register" : "login")} style={{ border: 0, background: "transparent", color: "var(--brand)", fontWeight: 700, padding: 0, marginBottom: 10 }}>
              {authMode === "login" ? "New rider? Register with OTP & Licence →" : "Already registered? Sign In →"}
            </button>
            {authErr && <div style={{ background: "#fff1f3", color: "#c92a3e", padding: 10, borderRadius: 8, fontSize: 13, fontWeight: 600, marginBottom: 8 }}>{authErr}</div>}

            <form onSubmit={handleAuthSubmit}>
              {authMode === "register" && (
                <>
                  <label className="field-label">Full Name</label>
                  <input className="field-input" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
                  <label className="field-label">Mobile Number & OTP</label>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input className="field-input" required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                    <button type="button" className="btn-ghost" style={{ height: 46, whiteSpace: "nowrap", padding: "0 12px" }} onClick={handleSendOtp}>Send OTP</button>
                  </div>
                  <input className="field-input" style={{ marginTop: 8 }} placeholder="6-digit OTP" value={form.otp_code} onChange={(e) => setForm({ ...form, otp_code: e.target.value })} />
                  {otpHint && <small style={{ color: "var(--green-dark)", fontWeight: 700 }}>Dev OTP: {otpHint}</small>}
                  <label className="field-label">Personal Address</label>
                  <input className="field-input" required value={form.personal_address} onChange={(e) => setForm({ ...form, personal_address: e.target.value })} />
                  <label className="field-label">Profile Photo</label>
                  <input type="file" accept="image/*" onChange={(e) => handlePhotoUpload(e.target.files?.[0])} />
                  <label className="field-label">Vehicle Type</label>
                  <select className="field-input" value={form.vehicle_type} onChange={(e) => setForm({ ...form, vehicle_type: e.target.value })}>
                    <option value="bike">Bike</option>
                    <option value="scooter">Scooter</option>
                    <option value="ev">Electric Scooter</option>
                    <option value="cycle">Cycle</option>
                  </select>
                  <label className="field-label">Vehicle Registration Number</label>
                  <input className="field-input" required value={form.vehicle_reg_number} onChange={(e) => setForm({ ...form, vehicle_reg_number: e.target.value })} placeholder="TS09AB1234" />
                  <label className="field-label">Driving Licence Number</label>
                  <input className="field-input" required value={form.driving_licence} onChange={(e) => setForm({ ...form, driving_licence: e.target.value })} placeholder="TS09-2023-12345" />
                </>
              )}

              <label className="field-label">Email</label>
              <input className="field-input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              <label className="field-label">Password</label>
              <input className="field-input" type="password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <button className="btn-primary orange" style={{ width: "100%", marginTop: 16 }} type="submit">
                {authMode === "login" ? "SIGN IN" : "REGISTER RIDER"}
              </button>
              {authMode === "login" && (
                <button type="button" className="btn-ghost" style={{ width: "100%", marginTop: 10 }} onClick={() => setForm({ ...form, email: "rider@swiftcart.in", password: "Rider@1234" })}>
                  Fill Seeded Rider Credentials
                </button>
              )}
            </form>
          </div>
        </>
      )}

      {toast && <div className="toast" onClick={() => setToast("")}>{toast}</div>}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
