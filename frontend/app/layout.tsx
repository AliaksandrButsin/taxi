import type { Metadata } from "next";
import Link from "next/link";
import AuthNav from "@/components/AuthNav";
import "./globals.css";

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
    <html lang="ru">
      <body className="min-h-screen antialiased">
        <header className="border-b border-stone-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
            <Link href="/" className="text-lg font-semibold tracking-tight">
              Портал такси
            </Link>
            <nav className="flex gap-5 text-sm">
              <Link href="/" className="hover:text-amber-800">
                Главная
              </Link>
              <Link href="/catalog" className="hover:text-amber-800">
                Каталог
              </Link>
              <AuthNav />
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
