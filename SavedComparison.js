const mongoose = require("mongoose");

const platformResultSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    available: {
      type: Boolean,
      default: true,
    },
    note: {
      type: String,
      default: "",
      trim: true,
    },
    basePrice: {
      type: Number,
      required: true,
      min: 0,
    },
    shipping: {
      type: Number,
      required: true,
      min: 0,
    },
    tax: {
      type: Number,
      required: true,
      min: 0,
    },
    hiddenCharges: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    hiddenFeeBreakdown: {
      platformFee: { type: Number, default: 0, min: 0 },
      paymentFee: { type: Number, default: 0, min: 0 },
      handlingFee: { type: Number, default: 0, min: 0 },
    },
    priceHistory: [
      {
        at: { type: Date },
        total: { type: Number, min: 0 },
      },
    ],
    buyTiming: {
      recommendation: { type: String, default: "" },
      low90d: { type: Number, default: 0, min: 0 },
      high90d: { type: Number, default: 0, min: 0 },
      changeVsLowPct: { type: Number, default: 0 },
    },
    total: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { _id: false }
);

const savedComparisonSchema = new mongoose.Schema(
  {
    productName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 150,
    },
    platforms: {
      type: [platformResultSchema],
      required: true,
      validate: {
        validator: (value) => Array.isArray(value) && value.length > 0,
        message: "At least one platform comparison is required.",
      },
    },
    savedAt: {
      type: Date,
      default: Date.now,
    },
    userEmail: {
      type: String,
      trim: true,
      lowercase: true,
      validate: {
        validator: (value) => {
          if (!value) {
            return true;
          }
          return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
        },
        message: "Please provide a valid email address.",
      },
    },
  },
  {
    versionKey: false,
  }
);

module.exports = mongoose.model("SavedComparison", savedComparisonSchema);
