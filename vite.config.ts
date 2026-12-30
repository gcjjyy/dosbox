import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  // Prebundle before the first navigation so a late reload cannot interrupt boot.
  optimizeDeps: { include: ["fflate", "lucide-react"] },
  resolve: {
    tsconfigPaths: true,
  },
});
