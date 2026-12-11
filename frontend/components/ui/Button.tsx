import { ButtonHTMLAttributes } from "react";

type ButtonVariant = "primary" | "secondary";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
};

export function buttonClass(variant: ButtonVariant = "primary", extra = ""): string {
  const base =
    "inline-flex items-center justify-center h-11 px-5 rounded-[10px] font-semibold text-[15px] whitespace-nowrap transition disabled:opacity-60";
  const styles =
    variant === "primary"
      ? "bg-[#FFCC00] text-[#18181B] hover:bg-[#F2C200]"
      : "bg-[#EEF0F4] text-[#18181B]";
  return [base, styles, extra].filter(Boolean).join(" ");
}

export function Button({ children, variant = "primary", className = "", ...props }: ButtonProps) {
  return (
    <button className={buttonClass(variant, className)} {...props}>
      {children}
    </button>
  );
}
