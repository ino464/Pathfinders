import "./globals.css";
import { AuthProvider } from "./auth-provider";

export const metadata = {
  title: "Pathfinders",
  description: "A canvas for branching ideas."
};

export default function RootLayout({ children, header }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          {header}
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
