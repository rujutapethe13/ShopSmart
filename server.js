const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const morgan = require("morgan");
const mongoose = require("mongoose");

const { connectDB, monitorConnection, disconnectDB } = require("./config/db");
const comparisonRoutes = require("./routes/comparisonRoutes");
const contactRoutes = require("./routes/contactRoutes");
const authRoutes = require("./routes/authRoutes");

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const NODE_ENV = process.env.NODE_ENV || "development";

// ============================================
// Middleware Configuration
// ============================================

// CORS - Allow requests from client
app.use(
  cors({
    origin: process.env.CLIENT_URL || "http://localhost:5173",
    credentials: true,
  })
);

// Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Logging
const morganFormat = NODE_ENV === "production" ? "combined" : "dev";
app.use(morgan(morganFormat));

// ============================================
// Health Check & Status Endpoints
// ============================================

/**
 * Basic health check - endpoint availability
 */
app.get("/api/health", (_req, res) => {
  res.status(200).json({ 
    status: "ok",
    message: "ShopSmart API running",
    timestamp: new Date().toISOString(),
  });
});

/**
 * Detailed health check - includes database status
 */
app.get("/api/health/detailed", async (_req, res) => {
  const mongoStatus = {
    isConnected: mongoose.connection.readyState === 1,
    readyState: mongoose.connection.readyState,
    connectionName: mongoose.connection.name,
  };

  res.status(mongoStatus.isConnected ? 200 : 503).json({
    status: mongoStatus.isConnected ? "healthy" : "unhealthy",
    timestamp: new Date().toISOString(),
    database: mongoStatus,
    uptime: process.uptime(),
  });
});

// ============================================
// API Routes
// ============================================

app.use("/api", authRoutes);
app.use("/api", comparisonRoutes);
app.use("/api", contactRoutes);

// ============================================
// Error Handling Middleware
// ============================================

/**
 * Handle 404 errors
 */
app.use((_req, res) => {
  res.status(404).json({
    error: "Not Found",
    message: "The requested resource does not exist",
  });
});

/**
 * Global error handler - catches all errors thrown in async routes
 */
app.use((error, _req, res, _next) => {
  console.error("[Error]", {
    message: error.message,
    stack: NODE_ENV === "development" ? error.stack : undefined,
    timestamp: new Date().toISOString(),
  });

  // Handle validation errors
  if (error.name === "ValidationError") {
    return res.status(400).json({
      error: "Validation Error",
      message: error.message,
    });
  }

  // Handle cast errors (invalid MongoDB ID)
  if (error.name === "CastError") {
    return res.status(400).json({
      error: "Invalid ID Format",
      message: "The provided ID format is invalid",
    });
  }

  // Handle authentication errors
  if (error.name === "JsonWebTokenError") {
    return res.status(401).json({
      error: "Authentication Error",
      message: "Invalid or expired token",
    });
  }

  // Default error response
  res.status(error.status || 500).json({
    error: error.name || "Internal Server Error",
    message:
      NODE_ENV === "production"
        ? "An error occurred processing your request"
        : error.message,
    ...(NODE_ENV === "development" && { stack: error.stack }),
  });
});

// ============================================
// Server Initialization
// ============================================

let server;

const startServer = async () => {
  try {
    // Connect to MongoDB with retry logic
    await connectDB();

    // Setup connection monitoring
    monitorConnection();

    // Start Express server
    server = app.listen(PORT, () => {
      console.log("\n" + "=".repeat(50));
      console.log("✓ [Server] ShopSmart API Server Started");
      console.log(`✓ [Server] Port: ${PORT}`);
      console.log(`✓ [Server] Environment: ${NODE_ENV}`);
      console.log(`✓ [Server] Timestamp: ${new Date().toISOString()}`);
      console.log("=".repeat(50) + "\n");
    });

    // Handle server errors
    server.on("error", (error) => {
      if (error.code === "EADDRINUSE") {
        console.error(`✗ [Server] Port ${PORT} is already in use`);
      } else {
        console.error(`✗ [Server] Error: ${error.message}`);
      }
      process.exit(1);
    });
  } catch (error) {
    console.error("\n" + "=".repeat(50));
    console.error("✗ [Server] Failed to start server");
    console.error(`✗ [Error] ${error.message}`);
    console.error("=".repeat(50) + "\n");

    // Exit process with error code
    process.exit(1);
  }
};

// ============================================
// Graceful Shutdown Handler
// ============================================

const gracefulShutdown = async (signal) => {
  console.log(`\n[Shutdown] Received ${signal}, starting graceful shutdown...`);

  // Stop accepting new connections
  if (server) {
    server.close(async () => {
      console.log("[Shutdown] HTTP server closed");

      // Disconnect database
      await disconnectDB();

      console.log("[Shutdown] All connections closed gracefully");
      process.exit(0);
    });
  }

  // Force shutdown after 10 seconds
  setTimeout(() => {
    console.error("[Shutdown] Forced shutdown after timeout");
    process.exit(1);
  }, 10000);
};

// Register shutdown handlers
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

// Handle uncaught exceptions
process.on("uncaughtException", (error) => {
  console.error("[Uncaught Exception]", error);
  process.exit(1);
});

// Handle unhandled promise rejections
process.on("unhandledRejection", (reason, promise) => {
  console.error("[Unhandled Rejection] at:", promise, "reason:", reason);
  process.exit(1);
});

// ============================================
// Start Server
// ============================================

startServer();
