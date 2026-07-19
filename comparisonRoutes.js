const express = require("express");

const {
  getComparison,
  createSavedComparison,
  getSavedComparisons,
  getSavedComparisonById,
  updateSavedComparison,
  deleteSavedComparison,
} = require("../controllers/comparisonController");

const router = express.Router();

router.get("/compare", getComparison);

router.post("/saved-comparisons", createSavedComparison);
router.get("/saved-comparisons", getSavedComparisons);
router.get("/saved-comparisons/:id", getSavedComparisonById);
router.put("/saved-comparisons/:id", updateSavedComparison);
router.delete("/saved-comparisons/:id", deleteSavedComparison);

module.exports = router;
