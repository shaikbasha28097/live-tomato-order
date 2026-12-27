import React from "react";
import { IconHeart } from "./Icons";
import { resolveMediaUrl } from "../api";

export function RestaurantCard({ restaurant, onOpen, isFav, onToggleFav, className = "" }) {
  const image = resolveMediaUrl(restaurant.image || restaurant.image_url);
  const offer = restaurant.offer_headline || [restaurant.offerHeadline, restaurant.offerSub].filter(Boolean).join(" ");
  const deliveryTime = restaurant.delivery_time || restaurant.deliveryTime || "25 mins";
  const cuisines = Array.isArray(restaurant.cuisines) ? restaurant.cuisines.join(", ") : restaurant.cuisines || "";
  const isPureVeg = Boolean(restaurant.is_pure_veg ?? restaurant.pureVeg);
  const isOpen = restaurant.is_open !== false;

  return (
    <div
      className={`rest-card ${className}`}
      role="button"
      tabIndex={0}
      style={{ opacity: isOpen ? 1 : 0.65 }}
      onClick={() => onOpen(restaurant)}
      onKeyDown={(e) => e.key === "Enter" && onOpen(restaurant)}
    >
      <div className="rest-media">
        <img src={image} alt={restaurant.name} loading="lazy" />
        <div className="rest-scrim">
          <div className="rest-offer-text">
            {isOpen ? offer : "CURRENTLY CLOSED"}
          </div>
        </div>
        {(isPureVeg || restaurant.reason) && (
          <span className={`rest-badge-top ${isPureVeg ? "veg" : ""}`}>
            {restaurant.reason || "Pure Veg"}
          </span>
        )}
        <button
          type="button"
          className={`fav-btn ${isFav ? "active" : ""}`}
          aria-label={isFav ? "Remove from favourites" : "Save restaurant"}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFav(restaurant.id);
          }}
        >
          <IconHeart size={15} filled={isFav} />
        </button>
      </div>
      <div className="rest-body">
        <h3 className="rest-name">{restaurant.name}</h3>
        <div className="rest-meta">
          <span className="rating-circle">★</span>
          <span>{restaurant.rating}</span>
          <span>•</span>
          <span>{deliveryTime}</span>
          {restaurant.distance_km != null && (
            <>
              <span>•</span>
              <span style={{ color: "var(--muted)", fontWeight: 600 }}>{restaurant.distance_km} km</span>
            </>
          )}
        </div>
        <p className="rest-cuisines">{cuisines}</p>
        <p className="rest-locality">{restaurant.locality}</p>
      </div>
    </div>
  );
}
