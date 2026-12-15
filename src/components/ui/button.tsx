import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'bg-accent text-accent-foreground border border-red-900/50 hover:bg-red-800',
        secondary:
          'bg-card text-foreground border border-border hover:bg-zinc-900 hover:border-zinc-700',
        ghost:
          'text-muted-foreground hover:bg-zinc-900 hover:text-foreground',
        choice:
          'min-h-[44px] w-full justify-start text-left rounded-none rounded-r-md border-0 border-l-2 border-zinc-700 bg-transparent text-zinc-200 hover:border-accent hover:bg-zinc-900/50 hover:text-foreground h-auto py-2.5 pl-3.5 pr-3 whitespace-normal leading-relaxed',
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
