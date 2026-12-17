import type { NextConfig } from 'next';

const API = process.env.API_INTERNAL_URL ?? 'http://localhost:4100';
/** Changes with every build: open apps compare it with /version to offer the update. */
const BUILD_ID = process.env.FRAGE_BUILD_ID || new Date().toISOString().replace(/\D/g, '').slice(0, 14);

const nextConfig: NextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID },
  // Socket.IO uses a trailing slash (/socket.io/); don't redirect it away
  skipTrailingSlashRedirect: true,
  // The browser talks to one origin; Next forwards API and WebSocket traffic to NestJS.
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${API}/api/:path*` },
      { source: '/socket.io/', destination: `${API}/socket.io/` },
      { source: '/socket.io/:path*', destination: `${API}/socket.io/:path*` },
    ];
  },
};

export default nextConfig;
