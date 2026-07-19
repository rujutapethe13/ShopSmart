import axios from "axios";

export const API_BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5002/api";

const api = axios.create({
  baseURL: API_BASE_URL,
});

export const comparisonApi = {
  compareProduct: (productName) =>
    api.get("/compare", {
      params: { product: productName },
    }),
  saveComparison: (payload) => api.post("/saved-comparisons", payload),
  getSavedComparisons: () => api.get("/saved-comparisons"),
  updateComparison: (id, payload) => api.put(`/saved-comparisons/${id}`, payload),
  deleteComparison: (id) => api.delete(`/saved-comparisons/${id}`),
};

export const contactApi = {
  submit: (payload) => api.post("/contact", payload),
};

export default api;
