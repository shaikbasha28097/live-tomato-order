import React, { useState } from "react";
import { COUPONS } from "../data/catalog";
import { DietBadge, IconChevronDown, IconSearch } from "./Icons";

export function RestaurantMenuView({
  restaurant,
  city,
  cart,
  onBack,
  onAddItem,
  onUpdateQty,
  onApplyCoupon,
  onOpenCart,
}) {
  const [menuQuery, setMenuQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [nonVegOnly, setNonVegOnly] = useState(false);
  const [bestsellerOnly, setBestsellerOnly] = useState(false);
  const [collapsed, setCollapsed] = useState({});
  const [customDish, setCustomDish] = useState(null);
  const [selectedAddon, setSelectedAddon] = useState(null);

  const getItemQty = (itemId) =>
    cart.filter((c) => c.id === itemId).reduce((sum, c) => sum + c.qty, 0);

  const cartCount = cart.reduce((sum, c) => sum + c.qty, 0);
  const cartSubtotal = cart.reduce((sum, c) => sum + c.price * c.qty, 0);

  const toggleGroup = (cat) => {
    setCollapsed((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const handleAddClick = (dish) => {
    if (dish.addons?.length && getItemQty(dish.id) === 0) {
      setCustomDish(dish);
      setSelectedAddon(null);
      return;
    }
    onAddItem(restaurant, dish);
  };

  const confirmCustomAdd = () => {
    if (!customDish) return;
    let extraPrice = 0;
    if (selectedAddon) {
      const m = selectedAddon.match(/₹(\d+)/);
      if (m) extraPrice = Number(m[1]);
    }
    onAddItem(restaurant, {
      ...customDish,
      price: customDish.price + extraPrice,
      addonLabel: selectedAddon || "",
    });
    setCustomDish(null);
  };

  return (
    <div className="container-narrow" style={{ paddingBottom: 100 }}>
      <div className="breadcrumb">
        <button onClick={onBack}>Home</button>
        <span>/</span>
        <span>{city}</span>
        <span>/</span>
        <strong>{restaurant.name}</strong>
      </div>

      <h1 className="menu-hero-title">{restaurant.name}</h1>

      <div className="menu-summary-shell">
        <div className="menu-summary-card">
          <div className="menu-rating-row">
            <span className="rating-circle">★</span>
            <span>
              {restaurant.rating} ({restaurant.ratingCount})
            </span>
            <span>•</span>
            <span>₹{restaurant.costForTwo} for two</span>
          </div>
          <span className="menu-cuisine-link">{restaurant.cuisines.join(", ")}</span>
          <div className="menu-outlet-timeline">
            <div className="outlet-dots">
              <span />
              <i />
              <span />
            </div>
            <div className="outlet-text">
              <div>
                <b>Outlet</b>
                <span>{restaurant.locality}</span>
              </div>
              <div>
                <b>{restaurant.deliveryTime}</b>
                <span>• {restaurant.distance} away</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Deals for you */}
      <h2 style={{ fontSize: 19, fontWeight: 800, margin: "0 0 8px" }}>Deals for you</h2>
      <div className="deals-strip">
        {COUPONS.slice(0, 3).map((coupon) => (
          <div
            key={coupon.code}
            className="deal-tile"
            role="button"
            tabIndex={0}
            onClick={() => onApplyCoupon(coupon)}
            onKeyDown={(e) => e.key === "Enter" && onApplyCoupon(coupon)}
          >
            <div className="deal-badge">%</div>
            <div>
              <strong>{coupon.title}</strong>
              <small>USE {coupon.code}</small>
            </div>
          </div>
        ))}
      </div>

      <div className="menu-heading-divider">❖ MENU ❖</div>

      <div className="menu-search-box">
        <input
          value={menuQuery}
          onChange={(e) => setMenuQuery(e.target.value)}
          placeholder="Search for dishes"
        />
        <span className="menu-search-icon">
          <IconSearch size={18} />
        </span>
      </div>

      <div className="menu-diet-bar">
        <button
          className={`toggle-chip ${vegOnly ? "active-veg" : ""}`}
          onClick={() => {
            setVegOnly((v) => !v);
            if (!vegOnly) setNonVegOnly(false);
          }}
        >
          <DietBadge veg /> Veg Only
        </button>
        <button
          className={`toggle-chip ${nonVegOnly ? "active-nonveg" : ""}`}
          onClick={() => {
            setNonVegOnly((v) => !v);
            if (!nonVegOnly) setVegOnly(false);
          }}
        >
          <DietBadge veg={false} /> Non-Veg
        </button>
        <button
          className={`toggle-chip ${bestsellerOnly ? "active" : ""}`}
          onClick={() => setBestsellerOnly((v) => !v)}
        >
          ★ Bestseller
        </button>
      </div>

      {restaurant.menu.map((group) => {
        const items = group.items.filter((item) => {
          if (vegOnly && !item.veg) return false;
          if (nonVegOnly && item.veg) return false;
          if (bestsellerOnly && !item.bestseller) return false;
          if (menuQuery && !`${item.name} ${item.description}`.toLowerCase().includes(menuQuery.toLowerCase())) return false;
          return true;
        });
        if (!items.length) return null;
        const isCollapsed = collapsed[group.category];
        return (
          <section className="menu-cat-group" key={group.category}>
            <button className="menu-cat-header" onClick={() => toggleGroup(group.category)}>
              <span>
                {group.category} ({items.length})
              </span>
              <span style={{ transform: isCollapsed ? "rotate(180deg)" : "none", transition: "transform 0.2s" }}>
                <IconChevronDown size={18} />
              </span>
            </button>
            {!isCollapsed &&
              items.map((dish) => {
                const qty = getItemQty(dish.id);
                return (
                  <article className="dish-row" key={dish.id}>
                    <div className="dish-info">
                      <div className="dish-flags">
                        <DietBadge veg={dish.veg} />
                        {dish.bestseller && <span className="bestseller-tag">★ Bestseller</span>}
                      </div>
                      <h3 className="dish-name">{dish.name}</h3>
                      <div className="dish-price">₹{dish.price}</div>
                      <div className="dish-rating">
                        ★ {dish.rating} <span>({dish.votes})</span>
                      </div>
                      <p className="dish-desc">{dish.description}</p>
                    </div>
                    <div className="dish-media">
                      <img src={dish.image} alt={dish.name} loading="lazy" />
                      <div className="add-btn-wrap">
                        {qty === 0 ? (
                          <button className="btn-add" onClick={() => handleAddClick(dish)}>
                            ADD
                          </button>
                        ) : (
                          <div className="qty-stepper">
                            <button onClick={() => onUpdateQty(dish.id, -1)}>−</button>
                            <span>{qty}</span>
                            <button onClick={() => onUpdateQty(dish.id, 1)}>+</button>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
          </section>
        );
      })}

      {/* Floating Bottom Cart Bar */}
      {cartCount > 0 && (
        <button className="floating-cart-bar" onClick={onOpenCart}>
          <span>
            {cartCount} {cartCount === 1 ? "Item" : "Items"} | ₹{cartSubtotal}
          </span>
          <span>VIEW CART →</span>
        </button>
      )}

      {/* Customization Modal */}
      {customDish && (
        <>
          <div className="backdrop" onClick={() => setCustomDish(null)} />
          <div className="modal-center">
            <div className="drawer-header" style={{ marginBottom: 12 }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                  <DietBadge veg={customDish.veg} />
                  <small style={{ color: "var(--muted)", fontWeight: 700 }}>CUSTOMIZE</small>
                </div>
                <h2 style={{ fontSize: 19 }}>{customDish.name}</h2>
              </div>
              <button className="drawer-close" onClick={() => setCustomDish(null)}>✕</button>
            </div>
            <p style={{ margin: "0 0 14px", fontSize: 13.5, color: "var(--muted)" }}>
              Choose an optional add-on
            </p>
            <div style={{ display: "grid", gap: 8 }}>
              <label
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  padding: "11px 12px",
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  cursor: "pointer",
                  fontSize: 14,
                }}
              >
                <span>No add-on (Regular)</span>
                <input type="radio" checked={!selectedAddon} onChange={() => setSelectedAddon(null)} style={{ accentColor: "#1ba672" }} />
              </label>
              {customDish.addons.map((addon) => (
                <label
                  key={addon}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    padding: "11px 12px",
                    border: "1px solid var(--line)",
                    borderRadius: 10,
                    cursor: "pointer",
                    fontSize: 14,
                    background: selectedAddon === addon ? "#f0fbf6" : "#fff",
                  }}
                >
                  <span>{addon}</span>
                  <input
                    type="radio"
                    checked={selectedAddon === addon}
                    onChange={() => setSelectedAddon(addon)}
                    style={{ accentColor: "#1ba672" }}
                  />
                </label>
              ))}
            </div>
            <button className="btn-primary green" onClick={confirmCustomAdd}>
              Add Item to Cart
            </button>
          </div>
        </>
      )}
    </div>
  );
}
