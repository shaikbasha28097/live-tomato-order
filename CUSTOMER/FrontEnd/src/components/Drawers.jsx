import React, { useState } from "react";
import { FlameLogo, IconBag, IconHome, IconPercent, IconPin, IconSearch, IconUser } from "./Icons";
import { askVoiceAi, loginCustomerV1, registerCustomerV1, sendOtp, verifyOtp } from "../api";
import { speakText } from "../data/i18n";

export function LocationDrawer({ open, onClose, addresses, selected, onSelect, onDetectGPS, onAddAddress }) {
  const [search, setSearch] = useState("");
  const [newLabel, setNewLabel] = useState("Home");
  const [newLine, setNewLine] = useState("");

  if (!open) return null;

  const filtered = addresses.filter(
    (a) =>
      (a.label || "").toLowerCase().includes(search.toLowerCase()) ||
      (a.line1 || a.line || "").toLowerCase().includes(search.toLowerCase())
  );

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!newLine.trim()) return;
    await onAddAddress({
      label: newLabel,
      line1: newLine.trim(),
      city: "Hyderabad",
      latitude: selected?.lat || selected?.latitude || 17.4319,
      longitude: selected?.lng || selected?.longitude || 78.4092,
      is_default: true,
    });
    setNewLine("");
    onClose();
  };

  return (
    <>
      <div className="backdrop" onClick={onClose} />
      <div className="drawer left">
        <div className="drawer-header">
          <h2 style={{ fontSize: 22 }}>Select delivery location</h2>
          <button className="drawer-close" onClick={onClose}>✕</button>
        </div>

        <input
          className="field-input"
          placeholder="Search saved area, street name..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <button
          onClick={() => {
            onDetectGPS();
            onClose();
          }}
          style={{
            marginTop: 14,
            width: "100%",
            padding: "14px 16px",
            border: "1px solid var(--line)",
            borderRadius: 10,
            background: "#fff",
            textAlign: "left",
            display: "flex",
            alignItems: "center",
            gap: 12,
          }}
        >
          <span style={{ color: "var(--brand)" }}><IconPin size={20} /></span>
          <div>
            <strong style={{ display: "block", fontSize: 14.5 }}>Detect current GPS location</strong>
            <small style={{ color: "var(--muted)" }}>Accurate door-step pin</small>
          </div>
        </button>

        <h4 style={{ fontSize: 12, letterSpacing: 1, color: "var(--muted)", margin: "24px 0 12px" }}>
          SAVED ADDRESSES
        </h4>
        <div style={{ display: "grid", gap: 10 }}>
          {filtered.map((addr) => (
            <button
              key={addr.id}
              className={`addr-card ${selected.id === addr.id ? "selected" : ""}`}
              onClick={() => {
                onSelect(addr);
                onClose();
              }}
            >
              <b>{addr.label}</b>
              <p style={{ marginBottom: 4 }}>{addr.line1 || addr.line}</p>
            </button>
          ))}
        </div>

        <form onSubmit={handleAdd} style={{ marginTop: 22, paddingTop: 18, borderTop: "1px solid var(--line-soft)" }}>
          <h4 style={{ margin: "0 0 8px", fontSize: 14 }}>Add new delivery address</h4>
          <select className="field-input" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} style={{ height: 40, marginBottom: 8 }}>
            <option>Home</option>
            <option>Work</option>
            <option>Friends</option>
            <option>Other</option>
          </select>
          <input
            className="field-input"
            placeholder="Door no, street, landmark, city"
            value={newLine}
            onChange={(e) => setNewLine(e.target.value)}
          />
          <button className="btn-primary" type="submit" style={{ height: 42 }}>
            Save & Deliver Here
          </button>
        </form>
      </div>
    </>
  );
}

export function AuthDrawer({ open, onClose, onAuthenticated, onToast }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("Plot 42, Road No. 36, Jubilee Hills, Hyderabad");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [devOtpHint, setDevOtpHint] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  const handleSendOtp = async () => {
    setError("");
    if (phone.replace(/\D/g, "").length < 7) {
      setError("Enter a valid mobile number first.");
      return;
    }
    try {
      const res = await sendOtp(phone, "register");
      setOtpSent(true);
      setOtpVerified(false);
      if (res.dev_otp) {
        setDevOtpHint(res.dev_otp);
        setOtp(res.dev_otp);
      }
      onToast(res.dev_otp ? `OTP sent (Dev OTP: ${res.dev_otp})` : "OTP sent to your mobile!");
    } catch (err) {
      setError(err.message);
    }
  };

  const handleVerifyOtp = async () => {
    setError("");
    try {
      await verifyOtp(phone, otp, "register");
      setOtpVerified(true);
      onToast("Mobile number verified!");
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (mode === "login") {
        const data = await loginCustomerV1(email, password);
        onAuthenticated({ token: data.access_token, ...data.user });
        onToast(`Welcome back, ${data.user.full_name}!`);
      } else {
        const data = await registerCustomerV1({
          full_name: name,
          email,
          phone,
          password,
          address,
          city: "Hyderabad",
          latitude: 17.4319,
          longitude: 78.4092,
          otp_code: otp || null,
          language: "en",
        });
        onAuthenticated({ token: data.access_token, ...data.user });
        onToast("Account created & verified!");
      }
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="backdrop" onClick={onClose} />
      <div className="drawer right">
        <div className="drawer-header">
          <div>
            <h2>{mode === "login" ? "Login" : "Customer Sign Up"}</h2>
            <p style={{ margin: "6px 0 0", fontSize: 13.5, color: "var(--muted)" }}>
              or{" "}
              <button
                type="button"
                onClick={() => {
                  setMode(mode === "login" ? "signup" : "login");
                  setError("");
                }}
                style={{ border: 0, background: "transparent", color: "var(--brand)", fontWeight: 700, padding: 0 }}
              >
                {mode === "login" ? "create a verified account" : "login to your account"}
              </button>
            </p>
          </div>
          <button className="drawer-close" onClick={onClose}>✕</button>
        </div>

        {error && (
          <div style={{ background: "#fff1f3", color: "#c92a3e", padding: "10px 12px", borderRadius: 8, fontSize: 13, fontWeight: 600, marginBottom: 12 }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {mode === "signup" && (
            <>
              <label className="field-label">Full name</label>
              <input className="field-input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Aarav Kumar" />

              <label className="field-label">Mobile number & OTP verification</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input className="field-input" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9876543210" />
                <button type="button" className="btn-outline" style={{ height: 46, whiteSpace: "nowrap" }} onClick={handleSendOtp}>
                  {otpSent ? "Resend" : "Send OTP"}
                </button>
              </div>
              {otpSent && (
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <input className="field-input" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="6-digit OTP" />
                  <button type="button" className="btn-primary green" style={{ width: 110, marginTop: 0, height: 46 }} onClick={handleVerifyOtp}>
                    {otpVerified ? "Verified ✓" : "Verify"}
                  </button>
                </div>
              )}
              {devOtpHint && (
                <small style={{ display: "block", color: "var(--green-dark)", marginTop: 4, fontWeight: 700 }}>
                  Dev Preview OTP: {devOtpHint}
                </small>
              )}

              <label className="field-label">Delivery address</label>
              <input className="field-input" required value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Flat, street, area" />
            </>
          )}

          <label className="field-label">{mode === "login" ? "Email or mobile number" : "Email address"}</label>
          <input className="field-input" type="text" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="customer@swiftcart.in" />

          <label className="field-label">Password</label>
          <input className="field-input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />

          <button className="btn-primary" type="submit" disabled={loading}>
            {loading ? "Connecting..." : mode === "login" ? "SIGN IN" : "CREATE ACCOUNT"}
          </button>

          {mode === "login" && (
            <button
              type="button"
              className="btn-outline"
              style={{ width: "100%", marginTop: 10, fontSize: 12.5 }}
              onClick={() => {
                setEmail("customer@swiftcart.in");
                setPassword("Customer@1234");
              }}
            >
              Fill Seeded Customer Credentials
            </button>
          )}
        </form>
      </div>
    </>
  );
}

export function SupportDrawer({ open, onClose, token, activeOrder, language = "en" }) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([
    {
      from: "bot",
      text: "Hi! I'm your AI Support & Order Assistant (English, Hindi & Telugu). Ask about your order status, live ETA, biryani/pizza near you, or recommendations!",
    },
  ]);

  if (!open) return null;

  const send = async (text) => {
    const q = (text ?? input).trim();
    if (!q) return;
    setMessages((m) => [...m, { from: "user", text: q }]);
    setInput("");
    try {
      const res = await askVoiceAi({
        token,
        text: q,
        language,
        order_id: activeOrder?.id || null,
      });
      setMessages((m) => [...m, { from: "bot", text: res.reply_text }]);
      speakText(res.reply_text, language);
    } catch (err) {
      setMessages((m) => [...m, { from: "bot", text: `Unable to reach AI server: ${err.message}` }]);
    }
  };

  return (
    <>
      <div className="backdrop" onClick={onClose} />
      <div className="drawer right">
        <div className="drawer-header">
          <div>
            <h2>AI Help & Voice Assistant</h2>
            <small style={{ color: "var(--muted)" }}>Real-time order lookup + speech replies</small>
          </div>
          <button className="drawer-close" onClick={onClose}>✕</button>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {["Where is my order?", "Recommend best near me", "Find Biryani", "Open cart"].map((chip) => (
            <button
              key={chip}
              className="filter-pill"
              style={{ height: 32, fontSize: 12 }}
              onClick={() => send(chip)}
            >
              {chip}
            </button>
          ))}
        </div>

        <div className="support-msgs">
          {messages.map((m, i) => (
            <div key={i} className={`msg-bubble ${m.from}`}>{m.text}</div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          style={{ display: "flex", gap: 8 }}
        >
          <input
            className="field-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask in EN, HI, or TE..."
          />
          <button className="btn-primary" type="submit" style={{ width: 92, marginTop: 0, height: 46 }}>
            Send
          </button>
        </form>
      </div>
    </>
  );
}

export function MobileBottomNav({ view, onNavigate, cartCount, user, onOpenAuth }) {
  return (
    <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
      <button className={view === "home" ? "active" : ""} onClick={() => onNavigate("home")}>
        <IconHome size={19} />
        Home
      </button>
      <button className={view === "search" ? "active" : ""} onClick={() => onNavigate("search")}>
        <IconSearch size={19} />
        Search
      </button>
      <button className={view === "offers" ? "active" : ""} onClick={() => onNavigate("offers")}>
        <IconPercent size={19} />
        Offers
      </button>
      <button className={view === "cart" ? "active" : ""} onClick={() => onNavigate("cart")}>
        <IconBag size={19} />
        Cart{cartCount ? ` (${cartCount})` : ""}
      </button>
      <button
        className={view === "account" ? "active" : ""}
        onClick={() => (user ? onNavigate("account") : onOpenAuth())}
      >
        <IconUser size={19} />
        Account
      </button>
    </nav>
  );
}

export function Footer({ onNavigate, onOpenHelp }) {
  return (
    <>
      <div className="app-promo">
        <div className="container app-promo-inner">
          <h3>For better experience, download the SwiftCart app now</h3>
          <div className="store-badges">
            <button className="store-badge">
              <small>Get it on</small>
              <strong>Google Play</strong>
            </button>
            <button className="store-badge">
              <small>Download on the</small>
              <strong>App Store</strong>
            </button>
          </div>
        </div>
      </div>
      <footer className="site-footer">
        <div className="container footer-grid">
          <div>
            <div className="footer-brand">
              <span className="brand-mark" style={{ width: 34, height: 34, borderRadius: 10 }}>
                <FlameLogo size={18} />
              </span>
              SwiftCart
            </div>
            <p style={{ fontSize: 13.5, lineHeight: 1.6, margin: 0 }}>
              © 2026 SwiftCart Hyperlocal Delivery Ecosystem.
              <br />
              Connected Customer, Rider, Seller & Admin Platform.
            </p>
          </div>
          <div>
            <h4>Apps</h4>
            <ul>
              <li><button onClick={() => onNavigate("home")}>Customer App</button></li>
              <li><a href="http://localhost:5174" target="_blank" rel="noreferrer">Rider Portal (5174)</a></li>
              <li><a href="http://localhost:5175" target="_blank" rel="noreferrer">Seller Hub (5175)</a></li>
              <li><a href="http://localhost:5176" target="_blank" rel="noreferrer">Admin Console (5176)</a></li>
            </ul>
          </div>
          <div>
            <h4>Contact us</h4>
            <ul>
              <li><button onClick={onOpenHelp}>AI Help & Voice</button></li>
              <li><button onClick={() => onNavigate("track")}>Track Live Order</button></li>
            </ul>
          </div>
          <div>
            <h4>We deliver to</h4>
            <ul>
              <li>Hyderabad</li>
              <li>Bangalore</li>
              <li>Mumbai</li>
              <li>Delhi & Pune</li>
            </ul>
          </div>
        </div>
      </footer>
    </>
  );
}
