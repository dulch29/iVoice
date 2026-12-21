import { cn } from '@/lib/utils';

export interface BrandMarkProps {
  className?: string;
  label?: string;
}

/** Optically thinned dark-mode Pure iV 2-primitive SVG symbol. */
export function BrandMark({ className, label }: BrandMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 256 256"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn('shrink-0', className)}
    >
      {label && <title>{label}</title>}
      <path
        fill="currentColor"
        d="M 25.5 48 L 69 48 L 128 166 L 187 48 L 230.5 48 L 149.5 210 L 106.5 210 Z"
      />
      <circle className="fill-accent" cx="128" cy="70" r="21.5" />
    </svg>
  );
}
