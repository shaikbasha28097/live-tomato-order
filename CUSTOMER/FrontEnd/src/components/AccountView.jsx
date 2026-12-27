import React, { useState } from "react";
import { RestaurantCard } from "./RestaurantCard";

export function AccountView({
  user,
  pastOrders,
  addresses,
  restaurants,
  favorites,
  onToggleFav,
  onReorder,
  onOpenRestaurant,
  onLogout,
}) {
  const [section, setSection] = useState("orders");
  const favRestaurants = restaurants.filter((r) => favorites.includes(r.id));

  return (
    <div className="account-shell">
      <div className="container">
        <div className="account-top">
          <div>
            <h1>{user?.name || "SwiftCart Guest"}</h1>
            <div style={{ opacity: 0.9, fontSize: 14 }}>
              {user?.phone || "+91 98765 43210"} • {user?.email || "guest@swiftcart.in"}
            </div>
          </div>
          <button
            onClick={onLogout}
            style={{
              border: "1.5px solid #fff",
              background: "transparent",
              color: "#fff",
              padding: "9px 18px",
              borderRadius: 6,
              fontWeight: 800,
              fontSize: 13,
            }}
          >
            {user ? "LOG OUT" : "HOME"}
          </button>
        </div>

        <div className="account-box">
          <aside className="account-side">
            <button className={section === "orders" ? "active" : ""} onClick={() => setSection("orders")}>
              Past Orders
            </button>
            <button className={section === "favorites" ? "active" : ""} onClick={() => setSection("favorites")}>
              Favourites ({favRestaurants.length})
            </button>
            <button className={section === "addresses" ? "active" : ""} onClick={() => setSection("addresses")}>
              Saved Addresses
            </button>
          </aside>

          <div className="account-content">
            {section === "orders" && (
              <>
                <h2 style={{ marginTop: 0 }}>Past Orders</h2>
                {pastOrders.length ? (
                  pastOrders.map((order) => (
                    <div className="past-order-card" key={order.id}>
                      <div className="past-order-top">
                        <img src={order.restaurantImage || "/images/biryani.jpg"} alt={order.restaurantName} />
                        <div style={{ flex: 1 }}>
                          <strong style={{ display: "block", fontSize: 16 }}>{order.restaurantName}</strong>
                          <small style={{ color: "var(--muted)" }}>
                            {order.locality} • ORDER #{order.id}
                          </small>
                          <div style={{ fontSize: 12, color: "var(--muted-2)", marginTop: 3 }}>
                            {order.placedAt}
                          </div>
                        </div>
                        <span style={{ fontSize: 12, fontWeight: 800, color: order.status === "CANCELLED" ? "#e43b4f" : "var(--green)" }}>
                          {order.status}
                        </span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 14 }}>
                        <span style={{ fontSize: 13.5, color: "var(--ink-2)" }}>
                          {order.items.map((i) => `${i.name} × ${i.qty}`).join(", ")}
                        </span>
                        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                          <strong>Total Paid: ₹{order.total}</strong>
                          <button
                            className="btn-primary"
                            style={{ width: "auto", marginTop: 0, height: 34, padding: "0 16px", fontSize: 12 }}
                            onClick={() => onReorder(order)}
                          >
                            REORDER
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <p style={{ color: "var(--muted)" }}>No past orders yet.</p>
                )}
              </>
            )}

            {section === "favorites" && (
              <>
                <h2 style={{ marginTop: 0 }}>Your Favourite Kitchens</h2>
                {favRestaurants.length ? (
                  <div className="rest-grid" style={{ gridTemplateColumns: "repeat(2, 1fr)" }}>
                    {favRestaurants.map((rest) => (
                      <RestaurantCard
                        key={rest.id}
                        restaurant={rest}
                        onOpen={onOpenRestaurant}
                        isFav
                        onToggleFav={onToggleFav}
                      />
                    ))}
                  </div>
                ) : (
                  <p style={{ color: "var(--muted)" }}>Tap the heart icon on any restaurant card to save it here.</p>
                )}
              </>
            )}

            {section === "addresses" && (
              <>
                <h2 style={{ marginTop: 0 }}>Saved Addresses</h2>
                <div className="addr-grid">
                  {addresses.map((addr) => (
                    <div className="addr-card" key={addr.id}>
                      <b>{addr.label}</b>
                      <p>{addr.line}</p>
                      <span>{addr.eta} typical ETA</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
