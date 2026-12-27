import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import {
  cancelOrderV1,
  createAddress,
  createOrderV1,
  fetchAddresses,
  fetchCategories,
  fetchMyOrders,
  fetchOrderDetail,
  fetchRecommendations,
  fetchRestaurantDetail,
  fetchRestaurants,
  logoutUser,
  openOrderSocket,
  resolveMediaUrl,
  submitOrderReview,
  updateOrderLocationV1,
} from "./api";
import { Header } from "./components/Header";
import { HomeView } from "./components/HomeView";
import { RestaurantMenuView } from "./components/RestaurantMenuView";
import { CartCheckoutView } from "./components/CartCheckoutView";
import { SearchView } from "./components/SearchView";
import { OffersView } from "./components/OffersView";
import { TrackOrderView } from "./components/TrackOrderView";
import { AccountView } from "./components/AccountView";
import { AuthDrawer, Footer, LocationDrawer, MobileBottomNav, SupportDrawer } from "./components/Drawers";

const DEFAULT_ADDR = {
  id: "gps-default",
  label: "Jubilee Hills",
  line1: "Road No. 36, Jubilee Hills, Hyderabad 500033",
  latitude: 17.4319,
  longitude: 78.4092,
  eta: "22 mins",
};

function groupMenu(products = []) {
  const map = new Map();
  for (const p of products) {
    const key = p.category_name || "Recommended";
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({
      id: p.id,
      name: p.name,
      price: p.price,
      veg: p.is_veg,
      bestseller: p.is_bestseller,
      rating: p.rating || 4.5,
      votes: 120,
      image: resolveMediaUrl(p.image_url),
      description: p.description || "",
      inStock: p.is_available,
    });
  }
  return Array.from(map.entries()).map(([category, items]) => ({ category, items }));
}

function App() {
  const [view, setView] = useState("home");
  const [city, setCity] = useState("Hyderabad");
  const [language, setLanguage] = useState(() => localStorage.getItem("swiftcartLang") || "en");

  const [categories, setCategories] = useState([]);
  const [restaurants, setRestaurants] = useState([]);
  const [recommendations, setRecommendations] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [apiError, setApiError] = useState("");
  const [selectedRestaurant, setSelectedRestaurant] = useState(null);

  const [addresses, setAddresses] = useState([DEFAULT_ADDR]);
  const [selectedAddress, setSelectedAddress] = useState(DEFAULT_ADDR);

  const [cart, setCart] = useState([]);
  const [cartRestaurant, setCartRestaurant] = useState(null);
  const [appliedCoupon, setAppliedCoupon] = useState(null);

  const [favorites, setFavorites] = useState([]);
  const [pastOrders, setPastOrders] = useState([]);
  const [activeOrder, setActiveOrder] = useState(null);

  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("swiftcartUser") || "null");
    } catch {
      return null;
    }
  });

  const [showLocation, setShowLocation] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [replacePrompt, setReplacePrompt] = useState(null);
  const [placing, setPlacing] = useState(false);
  const [toast, setToast] = useState("");

  const notify = (msg) => setToast(msg);

  useEffect(() => {
    localStorage.setItem("swiftcartLang", language);
  }, [language]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const gps = {
    lat: selectedAddress?.latitude ?? selectedAddress?.lat ?? 17.4319,
    lng: selectedAddress?.longitude ?? selectedAddress?.lng ?? 78.4092,
  };

  // Load real catalog from backend DB
  useEffect(() => {
    let active = true;
    (async () => {
      setLoadingCatalog(true);
      setApiError("");
      try {
        const [cats, rests, recs] = await Promise.all([
          fetchCategories(),
          fetchRestaurants({ lat: gps.lat, lng: gps.lng }),
          fetchRecommendations(user?.token, gps.lat, gps.lng),
        ]);
        if (!active) return;
        setCategories(cats);
        setRestaurants(rests);
        setRecommendations(recs);
      } catch (err) {
        if (!active) return;
        setApiError(err.message);
      } finally {
        if (active) setLoadingCatalog(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [gps.lat, gps.lng, user?.token]);

  // Load customer addresses & order history when signed in
  useEffect(() => {
    if (!user?.token) return;
    fetchAddresses(user.token)
      .then((list) => {
        if (list.length) {
          setAddresses(list);
          setSelectedAddress(list[0]);
        }
      })
      .catch(() => {});
    fetchMyOrders(user.token)
      .then((orders) => {
        setPastOrders(orders);
        const live = orders.find((o) => !["delivered", "cancelled"].includes(o.status));
        if (live) setActiveOrder(live);
      })
      .catch(() => {});
  }, [user?.token]);

  // Real-time WebSocket tracking for active order
  useEffect(() => {
    if (!activeOrder?.id || !user?.token) return;
    const close = openOrderSocket(activeOrder.id, async (event) => {
      if (["rider_location", "customer_location_updated"].includes(event.type)) {
        setActiveOrder((prev) =>
          prev
            ? {
                ...prev,
                rider_location: event.rider_location || prev.rider_location,
                delivery: event.delivery || prev.delivery,
                delivery_address: event.delivery?.address || prev.delivery_address,
                distance_km: event.distance_km ?? prev.distance_km,
                eta_minutes: event.eta_minutes ?? prev.eta_minutes,
              }
            : prev
        );
      } else {
        // Refresh full authoritative order from backend
        try {
          const fresh = await fetchOrderDetail(user.token, activeOrder.id);
          setActiveOrder(fresh);
          notify(`Order update: ${fresh.status.replace("_", " ").toUpperCase()}`);
        } catch {
          setActiveOrder((prev) => (prev ? { ...prev, status: event.status || prev.status } : prev));
        }
      }
    });
    return close;
  }, [activeOrder?.id, user?.token]);

  const navigate = (nextView) => {
    setView(nextView);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openRestaurant = async (rest) => {
    try {
      const detail = await fetchRestaurantDetail(rest.id, gps.lat, gps.lng);
      setSelectedRestaurant({
        ...detail,
        image: resolveMediaUrl(detail.image_url),
        ratingCount: "Verified Kitchen",
        deliveryTime: detail.delivery_time,
        costForTwo: detail.cost_for_two,
        distance: `${detail.distance_km} km`,
        menu: groupMenu(detail.products),
      });
      navigate("restaurant");
    } catch (err) {
      notify(err.message);
    }
  };

  const toggleFav = (restId) => {
    setFavorites((prev) => {
      const exists = prev.includes(restId);
      notify(exists ? "Removed from favourites" : "Saved to favourites ❤️");
      return exists ? prev.filter((id) => id !== restId) : [...prev, restId];
    });
  };

  const commitAdd = (rest, dish, forceReplace = false) => {
    const restNorm = {
      id: rest.id,
      name: rest.name,
      image: resolveMediaUrl(rest.image || rest.image_url),
      locality: rest.locality || "",
      distance: rest.distance || `${rest.distance_km || 1.8} km`,
      lat: rest.latitude ?? rest.lat,
      lng: rest.longitude ?? rest.lng,
    };
    if (forceReplace) {
      setCartRestaurant(restNorm);
      setCart([{ ...dish, qty: 1 }]);
      setAppliedCoupon(null);
      notify(`Cart reset • Added ${dish.name}`);
      return;
    }
    setCartRestaurant(restNorm);
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.id === dish.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [...prev, { ...dish, qty: 1 }];
    });
    notify(`${dish.name} added to cart`);
  };

  const handleAddItem = (rest, dish) => {
    if (cartRestaurant && cartRestaurant.id !== rest.id && cart.length > 0) {
      setReplacePrompt({ rest, dish });
      return;
    }
    commitAdd(rest, dish);
  };

  const handleUpdateQty = (itemId, delta) => {
    setCart((prev) => {
      const next = prev
        .map((c) => (c.id === itemId ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0);
      if (!next.length) {
        setCartRestaurant(null);
        setAppliedCoupon(null);
      }
      return next;
    });
  };

  const handleDetectGPS = () => {
    if (!navigator.geolocation) {
      notify("GPS unavailable in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const gpsAddr = {
          id: "addr-gps",
          label: "Current GPS",
          line1: `GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}), ${city}`,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          eta: "20 mins",
        };
        setAddresses((prev) => [gpsAddr, ...prev.filter((a) => a.id !== "addr-gps")]);
        setSelectedAddress(gpsAddr);
        notify("Live GPS location selected!");
      },
      () => notify("Location permission denied.")
    );
  };

  const handleAddAddress = async (addr) => {
    if (user?.token) {
      try {
        const saved = await createAddress(user.token, addr);
        setAddresses((prev) => [saved, ...prev]);
        setSelectedAddress(saved);
        notify(`Saved ${saved.label} address!`);
        return;
      } catch (err) {
        notify(err.message);
      }
    }
    const local = { ...addr, id: `addr-${Date.now()}`, eta: "24 mins" };
    setAddresses((prev) => [local, ...prev]);
    setSelectedAddress(local);
  };

  const handleAuthenticated = (nextUser) => {
    setUser(nextUser);
    localStorage.setItem("swiftcartUser", JSON.stringify(nextUser));
    if (nextUser.token) localStorage.setItem("customerToken", nextUser.token);
  };

  const handleLogout = async () => {
    if (user?.token) await logoutUser(user.token).catch(() => {});
    setUser(null);
    setPastOrders([]);
    setActiveOrder(null);
    localStorage.removeItem("swiftcartUser");
    localStorage.removeItem("customerToken");
    notify("Signed out");
    navigate("home");
  };

  const handlePlaceOrder = async ({ paymentMethod, note, noContact }) => {
    if (!user?.token) {
      notify("Please sign in first to place a real order.");
      setShowAuth(true);
      return;
    }
    setPlacing(true);
    try {
      const created = await createOrderV1(user.token, {
        restaurant_id: cartRestaurant.id,
        items: cart.map((c) => ({ product_id: c.id, qty: c.qty })),
        delivery_address: selectedAddress.line1 || selectedAddress.line,
        delivery_lat: gps.lat,
        delivery_lng: gps.lng,
        payment_method: paymentMethod === "cod" ? "cod" : "online",
        cooking_note: note,
        no_contact: noContact,
        coupon_code: appliedCoupon?.code || null,
      });
      setActiveOrder(created);
      setPastOrders((prev) => [created, ...prev]);
      setCart([]);
      setCartRestaurant(null);
      setAppliedCoupon(null);
      notify(`Order ${created.order_number} placed! Delivery PIN: ${created.delivery_pin}`);
      navigate("track");
    } catch (err) {
      notify(err.message);
    } finally {
      setPlacing(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!activeOrder || !user?.token) return;
    try {
      const res = await cancelOrderV1(user.token, activeOrder.id);
      setActiveOrder(res);
      notify("Order cancelled.");
    } catch (err) {
      notify(err.message);
    }
  };

  const handleUpdateDrop = async ({ address, lat, lng }) => {
    if (!activeOrder || !user?.token) return;
    try {
      const updated = await updateOrderLocationV1(user.token, activeOrder.id, { address, lat, lng });
      setActiveOrder(updated);
      notify("Delivery location updated & sent to rider in real time!");
    } catch (err) {
      notify(err.message);
    }
  };

  const handleReviewOrder = async (orderId, rating, comment) => {
    if (!user?.token) return;
    try {
      await submitOrderReview(user.token, orderId, rating, comment);
      notify("Thanks for your review!");
    } catch (err) {
      notify(err.message);
    }
  };

  const handleReorder = (order) => {
    const rest = restaurants.find((r) => r.id === order.restaurant_id) || {
      id: order.restaurant_id,
      name: order.restaurant_name,
      image_url: order.restaurant_image,
      locality: order.restaurant_locality,
    };
    setCartRestaurant({
      id: rest.id,
      name: rest.name,
      image: resolveMediaUrl(rest.image_url),
      locality: rest.locality || "",
      distance: "1.8 km",
    });
    setCart(
      (order.items || []).map((i) => ({
        id: i.product_id || i.id,
        name: i.name,
        price: i.price,
        qty: i.qty,
        veg: i.is_veg ?? true,
      }))
    );
    navigate("cart");
  };

  const normalizedAddresses = addresses.map((a) => ({
    ...a,
    line: a.line1 || a.line,
    eta: a.eta || "24 mins",
    lat: a.latitude ?? a.lat ?? 17.4319,
    lng: a.longitude ?? a.lng ?? 78.4092,
  }));

  const cartCount = cart.reduce((sum, item) => sum + item.qty, 0);

  return (
    <div>
      <Header
        view={view}
        onNavigate={navigate}
        address={selectedAddress}
        onOpenLocation={() => setShowLocation(true)}
        cartCount={cartCount}
        user={user}
        onOpenAuth={() => setShowAuth(true)}
        onOpenHelp={() => setShowHelp(true)}
        activeOrder={activeOrder}
        language={language}
        onChangeLanguage={setLanguage}
      />

      <main>
        {view === "home" && (
          <HomeView
            categories={categories}
            restaurants={restaurants}
            recommendations={recommendations}
            city={city}
            onSelectCity={setCity}
            onOpenRestaurant={openRestaurant}
            favorites={favorites}
            onToggleFav={toggleFav}
            language={language}
            loading={loadingCatalog}
            apiError={apiError}
          />
        )}

        {view === "restaurant" && selectedRestaurant && (
          <RestaurantMenuView
            restaurant={selectedRestaurant}
            city={city}
            cart={cart}
            onBack={() => navigate("home")}
            onAddItem={handleAddItem}
            onUpdateQty={handleUpdateQty}
            onApplyCoupon={(c) => {
              setAppliedCoupon(c);
              notify(`Coupon ${c.code} selected!`);
            }}
            onOpenCart={() => navigate("cart")}
          />
        )}

        {view === "search" && (
          <SearchView
            categories={categories}
            cart={cart}
            favorites={favorites}
            onToggleFav={toggleFav}
            onOpenRestaurant={openRestaurant}
            onAddItem={handleAddItem}
            onUpdateQty={handleUpdateQty}
            onToast={notify}
            token={user?.token}
            activeOrder={activeOrder}
            language={language}
            onChangeLanguage={setLanguage}
            onNavigate={navigate}
            gps={gps}
          />
        )}

        {view === "offers" && (
          <OffersView
            restaurants={restaurants}
            city={city}
            onApplyCoupon={(c) => {
              setAppliedCoupon(c);
              notify(`Coupon ${c.code} selected!`);
            }}
            onOpenRestaurant={openRestaurant}
            favorites={favorites}
            onToggleFav={toggleFav}
          />
        )}

        {view === "cart" && (
          <CartCheckoutView
            cart={cart}
            cartRestaurant={cartRestaurant}
            addresses={normalizedAddresses}
            selectedAddress={{ ...selectedAddress, line: selectedAddress.line1 || selectedAddress.line }}
            onSelectAddress={(a) => setSelectedAddress(a)}
            onDetectGPS={handleDetectGPS}
            user={user ? { ...user, name: user.full_name || user.name } : null}
            onOpenAuth={() => setShowAuth(true)}
            appliedCoupon={appliedCoupon}
            onApplyCoupon={(c) => {
              setAppliedCoupon(c);
              notify(`Coupon ${c.code} applied!`);
            }}
            onRemoveCoupon={() => setAppliedCoupon(null)}
            onUpdateQty={handleUpdateQty}
            onPlaceOrder={handlePlaceOrder}
            onBrowseHome={() => navigate("home")}
            placing={placing}
          />
        )}

        {view === "track" && (
          <TrackOrderView
            order={activeOrder}
            onCancelOrder={handleCancelOrder}
            onUpdateDeliveryLocation={handleUpdateDrop}
            onReviewOrder={handleReviewOrder}
            onOpenHelp={() => setShowHelp(true)}
            onBrowseHome={() => navigate("home")}
            language={language}
          />
        )}

        {view === "account" && (
          <AccountView
            user={user ? { ...user, name: user.full_name || user.name } : null}
            pastOrders={pastOrders.map((o) => ({
              ...o,
              restaurantName: o.restaurant_name || o.restaurantName,
              restaurantImage: resolveMediaUrl(o.restaurant_image || o.restaurantImage),
              locality: o.restaurant_locality || o.locality || "",
              placedAt: o.created_at ? new Date(o.created_at).toLocaleString() : o.placedAt,
            }))}
            addresses={normalizedAddresses}
            restaurants={restaurants}
            favorites={favorites}
            onToggleFav={toggleFav}
            onReorder={handleReorder}
            onOpenRestaurant={openRestaurant}
            onLogout={handleLogout}
          />
        )}
      </main>

      {view === "home" && <Footer onNavigate={navigate} onOpenHelp={() => setShowHelp(true)} />}

      <MobileBottomNav
        view={view}
        onNavigate={navigate}
        cartCount={cartCount}
        user={user}
        onOpenAuth={() => setShowAuth(true)}
      />

      <LocationDrawer
        open={showLocation}
        onClose={() => setShowLocation(false)}
        addresses={normalizedAddresses}
        selected={selectedAddress}
        onSelect={setSelectedAddress}
        onDetectGPS={handleDetectGPS}
        onAddAddress={handleAddAddress}
      />

      <AuthDrawer
        open={showAuth}
        onClose={() => setShowAuth(false)}
        onAuthenticated={handleAuthenticated}
        onToast={notify}
      />

      <SupportDrawer
        open={showHelp}
        onClose={() => setShowHelp(false)}
        token={user?.token}
        activeOrder={activeOrder}
        language={language}
      />

      {replacePrompt && (
        <>
          <div className="backdrop" onClick={() => setReplacePrompt(null)} />
          <div className="modal-center">
            <h2 style={{ margin: "0 0 8px", fontSize: 20 }}>Items already in cart</h2>
            <p style={{ margin: "0 0 20px", fontSize: 14, color: "var(--muted)", lineHeight: 1.5 }}>
              Your cart contains items from <strong>{cartRestaurant?.name}</strong>. Reset cart and add from{" "}
              <strong>{replacePrompt.rest.name}</strong>?
            </p>
            <div style={{ display: "flex", gap: 12 }}>
              <button className="btn-outline" style={{ flex: 1 }} onClick={() => setReplacePrompt(null)}>NO</button>
              <button
                className="btn-primary green"
                style={{ flex: 1, marginTop: 0, height: 40 }}
                onClick={() => {
                  commitAdd(replacePrompt.rest, replacePrompt.dish, true);
                  setReplacePrompt(null);
                }}
              >
                YES, REPLACE
              </button>
            </div>
          </div>
        </>
      )}

      {toast && <div className="toast" onClick={() => setToast("")}>{toast}</div>}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
