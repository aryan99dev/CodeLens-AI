/** @type {import('next').NextConfig} */
const isDesktopBuild = process.env.CODELENS_DESKTOP === "1";

const nextConfig = {
  reactStrictMode: true,
  // Tauri serves a static bundle. The desktop build script temporarily hides
  // the API routes, which cannot be statically exported.
  ...(isDesktopBuild
    ? {
        output: "export",
        images: { unoptimized: true },
      }
    : {
        experimental: {
          serverComponentsExternalPackages: ["typescript"],
        },
      }),
};

export default nextConfig;
