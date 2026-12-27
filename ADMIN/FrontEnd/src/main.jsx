import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const API = import.meta.env?.VITE_API_URL || "http://localhost:8000";
const WS_BASE = API.replace(/^http/i, "ws");

async function apiReq(path, { token, ...opts } = {}) {
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...opts.headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || data.error?.message || `Error ${res.status}`);
  return data;
}

function App() {
  const [token, setToken] = useState(() => localStorage.getItem("adminToken") || "");
  const [tab, setTab] = useState("overview");
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [roleFilter, setRoleFilter] = useState("");
  const [orders, setOrders] = useState([]);
  const [live, setLive] = useState({ active_orders: [], riders: [] });
  const [complaints, setComplaints] = useState([]);
  const [activity, setActivity] = useState([]);
  const [toast, setToast] = useState("");
  const [loginForm, setLoginForm] = useState({ email: "admin@swiftcart.in", password: "" });
  const [loginErr, setLoginErr] = useState("");

  const notify = (m) => setToast(m);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const loadAll = async (tok = token) => {
    if (!tok) return;
    try {
      const [ov, us, ords, lv, cp, ac] = await Promise.all([
        apiReq("/api/v1/admin/overview", { token: tok }),
        apiReq(`/api/v1/admin/users${roleFilter ? `?role=${roleFilter}` : ""}`, { token: tok }),
        apiReq("/api/v1/admin/orders", { token: tok }),
        apiReq("/api/v1/admin/live", { token: tok }),
        apiReq("/api/v1/admin/complaints", { token: tok }),
        apiReq("/api/v1/admin/activity", { token: tok }),
      ]);
      setOverview(ov);
      setUsers(us);
      setOrders(ords);
      setLive(lv);
      setComplaints(cp);
      setActivity(ac);
    } catch (err) {
      notify(err.message);
    }
  };

  useEffect(() => {
    if (token) loadAll(token);
  }, [token, roleFilter]);

  useEffect(() => {
    if (!token) return;
    const ws = new WebSocket(`${WS_BASE}/ws/admin`);
    const ping = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send("ping");
    }, 15000);
    ws.onmessage = (evt) => {
      if (evt.data === "pong") return;
      loadAll(token);
    };
    return () => {
      clearInterval(ping);
      ws.close();
    };
  }, [token]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginErr("");
    try {
      const data = await apiReq("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier: loginForm.email, password: loginForm.password }),
      });
      if (data.role !== "admin") throw new Error("Admin account required.");
      localStorage.setItem("adminToken", data.access_token);
      setToken(data.access_token);
    } catch (err) {
      setLoginErr(err.message);
    }
  };

  const toggleSuspend = async (u) => {
    try {
      await apiReq(`/api/v1/admin/users/${u.id}/status`, {
        method: "POST",
        token,
        body: JSON.stringify({ is_suspended: !u.is_suspended }),
      });
      notify(u.is_suspended ? `${u.full_name} reactivated` : `${u.full_name} suspended`);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  };

  const verifyRider = async (riderId, next) => {
    try {
      await apiReq(`/api/v1/admin/riders/${riderId}/verify`, {
        method: "POST",
        token,
        body: JSON.stringify({ is_verified: next }),
      });
      notify(next ? "Rider verified!" : "Verification revoked");
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  };

  const verifySeller = async (sellerId, next) => {
    try {
      await apiReq(`/api/v1/admin/sellers/${sellerId}/verify`, {
        method: "POST",
        token,
        body: JSON.stringify({ is_verified: next }),
      });
      notify(next ? "Seller & outlet verified!" : "Verification revoked");
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  };

  const resolveComplaint = async (id) => {
    const note = window.prompt("Enter resolution note:", "Issue reviewed and resolved with customer credit.");
    if (!note) return;
    try {
      await apiReq(`/api/v1/admin/complaints/${id}/resolve`, {
        method: "POST",
        token,
        body: JSON.stringify({ resolution: note }),
      });
      notify("Complaint resolved.");
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  };

  if (!token) {
    return (
      <div className="login-shell">
        <form className="login-card" onSubmit={handleLogin}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
            <div className="brand-mark">S</div>
            <div>
              <strong style={{ fontSize: 19 }}>SwiftControl</strong>
              <div style={{ fontSize: 11, color: "var(--brand)", fontWeight: 800 }}>ADMIN CONSOLE</div>
            </div>
          </div>
          <h1 style={{ margin: "0 0 6px", fontSize: 24 }}>Platform Command Center</h1>
          <p style={{ margin: "0 0 14px", fontSize: 13.5, color: "var(--muted)" }}>
            Monitor live deliveries, verify riders & sellers, manage complaints & revenue.
          </p>
          {loginErr && <div className="badge red" style={{ display: "block", padding: 10, borderRadius: 8, marginBottom: 10 }}>{loginErr}</div>}
          <label className="field-label">Admin Email</label>
          <input className="field-input" type="email" required value={loginForm.email} onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })} />
          <label className="field-label">Password</label>
          <input className="field-input" type="password" required value={loginForm.password} onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })} placeholder="Admin@1234" />
          <button className="btn btn-orange" type="submit" style={{ width: "100%", height: 44, marginTop: 16, fontSize: 14 }}>
            Enter Console
          </button>
          <button type="button" className="btn btn-ghost" style={{ width: "100%", marginTop: 10 }} onClick={() => setLoginForm({ email: "admin@swiftcart.in", password: "Admin@1234" })}>
            Fill Seeded Admin Credentials
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand-row">
          <div className="brand-mark">S</div>
          <span><strong>SwiftControl</strong><br /><small style={{ color: "#ff8c52", fontSize: 10, fontWeight: 800 }}>ADMIN</small></span>
        </div>
        <nav className="side-nav">
          {[
            ["overview", "Overview"],
            ["users", "Users & Verify"],
            ["live", "Live Monitor"],
            ["orders", "All Orders"],
            ["complaints", "Complaints"],
            ["activity", "Activity Logs"],
          ].map(([k, lbl]) => (
            <button key={k} className={`side-btn ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}>
              <span className="lbl">{lbl}</span>
            </button>
          ))}
        </nav>
        <button
          className="side-btn"
          style={{ marginTop: "auto", color: "#ff8b8b" }}
          onClick={() => {
            localStorage.removeItem("adminToken");
            setToken("");
          }}
        >
          <span className="lbl">Sign Out</span>
        </button>
      </aside>

      <div className="main">
        <header className="topbar">
          <h1>
            {tab === "overview" && "Platform Overview"}
            {tab === "users" && "Customers, Riders & Sellers"}
            {tab === "live" && "Live Deliveries & Rider GPS"}
            {tab === "orders" && "All Platform Orders"}
            {tab === "complaints" && "Complaints Management"}
            {tab === "activity" && "System Activity Audit"}
          </h1>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="live-pill"><span className="live-dot" /> WebSocket Live</span>
            <button className="btn btn-ghost" onClick={() => loadAll()}>↻ Refresh</button>
          </div>
        </header>

        <div className="content">
          {tab === "overview" && overview && (
            <>
              <div className="kpi-grid">
                <div className="kpi-card"><small>Customers</small><strong>{overview.customers}</strong></div>
                <div className="kpi-card"><small>Riders</small><strong>{overview.riders}</strong></div>
                <div className="kpi-card"><small>Sellers</small><strong>{overview.sellers}</strong></div>
                <div className="kpi-card"><small>Active Orders</small><strong style={{ color: "var(--brand)" }}>{overview.active_orders}</strong></div>
                <div className="kpi-card"><small>Delivered</small><strong style={{ color: "var(--green)" }}>{overview.delivered_orders}</strong></div>
                <div className="kpi-card"><small>Gross Revenue</small><strong>₹{overview.gross_revenue}</strong></div>
                <div className="kpi-card"><small>Commission (18%)</small><strong>₹{overview.commission_estimate}</strong></div>
                <div className="kpi-card"><small>Pending Verifications</small><strong style={{ color: "var(--amber)" }}>{overview.pending_verifications}</strong></div>
              </div>
              <div className="grid-2">
                <div className="panel">
                  <h3 style={{ marginTop: 0 }}>Latest Orders</h3>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Order</th><th>Restaurant</th><th>Status</th><th>Total</th></tr></thead>
                      <tbody>
                        {orders.slice(0, 6).map((o) => (
                          <tr key={o.id}>
                            <td><strong>{o.order_number}</strong></td>
                            <td>{o.restaurant_name}</td>
                            <td><span className={`badge ${o.status === "delivered" ? "green" : o.status === "cancelled" ? "red" : "orange"}`}>{o.status}</span></td>
                            <td>₹{o.total}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="panel">
                  <h3 style={{ marginTop: 0 }}>Recent System Events</h3>
                  {activity.slice(0, 8).map((a) => (
                    <div key={a.id} style={{ padding: "9px 0", borderBottom: "1px solid var(--line-soft)", fontSize: 13 }}>
                      <strong>{a.action}</strong> <span className="badge amber">{a.role}</span>
                      <div style={{ color: "var(--muted)", fontSize: 12 }}>{a.details}</div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === "users" && (
            <div className="panel">
              <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
                {[["", "All"], ["customer", "Customers"], ["rider", "Riders"], ["seller", "Sellers"]].map(([val, lbl]) => (
                  <button key={val} className={`btn ${roleFilter === val ? "btn-orange" : "btn-ghost"}`} onClick={() => setRoleFilter(val)}>{lbl}</button>
                ))}
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Name</th><th>Email / Phone</th><th>Role</th><th>Verified</th><th>Status</th><th>Actions</th></tr></thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td><strong>{u.full_name}</strong></td>
                        <td>{u.email}<br /><small style={{ color: "var(--muted)" }}>{u.phone}</small></td>
                        <td><span className="badge amber">{u.role}</span></td>
                        <td>
                          {u.role === "rider" && <span className={`badge ${u.is_verified ? "green" : "amber"}`}>{u.is_verified ? "Verified" : "Pending"}</span>}
                          {u.role === "seller" && <span className={`badge ${u.is_verified ? "green" : "amber"}`}>{u.is_verified ? "Verified" : "Pending"}</span>}
                          {u.role === "customer" && <span className="badge green">{u.phone_verified ? "OTP ✓" : "Email"}</span>}
                        </td>
                        <td><span className={`badge ${u.is_suspended ? "red" : "green"}`}>{u.is_suspended ? "Suspended" : "Active"}</span></td>
                        <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {u.role === "rider" && u.rider_id && (
                            <button className="btn btn-green" onClick={() => verifyRider(u.rider_id, !u.is_verified)}>
                              {u.is_verified ? "Revoke" : "Verify"}
                            </button>
                          )}
                          {u.role === "seller" && u.seller_id && (
                            <button className="btn btn-green" onClick={() => verifySeller(u.seller_id, !u.is_verified)}>
                              {u.is_verified ? "Revoke" : "Verify"}
                            </button>
                          )}
                          {u.role !== "admin" && (
                            <button className="btn btn-red" onClick={() => toggleSuspend(u)}>
                              {u.is_suspended ? "Activate" : "Suspend"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "live" && (
            <div className="grid-2">
              <div className="panel">
                <h3 style={{ marginTop: 0 }}>Online Riders & GPS Coordinates ({live.riders.length})</h3>
                {live.riders.map((r) => (
                  <div key={r.id} style={{ padding: "12px 0", borderBottom: "1px solid var(--line-soft)", display: "flex", justifyContent: "space-between" }}>
                    <div>
                      <strong>🛵 {r.name}</strong>
                      <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{r.vehicle_reg_number} • {r.is_verified ? "Verified" : "Pending"}</div>
                    </div>
                    <div style={{ textAlign: "right", fontSize: 12.5 }}>
                      <code>{r.lat?.toFixed(4)}, {r.lng?.toFixed(4)}</code>
                    </div>
                  </div>
                ))}
              </div>
              <div className="panel">
                <h3 style={{ marginTop: 0 }}>Active Deliveries ({live.active_orders.length})</h3>
                {live.active_orders.map((o) => (
                  <div key={o.id} style={{ padding: "12px 0", borderBottom: "1px solid var(--line-soft)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <strong>{o.order_number} • {o.restaurant_name}</strong>
                      <span className="badge orange">{o.status}</span>
                    </div>
                    <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 4 }}>
                      Customer: {o.customer_name} • Rider: {o.rider?.name || "Unassigned"} • {o.distance_km} km • ETA {o.eta_minutes}m
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "orders" && (
            <div className="panel">
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Order</th><th>Customer</th><th>Restaurant</th><th>Rider</th><th>Payment</th><th>Status</th><th>Total</th></tr></thead>
                  <tbody>
                    {orders.map((o) => (
                      <tr key={o.id}>
                        <td><strong>{o.order_number}</strong></td>
                        <td>{o.customer_name}</td>
                        <td>{o.restaurant_name}</td>
                        <td>{o.rider?.name || "—"}</td>
                        <td>{o.payment_method?.toUpperCase()} ({o.payment_status})</td>
                        <td><span className={`badge ${o.status === "delivered" ? "green" : o.status === "cancelled" ? "red" : "orange"}`}>{o.status}</span></td>
                        <td><strong>₹{o.total}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "complaints" && (
            <div className="panel">
              {complaints.length === 0 ? (
                <p style={{ color: "var(--muted)" }}>No complaints filed yet.</p>
              ) : (
                complaints.map((c) => (
                  <div key={c.id} style={{ padding: 14, border: "1px solid var(--line)", borderRadius: 12, marginBottom: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                    <div>
                      <strong>{c.subject}</strong> <span className={`badge ${c.status === "resolved" ? "green" : "red"}`}>{c.status}</span>
                      <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 4 }}>{c.user_name}: {c.message}</div>
                      {c.resolution && <div style={{ fontSize: 12.5, color: "var(--green)", marginTop: 4 }}>Resolution: {c.resolution}</div>}
                    </div>
                    {c.status !== "resolved" && (
                      <button className="btn btn-green" onClick={() => resolveComplaint(c.id)}>Resolve</button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "activity" && (
            <div className="panel">
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Time</th><th>Role</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
                  <tbody>
                    {activity.map((a) => (
                      <tr key={a.id}>
                        <td style={{ whiteSpace: "nowrap", fontSize: 12 }}>{new Date(a.created_at).toLocaleString()}</td>
                        <td><span className="badge amber">{a.role}</span></td>
                        <td><strong>{a.action}</strong></td>
                        <td>{a.entity_type}</td>
                        <td>{a.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {toast && <div className="toast" onClick={() => setToast("")}>{toast}</div>}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
