export { default } from "next-auth/middleware";

export const config = {
  matcher: ["/cbhs/:path*", "/care/:path*", "/dashboard/:path*", "/admin/:path*", "/behaviors/:path*", "/clients/:path*", "/logs/:path*", "/daily-notes/:path*", "/audit/:path*"]
};
