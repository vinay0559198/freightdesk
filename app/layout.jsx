import "@fontsource-variable/inter";
import "./globals.css";
export const metadata = {
  title: "FreightDesk · Quotation workspace",
  description: "Freight quotation and approval management",
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
