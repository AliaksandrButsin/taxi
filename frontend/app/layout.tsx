import type { Metadata } from "next";
import { Inter, Manrope } from "next/font/google";
import Link from "next/link";
import AuthNav from "@/components/AuthNav";
import { WorkspaceProvider } from "@/components/WorkspaceContext";
import WorkspaceSwitcher from "@/components/WorkspaceSwitcher";
import "./globals.css";

const inter = Inter({ subsets: ["latin", "cyrillic"], variable: "--font-inter" });
const manrope = Manrope({ subsets: ["latin", "cyrillic"], variable: "--font-manrope" });

export const metadata: Metadata = {
  title: "Портал такси",
  description:
    "Каталог сертифицированных автомобилей: осмотр, класс, отзывы по QR и заявка.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ru" className={`${inter.variable} ${manrope.variable}`}>
      <body className="min-h-screen bg-page font-sans text-ink antialiased">
        <WorkspaceProvider>
          <header className="border-b border-line bg-surface">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
              <Link href="/" className="font-display text-lg font-semibold tracking-tight">
                Портал такси
              </Link>
              <WorkspaceSwitcher />
              <nav className="flex gap-5 text-sm text-ink">
                <Link href="/" className="hover:underline">
                  Главная
                </Link>
              <Link href="/catalog" className="hover:underline">
                Каталог
              </Link>
              <AuthNav />
              </nav>
            </div>
          </header>
          {children}
        </WorkspaceProvider>
      </body>
    </html>
  );
}
