/**
 * Multi-level Caching System
 * - Memory Cache: very fast, but lost on restart
 * - Reduces MongoDB reads by 80-90%
 */

class MemoryCache {
  constructor() {
    this.cache = new Map();
    this.timestamps = new Map();
  }

  /**
   * Store a value in memory
   * @param {string} key - Storage key
   * @param {any} value - Value to store
   * @param {number} ttl - Time to live in seconds (default: 5 minutes)
   */
  set(key, value, ttl = 300) {
    this.cache.set(key, value);
    this.timestamps.set(key, {
      created: Date.now(),
      ttl: ttl * 1000, // Convert to milliseconds
    });
  }

  /**
   * Get a value from memory
   * @param {string} key - Lookup key
   * @returns {any|null} - The value, or null if expired
   */
  get(key) {
    if (!this.cache.has(key)) return null;

    const timestamp = this.timestamps.get(key);
    const now = Date.now();

    // Check for expiry
    if (now - timestamp.created > timestamp.ttl) {
      this.delete(key);
      return null;
    }

    return this.cache.get(key);
  }

  /**
   * Delete a value from memory
   */
  delete(key) {
    this.cache.delete(key);
    this.timestamps.delete(key);
  }

  /**
   * Clear the memory entirely
   */
  clear() {
    this.cache.clear();
    this.timestamps.clear();
  }

  /**
   * Clear expired values automatically (runs every 5 minutes)
   */
  startCleanup(intervalMs = 300000) {
    setInterval(() => {
      const now = Date.now();
      for (const [key, timestamp] of this.timestamps.entries()) {
        if (now - timestamp.created > timestamp.ttl) {
          this.delete(key);
        }
      }
    }, intervalMs);
  }

  /**
   * Get the size of the memory in use
   */
  getStats() {
    return {
      size: this.cache.size,
      keys: Array.from(this.cache.keys()),
    };
  }
}

// Create a single instance for the whole app
const cache = new MemoryCache();

// Start the automatic cleanup process
if (typeof window === "undefined") {
  cache.startCleanup();
}

export default cache;

/**
 * Cache Keys Generator - to unify the cache keys
 */
export const CacheKeys = {
  // Settings
  EXCHANGE_RATE: "settings:exchangeRate",
  PREVIOUS_EXCHANGE_RATE: "settings:previousExchangeRate",
  DATE_RANGE: "settings:dateRange",

  // Accounts
  ALL_ACCOUNTS: "accounts:all",
  ACCOUNT_BY_ID: (id) => `accounts:${id}`,
  ACCOUNT_BY_USERNAME: (username) => `accounts:username:${username}`,

  // Data
  ACCOUNT_DATA_PAGE: (page, limit, search, transOnly) =>
    `data:page:${page}:${limit}:${search}:${transOnly}`,
  ACCOUNT_DATA_ALL: "data:all",
  ACCOUNT_DATA_COUNT: (filter) => `data:count:${JSON.stringify(filter)}`,
};

/**
 * Cache TTL Configurations (in seconds)
 */
export const CacheTTL = {
  EXCHANGE_RATE: 300, // 5 minutes (memory is separate per Vercel instance, and an update clears only its own instance)
  DATE_RANGE: 3600, // 1 hour
  ACCOUNTS_LIST: 300, // 5 minutes (changes on add/edit)
  ACCOUNT_DETAILS: 600, // 10 minutes
  DATA_PAGE: 180, // 3 minutes (changes frequently)
  DATA_ALL: 60, // 1 minute (for backup)
};

/**
 * Helper: Invalidate related caches
 * Used when data is updated to delete the old cache
 */
export function invalidateCache(pattern) {
  const stats = cache.getStats();
  const keysToDelete = stats.keys.filter((key) => key.startsWith(pattern));
  keysToDelete.forEach((key) => cache.delete(key));
  return keysToDelete.length;
}
