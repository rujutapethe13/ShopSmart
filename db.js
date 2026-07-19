const mongoose = require("mongoose");

/**
 * Production-ready MongoDB connection with:
 * - Retry logic with exponential backoff
 * - Proper connection pooling
 * - Comprehensive error handling
 * - Health monitoring
 */

const MAX_RETRIES = 5;
const INITIAL_RETRY_DELAY = 1000; // 1 second
const MAX_RETRY_DELAY = 30000; // 30 seconds

/**
 * Calculate exponential backoff with jitter
 * Prevents thundering herd during simultaneous retries
 */
const getRetryDelay = (attempt) => {
  const exponentialDelay = Math.min(
    INITIAL_RETRY_DELAY * Math.pow(2, attempt),
    MAX_RETRY_DELAY
  );
  const jitter = Math.random() * exponentialDelay * 0.1; // 10% jitter
  return exponentialDelay + jitter;
};

/**
 * Connection options optimized for production OLTP workload
 * Based on: Traditional Long-Running Servers scenario from MongoDB best practices
 */
const getConnectionOptions = () => {
  return {
    // Connection Pool Configuration
    // Adjust maxPoolSize based on your expected concurrent operations
    // Formula: (Peak Ops/sec) × (Average operation duration) + 20% buffer
    maxPoolSize: 50, // For medium traffic with 25% headroom for bursts
    minPoolSize: 10, // Pre-warmed connections for immediate availability
    maxIdleTimeMS: 300000, // 5 minutes - hold connections during periods of traffic

    // Timeout Configuration
    // Prevents hanging connections and slow network issues
    connectTimeoutMS: 10000, // 10 seconds to establish connection
    socketTimeoutMS: 30000, // 30 seconds for socket operations
    serverSelectionTimeoutMS: 5000, // 5 seconds to select a server
    heartbeatFrequencyMS: 10000, // Health check every 10 seconds

    // Replica Set & Data Integrity
    retryWrites: true, // Automatic retry for network-induced write failures
    retryReads: true, // Automatic retry for network-induced read failures
    w: "majority", // Write concern - wait for majority replica set acknowledgment

    // Connection String Parameters
    // These should be in MONGO_URI, but enforced here for safety
    authSource: "admin", // Authentication database

    // Monitoring & Debugging
    // Set to true for detailed connection logging in development
    ...(process.env.NODE_ENV !== "production" && {
      // Uncomment for connection debugging:
      // loggerLevel: 'debug',
    }),
  };
};

/**
 * Safely extract a readable host label from a MongoDB connection string.
 * Standard URL parsing is unreliable for Atlas replica-set URIs with
 * multiple hosts, so use string parsing instead of `new URL()`.
 */
const getMongoHostLabel = (mongoUri) => {
  try {
    const withoutProtocol = mongoUri.split("//")[1] || mongoUri;
    const withoutAuth = withoutProtocol.includes("@")
      ? withoutProtocol.split("@")[1]
      : withoutProtocol;
    const hostPart = withoutAuth.split("/")[0];
    return hostPart.split(",")[0] || "unknown-host";
  } catch (_error) {
    return "unknown-host";
  }
};

/**
 * Connect to MongoDB with retry logic and comprehensive error handling
 */
const connectDB = async (attempt = 0) => {
  const mongoUri = process.env.MONGO_URI;
  const fallbackUri = process.env.MONGO_FALLBACK_URI || "mongodb://127.0.0.1:27017/shopsmart";

  if (!mongoUri) {
    throw new Error(
      "MONGO_URI is missing in environment variables. " +
      "Please set it in your .env file. " +
      "Get your connection string from MongoDB Atlas Dashboard."
    );
  }

  try {
    console.log(
      `[MongoDB] Attempting to connect (attempt ${attempt + 1}/${MAX_RETRIES})...`
    );

    await mongoose.connect(mongoUri, getConnectionOptions());

    // Verify connection health
    const adminDb = mongoose.connection.getClient().db("admin");
    await adminDb.admin().ping();

    console.log("✓ [MongoDB] Connected successfully");
    console.log(`✓ [MongoDB] Pool size: ${getConnectionOptions().maxPoolSize}`);
    console.log(`✓ [MongoDB] Connected to: ${getMongoHostLabel(mongoUri)}`);

    return;
  } catch (error) {
    console.error(`✗ [MongoDB] Connection error: ${error.message}`);

    // Handle specific error types
    if (
      error.message.includes("ENOTFOUND") ||
      error.message.includes("getaddrinfo")
    ) {
      console.error(
        "✗ [MongoDB] DNS resolution failed. Check your connection string hostname."
      );
    } else if (error.message.includes("authentication failed")) {
      console.error(
        "✗ [MongoDB] Authentication failed. Check your username and password."
      );
    } else if (error.message.includes("IP not whitelisted")) {
      console.error(
        "✗ [MongoDB] IP not whitelisted in MongoDB Atlas."
      );
      console.error(
        "→ Solution: Add your current IP to the Network Access list in MongoDB Atlas:"
      );
      console.error("  1. Go to MongoDB Atlas Dashboard");
      console.error("  2. Navigate to Network Access > IP Whitelist");
      console.error("  3. Click 'Add IP Address' and select 'Add Current IP Address'");
      console.error("  4. Or add 0.0.0.0/0 to allow all IPs (NOT recommended for production)");
    } else if (error.message.includes("ReplicaSetNoPrimary")) {
      console.error(
        "✗ [MongoDB] Replica set has no primary. " +
        "The cluster may be initializing or experiencing issues."
      );
    }

    // Retry logic
    if (attempt < MAX_RETRIES - 1) {
      const delayMs = getRetryDelay(attempt);
      console.log(
        `↻ [MongoDB] Retrying in ${Math.round(delayMs)}ms...`
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return connectDB(attempt + 1);
    }

    // All retries exhausted for primary URI: try local fallback once.
    if (mongoUri !== fallbackUri) {
      try {
        console.warn("[MongoDB] Primary URI failed. Attempting local fallback URI...");
        await mongoose.connect(fallbackUri, getConnectionOptions());
        const adminDb = mongoose.connection.getClient().db("admin");
        await adminDb.admin().ping();
        console.log(`✓ [MongoDB] Connected using fallback: ${getMongoHostLabel(fallbackUri)}`);
        return;
      } catch (fallbackError) {
        const finalError = new Error(
          `Failed primary MongoDB URI after ${MAX_RETRIES} attempts, and fallback URI also failed. ` +
          "Check Atlas whitelist or run local MongoDB service."
        );
        finalError.originalError = fallbackError;
        throw finalError;
      }
    }

    const finalError = new Error(
      `Failed to connect to MongoDB after ${MAX_RETRIES} attempts. ` +
      "Please check your MONGO_URI and network connectivity."
    );
    finalError.originalError = error;
    throw finalError;
  }
};

/**
 * Monitor connection health and log statistics
 */
const monitorConnection = () => {
  mongoose.connection.on("connected", () => {
    console.log("[MongoDB] Connection established");
  });

  mongoose.connection.on("error", (error) => {
    console.error("[MongoDB] Connection error:", error.message);
  });

  mongoose.connection.on("disconnected", () => {
    console.warn("[MongoDB] Connection disconnected");
  });

  mongoose.connection.on("reconnected", () => {
    console.log("[MongoDB] Reconnected successfully");
  });
};

/**
 * Graceful shutdown - close database connection
 */
const disconnectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    try {
      await mongoose.disconnect();
      console.log("[MongoDB] Disconnected gracefully");
    } catch (error) {
      console.error("[MongoDB] Error during disconnection:", error.message);
    }
  }
};

module.exports = {
  connectDB,
  monitorConnection,
  disconnectDB,
};
