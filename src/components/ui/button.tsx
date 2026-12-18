import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[2px] text-sm font-medium transition-[transform,background-color,border-color,color] duration-150 [transition-timing-function:var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 active:scale-[0.97] cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'bg-accent text-accent-foreground font-semibold border border-orange-400/30 hover:bg-[#FB923C]',
        secondary:
          'bg-card text-foreground border border-border hover:bg-[#19191F] hover:border-foreground/30',
        ghost:
          'text-muted-foreground hover:bg-white/5 hover:text-foreground',
        choice:
          'min-h-[44px] w-full justify-start text-left rounded-[2px] border border-border bg-card/90 text-foreground hover:border-accent hover:bg-[#19191F] h-auto py-3 px-4 whitespace-normal leading-relaxed',
      },
      size: {
        default: 'h-10 px-4 py-2',
        sm: 'h-8 px-3 text-xs',
        lg: 'h-11 px-6 text-base',
        icon: 'h-9 w-9',
      },
    },
    compoundVariants: [
      {
        variant: 'choice',
        className: 'h-auto min-h-[44px] py-2.5 pl-3.5 pr-3',
      },
    ],
    defaultVariants: {
      variant: 'secondary',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
);
Button.displayName = 'Button';
