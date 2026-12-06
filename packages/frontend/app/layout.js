import { DM_Sans } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "./auth-provider";

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-dm-sans"
});

export const metadata = {
  title: "Pathfinders",
  description: "A canvas for branching ideas."
};

export default function RootLayout({ children, header }) {
  return (
    <html lang="en" className={dmSans.variable}>
      <body>
        <AuthProvider>
          {header}
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
