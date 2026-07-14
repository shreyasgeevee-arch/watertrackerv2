import "./globals.css";

// Inline 💧 SVG favicon as a data URI — no separate asset needed.
const dropFavicon =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y="82" font-size="82">💧</text></svg>`
  );

export const metadata = {
  title: "Water Tracker",
  description: "Tap. Sip. Track. — a personal NFC water sip tracker.",
  icons: {
    icon: dropFavicon,
  },
};

export const viewport = {
  themeColor: "#070d1a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
