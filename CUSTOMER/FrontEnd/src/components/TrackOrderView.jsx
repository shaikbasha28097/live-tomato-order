import React, { useState } from "react";
import { MapContainer, Marker, Polyline, Popup, TileLayer } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { TRANSLATIONS } from "../data/i18n";

const STEPS = [
  { key: "placed", label: "Order placed", sub: "Sent to restaurant kitchen" },
  { key: "accepted", label: "Restaurant accepted", sub: "Order confirmed" },
  { key: "preparing", label: "Preparing food", sub: "Freshly cooked in kitchen" },
  { key: "ready", label: "Ready for pickup", sub: "Waiting for rider pickup" },
  { key: "assigned", label: "Rider assigned", sub: "Heading to restaurant" },
  { key: "picked_up", label: "Out for delivery", sub: "Rider heading to your location" },
  { key: "arrived", label: "Rider arrived", sub: "Share your 6-digit Delivery PIN" },
  { key: "delivered", label: "Delivered", sub: "PIN verified • Enjoy your meal!" },
];

const makePin = (emoji, bg) =>
  L.divIcon({
    className: "",
    html: `<div style="width:40px;height:40px;border-radius:50%;background:${bg};display:grid;place-items:center;font-size:20px;box-shadow:0 6px 18px rgba(0,0,0,0.28);border:3px solid #fff">${emoji}</div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });

const shopPin = makePin("🍽️", "#ff5200");
const homePin = makePin("🏠", "#1ba672");
const riderPin = makePin("🛵", "#02060c");

export function TrackOrderView({
  order,
  onCancelOrder,
  onUpdateDeliveryLocation,
  onReviewOrder,
  onOpenHelp,
  onBrowseHome,
  language = "en",
}) {
  const t = TRANSLATIONS[language] || TRANSLATIONS.en;
  const [editingLoc, setEditingLoc] = useState(false);
  const [newAddress, setNewAddress] = useState("");
  const [newLat, setNewLat] = useState("");
  const [newLng, setNewLng] = useState("");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [reviewed, setReviewed] = useState(false);

  if (!order) {
    return (
      <div className="container empty-state" style={{ paddingTop: 100 }}>
        <div style={{ fontSize: 64 }}>🛵</div>
        <h2>No active order to track</h2>
        <p>Place an order to watch live restaurant prep, delivery PIN, and rider GPS on the map.</p>
        <button className="btn-primary" style={{ width: "auto", padding: "0 28px" }} onClick={onBrowseHome}>
          Order Food Now
        </button>
      </div>
    );
  }

  const statusKey = (order.status || "placed").toLowerCase();
  const pickup = order.pickup || { lat: 17.4342, lng: 78.4145 };
  const drop = order.delivery || { lat: 17.4319, lng: 78.4092 };
  const riderPos = order.rider_location || order.riderLocation || null;
  const center = riderPos ? [(riderPos.lat + drop.lat) / 2, (riderPos.lng + drop.lng) / 2] : [(pickup.lat + drop.lat) / 2, (pickup.lng + drop.lng) / 2];

  const currentIdx = STEPS.findIndex((s) => s.key === statusKey);
  const canCancel = ["pending", "placed", "accepted", "preparing", "ready"].includes(statusKey);
  const canEditDrop = !["delivered", "cancelled"].includes(statusKey);

  const handleSaveLocation = async (e) => {
    e.preventDefault();
    const lat = Number(newLat) || drop.lat + 0.006;
    const lng = Number(newLng) || drop.lng - 0.005;
    await onUpdateDeliveryLocation({
      address: newAddress.trim() || order.delivery_address,
      lat,
      lng,
    });
    setEditingLoc(false);
    setNewAddress("");
  };

  const handleGpsMove = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      onUpdateDeliveryLocation({
        address: `Live GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
      });
    });
  };

  const routeLine = riderPos
    ? [[pickup.lat, pickup.lng], [riderPos.lat, riderPos.lng], [drop.lat, drop.lng]]
    : [[pickup.lat, pickup.lng], [drop.lat, drop.lng]];

  return (
    <div className="container">
      <div className="track-grid">
        <div className="track-map-card">
          <div className="track-map-overlay">
            <div>
              <small style={{ color: "var(--muted)", fontWeight: 700, fontSize: 11.5 }}>
                {order.order_number || order.id} • {order.restaurant_name || order.restaurantName}
              </small>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>
                {statusKey === "cancelled"
                  ? "Order Cancelled"
                  : statusKey === "delivered"
                    ? "Delivered & PIN Verified"
                    : STEPS[Math.max(0, currentIdx)]?.label || order.status}
              </div>
              <small style={{ color: "var(--muted)" }}>
                Distance: <strong>{order.distance_km ?? "—"} km</strong> • Drop: {order.delivery_address}
              </small>
            </div>
            {statusKey !== "cancelled" && (
              <div className="eta-pill">
                {statusKey === "delivered" ? "DONE" : `${order.eta_minutes || 22} mins`}
              </div>
            )}
          </div>

          <MapContainer center={center} zoom={14} style={{ width: "100%", height: "100%" }} zoomControl={false}>
            <TileLayer
              attribution="&copy; OpenStreetMap"
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <Marker position={[pickup.lat, pickup.lng]} icon={shopPin}>
              <Popup>{order.restaurant_name || "Restaurant"}</Popup>
            </Marker>
            <Marker position={[drop.lat, drop.lng]} icon={homePin}>
              <Popup>Your Delivery Location</Popup>
            </Marker>
            {riderPos && statusKey !== "cancelled" && (
              <Marker position={[riderPos.lat, riderPos.lng]} icon={riderPin}>
                <Popup>Rider: {order.rider?.name || "Delivery Partner"}</Popup>
              </Marker>
            )}
            {statusKey !== "cancelled" && (
              <Polyline positions={routeLine} color="#ff5200" weight={4} dashArray="8 8" />
            )}
          </MapContainer>
        </div>

        <div className="track-panel">
          {/* Customer-only Delivery PIN Card */}
          {order.delivery_pin && statusKey !== "cancelled" && statusKey !== "delivered" && (
            <div className="track-card" style={{ background: "#fff8e7", border: "1.5px solid #ffd46b" }}>
              <small style={{ fontWeight: 800, color: "#9b6400", letterSpacing: 0.8 }}>{t.deliveryPin.toUpperCase()}</small>
              <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: 8, color: "#02060c", margin: "6px 0" }}>
                {order.delivery_pin}
              </div>
              <small style={{ color: "#7a5200", lineHeight: 1.4, display: "block" }}>{t.pinHint}</small>
            </div>
          )}

          {/* Rider Info */}
          <div className="track-card">
            <div className="rider-row">
              <div className="rider-avatar">{(order.rider?.name || "R").slice(0, 2).toUpperCase()}</div>
              <div>
                <strong style={{ display: "block", fontSize: 15.5 }}>
                  {order.rider ? order.rider.name : "Assigning nearest rider..."}
                </strong>
                <small style={{ color: "var(--muted)" }}>
                  {order.rider
                    ? `★ ${order.rider.rating} • ${order.rider.vehicle_reg_number || order.rider.vehicle_type} • ${order.rider.phone}`
                    : "Smart rider dispatch will assign once food is ready"}
                </small>
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
              <button className="btn-outline" style={{ flex: 1, height: 36, fontSize: 12.5 }} onClick={onOpenHelp}>
                AI Support
              </button>
              {canEditDrop && (
                <button className="btn-primary" style={{ flex: 1, marginTop: 0, height: 36, fontSize: 12 }} onClick={() => setEditingLoc((v) => !v)}>
                  {editingLoc ? "Close" : t.changeDrop}
                </button>
              )}
            </div>

            {editingLoc && (
              <form onSubmit={handleSaveLocation} style={{ marginTop: 14, paddingTop: 12, borderTop: "1px dashed var(--line)" }}>
                <input
                  className="field-input"
                  placeholder="New delivery address..."
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                  required
                />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
                  <input className="field-input" placeholder="Lat (optional)" value={newLat} onChange={(e) => setNewLat(e.target.value)} />
                  <input className="field-input" placeholder="Lng (optional)" value={newLng} onChange={(e) => setNewLng(e.target.value)} />
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button type="button" className="btn-outline" style={{ flex: 1, height: 36, fontSize: 12 }} onClick={handleGpsMove}>
                    ◎ Use My GPS
                  </button>
                  <button type="submit" className="btn-primary green" style={{ flex: 1, marginTop: 0, height: 36, fontSize: 12 }}>
                    Update Live Drop
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Live Status Stepper */}
          <div className="track-card">
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Live Order Status</h3>
            <ol className="status-stepper">
              {STEPS.map((step, idx) => {
                const state =
                  statusKey === "cancelled"
                    ? ""
                    : idx < currentIdx || statusKey === "delivered"
                      ? "done"
                      : idx === currentIdx
                        ? "current"
                        : "";
                return (
                  <li className={`status-step ${state}`} key={step.key}>
                    <span className="status-step-dot">{state === "done" ? "✓" : idx + 1}</span>
                    <div>
                      <div>{step.label}</div>
                      <small style={{ color: "var(--muted)", fontWeight: 500 }}>{step.sub}</small>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* Review after delivery */}
          {statusKey === "delivered" && !reviewed && (
            <div className="track-card">
              <h3 style={{ margin: "0 0 8px", fontSize: 16 }}>Rate your delivery</h3>
              <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    onClick={() => setRating(n)}
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 8,
                      border: "1px solid var(--line)",
                      background: n <= rating ? "#ff5200" : "#fff",
                      color: n <= rating ? "#fff" : "var(--ink)",
                      fontWeight: 800,
                    }}
                  >
                    ★
                  </button>
                ))}
              </div>
              <input className="field-input" placeholder="Share feedback..." value={comment} onChange={(e) => setComment(e.target.value)} />
              <button
                className="btn-primary green"
                style={{ marginTop: 10, height: 38 }}
                onClick={() => {
                  onReviewOrder?.(order.id, rating, comment);
                  setReviewed(true);
                }}
              >
                Submit Review
              </button>
            </div>
          )}

          {/* Summary & Cancel */}
          <div className="track-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <strong style={{ fontSize: 15 }}>Order Summary ({order.payment_method?.toUpperCase()})</strong>
              <strong>₹{order.total}</strong>
            </div>
            <div style={{ fontSize: 13.5, color: "var(--muted)", display: "grid", gap: 6 }}>
              {order.items?.map((item, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>{item.qty} × {item.name}</span>
                  <span>₹{item.price * item.qty}</span>
                </div>
              ))}
            </div>
            {canCancel && (
              <button
                onClick={onCancelOrder}
                style={{
                  marginTop: 14,
                  width: "100%",
                  height: 38,
                  border: "1px solid #f5b5bc",
                  background: "#fff5f6",
                  color: "#d92d3f",
                  borderRadius: 8,
                  fontWeight: 700,
                  fontSize: 13,
                }}
              >
                Cancel Order
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
