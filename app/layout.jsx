import "@fontsource-variable/dm-sans";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./globals.css";

export const metadata = {
  title: "The Gift Vault · Secret Santa",
  description: "The office Secret Santa exchange. Seal your wishlist, spin the vault, and discover who you’ll surprise.",
};

export default function Layout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
