import React from 'react'
import { cn, cva } from '../../lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-label-md text-label-md transition-colors select-none font-medium',
  {
    variants: {
      variant: {
        active: 'bg-secondary-container/30 text-on-secondary-container',
        confirmed: 'bg-[#ecfdf5] text-[#065f46] border border-[#a7f3d0]',
        pending: 'bg-tertiary-fixed text-on-tertiary-fixed-variant',
        urgent: 'bg-error text-on-error uppercase font-bold tracking-wider',
        'urgent-container': 'bg-error-container text-on-error-container font-semibold',
        ai: 'bg-secondary-container/40 text-on-secondary-container',
        neutral: 'bg-surface-container-high text-on-surface-variant',
        outline: 'border border-card-border bg-surface-container-lowest text-on-surface-variant',
        info: 'bg-primary-fixed text-on-primary-fixed',
      },
      size: {
        sm: 'text-[10px] leading-tight px-1.5 py-0.5',
        md: 'text-label-md px-2.5 py-0.5',
        lg: 'text-body-md px-3 py-1',
      },
    },
    defaultVariants: {
      variant: 'neutral',
      size: 'md',
    },
  }
)

export function Badge({ className, variant, size, children, ...props }) {
  return (
    <span className={cn(badgeVariants({ variant, size }), className)} {...props}>
      {children}
    </span>
  )
}

export default Badge
