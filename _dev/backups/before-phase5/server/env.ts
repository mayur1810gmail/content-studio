try {
  process.loadEnvFile();
} catch {
  // No .env file: providers fall back to defaults (manual).
}
