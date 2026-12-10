// Adapted from the shadcn/ui Card (New York), MIT.
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function Card({ className, ...props }) {
  return <section data-slot="card" className={twMerge(clsx(
    'min-w-0 rounded-xl border border-border bg-card text-card-foreground', className
  ))} {...props} />;
}

// Adapted from the shadcn/ui Toggle (New York), MIT.
export function Toggle({ className, ...props }) {
  return <button type="button" data-slot="toggle" className={twMerge(clsx(
    'inline-flex min-h-11 items-center justify-center rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-voltage',
    className
  ))} {...props} />;
}

