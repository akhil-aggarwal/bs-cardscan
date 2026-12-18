import type { NextConfig } from "next";

// Serve Firebase's sign-in pages from this site's own domain (/__/auth/…).
// This is what makes Google sign-in work in iPhone home-screen apps and in
// browsers that block third-party storage. It only takes effect once
// NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN is set to this site's domain.
const project = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const nextConfig: NextConfig = {
  async rewrites() {
    if (!project) return [];
    return [
      { source: "/__/auth/:path*", destination: `https://${project}.firebaseapp.com/__/auth/:path*` },
      { source: "/__/firebase/:path*", destination: `https://${project}.firebaseapp.com/__/firebase/:path*` },
    ];
  },
};
export default nextConfig;
