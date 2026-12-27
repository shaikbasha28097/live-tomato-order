import React from "react";
import { COUPONS } from "../data/catalog";
import { RestaurantCard } from "./RestaurantCard";

export function OffersView({ restaurants, city, onApplyCoupon, onOpenRestaurant, favorites, onToggleFav }) {
  return (
    <div className="container" style={{ paddingBottom: 60 }}>
      <div className="offers-banner">
        <div>
          <h1>Great Food, Bigger Savings</h1>
          <p>Exclusive coupons and restaurant deals handpicked for {city} today.</p>
        </div>
        <div style={{ fontSize: 58, fontWeight: 800, opacity: 0.95 }}>%</div>
      </div>

      <h2 className="section-title" style={{ marginBottom: 16 }}>Top Coupon Codes</h2>
      <div className="coupon-grid">
        {COUPONS.map((coupon) => (
          <div className="coupon-card" key={coupon.code}>
            <div>
              <span className="coupon-code-chip">{coupon.code}</span>
              <h3 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 800 }}>{coupon.title}</h3>
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--muted)" }}>{coupon.desc}</p>
            </div>
            <button className="btn-outline" onClick={() => onApplyCoupon(coupon)}>
              Apply
            </button>
          </div>
        ))}
      </div>

      <h2 className="section-title" style={{ marginBottom: 16 }}>Restaurants With Great Offers Near You</h2>
      <div className="rest-grid">
        {restaurants.map((rest) => (
          <RestaurantCard
            key={rest.id}
            restaurant={rest}
            onOpen={onOpenRestaurant}
            isFav={favorites.includes(rest.id)}
            onToggleFav={onToggleFav}
          />
        ))}
      </div>
    </div>
  );
}
