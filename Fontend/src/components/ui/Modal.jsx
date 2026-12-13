import React, { useEffect } from 'react'
import { cn } from '../../lib/utils'
import { Icon } from './Icon'

export function Modal({ isOpen, onClose, title, description, children, maxWidth = 'max-w-lg' }) {
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape' && isOpen) {
        onClose?.()
      }
    }
    if (isOpen) {
      document.body.style.overflow = 'hidden'
      window.addEventListener('keydown', handleKeyDown)
    }
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-space-md bg-inverse-surface/40 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={cn(
          'relative w-full bg-surface-container-lowest rounded-2xl shadow-modal overflow-hidden flex flex-col z-10 animate-in zoom-in-95 duration-200 border border-card-border/50',
          maxWidth
        )}
        role="dialog"
        aria-modal="true"
      >
        {(title || onClose) && (
          <div className="flex items-center justify-between p-space-lg bg-surface-container-low border-b border-card-border/60">
            <div className="flex flex-col">
              {title && <h3 className="font-headline-sm text-headline-sm text-on-surface">{title}</h3>}
              {description && (
                <p className="font-label-sm text-label-sm text-on-surface-variant mt-0.5">{description}</p>
              )}
            </div>
            {onClose && (
              <button
                type="button"
                className="p-1.5 rounded-lg text-outline hover:text-on-surface hover:bg-surface-container transition-colors focus:outline-none"
                onClick={onClose}
                aria-label="Fermer"
              >
                <Icon name="close" size={20} />
              </button>
            )}
          </div>
        )}
        <div className="p-space-lg max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}

export default Modal
