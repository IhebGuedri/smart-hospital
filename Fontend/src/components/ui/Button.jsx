import React from 'react'
import { cn, cva } from '../../lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 font-medium transition-all select-none focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-50 disabled:pointer-events-none active:scale-[0.99] cursor-pointer rounded-lg',
  {
    variants: {
      variant: {
        primary: 'bg-primary-container text-on-primary hover:bg-primary shadow-sm hover:shadow',
        secondary: 'bg-secondary text-on-secondary hover:brightness-105 shadow-sm hover:shadow',
        tertiary: 'bg-tertiary-container text-on-tertiary-container hover:brightness-105 shadow-sm',
        danger: 'bg-error text-on-error hover:brightness-110 shadow-sm',
        'danger-container': 'bg-error-container text-on-error-container hover:bg-error-container/80 shadow-xs',
        outline: 'border border-card-border bg-surface-container-lowest text-on-surface hover:bg-surface-container-low',
        ghost: 'bg-transparent text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low',
        subtle: 'bg-surface-container-low text-on-surface hover:bg-surface-container-high',
        'subtle-high': 'bg-surface-container-high text-on-surface hover:bg-surface-container-highest',
      },
      size: {
        sm: 'h-8 px-2.5 text-label-sm',
        md: 'h-10 px-4 text-body-md-medium',
        lg: 'h-11 px-5 text-body-md-medium',
        icon: 'h-9 w-9 p-0',
        'icon-sm': 'h-7 w-7 p-0',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  }
)

export function Button({
  className,
  variant,
  size,
  loading = false,
  children,
  type = 'button',
  disabled,
  ...props
}) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      {...props}
    >
      {loading && (
        <svg
          className="animate-spin -ml-1 mr-2 h-4 w-4 text-current"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          ></circle>
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8v8H4z"
          ></path>
        </svg>
      )}
      {children}
    </button>
  )
}

export default Button
