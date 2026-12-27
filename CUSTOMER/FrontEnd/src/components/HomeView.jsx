import React, { useMemo, useRef, useState } from "react";
import { CITIES } from "../data/catalog";
import { TRANSLATIONS } from "../data/i18n";
import { resolveMediaUrl } from "../api";
import { RestaurantCard } from "./RestaurantCard";
import { IconArrowLeft, IconArrowRight, IconChevronDown, IconFilter } from "./Icons";

export function HomeView({
  categories = [],
  restaurants = [],
  recommendations = [],
  city,
  onSelectCity,
  onOpenRestaurant,
  favorites,
  onToggleFav,
  language = "en",
  loading = false,
  apiError = "",
}) {
  const t = TRANSLATIONS[language] || TRANSLATIONS.en;
  const mindRef = useRef(null);
  const chainRef = useRef(null);

  const [selectedCategory, setSelectedCategory] = useState(null);
  const [sortBy, setSortBy] = useState("distance");
  const [showSortModal, setShowSortModal] = useState(false);
  const [filters, setFilters] = useState({
    fast: false,
    rating4: false,
    pureVeg: false,
    offers: false,
    under300: false,
  });

  const scrollTrack = (ref, delta) => {
    ref.current?.scrollBy({ left: delta, behavior: "smooth" });
  };

  const toggleFilter = (key) => setFilters((prev) => ({ ...prev, [key]: !prev[key] }));

  const activeFilterCount =
    Object.values(filters).filter(Boolean).length + (selectedCategory ? 1 : 0) + (sortBy !== "distance" ? 1 : 0);

  const clearAll = () => {
    setSelectedCategory(null);
    setSortBy("distance");
    setFilters({ fast: false, rating4: false, pureVeg: false, offers: false, under300: false });
  };

  const filtered = useMemo(() => {
    let list = [...restaurants];
    if (selectedCategory) {
      const cat = selectedCategory.toLowerCase();
      list = list.filter((r) => {
        const cuisines = Array.isArray(r.cuisines) ? r.cuisines.join(" ").toLowerCase() : "";
        return (r.category_name || "").toLowerCase().includes(cat) || cuisines.includes(cat);
      });
    }
    if (filters.fast) list = list.filter((r) => (r.eta_minutes ?? 30) <= 26);
    if (filters.rating4) list = list.filter((r) => Number(r.rating) >= 4.5);
    if (filters.pureVeg) list = list.filter((r) => Boolean(r.is_pure_veg));
    if (filters.offers) list = list.filter((r) => Boolean(r.offer_headline));
    if (filters.under300) list = list.filter((r) => Number(r.cost_for_two || 400) <= 300);

    if (sortBy === "delivery") list.sort((a, b) => (a.eta_minutes ?? 30) - (b.eta_minutes ?? 30));
    else if (sortBy === "rating") list.sort((a, b) => b.rating - a.rating);
    else if (sortBy === "costLow") list.sort((a, b) => (a.cost_for_two || 0) - (b.cost_for_two || 0));
    else list.sort((a, b) => (a.distance_km ?? 5) - (b.distance_km ?? 5));
    return list;
  }, [restaurants, selectedCategory, filters, sortBy]);

  return (
    <div className="container">
      {apiError && (
        <div style={{ marginTop: 18, padding: "12px 16px", borderRadius: 12, background: "#fff1f3", color: "#c92a3e", fontSize: 13.5, fontWeight: 600 }}>
          Backend API warning: {apiError}. Start FastAPI on <code>http://localhost:8000</code> to load live PostgreSQL restaurants & orders.
        </div>
      )}

      {/* What's on your mind? */}
      <section className="page-section">
        <div className="section-head">
          <h2 className="section-title">{t.mindTitle}</h2>
          <div className="carousel-arrows">
            <button className="circle-arrow" onClick={() => scrollTrack(mindRef, -380)} aria-label="Scroll left">
              <IconArrowLeft size={16} />
            </button>
            <button className="circle-arrow" onClick={() => scrollTrack(mindRef, 380)} aria-label="Scroll right">
              <IconArrowRight size={16} />
            </button>
          </div>
        </div>
        <div className="mind-track" ref={mindRef}>
          {categories.map((cat) => (
            <button
              key={cat.id || cat.name}
              className={`mind-card ${selectedCategory === cat.name ? "selected" : ""}`}
              onClick={() => setSelectedCategory((prev) => (prev === cat.name ? null : cat.name))}
            >
              <div className="mind-img-wrap">
                <img src={resolveMediaUrl(cat.image_url || cat.image)} alt={cat.name} />
              </div>
              <span className="mind-name">{cat.name}</span>
            </button>
          ))}
        </div>
      </section>

      <hr className="section-divider" />

      {/* AI Recommended Nearby */}
      {recommendations.length > 0 && (
        <>
          <section className="page-section" style={{ paddingTop: 4 }}>
            <div className="section-head">
              <div>
                <h2 className="section-title">✨ {t.aiPicksTitle}</h2>
                <p className="section-subtitle">Ranked live by distance, ratings & your taste profile</p>
              </div>
              <div className="carousel-arrows">
                <button className="circle-arrow" onClick={() => scrollTrack(chainRef, -560)} aria-label="Scroll left">
                  <IconArrowLeft size={16} />
                </button>
                <button className="circle-arrow" onClick={() => scrollTrack(chainRef, 560)} aria-label="Scroll right">
                  <IconArrowRight size={16} />
                </button>
              </div>
            </div>
            <div className="chain-track" ref={chainRef}>
              {recommendations.map((rest) => (
                <RestaurantCard
                  key={rest.id}
                  restaurant={rest}
                  onOpen={onOpenRestaurant}
                  isFav={favorites.includes(rest.id)}
                  onToggleFav={onToggleFav}
                  className="chain-card"
                />
              ))}
            </div>
          </section>
          <hr className="section-divider" />
        </>
      )}

      {/* Main grid */}
      <section className="page-section" style={{ paddingTop: 4 }}>
        <div className="section-head" style={{ marginBottom: 8 }}>
          <div>
            <h2 className="section-title">{t.allRestaurants} {city}</h2>
            {loading && <p className="section-subtitle">Loading nearby restaurants from database...</p>}
            {selectedCategory && (
              <p className="section-subtitle">
                Showing {filtered.length} kitchens for <strong>{selectedCategory}</strong>
              </p>
            )}
          </div>
        </div>

        <div className="filter-bar">
          <button className={`filter-pill ${activeFilterCount ? "active" : ""}`} onClick={() => setShowSortModal(true)}>
            Filter{activeFilterCount ? ` (${activeFilterCount})` : ""} <IconFilter size={15} />
          </button>
          <button className="filter-pill" onClick={() => setShowSortModal(true)}>
            Sort By <IconChevronDown size={14} />
          </button>
          <button className={`filter-pill ${filters.fast ? "active" : ""}`} onClick={() => toggleFilter("fast")}>
            Fast Delivery
          </button>
          <button className={`filter-pill ${filters.rating4 ? "active" : ""}`} onClick={() => toggleFilter("rating4")}>
            Ratings 4.5+
          </button>
          <button className={`filter-pill ${filters.pureVeg ? "active" : ""}`} onClick={() => toggleFilter("pureVeg")}>
            Pure Veg
          </button>
          <button className={`filter-pill ${filters.offers ? "active" : ""}`} onClick={() => toggleFilter("offers")}>
            Offers
          </button>
          <button className={`filter-pill ${filters.under300 ? "active" : ""}`} onClick={() => toggleFilter("under300")}>
            Less than ₹300
          </button>
          {activeFilterCount > 0 && (
            <button className="filter-pill clear" onClick={clearAll}>Clear all ✕</button>
          )}
        </div>

        {filtered.length ? (
          <div className="rest-grid">
            {filtered.map((rest) => (
              <RestaurantCard
                key={rest.id}
                restaurant={rest}
                onOpen={onOpenRestaurant}
                isFav={favorites.includes(rest.id)}
                onToggleFav={onToggleFav}
              />
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <div style={{ fontSize: 52 }}>🍽️</div>
            <h2>{loading ? "Loading restaurants..." : "No matching restaurants found"}</h2>
            {!loading && (
              <button className="btn-outline" onClick={clearAll}>
                Reset filters
              </button>
            )}
          </div>
        )}
      </section>

      <hr className="section-divider" />

      <section className="page-section" style={{ paddingTop: 4 }}>
        <h2 className="section-title">Best Places to Eat Across Cities</h2>
        <div className="city-grid">
          {CITIES.map((c) => (
            <button
              key={c}
              className="city-chip"
              onClick={() => {
                onSelectCity(c);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              Best Restaurants in {c}
            </button>
          ))}
        </div>
      </section>

      {showSortModal && (
        <>
          <div className="backdrop" onClick={() => setShowSortModal(false)} />
          <div className="modal-center">
            <div className="drawer-header" style={{ marginBottom: 14 }}>
              <h2 style={{ fontSize: 22 }}>Sort Restaurants</h2>
              <button className="drawer-close" onClick={() => setShowSortModal(false)}>✕</button>
            </div>
            <div style={{ display: "grid", gap: 10 }}>
              {[
                ["distance", "Nearest First (GPS)"],
                ["delivery", "Fastest Delivery"],
                ["rating", "Rating: High to Low"],
                ["costLow", "Cost: Low to High"],
              ].map(([val, label]) => (
                <label
                  key={val}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "10px 12px",
                    border: "1px solid var(--line)",
                    borderRadius: 10,
                    cursor: "pointer",
                  }}
                >
                  <span>{label}</span>
                  <input type="radio" checked={sortBy === val} onChange={() => setSortBy(val)} style={{ accentColor: "#ff5200" }} />
                </label>
              ))}
            </div>
            <button className="btn-primary" style={{ marginTop: 16 }} onClick={() => setShowSortModal(false)}>
              Apply
            </button>
          </div>
        </>
      )}
    </div>
  );
}
