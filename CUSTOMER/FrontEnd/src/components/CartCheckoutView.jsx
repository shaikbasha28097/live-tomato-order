import React, { useState } from "react";
import { COUPONS } from "../data/catalog";
import { DietBadge, IconPercent } from "./Icons";

const PAYMENT_METHODS = [
  { id: "upi", title: "UPI (GPay, PhonePe, Paytm)", sub: "Instant zero-fee payment" },
  { id: "card", title: "Credit / Debit Cards", sub: "Visa, Mastercard, RuPay" },
  { id: "wallet", title: "SwiftCart Wallet", sub: "Balance ₹450 available" },
  { id: "cod", title: "Cash on Delivery", sub: "Pay cash or UPI at your doorstep" },
];

export function CartCheckoutView({
  cart,
  cartRestaurant,
  addresses,
  selectedAddress,
  onSelectAddress,
  onDetectGPS,
  user,
  onOpenAuth,
  appliedCoupon,
  onApplyCoupon,
  onRemoveCoupon,
  onUpdateQty,
  onPlaceOrder,
  onBrowseHome,
  placing,
}) {
  const [paymentMethod, setPaymentMethod] = useState("upi");
  const [note, setNote] = useState("");
  const [noContact, setNoContact] = useState(true);
  const [showCoupons, setShowCoupons] = useState(false);

  if (!cart.length || !cartRestaurant) {
    return (
      <div className="container empty-state" style={{ paddingTop: 100 }}>
        <div style={{ fontSize: 78 }}>🛒</div>
        <h2>Your cart is empty</h2>
        <p>You can go to home page to view more restaurants</p>
        <button className="btn-primary" style={{ width: "auto", padding: "0 28px" }} onClick={onBrowseHome}>
          See Restaurants Near You
        </button>
      </div>
    );
  }

  const itemTotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  const baseDeliveryFee = itemTotal >= 499 ? 0 : 39;
  const platformFee = 7;
  const taxes = Math.round(itemTotal * 0.05);

  let discount = 0;
  if (appliedCoupon && itemTotal >= appliedCoupon.minOrder) {
    if (appliedCoupon.type === "flat") discount = appliedCoupon.value;
    else if (appliedCoupon.type === "percent") {
      discount = Math.min(Math.round((itemTotal * appliedCoupon.value) / 100), appliedCoupon.maxDiscount);
    } else if (appliedCoupon.type === "delivery") {
      discount = baseDeliveryFee;
    }
  }
  const toPay = Math.max(0, itemTotal + baseDeliveryFee + platformFee + taxes - discount);

  return (
    <div className="checkout-bg">
      <div className="container checkout-grid">
        {/* Left timeline column */}
        <div>
          <div className="step-card">
            <h3>
              <span className={`step-num ${user ? "done" : ""}`}>{user ? "✓" : "1"}</span>
              Account
            </h3>
            {user ? (
              <p className="step-sub" style={{ marginBottom: 0 }}>
                Signed in as <strong>{user.name}</strong> ({user.email})
              </p>
            ) : (
              <div>
                <p className="step-sub">
                  Sign in to sync orders with live dispatch & tracking, or continue straight to checkout.
                </p>
                <div style={{ display: "flex", gap: 12 }}>
                  <button className="btn-outline" onClick={onOpenAuth}>
                    Have an account? Log In
                  </button>
                  <button className="btn-primary green" style={{ width: "auto", marginTop: 0, padding: "0 20px", height: 40 }} onClick={onOpenAuth}>
                    Sign Up
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="step-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <h3>
                <span className="step-num done">✓</span>
                Delivery Address
              </h3>
              <button className="btn-outline" style={{ height: 34, fontSize: 12 }} onClick={onDetectGPS}>
                ◎ Use GPS Location
              </button>
            </div>
            <p className="step-sub">Select where you want your food delivered</p>
            <div className="addr-grid">
              {addresses.map((addr) => (
                <button
                  key={addr.id}
                  className={`addr-card ${selectedAddress.id === addr.id ? "selected" : ""}`}
                  onClick={() => onSelectAddress(addr)}
                >
                  <b>
                    <span>{addr.label}</span>
                    {selectedAddress.id === addr.id && <span>Selected</span>}
                  </b>
                  <p>{addr.line}</p>
                  <span>{addr.eta} • DELIVER HERE</span>
                </button>
              ))}
            </div>
          </div>

          <div className="step-card">
            <h3>
              <span className="step-num">3</span>
              Choose payment method
            </h3>
            <p className="step-sub">100% safe & secure encrypted checkout</p>
            <div className="payment-list">
              {PAYMENT_METHODS.map((pm) => (
                <button
                  key={pm.id}
                  className={`pay-option ${paymentMethod === pm.id ? "selected" : ""}`}
                  onClick={() => setPaymentMethod(pm.id)}
                >
                  <div>
                    <strong>{pm.title}</strong>
                    <small>{pm.sub}</small>
                  </div>
                  <input type="radio" readOnly checked={paymentMethod === pm.id} style={{ accentColor: "#ff5200" }} />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right sticky bill summary */}
        <aside className="cart-summary">
          <div className="cart-rest-head">
            <img src={cartRestaurant.image} alt={cartRestaurant.name} />
            <div>
              <strong>{cartRestaurant.name}</strong>
              <small>{cartRestaurant.locality}</small>
            </div>
          </div>

          <div className="cart-items-list">
            {cart.map((item) => (
              <div className="cart-item-row" key={`${item.id}-${item.addonLabel || ""}`}>
                <DietBadge veg={item.veg} />
                <div>
                  <span className="cart-item-name">{item.name}</span>
                  {item.addonLabel && <span className="cart-item-addon">{item.addonLabel}</span>}
                </div>
                <div className="qty-stepper compact">
                  <button onClick={() => onUpdateQty(item.id, -1)}>−</button>
                  <span>{item.qty}</span>
                  <button onClick={() => onUpdateQty(item.id, 1)}>+</button>
                </div>
                <strong style={{ minWidth: 52, textAlign: "right" }}>₹{item.price * item.qty}</strong>
              </div>
            ))}
          </div>

          <input
            className="cart-note-input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="“Any suggestions? We will pass it on...”"
          />

          <label className="nocontact-box">
            <input
              type="checkbox"
              checked={noContact}
              onChange={(e) => setNoContact(e.target.checked)}
              style={{ accentColor: "#1ba672", marginTop: 2 }}
            />
            <div>
              <strong>Opt in for No-contact Delivery</strong>
              Unwell, or avoiding contact? Please select no-contact delivery. Partner will leave order at door.
            </div>
          </label>

          <button
            className={`coupon-apply-btn ${appliedCoupon ? "applied" : ""}`}
            onClick={() => (appliedCoupon ? onRemoveCoupon() : setShowCoupons(true))}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <IconPercent size={17} />
              {appliedCoupon ? `${appliedCoupon.code} applied (Saved ₹${discount})` : "Apply Coupon"}
            </span>
            <span>{appliedCoupon ? "REMOVE" : "›"}</span>
          </button>

          <div className="bill-details">
            <strong style={{ color: "var(--ink)", fontSize: 13.5 }}>Bill Details</strong>
            <div className="bill-row">
              <span>Item Total</span>
              <span>₹{itemTotal}</span>
            </div>
            <div className="bill-row">
              <span>Delivery Fee | {cartRestaurant.distance}</span>
              <span>{baseDeliveryFee === 0 ? <strong style={{ color: "var(--green)" }}>FREE</strong> : `₹${baseDeliveryFee}`}</span>
            </div>
            <div className="bill-row">
              <span>Platform Fee</span>
              <span>₹{platformFee}</span>
            </div>
            <div className="bill-row">
              <span>GST and Restaurant Charges</span>
              <span>₹{taxes}</span>
            </div>
            {discount > 0 && (
              <div className="bill-row discount">
                <span>Coupon Discount ({appliedCoupon.code})</span>
                <span>−₹{discount}</span>
              </div>
            )}
          </div>

          <div className="bill-total">
            <span>TO PAY</span>
            <span>₹{toPay}</span>
          </div>

          <button
            className="btn-primary green"
            disabled={placing}
            onClick={() =>
              onPlaceOrder({
                total: toPay,
                subtotal: itemTotal,
                discount,
                paymentMethod,
                note,
                noContact,
              })
            }
          >
            {placing ? "Placing your order..." : `Place Order • ₹${toPay}`}
          </button>
        </aside>
      </div>

      {/* Coupons Slide-over Drawer */}
      {showCoupons && (
        <>
          <div className="backdrop" onClick={() => setShowCoupons(false)} />
          <div className="drawer right">
            <div className="drawer-header">
              <h2>Available Coupons</h2>
              <button className="drawer-close" onClick={() => setShowCoupons(false)}>✕</button>
            </div>
            <div style={{ display: "grid", gap: 14 }}>
              {COUPONS.map((c) => {
                const eligible = itemTotal >= c.minOrder;
                return (
                  <div className="coupon-card" style={{ flexDirection: "column", alignItems: "flex-start" }} key={c.code}>
                    <div style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="coupon-code-chip" style={{ marginBottom: 0 }}>{c.code}</span>
                      <button
                        className="btn-outline"
                        disabled={!eligible}
                        style={{ height: 32, opacity: eligible ? 1 : 0.45 }}
                        onClick={() => {
                          onApplyCoupon(c);
                          setShowCoupons(false);
                        }}
                      >
                        APPLY
                      </button>
                    </div>
                    <strong style={{ fontSize: 15 }}>{c.title}</strong>
                    <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{c.desc}</p>
                    {!eligible && (
                      <small style={{ color: "var(--brand)", fontWeight: 700 }}>
                        Add ₹{c.minOrder - itemTotal} more to unlock this offer
                      </small>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
