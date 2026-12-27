import React from "react";
import {
  FlameLogo,
  IconChevronDown,
  IconHelp,
  IconPercent,
  IconSearch,
  IconUser,
} from "./Icons";
import { TRANSLATIONS } from "../data/i18n";

export function Header({
  view,
  onNavigate,
  address,
  onOpenLocation,
  cartCount,
  user,
  onOpenAuth,
  onOpenHelp,
  activeOrder,
  language = "en",
  onChangeLanguage,
}) {
  const t = TRANSLATIONS[language] || TRANSLATIONS.en;

  return (
    <header className="nav">
      <div className="nav-inner">
        <div className="nav-left">
          <button className="brand-btn" onClick={() => onNavigate("home")} aria-label="SwiftCart Home">
            <span className="brand-mark">
              <FlameLogo size={24} />
            </span>
            <span className="brand-name">SwiftCart</span>
          </button>

          <button className="location-btn" onClick={onOpenLocation}>
            <span className="location-label">{address.label}</span>
            <span className="location-line">{address.line1 || address.line}</span>
            <span className="location-chevron">
              <IconChevronDown size={16} />
            </span>
          </button>
        </div>

        <nav className="nav-links" aria-label="Primary">
          <select
            value={language}
            onChange={(e) => onChangeLanguage?.(e.target.value)}
            aria-label="Language"
            style={{
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "6px 8px",
              fontSize: 12.5,
              fontWeight: 700,
              background: "#fff",
              color: "var(--ink-2)",
            }}
          >
            <option value="en">EN</option>
            <option value="hi">हिंदी</option>
            <option value="te">తెలుగు</option>
          </select>

          <button
            className={`nav-item ${view === "search" ? "active" : ""}`}
            onClick={() => onNavigate("search")}
          >
            <IconSearch size={18} />
            <span className="label-text">{t.search}</span>
          </button>

          <button
            className={`nav-item ${view === "offers" ? "active" : ""}`}
            onClick={() => onNavigate("offers")}
          >
            <IconPercent size={18} />
            <span className="label-text">{t.offers}</span>
            <span className="nav-new">NEW</span>
          </button>

          <button className="nav-item" onClick={onOpenHelp}>
            <IconHelp size={18} />
            <span className="label-text">{t.help}</span>
          </button>

          {activeOrder && !["delivered", "cancelled", "DELIVERED", "CANCELLED"].includes(activeOrder.status) && (
            <button
              className={`nav-item ${view === "track" ? "active" : ""}`}
              onClick={() => onNavigate("track")}
            >
              <span className="track-pulse-dot" />
              <span className="label-text">{t.track}</span>
            </button>
          )}

          <button
            className={`nav-item ${view === "account" ? "active" : ""}`}
            onClick={() => (user ? onNavigate("account") : onOpenAuth())}
          >
            <IconUser size={18} />
            <span className="label-text">{user ? (user.full_name || user.name || "Account").split(" ")[0] : t.signIn}</span>
          </button>

          <button
            className={`nav-item ${view === "cart" ? "active" : ""}`}
            onClick={() => onNavigate("cart")}
          >
            <span className={`nav-cart-badge ${cartCount ? "" : "empty"}`}>{cartCount}</span>
            <span className="label-text">{t.cart}</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
