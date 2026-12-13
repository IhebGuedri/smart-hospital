import React from 'react'
import { Icon } from '../ui/Icon'

export function Breadcrumbs({ items = [] }) {
  return (
    <nav aria-label="Fil d'Ariane" className="flex items-center gap-2 flex-wrap">
      {items.map((item, index) => {
        const isLast = index === items.length - 1
        return (
          <React.Fragment key={item.label || index}>
            {index > 0 && (
              <Icon name="chevron_right" size={16} className="text-outline flex-shrink-0" />
            )}
            {item.onClick && !isLast ? (
              <button
                type="button"
                onClick={item.onClick}
                className="font-body-md text-body-md text-outline hover:text-primary transition-colors flex items-center gap-1 cursor-pointer"
              >
                {item.icon && <Icon name={item.icon} size={16} className="text-outline" />}
                <span>{item.label}</span>
              </button>
            ) : isLast ? (
              <span className="font-body-md-medium text-body-md-medium text-on-surface flex items-center gap-1.5">
                {item.icon && <Icon name={item.icon} size={16} />}
                <span>{item.label}</span>
                {item.badge && (
                  <span className="px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-label-sm text-label-sm">
                    {item.badge}
                  </span>
                )}
              </span>
            ) : (
              <span className="font-body-md text-body-md text-outline flex items-center gap-1">
                {item.icon && <Icon name={item.icon} size={16} />}
                <span>{item.label}</span>
              </span>
            )}
          </React.Fragment>
        )
      })}
    </nav>
  )
}

export default Breadcrumbs
