import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/storage/database/shared/schema.ts",
  out: "./drizzle",
});