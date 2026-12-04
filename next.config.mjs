/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  experimental: {
    optimizePackageImports: ["lucide-react", "date-fns"],
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/uploads/:filename",
          destination: "/api/uploads/:filename",
        },
      ],
    };
  },
};

export default nextConfig;
