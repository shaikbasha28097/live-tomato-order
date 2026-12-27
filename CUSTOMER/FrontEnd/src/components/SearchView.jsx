import React, { useEffect, useState } from "react";
import { RestaurantCard } from "./RestaurantCard";
import { DietBadge, IconMic, IconSearch } from "./Icons";
import { askVoiceAi, resolveMediaUrl, searchCatalog } from "../api";
import { speakText } from "../data/i18n";

export function SearchView({
  categories,
  cart,
  favorites,
  onToggleFav,
  onOpenRestaurant,
  onAddItem,
  onUpdateQty,
  onToast,
  token,
  activeOrder,
  language = "en",
  onChangeLanguage,
  onNavigate,
  gps,
}) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState("restaurants");
  const [listening, setListening] = useState(false);
  const [aiReply, setAiReply] = useState("");
  const [results, setResults] = useState({ restaurants: [], products: [] });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults({ restaurants: [], products: [] });
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await searchCatalog(q, gps?.lat || 17.4319, gps?.lng || 78.4092);
        setResults(data);
      } catch (err) {
        onToast(`Search error: ${err.message}`);
      } finally {
        setLoading(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [query, gps?.lat, gps?.lng]);

  const handleVoicePrompt = async (transcript) => {
    setQuery(transcript);
    try {
      const res = await askVoiceAi({
        token,
        text: transcript,
        language,
        lat: gps?.lat || 17.4319,
        lng: gps?.lng || 78.4092,
        order_id: activeOrder?.id || null,
      });
      setAiReply(res.reply_text);
      speakText(res.reply_text, language);
      if (res.action === "track") onNavigate?.("track");
      else if (res.action === "cart") onNavigate?.("cart");
      else if (res.restaurants || res.products) {
        setResults({
          restaurants: res.restaurants || [],
          products: res.products || [],
        });
      }
    } catch (err) {
      onToast(err.message);
    }
  };

  const startVoice = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      onToast("Speech recognition not supported in this browser. Type your query instead!");
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = { en: "en-IN", hi: "hi-IN", te: "te-IN" }[language] || "en-IN";
    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => {
      setListening(false);
      onToast("Could not capture voice. Please try again.");
    };
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      handleVoicePrompt(transcript);
    };
    recognition.start();
  };

  const getQty = (id) => cart.filter((c) => c.id === id).reduce((s, c) => s + c.qty, 0);

  return (
    <div className="container">
      <div className="search-hero">
        <div className="big-search-bar">
          <IconSearch size={20} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && query.trim() && handleVoicePrompt(query)}
            placeholder="Search live restaurants, dishes, or press Voice AI..."
          />
          {query && (
            <button onClick={() => setQuery("")} style={{ border: 0, background: "transparent", fontSize: 18, color: "var(--muted)" }}>
              ✕
            </button>
          )}
          <select
            value={language}
            onChange={(e) => onChangeLanguage?.(e.target.value)}
            aria-label="Voice language"
            style={{ border: 0, background: "var(--surface)", borderRadius: 6, padding: "6px 8px", fontSize: 12, fontWeight: 700 }}
          >
            <option value="en">EN</option>
            <option value="hi">HI</option>
            <option value="te">TE</option>
          </select>
          <button className={`voice-btn ${listening ? "listening" : ""}`} onClick={startVoice}>
            <IconMic size={15} /> {listening ? "Listening..." : "AI Voice"}
          </button>
        </div>

        {aiReply && (
          <div
            style={{
              marginTop: 12,
              padding: "12px 16px",
              borderRadius: 12,
              background: "var(--brand-bg)",
              border: "1px solid #ffd1b8",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              fontSize: 13.5,
              fontWeight: 600,
            }}
          >
            <span>🤖 {aiReply}</span>
            <button className="btn-outline" style={{ height: 30, fontSize: 11.5 }} onClick={() => speakText(aiReply, language)}>
              🔊 Speak
            </button>
          </div>
        )}

        {!query.trim() ? (
          <div style={{ marginTop: 28 }}>
            <h3 style={{ fontSize: 19, fontWeight: 800, margin: "0 0 8px" }}>Popular Cuisines</h3>
            <div className="popular-cuisines-row">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  className="mind-card"
                  style={{ flex: "0 0 92px" }}
                  onClick={() => setQuery(cat.name)}
                >
                  <div className="mind-img-wrap" style={{ width: 84, height: 84 }}>
                    <img src={resolveMediaUrl(cat.image_url || cat.image)} alt={cat.name} />
                  </div>
                  <span className="mind-name" style={{ fontSize: 12.5 }}>{cat.name}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="search-tabs">
              <button className={`filter-pill ${tab === "restaurants" ? "active" : ""}`} onClick={() => setTab("restaurants")}>
                Restaurants ({results.restaurants.length})
              </button>
              <button className={`filter-pill ${tab === "dishes" ? "active" : ""}`} onClick={() => setTab("dishes")}>
                Dishes ({results.products.length})
              </button>
              {loading && <span style={{ alignSelf: "center", fontSize: 13, color: "var(--muted)" }}>Searching live DB...</span>}
            </div>

            {tab === "restaurants" ? (
              results.restaurants.length ? (
                <div className="rest-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                  {results.restaurants.map((rest) => (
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
                  <h2>No restaurants match "{query}"</h2>
                  <p>Try searching for Biryani, Pizza, Burger, Momos, Cake, or Ice Cream.</p>
                </div>
              )
            ) : results.products.length ? (
              <div className="dish-search-grid">
                {results.products.map((item) => {
                  const qty = getQty(item.id);
                  return (
                    <div className="dish-search-card" key={item.id}>
                      <div className="dish-search-head">
                        <div>
                          <strong style={{ fontSize: 14.5 }}>By {item.restaurant_name}</strong>
                          <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
                            ★ {item.restaurant_rating} • {item.restaurant_eta}
                          </div>
                        </div>
                        <button
                          onClick={() => onOpenRestaurant({ id: item.restaurant_id, name: item.restaurant_name })}
                          style={{ border: 0, background: "transparent", color: "var(--brand)", fontWeight: 800, fontSize: 12.5 }}
                        >
                          View Menu →
                        </button>
                      </div>
                      <div className="dish-row" style={{ padding: 0, border: 0, gap: 14 }}>
                        <div className="dish-info">
                          <DietBadge veg={item.is_veg} />
                          <h4 className="dish-name" style={{ fontSize: 15.5 }}>{item.name}</h4>
                          <div className="dish-price">₹{item.price}</div>
                          <p className="dish-desc" style={{ fontSize: 12.5, marginTop: 6 }}>
                            {(item.description || "").slice(0, 95)}
                          </p>
                        </div>
                        <div className="dish-media" style={{ width: 118, paddingBottom: 16 }}>
                          <img src={resolveMediaUrl(item.image_url)} alt={item.name} style={{ width: 118, height: 104 }} />
                          <div className="add-btn-wrap" style={{ width: 92 }}>
                            {qty === 0 ? (
                              <button
                                className="btn-add"
                                style={{ height: 34, fontSize: 13 }}
                                onClick={() =>
                                  onAddItem(
                                    { id: item.restaurant_id, name: item.restaurant_name, image: resolveMediaUrl(item.image_url), locality: "" },
                                    { ...item, image: resolveMediaUrl(item.image_url), veg: item.is_veg }
                                  )
                                }
                              >
                                ADD
                              </button>
                            ) : (
                              <div className="qty-stepper" style={{ height: 34 }}>
                                <button onClick={() => onUpdateQty(item.id, -1)}>−</button>
                                <span>{qty}</span>
                                <button onClick={() => onUpdateQty(item.id, 1)}>+</button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="empty-state">
                <h2>No dishes match "{query}"</h2>
                <p>Try a broader keyword like Paneer, Chicken, Burger, or Chocolate.</p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
