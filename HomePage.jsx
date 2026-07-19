import React, { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, LineChart, Line } from "recharts";
import toast from "react-hot-toast";
import { useAuth } from "../context/AuthContext";
import { motion } from "framer-motion";
import { API_BASE_URL } from "../services/api";
import "./HomePage.css";

export default function HomePage() {
  const suggestedProducts = [
    "Men T-Shirt",
    "Women Dress",
    "Jeans",
    "Smart TV",
    "Washing Machine",
    "Mixer Grinder",
    "Air Fryer",
    "Refrigerator",
    "Laptop",
    "Bluetooth Headphones",
  ];

  const [productName, setProductName] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [searchPerformed, setSearchPerformed] = useState(false);
  const [watchlistCount, setWatchlistCount] = useState(0);
  const resultsRef = useRef(null);
  const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    const existing = JSON.parse(localStorage.getItem("shopsmart_watchlist") || "[]");
    setWatchlistCount(existing.length);
  }, []);

  const handleSearch = async (e) => {
    e.preventDefault();

    if (!productName.trim()) {
      toast.error("Please enter a product name");
      return;
    }

    setLoading(true);
    setSearchPerformed(true);

    try {
      const response = await fetch(`${API_BASE_URL}/compare?product=${encodeURIComponent(productName)}`);
      const data = await response.json();

      if (response.ok) {
        setResult(data);
        toast.success("Comparison loaded!");
        // Auto-scroll to results
        setTimeout(() => {
          resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 100);
      } else {
        toast.error(data.message || "Failed to load comparison");
      }
    } catch (error) {
      toast.error("Error fetching comparison");
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const handleSuggestionClick = (suggestion) => {
    setProductName(suggestion);
    setSearchPerformed(false);
  };

  const handleAddToWatchlist = () => {
    const term = productName.trim();
    if (!term) {
      toast.error("Enter a product name first");
      return;
    }

    const existing = JSON.parse(localStorage.getItem("shopsmart_watchlist") || "[]");
    const key = term.toLowerCase();
    if (existing.some((item) => item.key === key)) {
      toast.success("Already in watchlist");
      return;
    }

    const nextWatchlist = [
      ...existing,
      {
        key,
        productName: term,
        createdAt: new Date().toISOString(),
        lastComparedAt: result?.comparedAt || null,
        lastPlatforms: result?.platforms || [],
      },
    ];

    localStorage.setItem("shopsmart_watchlist", JSON.stringify(nextWatchlist));
    setWatchlistCount(nextWatchlist.length);
    toast.success(`Added ${term} to watchlist`);
  };

  const handleSaveComparison = async () => {
    if (!user) {
      toast.error("Please log in to save comparisons");
      navigate("/auth");
      return;
    }

    if (!result) {
      toast.error("No comparison to save");
      return;
    }

    setSaving(true);

    try {
      const token = localStorage.getItem("shopsmart_token");
      const response = await fetch(`${API_BASE_URL}/saved-comparisons`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          productName: result.productName,
          platforms: result.platforms,
          userEmail: user.email,
        }),
      });

      const data = await response.json();

      if (response.ok) {
        toast.success("Comparison saved!");
      } else {
        toast.error(data.message || "Failed to save comparison");
      }
    } catch (error) {
      toast.error("Error saving comparison");
      console.error(error);
    } finally {
      setSaving(false);
    }
  };

  const availablePlatforms = result?.platforms.filter((p) => p.available !== false) || [];

  const unavailablePlatforms = result?.platforms.filter((p) => p.available === false) || [];

  const chartData = availablePlatforms.map((p) => ({
    name: p.name,
    total: p.total,
  }));

  const historyChartData = (() => {
    const points = Math.max(0, ...availablePlatforms.map((p) => p.priceHistory?.length || 0));
    return Array.from({ length: points }, (_, idx) => {
      const row = { point: `T-${points - idx}` };
      availablePlatforms.forEach((platform) => {
        row[platform.name] = platform.priceHistory?.[idx]?.total ?? null;
      });
      return row;
    });
  })();

  const platformColor = {
    Amazon: "#FF9900",
    Flipkart: "#1F40FB",
    Myntra: "#e11d48",
    "Reliance Digital": "#0f766e",
  };

  const handleWatchPrice = (platform) => {
    const nextTarget = Math.max(1, (platform.total || 0) * 0.95);
    const existing = JSON.parse(localStorage.getItem("shopsmart_watchlist") || "[]");
    const key = `${result?.productName || ""}|${platform.name}`;

    const filtered = existing.filter((item) => item.key !== key);
    filtered.push({
      key,
      productName: result?.productName,
      platform: platform.name,
      currentTotal: platform.total,
      targetTotal: Number(nextTarget.toFixed(2)),
      createdAt: new Date().toISOString(),
    });

    localStorage.setItem("shopsmart_watchlist", JSON.stringify(filtered));
    setWatchlistCount(filtered.length);
    toast.success(`Watching ${platform.name} for ₹${nextTarget.toFixed(2)} target`);
  };

  const getCheapestIndex = () => {
    if (!availablePlatforms.length) return -1;
    let minIndex = 0;
    for (let i = 1; i < availablePlatforms.length; i++) {
      if (availablePlatforms[i].total < availablePlatforms[minIndex].total) {
        minIndex = i;
      }
    }
    return minIndex;
  };

  const getMostExpensiveIndex = () => {
    if (!availablePlatforms.length) return -1;
    let maxIndex = 0;
    for (let i = 1; i < availablePlatforms.length; i++) {
      if (availablePlatforms[i].total > availablePlatforms[maxIndex].total) {
        maxIndex = i;
      }
    }
    return maxIndex;
  };

  const cheapestIndex = getCheapestIndex();
  const mostExpensiveIndex = getMostExpensiveIndex();

  return (
    <div className="home-page">
      {/* Hero Section */}
      <motion.section
        className="hero-section"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
      >
        <div className="hero-content">
          <h1 className="hero-title">
            <span className="gradient-text">ShopSmart</span> Price Intelligence
          </h1>
          <p className="hero-subtitle">Compare prices across Amazon, Flipkart, Myntra, and Reliance Digital instantly</p>

          {/* Search Form */}
          <form onSubmit={handleSearch} className="search-form">
            <div className="search-input-group">
              <input
                type="text"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="Search clothing, home appliances, or electronics..."
                className="search-input"
                disabled={loading}
              />
              <div className="search-actions">
                <button type="submit" disabled={loading} className="btn-search">
                  {loading ? "Searching..." : "Compare Now"}
                </button>
                <button type="button" disabled={loading} className="btn-watchlist" onClick={handleAddToWatchlist}>
                  Add to Watchlist
                </button>
              </div>
            </div>
          </form>

          <div className="suggestions-row">
            <span className="suggestions-label">Try:</span>
            {suggestedProducts.map((item) => (
              <button
                key={item}
                type="button"
                className="suggestion-chip"
                onClick={() => handleSuggestionClick(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        {/* Platform Cards Preview */}
        {!result && (
          <motion.div
            className="platforms-grid"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.2 }}
          >
            {[
              { name: "Amazon", color: "#FF9900" },
              { name: "Flipkart", color: "#1F40FB" },
              { name: "Myntra", color: "#e11d48" },
              { name: "Reliance Digital", color: "#0f766e" },
            ].map((platform) => (
              <div key={platform.name} className="platform-card" style={{ borderTopColor: platform.color }}>
                <div className="platform-icon" style={{ backgroundColor: platform.color }}>
                  {platform.name[0]}
                </div>
                <h3>{platform.name}</h3>
                <p>Compare prices</p>
              </div>
            ))}
          </motion.div>
        )}
      </motion.section>

      {/* Comparison Results */}
      {searchPerformed && (
        <motion.section
          className="results-section"
          ref={resultsRef}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
        >
          {loading ? (
            <div className="loading-spinner">
              <div className="spinner"></div>
              <p>Finding best prices...</p>
            </div>
          ) : result ? (
            <>
              <div className="results-header">
                <h2>Price Comparison for "{result.productName}"</h2>
                <div className="results-actions">
                  <div className="watchlist-pill">Watchlist: {watchlistCount}</div>
                  {user && (
                    <button onClick={handleSaveComparison} disabled={saving} className="btn-save">
                      {saving ? "Saving..." : "💾 Save This Comparison"}
                    </button>
                  )}
                </div>
              </div>

              {/* Chart */}
              <motion.div
                className="chart-container"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.2 }}
              >
                {availablePlatforms.length > 0 ? (
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                      <XAxis dataKey="name" stroke="var(--text)" />
                      <YAxis stroke="var(--text)" />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "var(--surface)",
                          border: "1px solid rgba(255,255,255,0.1)",
                          borderRadius: "8px",
                          color: "var(--text)",
                        }}
                        formatter={(value) => `₹${Number(value).toFixed(2)}`}
                      />
                      <Legend />
                      <Bar dataKey="total" fill="var(--accent)" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="no-results">No platform currently sells this product.</p>
                )}
              </motion.div>

              {/* Price History (Buyhatke-style) */}
              {historyChartData.length > 0 && (
                <motion.div
                  className="chart-container"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: 0.25 }}
                >
                  <h3 className="section-title">Price History Trend (Last 90 Days)</h3>
                  <ResponsiveContainer width="100%" height={280}>
                    <LineChart data={historyChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                      <XAxis dataKey="point" stroke="var(--text)" />
                      <YAxis stroke="var(--text)" />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "var(--surface)",
                          border: "1px solid rgba(255,255,255,0.1)",
                          borderRadius: "8px",
                          color: "var(--text)",
                        }}
                        formatter={(value) => (value ? `₹${Number(value).toFixed(2)}` : "-")}
                      />
                      <Legend />
                      {availablePlatforms.map((platform) => (
                        <Line
                          key={platform.name}
                          type="monotone"
                          dataKey={platform.name}
                          stroke={platformColor[platform.name] || "#3b82f6"}
                          strokeWidth={2}
                          dot={false}
                        />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                </motion.div>
              )}

              {/* Buy timing + watch price */}
              {availablePlatforms.length > 0 && (
                <motion.div
                  className="timing-grid"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: 0.28 }}
                >
                  {availablePlatforms.map((platform) => (
                    <div key={`timing-${platform.name}`} className="timing-card">
                      <h4>{platform.name}</h4>
                      <p className="timing-reco">{platform.buyTiming?.recommendation || "Hold"}</p>
                      <p className="timing-meta">90d Low: ₹{(platform.buyTiming?.low90d || 0).toFixed(2)}</p>
                      <p className="timing-meta">90d High: ₹{(platform.buyTiming?.high90d || 0).toFixed(2)}</p>
                      <p className="timing-meta">Above Low: {(platform.buyTiming?.changeVsLowPct || 0).toFixed(2)}%</p>
                      <button className="btn-watch" onClick={() => handleWatchPrice(platform)}>
                        Watch Price
                      </button>
                    </div>
                  ))}
                </motion.div>
              )}

              {/* Hidden Fee Lens */}
              {availablePlatforms.length > 0 && (
                <motion.div
                  className="hidden-fee-lens"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: 0.32 }}
                >
                  <h3 className="section-title">Hidden Fee Lens</h3>
                  <div className="hidden-fee-grid">
                    {availablePlatforms.map((platform) => {
                      const hiddenPct = platform.total > 0 ? ((platform.hiddenCharges / platform.total) * 100).toFixed(2) : "0.00";
                      return (
                        <div key={`hidden-${platform.name}`} className="hidden-fee-card">
                          <h4>{platform.name}</h4>
                          <p className="hidden-highlight">Hidden: ₹{(platform.hiddenCharges || 0).toFixed(2)} ({hiddenPct}%)</p>
                          <p className="hidden-breakdown">Platform Fee: ₹{(platform.hiddenFeeBreakdown?.platformFee || 0).toFixed(2)}</p>
                          <p className="hidden-breakdown">Payment Fee: ₹{(platform.hiddenFeeBreakdown?.paymentFee || 0).toFixed(2)}</p>
                          <p className="hidden-breakdown">Handling Fee: ₹{(platform.hiddenFeeBreakdown?.handlingFee || 0).toFixed(2)}</p>
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              )}

              {unavailablePlatforms.length > 0 && (
                <p className="availability-note">
                  Not sold right now: {unavailablePlatforms.map((p) => p.name).join(", ")}.
                </p>
              )}

              {/* Price Table */}
              <motion.div
                className="table-container"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.3 }}
              >
                <table className="price-table">
                  <thead>
                    <tr>
                      <th>Platform</th>
                      <th>Base Price</th>
                      <th>Shipping</th>
                      <th>Tax</th>
                      <th>Hidden Charges</th>
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.platforms.map((platform, idx) => {
                      const isAvailable = platform.available !== false;
                      const availableIdx = availablePlatforms.findIndex((p) => p.name === platform.name);
                      return (
                      <tr
                        key={idx}
                        className={`platform-row ${
                          isAvailable && availableIdx === cheapestIndex
                            ? "cheapest"
                            : isAvailable && availableIdx === mostExpensiveIndex
                              ? "expensive"
                              : ""
                        }`}
                      >
                        <td className="platform-name">
                          <strong>{platform.name}</strong>
                        </td>
                        {isAvailable ? (
                          <>
                            <td>₹{(platform.basePrice ?? 0).toFixed(2)}</td>
                            <td>₹{(platform.shipping ?? 0).toFixed(2)}</td>
                            <td>₹{(platform.tax ?? 0).toFixed(2)}</td>
                            <td className="hidden-charges">₹{(platform.hiddenCharges ?? 0).toFixed(2)}</td>
                            <td className="total-price">
                              <strong>₹{(platform.total ?? 0).toFixed(2)}</strong>
                            </td>
                          </>
                        ) : (
                          <td colSpan={5} className="hidden-charges">
                            {platform.note || "Doesn't sell this product"}
                          </td>
                        )}
                      </tr>
                    )})}
                  </tbody>
                </table>
              </motion.div>

              {/* Savings Summary */}
              {availablePlatforms.length >= 2 && cheapestIndex !== mostExpensiveIndex && (
                <motion.div
                  className="savings-summary"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: 0.4 }}
                >
                  <div className="savings-card best-deal">
                    <h4>💰 Best Deal</h4>
                    <p className="platform-name">{availablePlatforms[cheapestIndex].name}</p>
                    <p className="price">₹{availablePlatforms[cheapestIndex].total.toFixed(2)}</p>
                    <p className="savings">
                      Save ₹
                      {(availablePlatforms[mostExpensiveIndex].total - availablePlatforms[cheapestIndex].total).toFixed(2)}
                    </p>
                  </div>
                </motion.div>
              )}

              <button onClick={() => setSearchPerformed(false)} className="btn-new-search">
                Search Another Product
              </button>
            </>
          ) : (
            <div className="no-results">
              <p>No results found. Try a different product name.</p>
            </div>
          )}
        </motion.section>
      )}
    </div>
  );
}
