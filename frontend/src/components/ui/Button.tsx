// frontend/src/components/ui/Button.tsx
import { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

export function Button({ 
  children, 
  variant = 'primary', 
  className = '', 
  ...props 
}: ButtonProps) {
  const base = "inline-flex items-center justify-center h-11 px-5 rounded-[10px] font-semibold text-[15px] whitespace-nowrap transition disabled:opacity-50";
  
  const variants = {
    primary: "bg-[#FFCC00] text-[#18181B] hover:bg-[#F2C200]",
    secondary: "bg-[#EEF0F4] text-[#18181B] hover:bg-[#E5E7EB]",
    ghost: "bg-transparent text-[#18181B] hover:bg-[#EEF0F4]",
  };

  return (
    <button className={`${base} ${variants[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}
